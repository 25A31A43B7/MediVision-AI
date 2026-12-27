import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatDate, safeExternalUrl, verificationColorClass } from '../lib/api';
import type { DiscoveryQueueItem, Medicine } from '../types';

export function AdminPage() {
  const { user, setSession, navigate } = useApp();
  const [adminStatus, setAdminStatus] = useState<{ env_configured: boolean; claimed: boolean; needs_setup: boolean } | null>(null);
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [tab, setTab] = useState<'overview' | 'discovery' | 'medicines' | 'duplicates' | 'audit'>('overview');
  const [overview, setOverview] = useState<any>(null);
  const [queue, setQueue] = useState<DiscoveryQueueItem[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [duplicates, setDuplicates] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [runningDiscovery, setRunningDiscovery] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  // Add Medicine form
  const [newMed, setNewMed] = useState({
    name: '',
    brand_name: '',
    generic_name: '',
    category_slug: 'tablets',
    active_ingredients: '',
    composition: '',
    strength: '',
    available_forms: 'Tablets',
    route: 'Oral',
    pack_size: 'Verify pack label',
    uses: '',
    side_effects: '',
    precautions: '',
    indian_approval_status: 'Pending Verification',
    source_organization: '',
    source_url: '',
  });

  // Field verification update state
  const [verifMedId, setVerifMedId] = useState<string>('');
  const [verifField, setVerifField] = useState('brand_name');
  const [verifStatus, setVerifStatus] = useState('Verified');
  const [verifOrg, setVerifOrg] = useState('ABDM Drug Registry');
  const [verifUrl, setVerifUrl] = useState('https://drugregistry.abdm.gov.in/');

  useEffect(() => {
    void apiFetch('/api/auth/admin-status').then(setAdminStatus).catch(() => {});
  }, []);

  const loadAll = async () => {
    try {
      const [ov, dq, meds, dup, logs] = await Promise.all([
        apiFetch('/api/admin/overview'),
        apiFetch<{ queue: DiscoveryQueueItem[] }>('/api/admin/discovery'),
        apiFetch<{ medicines: Medicine[] }>('/api/admin/medicines'),
        apiFetch<{ duplicates: any[] }>('/api/admin/duplicates'),
        apiFetch<{ logs: any[] }>('/api/admin/audit-logs'),
      ]);
      setOverview(ov);
      setQueue(dq.queue || []);
      setMedicines(meds.medicines || []);
      setDuplicates(dup.duplicates || []);
      setAuditLogs(logs.logs || []);
      if (!verifMedId && meds.medicines?.length) setVerifMedId(String(meds.medicines[0].id));
    } catch (err: any) {
      setBanner(err?.message || 'Unable to load admin data.');
    }
  };

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.role]);

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = await apiFetch('/api/auth/admin-claim', {
        method: 'POST',
        body: JSON.stringify({ email: setupEmail, password: setupPassword }),
      });
      setSession(res.user, res.token);
      setAdminStatus({ env_configured: false, claimed: true, needs_setup: false });
    } catch (err: any) {
      setAuthError(err?.message || 'Setup failed.');
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = await apiFetch('/api/auth/admin-login', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      setSession(res.user, res.token);
    } catch (err: any) {
      setAuthError(err?.message || 'Login failed.');
    }
  };

  const triggerDiscovery = async () => {
    setRunningDiscovery(true);
    setBanner(null);
    try {
      const res = await apiFetch('/api/admin/discovery/run', { method: 'POST' });
      setBanner(
        res.status === 'failed'
          ? `Discovery check failed: ${res.error_message}`
          : `Discovery complete: ${res.items_discovered} new record(s) staged for review, ${res.duplicates_flagged} potential duplicate(s) flagged.`
      );
      await loadAll();
    } catch (err: any) {
      setBanner(err?.message || 'Discovery check failed.');
    } finally {
      setRunningDiscovery(false);
    }
  };

  const reviewItem = async (id: number, action: 'approve' | 'reject') => {
    try {
      await apiFetch(`/api/admin/discovery/${id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
      setBanner(action === 'approve' ? 'Discovery record approved and published as international reference.' : 'Discovery record rejected.');
      await loadAll();
    } catch (err: any) {
      setBanner(err?.message || 'Action failed.');
    }
  };

  const createMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await apiFetch('/api/admin/medicines', { method: 'POST', body: JSON.stringify({ ...newMed, rx_required: true, publication_status: 'draft' }) });
      setBanner('Medicine record created in Draft status pending field verification.');
      setNewMed({ ...newMed, name: '', brand_name: '', generic_name: '', active_ingredients: '', composition: '', strength: '', uses: '', side_effects: '', precautions: '', source_organization: '', source_url: '' });
      await loadAll();
    } catch (err: any) {
      setBanner(err?.message || 'Failed to add medicine.');
    }
  };

  const updateVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifMedId) return;
    try {
      const res = await apiFetch(`/api/admin/medicines/${verifMedId}/verifications`, {
        method: 'PUT',
        body: JSON.stringify({
          field_name: verifField,
          status: verifStatus,
          source_organization: verifOrg,
          source_title: `${verifOrg} — ${verifField} review`,
          source_url: verifUrl,
        }),
      });
      setBanner(`Field updated. Recomputed overall status: ${res.overall_verification_status}`);
      await loadAll();
    } catch (err: any) {
      setBanner(err?.message || 'Update failed.');
    }
  };

  if (user?.role !== 'admin') {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="rounded-xl border border-slate-200 bg-white p-8">
          <h1 className="font-display text-2xl font-bold text-slate-900">Admin Verification Access</h1>
          {adminStatus?.needs_setup ? (
            <>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                First-run setup: create the administrator account to manage medicine verifications, source audits, and automatic discovery reviews. This form locks immediately after setup.
              </p>
              <form onSubmit={(e) => void handleClaim(e)} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Admin Email</label>
                  <input type="email" required value={setupEmail} onChange={(e) => setSetupEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Choose Admin Password (8+ chars)</label>
                  <input type="password" required minLength={8} value={setupPassword} onChange={(e) => setSetupPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                {authError && <p className="text-xs text-rose-700">{authError}</p>}
                <button type="submit" className="w-full cursor-pointer rounded-lg bg-[#0f4c75] px-4 py-2.5 text-sm font-semibold text-white">
                  Claim Admin Access
                </button>
              </form>
            </>
          ) : (
            <>
              <p className="mt-2 text-xs text-slate-600">Enter your administrator password to access the verification and discovery console.</p>
              <form onSubmit={(e) => void handleAdminLogin(e)} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Administrator Password</label>
                  <input type="password" required value={passcode} onChange={(e) => setPasscode(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                {authError && <p className="text-xs text-rose-700">{authError}</p>}
                <button type="submit" className="w-full cursor-pointer rounded-lg bg-[#0f4c75] px-4 py-2.5 text-sm font-semibold text-white">
                  Unlock Admin Panel
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">Admin Verification & Discovery</h1>
          <p className="mt-1 text-sm text-slate-600">Review discovered medicines, verify per-field sources, detect duplicates, and inspect audit logs.</p>
        </div>
        <button
          type="button"
          onClick={() => void triggerDiscovery()}
          disabled={runningDiscovery}
          className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${runningDiscovery ? 'animate-spin' : ''}`} />
          {runningDiscovery ? 'Checking OpenFDA…' : 'Run Discovery Check'}
        </button>
      </div>

      {banner && <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900">{banner}</div>}

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-1 rounded-lg bg-slate-200/70 p-1 w-fit">
        {(['overview', 'discovery', 'medicines', 'duplicates', 'audit'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-semibold capitalize ${
              tab === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t === 'discovery' ? `Discovery Queue (${queue.filter((q) => q.status === 'pending').length})` : t}
          </button>
        ))}
      </div>

      {tab === 'overview' && overview && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            {[
              ['Total Records', overview.metrics.total_medicines],
              ['Fully Verified', overview.metrics.verified_medicines],
              ['Pending Review', overview.metrics.pending_discovery],
              ['Conflicting Fields', overview.metrics.conflicting_fields],
              ['Registered Users', overview.metrics.total_users],
            ].map(([label, val]) => (
              <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">{label}</div>
                <div className="font-mono mt-1 text-2xl font-bold tabular-nums text-slate-900">{val}</div>
              </div>
            ))}
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">Admin Notifications</h2>
            <div className="mt-3 divide-y divide-slate-100">
              {(overview.notifications || []).map((n: any) => (
                <div key={n.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {n.type} — {n.title}
                    </div>
                    <p className="mt-0.5 text-slate-600">{n.message}</p>
                  </div>
                  <span className="font-mono text-slate-400">{formatDate(n.created_at)}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">Scheduled Discovery Run History</h2>
            {(overview.recent_runs || []).length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No discovery checks executed yet. Click “Run Discovery Check” above to pull real recent labels from OpenFDA.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Job</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Discovered</th>
                      <th className="py-2 pr-4">Duplicates</th>
                      <th className="py-2">Completed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {overview.recent_runs.map((r: any) => (
                      <tr key={r.id}>
                        <td className="py-2 pr-4 font-medium text-slate-800">{r.job_name}</td>
                        <td className="py-2 pr-4 capitalize">{r.status}</td>
                        <td className="py-2 pr-4 font-mono tabular-nums">{r.items_discovered}</td>
                        <td className="py-2 pr-4 font-mono tabular-nums">{r.duplicates_flagged}</td>
                        <td className="py-2 font-mono text-slate-500">{formatDate(r.completed_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'discovery' && (
        <div className="mt-6 space-y-4">
          {queue.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No discovered records queued yet. Run a live OpenFDA discovery check to populate real recently updated drug labels.
            </div>
          ) : (
            queue.map((item) => (
              <div key={item.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="text-xs text-slate-500">
                      {item.source_name} · Ref <span className="font-mono">{item.reference_id}</span> · Status: <strong className="capitalize">{item.status}</strong>
                    </div>
                    <h3 className="font-display mt-1 text-base font-bold text-slate-900">{item.discovered_name}</h3>
                    <p className="text-xs text-slate-600">{item.generic_name} · {item.manufacturer || 'Manufacturer unspecified'} · {item.dosage_form}</p>
                    {item.similarity_reason && (
                      <p className="mt-2 text-xs font-medium text-amber-800">Duplicate Check: {item.similarity_reason}</p>
                    )}
                    {safeExternalUrl(item.source_url) && (
                      <a href={item.source_url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs font-semibold text-teal-700 hover:underline">
                        Inspect Original Source
                      </a>
                    )}
                  </div>
                  {item.status === 'pending' && (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => void reviewItem(item.id, 'approve')} className="cursor-pointer rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white">
                        Approve & Publish
                      </button>
                      <button type="button" onClick={() => void reviewItem(item.id, 'reject')} className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'medicines' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="font-display text-lg font-bold text-slate-900">Managed Medicine Records</h2>
              <div className="mt-3 divide-y divide-slate-100 text-xs">
                {medicines.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div>
                      <button type="button" onClick={() => navigate({ page: 'medicine', slug: m.slug })} className="cursor-pointer font-semibold text-[#0f4c75] hover:underline">
                        {m.name} ({m.strength})
                      </button>
                      <div className="text-slate-500">{m.generic_name} · {m.publication_status} · v{m.version}</div>
                    </div>
                    <span className={`font-semibold ${verificationColorClass(m.overall_verification_status)}`}>{m.overall_verification_status}</span>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={(e) => void updateVerification(e)} className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900">Update Per-Field Verification</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select value={verifMedId} onChange={(e) => setVerifMedId(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs">
                  {medicines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <select value={verifField} onChange={(e) => setVerifField(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs">
                  {['name', 'generic_name', 'brand_name', 'active_ingredients', 'composition', 'strength', 'manufacturer', 'uses', 'side_effects', 'precautions', 'drug_interactions', 'dosage_info', 'prices', 'purchase_urls'].map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
                <select value={verifStatus} onChange={(e) => setVerifStatus(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs">
                  {['Verified', 'Partially Verified', 'Pending Verification', 'Source Unavailable', 'Conflicting Information'].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <input placeholder="Source organization" value={verifOrg} onChange={(e) => setVerifOrg(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs" />
              </div>
              <input placeholder="Official HTTPS source URL" value={verifUrl} onChange={(e) => setVerifUrl(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs" />
              <button type="submit" className="cursor-pointer rounded-lg bg-[#0f4c75] px-4 py-2 text-xs font-semibold text-white">Save Field Verification</button>
            </form>
          </div>

          <form onSubmit={(e) => void createMedicine(e)} className="rounded-xl border border-slate-200 bg-white p-6 space-y-3 lg:col-span-5">
            <h2 className="font-display text-base font-bold text-slate-900">Add New Draft Medicine Record</h2>
            <input required placeholder="Medicine Name" value={newMed.name} onChange={(e) => setNewMed({ ...newMed, name: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input required placeholder="Brand Name" value={newMed.brand_name} onChange={(e) => setNewMed({ ...newMed, brand_name: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input required placeholder="Generic Name" value={newMed.generic_name} onChange={(e) => setNewMed({ ...newMed, generic_name: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input required placeholder="Active Ingredients" value={newMed.active_ingredients} onChange={(e) => setNewMed({ ...newMed, active_ingredients: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input required placeholder="Composition" value={newMed.composition} onChange={(e) => setNewMed({ ...newMed, composition: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input required placeholder="Strength (e.g., 500 mg)" value={newMed.strength} onChange={(e) => setNewMed({ ...newMed, strength: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <textarea required rows={2} placeholder="Documented Uses" value={newMed.uses} onChange={(e) => setNewMed({ ...newMed, uses: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <textarea required rows={2} placeholder="Side Effects" value={newMed.side_effects} onChange={(e) => setNewMed({ ...newMed, side_effects: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <textarea required rows={2} placeholder="Precautions" value={newMed.precautions} onChange={(e) => setNewMed({ ...newMed, precautions: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input required placeholder="Source Organization (e.g., CDSCO / DailyMed)" value={newMed.source_organization} onChange={(e) => setNewMed({ ...newMed, source_organization: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input required type="url" placeholder="Official Source URL (https://...)" value={newMed.source_url} onChange={(e) => setNewMed({ ...newMed, source_url: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <button type="submit" className="w-full cursor-pointer rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Create Draft Record</button>
          </form>
        </div>
      )}

      {tab === 'duplicates' && (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="font-display text-lg font-bold text-slate-900">Duplicate Ingredient Groups</h2>
          {duplicates.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No duplicate active ingredient groups currently detected across stored records.</p>
          ) : (
            <div className="mt-4 space-y-4">
              {duplicates.map((g) => (
                <div key={g.ingredient_key} className="border-t border-slate-200 pt-3">
                  <div className="font-mono text-xs font-semibold text-slate-700">Ingredient key: {g.ingredient_key}</div>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {g.medicines.map((m: any) => (
                      <div key={m.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                        <strong>{m.name}</strong> · {m.strength} · {m.available_forms}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white p-4">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="px-3 py-2">Timestamp</th>
                <th className="px-3 py-2">Actor</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Entity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">{formatDate(l.created_at)}</td>
                  <td className="px-3 py-2 text-slate-700">{l.actor_email}</td>
                  <td className="px-3 py-2 font-mono text-slate-900">{l.action}</td>
                  <td className="px-3 py-2 font-mono text-slate-500">{l.entity_type} #{l.entity_id || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
