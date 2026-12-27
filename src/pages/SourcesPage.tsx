import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import type { IntegrationStatus, Manufacturer } from '../types';

export function SourcesPage() {
  const { t } = useApp();
  const [integrations, setIntegrations] = useState<IntegrationStatus[]>([]);
  const [manufacturers, setManufacturers] = useState<Manufacturer[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void Promise.all([
      apiFetch<{ integrations: IntegrationStatus[] }>('/api/integrations/status'),
      apiFetch<{ manufacturers: Manufacturer[] }>('/api/manufacturers'),
    ])
      .then(([iData, mData]) => {
        setIntegrations(iData.integrations || []);
        setManufacturers(mData.manufacturers || []);
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-slate-200 pb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">{t.sourcesTitle}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
          {t.sourcesIntro}
        </p>
      </div>

      {loading ? (
        <div className="mt-8 text-sm text-slate-500">{t.loading}</div>
      ) : (
        <>
          <section className="mt-8">
            <h2 className="font-display text-xl font-bold text-slate-900">{t.sourcesAdaptersHeading}</h2>
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Provider</th>
                    <th className="px-4 py-3">Region</th>
                    <th className="px-4 py-3">Access Mode</th>
                    <th className="px-4 py-3">Required Env Vars</th>
                    <th className="px-4 py-3">Transparency Note</th>
                    <th className="px-4 py-3 text-right">Official Site</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {integrations.map((intg) => (
                    <tr key={intg.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">{intg.name}</td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{intg.region}</td>
                      <td className={`px-4 py-3 font-semibold whitespace-nowrap ${
                        intg.mode === 'live_public_api'
                          ? 'text-emerald-700'
                          : intg.configured
                          ? 'text-sky-700'
                          : 'text-amber-700'
                      }`}>
                        {intg.mode === 'live_public_api'
                          ? 'Live Public API'
                          : intg.configured
                          ? 'Credentials Present'
                          : intg.mode === 'credentials_required'
                          ? 'Credentials Required'
                          : 'Official Portal Only'}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                        {intg.required_env.length > 0 ? intg.required_env.join(', ') : 'None'}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{intg.message}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <a href={intg.official_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline">
                          {t.visit} <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mt-10">
            <h2 className="font-display text-xl font-bold text-slate-900">{t.sourcesMfgHeading}</h2>
            <p className="mt-1 text-xs text-slate-500">
              {t.sourcesMfgSub}
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {manufacturers.map((m) => (
                <a
                  key={m.id}
                  href={m.official_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-teal-600"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-base font-semibold text-slate-900 group-hover:text-teal-800">{m.name}</h3>
                    <ExternalLink className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-teal-700" />
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">{m.notes}</p>
                </a>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
