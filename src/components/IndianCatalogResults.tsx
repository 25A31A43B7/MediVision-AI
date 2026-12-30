import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

type Record = {
  id: string; kind: 'brand' | 'generic'; brand: string; product: string; generic: string;
  substances: string; supplier: string; dose_form: string; route: string; updated_on: string;
  match_type: 'name_match' | 'possible_match';
};
type Result = {status:'ready'|'unavailable'; source_url:string; release:string|null; items:Record[]; has_more:boolean};
type Lang = 'en'|'te'|'hi';
const COPY = {
  en:{ heading:'Indian medicine catalog (CDCI)', loading:'Checking the Indian catalog…',
    unavailable:'The Indian catalog is not connected in this deployment. Check the official registry below.',
    none:'No matching name in this catalog release. Check the spelling and strength on the package.',
    exact:'Name match – confirm the exact pack and strength', possible:'Possible name match – confirm before using',
    generic:'Generic formulation', ingredients:'Listed active ingredients', supplier:'Listed supplier', form:'Dosage form', route:'Route',
    absent:'Not listed', note:'These records identify medicines, not treatment advice. Confirm the product, strength and pack with a pharmacist. This catalog does not establish current approval, dosage advice, side effects, price or availability.',
    release:'Dataset release', more:'More matches exist. Enter the full name and strength.', source:'Official CDCI source' },
  te:{ heading:'భారతీయ మందుల జాబితా (CDCI)', loading:'భారతీయ మందుల జాబితాలో వెతుకుతున్నాం…',
    unavailable:'ఈ వెబ్‌సైట్‌లో భారతీయ మందుల జాబితా ఇంకా కనెక్ట్ కాలేదు. కింద ఉన్న అధికారిక వెబ్‌సైట్‌లో చూడండి.',
    none:'ఈ జాబితాలో ఆ పేరు దొరకలేదు. మందు ప్యాకెట్‌పై పేరు, మోతాదు సరిగా చూసి మళ్లీ వెతకండి.',
    exact:'పేరు సరిపోలింది – మందు ప్యాక్, మోతాదు సరిచూడండి', possible:'పేరు దగ్గరగా ఉంది – వాడే ముందు ఖచ్చితంగా చూసుకోండి',
    generic:'మందు అసలు పేరు', ingredients:'మందులోని పదార్థాలు', supplier:'సరఫరాదారు', form:'మందు రూపం', route:'వాడే మార్గం',
    absent:'సమాచారం లేదు', note:'ఈ జాబితా మందును గుర్తించడానికి మాత్రమే. ఎలా వాడాలి, ఎంత మోతాదు తీసుకోవాలి అనే సలహా కాదు. మందు, మోతాదు, ప్యాక్‌ను ఫార్మసిస్ట్‌తో సరిచూసుకోండి. ధర, నిల్వ, దుష్ప్రభావాలు లేదా ప్రస్తుత అనుమతి ఈ జాబితాతో నిర్ధారణ కావు.',
    release:'జాబితా విడుదల తేదీ', more:'ఇంకా ఫలితాలు ఉన్నాయి. పూర్తి పేరు, మోతాదు ఇచ్చి వెతకండి.', source:'అధికారిక CDCI వెబ్‌సైట్' },
  hi:{ heading:'भारतीय दवा सूची (CDCI)', loading:'भारतीय दवा सूची में खोज रहे हैं…',
    unavailable:'इस वेबसाइट पर भारतीय दवा सूची अभी उपलब्ध नहीं है। नीचे आधिकारिक वेबसाइट देखें।',
    none:'इस सूची में नाम नहीं मिला। पैकेट पर नाम और ताकत की जाँच करें।',
    exact:'नाम मिला – पैक और ताकत की पुष्टि करें', possible:'मिलता-जुलता नाम – उपयोग से पहले पुष्टि करें',
    generic:'दवा का सामान्य नाम', ingredients:'दवा के सक्रिय घटक', supplier:'आपूर्तिकर्ता', form:'दवा का रूप', route:'देने का तरीका',
    absent:'जानकारी उपलब्ध नहीं', note:'यह सूची केवल दवा पहचानने के लिए है, उपचार या खुराक की सलाह नहीं। फार्मासिस्ट से दवा, ताकत और पैक की पुष्टि करें। इससे वर्तमान मंजूरी, कीमत, उपलब्धता या दुष्प्रभावों की पुष्टि नहीं होती।',
    release:'डेटासेट की रिलीज़', more:'और परिणाम हैं। पूरा नाम और ताकत लिखें।', source:'आधिकारिक CDCI स्रोत' },
};
const SOURCE = 'https://www.nrces.in/services/national-releases';

export function IndianCatalogResults({query,lang}: {query:string;lang:Lang}) {
  const c=COPY[lang]||COPY.en;
  const [result,setResult]=useState<Result|null>(null);
  const [loading,setLoading]=useState(false);
  useEffect(()=>{
    const q=query.trim();
    let cancelled=false;
    setResult(null);
    if(q.length<2||q.length>120){setLoading(false);return}
    setLoading(true);
    void apiFetch<Result>('/api/indian-catalog?q='+encodeURIComponent(q))
      .then(r=>{if(!cancelled)setResult(r)})
      .catch(()=>{if(!cancelled)setResult({status:'unavailable',source_url:SOURCE,release:null,items:[],has_more:false})})
      .finally(()=>{if(!cancelled)setLoading(false)});
    return()=>{cancelled=true};
  },[query]);
  if(query.trim().length<2||query.trim().length>120)return null;
  return <section className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/50 p-4" aria-live="polite">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-lg font-bold text-slate-900">{c.heading}</h2>
      <a className="text-xs font-semibold text-teal-800 underline" href={SOURCE} target="_blank" rel="noopener noreferrer">{c.source} ↗</a>
    </div>
    {loading ? <p className="text-sm text-slate-600">{c.loading}</p> :
      result?.status==='unavailable' || !result ? <p className="text-sm text-slate-600">{c.unavailable}</p> :
      <>
        <p className="text-xs text-slate-600">{c.release}: {result.release}</p>
        {result.items.length===0?<p className="text-sm text-slate-700">{c.none}</p>:
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {result.items.map(r=><article key={r.kind+':'+r.id} className="rounded-lg border border-slate-200 bg-white p-3">
              <span className="text-xs font-semibold text-teal-800">{r.match_type==='name_match'?c.exact:c.possible}</span>
              <h3 className="mt-1 break-words text-base font-bold text-slate-900">{r.brand||r.generic}</h3>
              {r.product&&r.product!==r.brand&&<p className="text-sm text-slate-700">{r.product}</p>}
              <dl className="mt-2 space-y-1 text-xs text-slate-600">
                {[[c.generic,r.generic],[c.ingredients,r.substances],[c.supplier,r.supplier],[c.form,r.dose_form],[c.route,r.route]].map(([k,v])=><div key={k}><dt className="font-semibold">{k}</dt><dd>{v||c.absent}</dd></div>)}
              </dl>
              <p className="mt-2 text-[10px] text-slate-500">CDCI ID: {r.id}</p>
            </article>)}
          </div>}
        {result.has_more&&<p className="text-xs text-slate-600">{c.more}</p>}
        <p className="text-xs text-slate-600">{c.note}</p>
      </>}
  </section>;
}
