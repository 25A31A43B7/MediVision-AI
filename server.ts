import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import { searchCdci } from './server/cdci.js';
import { db, getConfig, initDatabase, recordAuditLog, setConfig } from './server/db.js';
import { extractMedicineFromImage, runMedicalAssistant, translateBatchToTelugu, type RagContextDoc } from './server/gemini.js';
import { getIntegrationStatuses, partitionOpenFdaByQuery, searchDailyMed, searchOpenFdaLabels, searchRxNorm } from './server/integrations.js';
import {
  attachOptionalUser,
  hashPassword,
  isSafeHttpUrl,
  rateLimit,
  requireAdmin,
  requireAuth,
  signToken,
  verifyPassword,
} from './server/security.js';
import {
  findPotentialDuplicates,
  normalizeIndianQuery,
  normalizeIngredientKey,
  recomputeOverallVerificationStatus,
  runDiscoveryCheck,
  searchMedicinesRanked,
  slugify,
  snapshotMedicineHistory,
  startBackgroundScheduler,
} from './server/services.js';

initDatabase();
startBackgroundScheduler();

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.use(express.json({ limit: '8mb' }));
app.use(attachOptionalUser);

// -------------------- HEALTH & CATALOG --------------------

app.get('/api/health', (_req, res) => {
  const medCount = (db.prepare('SELECT COUNT(*) AS c FROM medicines WHERE publication_status = ?').get('published') as { c: number }).c;
  res.json({ status: 'ok', published_medicines: medCount, server_time: new Date().toISOString() });
});

app.get('/api/categories', (_req, res) => {
  const rows = db
    .prepare(`
      SELECT c.*, COUNT(m.id) AS medicine_count
      FROM categories c
      LEFT JOIN medicines m ON m.category_slug = c.slug AND m.publication_status = 'published'
      GROUP BY c.id
      ORDER BY c.id ASC
    `)
    .all();
  res.json({ categories: rows });
});

app.get('/api/sources', (_req, res) => {
  const sources = db.prepare('SELECT * FROM medical_sources ORDER BY region ASC, id ASC').all();
  res.json({ sources });
});

app.get('/api/manufacturers', (_req, res) => {
  const manufacturers = db.prepare('SELECT * FROM manufacturers ORDER BY name ASC').all();
  res.json({ manufacturers });
});

app.get('/api/pharmacies', (_req, res) => {
  const pharmacies = db.prepare('SELECT * FROM pharmacy_providers ORDER BY id ASC').all();
  res.json({ pharmacies });
});

app.get('/api/integrations/status', (_req, res) => {
  res.json({ integrations: getIntegrationStatuses() });
});

// -------------------- AUTHENTICATION --------------------

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(128),
  preferred_language: z.enum(['en', 'te', 'hi']).optional(),
});

app.post('/api/auth/register', rateLimit(30, 60_000), (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid name, email, and password (8+ characters).' });
    return;
  }
  const email = parsed.data.email.toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  const now = new Date().toISOString();
  const prefLang = parsed.data.preferred_language || 'en';
  const result = db
    .prepare('INSERT INTO users (name, email, password_hash, role, preferred_language, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(parsed.data.name, email, hashPassword(parsed.data.password), 'user', prefLang, now);
  const userId = Number(result.lastInsertRowid);
  const token = signToken({ sub: userId, email, name: parsed.data.name, role: 'user' });
  res.status(201).json({
    token,
    user: { id: userId, name: parsed.data.name, email, role: 'user', preferred_language: prefLang, created_at: now },
  });
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

app.post('/api/auth/login', rateLimit(40, 60_000), (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }
  const email = parsed.data.email.toLowerCase();
  const user = db.prepare('SELECT id, name, email, password_hash, role, preferred_language, created_at FROM users WHERE email = ?').get(email) as
    | { id: number; name: string; email: string; password_hash: string; role: 'user' | 'admin'; preferred_language?: string; created_at: string }
    | undefined;
  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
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
      preferred_language: user.preferred_language || 'en',
      created_at: user.created_at,
    },
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const row = db
    .prepare('SELECT id, name, email, role, preferred_language, created_at FROM users WHERE id = ?')
    .get(req.user!.sub);
  if (!row) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }
  res.json({ user: row });
});

app.put('/api/user/language', requireAuth, (req, res) => {
  const schema = z.object({ language: z.enum(['en', 'te', 'hi']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Supported languages are en, te, and hi.' });
    return;
  }
  db.prepare('UPDATE users SET preferred_language = ? WHERE id = ?').run(parsed.data.language, req.user!.sub);
  res.json({ preferred_language: parsed.data.language });
});

app.get('/api/auth/admin-status', (_req, res) => {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const claimedHash = getConfig('admin_passcode_hash');
  res.json({
    env_configured: Boolean(envPasscode),
    claimed: Boolean(claimedHash),
    needs_setup: !envPasscode && !claimedHash,
  });
});

app.post('/api/auth/admin-claim', rateLimit(10, 60_000), (req, res) => {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const claimedHash = getConfig('admin_passcode_hash');
  if (envPasscode || claimedHash) {
    res.status(403).json({ error: 'Admin access has already been configured.' });
    return;
  }
  const schema = z.object({
    email: z.string().trim().email().max(120),
    name: z.string().trim().min(2).max(80).default('MediVision Admin'),
    password: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid email and admin password (8+ characters).' });
    return;
  }
  const passHash = hashPassword(parsed.data.password);
  setConfig('admin_passcode_hash', passHash);

  const email = parsed.data.email.toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  let adminId: number;
  if (existing) {
    db.prepare('UPDATE users SET role = ?, password_hash = ?, name = ? WHERE id = ?').run(
      'admin',
      passHash,
      parsed.data.name,
      existing.id
    );
    adminId = existing.id;
  } else {
    const inserted = db
      .prepare('INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(parsed.data.name, email, passHash, 'admin', new Date().toISOString());
    adminId = Number(inserted.lastInsertRowid);
  }
  recordAuditLog(email, 'ADMIN_INITIAL_CLAIM', 'admin', adminId);
  const token = signToken({ sub: adminId, email, name: parsed.data.name, role: 'admin' });
  res.status(201).json({
    token,
    user: { id: adminId, name: parsed.data.name, email, role: 'admin' },
  });
});

app.post('/api/auth/admin-login', rateLimit(20, 60_000), (req, res) => {
  const schema = z.object({
    passcode: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter the administrator password.' });
    return;
  }

  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const claimedHash = getConfig('admin_passcode_hash');

  let ok = false;
  if (envPasscode) {
    ok = parsed.data.passcode === envPasscode;
  } else if (claimedHash) {
    ok = verifyPassword(parsed.data.passcode, claimedHash);
  } else {
    res.status(409).json({ error: 'Admin password has not been set up yet.' });
    return;
  }

  if (!ok) {
    res.status(401).json({ error: 'Incorrect administrator password.' });
    return;
  }

  let adminUser = db.prepare('SELECT id, name, email, role FROM users WHERE role = ? ORDER BY id ASC LIMIT 1').get('admin') as
    | { id: number; name: string; email: string; role: 'admin' }
    | undefined;
  if (!adminUser) {
    const email = 'admin@medivision.local';
    const inserted = db
      .prepare('INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('MediVision Administrator', email, hashPassword(parsed.data.passcode), 'admin', new Date().toISOString());
    adminUser = { id: Number(inserted.lastInsertRowid), name: 'MediVision Administrator', email, role: 'admin' };
  }

  const token = signToken({ sub: adminUser.id, email: adminUser.email, name: adminUser.name, role: 'admin' });
  res.json({ token, user: adminUser });
});

// -------------------- MEDICINES SEARCH & DETAILS --------------------

function parseMedicineRow(row: any) {
  if (!row) return null;
  let faqs = [];
  let adme = {};
  try {
    faqs = JSON.parse(row.faqs_json || '[]');
  } catch {
    faqs = [];
  }
  try {
    adme = JSON.parse(row.adme_notes_json || '{}');
  } catch {
    adme = {};
  }
  return {
    ...row,
    rx_required: Boolean(row.rx_required),
    faqs,
    adme_notes: adme,
  };
}

// The Indian identity catalog is separate from clinical records and user data.
app.get('/api/indian-catalog', rateLimit(60, 60_000), (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2 || q.length > 120) {
    res.status(400).json({ error: 'Enter 2–120 characters.' });
    return;
  }
  // Do not expose the India-restricted dataset on a globally accessible deployment
  // until the operator has implemented appropriate access and licensing controls.
  if (process.env.CDCI_INDIA_ACCESS_CONFIRMED !== 'true') {
    res.json({ status: 'unavailable', source_url: 'https://www.nrces.in/services/national-releases', release: null, items: [], has_more: false });
    return;
  }
  res.json(searchCdci(q));
});

app.get('/api/medicines/autocomplete', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ suggestions: [] });
    return;
  }
  const allRows = db
    .prepare(`
      SELECT id, slug, name, generic_name, brand_name, active_ingredients, composition, strength, manufacturer_name, category_slug, overall_verification_status
      FROM medicines
      WHERE publication_status = 'published'
    `)
    .all();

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
    match_type: r.match_type,
  }));
  res.json({ suggestions: combined });
});

