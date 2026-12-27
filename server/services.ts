import { db, recordAuditLog } from './db.js';
import { fetchRecentOpenFdaUpdates } from './integrations.js';

export function normalizeIngredientKey(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .toLowerCase()
    .replace(/\b(hydrochloride|hcl|sulfate|sulphate|sodium|calcium|dihydrate|trihydrate|ip|bp|usp|tablet|tablets|capsule|capsules|syrup|injection|mg|mcg|ml|gm|g)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeStrength(value: string | null | undefined): string {
  if (!value) return '';
  return value.toLowerCase().replace(/\s+/g, '').trim();
}

export interface DuplicateMatch {
  medicine_id: number;
  slug: string;
  name: string;
  generic_name: string;
  strength: string;
  available_forms: string;
  match_type: 'Exact Active Ingredient + Strength' | 'Same Active Ingredient (Different Strength/Form)' | 'Brand / Name Similarity';
  reason: string;
}

export function findPotentialDuplicates(candidate: {
  id?: number;
  name?: string;
  generic_name?: string;
  active_ingredients?: string;
  strength?: string;
  dosage_form?: string;
}): DuplicateMatch[] {
  const rows = db
    .prepare('SELECT id, slug, name, generic_name, active_ingredients, strength, available_forms, brand_name FROM medicines')
    .all() as Array<{
    id: number;
    slug: string;
    name: string;
    generic_name: string;
    active_ingredients: string;
    strength: string;
    available_forms: string;
    brand_name: string;
  }>;

  const candIng = normalizeIngredientKey(candidate.active_ingredients || candidate.generic_name || candidate.name);
  const candStr = normalizeStrength(candidate.strength);
  const candName = (candidate.name || '').toLowerCase().trim();

  const matches: DuplicateMatch[] = [];
  for (const row of rows) {
    if (candidate.id && row.id === candidate.id) continue;
    const rowIng = normalizeIngredientKey(row.active_ingredients || row.generic_name);
    const rowStr = normalizeStrength(row.strength);
    const rowName = row.name.toLowerCase().trim();

    if (candIng && rowIng && (candIng === rowIng || (candIng.length > 4 && rowIng.includes(candIng)) || (rowIng.length > 4 && candIng.includes(rowIng)))) {
      if (candStr && rowStr && candStr === rowStr) {
        matches.push({
          medicine_id: row.id,
          slug: row.slug,
          name: row.name,
          generic_name: row.generic_name,
          strength: row.strength,
          available_forms: row.available_forms,
          match_type: 'Exact Active Ingredient + Strength',
          reason: `Matched normalized active ingredient "${rowIng}" and strength "${row.strength}". Verify excipients and dosage form before treating as equivalent.`,
        });
      } else {
        matches.push({
          medicine_id: row.id,
          slug: row.slug,
          name: row.name,
          generic_name: row.generic_name,
          strength: row.strength,
          available_forms: row.available_forms,
          match_type: 'Same Active Ingredient (Different Strength/Form)',
          reason: `Shares normalized active ingredient "${rowIng}" with different or unspecified strength (${row.strength} vs ${candidate.strength || 'unspecified'}).`,
        });
      }
      continue;
    }

    if (candName && rowName && (candName === rowName || (candName.length > 5 && rowName.includes(candName)))) {
      matches.push({
        medicine_id: row.id,
        slug: row.slug,
        name: row.name,
        generic_name: row.generic_name,
        strength: row.strength,
        available_forms: row.available_forms,
        match_type: 'Brand / Name Similarity',
        reason: 'Similar medicine name detected. Confirm composition manually — never assume equivalence by name alone.',
      });
    }
  }
  return matches;
}

// Recompute overall verification status strictly from per-field verification rows.
// Never reports "Verified" unless every tracked field has status "Verified".
export function recomputeOverallVerificationStatus(medicineId: number): string {
  const rows = db
    .prepare('SELECT field_name, status FROM field_verifications WHERE medicine_id = ?')
    .all(medicineId) as Array<{ field_name: string; status: string }>;

  if (rows.length === 0) {
    db.prepare('UPDATE medicines SET overall_verification_status = ? WHERE id = ?').run('Pending Verification', medicineId);
    return 'Pending Verification';
  }

  const statuses = rows.map((r) => r.status);
  let overall = 'Pending Verification';

  if (statuses.includes('Conflicting Information')) {
    overall = 'Conflicting Information';
  } else if (statuses.every((s) => s === 'Verified')) {
    overall = 'Verified';
  } else if (statuses.some((s) => s === 'Verified' || s === 'Partially Verified')) {
    overall = 'Partially Verified';
  } else if (statuses.every((s) => s === 'Source Unavailable')) {
    overall = 'Source Unavailable';
  }

  db.prepare('UPDATE medicines SET overall_verification_status = ?, updated_at = ? WHERE id = ?').run(
    overall,
    new Date().toISOString(),
    medicineId
  );
  return overall;
}

export function snapshotMedicineHistory(medicineId: number, changedBy: string, reason: string): void {
  const med = db.prepare('SELECT * FROM medicines WHERE id = ?').get(medicineId) as Record<string, unknown> | undefined;
  if (!med) return;
  const verifs = db.prepare('SELECT * FROM field_verifications WHERE medicine_id = ?').all(medicineId);
  const prices = db.prepare('SELECT * FROM medicine_prices WHERE medicine_id = ?').all(medicineId);

  db.prepare(`
    INSERT INTO medicine_history (medicine_id, version, snapshot_json, changed_by, change_reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    medicineId,
    Number(med.version || 1),
    JSON.stringify({ medicine: med, field_verifications: verifs, prices }),
    changedBy,
    reason,
    new Date().toISOString()
  );
}

// Automatic medicine discovery check against live public OpenFDA Drug Label feed.
// Never invents medicines, never auto-approves, and flags duplicates into the Admin Verification Queue.
export async function runDiscoveryCheck(actorEmail = 'scheduler@medivision.local'): Promise<{
  status: 'completed' | 'partial' | 'failed';
  items_discovered: number;
  duplicates_flagged: number;
  error_message: string | null;
}> {
  const startedAt = new Date().toISOString();
  const { items, error } = await fetchRecentOpenFdaUpdates(6);

  let discovered = 0;
  let dupes = 0;

  if (error) {
    const completedAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO scheduler_runs (job_name, source_name, status, items_discovered, duplicates_flagged, error_message, started_at, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run('OpenFDA Periodic Label Discovery', 'OpenFDA Drug Label API', 'failed', 0, 0, error, startedAt, completedAt);
    return { status: 'failed', items_discovered: 0, duplicates_flagged: 0, error_message: error };
  }

  const checkExistingQueue = db.prepare('SELECT id FROM discovery_queue WHERE reference_id = ?');
  const insertQueue = db.prepare(`
    INSERT INTO discovery_queue (
      source_name, source_url, reference_id, discovered_name, generic_name, brand_name,
      strength, dosage_form, manufacturer, active_ingredients, duplicate_of_medicine_id,
      similarity_reason, payload_json, status, discovered_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `);
  const insertNotif = db.prepare(`
    INSERT INTO admin_notifications (type, title, message, related_id, is_read, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
  `);

  const now = new Date().toISOString();

  for (const item of items) {
    if (checkExistingQueue.get(item.reference_id)) continue;

    const dupMatches = findPotentialDuplicates({
      name: item.brand_name,
      generic_name: item.generic_name,
      active_ingredients: item.active_ingredients,
      dosage_form: item.dosage_form,
    });

    const firstDup = dupMatches[0] || null;
    if (firstDup) dupes += 1;

    const res = insertQueue.run(
      'OpenFDA Drug Label API (International Reference)',
      item.source_url,
      item.reference_id,
      item.brand_name !== 'Unbranded / Generic' ? item.brand_name : item.generic_name,
      item.generic_name,
      item.brand_name,
      'Verify label',
      item.dosage_form,
      item.manufacturer,
      item.active_ingredients,
      firstDup ? firstDup.medicine_id : null,
      firstDup ? firstDup.reason : null,
      JSON.stringify(item),
      now
    );

    const queueId = String(res.lastInsertRowid);
    discovered += 1;

    if (firstDup) {
      insertNotif.run(
        'Duplicate Record Detected',
        `Potential match for ${item.generic_name}`,
        `Discovered from OpenFDA (${item.reference_id}) and flagged against existing record "${firstDup.name}". Review required before publishing.`,
        queueId,
        now
      );
    } else {
      insertNotif.run(
        'New Medicine Discovered',
        `${item.brand_name} (${item.generic_name})`,
        `Retrieved from OpenFDA Drug Label API. Verify Indian regulatory status separately before approving for public search.`,
        queueId,
        now
      );
    }
  }

  db.prepare('UPDATE medical_sources SET last_checked_at = ? WHERE short_name = ?').run(now, 'OpenFDA');

  const completedAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO scheduler_runs (job_name, source_name, status, items_discovered, duplicates_flagged, error_message, started_at, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run('OpenFDA Periodic Label Discovery', 'OpenFDA Drug Label API', 'completed', discovered, dupes, null, startedAt, completedAt);

  recordAuditLog(actorEmail, 'DISCOVERY_RUN', 'scheduler', 'openfda', {
    items_discovered: discovered,
    duplicates_flagged: dupes,
  });

  return { status: 'completed', items_discovered: discovered, duplicates_flagged: dupes, error_message: null };
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

// ---------- Fuzzy / Typo / Combination Indian Medicine Search Engine ----------

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function similarityRatio(a: string, b: string): number {
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

export type MatchKind = 'Exact Match' | 'Active Ingredient Match' | 'Possible Match' | 'Possible / Unverified Salt Match';

export interface SuffixHint {
  suffix: string;
  hint: string;
}

export interface QueryNormalization {
  original_query: string;
  base_query: string;
  detected_suffixes: SuffixHint[];
  salt_clues: string[];
  was_normalized: boolean;
}

export interface RankedMedicineResult {
  row: any;
  match_type: MatchKind;
  match_reason: string;
  score: number;
}

const INDIAN_SUFFIX_PATTERNS: Array<{ re: RegExp; suffix: string; hint: string }> = [
  { re: /(?:^|[\s\-_/])dsr$/i, suffix: 'DSR', hint: 'Often denotes Domperidone + Sustained-Release acid blocker in Indian brand naming — verify strip composition.' },
  { re: /(?:^|[\s\-_/])sr$/i, suffix: 'SR', hint: 'Sustained-Release formulation suffix — check strip for exact release profile and strength.' },
  { re: /(?:^|[\s\-_/])xr$/i, suffix: 'XR', hint: 'Extended-Release formulation suffix — check strip before comparing with immediate-release products.' },
  { re: /(?:^|[\s\-_/])er$/i, suffix: 'ER', hint: 'Extended-Release formulation suffix — verify release type on packaging.' },
  { re: /(?:^|[\s\-_/])cr$/i, suffix: 'CR', hint: 'Controlled-Release formulation suffix — verify release type on packaging.' },
  { re: /(?:^|[\s\-_/])mr$/i, suffix: 'MR', hint: 'Modified-Release formulation suffix — verify release type on packaging.' },
  { re: /(?:^|[\s\-_/])od$/i, suffix: 'OD', hint: 'Often denotes Once-Daily formulation — verify exact strength on the strip.' },
  { re: /(?:^|[\s\-_/])dt$/i, suffix: 'DT', hint: 'Dispersible Tablet suffix — verify dosage form on packaging.' },
  { re: /(?:^|[\s\-_/])md$/i, suffix: 'MD', hint: 'Mouth-Dissolving formulation suffix — verify dosage form on packaging.' },
  { re: /(?:^|[\s\-_/])sp$/i, suffix: 'SP', hint: 'Common Indian combination suffix (often includes Serratiopeptidase + Paracetamol) — verify actual strip composition.' },
  { re: /(?:^|[\s\-_/])plus$/i, suffix: 'Plus', hint: 'Combination indicator — "Plus" brands often add a second active ingredient; verify the full salt line on the strip.' },
  { re: /(?:^|[\s\-_/])forte$/i, suffix: 'Forte', hint: 'Higher-strength or combination indicator — verify exact mg strength on the strip.' },
  { re: /(?:^|[\s\-_/])extra$/i, suffix: 'Extra', hint: 'Added-ingredient indicator — verify exact composition on packaging.' },
];

const KNOWN_INDIAN_SYNONYMS: Record<string, string[]> = {
  acested: ['aceclofenac', 'paracetamol', 'serratiopeptidase'],
  zerodol: ['aceclofenac', 'paracetamol'],
  hifenac: ['aceclofenac', 'paracetamol'],
  dolo: ['paracetamol', 'acetaminophen'],
  crocin: ['paracetamol', 'acetaminophen'],
  calpol: ['paracetamol', 'acetaminophen'],
  acetaminophen: ['paracetamol'],
  paracetamol: ['acetaminophen'],
  albuterol: ['salbutamol'],
  salbutamol: ['albuterol'],
  augmentin: ['amoxicillin', 'clavulanic'],
  moxikind: ['amoxicillin', 'clavulanic'],
  pan: ['pantoprazole'],
  pantocid: ['pantoprazole'],
  pantop: ['pantoprazole'],
  pantodac: ['pantoprazole'],
  pantovia: ['pantoprazole'],
  omez: ['omeprazole'],
  glycomet: ['metformin'],
  combiflam: ['ibuprofen', 'paracetamol'],
  ecosprin: ['aspirin'],
  azithral: ['azithromycin'],
  atorva: ['atorvastatin'],
  lipitor: ['atorvastatin'],
  zyrtec: ['cetirizine'],
  okacet: ['cetirizine'],
  asthalin: ['salbutamol'],
  voveran: ['diclofenac'],
  emeset: ['ondansetron'],
  electral: ['oral rehydration', 'ors'],
};

// Conservative naming-stem clues strictly for suggesting POSSIBLE unverified salt matches
const INDIAN_BRAND_STEM_CLUES: Array<{ prefix: string; minLen: number; clues: string[] }> = [
  { prefix: 'panto', minLen: 5, clues: ['pantoprazole'] },
  { prefix: 'pant', minLen: 5, clues: ['pantoprazole'] },
  { prefix: 'omep', minLen: 4, clues: ['omeprazole'] },
  { prefix: 'omez', minLen: 4, clues: ['omeprazole'] },
  { prefix: 'amox', minLen: 4, clues: ['amoxicillin'] },
  { prefix: 'azith', minLen: 5, clues: ['azithromycin'] },
  { prefix: 'acest', minLen: 5, clues: ['aceclofenac', 'paracetamol', 'serratiopeptidase'] },
  { prefix: 'acecl', minLen: 5, clues: ['aceclofenac'] },
  { prefix: 'parac', minLen: 5, clues: ['paracetamol'] },
  { prefix: 'acetam', minLen: 5, clues: ['paracetamol', 'acetaminophen'] },
  { prefix: 'ibupr', minLen: 5, clues: ['ibuprofen'] },
  { prefix: 'cetir', minLen: 5, clues: ['cetirizine'] },
  { prefix: 'metfo', minLen: 5, clues: ['metformin'] },
  { prefix: 'atorv', minLen: 5, clues: ['atorvastatin'] },
  { prefix: 'salbu', minLen: 5, clues: ['salbutamol'] },
  { prefix: 'albut', minLen: 5, clues: ['salbutamol'] },
  { prefix: 'ondan', minLen: 5, clues: ['ondansetron'] },
];

export function normalizeIndianQuery(rawQuery: string): QueryNormalization {
  const original = rawQuery.trim();
  let working = original.replace(/\s+/g, ' ').trim();
  const detected: SuffixHint[] = [];

  // Iteratively strip trailing Indian formulation suffixes (non-destructively; original is preserved)
  let stripped = true;
  let guard = 0;
  while (stripped && guard < 4) {
    stripped = false;
    guard++;
    for (const pat of INDIAN_SUFFIX_PATTERNS) {
      if (pat.re.test(working)) {
        const next = working.replace(pat.re, '').trim();
        if (next.length >= 2) {
          if (!detected.some((d) => d.suffix === pat.suffix)) {
            detected.push({ suffix: pat.suffix, hint: pat.hint });
          }
          working = next;
          stripped = true;
        }
      }
    }
  }

  const baseClean = working.replace(/[-_/]+$/, '').trim() || original;
  const clueSet = new Set<string>();
  const tokens = baseClean
    .toLowerCase()
    .replace(/[+\/,&()\-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  for (const tok of tokens) {
    const cleanTok = tok.replace(/[^a-z0-9]/g, '');
    if (KNOWN_INDIAN_SYNONYMS[cleanTok]) {
      for (const s of KNOWN_INDIAN_SYNONYMS[cleanTok]) clueSet.add(s);
    }
    for (const [alias, ingredients] of Object.entries(KNOWN_INDIAN_SYNONYMS)) {
      if (cleanTok.length >= 5 && similarityRatio(cleanTok, alias) >= 0.78) {
        for (const s of ingredients) clueSet.add(s);
      }
    }
    for (const stem of INDIAN_BRAND_STEM_CLUES) {
      if (cleanTok.length >= stem.minLen && cleanTok.startsWith(stem.prefix)) {
        for (const c of stem.clues) clueSet.add(c);
      }
    }
  }

  return {
    original_query: original,
    base_query: baseClean,
    detected_suffixes: detected,
    salt_clues: Array.from(clueSet),
    was_normalized: baseClean.toLowerCase() !== original.toLowerCase() || detected.length > 0,
  };
}

export function searchMedicinesRanked(
  rows: any[],
  rawQuery: string
): {
  exact_matches: RankedMedicineResult[];
  possible_matches: RankedMedicineResult[];
  suggestions: string[];
  normalization: QueryNormalization;
} {
  const normalization = normalizeIndianQuery(rawQuery);
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return {
      exact_matches: rows.map((row) => ({
        row,
        match_type: 'Exact Match',
        match_reason: 'Catalog listing',
        score: 1,
      })),
      possible_matches: [],
      suggestions: [],
      normalization,
    };
  }

  const qTokens = q
    .replace(/[+\/,&()\-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  // Expand known Indian brand/suffix/stem clues strictly as POSSIBLE / UNVERIFIED salt matches (never silently substituted)
  const expandedTokens = new Set<string>([...qTokens, ...normalization.salt_clues]);
  const suffixTag =
    normalization.detected_suffixes.length > 0
      ? ` (suffix detected: ${normalization.detected_suffixes.map((s) => s.suffix).join(', ')})`
      : '';

  const exact: RankedMedicineResult[] = [];
  const possible: RankedMedicineResult[] = [];
  const suggestionPool = new Set<string>();

  for (const row of rows) {
    const nameL = String(row.name || '').toLowerCase();
    const brandL = String(row.brand_name || '').toLowerCase();
    const genL = String(row.generic_name || '').toLowerCase();
    const ingL = String(row.active_ingredients || '').toLowerCase();
    const compL = String(row.composition || '').toLowerCase();
    const mfgL = String(row.manufacturer_name || '').toLowerCase();
    const fullHay = `${nameL} ${brandL} ${genL} ${ingL} ${compL} ${mfgL} ${String(row.category_slug || '')}`;

    // 1. Exact Match
    if (nameL === q || genL === q || nameL.startsWith(q) || genL.startsWith(q) || brandL.includes(q)) {
      exact.push({
        row,
        match_type: 'Exact Match',
        match_reason: 'Matches medicine name, generic name, or listed brand reference.',
        score: nameL === q || genL === q ? 100 : 92,
      });
      continue;
    }

    // 2. Direct Active Ingredient / Composition / Manufacturer Match
    const directTokenHits = qTokens.filter((t) => fullHay.includes(t));
    if (
      directTokenHits.length > 0 &&
      directTokenHits.some(
        (t) =>
          t.length >= 4 &&
          !/^(plus|tab|tabs|tablet|tablets|cap|caps|capsule|syrup|extra|forte|dsr|sr|xr|er|cr|mr|od|dt|md|sp)$/.test(t)
      )
    ) {
      exact.push({
        row,
        match_type: 'Active Ingredient Match',
        match_reason: `Matched term(s): ${directTokenHits.join(', ')}. Verify exact strength & brand label.`,
        score: 80 + directTokenHits.length * 4,
      });
      continue;
    }

    // 3. Expanded Indian Brand / Suffix / Salt-Stem Reference Match (explicitly marked Possible / Unverified!)
    const expandedHits = Array.from(expandedTokens).filter((t) => t.length >= 4 && !qTokens.includes(t) && fullHay.includes(t));
    if (expandedHits.length > 0) {
      possible.push({
        row,
        match_type: 'Possible / Unverified Salt Match',
        match_reason: `Possible / Unverified Salt Match for "${rawQuery}"${suffixTag} via salt clue (${expandedHits.join(', ')}) — verify strip composition.`,
        score: 65 + expandedHits.length * 5,
      });
      suggestionPool.add(row.name);
      continue;
    }

    // 4. Fuzzy Typo Match (Levenshtein on primary words against raw & suffix-stripped base query)
    const rowWords = `${nameL} ${genL} ${ingL}`
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);

    const fuzzyTokens = Array.from(
      new Set([
        ...qTokens,
        ...normalization.base_query
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 4),
      ])
    );

    let bestSim = 0;
    let bestWord = '';
    for (const qt of fuzzyTokens) {
      if (qt.length < 4 || /^(plus|tab|tabs|tablet|extra|forte|dsr|sr|xr|er|cr|mr|od|dt|md|sp)$/.test(qt)) continue;
      for (const rw of rowWords) {
        const sim = similarityRatio(qt, rw);
        if (sim > bestSim) {
          bestSim = sim;
          bestWord = rw;
        }
      }
    }
    if (bestSim >= 0.72) {
      possible.push({
        row,
        match_type: 'Possible / Unverified Salt Match',
        match_reason: `Similar spelling to "${bestWord}" (${Math.round(bestSim * 100)}% similarity)${suffixTag} — verify strip composition.`,
        score: Math.round(bestSim * 60),
      });
      suggestionPool.add(row.name);
    }
  }

  exact.sort((a, b) => b.score - a.score);
  possible.sort((a, b) => b.score - a.score);

  return {
    exact_matches: exact,
    possible_matches: possible.slice(0, 8),
    suggestions: Array.from(suggestionPool).slice(0, 5),
    normalization,
  };
}

let schedulerStarted = false;
export function startBackgroundScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;
  // Daily check (24h interval). Initial check is triggered manually or on admin request so startup stays fast.
  const DAILY_MS = 24 * 60 * 60 * 1000;
  setInterval(() => {
    void runDiscoveryCheck('daily-scheduler@medivision.local');
  }, DAILY_MS).unref?.();
}
