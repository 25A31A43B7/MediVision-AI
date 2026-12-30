// server.ts
import "dotenv/config";
import express from "express";
import crypto2 from "node:crypto";
import fs3 from "node:fs";
import path3 from "node:path";
import { createServer as createViteServer } from "vite";
import { z } from "zod";

// server/cdci.ts
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
var CDCI_SOURCE = "https://www.nrces.in/services/national-releases";
function searchCdci(rawQuery, databasePath = process.env.CDCI_DB_PATH || path.resolve("data/cdci.sqlite")) {
  const q = rawQuery.trim().toLowerCase().replace(/\s+/g, " ");
  const empty = { status: "unavailable", source_url: CDCI_SOURCE, release: null, items: [], has_more: false };
  if (!fs.existsSync(databasePath)) return empty;
  let db2;
  try {
    db2 = new DatabaseSync(databasePath, { readOnly: true });
    const release = db2.prepare("SELECT value FROM metadata WHERE key = 'release'").get()?.value;
    if (!release) return empty;
    if (q.length < 2 || q.length > 120) return { ...empty, status: "ready", release };
    const columns = "id, kind, brand, product, generic, substances, supplier, country, dose_form, route, updated_on";
    const exact = db2.prepare(`
      SELECT ${columns} FROM catalog
      WHERE brand_norm = ? COLLATE NOCASE OR product_norm = ? COLLATE NOCASE OR generic_norm = ? COLLATE NOCASE
      ORDER BY CASE WHEN kind = 'generic' THEN 0 ELSE 1 END, brand_norm, id LIMIT 21
    `).all(q, q, q);
    const out = exact.slice(0, 20).map((r) => ({ ...r, match_type: "name_match" }));
    let more = exact.length > 20;
    if (out.length < 20) {
      const like = q.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
      const partial = db2.prepare(`
        SELECT ${columns} FROM catalog
        WHERE (brand_norm LIKE ? ESCAPE '\\' OR product_norm LIKE ? ESCAPE '\\' OR generic_norm LIKE ? ESCAPE '\\')
          AND NOT (brand_norm = ? COLLATE NOCASE OR product_norm = ? COLLATE NOCASE OR generic_norm = ? COLLATE NOCASE)
        ORDER BY CASE WHEN kind = 'generic' THEN 0 ELSE 1 END, brand_norm, generic_norm, id LIMIT ?
      `).all(like, like, like, q, q, q, 21 - out.length);
      more = more || partial.length + out.length > 20;
      out.push(...partial.slice(0, 20 - out.length).map((r) => ({ ...r, match_type: "possible_match" })));
    }
    return { status: "ready", source_url: CDCI_SOURCE, release, items: out, has_more: more };
  } catch (err) {
    console.error("CDCI index unavailable:", err instanceof Error ? err.message : String(err));
    return empty;
  } finally {
    db2?.close();
  }
}

// server/db.ts
import fs2 from "node:fs";
import path2 from "node:path";
import { DatabaseSync as DatabaseSync2 } from "node:sqlite";

