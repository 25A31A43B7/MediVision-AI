import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatDate, verificationColorClass } from '../lib/api';
import type { Medicine } from '../types';

export function SavedPage() {
  const { user, navigate, t } = useApp();
  const [saved, setSaved] = useState<Medicine[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const d = await apiFetch<{ saved: Medicine[] }>('/api/user/saved');
      setSaved(d.saved || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const remove = async (id: number) => {
    await apiFetch(`/api/user/saved/${id}`, { method: 'DELETE' });
    setSaved((prev) => prev.filter((m) => m.id !== id));
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-slate-900">{t.savedTitle}</h1>
        <p className="mt-2 text-sm text-slate-600">{t.savedSignInPrompt}</p>
        <button type="button" onClick={() => navigate({ page: 'auth' })} className="mt-6 cursor-pointer rounded-lg bg-[#0f4c75] px-5 py-2.5 text-sm font-semibold text-white">
          {t.navSignIn}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-slate-200 pb-6">
        <h1 className="font-display text-3xl font-bold text-slate-900">{t.savedTitle}</h1>
        <p className="mt-1.5 text-sm text-slate-600">{t.savedAccountSub}</p>
      </div>

      {loading ? (
        <div className="mt-8 text-sm text-slate-500">{t.loading}</div>
      ) : saved.length === 0 ? (
        <div className="mt-8 rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm text-slate-600">{t.savedEmpty}</p>
          <button type="button" onClick={() => navigate({ page: 'search' })} className="mt-4 cursor-pointer rounded-lg bg-[#0f4c75] px-4 py-2 text-sm font-semibold text-white">
            {t.browseMedicinesBtn}
          </button>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {saved.map((m) => (
            <div key={m.id} className="flex flex-col rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between gap-2">
                <button type="button" onClick={() => navigate({ page: 'medicine', slug: m.slug })} className="cursor-pointer text-left">
                  <h2 className="font-display text-base font-bold text-slate-900 hover:text-teal-800">{m.name}</h2>
                  <div className="text-xs text-slate-500">{m.generic_name} · {m.strength}</div>
                </button>
                <button type="button" onClick={() => void remove(m.id)} aria-label="Remove saved medicine" className="cursor-pointer rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-700">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 line-clamp-2 flex-1 text-xs leading-relaxed text-slate-600">{m.uses}</p>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                <span className={`font-medium ${verificationColorClass(m.overall_verification_status)}`}>{m.overall_verification_status}</span>
                <span className="font-mono text-slate-400">{formatDate(m.saved_at)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
