import { useApp } from '../context/AppContext';

export function AboutPage() {
  const { lang, t } = useApp();

  if (lang === 'te') {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="border-b border-slate-200 pb-6">
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">{t.aboutTitle}</h1>
          <p className="mt-2 text-base text-slate-600">{t.brandTag}</p>
        </div>

        <div className="mt-8 space-y-8 text-sm leading-relaxed text-slate-700">
          <section>
            <h2 className="font-display text-xl font-bold text-slate-900">మా లక్ష్యం — నిజమైన సమాచారం</h2>
            <p className="mt-2">
              MediVision AI ఎప్పుడూ తప్పుడు ధరలు, తప్పుడు డిస్కౌంట్లు లేదా నిర్ధారించని వైద్య సమాచారాన్ని సృష్టించదు. ప్రతి మందు వివరానికి అసలు అధికారిక లింక్, తేదీ మరియు ధృవీకరణ స్థితి విడిగా ఉంటాయి.
            </p>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-slate-900">మేము పాటించే నియమాలు</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li><strong>ప్రతి అంశానికి విడిగా తనిఖీ:</strong> మందు ఉపయోగం, సైడ్ ఎఫెక్ట్స్, పదార్థాలు, ధరలు విడిగా ట్రాక్ చేస్తాం.</li>
              <li><strong>భారత్ vs విదేశీ డేటా:</strong> US FDA, DailyMed, RxNorm సమాచారం కేవలం అంతర్జాతీయ సూచన మాత్రమే — దాన్ని భారత CDSCO అనుమతిగా చూపించం.</li>
              <li><strong>ధరల్లో నిజాయితీ:</strong> Manufacturer MRP, NPPA Ceiling, Jan Aushadhi MRP మరియు ఫార్మసీ చెక్ లింకులను విడిగా చూపిస్తాం.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-xl font-bold text-slate-900">మీ గోప్యత</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>పాస్‌వర్డ్‌లు భద్రంగా హాష్ చేసి సేవ్ చేస్తాం.</li>
              <li>స్కానర్‌లో అప్‌లోడ్ చేసిన ఫోటోలు కేవలం ప్యాక్‌పై ఉన్న అక్షరాలను చదవడానికే వాడుతాం, బయట పబ్లిష్ చేయం.</li>
              <li>బయటి API కీలు అన్నీ సర్వర్‌లోనే భద్రంగా ఉంటాయి.</li>
            </ul>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="border-b border-slate-200 pb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">{t.aboutTitle}</h1>
        <p className="mt-2 text-base text-slate-600">{t.brandTag}</p>
      </div>

      <div className="mt-8 space-y-8 text-sm leading-relaxed text-slate-700">
        <section>
          <h2 className="font-display text-xl font-bold text-slate-900">Our Real-Data Mission</h2>
          <p className="mt-2">
            MediVision AI is designed around a simple healthcare engineering principle: transparency matters more than volume. Rather than inventing prices, discounts, stock status, or unverified medical claims, every record links back to its original official source, records retrieval timestamps, and distinguishes Indian regulatory information from international reference databases.
          </p>
        </section>

        <section>
          <h2 className="font-display text-xl font-bold text-slate-900">Strict Source Governance</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li><strong>Per-Field Verification:</strong> Uses, side effects, composition, pricing, and purchase URLs are tracked independently so a single verified field never makes an entire medicine look fully verified.</li>
            <li><strong>India-First Regulatory Clarity:</strong> US FDA, DailyMed, and RxNorm records are clearly labeled as international references and are never assumed to establish CDSCO approval in India.</li>
            <li><strong>Controlled Automatic Discovery:</strong> Newly retrieved public label records enter the Admin Verification Queue with duplicate detection before public visibility.</li>
            <li><strong>Honest Price Transparency:</strong> Manufacturer MRP, NPPA ceiling prices, pharmacy selling prices, and Jan Aushadhi MRPs remain distinct. Unavailable live APIs show clear notices instead of estimates.</li>
          </ul>
        </section>

        <section>
          <h2 className="font-display text-xl font-bold text-slate-900">Privacy & Data Handling</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>Authentication passwords are stored hashed with random-salted scrypt; session tokens stay in memory rather than browser storage.</li>
            <li>Camera photographs sent to the AI Medicine Scanner are analyzed on the server strictly to extract visible label text and are never published.</li>
            <li>Voice recognition uses your browser’s permission prompt and can be replaced with text input at any time.</li>
            <li>All external API keys remain strictly inside server environment variables and are never exposed to the browser.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
