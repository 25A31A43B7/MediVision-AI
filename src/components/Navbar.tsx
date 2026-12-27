import { Globe, Menu, X } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../context/AppContext';
import type { Language, PageId } from '../types';

const LANG_OPTIONS: Array<{ code: Language; label: string }> = [
  { code: 'te', label: 'తెలుగు' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'en', label: 'English' },
];

export function Navbar() {
  const { route, navigate, user, lang, setLang, t } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);

  const primaryLinks: Array<{ page: PageId; label: string }> = [
    { page: 'search', label: t.navSearch },
    { page: 'compare', label: t.navCompare },
    { page: 'body3d', label: t.navBody },
    { page: 'scanner', label: t.navScanner },
    { page: 'sources', label: t.navSources },
  ];

  const handleNav = (page: PageId) => {
    navigate({ page });
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-200/80 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          className="font-display cursor-pointer text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700"
        >
          MediVision AI
        </button>

        {/* Zone 2: Single-line navigation links */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600" aria-label="Primary">
          {primaryLinks.map((item) => {
            const active = route.page === item.page || (item.page === 'search' && route.page === 'medicine');
            return (
              <button
                key={item.page}
                type="button"
                onClick={() => handleNav(item.page)}
                className={`cursor-pointer border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700 ${
                  active
                    ? 'border-teal-700 text-slate-900 font-semibold'
                    : 'border-transparent hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Language Switcher + Primary Action */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="relative inline-flex items-center">
            <Globe className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
            <select
              aria-label={t.chooseLanguageLabel}
              value={lang}
              onChange={(e) => setLang(e.target.value as Language)}
              className="cursor-pointer appearance-none rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-7 pr-6 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 focus:border-teal-700 focus:outline-none whitespace-nowrap"
            >
              {LANG_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {user ? (
            <button
              type="button"
              onClick={() => handleNav(user.role === 'admin' ? 'admin' : 'dashboard')}
              className="hidden sm:inline-flex cursor-pointer items-center justify-center rounded-lg bg-[#0f4c75] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0c3554] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f4c75]"
            >
              {user.role === 'admin' ? t.navAdmin : t.navDashboard}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('auth')}
              className="hidden sm:inline-flex cursor-pointer items-center justify-center rounded-lg bg-[#0f4c75] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0c3554] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f4c75]"
            >
              {t.navSignIn}
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex lg:hidden cursor-pointer items-center justify-center rounded-lg p-2 text-slate-700 hover:bg-slate-100"
            aria-label={mobileOpen ? t.close : 'Menu'}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 lg:hidden">
          <div className="mb-3 flex gap-1.5">
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => setLang(opt.code)}
                className={`flex-1 cursor-pointer rounded-lg border px-2 py-1.5 text-xs font-semibold ${
                  lang === opt.code
                    ? 'border-teal-700 bg-teal-50 text-teal-900'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1">
            {primaryLinks.map((item) => (
              <button
                key={item.page}
                type="button"
                onClick={() => handleNav(item.page)}
                className={`cursor-pointer rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
                  route.page === item.page ? 'bg-slate-100 text-slate-900' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleNav('assistant')}
              className="cursor-pointer rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {t.navAssistant}
            </button>
            <button
              type="button"
              onClick={() => handleNav('saved')}
              className="cursor-pointer rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {t.navSaved}
            </button>
            <button
              type="button"
              onClick={() => handleNav(user ? (user.role === 'admin' ? 'admin' : 'dashboard') : 'auth')}
              className="mt-2 cursor-pointer rounded-lg bg-[#0f4c75] px-4 py-2.5 text-center text-sm font-semibold text-white"
            >
              {user ? (user.role === 'admin' ? t.navAdmin : t.navDashboard) : t.navSignIn}
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
