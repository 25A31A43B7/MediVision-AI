import { AlertTriangle, ExternalLink, MessageSquare, RotateCcw, Send, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiFetch, safeExternalUrl } from '../lib/api';
import type { ChatMessage, Language } from '../types';
import { speakText, stopSpeaking, VoiceButton } from './VoiceButton';

const LANG_ORDER: Language[] = ['en', 'te', 'hi'];
const LANG_SHORT: Record<Language, string> = { en: 'EN', te: 'తె', hi: 'हि' };

export function FloatingAssistant() {
  const { assistantOpen, setAssistantOpen, assistantPrompt, clearAssistantPrompt, navigate, lang, t } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [chatLang, setChatLang] = useState<Language>(lang);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuery, setLastFailedQuery] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setChatLang(lang);
  }, [lang]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  const starters = [t.chatStarter1, t.chatStarter2, t.chatStarter3, t.chatStarter4];

  const sendMessage = async (textToSend?: string) => {
    const query = (textToSend ?? input).trim();
    if (!query || loading) return;
    setError(null);
    setLastFailedQuery(null);
    if (!textToSend) setInput('');

    if (!textToSend || messages[messages.length - 1]?.content !== query) {
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: query,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);
    }
    setLoading(true);

    try {
      const historyPayload = messages.slice(-6).map((m) => ({ role: m.role, content: m.content }));
      const data = await apiFetch('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: query,
          language: chatLang,
          conversation_id: conversationId,
          history: historyPayload,
        }),
      });
      if (data.conversation_id) setConversationId(data.conversation_id);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.answer,
          citations: data.citations || [],
          is_emergency: Boolean(data.is_emergency),
          confidence_label: data.confidence_label,
          follow_up_questions: data.follow_up_questions || [],
          missing_info_note: data.missing_info_note,
          created_at: new Date().toISOString(),
        },
      ]);
    } catch (err: any) {
      setError(err?.message || t.chatErrorFallback);
      setLastFailedQuery(query);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (assistantPrompt && assistantOpen) {
      const prompt = assistantPrompt;
      clearAssistantPrompt();
      void sendMessage(prompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assistantPrompt, assistantOpen]);

  const handleSpeak = (msg: ChatMessage) => {
    if (speakingId === msg.id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(msg.id);
    speakText(msg.content, chatLang, () => setSpeakingId(null));
  };

  const clearChat = () => {
    stopSpeaking();
    setSpeakingId(null);
    setMessages([]);
    setConversationId(null);
    setError(null);
    setLastFailedQuery(null);
  };

  const cycleLang = () => {
    const idx = LANG_ORDER.indexOf(chatLang);
    setChatLang(LANG_ORDER[(idx + 1) % LANG_ORDER.length]);
  };

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end">
      {assistantOpen && (
        <div className="mb-3 flex h-[540px] w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-200 bg-[#0f4c75] px-4 py-3 text-white">
            <div className="min-w-0">
              <h2 className="font-display truncate text-sm font-semibold">{t.chatTitle}</h2>
              <p className="truncate text-[11px] text-sky-100">{t.brandTag}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={cycleLang}
                className="cursor-pointer rounded border border-white/30 px-2 py-1 text-[11px] font-semibold hover:bg-white/15"
                title="Switch reply language (EN / తె / हि)"
              >
                {LANG_SHORT[chatLang]}
              </button>
              <button
                type="button"
                onClick={clearChat}
                className="cursor-pointer rounded p-1.5 hover:bg-white/15"
                title={t.chatNewChat}
                aria-label={t.chatNewChat}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setAssistantOpen(false)}
                className="cursor-pointer rounded p-1.5 hover:bg-white/15"
                aria-label={t.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto bg-slate-50 p-4">
            {messages.length === 0 && (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-slate-600">{t.chatSubtitle}</p>
                <div className="space-y-1.5">
                  {starters.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="block w-full cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:border-teal-600 hover:text-teal-800"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="text-[10px] font-semibold text-slate-500">{t.verifyOfficialLabel}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {[
                      { label: t.portalShortCdsco, url: 'https://cdsco.gov.in/' },
                      { label: t.portalShortNppa, url: 'https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine' },
                      { label: t.portalShortJanAushadhi, url: 'https://janaushadhi.gov.in/' },
                      { label: t.portalShortAbdm, url: 'https://drugregistry.abdm.gov.in/' },
                    ].map((portal) => (
                      <a
                        key={portal.url}
                        href={portal.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-[#0f4c75] hover:border-teal-600 hover:text-teal-800"
                      >
                        {portal.label}
                        <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#0f4c75] text-white'
                      : msg.is_emergency
                      ? 'border border-rose-300 bg-rose-50 text-rose-900'
                      : 'border border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  {msg.is_emergency && (
                    <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-rose-800">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>112 / 108</span>
                    </div>
                  )}
                  <p className="whitespace-pre-line">{msg.content}</p>
                  {msg.missing_info_note && (
                    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                      <strong>{t.chatMissingInfo}</strong> {msg.missing_info_note}
                    </div>
                  )}
                  {msg.role === 'assistant' && msg.confidence_label && (
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-1.5 text-[11px] text-slate-500">
                      <span>
                        {msg.confidence_label === 'Source-Grounded'
                          ? t.chatConfGrounded
                          : msg.confidence_label === 'General Education Only'
                          ? t.chatConfGeneral
                          : msg.confidence_label === 'Information Unavailable'
                          ? t.chatConfUnavailable
                          : msg.confidence_label}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSpeak(msg)}
                        className="inline-flex cursor-pointer items-center gap-1 text-slate-600 hover:text-slate-900"
                      >
                        {speakingId === msg.id ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                        {speakingId === msg.id ? t.voiceStopSpeaking : t.voiceSpeakAnswer}
                      </button>
                    </div>
                  )}
                  {msg.citations && msg.citations.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                      <div className="text-[11px] font-semibold text-slate-500">{t.chatSourcesHeading}</div>
                      {msg.citations.map((c, idx) => {
                        const safe = safeExternalUrl(c.url);
                        if (!safe) return null;
                        return (
                          <a
                            key={`${msg.id}-c-${idx}`}
                            href={safe}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 text-[11px] text-teal-700 hover:underline"
                          >
                            <ExternalLink className="h-3 w-3 shrink-0" />
                            <span className="truncate">{c.title}</span>
                          </a>
                        );
                      })}
                    </div>
                  )}
                </div>
                {msg.follow_up_questions && msg.follow_up_questions.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {msg.follow_up_questions.map((fq) => (
                      <button
                        key={fq}
                        type="button"
                        onClick={() => void sendMessage(fq)}
                        className="cursor-pointer rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 hover:border-teal-600 hover:text-teal-800"
                      >
                        {fq}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {loading && <div className="text-xs text-slate-500">{t.chatThinking}</div>}
            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <p>{error}</p>
                {lastFailedQuery && (
                  <button
                    type="button"
                    onClick={() => void sendMessage(lastFailedQuery)}
                    className="mt-1.5 inline-flex cursor-pointer items-center gap-1 font-semibold text-rose-900 underline"
                  >
                    <RotateCcw className="h-3 w-3" /> {t.retry}
                  </button>
                )}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
          >
            <VoiceButton language={chatLang} onTranscript={(txt) => setInput(txt)} />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t.chatPlaceholder}
              className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label={t.chatSend}
              className="inline-flex cursor-pointer items-center justify-center rounded-lg bg-teal-700 p-2 text-white transition-colors hover:bg-teal-800 disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
            <span className="truncate pr-2">{t.consultDoctor}</span>
            <button
              type="button"
              onClick={() => {
                setAssistantOpen(false);
                navigate({ page: 'assistant' });
              }}
              className="cursor-pointer font-medium text-[#0f4c75] hover:underline whitespace-nowrap shrink-0"
            >
              {t.navAssistant} →
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setAssistantOpen(!assistantOpen)}
        aria-label={assistantOpen ? t.close : t.askAssistant}
        className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#0f4c75] px-4 py-3 text-sm font-semibold text-white shadow-lg transition-transform hover:scale-[1.02] hover:bg-[#0c3554] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f4c75]"
      >
        <MessageSquare className="h-4 w-4" />
        <span className="whitespace-nowrap">{t.navAssistant}</span>
      </button>
    </div>
  );
}