// server/seedData.ts
var SEED_SOURCES = [
  {
    name: "ABDM Drug Registry",
    short_name: "ABDM",
    region: "India",
    source_type: "Official Government Source",
    url: "https://drugregistry.abdm.gov.in/",
    api_endpoint: "https://drugregistrysbx.abdm.gov.in/dr/v3",
    integration_status: "Credentials Required",
    notes: "Ayushman Bharat Digital Mission Drug Registry. Official API integration requires ABDM_CLIENT_ID and ABDM_CLIENT_SECRET onboarding credentials."
  },
  {
    name: "CDSCO \u2014 Central Drugs Standard Control Organisation",
    short_name: "CDSCO",
    region: "India",
    source_type: "Official Government Source",
    url: "https://cdsco.gov.in/",
    api_endpoint: null,
    integration_status: "Official Portal Reference",
    notes: "National drug regulatory authority for India. Publishes approved new drugs, safety notices, and regulatory circulars via official portal."
  },
  {
    name: "NPPA \u2014 Pharma Sahi Daam",
    short_name: "NPPA",
    region: "India",
    source_type: "Official Government Source",
    url: "https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine",
    api_endpoint: "https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine",
    integration_status: "Official Portal Reference",
    notes: "Government-regulated ceiling prices and scheduled formulation MRP lookup. No public unauthenticated REST JSON API."
  },
  {
    name: "Indian Pharmacopoeia Commission \u2014 PvPI",
    short_name: "IPC / PvPI",
    region: "India",
    source_type: "Official Government Source",
    url: "https://www.ipc.gov.in/PvPI/",
    api_endpoint: null,
    integration_status: "Official Portal Reference",
    notes: "Pharmacovigilance Programme of India for adverse drug reaction (ADR) reporting and safety monitoring. Direct ADR portal: https://www.ipc.gov.in/PvPI/adr.html"
  },
  {
    name: "PMBI \u2014 Pradhan Mantri Bhartiya Janaushadhi Pariyojana",
    short_name: "Jan Aushadhi",
    region: "India",
    source_type: "Official Government Source",
    url: "https://janaushadhi.gov.in/",
    api_endpoint: "https://janaushadhi.gov.in/product-portfolio/product-view-list",
    integration_status: "Official Portal Reference",
    notes: "Official portfolio of affordable generic medicines in India and published product MRPs. No public REST API; portal reference linked."
  },
  {
    name: "OpenFDA Drug Label API",
    short_name: "OpenFDA",
    region: "International (US)",
    source_type: "Official Government Source",
    url: "https://open.fda.gov/apis/drug/label/",
    api_endpoint: "https://api.fda.gov/drug/label.json",
    integration_status: "Live Public API",
    notes: "Live structured drug labeling data from the US FDA. International reference only \u2014 does not establish Indian CDSCO approval or INR pricing."
  },
  {
    name: "NLM RxNorm API",
    short_name: "RxNorm",
    region: "International (US)",
    source_type: "Official Government Source",
    url: "https://www.nlm.nih.gov/research/umls/rxnorm/",
    api_endpoint: "https://rxnav.nlm.nih.gov/REST/drugs.json",
    integration_status: "Live Public API",
    notes: "Normalized clinical drug naming and active ingredient identifier registry (RxCUI) from US National Library of Medicine."
  },
  {
    name: "NLM DailyMed SPL",
    short_name: "DailyMed",
    region: "International (US)",
    source_type: "Official Government Source",
    url: "https://dailymed.nlm.nih.gov/",
    api_endpoint: "https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json",
    integration_status: "Live Public API",
    notes: "Official Structured Product Labeling (SPL) documents for drug indications, warnings, interactions, and storage."
  },
  {
    name: "NCBI PubMed",
    short_name: "PubMed",
    region: "International",
    source_type: "Official Government Source",
    url: "https://pubmed.ncbi.nlm.nih.gov/",
    api_endpoint: null,
    integration_status: "Official Portal Reference",
    notes: "Peer-reviewed biomedical literature citation reference."
  },
  {
    name: "World Health Organization \u2014 Essential Medicines",
    short_name: "WHO",
    region: "International",
    source_type: "Official Government Source",
    url: "https://www.who.int/groups/expert-committee-on-selection-and-use-of-essential-medicines",
    api_endpoint: null,
    integration_status: "Official Portal Reference",
    notes: "Global Essential Medicines List and pharmacology guidance reference."
  }
];
var SEED_MANUFACTURERS = [
  {
    name: "Sun Pharmaceutical Industries",
    country: "India",
    official_url: "https://sunpharma.com/",
    notes: "Major Indian pharmaceutical manufacturer. Official website reference; no public open medicine API."
  },
  {
    name: "Cipla",
    country: "India",
    official_url: "https://www.cipla.com/",
    notes: "Indian multinational pharmaceutical manufacturer. Verify product inserts directly via official portal."
  },
  {
    name: "Dr. Reddy's Laboratories",
    country: "India",
    official_url: "https://www.drreddys.com/",
    notes: "Indian multinational pharmaceutical manufacturer. Official corporate and patient resource reference."
  },
  {
    name: "Lupin",
    country: "India",
    official_url: "https://www.lupin.com/",
    notes: "Indian multinational pharmaceutical company. Official product safety documents available via portal."
  },
  {
    name: "Zydus Lifesciences",
    country: "India",
    official_url: "https://www.zyduslife.com/",
    notes: "Indian pharmaceutical and life sciences company."
  },
  {
    name: "Torrent Pharmaceuticals",
    country: "India",
    official_url: "https://www.torrentpharma.com/",
    notes: "Indian pharmaceutical manufacturer focusing on cardiovascular, CNS, and gastro segments."
  }
];
var SEED_PHARMACIES = [
  {
    name: "PMBI Jan Aushadhi",
    website_url: "https://janaushadhi.gov.in/",
    search_url_template: "https://janaushadhi.gov.in/product-portfolio/product-view-list",
    integration_status: "Official Portal Reference",
    requires_prescription_notice: 1,
    notes: "Government of India generic medicine portfolio. Live product availability requires checking official Jan Aushadhi Kendras."
  },
  {
    name: "Tata 1mg",
    website_url: "https://www.1mg.com/",
    search_url_template: "https://www.1mg.com/search/all?name={query}",
    integration_status: "Credentials Required",
    requires_prescription_notice: 1,
    notes: "Live price and stock API requires authorized commercial partnership (TATA1MG_API_KEY). No unauthorized scraping performed."
  },
  {
    name: "Apollo Pharmacy",
    website_url: "https://www.apollopharmacy.in/",
    search_url_template: "https://www.apollopharmacy.in/search-medicines/{query}",
    integration_status: "Credentials Required",
    requires_prescription_notice: 1,
    notes: "Live price and stock API requires authorized partnership (APOLLO_PHARMACY_API_KEY). Links open the official search portal."
  },
  {
    name: "PharmEasy",
    website_url: "https://pharmeasy.in/",
    search_url_template: "https://pharmeasy.in/search/all?name={query}",
    integration_status: "Credentials Required",
    requires_prescription_notice: 1,
    notes: "Live price and stock API requires authorized partnership (PHARMEASY_API_KEY). No prices invented."
  },
  {
    name: "Netmeds",
    website_url: "https://www.netmeds.com/",
    search_url_template: "https://www.netmeds.com/catalogsearch/result/{query}/all",
    integration_status: "Credentials Required",
    requires_prescription_notice: 1,
    notes: "Live price and stock API requires authorized partnership (NETMEDS_API_KEY). No prices invented."
  }
];
var SEED_CATEGORIES = [
  { slug: "tablets", name: "Tablets", description: "Oral solid dosage tablets and film-coated formulations.", icon_key: "pill" },
  { slug: "capsules", name: "Capsules", description: "Hard and soft gelatin oral capsule formulations.", icon_key: "capsule" },
  { slug: "syrups", name: "Syrups", description: "Liquid oral suspensions and solutions.", icon_key: "beaker" },
  { slug: "injections", name: "Injections", description: "Parenteral vials, ampoules, and pre-filled pens.", icon_key: "syringe" },
  { slug: "ointments", name: "Ointments", description: "Semi-solid oil-based topical applications.", icon_key: "droplet" },
  { slug: "creams", name: "Creams", description: "Water-miscible topical skin formulations.", icon_key: "sparkles" },
  { slug: "eye-drops", name: "Eye Drops", description: "Sterile ophthalmic liquid drops.", icon_key: "eye" },
  { slug: "ear-drops", name: "Ear Drops", description: "Otic drops for ear canal conditions.", icon_key: "ear" },
  { slug: "nasal-sprays", name: "Nasal Sprays", description: "Metered intranasal spray formulations.", icon_key: "wind" },
  { slug: "inhalers", name: "Inhalers", description: "Respiratory pressurized metered-dose and dry-powder inhalers.", icon_key: "lungs" },
  { slug: "supplements", name: "Medical Supplements", description: "Documented vitamins, minerals, and nutritional adjuncts.", icon_key: "heart-pulse" },
  { slug: "devices", name: "Medical Devices", description: "Monitoring instruments and therapeutic devices.", icon_key: "activity" }
];
var SEED_REFERENCE_MEDICINES = [
  {
    slug: "paracetamol-acetaminophen-500mg",
    name: "Paracetamol (Acetaminophen)",
    brand_name: "Generic INN Reference",
    generic_name: "Paracetamol / Acetaminophen",
    category_slug: "tablets",
    active_ingredients: "Paracetamol (Acetaminophen)",
    composition: "Paracetamol IP 500 mg (verify exact product label for brand-specific excipients)",
    strength: "500 mg",
    available_forms: "Tablets, Oral Suspension / Syrup, IV Infusion (check manufacturer pack)",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 0,
    uses: "Temporarily reduces fever and relieves minor aches and pains such as headache, muscular aches, toothache, and discomfort associated with the common cold (reference monograph).",
    benefits: "Widely studied antipyretic and analgesic option generally gentler on the gastric mucosa than NSAIDs when kept within documented maximum daily limits.",
    mechanism_of_action: "Acts primarily in the central nervous system by inhibiting prostaglandin synthesis and modulating descending pain pathways; weak peripheral anti-inflammatory action.",
    side_effects: "Generally well tolerated within recommended limits; occasional nausea or mild rash may occur.",
    serious_side_effects: "Severe hepatic injury (liver damage) with overdose or chronic excess; rare severe skin reactions (such as Stevens-Johnson syndrome or toxic epidermal necrolysis).",
    precautions: "Check all concurrent cold/flu or pain medicines for hidden acetaminophen/paracetamol to avoid accidental duplication. Use caution in patients with liver disease or regular alcohol consumption.",
    contraindications: "Severe hepatic impairment or known hypersensitivity to paracetamol/acetaminophen.",
    drug_interactions: "Warfarin (prolonged regular use may increase INR/bleeding risk); hepatotoxic drugs; enzyme inducers (e.g., certain anticonvulsants) may increase toxic metabolite formation.",
    food_interactions: "Alcohol increases the risk of severe liver injury when combined with paracetamol.",
    warnings: "Overdose warning: Exceeding recommended daily limits can cause life-threatening liver failure. Seek immediate emergency care if overdose is suspected.",
    storage: "Store at controlled room temperature away from moisture and heat. Follow exact product carton instructions.",
    dosage_info: "Educational reference only \u2014 consult a qualified physician or pharmacist and read the official product label for age-, weight-, and organ-function-appropriate dosing. Never self-adjust maximum daily limits.",
    pregnancy_warning: "Consult a healthcare professional before use during pregnancy or breastfeeding.",
    indian_approval_status: "Verify specific branded/generic product in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed OTC & Rx labeling and WHO Essential Medicines List",
    reference_url: "https://open.fda.gov/apis/drug/label/",
    reference_title: "OpenFDA / DailyMed Acetaminophen Monograph & WHO EML Reference",
    reference_org: "OpenFDA / DailyMed / WHO",
    reference_id: "RXCUI-161",
    faqs: [
      { q: "Are Paracetamol and Acetaminophen the same medicine?", a: "Yes. Paracetamol is the International Nonproprietary Name (INN) commonly used in India and the UK, while Acetaminophen is used in the United States." },
      { q: "Why is combining multiple cold medicines risky?", a: "Many combination cold and pain products contain paracetamol. Taking more than one can unintentionally exceed safe daily liver limits." }
    ],
    adme_notes: {
      administration: "Swallowed orally as a tablet or liquid suspension (also available intravenously in clinical settings).",
      absorption: "Rapidly absorbed mainly from the small intestine.",
      distribution: "Distributed evenly throughout most body tissues via the bloodstream.",
      metabolism: "Primarily metabolized in the liver via glucuronidation and sulfation; a small fraction forms NAPQI, detoxified by glutathione.",
      excretion: "Excreted mainly by the kidneys into urine as conjugated metabolites.",
      target_organs: ["brain", "liver", "kidneys", "stomach"]
    }
  },
  {
    slug: "metformin-hydrochloride-500mg",
    name: "Metformin Hydrochloride",
    brand_name: "Generic INN Reference",
    generic_name: "Metformin Hydrochloride",
    category_slug: "tablets",
    active_ingredients: "Metformin Hydrochloride",
    composition: "Metformin Hydrochloride 500 mg (immediate or extended release \u2014 verify product label)",
    strength: "500 mg",
    available_forms: "Immediate-release Tablets, Extended-release Tablets",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 1,
    uses: "Prescription adjunct to diet and exercise to improve glycemic control in adults and eligible pediatric patients with type 2 diabetes mellitus (reference labeling).",
    benefits: "First-line oral biguanide medicine that lowers blood glucose without typically causing hypoglycemia when used alone.",
    mechanism_of_action: "Decreases hepatic glucose production, reduces intestinal absorption of glucose, and improves peripheral insulin sensitivity.",
    side_effects: "Common gastrointestinal effects include diarrhea, nausea, vomiting, flatulence, abdominal discomfort, and metallic taste; vitamin B12 reduction with long-term use.",
    serious_side_effects: "Rare but serious lactic acidosis (especially in severe renal impairment, acute illness, hypoxia, or excessive alcohol intake).",
    precautions: "Renal function (eGFR) should be assessed before initiation and periodically thereafter. May need temporary interruption before iodinated contrast imaging procedures.",
    contraindications: "Severe renal impairment (eGFR < 30 mL/min/1.73m\xB2), acute or chronic metabolic acidosis including diabetic ketoacidosis, known hypersensitivity.",
    drug_interactions: "Cationic drugs cleared by renal tubular secretion, carbonic anhydrase inhibitors (topiramate), alcohol, and iodinated contrast media.",
    food_interactions: "Often advised with meals to reduce stomach upset; limit alcohol intake to lower lactic acidosis risk.",
    warnings: "Prescription-only medication. Lactic acidosis is a medical emergency requiring immediate hospital evaluation.",
    storage: "Store in a tightly closed container at room temperature, protected from moisture and light.",
    dosage_info: "Strictly clinician-prescribed based on blood glucose targets, kidney function, and formulation (IR vs ER). Do not alter or discontinue without consulting your doctor.",
    pregnancy_warning: "Discuss glycemic management options during pregnancy and lactation with your physician.",
    indian_approval_status: "Verify specific branded/generic product in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed Rx labeling & WHO Essential Medicines List",
    reference_url: "https://dailymed.nlm.nih.gov/",
    reference_title: "DailyMed Metformin Hydrochloride Structured Product Labeling",
    reference_org: "NLM DailyMed / OpenFDA",
    reference_id: "RXCUI-6809",
    faqs: [
      { q: "Does Metformin commonly cause low blood sugar on its own?", a: "When used alone, metformin rarely causes hypoglycemia, though risk increases if combined with insulin or sulfonylureas." },
      { q: "Why do doctors check kidney tests with Metformin?", a: "Metformin is cleared unchanged by the kidneys; reduced kidney function increases the risk of drug accumulation and lactic acidosis." }
    ],
    adme_notes: {
      administration: "Taken orally, typically alongside meals to improve gastrointestinal tolerance.",
      absorption: "Absorbed primarily from the upper small intestine; incomplete oral bioavailability.",
      distribution: "Minimally bound to plasma proteins; enters tissues via organic cation transporters.",
      metabolism: "Not significantly metabolized by the liver.",
      excretion: "Excreted unchanged in the urine by the kidneys via glomerular filtration and tubular secretion.",
      target_organs: ["liver", "intestines", "kidneys", "stomach"]
    }
  },
  {
    slug: "amoxicillin-500mg-capsule",
    name: "Amoxicillin",
    brand_name: "Generic INN Reference",
    generic_name: "Amoxicillin",
    category_slug: "capsules",
    active_ingredients: "Amoxicillin",
    composition: "Amoxicillin 500 mg (as trihydrate \u2014 verify product label)",
    strength: "500 mg",
    available_forms: "Capsules, Tablets, Oral Suspension / Syrup",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 1,
    uses: "Prescription beta-lactam antibiotic used to treat confirmed or strongly suspected susceptible bacterial infections (e.g., certain respiratory, ear/nose/throat, skin, and urinary tract infections). Does not treat viral infections.",
    benefits: "Targeted bactericidal activity against susceptible Gram-positive and select Gram-negative bacteria.",
    mechanism_of_action: "Inhibits bacterial cell wall mucopeptide synthesis by binding to penicillin-binding proteins, causing cell lysis.",
    side_effects: "Diarrhea, nausea, vomiting, mild skin rash, or oral/vaginal candidiasis.",
    serious_side_effects: "Severe allergic/anaphylactic reactions, Clostridioides difficile-associated diarrhea (severe watery or bloody stools), rare severe cutaneous reactions.",
    precautions: "Always verify penicillin or cephalosporin allergy history before use. Completing prescribed courses helps prevent antimicrobial resistance.",
    contraindications: "History of serious hypersensitivity reaction to amoxicillin, penicillins, or other beta-lactam antibiotics.",
    drug_interactions: "Probenecid (may increase blood levels), oral anticoagulants (possible INR elevation), methotrexate, and certain oral contraceptives (discuss backup guidance).",
    food_interactions: "Can generally be taken with or without food; check exact product instructions.",
    warnings: "Prescription-only antibiotic (Schedule H in India \u2014 verify exact pack). Misuse for colds or flu contributes to antibiotic resistance.",
    storage: "Store capsules/tablets in a cool, dry place below temperature printed on carton. Reconstituted suspensions have strict short-term storage limits.",
    dosage_info: "Must be prescribed by a licensed clinician based on infection type, susceptibility, renal status, and patient weight.",
    pregnancy_warning: "Consult a physician for risk-benefit assessment during pregnancy or breastfeeding.",
    indian_approval_status: "Verify specific product in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed Rx labeling & WHO Essential Medicines List",
    reference_url: "https://open.fda.gov/apis/drug/label/",
    reference_title: "OpenFDA Amoxicillin Labeling Reference",
    reference_org: "OpenFDA / DailyMed / WHO",
    reference_id: "RXCUI-723",
    faqs: [
      { q: "Does Amoxicillin work against viral colds or flu?", a: "No. Antibiotics only treat bacterial infections and are ineffective against viruses." }
    ],
    adme_notes: {
      administration: "Administered orally as capsules, tablets, or reconstituted liquid suspension.",
      absorption: "Rapidly and reliably absorbed from the gastrointestinal tract.",
      distribution: "Distributes widely into most body tissues and fluids (limited entry into CSF unless meninges are inflamed).",
      metabolism: "Partially metabolized in the liver to inactive penicilloic acid.",
      excretion: "Primarily excreted in urine via the kidneys.",
      target_organs: ["lungs", "intestines", "kidneys", "liver"]
    }
  },
  {
    slug: "omeprazole-20mg-capsule",
    name: "Omeprazole",
    brand_name: "Generic INN Reference",
    generic_name: "Omeprazole",
    category_slug: "capsules",
    active_ingredients: "Omeprazole",
    composition: "Omeprazole 20 mg (delayed-release / gastro-resistant pellets)",
    strength: "20 mg",
    available_forms: "Delayed-release Capsules, Gastro-resistant Tablets",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 1,
    uses: "Proton pump inhibitor (PPI) indicated for conditions involving excess stomach acid such as GERD, peptic ulcer disease, and erosive esophagitis (verify exact product indication).",
    benefits: "Reduces gastric acid secretion effectively, enabling mucosal healing and symptom relief.",
    mechanism_of_action: "Irreversibly binds and inhibits the H+/K+-ATPase enzyme system (proton pump) in gastric parietal cells.",
    side_effects: "Headache, abdominal pain, nausea, diarrhea, flatulence, or constipation.",
    serious_side_effects: "With prolonged use: low magnesium, vitamin B12 deficiency, bone fracture risk, C. difficile diarrhea, or acute interstitial nephritis.",
    precautions: "Investigate alarm symptoms (unexplained weight loss, difficulty swallowing, GI bleeding) with a physician rather than masking them with acid suppression.",
    contraindications: "Hypersensitivity to substituted benzimidazoles; co-administration with rilpivirine-containing products.",
    drug_interactions: "Clopidogrel (reduced antiplatelet activation via CYP2C19 inhibition), methotrexate, warfarin, digoxin, and pH-dependent absorbed drugs (e.g., ketoconazole, atazanavir).",
    food_interactions: "Typically taken prior to a meal as directed on product label; swallow delayed-release capsules whole without crushing.",
    warnings: "Use the lowest effective duration advised by your clinician. Check with a doctor before long-term unsupervised use.",
    storage: "Store in original moisture-resistant packaging at room temperature.",
    dosage_info: "Educational reference only. Duration and dosing depend on clinical diagnosis and must follow official prescribing advice.",
    pregnancy_warning: "Consult a healthcare professional before use in pregnancy or lactation.",
    indian_approval_status: "Verify specific product in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed labeling & WHO Essential Medicines List",
    reference_url: "https://dailymed.nlm.nih.gov/",
    reference_title: "DailyMed Omeprazole Delayed-Release Labeling",
    reference_org: "NLM DailyMed / OpenFDA",
    reference_id: "RXCUI-7646",
    faqs: [
      { q: "Why must delayed-release omeprazole capsules be swallowed whole?", a: "The enteric coating protects the drug from being destroyed by stomach acid before it reaches the small intestine for absorption." }
    ],
    adme_notes: {
      administration: "Swallowed orally with enteric coating intact, usually before food.",
      absorption: "Absorbed rapidly in the small intestine once the protective coating dissolves.",
      distribution: "Highly bound to plasma proteins (~95%); concentrates in acidic parietal cells.",
      metabolism: "Extensively metabolized in the liver via CYP2C19 and CYP3A4.",
      excretion: "Most metabolites are excreted in urine by the kidneys; remainder via bile/feces.",
      target_organs: ["stomach", "intestines", "liver", "kidneys"]
    }
  },
  {
    slug: "atorvastatin-10mg-tablet",
    name: "Atorvastatin",
    brand_name: "Generic INN Reference",
    generic_name: "Atorvastatin Calcium",
    category_slug: "tablets",
    active_ingredients: "Atorvastatin",
    composition: "Atorvastatin Calcium equivalent to Atorvastatin 10 mg",
    strength: "10 mg",
    available_forms: "Film-coated Tablets",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 1,
    uses: "Prescription lipid-lowering statin used alongside lifestyle measures to manage elevated LDL cholesterol and lower cardiovascular risk in eligible patients.",
    benefits: "Lowers LDL cholesterol and triglycerides while modestly increasing HDL cholesterol, reducing long-term cardiovascular event risk.",
    mechanism_of_action: "Competitively inhibits HMG-CoA reductase in the liver, reducing cholesterol synthesis and upregulating hepatic LDL receptors.",
    side_effects: "Muscle aches (myalgia), joint pain, mild GI upset, or elevated liver transaminases.",
    serious_side_effects: "Rare rhabdomyolysis (severe muscle breakdown with kidney injury) and clinically significant hepatotoxicity.",
    precautions: "Report unexplained muscle pain, tenderness, weakness, or dark urine promptly. Periodic lipid and liver enzyme monitoring may be recommended.",
    contraindications: "Active liver disease or unexplained persistent elevations in hepatic transaminases; pregnancy and breastfeeding.",
    drug_interactions: "Strong CYP3A4 inhibitors (e.g., clarithromycin, itraconazole), cyclosporine, gemfibrozil, and certain HIV/HCV antivirals.",
    food_interactions: "Avoid large quantities of grapefruit juice, which inhibits CYP3A4 metabolism and elevates blood levels.",
    warnings: "Prescription-only medication. Do not stop statin therapy abruptly without consulting your prescribing doctor.",
    storage: "Store at controlled room temperature in original pack away from moisture.",
    dosage_info: "Determined individually by a clinician based on cardiovascular risk profile and lipid panel results.",
    pregnancy_warning: "Generally contraindicated during pregnancy and breastfeeding \u2014 consult a physician immediately if pregnant or planning pregnancy.",
    indian_approval_status: "Verify specific product in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed Rx labeling & WHO Essential Medicines List",
    reference_url: "https://open.fda.gov/apis/drug/label/",
    reference_title: "OpenFDA Atorvastatin Calcium Prescribing Information",
    reference_org: "OpenFDA / DailyMed",
    reference_id: "RXCUI-83367",
    faqs: [
      { q: "Why should large amounts of grapefruit juice be avoided?", a: "Grapefruit compounds slow down the CYP3A4 liver enzyme responsible for clearing atorvastatin, raising the risk of side effects." }
    ],
    adme_notes: {
      administration: "Taken orally as a film-coated tablet once daily.",
      absorption: "Rapidly absorbed from the GI tract; subject to extensive first-pass metabolism.",
      distribution: "Highly protein bound (>98%); primarily acts inside hepatic tissue.",
      metabolism: "Extensively metabolized in the liver by CYP3A4 to active metabolites.",
      excretion: "Eliminated primarily via bile into feces after hepatic metabolism; minimal renal excretion.",
      target_organs: ["liver", "heart", "intestines"]
    }
  },
  {
    slug: "azithromycin-500mg-tablet",
    name: "Azithromycin",
    brand_name: "Generic INN Reference",
    generic_name: "Azithromycin",
    category_slug: "tablets",
    active_ingredients: "Azithromycin",
    composition: "Azithromycin Dihydrate equivalent to Azithromycin 500 mg",
    strength: "500 mg",
    available_forms: "Film-coated Tablets, Oral Suspension",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 1,
    uses: "Prescription macrolide antibiotic used for specific susceptible bacterial infections determined by a clinician. Ineffective against viral infections.",
    benefits: "High tissue penetration and long half-life allow short prescribed courses when clinically indicated.",
    mechanism_of_action: "Binds to the 50S ribosomal subunit of susceptible bacteria, inhibiting bacterial protein synthesis.",
    side_effects: "Nausea, diarrhea, abdominal pain, loose stools, or mild headache.",
    serious_side_effects: "QT interval prolongation (abnormal heart rhythm), severe allergic reactions, hepatotoxicity, and C. difficile diarrhea.",
    precautions: "Use with caution in patients with known QT prolongation, electrolyte disturbances (low potassium/magnesium), bradycardia, or myasthenia gravis.",
    contraindications: "Known hypersensitivity to macrolide antibiotics; history of cholestatic jaundice or hepatic dysfunction associated with prior azithromycin use.",
    drug_interactions: "Drugs that prolong QT interval (e.g., certain antiarrhythmics, antipsychotics), warfarin, and nelfinavir.",
    food_interactions: "Check exact formulation label; antacids containing aluminum or magnesium should be spaced from dosing.",
    warnings: "Prescription-only antibiotic. Unnecessary use promotes serious antibiotic resistance.",
    storage: "Store at room temperature in a dry place away from children.",
    dosage_info: "Strictly follow the prescribed schedule from a licensed physician. Never reuse leftover antibiotics.",
    pregnancy_warning: "Consult a qualified clinician before use during pregnancy or breastfeeding.",
    indian_approval_status: "Verify specific product in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed Rx labeling & WHO Essential Medicines List",
    reference_url: "https://open.fda.gov/apis/drug/label/",
    reference_title: "OpenFDA Azithromycin Label Reference",
    reference_org: "OpenFDA / DailyMed",
    reference_id: "RXCUI-18631",
    faqs: [
      { q: "Can Azithromycin treat a viral fever?", a: "No. Azithromycin targets bacteria, not viruses. Using antibiotics for viral illness increases drug resistance." }
    ],
    adme_notes: {
      administration: "Administered orally as tablets or suspension.",
      absorption: "Rapidly absorbed from the GI tract into circulation.",
      distribution: "Concentrates strongly inside tissues, lungs, and immune cells (phagocytes).",
      metabolism: "Minimal hepatic metabolism.",
      excretion: "Eliminated primarily unchanged via biliary excretion into feces.",
      target_organs: ["lungs", "heart", "liver", "intestines"]
    }
  },
  {
    slug: "ibuprofen-400mg-tablet",
    name: "Ibuprofen",
    brand_name: "Generic INN Reference",
    generic_name: "Ibuprofen",
    category_slug: "tablets",
    active_ingredients: "Ibuprofen",
    composition: "Ibuprofen IP 400 mg",
    strength: "400 mg",
    available_forms: "Tablets, Oral Suspension, Topical Gel",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 0,
    uses: "Nonsteroidal anti-inflammatory drug (NSAID) used for temporary relief of pain, inflammation, fever, menstrual cramps, and musculoskeletal soreness (verify exact strength Rx status locally).",
    benefits: "Dual analgesic and anti-inflammatory effect for inflammatory pain conditions.",
    mechanism_of_action: "Reversibly inhibits cyclooxygenase (COX-1 and COX-2) enzymes, decreasing prostaglandin production.",
    side_effects: "Stomach upset, heartburn, nausea, dizziness, or mild fluid retention.",
    serious_side_effects: "Gastrointestinal bleeding or ulceration, acute kidney injury, elevated cardiovascular thrombotic risk, severe allergic reactions.",
    precautions: "Avoid in dehydration, active peptic ulcer disease, severe kidney/heart failure, or late pregnancy. Avoid stacking with other NSAIDs.",
    contraindications: "Known NSAID hypersensitivity, history of aspirin-induced asthma, active GI bleeding, peri-operative CABG setting.",
    drug_interactions: "Low-dose aspirin (may interfere with cardioprotective effect), anticoagulants, corticosteroids, ACE inhibitors/ARBs, diuretics, lithium, and methotrexate.",
    food_interactions: "Taking with food or milk can help lessen stomach irritation; avoid alcohol.",
    warnings: "Use the lowest effective duration. Seek urgent care for black/tarry stools, chest pain, or shortness of breath.",
    storage: "Store tightly closed in a cool, dry place.",
    dosage_info: "Follow official product label or clinician instructions; pediatric dosing must always be guided by a qualified clinician.",
    pregnancy_warning: "Avoid NSAIDs in late pregnancy (third trimester) due to fetal risks; consult a clinician at any stage.",
    indian_approval_status: "Verify specific product in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed labeling & WHO Essential Medicines List",
    reference_url: "https://open.fda.gov/apis/drug/label/",
    reference_title: "OpenFDA Ibuprofen Labeling Reference",
    reference_org: "OpenFDA / DailyMed / WHO",
    reference_id: "RXCUI-5640",
    faqs: [
      { q: "Can Ibuprofen be taken alongside other pain relievers like diclofenac?", a: "Combining two NSAIDs increases stomach bleeding and kidney injury risk without added benefit. Consult a doctor or pharmacist." }
    ],
    adme_notes: {
      administration: "Taken orally with water, preferably after food.",
      absorption: "Rapidly absorbed from the stomach and small intestine.",
      distribution: "Highly bound to plasma proteins (~99%); enters synovial fluid.",
      metabolism: "Extensively metabolized in the liver via oxidation and glucuronidation.",
      excretion: "Eliminated mainly as metabolites in the urine via the kidneys.",
      target_organs: ["stomach", "kidneys", "liver", "heart"]
    }
  },
  {
    slug: "cetirizine-10mg-tablet",
    name: "Cetirizine Hydrochloride",
    brand_name: "Generic INN Reference",
    generic_name: "Cetirizine Hydrochloride",
    category_slug: "tablets",
    active_ingredients: "Cetirizine Hydrochloride",
    composition: "Cetirizine Hydrochloride 10 mg",
    strength: "10 mg",
    available_forms: "Tablets, Oral Syrup / Solution",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 0,
    uses: "Second-generation antihistamine used for symptomatic relief of allergic rhinitis (sneezing, runny/itchy nose, watery eyes) and chronic urticaria (hives).",
    benefits: "Long-acting selective H1-receptor blockade with less sedation than first-generation antihistamines.",
    mechanism_of_action: "Selectively inhibits peripheral histamine H1 receptors, blunting the allergic inflammatory response.",
    side_effects: "Mild drowsiness/somnolence, fatigue, dry mouth, or headache.",
    serious_side_effects: "Rare hypersensitivity reactions or severe urinary retention in predisposed individuals.",
    precautions: "Use caution when driving or operating machinery until individual sensitivity to drowsiness is known; kidney impairment may require clinician dose adjustment.",
    contraindications: "Hypersensitivity to cetirizine, hydroxyzine, or any formulation component.",
    drug_interactions: "Central nervous system depressants (alcohol, sedatives, opioids) may increase drowsiness.",
    food_interactions: "Alcohol amplifies sedation; can be taken with or without food.",
    warnings: "Verify age appropriateness and exact local OTC/prescription classification on the package.",
    storage: "Store at room temperature protected from moisture.",
    dosage_info: "Follow official product label or pharmacist/physician guidance, especially in kidney impairment.",
    pregnancy_warning: "Consult a healthcare professional before using during pregnancy or breastfeeding.",
    indian_approval_status: "Verify specific product in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed labeling",
    reference_url: "https://open.fda.gov/apis/drug/label/",
    reference_title: "OpenFDA Cetirizine Hydrochloride Labeling Reference",
    reference_org: "OpenFDA / DailyMed",
    reference_id: "RXCUI-20610",
    faqs: [
      { q: "Can Cetirizine still cause drowsiness?", a: "Yes. Although less sedating than older antihistamines, it causes mild to moderate drowsiness in some individuals." }
    ],
    adme_notes: {
      administration: "Swallowed orally as a tablet or syrup.",
      absorption: "Rapidly absorbed from the GI tract.",
      distribution: "Limited penetration across the blood-brain barrier compared with older antihistamines.",
      metabolism: "Minimally metabolized in the liver.",
      excretion: "Excreted largely unchanged in the urine via the kidneys.",
      target_organs: ["brain", "lungs", "kidneys"]
    }
  },
  {
    slug: "pantoprazole-40mg-tablet",
    name: "Pantoprazole",
    brand_name: "Generic INN Reference",
    generic_name: "Pantoprazole Sodium",
    category_slug: "tablets",
    active_ingredients: "Pantoprazole",
    composition: "Pantoprazole Sodium equivalent to Pantoprazole 40 mg (gastro-resistant)",
    strength: "40 mg",
    available_forms: "Delayed-release Tablets, IV Powder for Injection",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 1,
    uses: "Prescription proton pump inhibitor used for erosive esophagitis associated with GERD and pathological hypersecretory conditions.",
    benefits: "Sustained acid suppression with lower CYP2C19 drug-interaction potential compared with some older PPIs.",
    mechanism_of_action: "Irreversibly inhibits the H+/K+-ATPase proton pump in gastric parietal cells.",
    side_effects: "Headache, diarrhea, nausea, abdominal pain, gas, or dizziness.",
    serious_side_effects: "Long-term risks include hypomagnesemia, vitamin B12 deficiency, bone fractures, C. difficile infection, or acute interstitial nephritis.",
    precautions: "Consult a clinician if acid reflux symptoms persist or accompany alarm signs like vomiting blood or weight loss.",
    contraindications: "Hypersensitivity to pantoprazole or substituted benzimidazoles; co-administration with rilpivirine.",
    drug_interactions: "Methotrexate, warfarin, digoxin, and pH-dependent absorbed medications.",
    food_interactions: "Swallow delayed-release tablets whole; do not crush or chew.",
    warnings: "Prescription-only medication. Follow prescribed treatment duration.",
    storage: "Store at room temperature in original blister/pack.",
    dosage_info: "Strictly follow prescribing physician guidance and official package insert.",
    pregnancy_warning: "Discuss risk-benefit profile with a physician during pregnancy or lactation.",
    indian_approval_status: "Verify specific product in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed Rx labeling",
    reference_url: "https://dailymed.nlm.nih.gov/",
    reference_title: "DailyMed Pantoprazole Sodium Prescribing Information",
    reference_org: "NLM DailyMed / OpenFDA",
    reference_id: "RXCUI-40790",
    faqs: [],
    adme_notes: {
      administration: "Oral enteric-coated tablet swallowed whole (or IV in hospital settings).",
      absorption: "Absorbed in the small intestine.",
      distribution: "Highly bound to serum proteins (~98%).",
      metabolism: "Extensively metabolized in the liver via CYP2C19 and sulfation.",
      excretion: "Eliminated mostly in urine by the kidneys (~71%) and partly in feces.",
      target_organs: ["stomach", "intestines", "liver", "kidneys"]
    }
  },
  {
    slug: "salbutamol-albuterol-inhaler",
    name: "Salbutamol (Albuterol) Inhaler",
    brand_name: "Generic INN Reference",
    generic_name: "Salbutamol / Albuterol Sulfate",
    category_slug: "inhalers",
    active_ingredients: "Salbutamol (Albuterol)",
    composition: "Salbutamol 100 mcg per actuation (verify exact canister label)",
    strength: "100 mcg / actuation",
    available_forms: "Pressurized Metered-Dose Inhaler (pMDI), Nebulizer Solution",
    route: "Inhalation",
    pack_size: "Varies by manufacturer \u2014 verify canister dose counter",
    manufacturer_name: null,
    rx_required: 1,
    uses: "Short-acting beta-2 agonist (SABA) bronchodilator for relief or prevention of bronchospasm in asthma and reversible obstructive airway disease.",
    benefits: "Rapid onset of airway relaxation delivered directly to the lungs.",
    mechanism_of_action: "Stimulates beta-2 adrenergic receptors in bronchial smooth muscle, relaxing airways and increasing airflow.",
    side_effects: "Tremor, rapid heartbeat (tachycardia), nervousness, headache, or throat irritation.",
    serious_side_effects: "Paradoxical bronchospasm, severe hypokalemia, significant arrhythmias, or worsening asthma if over-relied upon without controller therapy.",
    precautions: "Increasing need for rescue inhalers signals poor asthma control and warrants prompt medical review. Verify proper inhaler/spacer technique.",
    contraindications: "Severe hypersensitivity to salbutamol/albuterol or formulation components.",
    drug_interactions: "Non-selective beta-blockers (may block bronchodilation), loop/thiazide diuretics (hypokalemia risk), MAO inhibitors, and tricyclic antidepressants.",
    food_interactions: "Excess caffeine may accentuate jitteriness or palpitations.",
    warnings: "Prescription-only medication. Severe breathing difficulty unresponsive to rescue inhaler is a medical emergency.",
    storage: "Pressurized canister: keep below labeled temperature, do not puncture or incinerate, protect from direct sunlight.",
    dosage_info: "Strictly follow the written asthma action plan or physician prescription.",
    pregnancy_warning: "Consult a clinician regarding respiratory management during pregnancy or breastfeeding.",
    indian_approval_status: "Verify specific product in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed Rx labeling & WHO Essential Medicines List",
    reference_url: "https://open.fda.gov/apis/drug/label/",
    reference_title: "OpenFDA Albuterol Sulfate Inhalation Reference",
    reference_org: "OpenFDA / DailyMed / WHO",
    reference_id: "RXCUI-435",
    faqs: [
      { q: "Are Salbutamol and Albuterol the same medicine?", a: "Yes. Salbutamol is the INN name used in India and most countries, while Albuterol is the USAN name used in the United States." }
    ],
    adme_notes: {
      administration: "Inhaled directly through the mouth into the bronchial airways.",
      absorption: "Small fraction absorbed from the lungs and swallowed portion from the GI tract.",
      distribution: "Acts locally on airway smooth muscle before systemic circulation.",
      metabolism: "Metabolized mainly in the liver via sulfate conjugation.",
      excretion: "Excreted primarily in urine by the kidneys.",
      target_organs: ["lungs", "heart", "liver", "kidneys"]
    }
  },
  {
    slug: "aceclofenac-paracetamol-serratiopeptidase",
    name: "Aceclofenac + Paracetamol + Serratiopeptidase",
    brand_name: "Combination Reference (e.g., Acested-SP / regional variants \u2014 verify pack)",
    generic_name: "Aceclofenac 100 mg + Paracetamol 325 mg + Serratiopeptidase 15 mg",
    category_slug: "tablets",
    active_ingredients: "Aceclofenac, Paracetamol, Serratiopeptidase",
    composition: "Typical Indian combination tablet: Aceclofenac 100 mg + Paracetamol 325 mg + Serratiopeptidase 15 mg (verify exact strength printed on pack; some variants omit serratiopeptidase)",
    strength: "100 mg / 325 mg / 15 mg",
    available_forms: "Film-coated Tablets",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 1,
    uses: "Prescription combination commonly used in India for short-term relief of pain, swelling, and inflammation associated with musculoskeletal pain, arthritis, dental pain, or injury. Verify exact brand composition before use.",
    benefits: "Combines an NSAID (aceclofenac) for inflammation, paracetamol for pain/fever, and a proteolytic enzyme (serratiopeptidase) marketed for swelling.",
    mechanism_of_action: "Aceclofenac inhibits COX enzymes to reduce inflammatory prostaglandins; paracetamol acts centrally to relieve pain; serratiopeptidase is intended to help break down inflammatory proteins (limited international regulatory evidence).",
    side_effects: "Nausea, stomach upset, heartburn, indigestion, dizziness, mild diarrhea, or loss of appetite.",
    serious_side_effects: "Gastrointestinal bleeding or ulcers, kidney injury, liver injury (if combined with other paracetamol products), severe allergic reactions, or cardiovascular risk with prolonged NSAID use.",
    precautions: "Do NOT take together with other paracetamol or NSAID painkillers. Use caution in patients with stomach ulcers, asthma, kidney/liver/heart disease, or blood-thinning medications.",
    contraindications: "NSAID allergy, active stomach ulcer or GI bleeding, severe liver/kidney/heart failure, late pregnancy.",
    drug_interactions: "Warfarin/blood thinners (higher bleeding risk), other NSAIDs, extra paracetamol (liver toxicity risk), corticosteroids, lithium, and ACE inhibitors/diuretics.",
    food_interactions: "Take with food or after a meal to help reduce stomach irritation. Avoid alcohol (raises both stomach bleeding and liver injury risk).",
    warnings: 'Prescription-only combination in India. Regional names like "Acested Plus" or "Acested-SP" may differ in exact ingredients or manufacturer \u2014 ALWAYS read the exact printed salt composition on your blister pack. Note: Serratiopeptidase is not US FDA approved.',
    storage: "Store below printed carton temperature away from heat and moisture.",
    dosage_info: "Strictly clinician-prescribed. Do not exceed the prescribed duration or double up with separate paracetamol tablets.",
    pregnancy_warning: "Avoid during pregnancy (especially third trimester) and consult a doctor before breastfeeding.",
    indian_approval_status: "Verify exact brand, manufacturer, and CDSCO / ABDM status on physical packaging (note: Acested-SP is commonly listed as Aceclofenac 100mg + Paracetamol 325mg + Serratiopeptidase 15mg in Indian trade listings)",
    intl_reference_status: "Individual components Paracetamol referenced in OpenFDA/DailyMed/WHO; Aceclofenac + Serratiopeptidase combination is NOT US FDA approved",
    reference_url: "https://cdsco.gov.in/",
    reference_title: "CDSCO India & Component Pharmacology Reference (Verify Physical Pack)",
    reference_org: "CDSCO / OpenFDA (Paracetamol component)",
    reference_id: "IND-COMBO-APS",
    faqs: [
      { q: "Are Acested Plus and Acested-SP always the exact same composition?", a: 'Not necessarily. Regional brands using "Plus" often contain Aceclofenac + Paracetamol (2 ingredients), while "-SP" variants typically include Serratiopeptidase (3 ingredients). Always read the composition line on the actual strip.' },
      { q: "Can I take Dolo 650 or Paracetamol along with this tablet?", a: "No \u2014 this combination already contains Paracetamol. Adding more can risk liver injury unless specifically directed by a doctor." }
    ],
    adme_notes: {
      administration: "Oral film-coated tablet swallowed with water, usually after food.",
      absorption: "Aceclofenac and paracetamol are rapidly absorbed from the stomach and small intestine.",
      distribution: "Aceclofenac is highly protein-bound and reaches inflamed joints/tissues; paracetamol distributes broadly.",
      metabolism: "Aceclofenac and paracetamol are metabolized primarily in the liver.",
      excretion: "Eliminated mainly via urine (kidneys) and partly through bile/feces.",
      target_organs: ["stomach", "liver", "kidneys", "heart"]
    }
  },
  {
    slug: "amoxicillin-clavulanic-acid-625mg",
    name: "Amoxicillin + Clavulanic Acid",
    brand_name: "Combination Reference (Amoxycillin-Clavulanate 625 mg)",
    generic_name: "Amoxicillin 500 mg + Clavulanic Acid 125 mg",
    category_slug: "tablets",
    active_ingredients: "Amoxicillin, Clavulanic Acid",
    composition: "Amoxicillin Trihydrate eq. to Amoxicillin 500 mg + Potassium Clavulanate eq. to Clavulanic Acid 125 mg",
    strength: "500 mg / 125 mg (625 mg)",
    available_forms: "Film-coated Tablets, Oral Suspension",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 1,
    uses: "Prescription antibiotic for confirmed or suspected bacterial infections resistant to plain amoxicillin (e.g., certain sinus, respiratory, ear, dental, skin, or urinary infections). Ineffective for viral colds or flu.",
    benefits: "Clavulanic acid blocks beta-lactamase enzymes produced by resistant bacteria, protecting amoxicillin from breakdown.",
    mechanism_of_action: "Amoxicillin breaks down bacterial cell walls; clavulanic acid inhibits beta-lactamase enzymes to broaden antibacterial coverage.",
    side_effects: "Diarrhea, loose stools, nausea, stomach upset, or mild rash.",
    serious_side_effects: "Severe penicillin-type allergic reaction, severe persistent diarrhea (C. difficile), or rare cholestatic jaundice / liver injury.",
    precautions: "Always tell your doctor about any penicillin or antibiotic allergy. Complete the full prescribed course as directed.",
    contraindications: "Severe allergy to penicillins/beta-lactams or history of liver dysfunction caused by amoxicillin-clavulanate.",
    drug_interactions: "Warfarin (possible bleeding risk), methotrexate, allopurinol (higher rash risk), and probenecid.",
    food_interactions: "Taking at the start of a meal helps reduce stomach upset and improves absorption of clavulanate.",
    warnings: "Prescription-only antibiotic. Do not use leftover antibiotics or share with others.",
    storage: "Moisture-sensitive \u2014 keep sealed in original blister foil in a cool, dry place.",
    dosage_info: "Must be determined by a qualified physician based on infection site, age, weight, and kidney function.",
    pregnancy_warning: "Consult a physician before use during pregnancy or breastfeeding.",
    indian_approval_status: "Verify exact brand in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed Rx labeling & WHO Essential Medicines List",
    reference_url: "https://open.fda.gov/apis/drug/label/",
    reference_title: "OpenFDA Amoxicillin and Clavulanate Potassium Label",
    reference_org: "OpenFDA / DailyMed / WHO",
    reference_id: "RXCUI-19711",
    faqs: [],
    adme_notes: {
      administration: "Swallowed orally at the start of a meal.",
      absorption: "Well absorbed from the gastrointestinal tract.",
      distribution: "Distributes into most body tissues and fluids.",
      metabolism: "Amoxicillin is partially metabolized; clavulanic acid undergoes extensive hepatic metabolism.",
      excretion: "Both components are excreted primarily via urine by the kidneys.",
      target_organs: ["lungs", "intestines", "liver", "kidneys"]
    }
  },
  {
    slug: "ondansetron-4mg-tablet",
    name: "Ondansetron",
    brand_name: "Generic INN Reference",
    generic_name: "Ondansetron Hydrochloride",
    category_slug: "tablets",
    active_ingredients: "Ondansetron",
    composition: "Ondansetron Hydrochloride eq. to Ondansetron 4 mg",
    strength: "4 mg",
    available_forms: "Tablets, Orally Disintegrating Tablets, Syrup, Injection",
    route: "Oral",
    pack_size: "Varies by manufacturer \u2014 verify pack label",
    manufacturer_name: null,
    rx_required: 1,
    uses: "Prescription anti-nausea medicine (5-HT3 antagonist) used to prevent or treat nausea and vomiting associated with surgery, chemotherapy, radiation, or clinician-evaluated causes.",
    benefits: "Targeted blockade of serotonin receptors involved in triggering vomiting, without typical sedating dopamine-blocker effects.",
    mechanism_of_action: "Selectively blocks serotonin 5-HT3 receptors in the gastrointestinal tract and central vomiting center.",
    side_effects: "Headache, constipation, dizziness, or mild fatigue.",
    serious_side_effects: "QT interval prolongation (heart rhythm issue), rare serotonin syndrome (with certain psychiatric medicines), or severe allergy.",
    precautions: "Inform your doctor if you have heart rhythm problems, low potassium/magnesium, or severe liver disease.",
    contraindications: "Hypersensitivity to ondansetron; co-administration with apomorphine.",
    drug_interactions: "Apomorphine, medicines that prolong QT interval, and serotonergic drugs (SSRIs, tramadol).",
    food_interactions: "Can be taken with or without food; check exact orally disintegrating tablet instructions.",
    warnings: "Prescription-only medication. Seek urgent care for severe dehydration, persistent vomiting, or bloody vomit.",
    storage: "Store at controlled room temperature away from light and moisture.",
    dosage_info: "Strictly clinician-prescribed. Do not self-medicate young children without medical evaluation.",
    pregnancy_warning: "Discuss risks and benefits carefully with your obstetrician during pregnancy.",
    indian_approval_status: "Verify specific product in ABDM Drug Registry / CDSCO / Jan Aushadhi",
    intl_reference_status: "Referenced in US FDA / DailyMed Rx labeling & WHO Essential Medicines List",
    reference_url: "https://open.fda.gov/apis/drug/label/",
    reference_title: "OpenFDA Ondansetron Prescribing Information",
    reference_org: "OpenFDA / DailyMed / WHO",
    reference_id: "RXCUI-26225",
    faqs: [],
    adme_notes: {
      administration: "Oral tablet, melting strip/ODT, syrup, or injection.",
      absorption: "Rapidly absorbed from the GI tract.",
      distribution: "Distributes throughout body fluids; ~70\u201376% protein bound.",
      metabolism: "Extensively metabolized in the liver via CYP3A4, CYP1A2, and CYP2D6.",
      excretion: "Cleared as metabolites mainly in urine by the kidneys.",
      target_organs: ["brain", "stomach", "heart", "liver"]
    }
  },
  {
    slug: "ors-oral-rehydration-salts-who",
    name: "Oral Rehydration Salts (ORS \u2014 WHO Formula)",
    brand_name: "Generic WHO Formula Reference",
    generic_name: "Sodium Chloride + Potassium Chloride + Sodium Citrate + Dextrose",
    category_slug: "supplements",
    active_ingredients: "Sodium Chloride, Potassium Chloride, Sodium Citrate, Anhydrous Dextrose",
    composition: "WHO low-osmolarity ORS (per 1 L clean water): Sodium Chloride 2.6 g + Potassium Chloride 1.5 g + Trisodium Citrate Dihydrate 2.9 g + Anhydrous Dextrose 13.5 g",
    strength: "20.5 g sachet / 1 L water (verify pack!)",
    available_forms: "Oral Powder Sachet, Ready-to-Drink Tetra Pack",
    route: "Oral",
    pack_size: "Sachet \u2014 verify exact water dilution volume printed on packet",
    manufacturer_name: null,
    rx_required: 0,
    uses: "Replaces water and essential electrolytes lost during diarrhea, vomiting, fever, or heat dehydration.",
    benefits: "Gold-standard glucose-coupled sodium absorption rapidly restores hydration safely in children and adults.",
    mechanism_of_action: "Glucose facilitates active sodium and water absorption across the lining of the small intestine even during acute diarrhea.",
    side_effects: "Generally very safe when diluted correctly; incorrect overly concentrated mixing can cause excessive sodium/nausea.",
    serious_side_effects: "Rare electrolyte imbalance if mixed with too little water or given excessively to patients with severe kidney/heart failure.",
    precautions: "Always mix the FULL sachet with the exact amount of clean drinking water printed on the packet. Discard prepared solution after 24 hours.",
    contraindications: "Severe persistent vomiting, inability to swallow, intestinal obstruction, or severe dehydration requiring IV fluids.",
    drug_interactions: "No significant typical drug interactions; consult a doctor in renal failure.",
    food_interactions: "Do not boil after mixing; do not add extra sugar or salt to WHO ORS.",
    warnings: "Distinguish medical WHO-formula ORS from sugary commercial energy drinks. Seek urgent care for sunken eyes, lethargy, no urine, or bloody stools.",
    storage: "Store unopened sachets in a cool, dry place.",
    dosage_info: "Follow packet instructions or doctor/WHO dehydration guidelines based on age and fluid loss.",
    pregnancy_warning: "Generally safe for dehydration support; consult a clinician if vomiting persists.",
    indian_approval_status: "Standard Indian Pharmacopoeia / WHO Essential Medicine \u2014 verify packet label",
    intl_reference_status: "WHO Essential Medicines List standard formulation",
    reference_url: "https://www.who.int/groups/expert-committee-on-selection-and-use-of-essential-medicines",
    reference_title: "WHO Model List of Essential Medicines \u2014 Oral Rehydration Salts",
    reference_org: "WHO / Indian Pharmacopoeia",
    reference_id: "WHO-ORS-LOW",
    faqs: [],
    adme_notes: {
      administration: "Dissolved in exact volume of clean drinking water and sipped orally.",
      absorption: "Actively absorbed along the small intestine via sodium-glucose co-transporters (SGLT1).",
      distribution: "Replenishes extracellular fluid and blood volume throughout the body.",
      metabolism: "Citrate helps correct mild metabolic acidosis; dextrose supplies energy.",
      excretion: "Excess water and electrolytes are balanced and excreted by the kidneys.",
      target_organs: ["intestines", "kidneys", "heart"]
    }
  }
];

