import { useApp } from '../context/AppContext';

export function Footer() {
  const { navigate, t } = useApp();

  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-4">
          <div className="md:col-span-1">
            <div className="font-display text-lg font-bold tracking-tight text-slate-900">MediVision AI</div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">{t.brandTag}</p>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">{t.disclaimerShort}</p>
          </div>

          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">{t.footerNavHeading}</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
              <li><button type="button" onClick={() => navigate({ page: 'search' })} className="cursor-pointer hover:text-slate-900">{t.searchMedicine}</button></li>
              <li><button type="button" onClick={() => navigate({ page: 'compare' })} className="cursor-pointer hover:text-slate-900">{t.navCompare}</button></li>
              <li><button type="button" onClick={() => navigate({ page: 'body3d' })} className="cursor-pointer hover:text-slate-900">{t.navBody}</button></li>
              <li><button type="button" onClick={() => navigate({ page: 'scanner' })} className="cursor-pointer hover:text-slate-900">{t.navScanner}</button></li>
              <li><button type="button" onClick={() => navigate({ page: 'assistant' })} className="cursor-pointer hover:text-slate-900">{t.navAssistant}</button></li>
            </ul>
          </div>

          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">{t.footerAccountHeading}</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
              <li><button type="button" onClick={() => navigate({ page: 'saved' })} className="cursor-pointer hover:text-slate-900">{t.navSaved}</button></li>
              <li><button type="button" onClick={() => navigate({ page: 'dashboard' })} className="cursor-pointer hover:text-slate-900">{t.navDashboard}</button></li>
              <li><button type="button" onClick={() => navigate({ page: 'admin' })} className="cursor-pointer hover:text-slate-900">{t.navAdmin}</button></li>
              <li><button type="button" onClick={() => navigate({ page: 'about' })} className="cursor-pointer hover:text-slate-900">{t.navAbout}</button></li>
              <li><button type="button" onClick={() => navigate({ page: 'contact' })} className="cursor-pointer hover:text-slate-900">{t.navContact}</button></li>
            </ul>
          </div>

          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">{t.verifiedSourcesHeading}</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
              <li><a href="https://drugregistry.abdm.gov.in/" target="_blank" rel="noopener noreferrer" className="hover:text-slate-900">ABDM Drug Registry</a></li>
              <li><a href="https://cdsco.gov.in/" target="_blank" rel="noopener noreferrer" className="hover:text-slate-900">CDSCO India</a></li>
              <li><a href="https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine" target="_blank" rel="noopener noreferrer" className="hover:text-slate-900">NPPA Pharma Sahi Daam</a></li>
              <li><a href="https://www.ipc.gov.in/PvPI/adr.html" target="_blank" rel="noopener noreferrer" className="hover:text-slate-900">IPC / PvPI ADR Reporting</a></li>
              <li><a href="https://janaushadhi.gov.in/" target="_blank" rel="noopener noreferrer" className="hover:text-slate-900">PMBI Jan Aushadhi</a></li>
            </ul>
          </div>
        </div>

        <div className="mt-10 border-t border-slate-200 pt-6 text-xs leading-relaxed text-slate-500">
          <p>{t.footerDisclaimer}</p>
          <p className="mt-2">{t.emergencyCall}</p>
          <p className="mt-2">© {new Date().getFullYear()} MediVision AI.</p>
        </div>
      </div>
    </footer>
  );
}