app.get('/api/medicines', (req, res) => {
  const q = String(req.query.q || '').trim();
  const category = String(req.query.category || '').trim();
  const rx = String(req.query.rx || '').trim();
  const status = String(req.query.verification || '').trim();
  const sort = String(req.query.sort || 'name_asc').trim();

  const clauses: string[] = ["publication_status = 'published'"];
  const params: Array<string | number> = [];

  if (category && category !== 'all') {
    clauses.push('category_slug = ?');
    params.push(category);
  }
  if (rx === 'rx') {
    clauses.push('rx_required = 1');
  } else if (rx === 'otc') {
    clauses.push('rx_required = 0');
  }
  if (status && status !== 'all') {
    clauses.push('overall_verification_status = ?');
    params.push(status);
  }

  let orderSql = 'name ASC';
  if (sort === 'updated_desc') orderSql = 'updated_at DESC';
  else if (sort === 'name_desc') orderSql = 'name DESC';
  else if (sort === 'verified_first') {
    orderSql = "CASE overall_verification_status WHEN 'Verified' THEN 0 WHEN 'Partially Verified' THEN 1 WHEN 'Pending Verification' THEN 2 ELSE 3 END, name ASC";
  }

  const sql = `SELECT * FROM medicines WHERE ${clauses.join(' AND ')} ORDER BY ${orderSql}${q ? '' : ' LIMIT 250'}`;
  const allRows = db.prepare(sql).all(...params).map(parseMedicineRow);

  if (!q) {
    res.json({
      medicines: allRows,
      exact_matches: allRows,
      possible_matches: [],
      suggestions: [],
      total: allRows.length,
    });
    return;
  }

  const ranked = searchMedicinesRanked(allRows, q);
  const attachMeta = (r: { row: any; match_type: string; match_reason: string; score: number }) => ({
    ...r.row,
    match_type: r.match_type,
    match_reason: r.match_reason,
    match_score: r.score,
  });

  const exactMatches = ranked.exact_matches.map(attachMeta);
  const possibleMatches = ranked.possible_matches.map(attachMeta);
  const combined = [...exactMatches, ...possibleMatches];

  db.prepare('INSERT INTO search_history (user_id, query, filters_json, results_count, created_at) VALUES (?, ?, ?, ?, ?)').run(
    req.user?.sub ?? null,
    q,
    JSON.stringify({ category, rx, status, sort }),
    combined.length,
    new Date().toISOString()
  );

  res.json({
    medicines: combined,
    exact_matches: exactMatches,
    possible_matches: possibleMatches,
    suggestions: ranked.suggestions,
    normalization: ranked.normalization,
    total: combined.length,
  });
});

app.get('/api/medicines/:slugOrId', (req, res) => {
  const key = req.params.slugOrId;
  const row = /^\d+$/.test(key)
    ? db.prepare('SELECT * FROM medicines WHERE id = ?').get(Number(key))
    : db.prepare('SELECT * FROM medicines WHERE slug = ?').get(key);

  if (!row) {
    res.status(404).json({ error: 'No verified medicine information is currently available for this search.' });
    return;
  }
  const med = parseMedicineRow(row);
  if (med.publication_status !== 'published' && req.user?.role !== 'admin') {
    res.status(404).json({ error: 'This medicine record is pending administrative verification.' });
    return;
  }

  const verifications = db
    .prepare('SELECT * FROM field_verifications WHERE medicine_id = ? ORDER BY field_name ASC')
    .all(med.id);
  const prices = db
    .prepare(`
      SELECT mp.*, pp.name AS pharmacy_name, pp.website_url AS pharmacy_website,
             pp.search_url_template, pp.integration_status AS pharmacy_integration_status
      FROM medicine_prices mp
      LEFT JOIN pharmacy_providers pp ON pp.id = mp.pharmacy_provider_id
      WHERE mp.medicine_id = ?
      ORDER BY mp.is_live_verified DESC, mp.id ASC
    `)
    .all(med.id);
  const pharmacies = db.prepare('SELECT * FROM pharmacy_providers ORDER BY id ASC').all() as Array<{
    id: number;
    name: string;
    website_url: string;
    search_url_template: string;
    integration_status: string;
    requires_prescription_notice: number;
    notes: string;
  }>;

  const queryTerm = encodeURIComponent(`${med.generic_name} ${med.strength}`);
  const buyLinks = pharmacies.map((p) => {
    const matchedPrice = (prices as Array<any>).find((pr) => pr.pharmacy_provider_id === p.id);
    const hasVerifiedDeepUrl = Boolean(matchedPrice?.product_url && isSafeHttpUrl(matchedPrice.product_url));
    const url = hasVerifiedDeepUrl
      ? matchedPrice.product_url
      : p.search_url_template.includes('{query}')
      ? p.search_url_template.replace('{query}', queryTerm)
      : p.search_url_template;
    return {
      pharmacy_id: p.id,
      pharmacy_name: p.name,
      integration_status: p.integration_status,
      is_verified_product_link: hasVerifiedDeepUrl,
      listing_label: hasVerifiedDeepUrl ? 'Verified Product Listing' : 'Official Pharmacy Search Portal',
      url,
      price_inr: matchedPrice?.is_live_verified ? matchedPrice.selling_price_inr : null,
      mrp_inr: matchedPrice?.is_live_verified ? matchedPrice.mrp_inr : null,
      availability_status: matchedPrice?.availability_status || 'Price Not Available',
      requires_prescription: Boolean(med.rx_required),
      note: matchedPrice?.note || p.notes,
    };
  });

  const equivalents = findPotentialDuplicates({
    id: med.id,
    name: med.name,
    generic_name: med.generic_name,
    active_ingredients: med.active_ingredients,
    strength: med.strength,
    dosage_form: med.available_forms,
  });

  const isSaved = req.user
    ? Boolean(
        db
          .prepare('SELECT id FROM saved_medicines WHERE user_id = ? AND medicine_id = ?')
          .get(req.user.sub, med.id)
      )
    : false;

  const history = db
    .prepare('SELECT id, version, changed_by, change_reason, created_at FROM medicine_history WHERE medicine_id = ? ORDER BY version DESC LIMIT 10')
    .all(med.id);

  res.json({
    medicine: med,
    field_verifications: verifications,
    prices,
    buy_links: buyLinks,
    equivalents,
    is_saved: isSaved,
    version_history: history,
  });
});