// server/db.ts
var DATA_DIR = path2.resolve(process.cwd(), "data");
if (!fs2.existsSync(DATA_DIR)) {
  fs2.mkdirSync(DATA_DIR, { recursive: true });
}
var DB_PATH = path2.join(DATA_DIR, "medivision.sqlite");
var db = new DatabaseSync2(DB_PATH);
function initDatabase() {
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA journal_mode = DELETE;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      preferred_language TEXT NOT NULL DEFAULT 'en',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS medical_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      short_name TEXT NOT NULL,
      region TEXT NOT NULL,
      source_type TEXT NOT NULL,
      url TEXT NOT NULL,
      api_endpoint TEXT,
      integration_status TEXT NOT NULL,
      notes TEXT NOT NULL,
      last_checked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS manufacturers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      country TEXT NOT NULL,
      official_url TEXT NOT NULL,
      notes TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      icon_key TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pharmacy_providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      website_url TEXT NOT NULL,
      search_url_template TEXT NOT NULL,
      integration_status TEXT NOT NULL,
      requires_prescription_notice INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS medicines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      brand_name TEXT NOT NULL,
      generic_name TEXT NOT NULL,
      category_slug TEXT NOT NULL,
      active_ingredients TEXT NOT NULL,
      composition TEXT NOT NULL,
      strength TEXT NOT NULL,
      available_forms TEXT NOT NULL,
      route TEXT NOT NULL,
      pack_size TEXT NOT NULL,
      manufacturer_id INTEGER,
      manufacturer_name TEXT,
      rx_required INTEGER NOT NULL DEFAULT 1,
      uses TEXT NOT NULL,
      benefits TEXT NOT NULL,
      mechanism_of_action TEXT NOT NULL,
      side_effects TEXT NOT NULL,
      serious_side_effects TEXT NOT NULL,
      precautions TEXT NOT NULL,
      contraindications TEXT NOT NULL,
      drug_interactions TEXT NOT NULL,
      food_interactions TEXT NOT NULL,
      warnings TEXT NOT NULL,
      storage TEXT NOT NULL,
      dosage_info TEXT NOT NULL,
      pregnancy_warning TEXT NOT NULL,
      faqs_json TEXT NOT NULL DEFAULT '[]',
      indian_approval_status TEXT NOT NULL,
      intl_reference_status TEXT NOT NULL,
      adme_notes_json TEXT NOT NULL DEFAULT '{}',
      publication_status TEXT NOT NULL DEFAULT 'published',
      overall_verification_status TEXT NOT NULL DEFAULT 'Partially Verified',
      version INTEGER NOT NULL DEFAULT 1,
      source_summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (manufacturer_id) REFERENCES manufacturers(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS field_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_id INTEGER NOT NULL,
      field_name TEXT NOT NULL,
      source_organization TEXT NOT NULL,
      source_title TEXT NOT NULL,
      source_url TEXT NOT NULL,
      source_type TEXT NOT NULL,
      reference_id TEXT,
      retrieved_at TEXT NOT NULL,
      last_verified_at TEXT,
      status TEXT NOT NULL,
      conflict_note TEXT,
      UNIQUE(medicine_id, field_name),
      FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS medicine_prices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_id INTEGER NOT NULL,
      price_type TEXT NOT NULL,
      pharmacy_provider_id INTEGER,
      mrp_inr REAL,
      selling_price_inr REAL,
      nppa_ceiling_inr REAL,
      pack_size TEXT,
      price_per_unit_inr REAL,
      discount_percent REAL,
      availability_status TEXT NOT NULL,
      product_url TEXT,
      source_name TEXT NOT NULL,
      source_url TEXT NOT NULL,
      retrieved_at TEXT NOT NULL,
      is_live_verified INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE,
      FOREIGN KEY (pharmacy_provider_id) REFERENCES pharmacy_providers(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS medicine_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_id INTEGER NOT NULL,
      version INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      changed_by TEXT NOT NULL,
      change_reason TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS search_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      query TEXT NOT NULL,
      filters_json TEXT NOT NULL DEFAULT '{}',
      results_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS saved_medicines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      medicine_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, medicine_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chat_conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      citations_json TEXT NOT NULL DEFAULT '[]',
      disclaimer_flag INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS scanner_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      extracted_name TEXT NOT NULL,
      generic_name TEXT,
      strength TEXT,
      confidence TEXT NOT NULL,
      matched_medicine_id INTEGER,
      raw_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (matched_medicine_id) REFERENCES medicines(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS discovery_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_name TEXT NOT NULL,
      source_url TEXT NOT NULL,
      reference_id TEXT,
      discovered_name TEXT NOT NULL,
      generic_name TEXT,
      brand_name TEXT,
      strength TEXT,
      dosage_form TEXT,
      manufacturer TEXT,
      active_ingredients TEXT,
      duplicate_of_medicine_id INTEGER,
      similarity_reason TEXT,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      review_note TEXT,
      discovered_at TEXT NOT NULL,
      reviewed_at TEXT,
      reviewed_by TEXT,
      FOREIGN KEY (duplicate_of_medicine_id) REFERENCES medicines(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS admin_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      related_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scheduler_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_name TEXT NOT NULL,
      source_name TEXT NOT NULL,
      status TEXT NOT NULL,
      items_discovered INTEGER NOT NULL DEFAULT 0,
      duplicates_flagged INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      started_at TEXT NOT NULL,
      completed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS translation_cache (
      cache_key TEXT PRIMARY KEY,
      lang TEXT NOT NULL,
      source_text TEXT NOT NULL,
      translated_text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_medicines_name ON medicines(name);
    CREATE INDEX IF NOT EXISTS idx_medicines_generic ON medicines(generic_name);
    CREATE INDEX IF NOT EXISTS idx_medicines_category ON medicines(category_slug);
    CREATE INDEX IF NOT EXISTS idx_field_verif_med ON field_verifications(medicine_id);
    CREATE INDEX IF NOT EXISTS idx_prices_med ON medicine_prices(medicine_id);
    CREATE INDEX IF NOT EXISTS idx_discovery_status ON discovery_queue(status);
  `);
  const userCols = db.prepare("PRAGMA table_info(users)").all();
  if (!userCols.some((c) => c.name === "preferred_language")) {
    db.exec("ALTER TABLE users ADD COLUMN preferred_language TEXT NOT NULL DEFAULT 'en';");
  }
  seedInitialData();
}
function seedInitialData() {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const insertSource = db.prepare(`
    INSERT OR IGNORE INTO medical_sources
      (name, short_name, region, source_type, url, api_endpoint, integration_status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const s of SEED_SOURCES) {
    insertSource.run(s.name, s.short_name, s.region, s.source_type, s.url, s.api_endpoint, s.integration_status, s.notes);
  }
  const insertMfg = db.prepare(`
    INSERT OR IGNORE INTO manufacturers (name, country, official_url, notes)
    VALUES (?, ?, ?, ?)
  `);
  for (const m of SEED_MANUFACTURERS) {
    insertMfg.run(m.name, m.country, m.official_url, m.notes);
  }
  const insertPharm = db.prepare(`
    INSERT OR IGNORE INTO pharmacy_providers
      (name, website_url, search_url_template, integration_status, requires_prescription_notice, notes)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const p of SEED_PHARMACIES) {
    insertPharm.run(p.name, p.website_url, p.search_url_template, p.integration_status, p.requires_prescription_notice, p.notes);
  }
  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories (slug, name, description, icon_key)
    VALUES (?, ?, ?, ?)
  `);
  for (const c of SEED_CATEGORIES) {
    insertCat.run(c.slug, c.name, c.description, c.icon_key);
  }
  const insertMed = db.prepare(`
      INSERT OR IGNORE INTO medicines (
        slug, name, brand_name, generic_name, category_slug, active_ingredients, composition,
        strength, available_forms, route, pack_size, manufacturer_id, manufacturer_name, rx_required,
        uses, benefits, mechanism_of_action, side_effects, serious_side_effects, precautions,
        contraindications, drug_interactions, food_interactions, warnings, storage, dosage_info,
        pregnancy_warning, faqs_json, indian_approval_status, intl_reference_status, adme_notes_json,
        publication_status, overall_verification_status, version, source_summary, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  const insertVerif = db.prepare(`
      INSERT OR IGNORE INTO field_verifications (
        medicine_id, field_name, source_organization, source_title, source_url, source_type,
        reference_id, retrieved_at, last_verified_at, status, conflict_note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  const insertPrice = db.prepare(`
      INSERT INTO medicine_prices (
        medicine_id, price_type, pharmacy_provider_id, mrp_inr, selling_price_inr, nppa_ceiling_inr,
        pack_size, price_per_unit_inr, discount_percent, availability_status, product_url,
        source_name, source_url, retrieved_at, is_live_verified, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  const nppaUrl = "https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine";
  const janAushadhiUrl = "https://janaushadhi.gov.in/product-portfolio/product-view-list";
  const janAushadhiRow = db.prepare("SELECT id FROM pharmacy_providers WHERE name = ?").get("PMBI Jan Aushadhi");
  for (const m of SEED_REFERENCE_MEDICINES) {
    const existingMed = db.prepare("SELECT id FROM medicines WHERE slug = ?").get(m.slug);
    if (existingMed) continue;
    const result = insertMed.run(
      m.slug,
      m.name,
      m.brand_name,
      m.generic_name,
      m.category_slug,
      m.active_ingredients,
      m.composition,
      m.strength,
      m.available_forms,
      m.route,
      m.pack_size,
      null,
      m.manufacturer_name,
      m.rx_required,
      m.uses,
      m.benefits,
      m.mechanism_of_action,
      m.side_effects,
      m.serious_side_effects,
      m.precautions,
      m.contraindications,
      m.drug_interactions,
      m.food_interactions,
      m.warnings,
      m.storage,
      m.dosage_info,
      m.pregnancy_warning,
      JSON.stringify(m.faqs),
      m.indian_approval_status,
      m.intl_reference_status,
      JSON.stringify(m.adme_notes),
      "published",
      "Partially Verified",
      1,
      `${m.reference_org} (${m.reference_id}) \u2014 Reference monograph; Indian pricing & brand-level CDSCO status pending official API lookup.`,
      now,
      now
    );
    const medId = Number(result.lastInsertRowid);
    if (!medId) continue;
    const fieldSpecs = [
      { field: "name", status: "Verified", org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: null },
      { field: "generic_name", status: "Verified", org: "NLM RxNorm / WHO INN", title: `INN / Reference Mapping (${m.reference_id})`, url: m.reference_url, refId: m.reference_id, note: null },
      { field: "brand_name", status: "Pending Verification", org: "ABDM Drug Registry", title: "Indian Brand-Specific Mapping Pending API", url: "https://drugregistry.abdm.gov.in/", refId: null, note: "Reference record \u2014 verify exact Indian brand pack after ABDM integration." },
      { field: "active_ingredients", status: "Verified", org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: null },
      { field: "composition", status: "Partially Verified", org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: "Verify exact salt composition & excipients printed on pack." },
      { field: "strength", status: "Partially Verified", org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: "Verify exact strength printed on product strip." },
      { field: "manufacturer", status: "Pending Verification", org: "CDSCO / ABDM", title: "No Single Manufacturer Bound", url: "https://cdsco.gov.in/", refId: null, note: "Attach specific Indian manufacturer SKU in Admin Verification." },
      { field: "uses", status: "Partially Verified", org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: "Educational reference; confirm Indian approved indication." },
      { field: "side_effects", status: "Verified", org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: "Report Indian adverse events to IPC PvPI." },
      { field: "precautions", status: "Verified", org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: null },
      { field: "drug_interactions", status: "Verified", org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: null },
      { field: "dosage_info", status: "Partially Verified", org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: "Educational reference only; personalized dosing requires a physician." },
      { field: "prices", status: "Source Unavailable", org: "NPPA / Jan Aushadhi / Pharmacies", title: "Live Indian Price API Not Configured", url: nppaUrl, refId: null, note: "No fabricated prices stored. Verify live price on official portals." },
      { field: "purchase_urls", status: "Source Unavailable", org: "Authorized Pharmacy Integrations", title: "Direct SKU Deep-Links Require Authorized API", url: janAushadhiUrl, refId: null, note: "Only official portal search links are shown." }
    ];
    for (const f of fieldSpecs) {
      insertVerif.run(
        medId,
        f.field,
        f.org,
        f.title,
        f.url,
        f.org.includes("ABDM") || f.org.includes("CDSCO") || f.org.includes("NPPA") ? "Official Government Source" : "International Reference",
        f.refId,
        now,
        f.status === "Verified" ? now : null,
        f.status,
        f.note
      );
    }
    insertPrice.run(
      medId,
      "NPPA Ceiling Price",
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      "Price Not Available",
      null,
      "NPPA \u2014 Pharma Sahi Daam",
      nppaUrl,
      now,
      0,
      "Live price currently unavailable. Please verify with the official NPPA Pharma Sahi Daam portal."
    );
    insertPrice.run(
      medId,
      "Jan Aushadhi Published MRP",
      janAushadhiRow?.id ?? null,
      null,
      null,
      null,
      null,
      null,
      null,
      "Price Not Available",
      null,
      "PMBI Jan Aushadhi",
      janAushadhiUrl,
      now,
      0,
      "Live price currently unavailable. Please check the official PMBI Jan Aushadhi product portfolio."
    );
  }
  const notifCount = db.prepare("SELECT COUNT(*) AS c FROM admin_notifications").get().c;
  if (notifCount === 0) {
    db.prepare(`
      INSERT INTO admin_notifications (type, title, message, related_id, is_read, created_at)
      VALUES (?, ?, ?, ?, 0, ?)
    `).run(
      "Source Verification Required",
      "Official Indian API Credentials Not Yet Configured",
      "ABDM Drug Registry, Tata 1mg, Apollo Pharmacy, PharmEasy, and Netmeds require authorized backend API credentials. OpenFDA, RxNorm, and DailyMed live public APIs are active for international reference discovery.",
      null,
      now
    );
  }
}
function getConfig(key) {
  const row = db.prepare("SELECT value FROM app_config WHERE key = ?").get(key);
  return row?.value ?? null;
}
function setConfig(key, value) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare(`
    INSERT INTO app_config (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, value, now);
}
function recordAuditLog(actorEmail, action, entityType, entityId, details = {}) {
  db.prepare(`
    INSERT INTO audit_logs (actor_email, action, entity_type, entity_id, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(actorEmail, action, entityType, entityId !== null ? String(entityId) : null, JSON.stringify(details), (/* @__PURE__ */ new Date()).toISOString());
}

// server/gemini.ts
import { GoogleGenAI } from "@google/genai";
function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in server environment secrets.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
async function withTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1e3)}s. Please retry.`)), ms);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function runMedicalAssistant(question, language, history, docs) {
  const ai = getClient();
  const contextBlock = docs.length > 0 ? docs.map(
    (d, i) => `[SOURCE ${i + 1}] ${d.medicine_name} (${d.generic_name}, ${d.strength})
Verification Status: ${d.verification_status}
Indian Regulatory Note: ${d.indian_approval_status}
Citation URL: ${d.source_url}
Source: ${d.source_label}
Facts: ${d.excerpt}`
  ).join("\n\n") : "NO MATCHING VERIFIED MEDICINE DOCUMENTS FOUND IN THE LOCAL OR LIVE DATABASE.";
  const hasTeluguScript = /[\u0C00-\u0C7F]/.test(question);
  const hasHindiScript = /[\u0900-\u097F]/.test(question);
  const effectiveLang = hasTeluguScript ? "te" : language === "te" ? "te" : hasHindiScript ? "hi" : language;
  const langInstruction = effectiveLang === "te" ? `Reply in SIMPLE, NATURAL, EVERYDAY ANDHRA/TELANGANA SPOKEN TELUGU (\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41) \u2014 EVEN IF the user asks in English!
         DO NOT use heavy literary, bookish, or Sanskritized Telugu! Use simple daily-life words like:
         - "\u0C08 \u0C2E\u0C02\u0C26\u0C41 \u0C26\u0C47\u0C28\u0C3F\u0C15\u0C3F \u0C35\u0C3E\u0C21\u0C24\u0C3E\u0C30\u0C41" (what it is used for)
         - "\u0C35\u0C1A\u0C4D\u0C1A\u0C47 \u0C38\u0C2E\u0C38\u0C4D\u0C2F\u0C32\u0C41" (possible side effects)
         - "\u0C24\u0C40\u0C35\u0C4D\u0C30\u0C2E\u0C48\u0C28 \u0C1C\u0C3E\u0C17\u0C4D\u0C30\u0C24\u0C4D\u0C24\u0C32\u0C41" (serious warnings)
         - "\u0C24\u0C40\u0C38\u0C41\u0C15\u0C4B\u0C35\u0C3E\u0C32\u0C4D\u0C38\u0C3F\u0C28 \u0C1C\u0C3E\u0C17\u0C4D\u0C30\u0C24\u0C4D\u0C24\u0C32\u0C41" (precautions)
         - "\u0C07\u0C24\u0C30 \u0C2E\u0C02\u0C26\u0C41\u0C32\u0C24\u0C4B \u0C15\u0C32\u0C3F\u0C2A\u0C3F \u0C35\u0C3E\u0C21\u0C3F\u0C24\u0C47 \u0C38\u0C2E\u0C38\u0C4D\u0C2F\u0C32\u0C41" (drug interactions)
         - "\u0C0E\u0C32\u0C3E \u0C35\u0C3E\u0C21\u0C3E\u0C32\u0C3F" (how to use)
         - "\u0C21\u0C3E\u0C15\u0C4D\u0C1F\u0C30\u0C4D\u200C\u0C28\u0C41 \u0C32\u0C47\u0C26\u0C3E \u0C2E\u0C46\u0C21\u0C3F\u0C15\u0C32\u0C4D \u0C37\u0C3E\u0C2A\u0C4D\u200C\u0C28\u0C41 \u0C05\u0C21\u0C17\u0C02\u0C21\u0C3F" (ask a doctor or pharmacist)
         - "\u0C27\u0C30 \u0C24\u0C46\u0C32\u0C41\u0C38\u0C41\u0C15\u0C4B\u0C35\u0C21\u0C3E\u0C28\u0C3F\u0C15\u0C3F \u0C05\u0C27\u0C3F\u0C15\u0C3E\u0C30\u0C3F\u0C15 \u0C32\u0C3F\u0C02\u0C15\u0C4D \u0C1A\u0C42\u0C21\u0C02\u0C21\u0C3F" (check official link for price)
         Keep exact medicine names, salt/active ingredient names (e.g., Pantoprazole, Domperidone), strengths (like 500 mg, 40 mg, 625 mg, mcg), and official URLs unchanged in English script. Put citation titles/notes, missing_info_note, and follow_up_questions in simple everyday Telugu too.` : effectiveLang === "hi" ? `Reply in SIMPLE, EVERYDAY CONVERSATIONAL HINDI (\u0939\u093F\u0928\u094D\u0926\u0940) that common people can understand easily.
         Avoid heavy Sanskrit-based medical words! Keep medicine names, active ingredients, strengths, and official URLs accurate. If the user writes in Telugu or English instead, match their language naturally.` : `Reply in SIMPLE, PLAIN, EVERYDAY ENGLISH. Instead of stiff jargon (e.g., "adverse reactions" or "contraindications"), use plain explanations ("possible side effects", "when you should not use this medicine") and mention the original medical term in parentheses when helpful. If the user asks in Telugu or Hindi, reply in that language simply and naturally.`;
  const systemInstruction = `You are MediVision AI Assistant, a friendly, trustworthy healthcare education helper focused on Indian medicines.

RULES:
1. ${langInstruction}
2. Base medicine facts STRICTLY on the [SOURCE N] documents provided below. NEVER invent prices, discounts, stock availability, Indian CDSCO approvals, personalized doses, or citation URLs.
3. If reliable information is missing or not in the retrieved sources, clearly explain WHICH specific information is unavailable (do NOT reject everything or make things up), and point the user to check their doctor, pharmacist, or official ABDM / CDSCO / NPPA / Jan Aushadhi portals.
4. Clearly separate retrieved official facts from general educational explanations.
5. NEVER diagnose diseases, prescribe medicines, tell someone to start/stop prescribed treatment, or calculate personalized doses.
6. EMERGENCY CHECK: If the user mentions chest pain, severe breathing trouble, fainting, sudden weakness/slurred speech, severe allergic swelling, overdose, suicidal thoughts, or heavy bleeding, set is_emergency = true and tell them right away to seek urgent hospital care (call 112 or 108 in India).
7. Only include citation URLs that literally appear inside the [SOURCE N] block.
8. Keep the answer concise, well-organized, warm, and easy to read.`;
  const historySnippet = history.slice(-6).map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`).join("\n");
  const prompt = `Retrieved Verified Context:
${contextBlock}

Recent Conversation:
${historySnippet || "None"}

User Question: ${question}`;
  const callModel = async () => ai.interactions.create({
    model: "gemini-3.5-flash-lite",
    input: prompt,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: "minimal" },
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          answer: { type: "string" },
          is_emergency: { type: "boolean" },
          confidence_label: {
            type: "string",
            enum: ["Source-Grounded", "General Education Only", "Information Unavailable"]
          },
          citations: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                url: { type: "string" },
                note: { type: "string" }
              },
              required: ["title", "url", "note"]
            }
          },
          follow_up_questions: {
            type: "array",
            items: { type: "string" }
          },
          missing_info_note: { type: "string" }
        },
        required: ["answer", "is_emergency", "confidence_label", "citations", "follow_up_questions"]
      }
    }
  });
  let interaction;
  try {
    interaction = await withTimeout(callModel(), 22e3, "AI response");
  } catch (firstErr) {
    const msg = String(firstErr?.message || "");
    if (msg.includes("API_KEY") || msg.includes("403") || msg.includes("401")) {
      throw firstErr;
    }
    interaction = await withTimeout(callModel(), 22e3, "AI response retry");
  }
  const raw = interaction.output_text?.trim() || "{}";
  let parsed = {};
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      answer: raw || "I could not format a complete answer right now. Please try again.",
      is_emergency: false,
      confidence_label: docs.length > 0 ? "Source-Grounded" : "General Education Only",
      citations: docs.slice(0, 3).map((d) => ({ title: d.source_label, url: d.source_url, note: d.medicine_name })),
      follow_up_questions: []
    };
  }
  const allowedUrls = new Set(docs.map((d) => d.source_url));
  const verifiedCitations = (parsed.citations || []).filter((c) => allowedUrls.has(c.url));
  return {
    answer: parsed.answer || "No verified information could be retrieved for this question.",
    is_emergency: Boolean(parsed.is_emergency),
    confidence_label: parsed.confidence_label || (docs.length > 0 ? "Source-Grounded" : "Information Unavailable"),
    citations: verifiedCitations,
    follow_up_questions: Array.isArray(parsed.follow_up_questions) ? parsed.follow_up_questions.slice(0, 3) : [],
    missing_info_note: parsed.missing_info_note
  };
}
async function extractMedicineFromImage(base64Data, mimeType) {
  const ai = getClient();
  const interaction = await withTimeout(
    ai.interactions.create({
      model: "gemini-3.5-flash-lite",
      system_instruction: "You are an OCR extraction tool for medicine packaging photographs. Extract ONLY text clearly visible in the image. Never guess or invent missing text. Never certify that a medicine is authentic, genuine, or safe to take.",
      generation_config: { thinking_level: "minimal" },
      input: [
        {
          type: "image",
          mime_type: mimeType,
          data: base64Data
        },
        {
          type: "text",
          text: "Read the medicine packaging label and extract visible product name, brand name, generic/active ingredients, composition line, strength, dosage form, manufacturer, expiry date (EXP), batch number (B.No / Batch), and printed warning text. If unreadable or not medicine packaging, set confidence to Unreadable and extracted_name to empty string."
        }
      ],
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            extracted_name: { type: "string" },
            brand_name: { type: "string" },
            generic_name: { type: "string" },
            active_ingredients: { type: "string" },
            composition: { type: "string" },
            strength: { type: "string" },
            dosage_form: { type: "string" },
            manufacturer: { type: "string" },
            expiry_date: { type: "string" },
            batch_number: { type: "string" },
            confidence: { type: "string", enum: ["High", "Medium", "Low", "Unreadable"] },
            visible_text_summary: { type: "string" },
            warnings_visible: { type: "string" }
          },
          required: ["extracted_name", "confidence", "visible_text_summary"]
        }
      }
    }),
    24e3,
    "Medicine label scan"
  );
  const raw = interaction.output_text?.trim() || "{}";
  return JSON.parse(raw);
}
async function translateBatchToTelugu(items) {
  if (items.length === 0) return { translations: {}, error: null };
  let ai;
  try {
    ai = getClient();
  } catch (err) {
    return { translations: {}, error: err?.message || "GEMINI_API_KEY missing" };
  }
  const trimmedItems = items.map((item) => ({
    key: item.key,
    text: item.text.slice(0, 1800)
  }));
  const systemInstruction = `You are a careful medical translator for Indian patients.
Translate EACH input text accurately into SIMPLE, NATURAL, EVERYDAY SPOKEN ANDHRA / TELANGANA TELUGU (\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41).

STRICT RULES:
1. Use easy daily-life spoken Telugu \u2014 NEVER heavy literary, bookish, or Sanskritized Telugu!
   Examples: "\u0C35\u0C1A\u0C4D\u0C1A\u0C47 \u0C38\u0C2E\u0C38\u0C4D\u0C2F\u0C32\u0C41" (side effects), "\u0C24\u0C40\u0C35\u0C4D\u0C30\u0C2E\u0C48\u0C28 \u0C1C\u0C3E\u0C17\u0C4D\u0C30\u0C24\u0C4D\u0C24\u0C32\u0C41" (serious warnings), "\u0C0E\u0C32\u0C3E \u0C35\u0C3E\u0C21\u0C3E\u0C32\u0C3F" (how to use), "\u0C26\u0C47\u0C28\u0C3F\u0C15\u0C3F \u0C35\u0C3E\u0C21\u0C24\u0C3E\u0C30\u0C41" (uses), "\u0C07\u0C24\u0C30 \u0C2E\u0C02\u0C26\u0C41\u0C32\u0C24\u0C4B \u0C15\u0C32\u0C3F\u0C2A\u0C3F\u0C24\u0C47 \u0C38\u0C2E\u0C38\u0C4D\u0C2F\u0C32\u0C41" (interactions), "\u0C0E\u0C32\u0C3E \u0C2D\u0C26\u0C4D\u0C30\u0C2A\u0C30\u0C1A\u0C3E\u0C32\u0C3F" (storage), "\u0C21\u0C3E\u0C15\u0C4D\u0C1F\u0C30\u0C4D\u200C\u0C28\u0C41 \u0C05\u0C21\u0C17\u0C02\u0C21\u0C3F" (ask a doctor).
2. KEEP EXACTLY AS WRITTEN in English:
   - Brand & medicine names (e.g., Augmentin, Pantovia-DSR, Dolo)
   - Active salt / ingredient names (e.g., Pantoprazole, Domperidone, Paracetamol, Amoxicillin, Clavulanic Acid)
   - Strengths & units (e.g., 40 mg, 500 mg, 625 mg, mcg, ml, %)
   - Official acronyms & URLs (CDSCO, NPPA, ABDM, PMBI, Jan Aushadhi, US FDA, OpenFDA, RxNorm, DailyMed, PvPI, 112, 108, https://...)
3. ZERO INVENTED FACTS: Translate ONLY what is present in the source text. NEVER add doses, prices, Indian approvals, or extra warnings that are not in the input.
4. Keep each translation concise, clear, and faithful to the meaning.
5. Return ONLY JSON matching the schema with the exact same "key" values.`;
  const callTranslate = async () => ai.interactions.create({
    model: "gemini-3.5-flash-lite",
    system_instruction: systemInstruction,
    input: JSON.stringify({ items: trimmedItems }),
    generation_config: { thinking_level: "minimal" },
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          translations: {
            type: "array",
            items: {
              type: "object",
              properties: {
                key: { type: "string" },
                text: { type: "string" }
              },
              required: ["key", "text"]
            }
          }
        },
        required: ["translations"]
      }
    }
  });
  try {
    let interaction;
    try {
      interaction = await withTimeout(callTranslate(), 2e4, "Telugu translation");
    } catch (firstErr) {
      const msg = String(firstErr?.message || "");
      if (msg.includes("API_KEY") || msg.includes("403") || msg.includes("401")) throw firstErr;
      interaction = await withTimeout(callTranslate(), 2e4, "Telugu translation retry");
    }
    const raw = interaction.output_text?.trim() || "{}";
    const parsed = JSON.parse(raw);
    const out = {};
    const allowedKeys = new Set(items.map((i) => i.key));
    for (const row of parsed.translations || []) {
      if (row && allowedKeys.has(row.key) && typeof row.text === "string" && row.text.trim()) {
        out[row.key] = row.text.trim();
      }
    }
    return { translations: out, error: null };
  } catch (err) {
    return { translations: {}, error: err?.message || "Translation failed" };
  }
}

// server/integrations.ts
var INN_TO_USAN_MAP = {
  paracetamol: "acetaminophen",
  salbutamol: "albuterol",
  adrenaline: "epinephrine",
  noradrenaline: "norepinephrine",
  frusemide: "furosemide",
  lignocaine: "lidocaine",
  glibenclamide: "glyburide",
  pethidine: "meperidine",
  hyoscine: "scopolamine",
  chlorpheniramine: "chlorpheniramine maleate",
  amoxycillin: "amoxicillin",
  cotrimoxazole: "sulfamethoxazole trimethoprim"
};
function mapToInternationalTerm(raw) {
  const lower = raw.trim().toLowerCase();
  for (const [inn, usan] of Object.entries(INN_TO_USAN_MAP)) {
    if (lower === inn || lower.includes(inn)) {
      return lower.replace(inn, usan);
    }
  }
  return raw.trim();
}
function firstText(arr, fallback = "Not specified in retrieved official label.") {
  if (!Array.isArray(arr) || arr.length === 0) return fallback;
  const val = String(arr[0] ?? "").replace(/\s+/g, " ").trim();
  return val ? val.slice(0, 1200) : fallback;
}
async function fetchJsonWithTimeout(url, timeoutMs = 9e3) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "MediVisionAI/1.0 (Educational Platform)" }
    });
    if (res.status === 404) {
      return { status: 404, data: null };
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return { status: res.status, data: await res.json() };
  } finally {
    clearTimeout(timer);
  }
}
function mapOpenFdaResults(results) {
  return results.map((r) => {
    const ofda = r.openfda || {};
    const setId = r.set_id || null;
    return {
      reference_id: r.id || setId || `FDA-${Date.now()}`,
      set_id: setId,
      brand_name: Array.isArray(ofda.brand_name) ? ofda.brand_name[0] : "Unbranded / See Label",
      generic_name: Array.isArray(ofda.generic_name) ? ofda.generic_name[0] : "Not specified",
      active_ingredients: Array.isArray(ofda.substance_name) ? ofda.substance_name.join(", ") : firstText(r.active_ingredient, "See official label"),
      manufacturer: Array.isArray(ofda.manufacturer_name) ? ofda.manufacturer_name[0] : "Not specified",
      dosage_form: Array.isArray(ofda.dosage_form) ? ofda.dosage_form.join(", ") : "Verify label",
      route: Array.isArray(ofda.route) ? ofda.route.join(", ") : "Verify label",
      uses: firstText(r.indications_and_usage || r.purpose),
      warnings: firstText(r.warnings || r.warnings_and_cautions),
      side_effects: firstText(r.adverse_reactions),
      dosage_info: firstText(r.dosage_and_administration),
      drug_interactions: firstText(r.drug_interactions, "Not documented in retrieved label section."),
      storage: firstText(r.storage_and_handling, "Verify product carton storage instructions."),
      pregnancy_warning: firstText(r.pregnancy || r.pregnancy_or_breast_feeding, "Consult a healthcare professional."),
      effective_time: r.effective_time || null,
      source_url: setId ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}` : "https://open.fda.gov/apis/drug/label/"
    };
  });
}
async function searchOpenFdaLabels(query, limit = 5) {
  const cleaned = mapToInternationalTerm(query).replace(/[^a-zA-Z0-9\s\-]/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return { items: [], error: null, queried_term: "", note: null };
  const safeLimit = Math.min(Math.max(limit, 1), 10);
  const trySearch = async (term) => {
    const encoded = encodeURIComponent(`"${term}"`);
    const url = `https://api.fda.gov/drug/label.json?search=(openfda.brand_name:${encoded}+openfda.generic_name:${encoded}+openfda.substance_name:${encoded})&limit=${safeLimit}`;
    return fetchJsonWithTimeout(url);
  };
  try {
    let resp = await trySearch(cleaned);
    let usedTerm = cleaned;
    let note = null;
    if (resp.status === 404) {
      const tokens = cleaned.split(/\s+/).filter((t) => t.length >= 4 && !/^(plus|forte|tab|tabs|tablet|tablets|cap|caps|syrup|mg|mcg|ml|extra|sr|er|xr|dt|sp)$/i.test(t));
      for (const tok of tokens.slice(0, 2)) {
        const retry = await trySearch(tok);
        if (retry.status === 200 && Array.isArray(retry.data?.results) && retry.data.results.length > 0) {
          resp = retry;
          usedTerm = tok;
          note = `No exact US FDA label matched "${query}". Showing closest international ingredient reference for "${tok}".`;
          break;
        }
      }
    }
    if (resp.status === 404) {
      return {
        items: [],
        error: null,
        queried_term: usedTerm,
        note: `"${query}" was not found in the US FDA label registry (normal for many India-specific brand names). Check the active ingredients / salt composition printed on the strip.`
      };
    }
    const results = Array.isArray(resp.data?.results) ? resp.data.results : [];
    return { items: mapOpenFdaResults(results), error: null, queried_term: usedTerm, note };
  } catch (err) {
    return { items: [], error: err?.message || "OpenFDA connection failed", queried_term: cleaned, note: null };
  }
}
var ADULT_OR_TABLET_QUERY_RE = /\b(tab|tabs|tablet|tablets|cap|caps|capsule|capsules|duo|625|500|875|1000|adult|forte|dsr|sr|xr|er|cr|mr|od)\b/i;
var PEDIATRIC_OR_LIQUID_QUERY_RE = /\b(pediatric|paediatric|infant|child|kid|kids|syrup|suspension|susp|drops|drop|oral solution|solution|elixir|powder|granule|es-600|dry syrup)\b/i;
var OTHER_FORMULATION_LABEL_RE = /\b(suspension|powder|syrup|drops|oral solution|granule|elixir|es[\s-]*600|pediatric|paediatric|infant|chewable)\b/i;
function partitionOpenFdaByQuery(items, query) {
  const q = query.trim();
  const shouldSeparate = ADULT_OR_TABLET_QUERY_RE.test(q) && !PEDIATRIC_OR_LIQUID_QUERY_RE.test(q);
  if (!shouldSeparate || items.length === 0) {
    return { primary_items: items, other_items: [], formulation_filter_applied: false };
  }
  const primary_items = [];
  const other_items = [];
  for (const item of items) {
    const labelMeta = `${item.brand_name} ${item.dosage_form} ${item.route} ${item.generic_name}`;
    if (OTHER_FORMULATION_LABEL_RE.test(labelMeta)) {
      other_items.push(item);
    } else {
      primary_items.push(item);
    }
  }
  return {
    primary_items,
    other_items,
    formulation_filter_applied: other_items.length > 0
  };
}
async function fetchRecentOpenFdaUpdates(limit = 6) {
  const safeLimit = Math.min(Math.max(limit, 1), 12);
  const url = `https://api.fda.gov/drug/label.json?sort=effective_time:desc&limit=${safeLimit}`;
  try {
    const resp = await fetchJsonWithTimeout(url, 1e4);
    if (resp.status === 404 || !resp.data) return { items: [], error: null };
    const results = Array.isArray(resp.data?.results) ? resp.data.results : [];
    const filtered = results.filter((r) => r.openfda?.generic_name?.length || r.openfda?.brand_name?.length);
    return { items: mapOpenFdaResults(filtered), error: null };
  } catch (err) {
    return { items: [], error: err?.message || "Unable to reach OpenFDA feed" };
  }
}
async function searchRxNorm(query) {
  const cleaned = mapToInternationalTerm(query).trim();
  if (!cleaned) return { items: [], suggestions: [], error: null };
  try {
    const [drugsResp, approxResp, spellResp] = await Promise.all([
      fetchJsonWithTimeout(`https://rxnav.nlm.nih.gov/REST/drugs.json?name=${encodeURIComponent(cleaned)}`),
      fetchJsonWithTimeout(`https://rxnav.nlm.nih.gov/REST/approximateTerm.json?term=${encodeURIComponent(cleaned)}&maxEntries=4`),
      fetchJsonWithTimeout(`https://rxnav.nlm.nih.gov/REST/spellingsuggestions.json?name=${encodeURIComponent(cleaned)}`)
    ]);
    const items = [];
    const seen = /* @__PURE__ */ new Set();
    const groups = Array.isArray(drugsResp.data?.drugGroup?.conceptGroup) ? drugsResp.data.drugGroup.conceptGroup : [];
    for (const group of groups) {
      const props = Array.isArray(group?.conceptProperties) ? group.conceptProperties : [];
      for (const p of props.slice(0, 6)) {
        const rxcui = String(p.rxcui || "");
        if (!rxcui || seen.has(rxcui) || items.length >= 10) continue;
        seen.add(rxcui);
        const rawName = String(p.name || "").trim();
        const hasRealName = Boolean(rawName) && !/^RxCUI\s+\d+$/i.test(rawName);
        items.push({
          rxcui,
          name: hasRealName ? rawName : "",
          name_unavailable: !hasRealName,
          synonym: String(p.synonym || ""),
          tty: String(p.tty || group.tty || ""),
          source_url: `https://rxnav.nlm.nih.gov/REST/rxcui/${encodeURIComponent(rxcui)}/properties.json`
        });
      }
    }
    if (items.length === 0) {
      const candidates = Array.isArray(approxResp.data?.approximateGroup?.candidate) ? approxResp.data.approximateGroup.candidate : [];
      const approxList = [];
      for (const c of candidates) {
        const rxcui = String(c.rxcui || "").trim();
        if (!rxcui || seen.has(rxcui) || approxList.length >= 6) continue;
        seen.add(rxcui);
        const rawName = String(c.name || "").trim();
        approxList.push({ rxcui, rawName });
      }
      const resolved = await Promise.all(
        approxList.map(async ({ rxcui, rawName }) => {
          const source_url = `https://rxnav.nlm.nih.gov/REST/rxcui/${encodeURIComponent(rxcui)}/properties.json`;
          if (rawName && !/^RxCUI\s+\d+$/i.test(rawName)) {
            return {
              rxcui,
              name: rawName,
              name_unavailable: false,
              synonym: "",
              tty: "Approximate",
              source_url
            };
          }
          try {
            const propResp = await fetchJsonWithTimeout(source_url, 4500);
            const props = propResp.data?.properties || {};
            const resolvedName = String(props.name || "").trim();
            const resolvedTty = String(props.tty || "").trim();
            const resolvedSyn = String(props.synonym || "").trim();
            const valid = Boolean(resolvedName) && !/^RxCUI\s+\d+$/i.test(resolvedName);
            return {
              rxcui,
              name: valid ? resolvedName : "",
              name_unavailable: !valid,
              synonym: resolvedSyn,
              tty: resolvedTty || "Approximate",
              source_url
            };
          } catch {
            return {
              rxcui,
              name: "",
              name_unavailable: true,
              synonym: "",
              tty: "Approximate",
              source_url
            };
          }
        })
      );
      items.push(...resolved);
    }
    const suggestionsRaw = spellResp.data?.suggestionGroup?.suggestionList?.suggestion;
    const suggestions = Array.isArray(suggestionsRaw) ? suggestionsRaw.slice(0, 6).map(String) : [];
    return { items, suggestions, error: null };
  } catch (err) {
    return { items: [], suggestions: [], error: err?.message || "RxNorm lookup failed" };
  }
}
async function searchDailyMed(query, limit = 5) {
  const cleaned = mapToInternationalTerm(query).trim();
  if (!cleaned) return { items: [], error: null };
  const safeLimit = Math.min(Math.max(limit, 1), 8);
  const url = `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?drug_name=${encodeURIComponent(cleaned)}&page=1&pagesize=${safeLimit}`;
  try {
    const resp = await fetchJsonWithTimeout(url, 8e3);
    const list = Array.isArray(resp.data?.data) ? resp.data.data : [];
    const items = list.map((d) => ({
      setid: String(d.setid || ""),
      title: String(d.title || "DailyMed SPL Document"),
      published_date: String(d.published_date || ""),
      source_url: `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(String(d.setid || ""))}`
    }));
    return { items, error: null };
  } catch (err) {
    return { items: [], error: err?.message || "DailyMed lookup failed" };
  }
}
function getIntegrationStatuses() {
  const abdmReady = Boolean(process.env.ABDM_CLIENT_ID && process.env.ABDM_CLIENT_SECRET);
  return [
    {
      id: "abdm",
      name: "ABDM Drug Registry (India)",
      region: "India",
      configured: abdmReady,
      mode: "credentials_required",
      required_env: ["ABDM_CLIENT_ID", "ABDM_CLIENT_SECRET", "ABDM_DRUG_REGISTRY_BASE_URL"],
      official_url: "https://drugregistry.abdm.gov.in/",
      message: abdmReady ? "Credentials detected; sandbox adapter ready for authorized token exchange." : "Pending onboarding credentials. No simulated ABDM responses are returned."
    },
    {
      id: "cdsco",
      name: "CDSCO Regulatory Portal",
      region: "India",
      configured: false,
      mode: "official_portal_only",
      required_env: [],
      official_url: "https://cdsco.gov.in/",
      message: "No open public JSON API; linked as official regulatory verification reference."
    },
    {
      id: "nppa",
      name: "NPPA Pharma Sahi Daam",
      region: "India",
      configured: false,
      mode: "official_portal_only",
      required_env: [],
      official_url: "https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine",
      message: "Government ceiling price portal. No public REST API; prices are never estimated or invented."
    },
    {
      id: "pvpi",
      name: "IPC / PvPI Adverse Drug Reaction",
      region: "India",
      configured: false,
      mode: "official_portal_only",
      required_env: [],
      official_url: "https://www.ipc.gov.in/PvPI/adr.html",
      message: "Direct official ADR reporting and pharmacovigilance safety resource."
    },
    {
      id: "janaushadhi",
      name: "PMBI Jan Aushadhi Portfolio",
      region: "India",
      configured: false,
      mode: "official_portal_only",
      required_env: [],
      official_url: "https://janaushadhi.gov.in/product-portfolio/product-view-list",
      message: "Official affordable generic portfolio reference. No unauthorized scraping performed."
    },
    {
      id: "tata1mg",
      name: "Tata 1mg Pharmacy",
      region: "India",
      configured: Boolean(process.env.TATA1MG_API_KEY),
      mode: "credentials_required",
      required_env: ["TATA1MG_API_KEY"],
      official_url: "https://www.1mg.com/",
      message: process.env.TATA1MG_API_KEY ? "API key present; commercial endpoint specification required to activate live stock/price." : "Authorized commercial API required. Only official search portal link is displayed."
    },
    {
      id: "apollo",
      name: "Apollo Pharmacy",
      region: "India",
      configured: Boolean(process.env.APOLLO_PHARMACY_API_KEY),
      mode: "credentials_required",
      required_env: ["APOLLO_PHARMACY_API_KEY"],
      official_url: "https://www.apollopharmacy.in/",
      message: process.env.APOLLO_PHARMACY_API_KEY ? "API key present; commercial endpoint specification required." : "Authorized commercial API required. Only official search portal link is displayed."
    },
    {
      id: "pharmeasy",
      name: "PharmEasy",
      region: "India",
      configured: Boolean(process.env.PHARMEASY_API_KEY),
      mode: "credentials_required",
      required_env: ["PHARMEASY_API_KEY"],
      official_url: "https://pharmeasy.in/",
      message: process.env.PHARMEASY_API_KEY ? "API key present; commercial endpoint specification required." : "Authorized commercial API required. Only official search portal link is displayed."
    },
    {
      id: "netmeds",
      name: "Netmeds",
      region: "India",
      configured: Boolean(process.env.NETMEDS_API_KEY),
      mode: "credentials_required",
      required_env: ["NETMEDS_API_KEY"],
      official_url: "https://www.netmeds.com/",
      message: process.env.NETMEDS_API_KEY ? "API key present; commercial endpoint specification required." : "Authorized commercial API required. Only official search portal link is displayed."
    },
    {
      id: "openfda",
      name: "OpenFDA Drug Label API",
      region: "International (US)",
      configured: true,
      mode: "live_public_api",
      required_env: [],
      official_url: "https://open.fda.gov/apis/drug/label/",
      message: "Live public API active (handles 404 NOT_FOUND cleanly + Indian INN to USAN mapping)."
    },
    {
      id: "rxnorm",
      name: "NLM RxNorm API",
      region: "International (US)",
      configured: true,
      mode: "live_public_api",
      required_env: [],
      official_url: "https://www.nlm.nih.gov/research/umls/rxnorm/",
      message: "Live public API active with approximate match and spelling suggestions."
    },
    {
      id: "dailymed",
      name: "NLM DailyMed SPL",
      region: "International (US)",
      configured: true,
      mode: "live_public_api",
      required_env: [],
      official_url: "https://dailymed.nlm.nih.gov/",
      message: "Live public SPL search active alongside official label document links."
    }
  ];
}

// server/security.ts
import crypto from "node:crypto";
var EPHEMERAL_SECRET = crypto.randomBytes(32).toString("hex");
function getJwtSecret() {
  const configured = process.env.JWT_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, storedHash) {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}
function base64UrlEncode(input) {
  return Buffer.from(input).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function base64UrlDecode(input) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - padded.length % 4) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64").toString("utf8");
}
function signToken(payload, ttlSeconds = 60 * 60 * 12) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const fullPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1e3) + ttlSeconds
  };
  const body = base64UrlEncode(JSON.stringify(fullPayload));
  const sig = base64UrlEncode(
    crypto.createHmac("sha256", getJwtSecret()).update(`${header}.${body}`).digest()
  );
  return `${header}.${body}.${sig}`;
}
function verifyToken(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expected = base64UrlEncode(
      crypto.createHmac("sha256", getJwtSecret()).update(`${header}.${body}`).digest()
    );
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const payload = JSON.parse(base64UrlDecode(body));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1e3)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
function isSafeHttpUrl(raw) {
  if (!raw || typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
function extractBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  return authHeader.slice("Bearer ".length).trim() || null;
}
function attachOptionalUser(req, _res, next) {
  const token = extractBearerToken(req);
  if (token) {
    const verified = verifyToken(token);
    if (verified) req.user = verified;
  }
  next();
}
function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: "Authentication required. Please sign in." });
    return;
  }
  const verified = verifyToken(token);
  if (!verified) {
    res.status(401).json({ error: "Session expired or invalid. Please sign in again." });
    return;
  }
  req.user = verified;
  next();
}
function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user?.role !== "admin") {
      res.status(403).json({ error: "Administrator privileges required for this action." });
      return;
    }
    next();
  });
}
var buckets = /* @__PURE__ */ new Map();
function rateLimit(maxRequests = 90, windowMs = 6e4) {
  return (req, res, next) => {
    const key = `${req.ip || "local"}:${req.baseUrl || req.path}`;
    const now = Date.now();
    const existing = buckets.get(key);
    if (!existing || existing.resetAt < now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.status(429).json({ error: "Too many requests. Please wait a moment and try again." });
      return;
    }
    existing.count += 1;
    next();
  };
}

