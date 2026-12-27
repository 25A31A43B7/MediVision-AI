import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';

export function ContactPage() {
  const { t } = useApp();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatus(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/contact', {
        method: 'POST',
        body: JSON.stringify({ name, email, subject, message }),
      });
      setStatus({ ok: true, text: res.message });
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (err: any) {
      setStatus({ ok: false, text: err?.message || 'Unable to submit message.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="border-b border-slate-200 pb-6">
        <h1 className="font-display text-3xl font-bold text-slate-900">{t.contactTitle}</h1>
        <p className="mt-1.5 text-sm text-slate-600">
          {t.contactIntro}
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 md:grid-cols-12">
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 md:col-span-7">
          <div>
            <label className="block text-xs font-semibold text-slate-700">{t.contactName}</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">{t.contactEmail}</label>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">{t.contactSubject}</label>
            <input required value={subject} onChange={(e) => setSubject(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">{t.contactMessage}</label>
            <textarea required rows={5} value={message} onChange={(e) => setMessage(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none" />
          </div>
          {status && (
            <div className={`rounded-lg border px-3 py-2 text-xs ${status.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
              {status.text}
            </div>
          )}
          <button type="submit" disabled={submitting} className="cursor-pointer rounded-lg bg-[#0f4c75] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3554] disabled:opacity-50">
            {submitting ? t.contactSending : t.contactSend}
          </button>
        </form>

        <div className="space-y-4 md:col-span-5">
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-xs leading-relaxed text-rose-900">
            <h2 className="font-display text-sm font-bold">{t.contactEmergencyHeading}</h2>
            <p className="mt-1.5">{t.emergencyCall}</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs leading-relaxed text-slate-600">
            <h2 className="font-display text-sm font-bold text-slate-900">{t.contactAdrHeading}</h2>
            <p className="mt-1.5">
              {t.consultDoctor}{' '}
              <a href="https://www.ipc.gov.in/PvPI/adr.html" target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 hover:underline">
                IPC / PvPI ADR Reporting Portal
              </a>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
