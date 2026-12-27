// Deduplicates near-identical OpenFDA SPL label records into one representative
// card per distinct product / formulation / route while preserving every variant,
// reference_id, set_id, effective_time, and DailyMed / OpenFDA source URL.

export interface OpenFdaGroup<T = any> {
  groupKey: string;
  primary: T;
  variants: T[];
  totalCount: number;
}

const MISSING_TEXT_RE = /^(?:not specified|not documented|verify label|see official label|unbranded\s*\/?\s*see label|none|n\/a|-)\b/i;

const TITLE_NOISE_WORDS = new Set([
  'drops',
  'drop',
  'eye',
  'ophthalmic',
  'solution',
  'lubricant',
  'lubricating',
  'tablet',
  'tablets',
  'tab',
  'tabs',
  'capsule',
  'capsules',
  'cap',
  'caps',
  'caplet',
  'caplets',
  'sterile',
  'liquid',
  'oral',
  'suspension',
  'susp',
  'syrup',
  'multidose',
  'multi',
  'dose',
  'single',
  'use',
  'preservative',
  'free',
  'vial',
  'vials',
  'bottle',
  'pack',
  'otc',
  'rx',
  'usp',
  'bp',
  'ip',
]);

function isMeaningful(val: unknown, minLen = 2): boolean {
  const s = String(val ?? '').trim();
  if (s.length < minLen) return false;
  if (MISSING_TEXT_RE.test(s) && s.length < 60) return false;
  return true;
}

