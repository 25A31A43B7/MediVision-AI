import { AlertCircle, ChevronDown, ExternalLink, NotebookPen, Plus, Search, Store, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatDate, safeExternalUrl } from '../lib/api';

interface PriceRow {
  id: number;
  price_type: string;
  mrp_inr: number | null;
  selling_price_inr: number | null;
  nppa_ceiling_inr: number | null;
  pack_size: string | null;
  availability_status: string;
  source_name: string;
  source_url: string;
  is_live_verified: number;
  note: string;
  retrieved_at: string;
}

interface PortalLink {
  id: string;
  label: string;
  url: string;
  official: boolean;
}

interface CompareItem {
  id: number;
  slug: string;
  name: string;
  generic_name: string;
  active_ingredients: string;
  strength: string;
  available_forms: string;
  rx_required: boolean;
  pack_size: string;
  prices: PriceRow[];
  portal_links?: PortalLink[];
}

interface LocalMrpNote {
  amount: string;
  note: string;
  date: string;
}

const LOCAL_NOTES_KEY = 'medivision_personal_mrp_notes';
const CDSCO_URL = 'https://cdsco.gov.in/';
const NPPA_URL = 'https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine';
const JAN_AUSHADHI_URL = 'https://janaushadhi.gov.in/';
const ABDM_URL = 'https://drugregistry.abdm.gov.in/';

interface OpenStoresState {
  rowId: number;
  medName: string;
  pharmacies: PortalLink[];
  top: number;
  right: number;
  openUpward: boolean;
}

function loadLocalNotes(): Record<number, LocalMrpNote> {
  try {
    const raw = localStorage.getItem(LOCAL_NOTES_KEY);
    return raw ? (JSON.parse(raw) as Record<number, LocalMrpNote>) : {};
  } catch {
    return {};
  }
}

