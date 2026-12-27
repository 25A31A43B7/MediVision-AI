import { ArrowLeft, Bookmark, BookmarkCheck, ChevronDown, ChevronUp, ExternalLink, Loader2, MessageSquare, ShieldAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { useTeluguTranslations, type TranslatableEntry } from '../hooks/useTeluguTranslations';
import { apiFetch, formatDate, safeExternalUrl, verificationColorClass } from '../lib/api';
import type { MedicineDetailResponse } from '../types';

export function MedicineDetailPage() {
  const { route, navigate, user, addRecentlyViewed, askAssistant, lang, t } = useApp();
  const [data, setData] = useState<MedicineDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showAllStores, setShowAllStores] = useState(false);

  const slug = route.slug || '';

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    void apiFetch<MedicineDetailResponse>(`/api/medicines/${encodeURIComponent(slug)}`)
      .then((res) => {
        setData(res);
        addRecentlyViewed({
          slug: res.medicine.slug,
          name: res.medicine.name,
          generic_name: res.medicine.generic_name,
          strength: res.medicine.strength,
        });
      })
      .catch((err: any) => setError(err?.message || 'Unable to load medicine details.'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const toggleSave = async () => {
    if (!data) return;
    if (!user) {
      navigate({ page: 'auth' });
      return;
    }
    setSaving(true);
    try {
      if (data.is_saved) {
        await apiFetch(`/api/user/saved/${data.medicine.id}`, { method: 'DELETE' });
        setData({ ...data, is_saved: false });
      } else {
        await apiFetch(`/api/user/saved/${data.medicine.id}`, { method: 'POST' });
        setData({ ...data, is_saved: true });
      }
    } finally {
      setSaving(false);
    }
  };

  const translationEntries = useMemo<TranslatableEntry[]>(() => {
    if (lang !== 'te' || !data) return [];
    const med = data.medicine;
    const list: TranslatableEntry[] = [
      { key: 'uses', text: med.uses },
      { key: 'benefits', text: med.benefits },
      { key: 'mechanism', text: med.mechanism_of_action },
      { key: 'side_effects', text: med.side_effects },
      { key: 'serious_side_effects', text: med.serious_side_effects },
      { key: 'precautions', text: med.precautions },
      { key: 'contraindications', text: med.contraindications },
      { key: 'drug_interactions', text: med.drug_interactions },
      { key: 'food_interactions', text: med.food_interactions },
      { key: 'warnings', text: med.warnings },
      { key: 'dosage_info', text: med.dosage_info },
      { key: 'pregnancy_warning', text: med.pregnancy_warning },
      { key: 'storage', text: med.storage },
      { key: 'available_forms', text: med.available_forms },
      { key: 'route', text: med.route },
      { key: 'pack_size', text: med.pack_size },
      { key: 'indian_approval_status', text: med.indian_approval_status },
      { key: 'intl_reference_status', text: med.intl_reference_status },
      { key: 'source_summary', text: med.source_summary },
    ];
    (med.faqs || []).forEach((f, idx) => {
      list.push({ key: `faq:${idx}:q`, text: f.q });
      list.push({ key: `faq:${idx}:a`, text: f.a });
    });
    (data.prices || []).forEach((pr) => {
      if (pr.note) list.push({ key: `pr:${pr.id}:note`, text: pr.note });
    });
    (data.equivalents || []).forEach((eq) => {
      if (eq.reason) list.push({ key: `eq:${eq.medicine_id}:reason`, text: eq.reason });
    });
    (data.field_verifications || []).forEach((fv) => {
      if (fv.conflict_note) list.push({ key: `fv:${fv.id}:note`, text: fv.conflict_note });
    });
    return list;
  }, [lang, data]);

  const teTrans = useTeluguTranslations(lang, translationEntries);

  const localizeStatus = (status: string) => {
    if (status === 'Verified') return t.statusVerified;
    if (status === 'Partially Verified') return t.statusPartial;
    if (status === 'Pending Verification') return t.statusPending;
    if (status === 'Source Unavailable') return t.statusSourceUnavailable;
    if (status === 'Conflicting Information') return t.statusConflicting;
    return status;
  };

  const localizePriceType = (pt: string) => {
    if (pt === 'Manufacturer MRP') return t.priceTypeMfg;
    if (pt === 'NPPA Ceiling Price') return t.priceTypeNppa;
    if (pt === 'Jan Aushadhi Published MRP') return t.priceTypeJanAushadhi;
    if (pt === 'Pharmacy Selling Price') return t.priceTypePharmacy;
    return pt;
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="h-10 w-72 animate-pulse rounded bg-slate-200" />
        <div className="mt-6 h-64 animate-pulse rounded-xl bg-slate-100" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center sm:px-6">
        <h1 className="font-display text-2xl font-bold text-slate-900">{t.noLocalMatches}</h1>
        <p className="mt-2 text-sm text-slate-600">{error}</p>
        <button
          type="button"
          onClick={() => navigate({ page: 'search' })}
          className="mt-6 cursor-pointer rounded-lg bg-[#0f4c75] px-5 py-2.5 text-sm font-semibold text-white"
        >
          {t.backToSearch}
        </button>
      </div>
    );
  }

  const { medicine: m, field_verifications, prices, buy_links, equivalents, version_history } = data;

  const clinicalSections: Array<{ key: string; title: string; subtitle?: string; body: string }> = [
    { key: 'uses', title: t.medUses, body: m.uses },
    { key: 'benefits', title: t.medBenefits, body: m.benefits },
    { key: 'mechanism', title: t.medHowItWorks, body: m.mechanism_of_action },
    { key: 'side_effects', title: t.medSideEffects, subtitle: t.subSideEffects, body: m.side_effects },
    { key: 'serious_side_effects', title: t.medSeriousSideEffects, subtitle: t.subSeriousSideEffects, body: m.serious_side_effects },
    { key: 'precautions', title: t.medPrecautions, subtitle: t.subPrecautions, body: m.precautions },
    { key: 'contraindications', title: t.medContraindications, subtitle: t.subContraindications, body: m.contraindications },
    { key: 'drug_interactions', title: t.medInteractions, subtitle: t.subInteractions, body: m.drug_interactions },
    { key: 'food_interactions', title: t.medFoodInteractions, body: m.food_interactions },
    { key: 'warnings', title: t.medWarnings, body: m.warnings },
    { key: 'dosage_info', title: t.medDosage, subtitle: t.subDosage, body: m.dosage_info },
    { key: 'pregnancy_warning', title: t.medPregnancy, body: m.pregnancy_warning },
    { key: 'storage', title: t.medStorage, body: m.storage },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate({ page: 'search' })}
          className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          {t.backToSearch}
        </button>

        {lang === 'te' && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            {teTrans.loading && (
              <span className="inline-flex items-center gap-1.5 text-[#0f4c75]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t.translatingToTelugu}
              </span>
            )}
            {!teTrans.loading && teTrans.hasAnyFailure && !teTrans.translatedCount && (
              <span className="text-slate-500">{t.translationFallbackNote}</span>
            )}
            <button
              type="button"
              onClick={() => teTrans.setShowOriginal((prev) => !prev)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {teTrans.showOriginal ? t.showTeluguTranslation : t.showOriginalEnglish}
            </button>
          </div>
        )}
      </div>

      {/* Header Dossier (scientific names/strengths preserved verbatim) */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="text-xs text-slate-500">
              <span className="capitalize">{m.category_slug.replace('-', ' ')}</span>
              <span aria-hidden="true"> · </span>
              <span>{teTrans.getText('route', m.route)}</span>
              <span aria-hidden="true"> · </span>
              <span>{m.rx_required ? t.rxRequiredBadge : t.otcBadge}</span>
              <span aria-hidden="true"> · </span>
              <span className={`font-semibold ${verificationColorClass(m.overall_verification_status)}`}>
                {localizeStatus(m.overall_verification_status)}
              </span>
            </div>
            <h1 className="font-display mt-2 text-3xl font-bold tracking-tight text-slate-900">{m.name}</h1>
            <p className="mt-1 text-base text-slate-600">
              {t.medGenericLabel}: <strong className="font-semibold text-slate-900">{m.generic_name}</strong> · {t.medBrandLabel}: {m.brand_name}
            </p>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              {teTrans.getText('source_summary', m.source_summary)} · <span className="font-mono">v{m.version}</span> · {formatDate(m.updated_at)}
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void toggleSave()}
              disabled={saving}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              {data.is_saved ? <BookmarkCheck className="h-4 w-4 text-teal-700" /> : <Bookmark className="h-4 w-4" />}
              {data.is_saved ? t.saved : t.save}
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'body3d', medicineName: m.name })}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              {t.medAdmeLink}
            </button>
            <button
              type="button"
              onClick={() =>
                askAssistant(
                  lang === 'te'
                    ? `${m.name} (${m.strength}) గురించి సులభమైన తెలుగులో చెప్పండి: దేనికి వాడతారు, వచ్చే సమస్యలు, జాగ్రత్తలు మరియు ఇతర మందులతో సమస్యలు.`
                    : `Explain ${m.name} (${m.strength}) in simple words: uses, side effects, precautions, and interactions.`
                )
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#0f4c75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3554]"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {t.askAssistant}
            </button>
          </div>
        </div>

        <dl className="mt-8 grid grid-cols-1 gap-x-8 gap-y-4 border-t border-slate-200 pt-6 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-slate-500">{t.medComposition}</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{m.active_ingredients}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{t.scanStrength}</dt>
            <dd className="mt-0.5 font-mono font-medium text-slate-900">{m.strength}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{t.medForm}</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{teTrans.getText('available_forms', m.available_forms)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{t.medPackSize}</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{teTrans.getText('pack_size', m.pack_size)}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-slate-500">{t.scanComposition}</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{m.composition}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{t.medManufacturer}</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{m.manufacturer_name || t.verifyPackLabel}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{t.medRoute}</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{teTrans.getText('route', m.route)}</dd>
          </div>
        </dl>

        <div className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 text-xs md:grid-cols-2">
          <div>
            <span className="font-semibold text-slate-700">{t.medRegulation}: </span>
            <span className="text-slate-600">{teTrans.getText('indian_approval_status', m.indian_approval_status)}</span>
          </div>
          <div>
            <span className="font-semibold text-slate-700">{t.medIntlReference}: </span>
            <span className="text-slate-600">{teTrans.getText('intl_reference_status', m.intl_reference_status)}</span>
          </div>
        </div>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {clinicalSections.map((sec) => (
              <section key={sec.key} className="p-6">
                <h2 className="font-display text-base font-bold text-slate-900">
                  {sec.title}
                  {sec.subtitle && lang !== 'te' && <span className="ml-2 text-xs font-normal text-slate-400">({sec.subtitle})</span>}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-700">{teTrans.getText(sec.key, sec.body)}</p>
              </section>
            ))}
          </div>

          {m.faqs && m.faqs.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="font-display text-lg font-bold text-slate-900">{t.medFaqHeading}</h2>
              <div className="mt-4 divide-y divide-slate-200">
                {m.faqs.map((faq, idx) => (
                  <div key={idx} className="py-3.5 first:pt-0 last:pb-0">
                    <h3 className="text-sm font-semibold text-slate-900">{teTrans.getText(`faq:${idx}:q`, faq.q)}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{teTrans.getText(`faq:${idx}:a`, faq.a)}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">{t.medPricesHeading}</h2>
            <p className="mt-1 text-xs text-slate-500">{t.priceUnavailable}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href="https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
              >
                NPPA Pharma Sahi Daam <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href="https://janaushadhi.gov.in/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
              >
                PMBI Jan Aushadhi <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="mt-4 divide-y divide-slate-200">
              {prices.length === 0 ? (
                <p className="py-2 text-xs text-slate-500">{t.priceUnavailable}</p>
              ) : (
                prices.map((pr) => {
                  const val = pr.selling_price_inr ?? pr.mrp_inr ?? pr.nppa_ceiling_inr;
                  return (
                    <div key={pr.id} className="py-3.5 first:pt-0 last:pb-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900">{localizePriceType(pr.price_type)}</span>
                        <span className={`font-mono text-xs font-semibold tabular-nums ${pr.is_live_verified && val != null ? 'text-emerald-800' : 'text-slate-700'}`}>
                          {val != null
                            ? `₹${val.toFixed(2)}`
                            : t.compareCheckOnPortal}
                        </span>
                      </div>
                      {val != null && !pr.is_live_verified && (
                        <div className="mt-1 inline-block rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-900">
                          {t.unverifiedRefLabel}
                        </div>
                      )}
                      <p className="mt-1 text-xs text-slate-600">{teTrans.getText(`pr:${pr.id}:note`, pr.note)}</p>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                        <span>{pr.source_name} · {formatDate(pr.retrieved_at)}</span>
                        {safeExternalUrl(pr.source_url) && (
                          <a href={pr.source_url} target="_blank" rel="noopener noreferrer" className="font-medium text-teal-700 hover:underline">
                            {t.openSource}
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">{t.medWhereToBuy}</h2>
            {m.rx_required && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{t.rxRequiredBadge} — {t.consultDoctor}</span>
              </div>
            )}
            <div className="mt-4 divide-y divide-slate-200">
              {(showAllStores ? buy_links : buy_links.slice(0, 1)).map((link) => (
                <div key={link.pharmacy_id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">{link.pharmacy_name}</div>
                    <div className="text-xs text-slate-500">{link.listing_label} · {link.availability_status}</div>
                  </div>
                  {safeExternalUrl(link.url) && (
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0f4c75] hover:border-[#0f4c75]"
                    >
                      {t.visit} <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
            {buy_links.length > 1 && (
              <button
                type="button"
                onClick={() => setShowAllStores((prev) => !prev)}
                className="mt-3 inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0f4c75] hover:text-[#0f4c75]"
              >
                {showAllStores ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    {t.fewerStores}
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    {t.moreStores} ({buy_links.length - 1})
                  </>
                )}
              </button>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">{t.medEquivalents}</h2>
            {equivalents.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                {t.medEquivalentsEmpty}{' '}
                <a href="https://janaushadhi.gov.in/" target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 hover:underline">
                  PMBI Jan Aushadhi
                </a>
              </p>
            ) : (
              <div className="mt-3 divide-y divide-slate-200">
                {equivalents.map((eq) => (
                  <button
                    key={eq.medicine_id}
                    type="button"
                    onClick={() => navigate({ page: 'medicine', slug: eq.slug })}
                    className="block w-full cursor-pointer py-3 text-left first:pt-0 last:pb-0 hover:text-teal-800"
                  >
                    <div className="text-sm font-semibold text-slate-900">{eq.name}</div>
                    <div className="text-xs text-slate-500">{eq.match_type} · {eq.strength}</div>
                    <div className="mt-1 text-xs text-slate-600">{teTrans.getText(`eq:${eq.medicine_id}:reason`, eq.reason)}</div>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-xs leading-relaxed text-slate-600">
            <div className="font-display text-sm font-semibold text-slate-900">{t.medPvpiHeading}</div>
            <p className="mt-1.5">
              {t.consultDoctor}{' '}
              <a href="https://www.ipc.gov.in/PvPI/adr.html" target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 hover:underline">
                IPC / PvPI ADR Reporting Portal
              </a>
            </p>
          </section>
        </div>
      </div>

      <section className="mt-10 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-lg font-bold text-slate-900">{t.medFieldVerification}</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2.5">{t.colField}</th>
                <th className="px-3 py-2.5">{t.colStatus}</th>
                <th className="px-3 py-2.5">{t.colSource}</th>
                <th className="px-3 py-2.5">{t.colRefId}</th>
                <th className="px-3 py-2.5">{t.colUpdated}</th>
                <th className="px-3 py-2.5 text-right">{t.colLink}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {field_verifications.map((fv) => (
                <tr key={fv.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5 font-mono text-slate-800">{fv.field_name}</td>
                  <td className={`px-3 py-2.5 font-semibold whitespace-nowrap ${verificationColorClass(fv.status)}`}>{localizeStatus(fv.status)}</td>
                  <td className="px-3 py-2.5 text-slate-700">
                    {fv.source_organization}
                    {fv.conflict_note && <div className="mt-0.5 text-[11px] text-slate-500">{teTrans.getText(`fv:${fv.id}:note`, fv.conflict_note)}</div>}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-500">{fv.reference_id || '—'}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-500 whitespace-nowrap">{formatDate(fv.last_verified_at)}</td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    {safeExternalUrl(fv.source_url) ? (
                      <a href={fv.source_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 hover:underline">
                        {t.open}
                      </a>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {version_history.length > 0 && (
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="font-display text-base font-bold text-slate-900">{t.medRevisionHeading}</h2>
          <div className="mt-3 divide-y divide-slate-100 text-xs">
            {version_history.map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-mono text-slate-700">v{h.version}</span>
                <span className="flex-1 text-slate-600">{h.change_reason}</span>
                <span className="text-slate-400">{h.changed_by} · {formatDate(h.created_at)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
