import { ArrowRight, CheckCircle2, ChevronDown, ChevronUp, ExternalLink, Globe, Info, Loader2, Search, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { IndianCatalogResults } from '../components/IndianCatalogResults';
import { VoiceButton } from '../components/VoiceButton';
import { useApp } from '../context/AppContext';
import { useTeluguTranslations, type TranslatableEntry } from '../hooks/useTeluguTranslations';
import { apiFetch, formatDate, safeExternalUrl, verificationColorClass } from '../lib/api';
import { formatEffectiveTime, groupOpenFdaLabels, type OpenFdaGroup } from '../lib/openfdaDedupe';
import type { Category, Medicine, QueryNormalization } from '../types';

const DEFAULT_OFFICIAL_PORTALS = [
  {
    id: 'cdsco',
    name: 'CDSCO India',
    url: 'https://cdsco.gov.in/',
    note: 'Central Drugs Standard Control Organisation approval records.',
  },
  {
    id: 'nppa',
    name: 'NPPA Pharma Sahi Daam',
    url: 'https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine',
    note: 'Official ceiling price lookup — live price unavailable here.',
  },
  {
    id: 'janaushadhi',
    name: 'PMBI Jan Aushadhi',
    url: 'https://janaushadhi.gov.in/',
    note: 'Official Government of India generic medicine portfolio.',
  },
  {
    id: 'abdm',
    name: 'ABDM Drug Registry',
    url: 'https://drugregistry.abdm.gov.in/',
    note: 'Official National Health Authority drug registry portal.',
  },
];

const CARD_OFFICIAL_LINKS = [
  { id: 'cdsco', url: 'https://cdsco.gov.in/' },
  { id: 'nppa', url: 'https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine' },
  { id: 'janaushadhi', url: 'https://janaushadhi.gov.in/' },
  { id: 'abdm', url: 'https://drugregistry.abdm.gov.in/' },
] as const;

const SALT_NOISE_RE = /\b(hydrochloride|hcl|sulfate|sulphate|sodium|potassium|calcium|magnesium|maleate|besylate|tartrate|citrate|phosphate|acetate|dihydrate|trihydrate|monohydrate|clavulanate|ip|bp|usp|tablet|tablets|capsule|capsules|syrup|suspension|injection|drops|oral|dry|powder|mg|mcg|ml|gm|g|iu)\b/gi;
const ADULT_OR_TABLET_QUERY_RE = /\b(tab|tabs|tablet|tablets|cap|caps|capsule|capsules|duo|625|500|875|1000|adult|forte|dsr|sr|xr|er|cr|mr|od)\b/i;
const PEDIATRIC_OR_LIQUID_QUERY_RE = /\b(pediatric|paediatric|infant|child|kid|kids|syrup|suspension|susp|drops|drop|oral solution|solution|elixir|powder|granule|es-600|dry syrup)\b/i;
const OTHER_FORMULATION_LABEL_RE = /\b(suspension|powder|syrup|drops|oral solution|granule|elixir|es[\s-]*600|pediatric|paediatric|infant|chewable)\b/i;

function extractSaltTokens(med: Medicine): string[] {
  const raw = String(med.active_ingredients || med.generic_name || '').toLowerCase();
  if (!raw) return [];
  const parts = raw
    .split(/\s*(?:\+|\/|,|&|\band\b)\s*/i)
    .map((part) =>
      part
        .replace(SALT_NOISE_RE, ' ')
        .replace(/\b\d+(?:\.\d+)?\b/g, ' ')
        .replace(/[^a-z\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((tok) => tok.length >= 3);
  return Array.from(new Set(parts));
}

function interpolate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}

export function SearchPage() {
  const { route, navigate, lang, t } = useApp();
  const [query, setQuery] = useState(route.query || '');
  const [activeQuery, setActiveQuery] = useState(route.query || '');
  const [category, setCategory] = useState(route.category || 'all');
  const [rxFilter, setRxFilter] = useState<'all' | 'rx' | 'otc'>('all');
  const [verification, setVerification] = useState('all');
  const [sort, setSort] = useState('name_asc');
  const [categories, setCategories] = useState<Category[]>([]);
  const [exactMatches, setExactMatches] = useState<Medicine[]>([]);
  const [possibleMatches, setPossibleMatches] = useState<Medicine[]>([]);
  const [normalization, setNormalization] = useState<QueryNormalization | null>(null);
  const [didYouMean, setDidYouMean] = useState<string[]>([]);
  const [autocomplete, setAutocomplete] = useState<Array<{ slug: string; name: string; strength: string; match_type: string }>>([]);
  const [showAc, setShowAc] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Live OpenFDA + RxNorm + DailyMed lookup state (also auto-triggered when no direct local match)
  const [activeTab, setActiveTab] = useState<'local' | 'live'>('local');
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveData, setLiveData] = useState<any>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [autoTriggered, setAutoTriggered] = useState(false);
  const [showSingleSalt, setShowSingleSalt] = useState(false);
  const [showOtherFormulations, setShowOtherFormulations] = useState(false);
  const [expandedFdaGroups, setExpandedFdaGroups] = useState<Record<string, boolean>>({});

  const searchSeqRef = useRef(0);
  const liveSeqRef = useRef(0);
  const filterInitializedRef = useRef(false);

  useEffect(() => {
    void apiFetch<{ categories: Category[] }>('/api/categories')
      .then((d) => setCategories(d.categories))
      .catch(() => {});
  }, []);

  const runLiveLookup = async (overrideQ?: string, switchToLiveTab = false, isAuto = false) => {
    const q = (overrideQ ?? query).trim();
    if (q.length < 2) {
      if (!isAuto) setLiveError(t.liveMinCharsError);
      return;
    }
    if (switchToLiveTab) setActiveTab('live');
    setAutoTriggered(isAuto);
    setShowAc(false);
    setShowOtherFormulations(false);
    setExpandedFdaGroups({});
    setLiveLoading(true);
    setLiveError(null);
    const seq = ++liveSeqRef.current;
    try {
      const data = await apiFetch(`/api/live-lookup?q=${encodeURIComponent(q)}`);
      if (seq === liveSeqRef.current) {
        setLiveData(data);
      }
    } catch (err: any) {
      if (seq === liveSeqRef.current) {
        setLiveError(err?.message || 'Live public API lookup failed.');
      }
    } finally {
      if (seq === liveSeqRef.current) {
        setLiveLoading(false);
      }
    }
  };

  const fetchMedicines = async (overrideQ?: string) => {
    const q = (overrideQ ?? query).trim();
    setActiveQuery(q);
    setLoading(true);
    setError(null);
    setShowAc(false);
    liveSeqRef.current += 1;
    setLiveLoading(false);
    setLiveData(null);
    setLiveError(null);
    setAutoTriggered(false);
    setShowSingleSalt(false);
    setShowOtherFormulations(false);

    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (category && category !== 'all') params.set('category', category);
    if (rxFilter !== 'all') params.set('rx', rxFilter);
    if (verification !== 'all') params.set('verification', verification);
    params.set('sort', sort);

    const seq = ++searchSeqRef.current;
    try {
      const data = await apiFetch<{
        medicines: Medicine[];
        exact_matches?: Medicine[];
        possible_matches?: Medicine[];
        suggestions?: string[];
        normalization?: QueryNormalization;
      }>(`/api/medicines?${params.toString()}`);

      if (seq !== searchSeqRef.current) return;

      const exact = data.exact_matches ?? data.medicines ?? [];
      const possible = data.possible_matches ?? [];
      setExactMatches(exact);
      setPossibleMatches(possible);
      setDidYouMean(data.suggestions ?? []);
      setNormalization(data.normalization ?? null);

      // Automatically query /api/live-lookup whenever a search returns no direct exact/ingredient match
      if (q.length >= 2 && exact.length === 0) {
        void runLiveLookup(q, false, true);
      }
    } catch (err: any) {
      if (seq === searchSeqRef.current) {
        setError(err?.message || 'Unable to load medicines.');
      }
    } finally {
      if (seq === searchSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (route.query !== undefined) {
      setQuery(route.query);
      void fetchMedicines(route.query);
    }
    if (route.category !== undefined) setCategory(route.category);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.query, route.category]);

  useEffect(() => {
    if (!filterInitializedRef.current) {
      filterInitializedRef.current = true;
      if (route.query !== undefined) return;
    }
    void fetchMedicines();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, rxFilter, verification, sort]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2 || activeTab !== 'local') {
      setAutocomplete([]);
      return;
    }
    const timer = setTimeout(() => {
      void apiFetch<{ suggestions: Array<{ slug: string; name: string; strength: string; match_type: string }> }>(
        `/api/medicines/autocomplete?q=${encodeURIComponent(trimmed)}`
      )
        .then((d) => setAutocomplete(d.suggestions || []))
        .catch(() => setAutocomplete([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [query, activeTab]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeTab === 'live') void runLiveLookup(undefined, true, false);
    else void fetchMedicines();
  };

  const matchLabel = (mt?: string) => {
    if (mt === 'Active Ingredient Match') return t.activeIngredientMatch;
    if (mt === 'Possible / Unverified Salt Match' || mt === 'Possible Match') {
      return t.tierBShortBadge;
    }
    return t.exactMatch;
  };

  const localizedVerificationStatus = (status: string) => {
    if (status === 'Verified') return t.statusVerified;
    if (status === 'Partially Verified') return t.statusPartial;
    if (status === 'Pending Verification') return t.statusPending;
    return status;
  };

  const officialLinkLabel = (id: (typeof CARD_OFFICIAL_LINKS)[number]['id']) => {
    if (id === 'cdsco') return t.portalShortCdsco;
    if (id === 'nppa') return t.portalShortNppa;
    if (id === 'janaushadhi') return t.portalShortJanAushadhi;
    return t.portalShortAbdm;
  };

  const renderOfficialActionLinks = () => (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5">
      <span className="text-[11px] font-semibold text-slate-500">
        {t.verifyOfficialLabel}
      </span>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {CARD_OFFICIAL_LINKS.map((link) => {
          const href = safeExternalUrl(link.url);
          if (!href) return null;
          return (
            <a
              key={link.id}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0f4c75] hover:text-teal-800 hover:underline whitespace-nowrap"
            >
              {officialLinkLabel(link.id)}
              <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
            </a>
          );
        })}
      </div>
    </div>
  );

  // Group redundant single-salt cards behind a toggle whenever a matching combination card is already shown
  const { primaryPossible, redundantSingleSalt } = useMemo(() => {
    const allShown = [...exactMatches, ...possibleMatches];
    const comboSaltSets = allShown
      .map((med) => extractSaltTokens(med))
      .filter((tokens) => tokens.length >= 2);

    if (comboSaltSets.length === 0) {
      return { primaryPossible: possibleMatches, redundantSingleSalt: [] as Medicine[] };
    }

    const isCoveredByCombo = (singleSalt: string): boolean =>
      comboSaltSets.some((combo) =>
        combo.some(
          (c) =>
            c === singleSalt ||
            (singleSalt.length >= 5 && c.startsWith(singleSalt.slice(0, 5))) ||
            (c.length >= 5 && singleSalt.startsWith(c.slice(0, 5)))
        )
      );

    const primary: Medicine[] = [];
    const redundant: Medicine[] = [];
    for (const med of possibleMatches) {
      const tokens = extractSaltTokens(med);
      if (tokens.length === 1 && isCoveredByCombo(tokens[0])) {
        redundant.push(med);
      } else {
        primary.push(med);
      }
    }
    return { primaryPossible: primary, redundantSingleSalt: redundant };
  }, [exactMatches, possibleMatches]);

  // Cached server-side everyday Telugu translation for card descriptions + OpenFDA/DailyMed extracts
  const translationEntries = useMemo<TranslatableEntry[]>(() => {
    if (lang !== 'te') return [];
    const list: TranslatableEntry[] = [];
    const visibleLocal = [...exactMatches, ...primaryPossible, ...(showSingleSalt ? redundantSingleSalt : [])].slice(0, 18);
    for (const med of visibleLocal) {
      if (med.uses) list.push({ key: `m:${med.id}:uses`, text: med.uses });
      if (med.available_forms) list.push({ key: `m:${med.id}:form`, text: med.available_forms });
      if (med.match_reason && activeQuery) list.push({ key: `m:${med.id}:reason`, text: med.match_reason });
    }
    if (liveData) {
      const fdaGroups = groupOpenFdaLabels(liveData.openfda?.items || []);
      for (const group of fdaGroups.slice(0, 8)) {
        const item = group.primary;
        const id = String(item.reference_id || '');
        if (item.uses) list.push({ key: `fda:${id}:uses`, text: String(item.uses).slice(0, 600) });
        if (item.warnings) list.push({ key: `fda:${id}:warn`, text: String(item.warnings).slice(0, 280) });
        if (item.side_effects) list.push({ key: `fda:${id}:se`, text: String(item.side_effects).slice(0, 280) });
        if (item.dosage_form && item.dosage_form !== 'Verify label') list.push({ key: `fda:${id}:form`, text: item.dosage_form });
        if (item.route && item.route !== 'Verify label') list.push({ key: `fda:${id}:route`, text: item.route });
      }
      const dmItems: any[] = liveData.dailymed?.items || [];
      for (const d of dmItems.slice(0, 5)) {
        if (d.title) list.push({ key: `dm:${d.setid}:title`, text: d.title });
      }
    }
    return list;
  }, [lang, exactMatches, primaryPossible, redundantSingleSalt, showSingleSalt, activeQuery, liveData]);

  const teTrans = useTeluguTranslations(lang, translationEntries);

  const portalNoteFor = (p: any): string => {
    if (p.id === 'abdm') return t.portalNoteAbdm;
    if (p.id === 'cdsco') return t.portalNoteCdsco;
    if (p.id === 'nppa') return t.portalNoteNppa;
    if (p.id === 'janaushadhi') return t.portalNoteJanAushadhi;
    return String(p.note || '');
  };

  const renderLocalCard = (med: Medicine, isTierB = false) => {
    const isCatalogFullyVerified = med.overall_verification_status === 'Verified';
    return (
      <article
        key={`${isTierB ? 'b' : 'a'}-${med.id}`}
        className={`flex min-w-0 flex-col rounded-xl border bg-white p-4 sm:p-5 text-left transition-colors ${
          isTierB
            ? 'border-slate-200 hover:border-sky-500'
            : isCatalogFullyVerified
            ? 'border-emerald-200/80 hover:border-teal-600'
            : 'border-slate-200 hover:border-teal-600'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-xs">
          {isTierB ? (
            <span className="inline-flex min-w-0 items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 leading-snug">
              <Info className="h-3 w-3 shrink-0" />
              <span className="break-words">{t.tierBShortBadge}</span>
            </span>
          ) : isCatalogFullyVerified ? (
            <span className="inline-flex min-w-0 items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 leading-snug">
              <ShieldCheck className="h-3 w-3 shrink-0" />
              <span className="break-words">{t.tierACatalogVerified}</span>
            </span>
          ) : (
            <span className="inline-flex min-w-0 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 leading-snug">
              <span className="break-words">{t.tierACatalogRecord}</span>
            </span>
          )}
          <span className="shrink-0 text-[11px] font-medium text-slate-500">
            {med.rx_required ? t.rxRequiredBadge : t.otcBadge}
          </span>
        </div>

        <button
          type="button"
          onClick={() => navigate({ page: 'medicine', slug: med.slug })}
          className="group mt-2.5 cursor-pointer text-left focus:outline-none"
        >
          <h2 className="font-display break-words text-lg font-semibold text-slate-900 group-hover:text-[#0f4c75]">
            {med.name}
          </h2>
          <p className="mt-0.5 break-words text-xs font-medium text-slate-600">{med.generic_name}</p>
        </button>

        {/* Clear structured Active Ingredient, Form & Strength specs */}
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-[11px]">
          <div className="col-span-2 min-w-0">
            <dt className="text-slate-400">{t.specActiveIngredient}</dt>
            <dd className="break-words font-medium text-slate-800">{med.active_ingredients || med.generic_name}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-slate-400">{t.specForm}</dt>
            <dd className="break-words font-medium text-slate-700">
              {med.available_forms ? teTrans.getText(`m:${med.id}:form`, med.available_forms) : t.verifyPackLabel}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-slate-400">{t.specStrength}</dt>
            <dd className="break-words font-mono font-medium text-slate-800">{med.strength || t.verifyPackLabel}</dd>
          </div>
        </dl>

        {med.match_reason && activeQuery && (
          <p className="mt-2 text-[11px] leading-snug text-slate-500">
            {teTrans.getText(`m:${med.id}:reason`, med.match_reason)}
          </p>
        )}

        <p className="mt-2 line-clamp-2 flex-1 text-sm leading-relaxed text-slate-600">
          {teTrans.getText(`m:${med.id}:uses`, med.uses)}
        </p>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 text-xs">
          <span className={`font-medium ${verificationColorClass(med.overall_verification_status)}`}>
            {isTierB ? `${t.recordVerificationLabel}: ` : ''}
            {localizedVerificationStatus(med.overall_verification_status)}
          </span>
          <button
            type="button"
            onClick={() => navigate({ page: 'medicine', slug: med.slug })}
            className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#0f4c75] hover:text-teal-800 hover:underline"
          >
            {t.viewDetailsBtn}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </article>
    );
  };

  const renderOpenFdaCard = (group: OpenFdaGroup, retrievedAt: string, muted = false) => {
    const item = group.primary;
    const id = String(item.reference_id || '');
    const formText = item.dosage_form === 'Verify label' ? t.verifyPackLabel : teTrans.getText(`fda:${id}:form`, item.dosage_form);
    const routeText = item.route === 'Verify label' ? t.verifyPackLabel : teTrans.getText(`fda:${id}:route`, item.route);
    const usesText = teTrans.getText(`fda:${id}:uses`, String(item.uses || '').slice(0, 600));
    const warnText = teTrans.getText(`fda:${id}:warn`, String(item.warnings || '').slice(0, 280));
    const seText = teTrans.getText(`fda:${id}:se`, String(item.side_effects || '').slice(0, 280));
    const cardFailed = lang === 'te' && !teTrans.showOriginal && (teTrans.failedKeys[`fda:${id}:uses`] || teTrans.failedKeys[`fda:${id}:warn`]);
    const labelDate = formatEffectiveTime(item.effective_time);
    const isExpanded = Boolean(expandedFdaGroups[group.groupKey]);
    const variantCount = group.variants.length;

    return (
      <article
        key={group.groupKey}
        className={`rounded-xl border p-5 ${muted ? 'border-slate-200 bg-slate-50/70' : 'border-slate-200 bg-white'}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="inline-flex items-center rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                {t.tierCShortBadge}
              </span>
              <span className="break-words">
                {t.openfdaIntlRefLabel} · {formText} · {routeText}
              </span>
            </div>
            <h4 className="font-display mt-1.5 break-words text-base font-bold text-slate-900">{item.brand_name}</h4>
            <p className="break-words text-xs font-medium text-slate-600">
              {item.generic_name} — {item.manufacturer}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {lang === 'te' && (
              <button
                type="button"
                onClick={() => teTrans.setShowOriginal((prev) => !prev)}
                className="cursor-pointer rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {teTrans.showOriginal ? t.showTeluguTranslation : t.showOriginalEnglish}
              </button>
            )}
            {safeExternalUrl(item.source_url) && (
              <a
                href={item.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-teal-700 hover:underline"
              >
                {t.openSource} <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
        {cardFailed && (
          <p className="mt-2 text-[11px] text-slate-500">{t.translationFallbackNote}</p>
        )}
        <p className="mt-2.5 text-sm leading-relaxed text-slate-700">{usesText}</p>
        <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600 md:grid-cols-2">
          <div><strong>{t.medWarnings}:</strong> {warnText}</div>
          <div><strong>{t.medSideEffects}:</strong> {seText}</div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="font-mono text-[11px] text-slate-400">
            {t.refLabel}: {item.reference_id}
            {labelDate ? ` · ${t.effectiveLabel}: ${labelDate}` : ''}
            {` · ${t.retrievedLabel} ${formatDate(retrievedAt)} · ${t.priceUnavailable}`}
          </div>
          {variantCount > 0 && (
            <button
              type="button"
              aria-expanded={isExpanded}
              onClick={() =>
                setExpandedFdaGroups((prev) => ({
                  ...prev,
                  [group.groupKey]: !prev[group.groupKey],
                }))
              }
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-[#0f4c75] transition-colors hover:border-[#0f4c75] hover:bg-sky-50 whitespace-nowrap"
            >
              <span>
                {interpolate(
                  isExpanded ? t.hideMoreVariantsTemplate : t.showMoreVariantsTemplate,
                  { count: String(variantCount) }
                )}
              </span>
              {isExpanded ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              )}
            </button>
          )}
        </div>

        {variantCount > 0 && isExpanded && (
          <div className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-slate-50/80 px-3.5">
            {group.variants.map((variant: any, idx: number) => {
              const vDate = formatEffectiveTime(variant.effective_time);
              const vForm = variant.dosage_form === 'Verify label' ? t.verifyPackLabel : variant.dosage_form;
              const vRoute = variant.route === 'Verify label' ? t.verifyPackLabel : variant.route;
              return (
                <div
                  key={`${variant.reference_id || idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">
                      {variant.brand_name}
                      {variant.manufacturer && variant.manufacturer !== 'Not specified' && (
                        <span className="ml-1.5 font-normal text-slate-500">— {variant.manufacturer}</span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      {variant.generic_name} · {vForm} · {vRoute}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                      {t.refLabel}: {variant.reference_id}
                      {variant.set_id ? ` · ${t.dailymedLabelTag}: ${variant.set_id}` : ''}
                      {vDate ? ` · ${t.effectiveLabel}: ${vDate}` : ''}
                    </div>
                  </div>
                  {safeExternalUrl(variant.source_url) && (
                    <a
                      href={variant.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 font-semibold text-teal-700 hover:underline whitespace-nowrap"
                    >
                      {t.openSource} <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </article>
    );
  };

  const renderLiveResultsSection = () => {
    const portals = liveData?.official_portals || DEFAULT_OFFICIAL_PORTALS.map((p) => ({ ...p, retrieved_at: liveData?.retrieved_at || new Date().toISOString() }));
    const openFdaItems: any[] = liveData?.openfda?.items || [];
    const liveQ = String(liveData?.query || activeQuery || '');
    const clientShouldSeparate = ADULT_OR_TABLET_QUERY_RE.test(liveQ) && !PEDIATRIC_OR_LIQUID_QUERY_RE.test(liveQ);

    let primaryOpenFda: any[] = Array.isArray(liveData?.openfda?.primary_items) ? liveData.openfda.primary_items : [];
    let otherOpenFda: any[] = Array.isArray(liveData?.openfda?.other_items) ? liveData.openfda.other_items : [];
    if (!Array.isArray(liveData?.openfda?.primary_items) || !Array.isArray(liveData?.openfda?.other_items)) {
      if (clientShouldSeparate && openFdaItems.length > 0) {
        primaryOpenFda = [];
        otherOpenFda = [];
        for (const item of openFdaItems) {
          const meta = `${item.brand_name || ''} ${item.dosage_form || ''} ${item.route || ''} ${item.generic_name || ''}`;
          if (OTHER_FORMULATION_LABEL_RE.test(meta)) otherOpenFda.push(item);
          else primaryOpenFda.push(item);
        }
      } else {
        primaryOpenFda = openFdaItems;
        otherOpenFda = [];
      }
    }

    const primaryGroups = groupOpenFdaLabels(primaryOpenFda);
    const otherGroups = groupOpenFdaLabels(otherOpenFda);
    const totalShownGroups = primaryGroups.length + otherGroups.length;
    const totalRawOpenFda = primaryOpenFda.length + otherOpenFda.length;
    const totalGroupedDuplicates = Math.max(0, totalRawOpenFda - totalShownGroups);

    const rxItems = liveData?.rxnorm?.items || [];
    const rxSuggestions: string[] = liveData?.rxnorm?.suggestions || [];
    const dmItems = liveData?.dailymed?.items || [];

    const openFdaNote = (() => {
      if (!liveData?.openfda?.note) return null;
      const noteType = liveData.openfda.note_type;
      const term = liveData.fallback_term_used || liveData.openfda.queried_term || '';
      if (noteType === 'not_found_india' || (openFdaItems.length === 0 && !liveData.openfda.error)) {
        return interpolate(t.openfdaNotFoundIndiaTemplate, { query: liveData.query });
      }
      if (noteType === 'fallback_term' && term) {
        return interpolate(t.openfdaFallbackNoteTemplate, { query: liveData.query, term });
      }
      return String(liveData.openfda.note);
    })();

    return (
      <div className="space-y-7">
        {liveLoading && (
          <div className="flex items-center gap-2.5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3.5 text-sm text-sky-900">
            <Loader2 className="h-4 w-4 animate-spin shrink-0 text-[#0f4c75]" />
            <span>{autoTriggered ? t.autoLiveChecking : t.liveSearching}</span>
          </div>
        )}

        {liveError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{liveError}</div>
        )}

        {liveData && !liveLoading && (
          <>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-700">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                  {t.tierCExternalRef}
                </span>
                <span>{t.tierCNote}</span>
              </div>
              <div className="mt-1.5 font-mono text-[11px] text-slate-500">
                {t.originalQueryLabel}: “{liveData.query}”
                {liveData.fallback_term_used ? ` · ${t.fallbackSaltNote}: “${liveData.fallback_term_used}”` : ''}
                {` · ${t.retrievedLabel} ${formatDate(liveData.retrieved_at)}`}
              </div>
            </div>

            {/* OpenFDA Labels (deduplicated per distinct product / ingredient / form / route) */}
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-lg font-bold text-slate-900">{t.openfdaHeading}</h3>
                {totalGroupedDuplicates > 0 && (
                  <span className="text-xs text-slate-500">
                    {interpolate(t.dedupedSummaryTemplate, {
                      shown: String(totalShownGroups),
                      grouped: String(totalGroupedDuplicates),
                    })}
                  </span>
                )}
              </div>
              {openFdaNote && (
                <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900">
                  {openFdaNote}
                </div>
              )}
              {liveData.openfda?.error ? (
                <p className="mt-2 text-sm text-slate-600">{t.openfdaErrorPrefix} {liveData.openfda.error}</p>
              ) : openFdaItems.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">{t.liveEmpty}</p>
              ) : (
                <div className="mt-3 space-y-3">
                  {primaryGroups.length > 0 ? (
                    primaryGroups.map((group) => renderOpenFdaCard(group, liveData.retrieved_at, false))
                  ) : (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                      {t.noPrimaryFormulationsNote}
                    </div>
                  )}

                  {otherGroups.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white">
                      <button
                        type="button"
                        aria-expanded={showOtherFormulations}
                        onClick={() => setShowOtherFormulations((prev) => !prev)}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <span>
                          {t.otherFormulationsHeading} ({otherGroups.length})
                        </span>
                        {showOtherFormulations ? (
                          <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                        )}
                      </button>
                      {showOtherFormulations && (
                        <div className="space-y-3 border-t border-slate-200 p-4">
                          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                            {t.otherFormulationsHint}
                          </p>
                          {otherGroups.map((group) => renderOpenFdaCard(group, liveData.retrieved_at, true))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* RxNorm */}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-lg font-bold text-slate-900">{t.rxnormHeading}</h3>
                <span className="inline-flex items-center rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {t.tierCShortBadge}
                </span>
              </div>
              {rxSuggestions.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-700">{t.rxnormSuggestions}</span>
                  {rxSuggestions.map((sug: string) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => {
                        setQuery(sug);
                        void runLiveLookup(sug, activeTab === 'live', false);
                      }}
                      className="cursor-pointer rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 font-medium text-teal-800 hover:bg-teal-100"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              )}
              {rxItems.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">{t.rxnormEmpty}</p>
              ) : (
                <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5">{t.colRxCui}</th>
                        <th className="px-4 py-2.5">{t.colName}</th>
                        <th className="px-4 py-2.5">{t.colType}</th>
                        <th className="px-4 py-2.5 text-right">{t.colSource}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rxItems.map((r: any) => {
                        const rawName = String(r.name || '').trim();
                        const hasRealName = Boolean(rawName) && !r.name_unavailable && !/^RxCUI\s+\d+$/i.test(rawName);
                        return (
                          <tr key={r.rxcui} className="hover:bg-slate-50">
                            <td className="px-4 py-2 font-mono text-xs tabular-nums text-slate-700">{r.rxcui}</td>
                            <td className={`px-4 py-2 ${hasRealName ? 'text-slate-900' : 'italic text-slate-500'}`}>
                              {hasRealName ? rawName : t.rxnormUnlabeledConcept}
                            </td>
                            <td className="px-4 py-2 font-mono text-xs text-slate-500">{r.tty}</td>
                            <td className="px-4 py-2 text-right">
                              {safeExternalUrl(r.source_url) && (
                                <a href={r.source_url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-teal-700 hover:underline">
                                  {t.open}
                                </a>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* DailyMed SPL */}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-lg font-bold text-slate-900">{t.dailymedHeading}</h3>
                <span className="inline-flex items-center rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {t.tierCShortBadge}
                </span>
              </div>
              {dmItems.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">{t.dailymedEmpty}</p>
              ) : (
                <div className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                  {dmItems.map((d: any) => (
                    <div key={d.setid} className="flex flex-wrap items-center justify-between gap-2 p-4">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900">
                          {teTrans.getText(`dm:${d.setid}:title`, d.title)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {t.dailymedLabelTag} · {d.published_date || formatDate(liveData.retrieved_at)}
                        </div>
                      </div>
                      {safeExternalUrl(d.source_url) && (
                        <a href={d.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline">
                          {t.openSource} <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* Official Indian Verification Portals (always honest, never fake prices or badges) */}
        <section>
          <h3 className="font-display text-base font-bold text-slate-900">{t.officialPortalsHeading}</h3>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {portals.map((p: any) => (
              <a
                key={p.id}
                href={safeExternalUrl(p.url) || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-teal-600"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-slate-900">{p.name}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                </div>
                <p className="mt-1.5 flex-1 text-xs leading-relaxed text-slate-600">{portalNoteFor(p)}</p>
                <div className="mt-2 font-mono text-[10px] text-slate-400">
                  {t.checkedLabel} {formatDate(p.retrieved_at)}
                </div>
              </a>
            ))}
          </div>
        </section>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">{t.searchTitle}</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-600">{t.searchSubtitle}</p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('local')}
            className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'local' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.localCatalogTab}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('live');
              if (query.trim().length >= 2 && !liveData && !liveLoading) {
                void runLiveLookup(query, true, false);
              }
            }}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'live' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            {t.liveExternalTab}
          </button>
        </div>
      </div>

      {/* Search Bar with Autocomplete & Voice */}
      <form onSubmit={handleSubmit} className="relative mt-6">
        <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white p-1.5 focus-within:border-teal-700">
          <Search className="ml-2 h-4 w-4 shrink-0 text-slate-400" />
          <input
            type="text"
            value={query}
            onFocus={() => setShowAc(true)}
            onBlur={() => setTimeout(() => setShowAc(false), 180)}
            onChange={(e) => {
              setQuery(e.target.value);
              setShowAc(true);
            }}
            placeholder={t.searchPlaceholder}
            className="w-full min-w-0 bg-transparent px-1 py-1.5 text-sm text-slate-900 focus:outline-none"
          />
          <VoiceButton
            language={lang}
            onTranscript={(text) => {
              setQuery(text);
              if (activeTab === 'live') void runLiveLookup(text, true, false);
              else void fetchMedicines(text);
            }}
          />
          <button
            type="submit"
            className="cursor-pointer rounded-lg bg-[#0f4c75] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[#0c3554] whitespace-nowrap shrink-0"
          >
            {activeTab === 'live' ? t.queryLiveButton : t.searchMedicine}
          </button>
        </div>

        {showAc && autocomplete.length > 0 && activeTab === 'local' && (
          <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
            {autocomplete.map((s) => (
              <button
                key={s.slug}
                type="button"
                onMouseDown={() => navigate({ page: 'medicine', slug: s.slug })}
                className="flex w-full cursor-pointer items-center justify-between gap-3 border-b border-slate-100 px-4 py-2.5 text-left text-sm last:border-b-0 hover:bg-slate-50"
              >
                <span className="truncate font-medium text-slate-900">
                  {s.name} <span className="font-mono text-xs text-slate-500">{s.strength}</span>
                </span>
                <span className="shrink-0 text-[11px] font-medium text-teal-700">{matchLabel(s.match_type)}</span>
              </button>
            ))}
          </div>
        )}
      </form>

      {activeTab === 'local' ? (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label={t.filterCategory}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="all">{t.filterAll} ({t.filterCategory})</option>
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
              {(['all', 'otc', 'rx'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setRxFilter(v)}
                  className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    rxFilter === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {v === 'all' ? t.filterAll : v === 'rx' ? t.filterRxOnly : t.filterOtc}
                </button>
              ))}
            </div>

            <select
              value={verification}
              onChange={(e) => setVerification(e.target.value)}
              aria-label={t.colStatus}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="all">{t.filterStatusAll}</option>
              <option value="Verified">{t.statusVerified}</option>
              <option value="Partially Verified">{t.statusPartial}</option>
              <option value="Pending Verification">{t.statusPending}</option>
            </select>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              aria-label={t.sortLabel}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="name_asc">{t.sortNameAsc}</option>
              <option value="name_desc">{t.sortNameDesc}</option>
              <option value="verified_first">{t.sortVerified}</option>
              <option value="updated_desc">{t.sortUpdated}</option>
            </select>
          </div>

          {renderOfficialActionLinks()}

          {/* Non-destructive Indian formulation suffix normalization info */}
          {activeQuery && normalization?.was_normalized && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <Info className="h-4 w-4 shrink-0 text-[#0f4c75]" />
                {t.suffixHintHeading}
              </div>
              <p className="mt-1">
                {t.originalQueryLabel}: <strong>“{normalization.original_query}”</strong> → {t.baseNameLabel}: <strong className="font-mono">{normalization.base_query}</strong>
                {normalization.salt_clues.length > 0 && (
                  <>
                    {' '}· {t.saltClueLabel}: <span className="font-medium text-[#0f4c75]">{normalization.salt_clues.join(', ')}</span>
                  </>
                )}
              </p>
              {normalization.detected_suffixes.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 text-[11px] text-slate-600">
                  {normalization.detected_suffixes.map((s) => (
                    <li key={s.suffix}>
                      <span className="font-mono font-semibold text-slate-800">-{s.suffix}</span>:{' '}
                      {t.suffixHints[s.suffix] || s.hint}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {didYouMean.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="font-semibold">{t.didYouMean}</span>
              {didYouMean.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => {
                    setQuery(sug);
                    void fetchMedicines(sug);
                  }}
                  className="cursor-pointer rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 font-medium text-teal-800 hover:bg-teal-100"
                >
                  {sug}
                </button>
              ))}
            </div>
          )}

          <div className="mt-6 space-y-6">
            <IndianCatalogResults query={activeQuery} lang={lang} />
            {lang === 'te' && (teTrans.loading || teTrans.translatedCount > 0 || teTrans.hasAnyFailure) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-2">
                  {teTrans.loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0f4c75]" />}
                  {teTrans.loading
                    ? t.translatingToTelugu
                    : teTrans.hasAnyFailure && !teTrans.translatedCount
                    ? t.translationFallbackNote
                    : t.translatedAutoNote}
                </span>
                <button
                  type="button"
                  onClick={() => teTrans.setShowOriginal((prev) => !prev)}
                  className="cursor-pointer rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  {teTrans.showOriginal ? t.showTeluguTranslation : t.showOriginalEnglish}
                </button>
              </div>
            )}
            {loading ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="h-44 animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
                ))}
              </div>
            ) : error ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">{error}</div>
            ) : (
              <>
                {exactMatches.length > 0 && (
                  <section>
                    {activeQuery && (() => {
                      const allExactVerified = exactMatches.every((m) => m.overall_verification_status === 'Verified');
                      return (
                        <div className="mb-3 flex flex-wrap items-center gap-2">
                          <h2 className="font-display text-base font-bold text-slate-900">
                            {t.exactMatchesHeading} ({exactMatches.length})
                          </h2>
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                              allExactVerified
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-slate-50 text-slate-700'
                            }`}
                          >
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            {allExactVerified ? t.tierACatalogVerified : t.tierACatalogRecord}
                          </span>
                        </div>
                      );
                    })()}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {exactMatches.map((med) => renderLocalCard(med, false))}
                    </div>
                  </section>
                )}

                {possibleMatches.length > 0 && (
                  <section>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-slate-700">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0f4c75]" />
                        <div className="min-w-0 leading-snug">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-display text-sm font-bold text-slate-900">
                              {t.relatedSaltHeading} ({primaryPossible.length})
                            </h2>
                            <span className="inline-flex items-center rounded border border-sky-200 bg-white px-2 py-0.5 text-[11px] font-medium text-sky-800">
                              {t.tierBReferenceMatch}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">{t.relatedSaltNote}</p>
                        </div>
                      </div>
                      {redundantSingleSalt.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowSingleSalt((prev) => !prev)}
                          className="cursor-pointer shrink-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          {showSingleSalt
                            ? t.hideSingleSaltClues
                            : `${t.showSingleSaltClues} (${redundantSingleSalt.length})`}
                        </button>
                      )}
                    </div>
                    {primaryPossible.length > 0 && (
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                        {primaryPossible.map((med) => renderLocalCard(med, true))}
                      </div>
                    )}
                    {redundantSingleSalt.length > 0 && showSingleSalt && (
                      <div className="mt-4">
                        <p className="mb-2 text-[11px] text-slate-500">{t.singleSaltCluesNote}</p>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                          {redundantSingleSalt.map((med) => renderLocalCard(med, true))}
                        </div>
                      </div>
                    )}
                  </section>
                )}

                {!activeQuery && exactMatches.length === 0 && possibleMatches.length === 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
                    <p className="text-sm font-medium text-slate-700">{t.noFilterMatches}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setCategory('all');
                        setRxFilter('all');
                        setVerification('all');
                      }}
                      className="mt-3 cursor-pointer rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {t.resetFilters}
                    </button>
                  </div>
                )}

                {/* Auto-triggered live public registry cards + official Indian portals when no direct local match */}
                {activeQuery && exactMatches.length === 0 && (
                  <section className="space-y-4 border-t border-slate-200 pt-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-display text-lg font-bold text-slate-900">
                        {t.liveExternalTab}
                      </h2>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => navigate({ page: 'compare' })}
                          className="cursor-pointer rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                        >
                          {t.checkPricesPortal}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setQuery('');
                            setCategory('all');
                            setRxFilter('all');
                            setVerification('all');
                            void fetchMedicines('');
                          }}
                          className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {t.resetFilters}
                        </button>
                      </div>
                    </div>
                    {renderLiveResultsSection()}
                  </section>
                )}

                {/* Optional quick action when direct matches already exist */}
                {activeQuery.length >= 2 && exactMatches.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-5 py-3.5 text-xs text-slate-600">
                    <span>{t.tryLiveButton}</span>
                    <div className="flex flex-wrap items-center gap-4">
                      <button
                        type="button"
                        onClick={() => navigate({ page: 'compare' })}
                        className="cursor-pointer font-semibold text-teal-800 hover:underline"
                      >
                        {t.checkPricesPortal} →
                      </button>
                      <button
                        type="button"
                        onClick={() => void runLiveLookup(activeQuery, true, false)}
                        className="cursor-pointer font-semibold text-[#0f4c75] hover:underline"
                      >
                        {t.liveExternalTab} →
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      ) : (
        <div className="mt-6">{renderLiveResultsSection()}</div>
      )}
    </div>
  );
}