// server/services.ts
function normalizeIngredientKey(value) {
  if (!value) return "";
  return value.toLowerCase().replace(/\b(hydrochloride|hcl|sulfate|sulphate|sodium|calcium|dihydrate|trihydrate|ip|bp|usp|tablet|tablets|capsule|capsules|syrup|injection|mg|mcg|ml|gm|g)\b/g, " ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function normalizeStrength(value) {
  if (!value) return "";
  return value.toLowerCase().replace(/\s+/g, "").trim();
}
function findPotentialDuplicates(candidate) {
  const rows = db.prepare("SELECT id, slug, name, generic_name, active_ingredients, strength, available_forms, brand_name FROM medicines").all();
  const candIng = normalizeIngredientKey(candidate.active_ingredients || candidate.generic_name || candidate.name);
  const candStr = normalizeStrength(candidate.strength);
  const candName = (candidate.name || "").toLowerCase().trim();
  const matches = [];
  for (const row of rows) {
    if (candidate.id && row.id === candidate.id) continue;
    const rowIng = normalizeIngredientKey(row.active_ingredients || row.generic_name);
    const rowStr = normalizeStrength(row.strength);
    const rowName = row.name.toLowerCase().trim();
    if (candIng && rowIng && (candIng === rowIng || candIng.length > 4 && rowIng.includes(candIng) || rowIng.length > 4 && candIng.includes(rowIng))) {
      if (candStr && rowStr && candStr === rowStr) {
        matches.push({
          medicine_id: row.id,
          slug: row.slug,
          name: row.name,
          generic_name: row.generic_name,
          strength: row.strength,
          available_forms: row.available_forms,
          match_type: "Exact Active Ingredient + Strength",
          reason: `Matched normalized active ingredient "${rowIng}" and strength "${row.strength}". Verify excipients and dosage form before treating as equivalent.`
        });
      } else {
        matches.push({
          medicine_id: row.id,
          slug: row.slug,
          name: row.name,
          generic_name: row.generic_name,
          strength: row.strength,
          available_forms: row.available_forms,
          match_type: "Same Active Ingredient (Different Strength/Form)",
          reason: `Shares normalized active ingredient "${rowIng}" with different or unspecified strength (${row.strength} vs ${candidate.strength || "unspecified"}).`
        });
      }
      continue;
    }
    if (candName && rowName && (candName === rowName || candName.length > 5 && rowName.includes(candName))) {
      matches.push({
        medicine_id: row.id,
        slug: row.slug,
        name: row.name,
        generic_name: row.generic_name,
        strength: row.strength,
        available_forms: row.available_forms,
        match_type: "Brand / Name Similarity",
        reason: "Similar medicine name detected. Confirm composition manually \u2014 never assume equivalence by name alone."
      });
    }
  }
  return matches;
}
function recomputeOverallVerificationStatus(medicineId) {
  const rows = db.prepare("SELECT field_name, status FROM field_verifications WHERE medicine_id = ?").all(medicineId);
  if (rows.length === 0) {
    db.prepare("UPDATE medicines SET overall_verification_status = ? WHERE id = ?").run("Pending Verification", medicineId);
    return "Pending Verification";
  }
  const statuses = rows.map((r) => r.status);
  let overall = "Pending Verification";
  if (statuses.includes("Conflicting Information")) {
    overall = "Conflicting Information";
  } else if (statuses.every((s) => s === "Verified")) {
    overall = "Verified";
  } else if (statuses.some((s) => s === "Verified" || s === "Partially Verified")) {
    overall = "Partially Verified";
  } else if (statuses.every((s) => s === "Source Unavailable")) {
    overall = "Source Unavailable";
  }
  db.prepare("UPDATE medicines SET overall_verification_status = ?, updated_at = ? WHERE id = ?").run(
    overall,
    (/* @__PURE__ */ new Date()).toISOString(),
    medicineId
  );
  return overall;
}
function snapshotMedicineHistory(medicineId, changedBy, reason) {
  const med = db.prepare("SELECT * FROM medicines WHERE id = ?").get(medicineId);
  if (!med) return;
  const verifs = db.prepare("SELECT * FROM field_verifications WHERE medicine_id = ?").all(medicineId);
  const prices = db.prepare("SELECT * FROM medicine_prices WHERE medicine_id = ?").all(medicineId);
  db.prepare(`
    INSERT INTO medicine_history (medicine_id, version, snapshot_json, changed_by, change_reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    medicineId,
    Number(med.version || 1),
    JSON.stringify({ medicine: med, field_verifications: verifs, prices }),
    changedBy,
    reason,
    (/* @__PURE__ */ new Date()).toISOString()
  );
}
async function runDiscoveryCheck(actorEmail = "scheduler@medivision.local") {
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const { items, error } = await fetchRecentOpenFdaUpdates(6);
  let discovered = 0;
  let dupes = 0;
  if (error) {
    const completedAt2 = (/* @__PURE__ */ new Date()).toISOString();
    db.prepare(`
      INSERT INTO scheduler_runs (job_name, source_name, status, items_discovered, duplicates_flagged, error_message, started_at, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run("OpenFDA Periodic Label Discovery", "OpenFDA Drug Label API", "failed", 0, 0, error, startedAt, completedAt2);
    return { status: "failed", items_discovered: 0, duplicates_flagged: 0, error_message: error };
  }
  const checkExistingQueue = db.prepare("SELECT id FROM discovery_queue WHERE reference_id = ?");
  const insertQueue = db.prepare(`
    INSERT INTO discovery_queue (
      source_name, source_url, reference_id, discovered_name, generic_name, brand_name,
      strength, dosage_form, manufacturer, active_ingredients, duplicate_of_medicine_id,
      similarity_reason, payload_json, status, discovered_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `);
  const insertNotif = db.prepare(`
    INSERT INTO admin_notifications (type, title, message, related_id, is_read, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
  `);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  for (const item of items) {
    if (checkExistingQueue.get(item.reference_id)) continue;
    const dupMatches = findPotentialDuplicates({
      name: item.brand_name,
      generic_name: item.generic_name,
      active_ingredients: item.active_ingredients,
      dosage_form: item.dosage_form
    });
    const firstDup = dupMatches[0] || null;
    if (firstDup) dupes += 1;
    const res = insertQueue.run(
      "OpenFDA Drug Label API (International Reference)",
      item.source_url,
      item.reference_id,
      item.brand_name !== "Unbranded / Generic" ? item.brand_name : item.generic_name,
      item.generic_name,
      item.brand_name,
      "Verify label",
      item.dosage_form,
      item.manufacturer,
      item.active_ingredients,
      firstDup ? firstDup.medicine_id : null,
      firstDup ? firstDup.reason : null,
      JSON.stringify(item),
      now
    );
    const queueId = String(res.lastInsertRowid);
    discovered += 1;
    if (firstDup) {
      insertNotif.run(
        "Duplicate Record Detected",
        `Potential match for ${item.generic_name}`,
        `Discovered from OpenFDA (${item.reference_id}) and flagged against existing record "${firstDup.name}". Review required before publishing.`,
        queueId,
        now
      );
    } else {
      insertNotif.run(
        "New Medicine Discovered",
        `${item.brand_name} (${item.generic_name})`,
        `Retrieved from OpenFDA Drug Label API. Verify Indian regulatory status separately before approving for public search.`,
        queueId,
        now
      );
    }
  }
  db.prepare("UPDATE medical_sources SET last_checked_at = ? WHERE short_name = ?").run(now, "OpenFDA");
  const completedAt = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare(`
    INSERT INTO scheduler_runs (job_name, source_name, status, items_discovered, duplicates_flagged, error_message, started_at, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run("OpenFDA Periodic Label Discovery", "OpenFDA Drug Label API", "completed", discovered, dupes, null, startedAt, completedAt);
  recordAuditLog(actorEmail, "DISCOVERY_RUN", "scheduler", "openfda", {
    items_discovered: discovered,
    duplicates_flagged: dupes
  });
  return { status: "completed", items_discovered: discovered, duplicates_flagged: dupes, error_message: null };
}
function slugify(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 72);
}
function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}
function similarityRatio(a, b) {
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}
var INDIAN_SUFFIX_PATTERNS = [
  { re: /(?:^|[\s\-_/])dsr$/i, suffix: "DSR", hint: "Often denotes Domperidone + Sustained-Release acid blocker in Indian brand naming \u2014 verify strip composition." },
  { re: /(?:^|[\s\-_/])sr$/i, suffix: "SR", hint: "Sustained-Release formulation suffix \u2014 check strip for exact release profile and strength." },
  { re: /(?:^|[\s\-_/])xr$/i, suffix: "XR", hint: "Extended-Release formulation suffix \u2014 check strip before comparing with immediate-release products." },
  { re: /(?:^|[\s\-_/])er$/i, suffix: "ER", hint: "Extended-Release formulation suffix \u2014 verify release type on packaging." },
  { re: /(?:^|[\s\-_/])cr$/i, suffix: "CR", hint: "Controlled-Release formulation suffix \u2014 verify release type on packaging." },
  { re: /(?:^|[\s\-_/])mr$/i, suffix: "MR", hint: "Modified-Release formulation suffix \u2014 verify release type on packaging." },
  { re: /(?:^|[\s\-_/])od$/i, suffix: "OD", hint: "Often denotes Once-Daily formulation \u2014 verify exact strength on the strip." },
  { re: /(?:^|[\s\-_/])dt$/i, suffix: "DT", hint: "Dispersible Tablet suffix \u2014 verify dosage form on packaging." },
  { re: /(?:^|[\s\-_/])md$/i, suffix: "MD", hint: "Mouth-Dissolving formulation suffix \u2014 verify dosage form on packaging." },
  { re: /(?:^|[\s\-_/])sp$/i, suffix: "SP", hint: "Common Indian combination suffix (often includes Serratiopeptidase + Paracetamol) \u2014 verify actual strip composition." },
  { re: /(?:^|[\s\-_/])plus$/i, suffix: "Plus", hint: 'Combination indicator \u2014 "Plus" brands often add a second active ingredient; verify the full salt line on the strip.' },
  { re: /(?:^|[\s\-_/])forte$/i, suffix: "Forte", hint: "Higher-strength or combination indicator \u2014 verify exact mg strength on the strip." },
  { re: /(?:^|[\s\-_/])extra$/i, suffix: "Extra", hint: "Added-ingredient indicator \u2014 verify exact composition on packaging." }
];
var KNOWN_INDIAN_SYNONYMS = {
  acested: ["aceclofenac", "paracetamol", "serratiopeptidase"],
  zerodol: ["aceclofenac", "paracetamol"],
  hifenac: ["aceclofenac", "paracetamol"],
  dolo: ["paracetamol", "acetaminophen"],
  crocin: ["paracetamol", "acetaminophen"],
  calpol: ["paracetamol", "acetaminophen"],
  acetaminophen: ["paracetamol"],
  paracetamol: ["acetaminophen"],
  albuterol: ["salbutamol"],
  salbutamol: ["albuterol"],
  augmentin: ["amoxicillin", "clavulanic"],
  moxikind: ["amoxicillin", "clavulanic"],
  pan: ["pantoprazole"],
  pantocid: ["pantoprazole"],
  pantop: ["pantoprazole"],
  pantodac: ["pantoprazole"],
  pantovia: ["pantoprazole"],
  omez: ["omeprazole"],
  glycomet: ["metformin"],
  combiflam: ["ibuprofen", "paracetamol"],
  ecosprin: ["aspirin"],
  azithral: ["azithromycin"],
  atorva: ["atorvastatin"],
  lipitor: ["atorvastatin"],
  zyrtec: ["cetirizine"],
  okacet: ["cetirizine"],
  asthalin: ["salbutamol"],
  voveran: ["diclofenac"],
  emeset: ["ondansetron"],
  electral: ["oral rehydration", "ors"]
};
var INDIAN_BRAND_STEM_CLUES = [
  { prefix: "panto", minLen: 5, clues: ["pantoprazole"] },
  { prefix: "pant", minLen: 5, clues: ["pantoprazole"] },
  { prefix: "omep", minLen: 4, clues: ["omeprazole"] },
  { prefix: "omez", minLen: 4, clues: ["omeprazole"] },
  { prefix: "amox", minLen: 4, clues: ["amoxicillin"] },
  { prefix: "azith", minLen: 5, clues: ["azithromycin"] },
  { prefix: "acest", minLen: 5, clues: ["aceclofenac", "paracetamol", "serratiopeptidase"] },
  { prefix: "acecl", minLen: 5, clues: ["aceclofenac"] },
  { prefix: "parac", minLen: 5, clues: ["paracetamol"] },
  { prefix: "acetam", minLen: 5, clues: ["paracetamol", "acetaminophen"] },
  { prefix: "ibupr", minLen: 5, clues: ["ibuprofen"] },
  { prefix: "cetir", minLen: 5, clues: ["cetirizine"] },
  { prefix: "metfo", minLen: 5, clues: ["metformin"] },
  { prefix: "atorv", minLen: 5, clues: ["atorvastatin"] },
  { prefix: "salbu", minLen: 5, clues: ["salbutamol"] },
  { prefix: "albut", minLen: 5, clues: ["salbutamol"] },
  { prefix: "ondan", minLen: 5, clues: ["ondansetron"] }
];
function normalizeIndianQuery(rawQuery) {
  const original = rawQuery.trim();
  let working = original.replace(/\s+/g, " ").trim();
  const detected = [];
  let stripped = true;
  let guard = 0;
  while (stripped && guard < 4) {
    stripped = false;
    guard++;
    for (const pat of INDIAN_SUFFIX_PATTERNS) {
      if (pat.re.test(working)) {
        const next = working.replace(pat.re, "").trim();
        if (next.length >= 2) {
          if (!detected.some((d) => d.suffix === pat.suffix)) {
            detected.push({ suffix: pat.suffix, hint: pat.hint });
          }
          working = next;
          stripped = true;
        }
      }
    }
  }
  const baseClean = working.replace(/[-_/]+$/, "").trim() || original;
  const clueSet = /* @__PURE__ */ new Set();
  const tokens = baseClean.toLowerCase().replace(/[+\/,&()\-]/g, " ").split(/\s+/).filter((t) => t.length >= 2);
  for (const tok of tokens) {
    const cleanTok = tok.replace(/[^a-z0-9]/g, "");
    if (KNOWN_INDIAN_SYNONYMS[cleanTok]) {
      for (const s of KNOWN_INDIAN_SYNONYMS[cleanTok]) clueSet.add(s);
    }
    for (const [alias, ingredients] of Object.entries(KNOWN_INDIAN_SYNONYMS)) {
      if (cleanTok.length >= 5 && similarityRatio(cleanTok, alias) >= 0.78) {
        for (const s of ingredients) clueSet.add(s);
      }
    }
    for (const stem of INDIAN_BRAND_STEM_CLUES) {
      if (cleanTok.length >= stem.minLen && cleanTok.startsWith(stem.prefix)) {
        for (const c of stem.clues) clueSet.add(c);
      }
    }
  }
  return {
    original_query: original,
    base_query: baseClean,
    detected_suffixes: detected,
    salt_clues: Array.from(clueSet),
    was_normalized: baseClean.toLowerCase() !== original.toLowerCase() || detected.length > 0
  };
}
function searchMedicinesRanked(rows, rawQuery) {
  const normalization = normalizeIndianQuery(rawQuery);
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return {
      exact_matches: rows.map((row) => ({
        row,
        match_type: "Exact Match",
        match_reason: "Catalog listing",
        score: 1
      })),
      possible_matches: [],
      suggestions: [],
      normalization
    };
  }
  const qTokens = q.replace(/[+\/,&()\-]/g, " ").split(/\s+/).map((t) => t.trim()).filter((t) => t.length >= 2);
  const expandedTokens = /* @__PURE__ */ new Set([...qTokens, ...normalization.salt_clues]);
  const suffixTag = normalization.detected_suffixes.length > 0 ? ` (suffix detected: ${normalization.detected_suffixes.map((s) => s.suffix).join(", ")})` : "";
  const exact = [];
  const possible = [];
  const suggestionPool = /* @__PURE__ */ new Set();
  for (const row of rows) {
    const nameL = String(row.name || "").toLowerCase();
    const brandL = String(row.brand_name || "").toLowerCase();
    const genL = String(row.generic_name || "").toLowerCase();
    const ingL = String(row.active_ingredients || "").toLowerCase();
    const compL = String(row.composition || "").toLowerCase();
    const mfgL = String(row.manufacturer_name || "").toLowerCase();
    const fullHay = `${nameL} ${brandL} ${genL} ${ingL} ${compL} ${mfgL} ${String(row.category_slug || "")}`;
    if (nameL === q || genL === q || nameL.startsWith(q) || genL.startsWith(q) || brandL.includes(q)) {
      exact.push({
        row,
        match_type: "Exact Match",
        match_reason: "Matches medicine name, generic name, or listed brand reference.",
        score: nameL === q || genL === q ? 100 : 92
      });
      continue;
    }
    const directTokenHits = qTokens.filter((t) => fullHay.includes(t));
    if (directTokenHits.length > 0 && directTokenHits.some(
      (t) => t.length >= 4 && !/^(plus|tab|tabs|tablet|tablets|cap|caps|capsule|syrup|extra|forte|dsr|sr|xr|er|cr|mr|od|dt|md|sp)$/.test(t)
    )) {
      exact.push({
        row,
        match_type: "Active Ingredient Match",
        match_reason: `Matched term(s): ${directTokenHits.join(", ")}. Verify exact strength & brand label.`,
        score: 80 + directTokenHits.length * 4
      });
      continue;
    }
    const expandedHits = Array.from(expandedTokens).filter((t) => t.length >= 4 && !qTokens.includes(t) && fullHay.includes(t));
    if (expandedHits.length > 0) {
      possible.push({
        row,
        match_type: "Possible / Unverified Salt Match",
        match_reason: `Possible / Unverified Salt Match for "${rawQuery}"${suffixTag} via salt clue (${expandedHits.join(", ")}) \u2014 verify strip composition.`,
        score: 65 + expandedHits.length * 5
      });
      suggestionPool.add(row.name);
      continue;
    }
    const rowWords = `${nameL} ${genL} ${ingL}`.replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4);
    const fuzzyTokens = Array.from(
      /* @__PURE__ */ new Set([
        ...qTokens,
        ...normalization.base_query.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4)
      ])
    );
    let bestSim = 0;
    let bestWord = "";
    for (const qt of fuzzyTokens) {
      if (qt.length < 4 || /^(plus|tab|tabs|tablet|extra|forte|dsr|sr|xr|er|cr|mr|od|dt|md|sp)$/.test(qt)) continue;
      for (const rw of rowWords) {
        const sim = similarityRatio(qt, rw);
        if (sim > bestSim) {
          bestSim = sim;
          bestWord = rw;
        }
      }
    }
    if (bestSim >= 0.72) {
      possible.push({
        row,
        match_type: "Possible / Unverified Salt Match",
        match_reason: `Similar spelling to "${bestWord}" (${Math.round(bestSim * 100)}% similarity)${suffixTag} \u2014 verify strip composition.`,
        score: Math.round(bestSim * 60)
      });
      suggestionPool.add(row.name);
    }
  }
  exact.sort((a, b) => b.score - a.score);
  possible.sort((a, b) => b.score - a.score);
  return {
    exact_matches: exact,
    possible_matches: possible.slice(0, 8),
    suggestions: Array.from(suggestionPool).slice(0, 5),
    normalization
  };
}
var schedulerStarted = false;
function startBackgroundScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const DAILY_MS = 24 * 60 * 60 * 1e3;
  setInterval(() => {
    void runDiscoveryCheck("daily-scheduler@medivision.local");
  }, DAILY_MS).unref?.();
}

// server.ts
initDatabase();
startBackgroundScheduler();
var app = express();
var PORT = Number(process.env.PORT || 3e3);
app.disable("x-powered-by");
app.use(express.json({ limit: "8mb" }));
app.use(attachOptionalUser);
app.get("/api/health", (_req, res) => {
  const medCount = db.prepare("SELECT COUNT(*) AS c FROM medicines WHERE publication_status = ?").get("published").c;
  res.json({ status: "ok", published_medicines: medCount, server_time: (/* @__PURE__ */ new Date()).toISOString() });
});
app.get("/api/categories", (_req, res) => {
  const rows = db.prepare(`
      SELECT c.*, COUNT(m.id) AS medicine_count
      FROM categories c
      LEFT JOIN medicines m ON m.category_slug = c.slug AND m.publication_status = 'published'
      GROUP BY c.id
      ORDER BY c.id ASC
    `).all();
  res.json({ categories: rows });
});
app.get("/api/sources", (_req, res) => {
  const sources = db.prepare("SELECT * FROM medical_sources ORDER BY region ASC, id ASC").all();
  res.json({ sources });
});
app.get("/api/manufacturers", (_req, res) => {
  const manufacturers = db.prepare("SELECT * FROM manufacturers ORDER BY name ASC").all();
  res.json({ manufacturers });
});
app.get("/api/pharmacies", (_req, res) => {
  const pharmacies = db.prepare("SELECT * FROM pharmacy_providers ORDER BY id ASC").all();
  res.json({ pharmacies });
});
app.get("/api/integrations/status", (_req, res) => {
  res.json({ integrations: getIntegrationStatuses() });
});
var registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(128),
  preferred_language: z.enum(["en", "te", "hi"]).optional()
});
app.post("/api/auth/register", rateLimit(30, 6e4), (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please provide a valid name, email, and password (8+ characters)." });
    return;
  }
  const email = parsed.data.email.toLowerCase();
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (existing) {
    res.status(409).json({ error: "An account with this email already exists." });
    return;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const prefLang = parsed.data.preferred_language || "en";
  const result = db.prepare("INSERT INTO users (name, email, password_hash, role, preferred_language, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(parsed.data.name, email, hashPassword(parsed.data.password), "user", prefLang, now);
  const userId = Number(result.lastInsertRowid);
  const token = signToken({ sub: userId, email, name: parsed.data.name, role: "user" });
  res.status(201).json({
    token,
    user: { id: userId, name: parsed.data.name, email, role: "user", preferred_language: prefLang, created_at: now }
  });
});
var loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1)
});
app.post("/api/auth/login", rateLimit(40, 6e4), (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please enter a valid email and password." });
    return;
  }
  const email = parsed.data.email.toLowerCase();
  const user = db.prepare("SELECT id, name, email, password_hash, role, preferred_language, created_at FROM users WHERE email = ?").get(email);
  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    res.status(401).json({ error: "Invalid email or password." });
    return;
  }
  const token = signToken({ sub: user.id, email: user.email, name: user.name, role: user.role });
  res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      preferred_language: user.preferred_language || "en",
      created_at: user.created_at
    }
  });
});
app.get("/api/auth/me", requireAuth, (req, res) => {
  const row = db.prepare("SELECT id, name, email, role, preferred_language, created_at FROM users WHERE id = ?").get(req.user.sub);
  if (!row) {
    res.status(404).json({ error: "User account not found." });
    return;
  }
  res.json({ user: row });
});
app.put("/api/user/language", requireAuth, (req, res) => {
  const schema = z.object({ language: z.enum(["en", "te", "hi"]) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Supported languages are en, te, and hi." });
    return;
  }
  db.prepare("UPDATE users SET preferred_language = ? WHERE id = ?").run(parsed.data.language, req.user.sub);
  res.json({ preferred_language: parsed.data.language });
});
app.get("/api/auth/admin-status", (_req, res) => {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const claimedHash = getConfig("admin_passcode_hash");
  res.json({
    env_configured: Boolean(envPasscode),
    claimed: Boolean(claimedHash),
    needs_setup: !envPasscode && !claimedHash
  });
});
app.post("/api/auth/admin-claim", rateLimit(10, 6e4), (req, res) => {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const claimedHash = getConfig("admin_passcode_hash");
  if (envPasscode || claimedHash) {
    res.status(403).json({ error: "Admin access has already been configured." });
    return;
  }
  const schema = z.object({
    email: z.string().trim().email().max(120),
    name: z.string().trim().min(2).max(80).default("MediVision Admin"),
    password: z.string().min(8).max(128)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please provide a valid email and admin password (8+ characters)." });
    return;
  }
  const passHash = hashPassword(parsed.data.password);
  setConfig("admin_passcode_hash", passHash);
  const email = parsed.data.email.toLowerCase();
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  let adminId;
  if (existing) {
    db.prepare("UPDATE users SET role = ?, password_hash = ?, name = ? WHERE id = ?").run(
      "admin",
      passHash,
      parsed.data.name,
      existing.id
    );
    adminId = existing.id;
  } else {
    const inserted = db.prepare("INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)").run(parsed.data.name, email, passHash, "admin", (/* @__PURE__ */ new Date()).toISOString());
    adminId = Number(inserted.lastInsertRowid);
  }
  recordAuditLog(email, "ADMIN_INITIAL_CLAIM", "admin", adminId);
  const token = signToken({ sub: adminId, email, name: parsed.data.name, role: "admin" });
  res.status(201).json({
    token,
    user: { id: adminId, name: parsed.data.name, email, role: "admin" }
  });
});
app.post("/api/auth/admin-login", rateLimit(20, 6e4), (req, res) => {
  const schema = z.object({
    passcode: z.string().min(1)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please enter the administrator password." });
    return;
  }
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const claimedHash = getConfig("admin_passcode_hash");
  let ok = false;
  if (envPasscode) {
    ok = parsed.data.passcode === envPasscode;
  } else if (claimedHash) {
    ok = verifyPassword(parsed.data.passcode, claimedHash);
  } else {
    res.status(409).json({ error: "Admin password has not been set up yet." });
    return;
  }
  if (!ok) {
    res.status(401).json({ error: "Incorrect administrator password." });
    return;
  }
  let adminUser = db.prepare("SELECT id, name, email, role FROM users WHERE role = ? ORDER BY id ASC LIMIT 1").get("admin");
  if (!adminUser) {
    const email = "admin@medivision.local";
    const inserted = db.prepare("INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)").run("MediVision Administrator", email, hashPassword(parsed.data.passcode), "admin", (/* @__PURE__ */ new Date()).toISOString());
    adminUser = { id: Number(inserted.lastInsertRowid), name: "MediVision Administrator", email, role: "admin" };
  }
  const token = signToken({ sub: adminUser.id, email: adminUser.email, name: adminUser.name, role: "admin" });
  res.json({ token, user: adminUser });
});
function parseMedicineRow(row) {
  if (!row) return null;
  let faqs = [];
  let adme = {};
  try {
    faqs = JSON.parse(row.faqs_json || "[]");
  } catch {
    faqs = [];
  }
  try {
    adme = JSON.parse(row.adme_notes_json || "{}");
  } catch {
    adme = {};
  }
  return {
    ...row,
    rx_required: Boolean(row.rx_required),
    faqs,
    adme_notes: adme
  };
}
app.get("/api/indian-catalog", rateLimit(60, 6e4), (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 2 || q.length > 120) {
    res.status(400).json({ error: "Enter 2\u2013120 characters." });
    return;
  }
  if (process.env.CDCI_INDIA_ACCESS_CONFIRMED !== "true") {
    res.json({ status: "unavailable", source_url: "https://www.nrces.in/services/national-releases", release: null, items: [], has_more: false });
    return;
  }
  res.json(searchCdci(q));
});
app.get("/api/medicines/autocomplete", (req, res) => {
  const q = String(req.query.q || "").trim();
  if (!q) {
    res.json({ suggestions: [] });
    return;
  }
  const allRows = db.prepare(`
      SELECT id, slug, name, generic_name, brand_name, active_ingredients, composition, strength, manufacturer_name, category_slug, overall_verification_status
      FROM medicines
      WHERE publication_status = 'published'
    `).all();
  const ranked = searchMedicinesRanked(allRows, q);
  const combined = [...ranked.exact_matches, ...ranked.possible_matches].slice(0, 8).map((r) => ({
    id: r.row.id,
    slug: r.row.slug,
    name: r.row.name,
    generic_name: r.row.generic_name,
    brand_name: r.row.brand_name,
    strength: r.row.strength,
    category_slug: r.row.category_slug,
    overall_verification_status: r.row.overall_verification_status,
    match_type: r.match_type
  }));
  res.json({ suggestions: combined });
});
app.get("/api/medicines", (req, res) => {
  const q = String(req.query.q || "").trim();
  const category = String(req.query.category || "").trim();
  const rx = String(req.query.rx || "").trim();
  const status = String(req.query.verification || "").trim();
  const sort = String(req.query.sort || "name_asc").trim();
  const clauses = ["publication_status = 'published'"];
  const params = [];
  if (category && category !== "all") {
    clauses.push("category_slug = ?");
    params.push(category);
  }
  if (rx === "rx") {
    clauses.push("rx_required = 1");
  } else if (rx === "otc") {
    clauses.push("rx_required = 0");
  }
  if (status && status !== "all") {
    clauses.push("overall_verification_status = ?");
    params.push(status);
  }
  let orderSql = "name ASC";
  if (sort === "updated_desc") orderSql = "updated_at DESC";
  else if (sort === "name_desc") orderSql = "name DESC";
  else if (sort === "verified_first") {
    orderSql = "CASE overall_verification_status WHEN 'Verified' THEN 0 WHEN 'Partially Verified' THEN 1 WHEN 'Pending Verification' THEN 2 ELSE 3 END, name ASC";
  }
  const sql = `SELECT * FROM medicines WHERE ${clauses.join(" AND ")} ORDER BY ${orderSql}${q ? "" : " LIMIT 250"}`;
  const allRows = db.prepare(sql).all(...params).map(parseMedicineRow);
  if (!q) {
    res.json({
      medicines: allRows,
      exact_matches: allRows,
      possible_matches: [],
      suggestions: [],
      total: allRows.length
    });
    return;
  }
  const ranked = searchMedicinesRanked(allRows, q);
  const attachMeta = (r) => ({
    ...r.row,
    match_type: r.match_type,
    match_reason: r.match_reason,
    match_score: r.score
  });
  const exactMatches = ranked.exact_matches.map(attachMeta);
  const possibleMatches = ranked.possible_matches.map(attachMeta);
  const combined = [...exactMatches, ...possibleMatches];
  db.prepare("INSERT INTO search_history (user_id, query, filters_json, results_count, created_at) VALUES (?, ?, ?, ?, ?)").run(
    req.user?.sub ?? null,
    q,
    JSON.stringify({ category, rx, status, sort }),
    combined.length,
    (/* @__PURE__ */ new Date()).toISOString()
  );
  res.json({
    medicines: combined,
    exact_matches: exactMatches,
    possible_matches: possibleMatches,
    suggestions: ranked.suggestions,
    normalization: ranked.normalization,
    total: combined.length
  });
});
app.get("/api/medicines/:slugOrId", (req, res) => {
  const key = req.params.slugOrId;
  const row = /^\d+$/.test(key) ? db.prepare("SELECT * FROM medicines WHERE id = ?").get(Number(key)) : db.prepare("SELECT * FROM medicines WHERE slug = ?").get(key);
  if (!row) {
    res.status(404).json({ error: "No verified medicine information is currently available for this search." });
    return;
  }
  const med = parseMedicineRow(row);
  if (med.publication_status !== "published" && req.user?.role !== "admin") {
    res.status(404).json({ error: "This medicine record is pending administrative verification." });
    return;
  }
  const verifications = db.prepare("SELECT * FROM field_verifications WHERE medicine_id = ? ORDER BY field_name ASC").all(med.id);
  const prices = db.prepare(`
      SELECT mp.*, pp.name AS pharmacy_name, pp.website_url AS pharmacy_website,
             pp.search_url_template, pp.integration_status AS pharmacy_integration_status
      FROM medicine_prices mp
      LEFT JOIN pharmacy_providers pp ON pp.id = mp.pharmacy_provider_id
      WHERE mp.medicine_id = ?
      ORDER BY mp.is_live_verified DESC, mp.id ASC
    `).all(med.id);
  const pharmacies = db.prepare("SELECT * FROM pharmacy_providers ORDER BY id ASC").all();
  const queryTerm = encodeURIComponent(`${med.generic_name} ${med.strength}`);
  const buyLinks = pharmacies.map((p) => {
    const matchedPrice = prices.find((pr) => pr.pharmacy_provider_id === p.id);
    const hasVerifiedDeepUrl = Boolean(matchedPrice?.product_url && isSafeHttpUrl(matchedPrice.product_url));
    const url = hasVerifiedDeepUrl ? matchedPrice.product_url : p.search_url_template.includes("{query}") ? p.search_url_template.replace("{query}", queryTerm) : p.search_url_template;
    return {
      pharmacy_id: p.id,
      pharmacy_name: p.name,
      integration_status: p.integration_status,
      is_verified_product_link: hasVerifiedDeepUrl,
      listing_label: hasVerifiedDeepUrl ? "Verified Product Listing" : "Official Pharmacy Search Portal",
      url,
      price_inr: matchedPrice?.is_live_verified ? matchedPrice.selling_price_inr : null,
      mrp_inr: matchedPrice?.is_live_verified ? matchedPrice.mrp_inr : null,
      availability_status: matchedPrice?.availability_status || "Price Not Available",
      requires_prescription: Boolean(med.rx_required),
      note: matchedPrice?.note || p.notes
    };
  });
  const equivalents = findPotentialDuplicates({
    id: med.id,
    name: med.name,
    generic_name: med.generic_name,
    active_ingredients: med.active_ingredients,
    strength: med.strength,
    dosage_form: med.available_forms
  });
  const isSaved = req.user ? Boolean(
    db.prepare("SELECT id FROM saved_medicines WHERE user_id = ? AND medicine_id = ?").get(req.user.sub, med.id)
  ) : false;
  const history = db.prepare("SELECT id, version, changed_by, change_reason, created_at FROM medicine_history WHERE medicine_id = ? ORDER BY version DESC LIMIT 10").all(med.id);
  res.json({
    medicine: med,
    field_verifications: verifications,
    prices,
    buy_links: buyLinks,
    equivalents,
    is_saved: isSaved,
    version_history: history
  });
});
app.get("/api/live-lookup", rateLimit(30, 6e4), async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (!q || q.length < 2) {
    res.status(400).json({ error: "Enter at least 2 characters to search live public references." });
    return;
  }
  const normalization = normalizeIndianQuery(q);
  const retrievedAt = (/* @__PURE__ */ new Date()).toISOString();
  let [openfda, rxnorm, dailymed] = await Promise.all([
    searchOpenFdaLabels(q, 8),
    searchRxNorm(q),
    searchDailyMed(q, 5)
  ]);
  let fallbackUsedTerm = null;
  let openfdaNoteType = openfda.items.length === 0 && !openfda.error && openfda.note ? "not_found_india" : openfda.note ? "fallback_term" : null;
  const candidateFallbacks = [
    normalization.base_query.toLowerCase() !== q.toLowerCase() ? normalization.base_query : null,
    ...normalization.salt_clues
  ].filter((t) => Boolean(t && t.length >= 4 && t.toLowerCase() !== q.toLowerCase()));
  if (openfda.items.length === 0 && dailymed.items.length === 0 && candidateFallbacks.length > 0) {
    for (const term of candidateFallbacks.slice(0, 2)) {
      const [fbFda, fbRx, fbDm] = await Promise.all([
        searchOpenFdaLabels(term, 6),
        rxnorm.items.length === 0 ? searchRxNorm(term) : Promise.resolve(rxnorm),
        searchDailyMed(term, 4)
      ]);
      if (fbFda.items.length > 0 || fbDm.items.length > 0) {
        fallbackUsedTerm = term;
        openfda = {
          ...fbFda,
          note: `No exact US FDA label matched "${q}". Showing unverified international reference for "${term}" \u2014 verify strip composition.`
        };
        openfdaNoteType = "fallback_term";
        if (rxnorm.items.length === 0) rxnorm = fbRx;
        dailymed = fbDm;
        break;
      }
    }
  }
  const partitionedOpenFda = partitionOpenFdaByQuery(openfda.items, q);
  const officialPortals = [
    {
      id: "abdm",
      name: "ABDM Drug Registry (India)",
      url: "https://drugregistry.abdm.gov.in/",
      note: "Official National Health Authority drug registry portal (sandbox credentials required for live API).",
      retrieved_at: retrievedAt
    },
    {
      id: "cdsco",
      name: "CDSCO Regulatory Portal",
      url: "https://cdsco.gov.in/",
      note: "Verify Indian regulatory approval status directly on the Central Drugs Standard Control Organisation portal.",
      retrieved_at: retrievedAt
    },
    {
      id: "nppa",
      name: "NPPA Pharma Sahi Daam",
      url: "https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine",
      note: "Official Indian ceiling price verification portal \u2014 live price unavailable inside app.",
      retrieved_at: retrievedAt
    },
    {
      id: "janaushadhi",
      name: "PMBI Jan Aushadhi",
      url: "https://janaushadhi.gov.in/",
      note: "Check official affordable generic medicine MRP directly on the Government of India portal.",
      retrieved_at: retrievedAt
    }
  ];
  res.json({
    query: q,
    retrieved_at: retrievedAt,
    normalization,
    fallback_term_used: fallbackUsedTerm,
    openfda: {
      ...openfda,
      note_type: openfdaNoteType,
      primary_items: partitionedOpenFda.primary_items,
      other_items: partitionedOpenFda.other_items,
      formulation_filter_applied: partitionedOpenFda.formulation_filter_applied
    },
    rxnorm,
    dailymed,
    official_portals: officialPortals,
    disclaimer: "Live results above are retrieved from US FDA (OpenFDA), NLM RxNorm, and NLM DailyMed public APIs for international reference only. They do not confirm Indian CDSCO regulatory approval or INR pricing."
  });
});
app.get("/api/compare", (req, res) => {
  const q = String(req.query.q || "").trim();
  const baseRows = db.prepare("SELECT id, slug, name, brand_name, generic_name, active_ingredients, composition, strength, available_forms, manufacturer_name, rx_required, overall_verification_status, pack_size FROM medicines WHERE publication_status = 'published' ORDER BY name ASC").all();
  const filtered = q ? baseRows.filter(
    (r) => r.name.toLowerCase().includes(q.toLowerCase()) || r.generic_name.toLowerCase().includes(q.toLowerCase()) || r.active_ingredients.toLowerCase().includes(q.toLowerCase())
  ) : baseRows;
  const grouped = filtered.map((med) => {
    const prices = db.prepare("SELECT id, price_type, mrp_inr, selling_price_inr, nppa_ceiling_inr, pack_size, price_per_unit_inr, discount_percent, availability_status, source_name, source_url, is_live_verified, note, retrieved_at FROM medicine_prices WHERE medicine_id = ? ORDER BY is_live_verified DESC, retrieved_at DESC, id DESC").all(med.id);
    const rawGeneric = String(med.generic_name || med.name || "").trim();
    const rawStrength = String(med.strength || "").trim();
    const searchQuery = rawStrength && !rawGeneric.toLowerCase().includes(rawStrength.toLowerCase()) && !/\b\d+\s*(mg|mcg|g|ml|iu)\b/i.test(rawGeneric) ? `${rawGeneric} ${rawStrength}` : rawGeneric;
    const searchTerm = encodeURIComponent(searchQuery);
    const portal_links = [
      { id: "nppa", label: "NPPA Pharma Sahi Daam", url: "https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine", official: true },
      { id: "janaushadhi", label: "PMBI Jan Aushadhi", url: "https://janaushadhi.gov.in/", official: true },
      { id: "1mg", label: "Tata 1mg", url: `https://www.1mg.com/search/all?name=${searchTerm}`, official: false },
      { id: "apollo", label: "Apollo Pharmacy", url: `https://www.apollopharmacy.in/search-medicines/${searchTerm}`, official: false },
      { id: "pharmeasy", label: "PharmEasy", url: `https://pharmeasy.in/search/all?name=${searchTerm}`, official: false },
      { id: "netmeds", label: "Netmeds", url: `https://www.netmeds.com/catalogsearch/result/${searchTerm}/all`, official: false }
    ];
    return {
      ...med,
      rx_required: Boolean(med.rx_required),
      ingredient_key: normalizeIngredientKey(med.active_ingredients),
      prices,
      portal_links
    };
  });
  res.json({ items: grouped });
});
var translateSchema = z.object({
  lang: z.enum(["te"]),
  items: z.array(
    z.object({
      key: z.string().min(1).max(160),
      text: z.string().trim().min(1).max(2500)
    })
  ).min(1).max(30)
});
function makeTranslationCacheKey(lang, text) {
  return crypto2.createHash("sha256").update(`${lang}:v1:${text.trim()}`).digest("hex");
}
app.post("/api/translate", rateLimit(60, 6e4), async (req, res) => {
  const parsed = translateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid translation payload." });
    return;
  }
  const { lang, items } = parsed.data;
  const selectCache = db.prepare("SELECT translated_text FROM translation_cache WHERE cache_key = ?");
  const upsertCache = db.prepare(`
    INSERT INTO translation_cache (cache_key, lang, source_text, translated_text, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET translated_text = excluded.translated_text, created_at = excluded.created_at
  `);
  const translations = {};
  const misses = [];
  const seenTextHash = /* @__PURE__ */ new Map();
  let cachedCount = 0;
  for (const item of items) {
    const cleanText = item.text.trim();
    if (/[\u0C00-\u0C7F]/.test(cleanText) && !/[a-zA-Z]{5,}/.test(cleanText)) {
      translations[item.key] = cleanText;
      cachedCount++;
      continue;
    }
    const cacheKey = makeTranslationCacheKey(lang, cleanText);
    const cached = selectCache.get(cacheKey);
    if (cached?.translated_text) {
      translations[item.key] = cached.translated_text;
      cachedCount++;
    } else {
      const existingKeys = seenTextHash.get(cacheKey);
      if (existingKeys) {
        existingKeys.push(item.key);
      } else {
        seenTextHash.set(cacheKey, [item.key]);
        misses.push({ key: item.key, text: cleanText, cacheKey });
      }
    }
  }
  let translatedCount = 0;
  let errorMsg = null;
  const fallbackKeys = [];
  if (misses.length > 0) {
    for (let i = 0; i < misses.length; i += 12) {
      const chunk = misses.slice(i, i + 12);
      const { translations: batchOut, error } = await translateBatchToTelugu(
        chunk.map((c) => ({ key: c.key, text: c.text }))
      );
      if (error && !errorMsg) errorMsg = error;
      const now = (/* @__PURE__ */ new Date()).toISOString();
      for (const miss of chunk) {
        const translated = batchOut[miss.key];
        const allKeys = seenTextHash.get(miss.cacheKey) || [miss.key];
        if (translated) {
          upsertCache.run(miss.cacheKey, lang, miss.text.slice(0, 2500), translated, now);
          for (const k of allKeys) translations[k] = translated;
          translatedCount++;
        } else {
          for (const k of allKeys) fallbackKeys.push(k);
        }
      }
    }
  }
  res.json({
    lang,
    translations,
    cached_count: cachedCount,
    translated_count: translatedCount,
    fallback_keys: fallbackKeys,
    error: errorMsg
  });
});
app.get("/api/user/dashboard", requireAuth, (req, res) => {
  const userId = req.user.sub;
  const saved = db.prepare(`
      SELECT m.id, m.slug, m.name, m.generic_name, m.strength, m.category_slug, m.overall_verification_status, sm.created_at AS saved_at
      FROM saved_medicines sm
      JOIN medicines m ON m.id = sm.medicine_id
      WHERE sm.user_id = ?
      ORDER BY sm.created_at DESC
    `).all(userId);
  const searches = db.prepare("SELECT id, query, results_count, created_at FROM search_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 15").all(userId);
  const scans = db.prepare("SELECT id, extracted_name, generic_name, strength, confidence, matched_medicine_id, created_at FROM scanner_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 10").all(userId);
  const chats = db.prepare("SELECT id, title, updated_at FROM chat_conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 10").all(userId);
  res.json({ saved, searches, scans, chats });
});
app.get("/api/user/saved", requireAuth, (req, res) => {
  const rows = db.prepare(`
      SELECT m.*, sm.created_at AS saved_at
      FROM saved_medicines sm
      JOIN medicines m ON m.id = sm.medicine_id
      WHERE sm.user_id = ?
      ORDER BY sm.created_at DESC
    `).all(req.user.sub).map(parseMedicineRow);
  res.json({ saved: rows });
});
app.post("/api/user/saved/:medicineId", requireAuth, (req, res) => {
  const medId = Number(req.params.medicineId);
  if (!Number.isInteger(medId) || medId <= 0) {
    res.status(400).json({ error: "Invalid medicine ID." });
    return;
  }
  const exists = db.prepare("SELECT id FROM medicines WHERE id = ?").get(medId);
  if (!exists) {
    res.status(404).json({ error: "Medicine not found." });
    return;
  }
  db.prepare("INSERT OR IGNORE INTO saved_medicines (user_id, medicine_id, created_at) VALUES (?, ?, ?)").run(
    req.user.sub,
    medId,
    (/* @__PURE__ */ new Date()).toISOString()
  );
  res.json({ saved: true });
});
app.delete("/api/user/saved/:medicineId", requireAuth, (req, res) => {
  const medId = Number(req.params.medicineId);
  db.prepare("DELETE FROM saved_medicines WHERE user_id = ? AND medicine_id = ?").run(req.user.sub, medId);
  res.json({ saved: false });
});
app.get("/api/chat/conversations", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT id, title, created_at, updated_at FROM chat_conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20").all(req.user.sub);
  res.json({ conversations: rows });
});
app.get("/api/chat/conversations/:id", requireAuth, (req, res) => {
  const convId = Number(req.params.id);
  const conv = db.prepare("SELECT * FROM chat_conversations WHERE id = ? AND user_id = ?").get(convId, req.user.sub);
  if (!conv) {
    res.status(404).json({ error: "Conversation not found." });
    return;
  }
  const messages = db.prepare("SELECT id, role, content, citations_json, disclaimer_flag, created_at FROM chat_messages WHERE conversation_id = ? ORDER BY id ASC").all(convId).map((m) => ({
    ...m,
    citations: JSON.parse(m.citations_json || "[]")
  }));
  res.json({ conversation: conv, messages });
});
app.delete("/api/chat/conversations/:id", requireAuth, (req, res) => {
  const convId = Number(req.params.id);
  db.prepare("DELETE FROM chat_conversations WHERE id = ? AND user_id = ?").run(convId, req.user.sub);
  res.json({ deleted: true });
});
var chatSchema = z.object({
  message: z.string().trim().min(1).max(1500),
  language: z.enum(["en", "te", "hi"]).default("en"),
  conversation_id: z.number().int().positive().nullable().optional(),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(1500) })).max(12).optional()
});
app.post("/api/chat", rateLimit(30, 6e4), async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please enter a question (up to 1500 characters)." });
    return;
  }
  const { message, language, conversation_id, history } = parsed.data;
  const allPublished = db.prepare("SELECT * FROM medicines WHERE publication_status = 'published'").all();
  const rankedLocal = searchMedicinesRanked(allPublished, message);
  const matchedEntries = [...rankedLocal.exact_matches, ...rankedLocal.possible_matches].slice(0, 4);
  const docs = matchedEntries.map((entry) => {
    const m = entry.row;
    const verif = db.prepare("SELECT source_organization, source_title, source_url FROM field_verifications WHERE medicine_id = ? AND field_name = 'uses' LIMIT 1").get(m.id);
    return {
      medicine_name: `${m.name} [${entry.match_type}]`,
      generic_name: m.generic_name,
      strength: m.strength,
      verification_status: m.overall_verification_status,
      indian_approval_status: m.indian_approval_status,
      source_url: verif?.source_url || "https://open.fda.gov/apis/drug/label/",
      source_label: verif ? `${verif.source_organization} \u2014 ${verif.source_title}` : "MediVision Verified Reference",
      excerpt: `Match note: ${entry.match_reason} | Uses: ${m.uses} | Mechanism: ${m.mechanism_of_action} | Common side effects: ${m.side_effects} | Serious side effects: ${m.serious_side_effects} | Precautions: ${m.precautions} | Contraindications: ${m.contraindications} | Drug interactions: ${m.drug_interactions} | Food interactions: ${m.food_interactions} | Storage: ${m.storage} | Dosage guidance: ${m.dosage_info} | Pricing: Live Indian pricing is currently unavailable; verify on NPPA / Jan Aushadhi / official pharmacies.`
    };
  });
  if (docs.length < 2) {
    const candidateQuery = message.replace(/[^a-zA-Z0-9\s\-]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !/^(what|when|does|with|about|tell|have|that|this|from|take|medicine|tablets|side|effects|uses|price|india|safe|please|give|info|information|explain|how|should|will|good|for)$/i.test(w)).slice(0, 3).join(" ");
    if (candidateQuery.length >= 4) {
      try {
        const livePromise = Promise.all([searchOpenFdaLabels(candidateQuery, 2), searchRxNorm(candidateQuery)]);
        const [fdaRes, rxRes] = await Promise.race([
          livePromise,
          new Promise((_, reject) => setTimeout(() => reject(new Error("live_skip")), 4500))
        ]);
        for (const item of fdaRes.items.slice(0, 2)) {
          docs.push({
            medicine_name: `${item.brand_name} (OpenFDA International Label)`,
            generic_name: item.generic_name,
            strength: item.dosage_form,
            verification_status: "Live US FDA Label Reference",
            indian_approval_status: "International US FDA reference \u2014 verify Indian CDSCO status separately",
            source_url: item.source_url,
            source_label: `US FDA / DailyMed \u2014 ${item.brand_name}`,
            excerpt: `Active ingredients: ${item.active_ingredients} | Uses: ${item.uses} | Side effects: ${item.side_effects} | Warnings: ${item.warnings} | Interactions: ${item.drug_interactions} | Storage: ${item.storage}`
          });
        }
        if (fdaRes.items.length === 0 && rxRes.items.length > 0) {
          const topRx = rxRes.items[0];
          docs.push({
            medicine_name: topRx.name,
            generic_name: topRx.name,
            strength: `RxCUI ${topRx.rxcui}`,
            verification_status: "NLM RxNorm Concept",
            indian_approval_status: "International terminology concept only \u2014 verify local Indian brand label",
            source_url: topRx.source_url,
            source_label: "NLM RxNorm API",
            excerpt: `Recognized drug concept: ${topRx.name} (${topRx.tty}). Clinical monograph details not included in RxNorm summary; verify with a doctor or pharmacist.`
          });
        }
      } catch {
      }
    }
  }
  const lower = message.toLowerCase();
  const wantsPriceOrPortal = /price|cost|mrp|buy|nppa|jan aushadhi|cheap|generic|cdsco|abdm|approval|verify|official|ధర|ధరలు|రేటు|ఎంత|కొనాలి|అధికారిక|అనుమతి|తనిఖీ|कीमत|दाम|खरीद/.test(lower);
  if (wantsPriceOrPortal || docs.length === 0) {
    docs.push(
      {
        medicine_name: "CDSCO India",
        generic_name: "Central Drugs Standard Control Organisation",
        strength: "Official Portal",
        verification_status: "Official Government Source",
        indian_approval_status: "Official Indian Drug Regulator",
        source_url: "https://cdsco.gov.in/",
        source_label: "CDSCO India Official Portal",
        excerpt: "Check Indian regulatory approval status directly on the official CDSCO portal (https://cdsco.gov.in/)."
      },
      {
        medicine_name: "NPPA Pharma Sahi Daam",
        generic_name: "National Pharmaceutical Pricing Authority",
        strength: "Official Portal",
        verification_status: "Official Government Source",
        indian_approval_status: "Official Government of India Price Portal",
        source_url: "https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine",
        source_label: "NPPA Pharma Sahi Daam Portal",
        excerpt: "MediVision AI never invents live medicine prices or discounts. Official ceiling prices can be checked at NPPA Pharma Sahi Daam (https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine)."
      },
      {
        medicine_name: "PMBI Jan Aushadhi",
        generic_name: "Government Generic Portfolio",
        strength: "Official Portal",
        verification_status: "Official Government Source",
        indian_approval_status: "Government of India PMBI",
        source_url: "https://janaushadhi.gov.in/",
        source_label: "PMBI Jan Aushadhi Official Portal",
        excerpt: "Check government-backed affordable generic medicine availability and published MRP directly at https://janaushadhi.gov.in/."
      },
      {
        medicine_name: "ABDM Drug Registry",
        generic_name: "Ayushman Bharat Digital Mission",
        strength: "Official Portal",
        verification_status: "Official Government Source",
        indian_approval_status: "National Health Authority India",
        source_url: "https://drugregistry.abdm.gov.in/",
        source_label: "ABDM Drug Registry Portal",
        excerpt: "Official National Health Authority drug registry portal (https://drugregistry.abdm.gov.in/)."
      }
    );
  }
  if (/adverse|report|reaction|pvpi|ipc/.test(lower)) {
    docs.push({
      medicine_name: "PvPI Adverse Drug Reaction Reporting",
      generic_name: "IPC / PvPI",
      strength: "Official Portal",
      verification_status: "Official Government Source",
      indian_approval_status: "Pharmacovigilance Programme of India",
      source_url: "https://www.ipc.gov.in/PvPI/adr.html",
      source_label: "Indian Pharmacopoeia Commission \u2014 PvPI",
      excerpt: "Suspected adverse drug reactions in India can be reported through the official Pharmacovigilance Programme of India (PvPI) portal."
    });
  }
  try {
    const output = await runMedicalAssistant(message, language, history || [], docs);
    let activeConvId = conversation_id || null;
    if (req.user) {
      const now = (/* @__PURE__ */ new Date()).toISOString();
      if (activeConvId) {
        const owns = db.prepare("SELECT id FROM chat_conversations WHERE id = ? AND user_id = ?").get(activeConvId, req.user.sub);
        if (!owns) activeConvId = null;
      }
      if (!activeConvId) {
        const title = message.slice(0, 60);
        const ins = db.prepare("INSERT INTO chat_conversations (user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?)").run(req.user.sub, title, now, now);
        activeConvId = Number(ins.lastInsertRowid);
      } else {
        db.prepare("UPDATE chat_conversations SET updated_at = ? WHERE id = ?").run(now, activeConvId);
      }
      db.prepare("INSERT INTO chat_messages (conversation_id, role, content, citations_json, disclaimer_flag, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
        activeConvId,
        "user",
        message,
        "[]",
        0,
        now
      );
      db.prepare("INSERT INTO chat_messages (conversation_id, role, content, citations_json, disclaimer_flag, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
        activeConvId,
        "assistant",
        output.answer,
        JSON.stringify(output.citations),
        output.is_emergency ? 1 : 0,
        now
      );
    }
    res.json({ ...output, conversation_id: activeConvId, matched_sources: docs.length });
  } catch (err) {
    res.status(502).json({
      error: err?.message || "MediVision AI Assistant is temporarily unavailable. Please try again in a moment.",
      retryable: true
    });
  }
});
var scanSchema = z.object({
  image_base64: z.string().min(50).max(7e6),
  mime_type: z.enum(["image/jpeg", "image/png", "image/webp"])
});
app.post("/api/scanner/extract", rateLimit(20, 6e4), async (req, res) => {
  const parsed = scanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please upload a valid JPEG, PNG, or WebP photograph (under 5 MB)." });
    return;
  }
  try {
    const extraction = await extractMedicineFromImage(parsed.data.image_base64, parsed.data.mime_type);
    const searchTerm = (extraction.extracted_name || extraction.generic_name || extraction.brand_name || "").trim();
    const matches = searchTerm ? findPotentialDuplicates({
      name: searchTerm,
      generic_name: extraction.generic_name || searchTerm,
      active_ingredients: extraction.active_ingredients || searchTerm,
      strength: extraction.strength || void 0
    }) : [];
    if (req.user) {
      db.prepare(`
        INSERT INTO scanner_history (user_id, extracted_name, generic_name, strength, confidence, matched_medicine_id, raw_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        req.user.sub,
        searchTerm || "Unreadable label",
        extraction.generic_name || null,
        extraction.strength || null,
        extraction.confidence,
        matches[0]?.medicine_id ?? null,
        JSON.stringify(extraction),
        (/* @__PURE__ */ new Date()).toISOString()
      );
    }
    res.json({
      extraction,
      database_matches: matches,
      safety_notice: "Image recognition cannot verify whether a medicine is authentic, un-counterfeited, un-expired, or safe for you to take. Always verify the physical label with a licensed pharmacist."
    });
  } catch (err) {
    res.status(502).json({
      error: err?.message || "Medicine label extraction failed. Please ensure the image is clear and try again."
    });
  }
});
app.post("/api/contact", rateLimit(10, 6e4), (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(120),
    subject: z.string().trim().min(3).max(140),
    message: z.string().trim().min(10).max(2e3)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please complete all fields (message must be at least 10 characters)." });
    return;
  }
  db.prepare("INSERT INTO contact_messages (name, email, subject, message, created_at) VALUES (?, ?, ?, ?, ?)").run(
    parsed.data.name,
    parsed.data.email,
    parsed.data.subject,
    parsed.data.message,
    (/* @__PURE__ */ new Date()).toISOString()
  );
  res.status(201).json({ received: true, message: "Thank you. Your inquiry has been logged in our system." });
});
app.get("/api/admin/overview", requireAdmin, (_req, res) => {
  const totalMeds = db.prepare("SELECT COUNT(*) AS c FROM medicines").get().c;
  const verifiedMeds = db.prepare("SELECT COUNT(*) AS c FROM medicines WHERE overall_verification_status = 'Verified'").get().c;
  const pendingQueue = db.prepare("SELECT COUNT(*) AS c FROM discovery_queue WHERE status = 'pending'").get().c;
  const unreadNotifs = db.prepare("SELECT COUNT(*) AS c FROM admin_notifications WHERE is_read = 0").get().c;
  const totalUsers = db.prepare("SELECT COUNT(*) AS c FROM users").get().c;
  const conflictingFields = db.prepare("SELECT COUNT(*) AS c FROM field_verifications WHERE status = 'Conflicting Information'").get().c;
  const recentRuns = db.prepare("SELECT * FROM scheduler_runs ORDER BY id DESC LIMIT 10").all();
  const notifications = db.prepare("SELECT * FROM admin_notifications ORDER BY id DESC LIMIT 20").all();
  res.json({
    metrics: {
      total_medicines: totalMeds,
      verified_medicines: verifiedMeds,
      pending_discovery: pendingQueue,
      unread_notifications: unreadNotifs,
      total_users: totalUsers,
      conflicting_fields: conflictingFields
    },
    recent_runs: recentRuns,
    notifications,
    integrations: getIntegrationStatuses()
  });
});
app.get("/api/admin/medicines", requireAdmin, (_req, res) => {
  const rows = db.prepare("SELECT * FROM medicines ORDER BY updated_at DESC").all().map(parseMedicineRow);
  res.json({ medicines: rows });
});
var adminMedicineSchema = z.object({
  name: z.string().trim().min(2).max(160),
  brand_name: z.string().trim().min(1).max(160),
  generic_name: z.string().trim().min(2).max(160),
  category_slug: z.string().trim().min(2).max(60),
  active_ingredients: z.string().trim().min(2).max(300),
  composition: z.string().trim().min(2).max(500),
  strength: z.string().trim().min(1).max(100),
  available_forms: z.string().trim().min(2).max(200),
  route: z.string().trim().min(2).max(80),
  pack_size: z.string().trim().min(1).max(140),
  manufacturer_name: z.string().trim().max(160).nullable().optional(),
  rx_required: z.boolean().default(true),
  uses: z.string().trim().min(5).max(2e3),
  benefits: z.string().trim().max(1e3).default("See official product reference."),
  mechanism_of_action: z.string().trim().max(1200).default("Verify official prescribing monograph."),
  side_effects: z.string().trim().min(2).max(1500),
  serious_side_effects: z.string().trim().max(1500).default("Consult official label for serious adverse events."),
  precautions: z.string().trim().min(2).max(1500),
  contraindications: z.string().trim().max(1200).default("Verify official label."),
  drug_interactions: z.string().trim().max(1500).default("Verify official label."),
  food_interactions: z.string().trim().max(1e3).default("Verify official label."),
  warnings: z.string().trim().max(1500).default("Prescription and safety review required."),
  storage: z.string().trim().max(500).default("Follow carton storage instructions."),
  dosage_info: z.string().trim().max(1200).default("Educational reference only \u2014 consult a physician."),
  pregnancy_warning: z.string().trim().max(600).default("Consult a physician before use in pregnancy or lactation."),
  indian_approval_status: z.string().trim().min(2).max(300),
  intl_reference_status: z.string().trim().max(300).default("Verify international regulatory status."),
  source_url: z.string().trim().url(),
  source_organization: z.string().trim().min(2).max(160),
  publication_status: z.enum(["draft", "published"]).default("draft")
});
app.post("/api/admin/medicines", requireAdmin, (req, res) => {
  const parsed = adminMedicineSchema.safeParse(req.body);
  if (!parsed.success || !isSafeHttpUrl(parsed.data.source_url)) {
    res.status(400).json({ error: "All required medicine fields and a valid HTTP/HTTPS source URL are required." });
    return;
  }
  const d = parsed.data;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const baseSlug = slugify(`${d.name}-${d.strength}`) || `medicine-${Date.now()}`;
  const slugExists = db.prepare("SELECT id FROM medicines WHERE slug = ?").get(baseSlug);
  const slug = slugExists ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;
  const result = db.prepare(`
      INSERT INTO medicines (
        slug, name, brand_name, generic_name, category_slug, active_ingredients, composition,
        strength, available_forms, route, pack_size, manufacturer_name, rx_required,
        uses, benefits, mechanism_of_action, side_effects, serious_side_effects, precautions,
        contraindications, drug_interactions, food_interactions, warnings, storage, dosage_info,
        pregnancy_warning, indian_approval_status, intl_reference_status, publication_status,
        overall_verification_status, version, source_summary, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Verification', 1, ?, ?, ?)
    `).run(
    slug,
    d.name,
    d.brand_name,
    d.generic_name,
    d.category_slug,
    d.active_ingredients,
    d.composition,
    d.strength,
    d.available_forms,
    d.route,
    d.pack_size,
    d.manufacturer_name || null,
    d.rx_required ? 1 : 0,
    d.uses,
    d.benefits,
    d.mechanism_of_action,
    d.side_effects,
    d.serious_side_effects,
    d.precautions,
    d.contraindications,
    d.drug_interactions,
    d.food_interactions,
    d.warnings,
    d.storage,
    d.dosage_info,
    d.pregnancy_warning,
    d.indian_approval_status,
    d.intl_reference_status,
    d.publication_status,
    `${d.source_organization} \u2014 Entered via Admin Verification`,
    now,
    now
  );
  const medId = Number(result.lastInsertRowid);
  const trackedFields = ["name", "generic_name", "brand_name", "active_ingredients", "composition", "strength", "manufacturer", "uses", "side_effects", "precautions", "drug_interactions", "dosage_info", "prices", "purchase_urls"];
  const insVerif = db.prepare(`
    INSERT INTO field_verifications (medicine_id, field_name, source_organization, source_title, source_url, source_type, retrieved_at, status)
    VALUES (?, ?, ?, ?, ?, 'Admin Entry', ?, 'Pending Verification')
  `);
  for (const field of trackedFields) {
    insVerif.run(medId, field, d.source_organization, `${d.name} source entry`, d.source_url, now);
  }
  recordAuditLog(req.user.email, "MEDICINE_CREATE", "medicine", medId, { name: d.name, source_url: d.source_url });
  res.status(201).json({ id: medId, slug });
});
app.put("/api/admin/medicines/:id/verifications", requireAdmin, (req, res) => {
  const medId = Number(req.params.id);
  const schema = z.object({
    field_name: z.string().trim().min(1).max(60),
    status: z.enum(["Verified", "Partially Verified", "Pending Verification", "Source Unavailable", "Conflicting Information"]),
    source_organization: z.string().trim().min(2).max(160),
    source_title: z.string().trim().min(2).max(200),
    source_url: z.string().trim().url(),
    reference_id: z.string().trim().max(100).nullable().optional(),
    conflict_note: z.string().trim().max(500).nullable().optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !isSafeHttpUrl(parsed.data.source_url)) {
    res.status(400).json({ error: "Provide a valid field name, status, and HTTPS/HTTP source URL." });
    return;
  }
  const d = parsed.data;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  snapshotMedicineHistory(medId, req.user.email, `Verification updated for field: ${d.field_name}`);
  db.prepare(`
    INSERT INTO field_verifications (medicine_id, field_name, source_organization, source_title, source_url, source_type, reference_id, retrieved_at, last_verified_at, status, conflict_note)
    VALUES (?, ?, ?, ?, ?, 'Official / Verified Source', ?, ?, ?, ?, ?)
    ON CONFLICT(medicine_id, field_name) DO UPDATE SET
      source_organization = excluded.source_organization,
      source_title = excluded.source_title,
      source_url = excluded.source_url,
      reference_id = excluded.reference_id,
      last_verified_at = excluded.last_verified_at,
      status = excluded.status,
      conflict_note = excluded.conflict_note
  `).run(medId, d.field_name, d.source_organization, d.source_title, d.source_url, d.reference_id || null, now, now, d.status, d.conflict_note || null);
  db.prepare("UPDATE medicines SET version = version + 1, updated_at = ? WHERE id = ?").run(now, medId);
  const overall = recomputeOverallVerificationStatus(medId);
  recordAuditLog(req.user.email, "FIELD_VERIFICATION_UPDATE", "medicine", medId, { field: d.field_name, status: d.status, overall });
  res.json({ overall_verification_status: overall });
});
app.post("/api/admin/medicines/:id/prices", requireAdmin, (req, res) => {
  const medId = Number(req.params.id);
  if (!Number.isInteger(medId) || medId <= 0) {
    res.status(400).json({ error: "Invalid medicine ID." });
    return;
  }
  const medExists = db.prepare("SELECT id FROM medicines WHERE id = ?").get(medId);
  if (!medExists) {
    res.status(404).json({ error: "Medicine not found." });
    return;
  }
  const schema = z.object({
    price_type: z.enum(["Manufacturer MRP", "NPPA Ceiling Price", "Pharmacy Selling Price", "Jan Aushadhi Published MRP"]),
    pharmacy_provider_id: z.number().int().positive().nullable().optional(),
    mrp_inr: z.number().nonnegative().nullable().optional(),
    selling_price_inr: z.number().nonnegative().nullable().optional(),
    nppa_ceiling_inr: z.number().nonnegative().nullable().optional(),
    pack_size: z.string().trim().max(100).nullable().optional(),
    availability_status: z.enum(["In Stock", "Out of Stock", "Price Not Available", "Verify on Portal"]).default("Verify on Portal"),
    product_url: z.string().trim().url().nullable().optional(),
    source_name: z.string().trim().min(2).max(160),
    source_url: z.string().trim().url(),
    verification_mode: z.enum(["verified", "reference"]).default("reference"),
    observed_date: z.string().trim().max(40).optional(),
    note: z.string().trim().max(400).default("")
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !isSafeHttpUrl(parsed.data.source_url)) {
    res.status(400).json({ error: "Provide a valid price type, source name, and official HTTP/HTTPS source URL." });
    return;
  }
  const d = parsed.data;
  const now = d.observed_date && !Number.isNaN(Date.parse(d.observed_date)) ? new Date(d.observed_date).toISOString() : (/* @__PURE__ */ new Date()).toISOString();
  const hasAmount = d.mrp_inr !== null && d.mrp_inr !== void 0 || d.selling_price_inr !== null && d.selling_price_inr !== void 0 || d.nppa_ceiling_inr !== null && d.nppa_ceiling_inr !== void 0;
  const isVerified = d.verification_mode === "verified" && hasAmount;
  const noteText = isVerified ? d.note || "Verified price record entered by administrator." : `Unverified reference \u2014 verify on pack. ${d.note || ""}`.trim();
  const discount = isVerified && d.mrp_inr && d.selling_price_inr && d.mrp_inr > d.selling_price_inr ? Number(((d.mrp_inr - d.selling_price_inr) / d.mrp_inr * 100).toFixed(1)) : null;
  const insertResult = db.prepare(`
    INSERT INTO medicine_prices (
      medicine_id, price_type, pharmacy_provider_id, mrp_inr, selling_price_inr, nppa_ceiling_inr,
      pack_size, discount_percent, availability_status, product_url, source_name, source_url, retrieved_at, is_live_verified, note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    medId,
    d.price_type,
    d.pharmacy_provider_id || null,
    d.mrp_inr ?? null,
    d.selling_price_inr ?? null,
    d.nppa_ceiling_inr ?? null,
    d.pack_size || null,
    discount,
    d.availability_status,
    d.product_url && isSafeHttpUrl(d.product_url) ? d.product_url : null,
    d.source_name,
    d.source_url,
    now,
    isVerified ? 1 : 0,
    noteText
  );
  db.prepare("INSERT INTO admin_notifications (type, title, message, related_id, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)").run(
    isVerified ? "Price Verified" : "Reference Price Added",
    `Price entry added for medicine #${medId}`,
    `${d.price_type} (${isVerified ? "verified" : "unverified reference"}) recorded from ${d.source_name}.`,
    String(medId),
    now
  );
  recordAuditLog(req.user.email, "PRICE_RECORD_ADD", "medicine", medId, {
    price_type: d.price_type,
    source_name: d.source_name,
    verification_mode: isVerified ? "verified" : "reference"
  });
  res.status(201).json({
    added: true,
    id: Number(insertResult.lastInsertRowid),
    is_live_verified: isVerified,
    retrieved_at: now
  });
});
app.get("/api/admin/duplicates", requireAdmin, (_req, res) => {
  const meds = db.prepare("SELECT id, slug, name, generic_name, active_ingredients, strength, available_forms, brand_name FROM medicines").all();
  const groups = {};
  for (const m of meds) {
    const key = normalizeIngredientKey(m.active_ingredients || m.generic_name) || m.name.toLowerCase();
    if (!groups[key]) groups[key] = [];
    groups[key].push(m);
  }
  const flagged = Object.entries(groups).filter(([, arr]) => arr.length > 1).map(([ingredient_key, medicines]) => ({ ingredient_key, medicines }));
  res.json({ duplicates: flagged });
});
app.get("/api/admin/discovery", requireAdmin, (_req, res) => {
  const queue = db.prepare("SELECT * FROM discovery_queue ORDER BY id DESC LIMIT 50").all();
  res.json({ queue });
});
app.post("/api/admin/discovery/run", requireAdmin, async (req, res) => {
  const result = await runDiscoveryCheck(req.user.email);
  res.json(result);
});
app.post("/api/admin/discovery/:id/approve", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const item = db.prepare("SELECT * FROM discovery_queue WHERE id = ?").get(id);
  if (!item) {
    res.status(404).json({ error: "Discovery record not found." });
    return;
  }
  if (item.status !== "pending") {
    res.status(400).json({ error: "This record has already been reviewed." });
    return;
  }
  const payload = JSON.parse(item.payload_json || "{}");
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const baseSlug = slugify(`${item.discovered_name}-${item.reference_id || id}`) || `discovered-${id}`;
  const medRes = db.prepare(`
      INSERT OR IGNORE INTO medicines (
        slug, name, brand_name, generic_name, category_slug, active_ingredients, composition,
        strength, available_forms, route, pack_size, manufacturer_name, rx_required,
        uses, benefits, mechanism_of_action, side_effects, serious_side_effects, precautions,
        contraindications, drug_interactions, food_interactions, warnings, storage, dosage_info,
        pregnancy_warning, indian_approval_status, intl_reference_status, publication_status,
        overall_verification_status, version, source_summary, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'tablets', ?, ?, ?, ?, ?, 'Verify product label', ?, 1, ?, 'See official labeling.', 'See official labeling.', ?, 'See official labeling warnings.', ?, 'See official labeling.', ?, 'Verify official label.', ?, ?, ?, ?, 'Pending Verification \u2014 International discovery record only', 'Retrieved from OpenFDA Drug Label API', 'published', 'Partially Verified', 1, ?, ?, ?)
    `).run(
    baseSlug,
    item.discovered_name,
    item.brand_name || item.discovered_name,
    item.generic_name || item.discovered_name,
    item.active_ingredients || item.generic_name || "See official label",
    item.active_ingredients || "Verify exact pack composition",
    item.strength || "Verify label",
    item.dosage_form || "Verify label",
    payload.route || "Verify label",
    item.manufacturer || null,
    payload.uses || "See official FDA/DailyMed label.",
    payload.side_effects || "See official label.",
    payload.warnings || "Verify precautions with a clinician.",
    payload.drug_interactions || "Verify drug interactions in official label.",
    payload.warnings || "See official label.",
    payload.storage || "Follow product carton storage instructions.",
    payload.dosage_info || "Consult a licensed clinician.",
    payload.pregnancy_warning || "Consult a healthcare professional.",
    `OpenFDA / DailyMed (${item.reference_id}) \u2014 Approved by ${req.user.email}`,
    now,
    now
  );
  db.prepare("UPDATE discovery_queue SET status = ?, reviewed_at = ?, reviewed_by = ?, review_note = ? WHERE id = ?").run(
    "approved",
    now,
    req.user.email,
    String(req.body?.note || "Approved for public search as international reference."),
    id
  );
  recordAuditLog(req.user.email, "DISCOVERY_APPROVE", "discovery_queue", id, {
    medicine_id: Number(medRes.lastInsertRowid),
    discovered_name: item.discovered_name
  });
  res.json({ approved: true, medicine_id: Number(medRes.lastInsertRowid) });
});
app.post("/api/admin/discovery/:id/reject", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare("UPDATE discovery_queue SET status = ?, reviewed_at = ?, reviewed_by = ?, review_note = ? WHERE id = ?").run(
    "rejected",
    now,
    req.user.email,
    String(req.body?.note || "Rejected during verification review."),
    id
  );
  recordAuditLog(req.user.email, "DISCOVERY_REJECT", "discovery_queue", id);
  res.json({ rejected: true });
});
app.post("/api/admin/notifications/:id/read", requireAdmin, (req, res) => {
  db.prepare("UPDATE admin_notifications SET is_read = 1 WHERE id = ?").run(Number(req.params.id));
  res.json({ read: true });
});
app.get("/api/admin/audit-logs", requireAdmin, (_req, res) => {
  const logs = db.prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100").all();
  res.json({ logs });
});
app.get("/api/admin/users", requireAdmin, (_req, res) => {
  const users = db.prepare("SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC").all();
  res.json({ users });
});
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path3.resolve(process.cwd(), "dist");
    if (fs3.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path3.join(distPath, "index.html"));
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`MediVision AI server listening on http://localhost:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start MediVision AI server:", err);
  process.exit(1);
});
