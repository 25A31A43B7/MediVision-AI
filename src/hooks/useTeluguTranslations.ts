import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import type { Language } from '../types';

export interface TranslatableEntry {
  key: string;
  text: string | null | undefined;
}

// Session-level memory cache keyed by `${lang}:${text}` so page switches are instantaneous
const MEMORY_CACHE = new Map<string, string>();

function hasNonTrivialEnglish(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length < 3) return false;
  // Already Telugu with no substantial English words
  if (/[\u0C00-\u0C7F]/.test(trimmed) && !/[a-zA-Z]{5,}/.test(trimmed)) return false;
  return /[a-zA-Z]{2,}/.test(trimmed);
}

export function useTeluguTranslations(lang: Language, entries: TranslatableEntry[]) {
  const [translatedMap, setTranslatedMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [failedKeys, setFailedKeys] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const reqSeqRef = useRef(0);

  // Build a stable signature for effect deduplication
  const normalizedEntries = useMemo(() => {
    const out: Array<{ key: string; text: string }> = [];
    for (const e of entries) {
      const txt = String(e.text ?? '').trim();
      if (e.key && hasNonTrivialEnglish(txt)) {
        out.push({ key: e.key, text: txt });
      }
    }
    return out;
  }, [entries]);

  const signature = useMemo(() => {
    if (lang !== 'te' || normalizedEntries.length === 0) return '';
    return normalizedEntries.map((e) => `${e.key}=${e.text.length}:${e.text.slice(0, 24)}`).join('|');
  }, [lang, normalizedEntries]);

  useEffect(() => {
    if (lang !== 'te') {
      setTranslatedMap({});
      setFailedKeys({});
      setError(null);
      setLoading(false);
      setShowOriginal(false);
      return;
    }

    if (normalizedEntries.length === 0) {
      setLoading(false);
      return;
    }

    const fromCache: Record<string, string> = {};
    const pending: Array<{ key: string; text: string }> = [];
    for (const entry of normalizedEntries) {
      const memKey = `te:${entry.text}`;
      const hit = MEMORY_CACHE.get(memKey);
      if (hit) {
        fromCache[entry.key] = hit;
      } else {
        pending.push(entry);
      }
    }

    if (Object.keys(fromCache).length > 0) {
      setTranslatedMap((prev) => ({ ...prev, ...fromCache }));
    }

    if (pending.length === 0) {
      setLoading(false);
      setError(null);
      return;
    }

    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);

    const runBatches = async () => {
      const nextTranslations: Record<string, string> = {};
      const nextFailed: Record<string, boolean> = {};
      let firstError: string | null = null;

      try {
        for (let i = 0; i < pending.length; i += 24) {
          const chunk = pending.slice(i, i + 24);
          const data = await apiFetch<{
            translations?: Record<string, string>;
            fallback_keys?: string[];
            error?: string | null;
          }>('/api/translate', {
            method: 'POST',
            body: JSON.stringify({ lang: 'te', items: chunk }),
          });

          if (seq !== reqSeqRef.current) return;

          const got = data.translations || {};
          for (const item of chunk) {
            if (got[item.key]) {
              MEMORY_CACHE.set(`te:${item.text}`, got[item.key]);
              nextTranslations[item.key] = got[item.key];
            } else {
              nextFailed[item.key] = true;
            }
          }
          if (data.error && !firstError) firstError = data.error;
        }
      } catch (err: any) {
        if (seq !== reqSeqRef.current) return;
        firstError = err?.message || 'Translation service unavailable';
        for (const item of pending) nextFailed[item.key] = true;
      }

      if (seq === reqSeqRef.current) {
        if (Object.keys(nextTranslations).length > 0) {
          setTranslatedMap((prev) => ({ ...prev, ...nextTranslations }));
        }
        setFailedKeys(nextFailed);
        setError(firstError);
        setLoading(false);
      }
    };

    void runBatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, signature]);

  const getText = (key: string, original: string | null | undefined): string => {
    const raw = String(original ?? '');
    if (lang !== 'te' || showOriginal) return raw;
    return translatedMap[key] || raw;
  };

  const hasAnyFailure = Object.keys(failedKeys).length > 0 || Boolean(error);

  return {
    getText,
    loading,
    failedKeys,
    hasAnyFailure,
    error,
    showOriginal,
    setShowOriginal,
    translatedCount: Object.keys(translatedMap).length,
  };
}
