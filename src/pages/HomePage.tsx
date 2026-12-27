import { motion } from 'framer-motion';
import { ArrowRight, ExternalLink, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { VoiceButton } from '../components/VoiceButton';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import type { Category, MedicalSource } from '../types';

const HERO_IMG = '/src/assets/images/hero_medical_research_1798189687464.jpg';
const ANATOMY_IMG = '/src/assets/images/anatomy_lab_visual_1798189690154.jpg';
const SCANNER_IMG = '/src/assets/images/scanner_packaging_guide_1798189688745.jpg';
const PHARMACY_IMG = '/src/assets/images/pharmacy_verification_1798189691316.jpg';

export function HomePage() {
  const { navigate, recentlyViewed, askAssistant, lang, t } = useApp();
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Array<{ slug: string; name: string; generic_name: string; strength: string }>>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [sources, setSources] = useState<MedicalSource[]>([]);

  useEffect(() => {
    void apiFetch<{ categories: Category[] }>('/api/categories').then((d) => setCategories(d.categories)).catch(() => {});
    void apiFetch<{ sources: MedicalSource[] }>('/api/sources').then((d) => setSources(d.sources)).catch(() => {});
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      void apiFetch<{ suggestions: any[] }>(`/api/medicines/autocomplete?q=${encodeURIComponent(trimmed)}`)
        .then((d) => setSuggestions(d.suggestions || []))
        .catch(() => setSuggestions([]));
    }, 180);
    return () => clearTimeout(timer);
  }, [query]);

  const handleSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    setSuggestions([]);
    navigate({ page: 'search', query: query.trim() });
  };

  return (
    <div className="bg-slate-50">
      {/* Hero Section */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-stretch gap-10 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-20">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col justify-center lg:col-span-7"
          >
            <p className="text-xs font-medium tracking-wide text-teal-700">{t.brandTag}</p>
            <h1 className="font-display mt-3 max-w-2xl text-[clamp(2.15rem,4vw,3.35rem)] font-bold leading-[1.12] tracking-tight text-slate-900">
              {t.heroTitle}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
              {t.heroSubtitle}
            </p>

            {/* Primary Medicine Search Bar */}
            <div className="relative mt-8 max-w-xl">
              <form
                onSubmit={handleSearch}
                className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white p-1.5 shadow-sm focus-within:border-teal-700"
              >
                <Search className="ml-2.5 h-5 w-5 shrink-0 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  aria-label={t.searchMedicine}
                  className="w-full min-w-0 bg-transparent px-1 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                <VoiceButton language={lang} onTranscript={(text) => setQuery(text)} />
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg bg-[#0f4c75] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0c3554] whitespace-nowrap shrink-0"
                >
                  {t.searchMedicine}
                </button>
              </form>

              {suggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                  {suggestions.map((s) => (
                    <button
                      key={s.slug}
                      type="button"
                      onClick={() => {
                        setSuggestions([]);
                        navigate({ page: 'medicine', slug: s.slug });
                      }}
                      className="flex w-full cursor-pointer items-center justify-between border-b border-slate-100 px-4 py-2.5 text-left text-sm transition-colors last:border-b-0 hover:bg-slate-50"
                    >
                      <span className="font-medium text-slate-900">{s.name}</span>
                      <span className="font-mono text-xs text-slate-500">{s.strength}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => navigate({ page: 'search' })}
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap"
              >
                {t.searchMedicine}
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => navigate({ page: 'body3d' })}
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                {t.exploreBody}
              </button>
              <button
                type="button"
                onClick={() => navigate({ page: 'scanner' })}
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                {t.scanStrip}
              </button>
            </div>
          </motion.div>

          <div className="lg:col-span-5">
            <div className="h-full min-h-[280px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
              <img
                src={HERO_IMG}
                alt="Clean clinical pharmacology research bench with glass vials and precision optical instruments"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Transparent Data Policy Strip */}
      <section className="border-b border-slate-200 bg-slate-50">
        <div className="mx-auto grid max-w-7xl grid-cols-1 divide-y divide-slate-200 px-4 sm:grid-cols-2 sm:divide-y-0 sm:divide-x sm:px-6 lg:grid-cols-4 lg:px-8">
          <div className="py-6 sm:px-6 sm:first:pl-0">
            <div className="font-mono text-xs text-slate-500">{t.std1Label}</div>
            <div className="font-display mt-1 text-base font-semibold text-slate-900">{t.std1Title}</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.std1Desc}</p>
          </div>
          <div className="py-6 sm:px-6">
            <div className="font-mono text-xs text-slate-500">{t.std2Label}</div>
            <div className="font-display mt-1 text-base font-semibold text-slate-900">{t.std2Title}</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.std2Desc}</p>
          </div>
          <div className="py-6 sm:px-6">
            <div className="font-mono text-xs text-slate-500">{t.std3Label}</div>
            <div className="font-display mt-1 text-base font-semibold text-slate-900">{t.std3Title}</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.std3Desc}</p>
          </div>
          <div className="py-6 sm:px-6 sm:last:pr-0">
            <div className="font-mono text-xs text-slate-500">{t.std4Label}</div>
            <div className="font-display mt-1 text-base font-semibold text-slate-900">{t.std4Title}</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.std4Desc}</p>
          </div>
        </div>
      </section>

      {/* Popular Medicine Categories */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">{t.browseCategories}</h2>
            <p className="mt-1.5 text-sm text-slate-600">{t.searchSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => navigate({ page: 'search' })}
            className="cursor-pointer text-sm font-semibold text-[#0f4c75] hover:underline"
          >
            {t.viewFullCatalog}
          </button>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {categories.map((cat) => (
            <button
              key={cat.slug}
              type="button"
              onClick={() => navigate({ page: 'search', category: cat.slug })}
              className="group cursor-pointer rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-teal-600"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-display text-sm font-semibold text-slate-900 group-hover:text-teal-800">{cat.name}</span>
                <span className="font-mono text-xs tabular-nums text-slate-400">{cat.medicine_count ?? 0}</span>
              </div>
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500">{cat.description}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Recently Viewed (if any) */}
      {recentlyViewed.length > 0 && (
        <section className="border-y border-slate-200 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            <h2 className="font-display text-xl font-bold text-slate-900">{t.recentViewed}</h2>
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {recentlyViewed.map((item) => (
                <button
                  key={item.slug}
                  type="button"
                  onClick={() => navigate({ page: 'medicine', slug: item.slug })}
                  className="cursor-pointer rounded-xl border border-slate-200 bg-slate-50 p-4 text-left transition-colors hover:border-teal-600 hover:bg-white"
                >
                  <div className="font-display text-sm font-semibold text-slate-900">{item.name}</div>
                  <div className="mt-1 text-xs text-slate-500">
                    {item.generic_name} · <span className="font-mono">{item.strength}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Three Capability Spotlights */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          <article className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
              <img src={SCANNER_IMG} alt="Unbranded pharmaceutical box and blister pack ready for OCR scanning" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
            </div>
            <div className="flex flex-1 flex-col p-6">
              <h3 className="font-display text-lg font-bold text-slate-900">{t.spotScannerTitle}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">
                {t.spotScannerDesc}
              </p>
              <button
                type="button"
                onClick={() => navigate({ page: 'scanner' })}
                className="mt-5 inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-[#0f4c75] hover:underline"
              >
                {t.spotScannerBtn} <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </article>

          <article className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
              <img src={ANATOMY_IMG} alt="Translucent human torso anatomical model showing cardiovascular contours" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
            </div>
            <div className="flex flex-1 flex-col p-6">
              <h3 className="font-display text-lg font-bold text-slate-900">{t.spotBodyTitle}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">
                {t.spotBodyDesc}
              </p>
              <button
                type="button"
                onClick={() => navigate({ page: 'body3d' })}
                className="mt-5 inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-[#0f4c75] hover:underline"
              >
                {t.spotBodyBtn} <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </article>

          <article className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
              <img src={PHARMACY_IMG} alt="Minimalist modern clinical pharmacy shelves and glass apothecary bottles" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
            </div>
            <div className="flex flex-1 flex-col p-6">
              <h3 className="font-display text-lg font-bold text-slate-900">{t.spotPriceTitle}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">
                {t.spotPriceDesc}
              </p>
              <button
                type="button"
                onClick={() => navigate({ page: 'compare' })}
                className="mt-5 inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-[#0f4c75] hover:underline"
              >
                {t.spotPriceBtn} <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </article>
        </div>
      </section>

      {/* AI Assistant & Safety Callout */}
      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">{t.howItWorks}</h2>
            <ol className="mt-6 space-y-5">
              <li className="border-t border-slate-200 pt-4">
                <div className="font-display text-base font-semibold text-slate-900">{t.howStep1Title}</div>
                <p className="mt-1 text-sm text-slate-600">{t.howStep1Desc}</p>
              </li>
              <li className="border-t border-slate-200 pt-4">
                <div className="font-display text-base font-semibold text-slate-900">{t.howStep2Title}</div>
                <p className="mt-1 text-sm text-slate-600">{t.howStep2Desc}</p>
              </li>
              <li className="border-t border-slate-200 pt-4">
                <div className="font-display text-base font-semibold text-slate-900">{t.howStep3Title}</div>
                <p className="mt-1 text-sm text-slate-600">{t.howStep3Desc}</p>
              </li>
            </ol>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-8">
            <div>
              <h3 className="font-display text-xl font-bold text-slate-900">{t.chatTitle}</h3>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                {t.chatSubtitle}
              </p>
              <div className="mt-6 space-y-2">
                <button
                  type="button"
                  onClick={() => askAssistant(t.homePrompt1)}
                  className="block w-full cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-left text-sm text-slate-700 hover:border-teal-600"
                >
                  {t.homePrompt1}
                </button>
                <button
                  type="button"
                  onClick={() => askAssistant(t.homePrompt2)}
                  className="block w-full cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-left text-sm text-slate-700 hover:border-teal-600"
                >
                  {t.homePrompt2}
                </button>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => navigate({ page: 'assistant' })}
                className="cursor-pointer rounded-lg bg-[#0f4c75] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3554]"
              >
                {t.openAiAssistantBtn}
              </button>
              <button
                type="button"
                onClick={() => navigate({ page: 'sources' })}
                className="cursor-pointer rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                {t.inspectSourcesBtn}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Trusted Official Sources Directory Preview */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">{t.verifiedSourcesHeading}</h2>
            <p className="mt-1.5 text-sm text-slate-600">{t.sourcesSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => navigate({ page: 'sources' })}
            className="cursor-pointer text-sm font-semibold text-[#0f4c75] hover:underline"
          >
            {t.viewIntegrationStatus}
          </button>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-x-8 gap-y-4 border-t border-slate-200 pt-6 sm:grid-cols-2 lg:grid-cols-3">
          {sources.slice(0, 9).map((src) => (
            <a
              key={src.id}
              href={src.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-start justify-between gap-3 border-b border-slate-200 pb-4 transition-colors hover:border-teal-600"
            >
              <div>
                <div className="font-display text-sm font-semibold text-slate-900 group-hover:text-teal-800">{src.short_name}</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {src.region} · {src.integration_status}
                </div>
              </div>
              <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 group-hover:text-teal-700" />
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
