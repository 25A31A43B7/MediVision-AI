import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';

export function AuthPage() {
  const { setSession, navigate, lang, t } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { email, password }
          : { name, email, password, preferred_language: lang };
      const data = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(payload) });
      setSession(data.user, data.token);
      navigate({ page: data.user?.role === 'admin' ? 'admin' : 'dashboard' });
    } catch (err: any) {
      setError(err?.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
      <div className="rounded-xl border border-slate-200 bg-white p-8">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          {mode === 'login' ? t.authSignInTitle : t.authRegisterTitle}
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          {t.authSubtitle}
        </p>

        <div className="mt-5 flex rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex-1 cursor-pointer rounded-md py-1.5 text-xs font-semibold ${
              mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            {t.authTabSignIn}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`flex-1 cursor-pointer rounded-md py-1.5 text-xs font-semibold ${
              mode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            {t.authTabRegister}
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          {mode === 'register' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700">{t.authFullName}</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700">{t.authEmail}</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">{t.authPassword}</label>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            />
            {mode === 'register' && <p className="mt-1 text-[11px] text-slate-500">{t.authPasswordHint}</p>}
          </div>

          {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>}

          <button
            type="submit"
            disabled={loading}
            className="w-full cursor-pointer rounded-lg bg-[#0f4c75] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3554] disabled:opacity-50"
          >
            {loading ? t.loading : mode === 'login' ? t.authSubmitSignIn : t.authSubmitRegister}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-200 pt-4 text-center text-xs text-slate-500">
          {t.authAdminPrompt}{' '}
          <button type="button" onClick={() => navigate({ page: 'admin' })} className="cursor-pointer font-semibold text-[#0f4c75] hover:underline">
            {t.authOpenAdmin}
          </button>
        </div>
      </div>
    </div>
  );
}