// Live external lookup from OpenFDA + RxNorm + DailyMed with non-destructive salt-clue fallback
// (never fabricates Indian approval, equivalence, or INR prices)
app.get('/api/live-lookup', rateLimit(30, 60_000), async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q || q.length < 2) {
    res.status(400).json({ error: 'Enter at least 2 characters to search live public references.' });
    return;
  }
  const normalization = normalizeIndianQuery(q);
  const retrievedAt = new Date().toISOString();

  // First try the user's exact query in parallel across all 3 live public APIs
  let [openfda, rxnorm, dailymed] = await Promise.all([
    searchOpenFdaLabels(q, 8),
    searchRxNorm(q),
    searchDailyMed(q, 5),
  ]);

  let fallbackUsedTerm: string | null = null;
  let openfdaNoteType: 'fallback_term' | 'not_found_india' | null =
    openfda.items.length === 0 && !openfda.error && openfda.note ? 'not_found_india' : openfda.note ? 'fallback_term' : null;

  // Non-destructive fallback: if exact query returned zero hits across OpenFDA/DailyMed,
  // try suffix-stripped base query first, then conservative salt clue (explicitly labeled as unverified salt reference).
  const candidateFallbacks = [
    normalization.base_query.toLowerCase() !== q.toLowerCase() ? normalization.base_query : null,
    ...normalization.salt_clues,
  ].filter((t): t is string => Boolean(t && t.length >= 4 && t.toLowerCase() !== q.toLowerCase()));

  if (openfda.items.length === 0 && dailymed.items.length === 0 && candidateFallbacks.length > 0) {
    for (const term of candidateFallbacks.slice(0, 2)) {
      const [fbFda, fbRx, fbDm] = await Promise.all([
        searchOpenFdaLabels(term, 6),
        rxnorm.items.length === 0 ? searchRxNorm(term) : Promise.resolve(rxnorm),
        searchDailyMed(term, 4),
      ]);
      if (fbFda.items.length > 0 || fbDm.items.length > 0) {
        fallbackUsedTerm = term;
        openfda = {
          ...fbFda,
          note: `No exact US FDA label matched "${q}". Showing unverified international reference for "${term}" — verify strip composition.`,
        };
        openfdaNoteType = 'fallback_term';
        if (rxnorm.items.length === 0) rxnorm = fbRx;
        dailymed = fbDm;
        break;
      }
    }
  }

  const partitionedOpenFda = partitionOpenFdaByQuery(openfda.items, q);

  const officialPortals = [
    {
      id: 'abdm',
      name: 'ABDM Drug Registry (India)',
      url: 'https://drugregistry.abdm.gov.in/',
      note: 'Official National Health Authority drug registry portal (sandbox credentials required for live API).',
      retrieved_at: retrievedAt,
    },
    {
      id: 'cdsco',
      name: 'CDSCO Regulatory Portal',
      url: 'https://cdsco.gov.in/',
      note: 'Verify Indian regulatory approval status directly on the Central Drugs Standard Control Organisation portal.',
      retrieved_at: retrievedAt,
    },
    {
      id: 'nppa',
      name: 'NPPA Pharma Sahi Daam',
      url: 'https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine',
      note: 'Official Indian ceiling price verification portal — live price unavailable inside app.',
      retrieved_at: retrievedAt,
    },
    {
      id: 'janaushadhi',
      name: 'PMBI Jan Aushadhi',
      url: 'https://janaushadhi.gov.in/',
      note: 'Check official affordable generic medicine MRP directly on the Government of India portal.',
      retrieved_at: retrievedAt,
    },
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
      formulation_filter_applied: partitionedOpenFda.formulation_filter_applied,
    },
    rxnorm,
    dailymed,
    official_portals: officialPortals,
    disclaimer:
      'Live results above are retrieved from US FDA (OpenFDA), NLM RxNorm, and NLM DailyMed public APIs for international reference only. They do not confirm Indian CDSCO regulatory approval or INR pricing.',
  });
});

