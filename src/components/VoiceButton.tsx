import { Mic, MicOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { LANGUAGE_META } from '../lib/i18n';
import type { Language } from '../types';

interface VoiceButtonProps {
  onTranscript: (text: string) => void;
  language?: Language;
  className?: string;
  title?: string;
  showLabel?: boolean;
}

export function VoiceButton({
  onTranscript,
  language,
  className = '',
  title,
  showLabel = false,
}: VoiceButtonProps) {
  const { lang: appLang, t } = useApp();
  const activeLang = language ?? appLang;
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore cleanup errors
      }
    };
  }, []);

  const toggle = () => {
    setError(null);
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setError(t.voiceUnsupported);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = LANGUAGE_META[activeLang].speechCode;
      rec.interimResults = false;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => setListening(true);
      rec.onend = () => setListening(false);
      rec.onerror = (event: any) => {
        setListening(false);
        const code = String(event?.error || '');
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setError(t.voiceDenied);
        } else if (code === 'network') {
          setError(t.voiceNetwork);
        } else if (code === 'no-speech') {
          setError(t.voiceNoSpeech);
        } else if (code === 'aborted') {
          setError(null);
        } else {
          setError(t.voiceNoSpeech);
        }
      };
      rec.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) {
          onTranscript(String(transcript).trim());
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setListening(false);
      setError(t.voiceDenied);
    }
  };

  return (
    <div className="relative inline-flex items-center">
      <button
        type="button"
        onClick={toggle}
        title={title || (listening ? t.voiceStop : t.voiceStart)}
        aria-label={listening ? t.voiceStop : title || t.voiceStart}
        className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border p-2 transition-colors focus-visible:outline-2 focus-visible:outline-teal-700 ${
          listening
            ? 'border-rose-300 bg-rose-50 text-rose-700'
            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
        } ${className}`}
      >
        {listening ? <MicOff className="h-4 w-4 shrink-0" /> : <Mic className="h-4 w-4 shrink-0" />}
        {showLabel && (
          <span className="text-xs font-medium whitespace-nowrap">
            {listening ? t.voiceListening : t.voiceStart}
          </span>
        )}
      </button>
      {error && (
        <div
          role="alert"
          className="absolute right-0 top-full z-50 mt-1.5 w-64 rounded-lg border border-rose-200 bg-white p-2.5 text-xs leading-relaxed text-rose-700 shadow-lg"
        >
          <div className="flex items-start justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="cursor-pointer font-bold text-rose-500 hover:text-rose-800"
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function speakText(text: string, language: Language = 'en', onEnd?: () => void): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const targetCode = LANGUAGE_META[language].speechCode;
    utter.lang = targetCode;
    utter.rate = 0.96;

    const voices = window.speechSynthesis.getVoices();
    const exactMatch = voices.find((v) => v.lang.toLowerCase() === targetCode.toLowerCase());
    const prefixMatch = voices.find((v) => v.lang.toLowerCase().startsWith(language));
    if (exactMatch) utter.voice = exactMatch;
    else if (prefixMatch) utter.voice = prefixMatch;

    if (onEnd) utter.onend = onEnd;
    utter.onerror = () => onEnd?.();

    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