function cleanBasic(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[®™©]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeProductTitle(rawTitle: unknown): string {
  const cleaned = cleanBasic(rawTitle);
  if (!cleaned) return '';
  const tokens = cleaned.split(' ').filter(Boolean);
  const filtered = tokens.filter((tok) => !TITLE_NOISE_WORDS.has(tok));
  return (filtered.length > 0 ? filtered : tokens).join(' ');
}

export function normalizeIngredientsKey(activeIngredients: unknown, genericName: unknown): string {
  const source = isMeaningful(activeIngredients) ? String(activeIngredients) : isMeaningful(genericName) ? String(genericName) : '';
  if (!source) return '';
  const parts = source
    .toLowerCase()
    .replace(/[®™©()[\]]/g, ' ')
    .split(/\s*(?:,|;|\+|&|\/|\band\b)\s*/i)
    .map((p) => p.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 2 && !MISSING_TEXT_RE.test(p));
  return Array.from(new Set(parts)).sort().join('|');
}

export function normalizeDosageFormKey(rawForm: unknown): string {
  if (!isMeaningful(rawForm)) return '';
  const parts = String(rawForm)
    .toLowerCase()
    .split(/\s*(?:,|;|\+|\/)\s*/)
    .map((p) => p.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p && !MISSING_TEXT_RE.test(p));

  const normalized = new Set<string>();
  for (const part of parts) {
    if (part === 'drops' || part === 'drop' || part === 'eye drops' || part === 'solution drops') {
      normalized.add('solution');
    } else if (part === 'tablets') {
      normalized.add('tablet');
    } else if (part === 'capsules') {
      normalized.add('capsule');
    } else if (part === 'caplets') {
      normalized.add('caplet');
    } else if (part === 'suspensions') {
      normalized.add('suspension');
    } else {
      normalized.add(part);
    }
  }
  return Array.from(normalized).sort().join('|');
}

export function normalizeRouteKey(rawRoute: unknown): string {
  if (!isMeaningful(rawRoute)) return '';
  const parts = String(rawRoute)
    .toLowerCase()
    .split(/\s*(?:,|;|\+|\/)\s*/)
    .map((p) => p.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p && !MISSING_TEXT_RE.test(p));
  return Array.from(new Set(parts)).sort().join('|');
}

function parseEffectiveTime(val: unknown): number {
  const digits = String(val ?? '').replace(/\D/g, '');
  if (digits.length < 8) return 0;
  const num = Number(digits.slice(0, 8));
  return Number.isFinite(num) ? num : 0;
}

export function formatEffectiveTime(val: unknown): string | null {
  const digits = String(val ?? '').replace(/\D/g, '');
  if (digits.length < 8) return null;
  const y = digits.slice(0, 4);
  const m = digits.slice(4, 6);
  const d = digits.slice(6, 8);
  return `${y}-${m}-${d}`;
}

export function scoreOpenFdaCompleteness(item: any): { score: number; dateNum: number; textLen: number } {
  let score = 0;
  if (isMeaningful(item?.uses, 20)) score += 3;
  if (isMeaningful(item?.warnings, 12)) score += 2;
  if (isMeaningful(item?.side_effects, 12)) score += 2;
  if (isMeaningful(item?.dosage_form)) score += 2;
  if (isMeaningful(item?.route)) score += 2;
  if (isMeaningful(item?.active_ingredients)) score += 2;
  if (isMeaningful(item?.generic_name)) score += 1;
  if (isMeaningful(item?.manufacturer)) score += 1;
  if (item?.set_id) score += 1;

  const textLen =
    (isMeaningful(item?.uses) ? String(item.uses).length : 0) +
    (isMeaningful(item?.warnings) ? String(item.warnings).length : 0) +
    (isMeaningful(item?.side_effects) ? String(item.side_effects).length : 0);

  return {
    score,
    dateNum: parseEffectiveTime(item?.effective_time),
    textLen,
  };
}

function compareCandidates(a: any, b: any): number {
  const sa = scoreOpenFdaCompleteness(a);
  const sb = scoreOpenFdaCompleteness(b);
  if (sb.score !== sa.score) return sb.score - sa.score;
  if (sb.dateNum !== sa.dateNum) return sb.dateNum - sa.dateNum;
  if (sb.textLen !== sa.textLen) return sb.textLen - sa.textLen;
  return String(a?.reference_id || '').localeCompare(String(b?.reference_id || ''));
}

interface InternalBucket<T> {
  groupKey: string;
  titleKey: string;
  ingredientKey: string;
  formKey: string;
  routeKey: string;
  items: T[];
}

function compatibleValue(a: string, b: string): boolean {
  if (a === b) return true;
  if (!a || !b) return true;
  return false;
}

export function groupOpenFdaLabels<T = any>(items: T[]): OpenFdaGroup<T>[] {
  if (!Array.isArray(items) || items.length === 0) return [];

  // Deduplicate exact same reference_id first so identical records never duplicate
  const seenIds = new Set<string>();
  const uniqueItems: T[] = [];
  for (const raw of items as any[]) {
    const refId = String(raw?.reference_id || '').trim();
    if (refId) {
      if (seenIds.has(refId)) continue;
      seenIds.add(refId);
    }
    uniqueItems.push(raw);
  }

  // Sort richest/most recent records first so complete metadata anchors each bucket
  uniqueItems.sort(compareCandidates);

  const buckets: InternalBucket<T>[] = [];

  for (const raw of uniqueItems as any[]) {
    const titleKey = normalizeProductTitle(raw?.brand_name) || normalizeProductTitle(raw?.generic_name);
    const ingredientKey = normalizeIngredientsKey(raw?.active_ingredients, raw?.generic_name);
    const formKey = normalizeDosageFormKey(raw?.dosage_form);
    const routeKey = normalizeRouteKey(raw?.route);

    // Primary match: exact normalized title + ingredients + dosage form + route
    // Fallback merge: if one record is missing dosage_form/route/ingredients metadata,
    // still collapse it into an existing bucket with the exact same normalized title
    // as long as no known dosage form/route/ingredient conflicts.
    const existing = buckets.find((b) => {
      if (!titleKey || b.titleKey !== titleKey) return false;
      return (
        compatibleValue(b.ingredientKey, ingredientKey) &&
        compatibleValue(b.formKey, formKey) &&
        compatibleValue(b.routeKey, routeKey)
      );
    });

    if (existing) {
      if (!existing.ingredientKey && ingredientKey) existing.ingredientKey = ingredientKey;
      if (!existing.formKey && formKey) existing.formKey = formKey;
      if (!existing.routeKey && routeKey) existing.routeKey = routeKey;
      existing.items.push(raw);
    } else {
      const groupKey = `${titleKey || raw?.reference_id || buckets.length}::${ingredientKey}::${formKey}::${routeKey}`;
      buckets.push({
        groupKey,
        titleKey,
        ingredientKey,
        formKey,
        routeKey,
        items: [raw],
      });
    }
  }

  return buckets.map((bucket) => {
    const sorted = [...bucket.items].sort(compareCandidates);
    const [primary, ...variants] = sorted;
    return {
      groupKey: bucket.groupKey,
      primary,
      variants,
      totalCount: sorted.length,
    };
  });
}