// Price & alternative comparison endpoint
app.get('/api/compare', (req, res) => {
  const q = String(req.query.q || '').trim();
  const baseRows = db
    .prepare("SELECT id, slug, name, brand_name, generic_name, active_ingredients, composition, strength, available_forms, manufacturer_name, rx_required, overall_verification_status, pack_size FROM medicines WHERE publication_status = 'published' ORDER BY name ASC")
    .all() as Array<any>;

  const filtered = q
    ? baseRows.filter(
        (r) =>
          r.name.toLowerCase().includes(q.toLowerCase()) ||
          r.generic_name.toLowerCase().includes(q.toLowerCase()) ||
          r.active_ingredients.toLowerCase().includes(q.toLowerCase())
      )
    : baseRows;

  const grouped = filtered.map((med) => {
    const prices = db
      .prepare('SELECT id, price_type, mrp_inr, selling_price_inr, nppa_ceiling_inr, pack_size, price_per_unit_inr, discount_percent, availability_status, source_name, source_url, is_live_verified, note, retrieved_at FROM medicine_prices WHERE medicine_id = ? ORDER BY is_live_verified DESC, retrieved_at DESC, id DESC')
      .all(med.id);
    const rawGeneric = String(med.generic_name || med.name || '').trim();
    const rawStrength = String(med.strength || '').trim();
    const searchQuery =
      rawStrength && !rawGeneric.toLowerCase().includes(rawStrength.toLowerCase()) && !/\b\d+\s*(mg|mcg|g|ml|iu)\b/i.test(rawGeneric)
        ? `${rawGeneric} ${rawStrength}`
        : rawGeneric;
    const searchTerm = encodeURIComponent(searchQuery);
    const portal_links = [
      { id: 'nppa', label: 'NPPA Pharma Sahi Daam', url: 'https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine', official: true },
      { id: 'janaushadhi', label: 'PMBI Jan Aushadhi', url: 'https://janaushadhi.gov.in/', official: true },
      { id: '1mg', label: 'Tata 1mg', url: `https://www.1mg.com/search/all?name=${searchTerm}`, official: false },
      { id: 'apollo', label: 'Apollo Pharmacy', url: `https://www.apollopharmacy.in/search-medicines/${searchTerm}`, official: false },
      { id: 'pharmeasy', label: 'PharmEasy', url: `https://pharmeasy.in/search/all?name=${searchTerm}`, official: false },
      { id: 'netmeds', label: 'Netmeds', url: `https://www.netmeds.com/catalogsearch/result/${searchTerm}/all`, official: false },
    ];
    return {
      ...med,
      rx_required: Boolean(med.rx_required),
      ingredient_key: normalizeIngredientKey(med.active_ingredients),
      prices,
      portal_links,
    };
  });

  res.json({ items: grouped });
});

// -------------------- CACHED TELUGU TRANSLATION --------------------

const translateSchema = z.object({
  lang: z.enum(['te']),
  items: z
    .array(
      z.object({
        key: z.string().min(1).max(160),
        text: z.string().trim().min(1).max(2500),
      })
    )
    .min(1)
    .max(30),
});

function makeTranslationCacheKey(lang: string, text: string): string {
  return crypto.createHash('sha256').update(`${lang}:v1:${text.trim()}`).digest('hex');
}

app.post('/api/translate', rateLimit(60, 60_000), async (req, res) => {
  const parsed = translateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid translation payload.' });
    return;
  }

  const { lang, items } = parsed.data;
  const selectCache = db.prepare('SELECT translated_text FROM translation_cache WHERE cache_key = ?');
  const upsertCache = db.prepare(`
    INSERT INTO translation_cache (cache_key, lang, source_text, translated_text, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET translated_text = excluded.translated_text, created_at = excluded.created_at
  `);

  const translations: Record<string, string> = {};
  const misses: Array<{ key: string; text: string; cacheKey: string }> = [];
  const seenTextHash = new Map<string, string[]>();
  let cachedCount = 0;

  for (const item of items) {
    const cleanText = item.text.trim();
    // Already Telugu script — keep as-is without calling the LLM
    if (/[\u0C00-\u0C7F]/.test(cleanText) && !/[a-zA-Z]{5,}/.test(cleanText)) {
      translations[item.key] = cleanText;
      cachedCount++;
      continue;
    }
    const cacheKey = makeTranslationCacheKey(lang, cleanText);
    const cached = selectCache.get(cacheKey) as { translated_text: string } | undefined;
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
  let errorMsg: string | null = null;
  const fallbackKeys: string[] = [];

  if (misses.length > 0) {
    // Process in chunks of 12 to keep LLM latency snappy and reliable
    for (let i = 0; i < misses.length; i += 12) {
      const chunk = misses.slice(i, i + 12);
      const { translations: batchOut, error } = await translateBatchToTelugu(
        chunk.map((c) => ({ key: c.key, text: c.text }))
      );
      if (error && !errorMsg) errorMsg = error;
      const now = new Date().toISOString();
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
    error: errorMsg,
  });
});

// -------------------- USER FEATURES --------------------

app.get('/api/user/dashboard', requireAuth, (req, res) => {
  const userId = req.user!.sub;
  const saved = db
    .prepare(`
      SELECT m.id, m.slug, m.name, m.generic_name, m.strength, m.category_slug, m.overall_verification_status, sm.created_at AS saved_at
      FROM saved_medicines sm
      JOIN medicines m ON m.id = sm.medicine_id
      WHERE sm.user_id = ?
      ORDER BY sm.created_at DESC
    `)
    .all(userId);
  const searches = db
    .prepare('SELECT id, query, results_count, created_at FROM search_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 15')
    .all(userId);
  const scans = db
    .prepare('SELECT id, extracted_name, generic_name, strength, confidence, matched_medicine_id, created_at FROM scanner_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 10')
    .all(userId);
  const chats = db
    .prepare('SELECT id, title, updated_at FROM chat_conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 10')
    .all(userId);
  res.json({ saved, searches, scans, chats });
});

app.get('/api/user/saved', requireAuth, (req, res) => {
  const rows = db
    .prepare(`
      SELECT m.*, sm.created_at AS saved_at
      FROM saved_medicines sm
      JOIN medicines m ON m.id = sm.medicine_id
      WHERE sm.user_id = ?
      ORDER BY sm.created_at DESC
    `)
    .all(req.user!.sub)
    .map(parseMedicineRow);
  res.json({ saved: rows });
});

app.post('/api/user/saved/:medicineId', requireAuth, (req, res) => {
  const medId = Number(req.params.medicineId);
  if (!Number.isInteger(medId) || medId <= 0) {
    res.status(400).json({ error: 'Invalid medicine ID.' });
    return;
  }
  const exists = db.prepare('SELECT id FROM medicines WHERE id = ?').get(medId);
  if (!exists) {
    res.status(404).json({ error: 'Medicine not found.' });
    return;
  }
  db.prepare('INSERT OR IGNORE INTO saved_medicines (user_id, medicine_id, created_at) VALUES (?, ?, ?)').run(
    req.user!.sub,
    medId,
    new Date().toISOString()
  );
  res.json({ saved: true });
});

app.delete('/api/user/saved/:medicineId', requireAuth, (req, res) => {
  const medId = Number(req.params.medicineId);
  db.prepare('DELETE FROM saved_medicines WHERE user_id = ? AND medicine_id = ?').run(req.user!.sub, medId);
  res.json({ saved: false });
});

// -------------------- CHATBOT (RAG + GEMINI) --------------------

app.get('/api/chat/conversations', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT id, title, created_at, updated_at FROM chat_conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20')
    .all(req.user!.sub);
  res.json({ conversations: rows });
});

app.get('/api/chat/conversations/:id', requireAuth, (req, res) => {
  const convId = Number(req.params.id);
  const conv = db
    .prepare('SELECT * FROM chat_conversations WHERE id = ? AND user_id = ?')
    .get(convId, req.user!.sub);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const messages = (db
    .prepare('SELECT id, role, content, citations_json, disclaimer_flag, created_at FROM chat_messages WHERE conversation_id = ? ORDER BY id ASC')
    .all(convId) as Array<any>).map((m) => ({
    ...m,
    citations: JSON.parse(m.citations_json || '[]'),
  }));
  res.json({ conversation: conv, messages });
});

