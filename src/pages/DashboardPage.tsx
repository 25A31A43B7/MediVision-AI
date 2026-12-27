import { LogOut } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatDate } from '../lib/api';

export function DashboardPage() {
  const { user, logout, navigate, t } = useApp();
  const [data, setData] = useState<{ saved: any[]; searches: any[]; scans: any[]; chats: any[] } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    void apiFetch('/api/user/dashboard')
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user]);

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-slate-900">{t.dashboardSignInTitle}</h1>
        <p className="mt-2 text-sm text-slate-600">{t.dashboardSignInSub}</p>
        <button type="button" onClick={() => navigate({ page: 'auth' })} className="mt-6 cursor-pointer rounded-lg bg-[#0f4c75] px-5 py-2.5 text-sm font-semibold text-white">
          {t.navSignIn}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">{t.dashboardTitle} — {user.name}</h1>
          <p className="mt-1 text-sm text-slate-600">{user.email} · {user.role === 'admin' ? t.dashboardAdministrator : t.dashboardMember}</p>
        </div>
        <div className="flex items-center gap-3">
          {user.role === 'admin' && (
            <button type="button" onClick={() => navigate({ page: 'admin' })} className="cursor-pointer rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white">
              {t.navAdmin}
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t.navSignOut}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="mt-8 text-sm text-slate-500">{t.loading}</div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">{t.dashboardSavedHeading} ({data?.saved.length || 0})</h2>
            {(data?.saved || []).length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">{t.dashboardEmptySaved}</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100">
                {data?.saved.map((m) => (
                  <button key={m.id} type="button" onClick={() => navigate({ page: 'medicine', slug: m.slug })} className="flex w-full cursor-pointer items-center justify-between py-3 text-left text-sm hover:text-teal-800">
                    <div>
                      <div className="font-semibold text-slate-900">{m.name}</div>
                      <div className="text-xs text-slate-500">{m.generic_name} · {m.strength}</div>
                    </div>
                    <span className="font-mono text-xs text-slate-400">{formatDate(m.saved_at)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">{t.dashboardSearchHeading}</h2>
            {(data?.searches || []).length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">{t.dashboardEmptySearch}</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100">
                {data?.searches.map((s) => (
                  <button key={s.id} type="button" onClick={() => navigate({ page: 'search', query: s.query })} className="flex w-full cursor-pointer items-center justify-between py-2.5 text-left text-sm hover:text-teal-800">
                    <span className="font-medium text-slate-800">{s.query}</span>
                    <span className="font-mono text-xs text-slate-400">{s.results_count} · {formatDate(s.created_at)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">{t.dashboardScanHeading}</h2>
            {(data?.scans || []).length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">{t.dashboardEmptyScan}</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100 text-xs">
                {data?.scans.map((sc) => (
                  <div key={sc.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-semibold text-slate-900">{sc.extracted_name}</div>
                      <div className="text-slate-500">{t.scanConfidence}: {sc.confidence}</div>
                    </div>
                    <span className="font-mono text-slate-400">{formatDate(sc.created_at)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">{t.dashboardChatHeading}</h2>
            {(data?.chats || []).length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">{t.dashboardEmptyChat}</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100 text-sm">
                {data?.chats.map((c) => (
                  <button key={c.id} type="button" onClick={() => navigate({ page: 'assistant' })} className="flex w-full cursor-pointer items-center justify-between py-2.5 text-left hover:text-teal-800">
                    <span className="truncate font-medium text-slate-800">{c.title}</span>
                    <span className="ml-3 shrink-0 font-mono text-xs text-slate-400">{formatDate(c.updated_at)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
