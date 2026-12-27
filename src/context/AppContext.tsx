import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, setAuthToken } from '../lib/api';
import { getTranslations, LANGUAGE_META, type TranslationDict } from '../lib/i18n';
import type { Language, PageId, User } from '../types';

export interface RouteState {
  page: PageId;
  query?: string;
  category?: string;
  slug?: string;
  medicineName?: string;
}

export interface RecentItem {
  slug: string;
  name: string;
  generic_name: string;
  strength: string;
  viewedAt: string;
}

interface AppContextValue {
  route: RouteState;
  navigate: (next: RouteState) => void;
  user: User | null;
  token: string | null;
  setSession: (user: User | null, token: string | null) => void;
  logout: () => void;
  lang: Language;
  setLang: (next: Language) => void;
  t: TranslationDict;
  recentlyViewed: RecentItem[];
  addRecentlyViewed: (item: Omit<RecentItem, 'viewedAt'>) => void;
  assistantOpen: boolean;
  setAssistantOpen: (open: boolean) => void;
  assistantPrompt: string | null;
  askAssistant: (prompt: string) => void;
  clearAssistantPrompt: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const RECENT_KEY = 'medivision_recent_medicines';
const LANG_KEY = 'medivision_language';

function loadRecent(): RecentItem[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? (JSON.parse(raw) as RecentItem[]).slice(0, 6) : [];
  } catch {
    return [];
  }
}

function loadLanguage(): Language {
  try {
    const raw = localStorage.getItem(LANG_KEY);
    if (raw === 'te' || raw === 'hi' || raw === 'en') return raw;
    return 'en';
  } catch {
    return 'en';
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<RouteState>({ page: 'home' });
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [lang, setLangState] = useState<Language>(() => loadLanguage());
  const [recentlyViewed, setRecentlyViewed] = useState<RecentItem[]>(() => loadRecent());
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantPrompt, setAssistantPrompt] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.lang = LANGUAGE_META[lang].htmlLang;
  }, [lang]);

  const setLang = useCallback(
    (next: Language) => {
      setLangState(next);
      try {
        localStorage.setItem(LANG_KEY, next);
      } catch {
        // Ignore storage quota errors
      }
      if (token) {
        apiFetch('/api/user/language', {
          method: 'PUT',
          body: JSON.stringify({ language: next }),
        }).catch(() => {
          // Best-effort account sync
        });
      }
    },
    [token]
  );

  const navigate = useCallback((next: RouteState) => {
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const setSession = useCallback((nextUser: User | null, nextToken: string | null) => {
    setAuthToken(nextToken);
    setUser(nextUser);
    setToken(nextToken);
    if (nextUser?.preferred_language === 'te' || nextUser?.preferred_language === 'hi' || nextUser?.preferred_language === 'en') {
      setLangState(nextUser.preferred_language);
      try {
        localStorage.setItem(LANG_KEY, nextUser.preferred_language);
      } catch {
        // ignore
      }
    }
  }, []);

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    setToken(null);
    setRoute({ page: 'home' });
  }, []);

  const addRecentlyViewed = useCallback((item: Omit<RecentItem, 'viewedAt'>) => {
    setRecentlyViewed((prev) => {
      const next = [
        { ...item, viewedAt: new Date().toISOString() },
        ...prev.filter((p) => p.slug !== item.slug),
      ].slice(0, 6);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  const askAssistant = useCallback((prompt: string) => {
    setAssistantPrompt(prompt);
    setAssistantOpen(true);
  }, []);

  const clearAssistantPrompt = useCallback(() => setAssistantPrompt(null), []);

  const t = getTranslations(lang);

  return (
    <AppContext.Provider
      value={{
        route,
        navigate,
        user,
        token,
        setSession,
        logout,
        lang,
        setLang,
        t,
        recentlyViewed,
        addRecentlyViewed,
        assistantOpen,
        setAssistantOpen,
        assistantPrompt,
        askAssistant,
        clearAssistantPrompt,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