app.delete('/api/chat/conversations/:id', requireAuth, (req, res) => {
  const convId = Number(req.params.id);
  db.prepare('DELETE FROM chat_conversations WHERE id = ? AND user_id = ?').run(convId, req.user!.sub);
  res.json({ deleted: true });
});

const chatSchema = z.object({
  message: z.string().trim().min(1).max(1500),
  language: z.enum(['en', 'te', 'hi']).default('en'),
  conversation_id: z.number().int().positive().nullable().optional(),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(1500) }))
    .max(12)
    .optional(),
});

app.post('/api/chat', rateLimit(30, 60_000), async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a question (up to 1500 characters).' });
    return;
  }
  const { message, language, conversation_id, history } = parsed.data;

  const allPublished = db
    .prepare("SELECT * FROM medicines WHERE publication_status = 'published'")
    .all() as Array<any>;

  // Use our fuzzy + Indian synonym ranked matcher so queries like "Acested plus" or typos match relevant monographs
  const rankedLocal = searchMedicinesRanked(allPublished, message);
  const matchedEntries = [...rankedLocal.exact_matches, ...rankedLocal.possible_matches].slice(0, 4);

  const docs: RagContextDoc[] = matchedEntries.map((entry) => {
    const m = entry.row;
    const verif = db
      .prepare("SELECT source_organization, source_title, source_url FROM field_verifications WHERE medicine_id = ? AND field_name = 'uses' LIMIT 1")
      .get(m.id) as { source_organization: string; source_title: string; source_url: string } | undefined;
    return {
      medicine_name: `${m.name} [${entry.match_type}]`,
      generic_name: m.generic_name,
      strength: m.strength,
      verification_status: m.overall_verification_status,
      indian_approval_status: m.indian_approval_status,
      source_url: verif?.source_url || 'https://open.fda.gov/apis/drug/label/',
      source_label: verif ? `${verif.source_organization} — ${verif.source_title}` : 'MediVision Verified Reference',
      excerpt: `Match note: ${entry.match_reason} | Uses: ${m.uses} | Mechanism: ${m.mechanism_of_action} | Common side effects: ${m.side_effects} | Serious side effects: ${m.serious_side_effects} | Precautions: ${m.precautions} | Contraindications: ${m.contraindications} | Drug interactions: ${m.drug_interactions} | Food interactions: ${m.food_interactions} | Storage: ${m.storage} | Dosage guidance: ${m.dosage_info} | Pricing: Live Indian pricing is currently unavailable; verify on NPPA / Jan Aushadhi / official pharmacies.`,
    };
  });

  // Live fallback from OpenFDA + RxNorm when fewer than 2 local monographs matched (fast 4.5s guard)
  if (docs.length < 2) {
    const candidateQuery = message
      .replace(/[^a-zA-Z0-9\s\-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !/^(what|when|does|with|about|tell|have|that|this|from|take|medicine|tablets|side|effects|uses|price|india|safe|please|give|info|information|explain|how|should|will|good|for)$/i.test(w))
      .slice(0, 3)
      .join(' ');
    if (candidateQuery.length >= 4) {
      try {
        const livePromise = Promise.all([searchOpenFdaLabels(candidateQuery, 2), searchRxNorm(candidateQuery)]);
        const [fdaRes, rxRes] = await Promise.race([
          livePromise,
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('live_skip')), 4500)),
        ]);
        for (const item of fdaRes.items.slice(0, 2)) {
          docs.push({
            medicine_name: `${item.brand_name} (OpenFDA International Label)`,
            generic_name: item.generic_name,
            strength: item.dosage_form,
            verification_status: 'Live US FDA Label Reference',
            indian_approval_status: 'International US FDA reference — verify Indian CDSCO status separately',
            source_url: item.source_url,
            source_label: `US FDA / DailyMed — ${item.brand_name}`,
            excerpt: `Active ingredients: ${item.active_ingredients} | Uses: ${item.uses} | Side effects: ${item.side_effects} | Warnings: ${item.warnings} | Interactions: ${item.drug_interactions} | Storage: ${item.storage}`,
          });
        }
        if (fdaRes.items.length === 0 && rxRes.items.length > 0) {
          const topRx = rxRes.items[0];
          docs.push({
            medicine_name: topRx.name,
            generic_name: topRx.name,
            strength: `RxCUI ${topRx.rxcui}`,
            verification_status: 'NLM RxNorm Concept',
            indian_approval_status: 'International terminology concept only — verify local Indian brand label',
            source_url: topRx.source_url,
            source_label: 'NLM RxNorm API',
            excerpt: `Recognized drug concept: ${topRx.name} (${topRx.tty}). Clinical monograph details not included in RxNorm summary; verify with a doctor or pharmacist.`,
          });
        }
      } catch {
        // Live lookup timed out or unavailable; proceed smoothly with available docs
      }
    }
  }

  // Also include official Indian safety/pricing/regulatory references
  const lower = message.toLowerCase();
  const wantsPriceOrPortal = /price|cost|mrp|buy|nppa|jan aushadhi|cheap|generic|cdsco|abdm|approval|verify|official|ధర|ధరలు|రేటు|ఎంత|కొనాలి|అధికారిక|అనుమతి|తనిఖీ|कीमत|दाम|खरीद/.test(lower);
  if (wantsPriceOrPortal || docs.length === 0) {
    docs.push(
      {
        medicine_name: 'CDSCO India',
        generic_name: 'Central Drugs Standard Control Organisation',
        strength: 'Official Portal',
        verification_status: 'Official Government Source',
        indian_approval_status: 'Official Indian Drug Regulator',
        source_url: 'https://cdsco.gov.in/',
        source_label: 'CDSCO India Official Portal',
        excerpt: 'Check Indian regulatory approval status directly on the official CDSCO portal (https://cdsco.gov.in/).',
      },
      {
        medicine_name: 'NPPA Pharma Sahi Daam',
        generic_name: 'National Pharmaceutical Pricing Authority',
        strength: 'Official Portal',
        verification_status: 'Official Government Source',
        indian_approval_status: 'Official Government of India Price Portal',
        source_url: 'https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine',
        source_label: 'NPPA Pharma Sahi Daam Portal',
        excerpt: 'MediVision AI never invents live medicine prices or discounts. Official ceiling prices can be checked at NPPA Pharma Sahi Daam (https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine).',
      },
      {
        medicine_name: 'PMBI Jan Aushadhi',
        generic_name: 'Government Generic Portfolio',
        strength: 'Official Portal',
        verification_status: 'Official Government Source',
        indian_approval_status: 'Government of India PMBI',
        source_url: 'https://janaushadhi.gov.in/',
        source_label: 'PMBI Jan Aushadhi Official Portal',
        excerpt: 'Check government-backed affordable generic medicine availability and published MRP directly at https://janaushadhi.gov.in/.',
      },
      {
        medicine_name: 'ABDM Drug Registry',
        generic_name: 'Ayushman Bharat Digital Mission',
        strength: 'Official Portal',
        verification_status: 'Official Government Source',
        indian_approval_status: 'National Health Authority India',
        source_url: 'https://drugregistry.abdm.gov.in/',
        source_label: 'ABDM Drug Registry Portal',
        excerpt: 'Official National Health Authority drug registry portal (https://drugregistry.abdm.gov.in/).',
      }
    );
  }
  if (/adverse|report|reaction|pvpi|ipc/.test(lower)) {
    docs.push({
      medicine_name: 'PvPI Adverse Drug Reaction Reporting',
      generic_name: 'IPC / PvPI',
      strength: 'Official Portal',
      verification_status: 'Official Government Source',
      indian_approval_status: 'Pharmacovigilance Programme of India',
      source_url: 'https://www.ipc.gov.in/PvPI/adr.html',
      source_label: 'Indian Pharmacopoeia Commission — PvPI',
      excerpt: 'Suspected adverse drug reactions in India can be reported through the official Pharmacovigilance Programme of India (PvPI) portal.',
    });
  }

  try {
    const output = await runMedicalAssistant(message, language, history || [], docs);

    let activeConvId = conversation_id || null;
    if (req.user) {
      const now = new Date().toISOString();
      if (activeConvId) {
        const owns = db
          .prepare('SELECT id FROM chat_conversations WHERE id = ? AND user_id = ?')
          .get(activeConvId, req.user.sub);
        if (!owns) activeConvId = null;
      }
      if (!activeConvId) {
        const title = message.slice(0, 60);
        const ins = db
          .prepare('INSERT INTO chat_conversations (user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
          .run(req.user.sub, title, now, now);
        activeConvId = Number(ins.lastInsertRowid);
      } else {
        db.prepare('UPDATE chat_conversations SET updated_at = ? WHERE id = ?').run(now, activeConvId);
      }
      db.prepare('INSERT INTO chat_messages (conversation_id, role, content, citations_json, disclaimer_flag, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        activeConvId,
        'user',
        message,
        '[]',
        0,
        now
      );
      db.prepare('INSERT INTO chat_messages (conversation_id, role, content, citations_json, disclaimer_flag, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        activeConvId,
        'assistant',
        output.answer,
        JSON.stringify(output.citations),
        output.is_emergency ? 1 : 0,
        now
      );
    }

    res.json({ ...output, conversation_id: activeConvId, matched_sources: docs.length });
  } catch (err: any) {
    res.status(502).json({
      error: err?.message || 'MediVision AI Assistant is temporarily unavailable. Please try again in a moment.',
      retryable: true,
    });
  }
});

