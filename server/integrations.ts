// Live public medical API adapters (OpenFDA, RxNorm, DailyMed) and honest official status adapters
// for Indian government registries & authorized pharmacy platforms (zero scraping, zero fabricated URLs/prices).

export interface LiveOpenFdaLabel {
  reference_id: string;
  set_id: string | null;
  brand_name: string;
  generic_name: string;
  active_ingredients: string;
  manufacturer: string;
  dosage_form: string;
  route: string;
  uses: string;
  warnings: string;
  side_effects: string;
  dosage_info: string;
  drug_interactions: string;
  storage: string;
  pregnancy_warning: string;
  effective_time: string | null;
  source_url: string;
}

export interface LiveRxNormResult {
  rxcui: string;
  name: string;
  name_unavailable?: boolean;
  synonym: string;
  tty: string;
  source_url: string;
}

export interface LiveDailyMedResult {
  setid: string;
  title: string;
  published_date: string;
  source_url: string;
}

// Common Indian INN <-> USAN name mappings so Indian medicine searches resolve properly on US FDA / RxNorm
const INN_TO_USAN_MAP: Record<string, string> = {
  paracetamol: 'acetaminophen',
  salbutamol: 'albuterol',
  adrenaline: 'epinephrine',
  noradrenaline: 'norepinephrine',
  frusemide: 'furosemide',
  lignocaine: 'lidocaine',
  glibenclamide: 'glyburide',
  pethidine: 'meperidine',
  hyoscine: 'scopolamine',
  chlorpheniramine: 'chlorpheniramine maleate',
  amoxycillin: 'amoxicillin',
  cotrimoxazole: 'sulfamethoxazole trimethoprim',
};

export function mapToInternationalTerm(raw: string): string {
  const lower = raw.trim().toLowerCase();
  for (const [inn, usan] of Object.entries(INN_TO_USAN_MAP)) {
    if (lower === inn || lower.includes(inn)) {
      return lower.replace(inn, usan);
    }
  }
  return raw.trim();
}

function firstText(arr: unknown, fallback = 'Not specified in retrieved official label.'): string {
  if (!Array.isArray(arr) || arr.length === 0) return fallback;
  const val = String(arr[0] ?? '').replace(/\s+/g, ' ').trim();
  return val ? val.slice(0, 1200) : fallback;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 9000): Promise<{ status: number; data: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'MediVisionAI/1.0 (Educational Platform)' },
    });
    if (res.status === 404) {
      return { status: 404, data: null };
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return { status: res.status, data: await res.json() };
  } finally {
    clearTimeout(timer);
  }
}

