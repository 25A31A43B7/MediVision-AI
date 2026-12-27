import { AlertTriangle, ExternalLink, RotateCcw, Send, Trash2, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { speakText, stopSpeaking, VoiceButton } from '../components/VoiceButton';
import { useApp } from '../context/AppContext';
import { apiFetch, safeExternalUrl } from '../lib/api';
import type { ChatMessage, Language } from '../types';

export function AssistantPage() {
  const { user, lang, t } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [chatLang, setChatLang] = useState<Language>(lang);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuery, setLastFailedQuery] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setChatLang(lang);
  }, [lang]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const starters = [t.chatStarter1, t.chatStarter2, t.chatStarter3, t.chatStarter4];

  const send = async (textOverride?: string) => {
    const query = (textOverride ?? input).trim();
    if (!query || loading) return;
    setError(null);
    setLastFailedQuery(null);
    if (!textOverride) setInput('');

    if (!textOverride || messages[messages.length - 1]?.content !== query) {
      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: 'user', content: query, created_at: new Date().toISOString() },
      ]);
    }
    setLoading(true);
    try {
      const data = await apiFetch('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: query,
          language: chatLang,
          conversation_id: conversationId,
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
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

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">{t.chatTitle}</h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {t.chatSubtitle} {user ? '' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg bg-slate-200/70 p-1">
            {([
              { code: 'en', label: 'English' },
              { code: 'te', label: 'తెలుగు' },
              { code: 'hi', label: 'हिन्दी' },
            ] as Array<{ code: Language; label: string }>).map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => setChatLang(opt.code)}
                className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold ${
                  chatLang === opt.code ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              stopSpeaking();
              setSpeakingId(null);
              setMessages([]);
              setConversationId(null);
              setError(null);
              setLastFailedQuery(null);
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t.chatNewChat}
          </button>
        </div>
      </div>

      <div className="mt-6 flex min-h-[460px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {messages.length === 0 && (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">{t.emergencyCall}</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {starters.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(s)}
                    className="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 p-3 text-left text-xs font-medium text-slate-700 hover:border-teal-600 hover:bg-white"
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[11px] font-semibold text-slate-600">{t.verifyOfficialLabel}</div>
                <div className="mt-2 flex flex-wrap gap-2">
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
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#0f4c75] hover:border-teal-600 hover:text-teal-800"
                    >
                      {portal.label}
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-[#0f4c75] text-white'
                    : msg.is_emergency
                    ? 'border border-rose-300 bg-rose-50 text-rose-900'
                    : 'border border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                {msg.is_emergency && (
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-rose-800">
                    <AlertTriangle className="h-4 w-4" />
                    {t.emergencyCall}
                  </div>
                )}
                <p className="whitespace-pre-line">{msg.content}</p>
                {msg.missing_info_note && (
                  <div className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <strong>{t.chatMissingInfo}</strong> {msg.missing_info_note}
                  </div>
                )}
                {msg.role === 'assistant' && (
                  <div className="mt-2.5 flex items-center justify-between border-t border-slate-200/80 pt-2 text-[11px] text-slate-500">
                    <span>
                      {msg.confidence_label === 'Source-Grounded'
                        ? t.chatConfGrounded
                        : msg.confidence_label === 'General Education Only'
                        ? t.chatConfGeneral
                        : msg.confidence_label === 'Information Unavailable'
                        ? t.chatConfUnavailable
                        : msg.confidence_label || t.disclaimerShort}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (speakingId === msg.id) {
                          stopSpeaking();
                          setSpeakingId(null);
                        } else {
                          setSpeakingId(msg.id);
                          speakText(msg.content, chatLang, () => setSpeakingId(null));
                        }
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 text-slate-600 hover:text-slate-900"
                    >
                      {speakingId === msg.id ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                      {speakingId === msg.id ? t.voiceStopSpeaking : t.voiceSpeakAnswer}
                    </button>
                  </div>
                )}
                {msg.citations && msg.citations.length > 0 && (
                  <div className="mt-2 space-y-1 border-t border-slate-200/80 pt-2">
                    <div className="text-[11px] font-semibold text-slate-600">{t.chatSourcesHeading}</div>
                    {msg.citations.map((c, idx) => {
                      const safe = safeExternalUrl(c.url);
                      if (!safe) return null;
                      return (
                        <a key={idx} href={safe} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs text-teal-700 hover:underline">
                          <ExternalLink className="h-3 w-3 shrink-0" />
                          {c.title}
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
              {msg.follow_up_questions && msg.follow_up_questions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {msg.follow_up_questions.map((fq) => (
                    <button
                      key={fq}
                      type="button"
                      onClick={() => void send(fq)}
                      className="cursor-pointer rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 hover:border-teal-600"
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
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <p>{error}</p>
              {lastFailedQuery && (
                <button
                  type="button"
                  onClick={() => void send(lastFailedQuery)}
                  className="mt-1.5 inline-flex cursor-pointer items-center gap-1 font-semibold underline"
                >
                  <RotateCcw className="h-3 w-3" /> {t.retry}
                </button>
              )}
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className="flex items-center gap-2 border-t border-slate-200 bg-slate-50 p-4"
        >
          <VoiceButton language={chatLang} onTranscript={(txt) => setInput(txt)} />
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t.chatPlaceholder}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-teal-700 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
            {t.chatSend}
          </button>
        </form>
      </div>
    </div>
  );
}
