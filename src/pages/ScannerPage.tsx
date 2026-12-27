import { Camera, RefreshCw, Search, ShieldAlert, SwitchCamera, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { useTeluguTranslations, type TranslatableEntry } from '../hooks/useTeluguTranslations';
import { apiFetch } from '../lib/api';
import type { EquivalentMatch, ScanExtraction } from '../types';

export function ScannerPage() {
  const { navigate, lang, t } = useApp();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [result, setResult] = useState<{ extraction: ScanExtraction; database_matches: EquivalentMatch[]; safety_notice: string } | null>(null);
  const [correctedName, setCorrectedName] = useState('');

  const translationEntries = useMemo<TranslatableEntry[]>(() => {
    if (!result?.extraction || lang !== 'te') return [];
    const list: TranslatableEntry[] = [];
    if (result.extraction.warnings_visible) {
      list.push({ key: 'scan:warnings', text: result.extraction.warnings_visible });
    }
    if (result.extraction.visible_text_summary) {
      list.push({ key: 'scan:summary', text: result.extraction.visible_text_summary });
    }
    return list;
  }, [result, lang]);

  const tx = useTeluguTranslations(lang, translationEntries);

  const formatConfidence = (raw: string) => {
    const lower = String(raw || '').toLowerCase();
    if (lower.includes('high')) return t.scanConfHigh;
    if (lower.includes('medium')) return t.scanConfMedium;
    if (lower.includes('low')) return t.scanConfLow;
    if (lower.includes('unreadable')) return t.scanConfUnreadable;
    return raw;
  };

  const formatMatchType = (raw: string) => {
    const lower = String(raw || '').toLowerCase();
    if (lower.includes('exact')) return t.exactMatch;
    if (lower.includes('ingredient') || lower.includes('salt') || lower.includes('generic')) {
      return t.activeIngredientMatch;
    }
    if (lower.includes('possible') || lower.includes('unverified')) return t.tierBShortBadge;
    return raw;
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
  };

  useEffect(() => () => stopCamera(), []);

  const startCamera = async (desiredFacing: 'environment' | 'user' = facingMode) => {
    setCameraError(null);
    stopCamera();

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setCameraError(t.scanErrInsecure);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(t.scanErrInsecure);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: desiredFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setFacingMode(desiredFacing);
      setCameraActive(true);
      setPreviewUrl(null);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err: any) {
      const name = String(err?.name || '');
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError(t.scanErrPermission);
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError(t.scanErrNotFound);
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setCameraError(t.scanErrInUse);
      } else if (name === 'SecurityError') {
        setCameraError(t.scanErrInsecure);
      } else {
        setCameraError(t.scanErrGeneric);
      }
    }
  };

  const switchCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    void startCamera(next);
  };

  const runExtraction = async (dataUrl: string, mimeType: string) => {
    setScanning(true);
    setScanError(null);
    setResult(null);
    const base64 = dataUrl.split(',')[1] || '';
    try {
      const data = await apiFetch('/api/scanner/extract', {
        method: 'POST',
        body: JSON.stringify({ image_base64: base64, mime_type: mimeType }),
      });
      setResult(data);
      setCorrectedName(data.extraction?.extracted_name || data.extraction?.generic_name || data.extraction?.brand_name || '');
    } catch (err: any) {
      setScanError(err?.message || t.scanErrFailed);
    } finally {
      setScanning(false);
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setPreviewUrl(dataUrl);
    stopCamera();
    void runExtraction(dataUrl, 'image/jpeg');
  };

  const handleRetake = () => {
    setPreviewUrl(null);
    setResult(null);
    setScanError(null);
    void startCamera(facingMode);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setScanError(t.scanErrFileType);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setScanError(t.scanErrFileSize);
      return;
    }
    stopCamera();
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setPreviewUrl(dataUrl);
      void runExtraction(dataUrl, file.type);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-slate-200 pb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">{t.scanTitle}</h1>
        <p className="mt-1.5 text-sm text-slate-600">{t.scanSubtitle}</p>
      </div>

      <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{t.scanSafetyNotice}</span>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Camera & Upload Controls */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap gap-2.5">
            {!cameraActive ? (
              <button
                type="button"
                onClick={() => void startCamera(facingMode)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#0f4c75] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3554]"
              >
                <Camera className="h-4 w-4" />
                {t.scanStartCamera}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={capturePhoto}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
                >
                  {t.scanCapture}
                </button>
                <button
                  type="button"
                  onClick={switchCamera}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  title={facingMode === 'environment' ? t.scanFrontCam : t.scanRearCam}
                >
                  <SwitchCamera className="h-4 w-4" />
                  {t.scanSwitchCamera}
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700"
                >
                  {t.scanStopCamera}
                </button>
              </>
            )}

            {previewUrl && !cameraActive && (
              <button
                type="button"
                onClick={handleRetake}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {t.scanRetake}
              </button>
            )}

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50">
              <Upload className="h-4 w-4" />
              {t.scanUpload}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleFileUpload} className="sr-only" />
            </label>
          </div>

          {cameraError && (
            <div role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs leading-relaxed text-rose-800">
              {cameraError}
            </div>
          )}

          <div className="mt-5 aspect-[4/3] overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            {cameraActive ? (
              <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />
            ) : previewUrl ? (
              <img src={previewUrl} alt="Captured medicine strip" className="h-full w-full object-contain" />
            ) : (
              <img
                src="/src/assets/images/scanner_packaging_guide_1798189688745.jpg"
                alt="Medicine strip photography guide"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover opacity-85"
              />
            )}
          </div>
          {cameraActive && (
            <p className="mt-2 text-xs text-slate-500">
              {facingMode === 'environment' ? t.scanRearCam : t.scanFrontCam}
            </p>
          )}
        </section>

        {/* Extraction Results */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="font-display text-lg font-bold text-slate-900">{t.scanExtractedTitle}</h2>

          {scanning && <p className="mt-4 text-sm text-slate-500">{t.scanReading}</p>}
          {scanError && <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{scanError}</div>}

          {!scanning && !result && !scanError && (
            <p className="mt-4 text-sm text-slate-500">{t.scanSubtitle}</p>
          )}

          {result && (
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  {t.scanConfidence}: <strong className="font-semibold text-slate-900">{formatConfidence(result.extraction.confidence)}</strong>
                </span>
                {lang === 'te' && translationEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => tx.setShowOriginal(!tx.showOriginal)}
                    className="cursor-pointer rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-[#0f4c75] hover:border-teal-600 hover:text-teal-800"
                  >
                    {tx.showOriginal ? t.showTeluguTranslation : t.showOriginalEnglish}
                  </button>
                )}
              </div>

              {lang === 'te' && tx.loading && (
                <p className="text-[11px] text-slate-500">{t.translatingToTelugu}</p>
              )}
              {lang === 'te' && tx.hasAnyFailure && !tx.loading && (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                  {t.translationFallbackNote}
                </p>
              )}

              <dl className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-slate-500">{t.scanBrand}</dt>
                  <dd className="font-medium text-slate-900">{result.extraction.brand_name || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t.scanGeneric}</dt>
                  <dd className="font-medium text-slate-900">{result.extraction.active_ingredients || result.extraction.generic_name || '—'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500">{t.scanComposition}</dt>
                  <dd className="text-xs font-medium text-slate-900">{result.extraction.composition || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t.scanStrength}</dt>
                  <dd className="font-mono text-xs text-slate-900">{result.extraction.strength || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t.scanForm}</dt>
                  <dd className="text-slate-900">{result.extraction.dosage_form || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t.scanManufacturer}</dt>
                  <dd className="text-xs text-slate-900">{result.extraction.manufacturer || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t.scanExpiry}</dt>
                  <dd className="font-mono text-xs text-slate-900">{result.extraction.expiry_date || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t.scanBatch}</dt>
                  <dd className="font-mono text-xs text-slate-900">{result.extraction.batch_number || '—'}</dd>
                </div>
                {result.extraction.warnings_visible && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-slate-500">{t.scanWarnings}</dt>
                    <dd className="text-xs text-slate-800">{tx.getText('scan:warnings', result.extraction.warnings_visible)}</dd>
                  </div>
                )}
              </dl>

              {result.extraction.visible_text_summary && (
                <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                  {tx.getText('scan:summary', result.extraction.visible_text_summary)}
                </div>
              )}

              <div className="border-t border-slate-200 pt-4">
                <label className="block text-xs font-semibold text-slate-700">{t.scanName}</label>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={correctedName}
                    onChange={(e) => setCorrectedName(e.target.value)}
                    placeholder={t.searchPlaceholder}
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => navigate({ page: 'search', query: correctedName.trim() })}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#0f4c75] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {t.scanSearchMatch}
                  </button>
                </div>
              </div>

              {result.database_matches.length > 0 && (
                <div className="border-t border-slate-200 pt-4">
                  <h3 className="text-xs font-semibold text-slate-700">{t.possibleMatchesHeading}</h3>
                  <div className="mt-2 space-y-2">
                    {result.database_matches.map((m) => (
                      <button
                        key={m.medicine_id}
                        type="button"
                        onClick={() => navigate({ page: 'medicine', slug: m.slug })}
                        className="block w-full cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-left text-xs hover:border-teal-600"
                      >
                        <div className="font-semibold text-slate-900">{m.name} ({m.strength})</div>
                        <div className="text-slate-500">{formatMatchType(m.match_type)}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