function saveLocalNotes(next: Record<number, LocalMrpNote>) {
  try {
    localStorage.setItem(LOCAL_NOTES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function getDisplayAmount(row?: PriceRow): number | null {
  if (!row) return null;
  if (row.price_type === 'NPPA Ceiling Price') return row.nppa_ceiling_inr ?? row.mrp_inr;
  if (row.price_type === 'Pharmacy Selling Price') return row.selling_price_inr ?? row.mrp_inr;
  return row.mrp_inr ?? row.nppa_ceiling_inr ?? row.selling_price_inr;
}

export function ComparePage() {
  const { navigate, user, t } = useApp();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<CompareItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [localNotes, setLocalNotes] = useState<Record<number, LocalMrpNote>>(() => loadLocalNotes());

  // Drawer/modal for Admin verified/reference entry OR personal browser-only note
  const [activeMed, setActiveMed] = useState<CompareItem | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Personal note form (browser-only, clearly non-official)
  const [noteAmount, setNoteAmount] = useState('');
  const [noteText, setNoteText] = useState('');
  const [noteDate, setNoteDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Admin server-persisted price form
  const [adminPriceType, setAdminPriceType] = useState<'Manufacturer MRP' | 'NPPA Ceiling Price' | 'Jan Aushadhi Published MRP' | 'Pharmacy Selling Price'>('Manufacturer MRP');
  const [adminAmount, setAdminAmount] = useState('');
  const [adminPackSize, setAdminPackSize] = useState('');
  const [adminSourceName, setAdminSourceName] = useState('');
  const [adminSourceUrl, setAdminSourceUrl] = useState(NPPA_URL);
  const [adminDate, setAdminDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [adminMode, setAdminMode] = useState<'reference' | 'verified'>('reference');
  const [adminNote, setAdminNote] = useState('');
  const [savingAdmin, setSavingAdmin] = useState(false);

  // Compact unclipped "Check stores" popover state
  const [openStores, setOpenStores] = useState<OpenStoresState | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const load = async (q = '') => {
    setLoading(true);
    try {
      const data = await apiFetch<{ items: CompareItem[] }>(`/api/compare?q=${encodeURIComponent(q)}`);
      setItems(data.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!openStores) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenStores(null);
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (popoverRef.current?.contains(target)) return;
      if (target?.closest('[data-stores-trigger="true"]')) return;
      setOpenStores(null);
    };
    const onViewportChange = () => setOpenStores(null);

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [openStores]);

  const toggleStoresPopover = (
    e: React.MouseEvent<HTMLButtonElement>,
    item: CompareItem,
    pharmacies: PortalLink[]
  ) => {
    if (openStores?.rowId === item.id) {
      setOpenStores(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < 220 && rect.top > spaceBelow;
    setOpenStores({
      rowId: item.id,
      medName: item.name,
      pharmacies,
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      right: Math.max(12, window.innerWidth - rect.right),
      openUpward,
    });
  };

  const openEditor = (med: CompareItem) => {
    const existing = localNotes[med.id];
    setActiveMed(med);
    setFeedback(null);
    setNoteAmount(existing?.amount || '');
    setNoteText(existing?.note || '');
    setNoteDate(existing?.date || new Date().toISOString().slice(0, 10));
    setAdminPackSize(med.pack_size || '');
    setAdminAmount('');
    setAdminSourceName('NPPA Pharma Sahi Daam');
    setAdminSourceUrl(NPPA_URL);
    setAdminDate(new Date().toISOString().slice(0, 10));
    setAdminMode('reference');
    setAdminNote('');
  };

  const handleSaveLocalNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMed) return;
    const trimmedAmt = noteAmount.trim();
    const trimmedNote = noteText.trim();
    if (!trimmedAmt && !trimmedNote) return;
    const next = {
      ...localNotes,
      [activeMed.id]: { amount: trimmedAmt, note: trimmedNote, date: noteDate },
    };
    setLocalNotes(next);
    saveLocalNotes(next);
    setFeedback({ ok: true, text: t.compareSavedLocal });
  };

  const handleClearLocalNote = () => {
    if (!activeMed) return;
    const next = { ...localNotes };
    delete next[activeMed.id];
    setLocalNotes(next);
    saveLocalNotes(next);
    setNoteAmount('');
    setNoteText('');
    setFeedback({ ok: true, text: t.remove });
  };

  const handleSaveAdminPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMed) return;
    const num = Number(adminAmount);
    if (!adminAmount.trim() || Number.isNaN(num) || num < 0) {
      setFeedback({ ok: false, text: t.compareAmountInr });
      return;
    }
    setSavingAdmin(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        price_type: adminPriceType,
        pack_size: adminPackSize.trim() || null,
        source_name: adminSourceName.trim(),
        source_url: adminSourceUrl.trim(),
        verification_mode: adminMode,
        observed_date: adminDate,
        availability_status: 'Verify on Portal',
        note: adminNote.trim(),
      };
      if (adminPriceType === 'NPPA Ceiling Price') payload.nppa_ceiling_inr = num;
      else if (adminPriceType === 'Pharmacy Selling Price') payload.selling_price_inr = num;
      else payload.mrp_inr = num;

      await apiFetch(`/api/admin/medicines/${activeMed.id}/prices`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setFeedback({ ok: true, text: t.compareSavedAdmin });
      await load(query);
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || t.compareSaveFailed });
    } finally {
      setSavingAdmin(false);
    }
  };

  const renderPriceCell = (
    row: PriceRow | undefined,
    emptyLabel: string,
    extraLocal?: LocalMrpNote
  ) => {
    const amount = getDisplayAmount(row);
    const verified = Boolean(row?.is_live_verified && amount !== null);

    return (
      <div className="space-y-1">
        {amount !== null ? (
          <>
            <div className={`font-mono text-xs font-semibold tabular-nums ${verified ? 'text-emerald-800' : 'text-amber-900'}`}>
              ₹{amount.toFixed(2)}
              {row?.pack_size ? <span className="ml-1 font-sans text-[10px] font-normal text-slate-500">({row.pack_size})</span> : null}
            </div>
            {!verified && (
              <div className="inline-flex items-start gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium leading-snug text-amber-900 border border-amber-200">
                <AlertCircle className="mt-0.5 h-2.5 w-2.5 shrink-0" />
                <span>{t.unverifiedRefLabel}</span>
              </div>
            )}
            <div className="text-[10px] text-slate-500">
              {row?.source_name} · {formatDate(row?.retrieved_at)}
            </div>
          </>
        ) : (
          <div className="text-xs leading-snug text-slate-500">
            {emptyLabel}
          </div>
        )}
        {extraLocal && (extraLocal.amount || extraLocal.note) && (
          <div className="rounded border border-sky-200 bg-sky-50 px-1.5 py-1 text-[10px] leading-snug text-sky-900">
            <div className="font-semibold">
              {extraLocal.amount ? `₹${extraLocal.amount}` : ''}{' '}
              <span className="font-normal text-sky-700">({t.unverifiedRefLabel})</span>
            </div>
            {extraLocal.note && <div className="text-sky-800">{extraLocal.note}</div>}
          </div>
        )}
      </div>
    );
  };

  const topOfficialPortals = [
    { id: 'cdsco', label: t.portalShortCdsco, url: CDSCO_URL },
    { id: 'nppa', label: t.portalShortNppa, url: NPPA_URL },
    { id: 'janaushadhi', label: t.portalShortJanAushadhi, url: JAN_AUSHADHI_URL },
    { id: 'abdm', label: t.portalShortAbdm, url: ABDM_URL },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-slate-200 pb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">{t.compareTitle}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">{t.compareSubtitle}</p>
      </div>

      {/* Clear 4-Price Taxonomy Banner */}
      <div className="mt-6 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="font-display text-sm font-semibold text-slate-900">{t.compareTax1Title}</div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.compareTax1Desc}</p>
        </div>
        <div>
          <div className="font-display text-sm font-semibold text-slate-900">{t.compareTax2Title}</div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.compareTax2Desc}</p>
        </div>
        <div>
          <div className="font-display text-sm font-semibold text-slate-900">{t.compareTax3Title}</div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.compareTax3Desc}</p>
        </div>
        <div>
          <div className="font-display text-sm font-semibold text-slate-900">{t.compareTax4Title}</div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.compareTax4Desc}</p>
        </div>
      </div>

      {/* Single compact Official Verification Portals Strip (shown once instead of repeated per row) */}
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-teal-200/80 bg-teal-50/50 px-4 py-2.5">
        <span className="text-xs font-semibold text-teal-900">{t.verifyOfficialLabel}</span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {topOfficialPortals.map((portal) => (
            <a
              key={portal.id}
              href={portal.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0f4c75] hover:text-teal-800 hover:underline whitespace-nowrap"
            >
              {portal.label}
              <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
            </a>
          ))}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load(query);
        }}
        className="mt-6 flex max-w-lg items-center gap-2 rounded-xl border border-slate-300 bg-white p-1.5"
      >
        <Search className="ml-2 h-4 w-4 shrink-0 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.compareFilterPlaceholder}
          className="w-full min-w-0 bg-transparent px-1 py-1.5 text-sm focus:outline-none"
        />
        <button type="submit" className="cursor-pointer rounded-lg bg-[#0f4c75] px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0">
          {t.filterButton}
        </button>
      </form>

      <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-sm text-slate-500">{t.compareLoading}</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-sm text-slate-500">{t.compareEmpty}</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">{t.colMedicine}</th>
                <th className="px-3 py-3">{t.colStrength}</th>
                <th className="px-3 py-3">{t.colRxStatus}</th>
                <th className="px-3 py-3">{t.colMfgMrp}</th>
                <th className="px-3 py-3">{t.colNppaCeiling}</th>
                <th className="px-3 py-3">{t.colJanAushadhi}</th>
                <th className="px-4 py-3 text-right">{t.colLivePharmacy}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => {
                const mfgRow = item.prices?.find((p) => p.price_type === 'Manufacturer MRP');
                const nppaRow = item.prices?.find((p) => p.price_type === 'NPPA Ceiling Price');
                const janaRow = item.prices?.find((p) => p.price_type === 'Jan Aushadhi Published MRP');
                const pharmRow = item.prices?.find((p) => p.price_type === 'Pharmacy Selling Price');
                const searchTerm = encodeURIComponent(`${item.generic_name} ${item.strength}`);
                const portals: PortalLink[] = item.portal_links || [
                  { id: 'nppa', label: 'NPPA Pharma Sahi Daam', url: NPPA_URL, official: true },
                  { id: 'janaushadhi', label: 'PMBI Jan Aushadhi', url: JAN_AUSHADHI_URL, official: true },
                  { id: '1mg', label: 'Tata 1mg', url: `https://www.1mg.com/search/all?name=${searchTerm}`, official: false },
                  { id: 'apollo', label: 'Apollo Pharmacy', url: `https://www.apollopharmacy.in/search-medicines/${searchTerm}`, official: false },
                  { id: 'pharmeasy', label: 'PharmEasy', url: `https://pharmeasy.in/search/all?name=${searchTerm}`, official: false },
                  { id: 'netmeds', label: 'Netmeds', url: `https://www.netmeds.com/catalogsearch/result/${searchTerm}/all`, official: false },
                ];
                const externalPharmacies = portals.filter((p) => !p.official);
                const isPopoverOpen = openStores?.rowId === item.id;

                return (
                  <tr key={item.id} className="align-top hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 min-w-[180px]">
                      <button
                        type="button"
                        onClick={() => navigate({ page: 'medicine', slug: item.slug })}
                        className="cursor-pointer text-left font-semibold text-[#0f4c75] hover:underline"
                      >
                        {item.name}
                      </button>
                      <div className="mt-0.5 text-xs text-slate-500">{item.active_ingredients}</div>
                      <button
                        type="button"
                        onClick={() => openEditor(item)}
                        className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:border-[#0f4c75] hover:text-[#0f4c75]"
                      >
                        {user?.role === 'admin' ? <Plus className="h-3 w-3" /> : <NotebookPen className="h-3 w-3" />}
                        {t.compareAddRefBtn}
                      </button>
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      <div className="font-mono text-xs font-medium text-slate-800">{item.strength}</div>
                      <div className="text-xs text-slate-500">{item.available_forms.split(',')[0]}</div>
                    </td>
                    <td className="px-3 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                      {item.rx_required ? t.compareRxShort : t.compareOtcShort}
                    </td>
                    <td className="px-3 py-3.5 min-w-[120px]">
                      {renderPriceCell(mfgRow, t.verifyPackLabel, localNotes[item.id])}
                    </td>
                    <td className="px-3 py-3.5 min-w-[120px]">
                      {renderPriceCell(nppaRow, t.compareCheckTopLabel)}
                    </td>
                    <td className="px-3 py-3.5 min-w-[120px]">
                      {renderPriceCell(janaRow, t.compareCheckTopLabel)}
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className="flex flex-col items-end gap-1.5">
                        {pharmRow && getDisplayAmount(pharmRow) !== null && (
                          <div className="text-right">
                            {renderPriceCell(pharmRow, t.compareExternalCheck)}
                          </div>
                        )}
                        <button
                          type="button"
                          data-stores-trigger="true"
                          aria-expanded={isPopoverOpen}
                          onClick={(e) => toggleStoresPopover(e, item, externalPharmacies)}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            isPopoverOpen
                              ? 'border-[#0f4c75] bg-[#0f4c75] text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:border-[#0f4c75] hover:text-[#0f4c75]'
                          }`}
                        >
                          <Store className="h-3.5 w-3.5 shrink-0" />
                          <span>{t.checkStoresBtn}</span>
                          <ChevronDown className={`h-3 w-3 shrink-0 transition-transform ${isPopoverOpen ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Unclipped fixed popover for per-row external pharmacy checks */}
      {openStores && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={`${t.checkStoresBtn} - ${openStores.medName}`}
          style={{
            position: 'fixed',
            right: `${openStores.right}px`,
            ...(openStores.openUpward
              ? { bottom: `${window.innerHeight - openStores.top}px` }
              : { top: `${openStores.top}px` }),
          }}
          className="z-50 w-60 rounded-xl border border-slate-200 bg-white p-2 shadow-xl"
        >
          <div className="border-b border-slate-100 px-2 pb-1.5 pt-1">
            <div className="truncate text-xs font-semibold text-slate-900">{openStores.medName}</div>
            <div className="text-[10px] leading-snug text-slate-500">{t.checkStoresTitle}</div>
          </div>
          <div className="mt-1 space-y-0.5">
            {openStores.pharmacies.map((ph) => {
              const safe = safeExternalUrl(ph.url);
              if (!safe) return null;
              return (
                <a
                  key={ph.id}
                  href={safe}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpenStores(null)}
                  className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-[#0f4c75]"
                >
                  <span>{ph.label}</span>
                  <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                </a>
              );
            })}
          </div>
        </div>
      )}

      <p className="mt-4 text-xs leading-relaxed text-slate-500">
        {t.priceUnavailable} · {t.unverifiedRefLabel} · {formatDate(new Date().toISOString())}
      </p>

      {/* Modal for Admin verified/reference price entry OR local browser-only personal MRP note */}
      {activeMed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">{activeMed.name}</h2>
                <p className="font-mono text-xs text-slate-500">{activeMed.strength} · {activeMed.generic_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveMed(null)}
                aria-label={t.close}
                className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {feedback && (
              <div className={`mt-4 rounded-lg border px-3 py-2 text-xs ${feedback.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
                {feedback.text}
              </div>
            )}

            {/* Authenticated Admin: persist verified or reference price entry with source & date */}
            {user?.role === 'admin' && (
              <form onSubmit={(e) => void handleSaveAdminPrice(e)} className="mt-5 space-y-3 border-b border-slate-200 pb-6">
                <h3 className="font-display text-sm font-bold text-slate-900">{t.compareAdminFormTitle}</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">{t.comparePriceType}</label>
                    <select
                      value={adminPriceType}
                      onChange={(e) => setAdminPriceType(e.target.value as any)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-teal-700 focus:outline-none"
                    >
                      <option value="Manufacturer MRP">{t.priceTypeMfg}</option>
                      <option value="NPPA Ceiling Price">{t.priceTypeNppa}</option>
                      <option value="Jan Aushadhi Published MRP">{t.priceTypeJanAushadhi}</option>
                      <option value="Pharmacy Selling Price">{t.priceTypePharmacy}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">{t.compareAmountInr}</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={adminAmount}
                      onChange={(e) => setAdminAmount(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">{t.comparePackSize}</label>
                    <input
                      type="text"
                      value={adminPackSize}
                      onChange={(e) => setAdminPackSize(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">{t.compareDateLabel}</label>
                    <input
                      type="date"
                      value={adminDate}
                      onChange={(e) => setAdminDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">{t.compareModeLabel}</label>
                  <select
                    value={adminMode}
                    onChange={(e) => setAdminMode(e.target.value as 'reference' | 'verified')}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-teal-700 focus:outline-none"
                  >
                    <option value="reference">{t.compareModeRef}</option>
                    <option value="verified">{t.compareModeVerif}</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">{t.compareSourceName}</label>
                    <input
                      type="text"
                      required
                      value={adminSourceName}
                      onChange={(e) => setAdminSourceName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">{t.compareSourceUrl}</label>
                    <input
                      type="url"
                      required
                      value={adminSourceUrl}
                      onChange={(e) => setAdminSourceUrl(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">{t.compareNoteLabel}</label>
                  <input
                    type="text"
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingAdmin}
                  className="cursor-pointer rounded-lg bg-[#0f4c75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3554] disabled:opacity-50"
                >
                  {savingAdmin ? t.loading : t.compareSaveEntry}
                </button>
              </form>
            )}

            {/* Personal browser-only non-official MRP note */}
            <form onSubmit={handleSaveLocalNote} className="mt-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-slate-900">{t.compareLocalNoteTitle}</h3>
              <p className="text-[11px] leading-relaxed text-slate-600">{t.compareLocalNoteHint}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">{t.compareAmountInr}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={noteAmount}
                    onChange={(e) => setNoteAmount(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">{t.compareDateLabel}</label>
                  <input
                    type="date"
                    value={noteDate}
                    onChange={(e) => setNoteDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">{t.compareNoteLabel}</label>
                <input
                  type="text"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" className="cursor-pointer rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">
                  {t.save}
                </button>
                {localNotes[activeMed.id] && (
                  <button
                    type="button"
                    onClick={handleClearLocalNote}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> {t.compareClearNote}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