// -------------------- MEDICINE SCANNER (OCR) --------------------

const scanSchema = z.object({
  image_base64: z.string().min(50).max(7_000_000),
  mime_type: z.enum(['image/jpeg', 'image/png', 'image/webp']),
});

app.post('/api/scanner/extract', rateLimit(20, 60_000), async (req, res) => {
  const parsed = scanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please upload a valid JPEG, PNG, or WebP photograph (under 5 MB).' });
    return;
  }

  try {
    const extraction = await extractMedicineFromImage(parsed.data.image_base64, parsed.data.mime_type);
    const searchTerm = (extraction.extracted_name || extraction.generic_name || extraction.brand_name || '').trim();
    const matches = searchTerm
      ? findPotentialDuplicates({
          name: searchTerm,
          generic_name: extraction.generic_name || searchTerm,
          active_ingredients: extraction.active_ingredients || searchTerm,
          strength: extraction.strength || undefined,
        })
      : [];

    if (req.user) {
      db.prepare(`
        INSERT INTO scanner_history (user_id, extracted_name, generic_name, strength, confidence, matched_medicine_id, raw_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        req.user.sub,
        searchTerm || 'Unreadable label',
        extraction.generic_name || null,
        extraction.strength || null,
        extraction.confidence,
        matches[0]?.medicine_id ?? null,
        JSON.stringify(extraction),
        new Date().toISOString()
      );
    }

    res.json({
      extraction,
      database_matches: matches,
      safety_notice:
        'Image recognition cannot verify whether a medicine is authentic, un-counterfeited, un-expired, or safe for you to take. Always verify the physical label with a licensed pharmacist.',
    });
  } catch (err: any) {
    res.status(502).json({
      error: err?.message || 'Medicine label extraction failed. Please ensure the image is clear and try again.',
    });
  }
});

// -------------------- CONTACT / HELP --------------------

app.post('/api/contact', rateLimit(10, 60_000), (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(120),
    subject: z.string().trim().min(3).max(140),
    message: z.string().trim().min(10).max(2000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all fields (message must be at least 10 characters).' });
    return;
  }
  db.prepare('INSERT INTO contact_messages (name, email, subject, message, created_at) VALUES (?, ?, ?, ?, ?)').run(
    parsed.data.name,
    parsed.data.email,
    parsed.data.subject,
    parsed.data.message,
    new Date().toISOString()
  );
  res.status(201).json({ received: true, message: 'Thank you. Your inquiry has been logged in our system.' });
});

// -------------------- ADMIN VERIFICATION & DISCOVERY --------------------

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const totalMeds = (db.prepare('SELECT COUNT(*) AS c FROM medicines').get() as { c: number }).c;
  const verifiedMeds = (db.prepare("SELECT COUNT(*) AS c FROM medicines WHERE overall_verification_status = 'Verified'").get() as { c: number }).c;
  const pendingQueue = (db.prepare("SELECT COUNT(*) AS c FROM discovery_queue WHERE status = 'pending'").get() as { c: number }).c;
  const unreadNotifs = (db.prepare('SELECT COUNT(*) AS c FROM admin_notifications WHERE is_read = 0').get() as { c: number }).c;
  const totalUsers = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  const conflictingFields = (db.prepare("SELECT COUNT(*) AS c FROM field_verifications WHERE status = 'Conflicting Information'").get() as { c: number }).c;

  const recentRuns = db.prepare('SELECT * FROM scheduler_runs ORDER BY id DESC LIMIT 10').all();
  const notifications = db.prepare('SELECT * FROM admin_notifications ORDER BY id DESC LIMIT 20').all();

  res.json({
    metrics: {
      total_medicines: totalMeds,
      verified_medicines: verifiedMeds,
      pending_discovery: pendingQueue,
      unread_notifications: unreadNotifs,
      total_users: totalUsers,
      conflicting_fields: conflictingFields,
    },
    recent_runs: recentRuns,
    notifications,
    integrations: getIntegrationStatuses(),
  });
});

app.get('/api/admin/medicines', requireAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM medicines ORDER BY updated_at DESC').all().map(parseMedicineRow);
  res.json({ medicines: rows });
});

const adminMedicineSchema = z.object({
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
  uses: z.string().trim().min(5).max(2000),
  benefits: z.string().trim().max(1000).default('See official product reference.'),
  mechanism_of_action: z.string().trim().max(1200).default('Verify official prescribing monograph.'),
  side_effects: z.string().trim().min(2).max(1500),
  serious_side_effects: z.string().trim().max(1500).default('Consult official label for serious adverse events.'),
  precautions: z.string().trim().min(2).max(1500),
  contraindications: z.string().trim().max(1200).default('Verify official label.'),
  drug_interactions: z.string().trim().max(1500).default('Verify official label.'),
  food_interactions: z.string().trim().max(1000).default('Verify official label.'),
  warnings: z.string().trim().max(1500).default('Prescription and safety review required.'),
  storage: z.string().trim().max(500).default('Follow carton storage instructions.'),
  dosage_info: z.string().trim().max(1200).default('Educational reference only — consult a physician.'),
  pregnancy_warning: z.string().trim().max(600).default('Consult a physician before use in pregnancy or lactation.'),
  indian_approval_status: z.string().trim().min(2).max(300),
  intl_reference_status: z.string().trim().max(300).default('Verify international regulatory status.'),
  source_url: z.string().trim().url(),
  source_organization: z.string().trim().min(2).max(160),
  publication_status: z.enum(['draft', 'published']).default('draft'),
});

app.post('/api/admin/medicines', requireAdmin, (req, res) => {
  const parsed = adminMedicineSchema.safeParse(req.body);
  if (!parsed.success || !isSafeHttpUrl(parsed.data.source_url)) {
    res.status(400).json({ error: 'All required medicine fields and a valid HTTP/HTTPS source URL are required.' });
    return;
  }
  const d = parsed.data;
  const now = new Date().toISOString();
  const baseSlug = slugify(`${d.name}-${d.strength}`) || `medicine-${Date.now()}`;
  const slugExists = db.prepare('SELECT id FROM medicines WHERE slug = ?').get(baseSlug);
  const slug = slugExists ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;

  const result = db
    .prepare(`
      INSERT INTO medicines (
        slug, name, brand_name, generic_name, category_slug, active_ingredients, composition,
        strength, available_forms, route, pack_size, manufacturer_name, rx_required,
        uses, benefits, mechanism_of_action, side_effects, serious_side_effects, precautions,
        contraindications, drug_interactions, food_interactions, warnings, storage, dosage_info,
        pregnancy_warning, indian_approval_status, intl_reference_status, publication_status,
        overall_verification_status, version, source_summary, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Verification', 1, ?, ?, ?)
    `)
    .run(
      slug, d.name, d.brand_name, d.generic_name, d.category_slug, d.active_ingredients, d.composition,
      d.strength, d.available_forms, d.route, d.pack_size, d.manufacturer_name || null, d.rx_required ? 1 : 0,
      d.uses, d.benefits, d.mechanism_of_action, d.side_effects, d.serious_side_effects, d.precautions,
      d.contraindications, d.drug_interactions, d.food_interactions, d.warnings, d.storage, d.dosage_info,
      d.pregnancy_warning, d.indian_approval_status, d.intl_reference_status, d.publication_status,
      `${d.source_organization} — Entered via Admin Verification`, now, now
    );

  const medId = Number(result.lastInsertRowid);
  const trackedFields = ['name', 'generic_name', 'brand_name', 'active_ingredients', 'composition', 'strength', 'manufacturer', 'uses', 'side_effects', 'precautions', 'drug_interactions', 'dosage_info', 'prices', 'purchase_urls'];
  const insVerif = db.prepare(`
    INSERT INTO field_verifications (medicine_id, field_name, source_organization, source_title, source_url, source_type, retrieved_at, status)
    VALUES (?, ?, ?, ?, ?, 'Admin Entry', ?, 'Pending Verification')
  `);
  for (const field of trackedFields) {
    insVerif.run(medId, field, d.source_organization, `${d.name} source entry`, d.source_url, now);
  }
  recordAuditLog(req.user!.email, 'MEDICINE_CREATE', 'medicine', medId, { name: d.name, source_url: d.source_url });
  res.status(201).json({ id: medId, slug });
});

app.put('/api/admin/medicines/:id/verifications', requireAdmin, (req, res) => {
  const medId = Number(req.params.id);
  const schema = z.object({
    field_name: z.string().trim().min(1).max(60),
    status: z.enum(['Verified', 'Partially Verified', 'Pending Verification', 'Source Unavailable', 'Conflicting Information']),
    source_organization: z.string().trim().min(2).max(160),
    source_title: z.string().trim().min(2).max(200),
    source_url: z.string().trim().url(),
    reference_id: z.string().trim().max(100).nullable().optional(),
    conflict_note: z.string().trim().max(500).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !isSafeHttpUrl(parsed.data.source_url)) {
    res.status(400).json({ error: 'Provide a valid field name, status, and HTTPS/HTTP source URL.' });
    return;
  }
  const d = parsed.data;
  const now = new Date().toISOString();
  snapshotMedicineHistory(medId, req.user!.email, `Verification updated for field: ${d.field_name}`);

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

  db.prepare('UPDATE medicines SET version = version + 1, updated_at = ? WHERE id = ?').run(now, medId);
  const overall = recomputeOverallVerificationStatus(medId);
  recordAuditLog(req.user!.email, 'FIELD_VERIFICATION_UPDATE', 'medicine', medId, { field: d.field_name, status: d.status, overall });
  res.json({ overall_verification_status: overall });
});

app.post('/api/admin/medicines/:id/prices', requireAdmin, (req, res) => {
  const medId = Number(req.params.id);
  if (!Number.isInteger(medId) || medId <= 0) {
    res.status(400).json({ error: 'Invalid medicine ID.' });
    return;
  }
  const medExists = db.prepare('SELECT id FROM medicines WHERE id = ?').get(medId);
  if (!medExists) {
    res.status(404).json({ error: 'Medicine not found.' });
    return;
  }
  const schema = z.object({
    price_type: z.enum(['Manufacturer MRP', 'NPPA Ceiling Price', 'Pharmacy Selling Price', 'Jan Aushadhi Published MRP']),
    pharmacy_provider_id: z.number().int().positive().nullable().optional(),
    mrp_inr: z.number().nonnegative().nullable().optional(),
    selling_price_inr: z.number().nonnegative().nullable().optional(),
    nppa_ceiling_inr: z.number().nonnegative().nullable().optional(),
    pack_size: z.string().trim().max(100).nullable().optional(),
    availability_status: z.enum(['In Stock', 'Out of Stock', 'Price Not Available', 'Verify on Portal']).default('Verify on Portal'),
    product_url: z.string().trim().url().nullable().optional(),
    source_name: z.string().trim().min(2).max(160),
    source_url: z.string().trim().url(),
    verification_mode: z.enum(['verified', 'reference']).default('reference'),
    observed_date: z.string().trim().max(40).optional(),
    note: z.string().trim().max(400).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !isSafeHttpUrl(parsed.data.source_url)) {
    res.status(400).json({ error: 'Provide a valid price type, source name, and official HTTP/HTTPS source URL.' });
    return;
  }
  const d = parsed.data;
  const now = d.observed_date && !Number.isNaN(Date.parse(d.observed_date))
    ? new Date(d.observed_date).toISOString()
    : new Date().toISOString();
  const hasAmount =
    (d.mrp_inr !== null && d.mrp_inr !== undefined) ||
    (d.selling_price_inr !== null && d.selling_price_inr !== undefined) ||
    (d.nppa_ceiling_inr !== null && d.nppa_ceiling_inr !== undefined);
  const isVerified = d.verification_mode === 'verified' && hasAmount;
  const noteText = isVerified
    ? (d.note || 'Verified price record entered by administrator.')
    : `Unverified reference — verify on pack. ${d.note || ''}`.trim();
  const discount =
    isVerified && d.mrp_inr && d.selling_price_inr && d.mrp_inr > d.selling_price_inr
      ? Number((((d.mrp_inr - d.selling_price_inr) / d.mrp_inr) * 100).toFixed(1))
      : null;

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

  db.prepare('INSERT INTO admin_notifications (type, title, message, related_id, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)').run(
    isVerified ? 'Price Verified' : 'Reference Price Added',
    `Price entry added for medicine #${medId}`,
    `${d.price_type} (${isVerified ? 'verified' : 'unverified reference'}) recorded from ${d.source_name}.`,
    String(medId),
    now
  );
  recordAuditLog(req.user!.email, 'PRICE_RECORD_ADD', 'medicine', medId, {
    price_type: d.price_type,
    source_name: d.source_name,
    verification_mode: isVerified ? 'verified' : 'reference',
  });
  res.status(201).json({
    added: true,
    id: Number(insertResult.lastInsertRowid),
    is_live_verified: isVerified,
    retrieved_at: now,
  });
});

app.get('/api/admin/duplicates', requireAdmin, (_req, res) => {
  const meds = db.prepare('SELECT id, slug, name, generic_name, active_ingredients, strength, available_forms, brand_name FROM medicines').all() as Array<any>;
  const groups: Record<string, any[]> = {};
  for (const m of meds) {
    const key = normalizeIngredientKey(m.active_ingredients || m.generic_name) || m.name.toLowerCase();
    if (!groups[key]) groups[key] = [];
    groups[key].push(m);
  }
  const flagged = Object.entries(groups)
    .filter(([, arr]) => arr.length > 1)
    .map(([ingredient_key, medicines]) => ({ ingredient_key, medicines }));
  res.json({ duplicates: flagged });
});

app.get('/api/admin/discovery', requireAdmin, (_req, res) => {
  const queue = db.prepare('SELECT * FROM discovery_queue ORDER BY id DESC LIMIT 50').all();
  res.json({ queue });
});

app.post('/api/admin/discovery/run', requireAdmin, async (req, res) => {
  const result = await runDiscoveryCheck(req.user!.email);
  res.json(result);
});

app.post('/api/admin/discovery/:id/approve', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const item = db.prepare('SELECT * FROM discovery_queue WHERE id = ?').get(id) as any;
  if (!item) {
    res.status(404).json({ error: 'Discovery record not found.' });
    return;
  }
  if (item.status !== 'pending') {
    res.status(400).json({ error: 'This record has already been reviewed.' });
    return;
  }
  const payload = JSON.parse(item.payload_json || '{}');
  const now = new Date().toISOString();
  const baseSlug = slugify(`${item.discovered_name}-${item.reference_id || id}`) || `discovered-${id}`;

  const medRes = db
    .prepare(`
      INSERT OR IGNORE INTO medicines (
        slug, name, brand_name, generic_name, category_slug, active_ingredients, composition,
        strength, available_forms, route, pack_size, manufacturer_name, rx_required,
        uses, benefits, mechanism_of_action, side_effects, serious_side_effects, precautions,
        contraindications, drug_interactions, food_interactions, warnings, storage, dosage_info,
        pregnancy_warning, indian_approval_status, intl_reference_status, publication_status,
        overall_verification_status, version, source_summary, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'tablets', ?, ?, ?, ?, ?, 'Verify product label', ?, 1, ?, 'See official labeling.', 'See official labeling.', ?, 'See official labeling warnings.', ?, 'See official labeling.', ?, 'Verify official label.', ?, ?, ?, ?, 'Pending Verification — International discovery record only', 'Retrieved from OpenFDA Drug Label API', 'published', 'Partially Verified', 1, ?, ?, ?)
    `)
    .run(
      baseSlug,
      item.discovered_name,
      item.brand_name || item.discovered_name,
      item.generic_name || item.discovered_name,
      item.active_ingredients || item.generic_name || 'See official label',
      item.active_ingredients || 'Verify exact pack composition',
      item.strength || 'Verify label',
      item.dosage_form || 'Verify label',
      payload.route || 'Verify label',
      item.manufacturer || null,
      payload.uses || 'See official FDA/DailyMed label.',
      payload.side_effects || 'See official label.',
      payload.warnings || 'Verify precautions with a clinician.',
      payload.drug_interactions || 'Verify drug interactions in official label.',
      payload.warnings || 'See official label.',
      payload.storage || 'Follow product carton storage instructions.',
      payload.dosage_info || 'Consult a licensed clinician.',
      payload.pregnancy_warning || 'Consult a healthcare professional.',
      `OpenFDA / DailyMed (${item.reference_id}) — Approved by ${req.user!.email}`,
      now,
      now
    );

  db.prepare('UPDATE discovery_queue SET status = ?, reviewed_at = ?, reviewed_by = ?, review_note = ? WHERE id = ?').run(
    'approved',
    now,
    req.user!.email,
    String(req.body?.note || 'Approved for public search as international reference.'),
    id
  );
  recordAuditLog(req.user!.email, 'DISCOVERY_APPROVE', 'discovery_queue', id, {
    medicine_id: Number(medRes.lastInsertRowid),
    discovered_name: item.discovered_name,
  });
  res.json({ approved: true, medicine_id: Number(medRes.lastInsertRowid) });
});

app.post('/api/admin/discovery/:id/reject', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const now = new Date().toISOString();
  db.prepare('UPDATE discovery_queue SET status = ?, reviewed_at = ?, reviewed_by = ?, review_note = ? WHERE id = ?').run(
    'rejected',
    now,
    req.user!.email,
    String(req.body?.note || 'Rejected during verification review.'),
    id
  );
  recordAuditLog(req.user!.email, 'DISCOVERY_REJECT', 'discovery_queue', id);
  res.json({ rejected: true });
});

app.post('/api/admin/notifications/:id/read', requireAdmin, (req, res) => {
  db.prepare('UPDATE admin_notifications SET is_read = 1 WHERE id = ?').run(Number(req.params.id));
  res.json({ read: true });
});

app.get('/api/admin/audit-logs', requireAdmin, (_req, res) => {
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();
  res.json({ logs });
});

app.get('/api/admin/users', requireAdmin, (_req, res) => {
  const users = db.prepare('SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC').all();
  res.json({ users });
});

// -------------------- VITE / STATIC SERVING --------------------

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MediVision AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MediVision AI server:', err);
  process.exit(1);
});