function mapOpenFdaResults(results: any[]): LiveOpenFdaLabel[] {
  return results.map((r: any) => {
    const ofda = r.openfda || {};
    const setId = r.set_id || null;
    return {
      reference_id: r.id || setId || `FDA-${Date.now()}`,
      set_id: setId,
      brand_name: Array.isArray(ofda.brand_name) ? ofda.brand_name[0] : 'Unbranded / See Label',
      generic_name: Array.isArray(ofda.generic_name) ? ofda.generic_name[0] : 'Not specified',
      active_ingredients: Array.isArray(ofda.substance_name)
        ? ofda.substance_name.join(', ')
        : firstText(r.active_ingredient, 'See official label'),
      manufacturer: Array.isArray(ofda.manufacturer_name) ? ofda.manufacturer_name[0] : 'Not specified',
      dosage_form: Array.isArray(ofda.dosage_form) ? ofda.dosage_form.join(', ') : 'Verify label',
      route: Array.isArray(ofda.route) ? ofda.route.join(', ') : 'Verify label',
      uses: firstText(r.indications_and_usage || r.purpose),
      warnings: firstText(r.warnings || r.warnings_and_cautions),
      side_effects: firstText(r.adverse_reactions),
      dosage_info: firstText(r.dosage_and_administration),
      drug_interactions: firstText(r.drug_interactions, 'Not documented in retrieved label section.'),
      storage: firstText(r.storage_and_handling, 'Verify product carton storage instructions.'),
      pregnancy_warning: firstText(r.pregnancy || r.pregnancy_or_breast_feeding, 'Consult a healthcare professional.'),
      effective_time: r.effective_time || null,
      source_url: setId
        ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`
        : 'https://open.fda.gov/apis/drug/label/',
    };
  });
}

// Graceful OpenFDA search: handles HTTP 404 NOT_FOUND cleanly (no crash), maps Indian INN -> USAN,
// and retries by primary ingredient tokens for combination queries.
export async function searchOpenFdaLabels(
  query: string,
  limit = 5
): Promise<{ items: LiveOpenFdaLabel[]; error: string | null; queried_term: string; note: string | null }> {
  const cleaned = mapToInternationalTerm(query).replace(/[^a-zA-Z0-9\s\-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return { items: [], error: null, queried_term: '', note: null };

  const safeLimit = Math.min(Math.max(limit, 1), 10);
  const trySearch = async (term: string) => {
    const encoded = encodeURIComponent(`"${term}"`);
    const url = `https://api.fda.gov/drug/label.json?search=(openfda.brand_name:${encoded}+openfda.generic_name:${encoded}+openfda.substance_name:${encoded})&limit=${safeLimit}`;
    return fetchJsonWithTimeout(url);
  };

  try {
    let resp = await trySearch(cleaned);
    let usedTerm = cleaned;
    let note: string | null = null;

    if (resp.status === 404) {
      // Try first meaningful token (useful for strength/combo strings like "Paracetamol 500mg" or "Amoxicillin Clavulanate")
      const tokens = cleaned
        .split(/\s+/)
        .filter((t) => t.length >= 4 && !/^(plus|forte|tab|tabs|tablet|tablets|cap|caps|syrup|mg|mcg|ml|extra|sr|er|xr|dt|sp)$/i.test(t));
      for (const tok of tokens.slice(0, 2)) {
        const retry = await trySearch(tok);
        if (retry.status === 200 && Array.isArray(retry.data?.results) && retry.data.results.length > 0) {
          resp = retry;
          usedTerm = tok;
          note = `No exact US FDA label matched "${query}". Showing closest international ingredient reference for "${tok}".`;
          break;
        }
      }
    }

    if (resp.status === 404) {
      return {
        items: [],
        error: null,
        queried_term: usedTerm,
        note: `"${query}" was not found in the US FDA label registry (normal for many India-specific brand names). Check the active ingredients / salt composition printed on the strip.`,
      };
    }

    const results = Array.isArray(resp.data?.results) ? resp.data.results : [];
    return { items: mapOpenFdaResults(results), error: null, queried_term: usedTerm, note };
  } catch (err: any) {
    return { items: [], error: err?.message || 'OpenFDA connection failed', queried_term: cleaned, note: null };
  }
}

const ADULT_OR_TABLET_QUERY_RE = /\b(tab|tabs|tablet|tablets|cap|caps|capsule|capsules|duo|625|500|875|1000|adult|forte|dsr|sr|xr|er|cr|mr|od)\b/i;
const PEDIATRIC_OR_LIQUID_QUERY_RE = /\b(pediatric|paediatric|infant|child|kid|kids|syrup|suspension|susp|drops|drop|oral solution|solution|elixir|powder|granule|es-600|dry syrup)\b/i;
const OTHER_FORMULATION_LABEL_RE = /\b(suspension|powder|syrup|drops|oral solution|granule|elixir|es[\s-]*600|pediatric|paediatric|infant|chewable)\b/i;

export function partitionOpenFdaByQuery(
  items: LiveOpenFdaLabel[],
  query: string
): {
  primary_items: LiveOpenFdaLabel[];
  other_items: LiveOpenFdaLabel[];
  formulation_filter_applied: boolean;
} {
  const q = query.trim();
  const shouldSeparate = ADULT_OR_TABLET_QUERY_RE.test(q) && !PEDIATRIC_OR_LIQUID_QUERY_RE.test(q);
  if (!shouldSeparate || items.length === 0) {
    return { primary_items: items, other_items: [], formulation_filter_applied: false };
  }

  const primary_items: LiveOpenFdaLabel[] = [];
  const other_items: LiveOpenFdaLabel[] = [];
  for (const item of items) {
    const labelMeta = `${item.brand_name} ${item.dosage_form} ${item.route} ${item.generic_name}`;
    if (OTHER_FORMULATION_LABEL_RE.test(labelMeta)) {
      other_items.push(item);
    } else {
      primary_items.push(item);
    }
  }
  return {
    primary_items,
    other_items,
    formulation_filter_applied: other_items.length > 0,
  };
}

export async function fetchRecentOpenFdaUpdates(limit = 6): Promise<{ items: LiveOpenFdaLabel[]; error: string | null }> {
  const safeLimit = Math.min(Math.max(limit, 1), 12);
  const url = `https://api.fda.gov/drug/label.json?sort=effective_time:desc&limit=${safeLimit}`;
  try {
    const resp = await fetchJsonWithTimeout(url, 10000);
    if (resp.status === 404 || !resp.data) return { items: [], error: null };
    const results = Array.isArray(resp.data?.results) ? resp.data.results : [];
    const filtered = results.filter((r: any) => r.openfda?.generic_name?.length || r.openfda?.brand_name?.length);
    return { items: mapOpenFdaResults(filtered), error: null };
  } catch (err: any) {
    return { items: [], error: err?.message || 'Unable to reach OpenFDA feed' };
  }
}

export async function searchRxNorm(query: string): Promise<{
  items: LiveRxNormResult[];
  suggestions: string[];
  error: string | null;
}> {
  const cleaned = mapToInternationalTerm(query).trim();
  if (!cleaned) return { items: [], suggestions: [], error: null };
  try {
    const [drugsResp, approxResp, spellResp] = await Promise.all([
      fetchJsonWithTimeout(`https://rxnav.nlm.nih.gov/REST/drugs.json?name=${encodeURIComponent(cleaned)}`),
      fetchJsonWithTimeout(`https://rxnav.nlm.nih.gov/REST/approximateTerm.json?term=${encodeURIComponent(cleaned)}&maxEntries=4`),
      fetchJsonWithTimeout(`https://rxnav.nlm.nih.gov/REST/spellingsuggestions.json?name=${encodeURIComponent(cleaned)}`),
    ]);

    const items: LiveRxNormResult[] = [];
    const seen = new Set<string>();

    const groups = Array.isArray(drugsResp.data?.drugGroup?.conceptGroup) ? drugsResp.data.drugGroup.conceptGroup : [];
    for (const group of groups) {
      const props = Array.isArray(group?.conceptProperties) ? group.conceptProperties : [];
      for (const p of props.slice(0, 6)) {
        const rxcui = String(p.rxcui || '');
        if (!rxcui || seen.has(rxcui) || items.length >= 10) continue;
        seen.add(rxcui);
        const rawName = String(p.name || '').trim();
        const hasRealName = Boolean(rawName) && !/^RxCUI\s+\d+$/i.test(rawName);
        items.push({
          rxcui,
          name: hasRealName ? rawName : '',
          name_unavailable: !hasRealName,
          synonym: String(p.synonym || ''),
          tty: String(p.tty || group.tty || ''),
          source_url: `https://rxnav.nlm.nih.gov/REST/rxcui/${encodeURIComponent(rxcui)}/properties.json`,
        });
      }
    }

    if (items.length === 0) {
      const candidates = Array.isArray(approxResp.data?.approximateGroup?.candidate)
        ? approxResp.data.approximateGroup.candidate
        : [];
      const approxList: Array<{ rxcui: string; rawName: string }> = [];
      for (const c of candidates) {
        const rxcui = String(c.rxcui || '').trim();
        if (!rxcui || seen.has(rxcui) || approxList.length >= 6) continue;
        seen.add(rxcui);
        const rawName = String(c.name || '').trim();
        approxList.push({ rxcui, rawName });
      }

      // Resolve human-readable concept names via properties.json so we never show "RxCUI <id>" as the Name
      const resolved = await Promise.all(
        approxList.map(async ({ rxcui, rawName }): Promise<LiveRxNormResult> => {
          const source_url = `https://rxnav.nlm.nih.gov/REST/rxcui/${encodeURIComponent(rxcui)}/properties.json`;
          if (rawName && !/^RxCUI\s+\d+$/i.test(rawName)) {
            return {
              rxcui,
              name: rawName,
              name_unavailable: false,
              synonym: '',
              tty: 'Approximate',
              source_url,
            };
          }
          try {
            const propResp = await fetchJsonWithTimeout(source_url, 4500);
            const props = propResp.data?.properties || {};
            const resolvedName = String(props.name || '').trim();
            const resolvedTty = String(props.tty || '').trim();
            const resolvedSyn = String(props.synonym || '').trim();
            const valid = Boolean(resolvedName) && !/^RxCUI\s+\d+$/i.test(resolvedName);
            return {
              rxcui,
              name: valid ? resolvedName : '',
              name_unavailable: !valid,
              synonym: resolvedSyn,
              tty: resolvedTty || 'Approximate',
              source_url,
            };
          } catch {
            return {
              rxcui,
              name: '',
              name_unavailable: true,
              synonym: '',
              tty: 'Approximate',
              source_url,
            };
          }
        })
      );
      items.push(...resolved);
    }

    const suggestionsRaw = spellResp.data?.suggestionGroup?.suggestionList?.suggestion;
    const suggestions: string[] = Array.isArray(suggestionsRaw) ? suggestionsRaw.slice(0, 6).map(String) : [];

    return { items, suggestions, error: null };
  } catch (err: any) {
    return { items: [], suggestions: [], error: err?.message || 'RxNorm lookup failed' };
  }
}

export async function searchDailyMed(query: string, limit = 5): Promise<{ items: LiveDailyMedResult[]; error: string | null }> {
  const cleaned = mapToInternationalTerm(query).trim();
  if (!cleaned) return { items: [], error: null };
  const safeLimit = Math.min(Math.max(limit, 1), 8);
  const url = `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?drug_name=${encodeURIComponent(cleaned)}&page=1&pagesize=${safeLimit}`;
  try {
    const resp = await fetchJsonWithTimeout(url, 8000);
    const list = Array.isArray(resp.data?.data) ? resp.data.data : [];
    const items: LiveDailyMedResult[] = list.map((d: any) => ({
      setid: String(d.setid || ''),
      title: String(d.title || 'DailyMed SPL Document'),
      published_date: String(d.published_date || ''),
      source_url: `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(String(d.setid || ''))}`,
    }));
    return { items, error: null };
  } catch (err: any) {
    return { items: [], error: err?.message || 'DailyMed lookup failed' };
  }
}

export interface IntegrationAdapterStatus {
  id: string;
  name: string;
  region: string;
  configured: boolean;
  mode: 'live_public_api' | 'credentials_required' | 'official_portal_only';
  required_env: string[];
  official_url: string;
  message: string;
}

export function getIntegrationStatuses(): IntegrationAdapterStatus[] {
  const abdmReady = Boolean(process.env.ABDM_CLIENT_ID && process.env.ABDM_CLIENT_SECRET);
  return [
    {
      id: 'abdm',
      name: 'ABDM Drug Registry (India)',
      region: 'India',
      configured: abdmReady,
      mode: 'credentials_required',
      required_env: ['ABDM_CLIENT_ID', 'ABDM_CLIENT_SECRET', 'ABDM_DRUG_REGISTRY_BASE_URL'],
      official_url: 'https://drugregistry.abdm.gov.in/',
      message: abdmReady
        ? 'Credentials detected; sandbox adapter ready for authorized token exchange.'
        : 'Pending onboarding credentials. No simulated ABDM responses are returned.',
    },
    {
      id: 'cdsco',
      name: 'CDSCO Regulatory Portal',
      region: 'India',
      configured: false,
      mode: 'official_portal_only',
      required_env: [],
      official_url: 'https://cdsco.gov.in/',
      message: 'No open public JSON API; linked as official regulatory verification reference.',
    },
    {
      id: 'nppa',
      name: 'NPPA Pharma Sahi Daam',
      region: 'India',
      configured: false,
      mode: 'official_portal_only',
      required_env: [],
      official_url: 'https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine',
      message: 'Government ceiling price portal. No public REST API; prices are never estimated or invented.',
    },
    {
      id: 'pvpi',
      name: 'IPC / PvPI Adverse Drug Reaction',
      region: 'India',
      configured: false,
      mode: 'official_portal_only',
      required_env: [],
      official_url: 'https://www.ipc.gov.in/PvPI/adr.html',
      message: 'Direct official ADR reporting and pharmacovigilance safety resource.',
    },
    {
      id: 'janaushadhi',
      name: 'PMBI Jan Aushadhi Portfolio',
      region: 'India',
      configured: false,
      mode: 'official_portal_only',
      required_env: [],
      official_url: 'https://janaushadhi.gov.in/product-portfolio/product-view-list',
      message: 'Official affordable generic portfolio reference. No unauthorized scraping performed.',
    },
    {
      id: 'tata1mg',
      name: 'Tata 1mg Pharmacy',
      region: 'India',
      configured: Boolean(process.env.TATA1MG_API_KEY),
      mode: 'credentials_required',
      required_env: ['TATA1MG_API_KEY'],
      official_url: 'https://www.1mg.com/',
      message: process.env.TATA1MG_API_KEY
        ? 'API key present; commercial endpoint specification required to activate live stock/price.'
        : 'Authorized commercial API required. Only official search portal link is displayed.',
    },
    {
      id: 'apollo',
      name: 'Apollo Pharmacy',
      region: 'India',
      configured: Boolean(process.env.APOLLO_PHARMACY_API_KEY),
      mode: 'credentials_required',
      required_env: ['APOLLO_PHARMACY_API_KEY'],
      official_url: 'https://www.apollopharmacy.in/',
      message: process.env.APOLLO_PHARMACY_API_KEY
        ? 'API key present; commercial endpoint specification required.'
        : 'Authorized commercial API required. Only official search portal link is displayed.',
    },
    {
      id: 'pharmeasy',
      name: 'PharmEasy',
      region: 'India',
      configured: Boolean(process.env.PHARMEASY_API_KEY),
      mode: 'credentials_required',
      required_env: ['PHARMEASY_API_KEY'],
      official_url: 'https://pharmeasy.in/',
      message: process.env.PHARMEASY_API_KEY
        ? 'API key present; commercial endpoint specification required.'
        : 'Authorized commercial API required. Only official search portal link is displayed.',
    },
    {
      id: 'netmeds',
      name: 'Netmeds',
      region: 'India',
      configured: Boolean(process.env.NETMEDS_API_KEY),
      mode: 'credentials_required',
      required_env: ['NETMEDS_API_KEY'],
      official_url: 'https://www.netmeds.com/',
      message: process.env.NETMEDS_API_KEY
        ? 'API key present; commercial endpoint specification required.'
        : 'Authorized commercial API required. Only official search portal link is displayed.',
    },
    {
      id: 'openfda',
      name: 'OpenFDA Drug Label API',
      region: 'International (US)',
      configured: true,
      mode: 'live_public_api',
      required_env: [],
      official_url: 'https://open.fda.gov/apis/drug/label/',
      message: 'Live public API active (handles 404 NOT_FOUND cleanly + Indian INN to USAN mapping).',
    },
    {
      id: 'rxnorm',
      name: 'NLM RxNorm API',
      region: 'International (US)',
      configured: true,
      mode: 'live_public_api',
      required_env: [],
      official_url: 'https://www.nlm.nih.gov/research/umls/rxnorm/',
      message: 'Live public API active with approximate match and spelling suggestions.',
    },
    {
      id: 'dailymed',
      name: 'NLM DailyMed SPL',
      region: 'International (US)',
      configured: true,
      mode: 'live_public_api',
      required_env: [],
      official_url: 'https://dailymed.nlm.nih.gov/',
      message: 'Live public SPL search active alongside official label document links.',
    },
  ];
}
