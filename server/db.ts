import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  SEED_CATEGORIES,
  SEED_MANUFACTURERS,
  SEED_PHARMACIES,
  SEED_REFERENCE_MEDICINES,
  SEED_SOURCES,
} from './seedData.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'medivision.sqlite');
export const db = new DatabaseSync(DB_PATH);

export function initDatabase(): void {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = DELETE;');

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

  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'preferred_language')) {
    db.exec("ALTER TABLE users ADD COLUMN preferred_language TEXT NOT NULL DEFAULT 'en';");
  }

  seedInitialData();
}

function seedInitialData(): void {
  const now = new Date().toISOString();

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

  const nppaUrl = 'https://nppaipdms.gov.in/NPPA/PharmaSahiDaam/searchMedicine';
  const janAushadhiUrl = 'https://janaushadhi.gov.in/product-portfolio/product-view-list';
  const janAushadhiRow = db.prepare('SELECT id FROM pharmacy_providers WHERE name = ?').get('PMBI Jan Aushadhi') as { id: number } | undefined;

  for (const m of SEED_REFERENCE_MEDICINES) {
    const existingMed = db.prepare('SELECT id FROM medicines WHERE slug = ?').get(m.slug) as { id: number } | undefined;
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
        'published',
        'Partially Verified',
        1,
        `${m.reference_org} (${m.reference_id}) — Reference monograph; Indian pricing & brand-level CDSCO status pending official API lookup.`,
        now,
        now
      );

    const medId = Number(result.lastInsertRowid);
    if (!medId) continue;

    const fieldSpecs: Array<{ field: string; status: string; org: string; title: string; url: string; refId: string | null; note: string | null }> = [
        { field: 'name', status: 'Verified', org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: null },
        { field: 'generic_name', status: 'Verified', org: 'NLM RxNorm / WHO INN', title: `INN / Reference Mapping (${m.reference_id})`, url: m.reference_url, refId: m.reference_id, note: null },
        { field: 'brand_name', status: 'Pending Verification', org: 'ABDM Drug Registry', title: 'Indian Brand-Specific Mapping Pending API', url: 'https://drugregistry.abdm.gov.in/', refId: null, note: 'Reference record — verify exact Indian brand pack after ABDM integration.' },
        { field: 'active_ingredients', status: 'Verified', org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: null },
        { field: 'composition', status: 'Partially Verified', org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: 'Verify exact salt composition & excipients printed on pack.' },
        { field: 'strength', status: 'Partially Verified', org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: 'Verify exact strength printed on product strip.' },
        { field: 'manufacturer', status: 'Pending Verification', org: 'CDSCO / ABDM', title: 'No Single Manufacturer Bound', url: 'https://cdsco.gov.in/', refId: null, note: 'Attach specific Indian manufacturer SKU in Admin Verification.' },
        { field: 'uses', status: 'Partially Verified', org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: 'Educational reference; confirm Indian approved indication.' },
        { field: 'side_effects', status: 'Verified', org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: 'Report Indian adverse events to IPC PvPI.' },
        { field: 'precautions', status: 'Verified', org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: null },
        { field: 'drug_interactions', status: 'Verified', org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: null },
        { field: 'dosage_info', status: 'Partially Verified', org: m.reference_org, title: m.reference_title, url: m.reference_url, refId: m.reference_id, note: 'Educational reference only; personalized dosing requires a physician.' },
        { field: 'prices', status: 'Source Unavailable', org: 'NPPA / Jan Aushadhi / Pharmacies', title: 'Live Indian Price API Not Configured', url: nppaUrl, refId: null, note: 'No fabricated prices stored. Verify live price on official portals.' },
        { field: 'purchase_urls', status: 'Source Unavailable', org: 'Authorized Pharmacy Integrations', title: 'Direct SKU Deep-Links Require Authorized API', url: janAushadhiUrl, refId: null, note: 'Only official portal search links are shown.' },
      ];

    for (const f of fieldSpecs) {
        insertVerif.run(
          medId,
          f.field,
          f.org,
          f.title,
          f.url,
          f.org.includes('ABDM') || f.org.includes('CDSCO') || f.org.includes('NPPA') ? 'Official Government Source' : 'International Reference',
          f.refId,
          now,
          f.status === 'Verified' ? now : null,
          f.status,
          f.note
        );
      }

    insertPrice.run(
        medId,
        'NPPA Ceiling Price',
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        'Price Not Available',
        null,
        'NPPA — Pharma Sahi Daam',
        nppaUrl,
        now,
        0,
        'Live price currently unavailable. Please verify with the official NPPA Pharma Sahi Daam portal.'
      );
    insertPrice.run(
        medId,
        'Jan Aushadhi Published MRP',
        janAushadhiRow?.id ?? null,
        null,
        null,
        null,
        null,
        null,
        null,
        'Price Not Available',
        null,
        'PMBI Jan Aushadhi',
        janAushadhiUrl,
        now,
        0,
        'Live price currently unavailable. Please check the official PMBI Jan Aushadhi product portfolio.'
      );
  }

  const notifCount = (db.prepare('SELECT COUNT(*) AS c FROM admin_notifications').get() as { c: number }).c;
  if (notifCount === 0) {
    db.prepare(`
      INSERT INTO admin_notifications (type, title, message, related_id, is_read, created_at)
      VALUES (?, ?, ?, ?, 0, ?)
    `).run(
      'Source Verification Required',
      'Official Indian API Credentials Not Yet Configured',
      'ABDM Drug Registry, Tata 1mg, Apollo Pharmacy, PharmEasy, and Netmeds require authorized backend API credentials. OpenFDA, RxNorm, and DailyMed live public APIs are active for international reference discovery.',
      null,
      now
    );
  }
}

export function getConfig(key: string): string | null {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setConfig(key: string, value: string): void {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO app_config (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, value, now);
}

export function recordAuditLog(
  actorEmail: string,
  action: string,
  entityType: string,
  entityId: string | number | null,
  details: Record<string, unknown> = {}
): void {
  db.prepare(`
    INSERT INTO audit_logs (actor_email, action, entity_type, entity_id, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(actorEmail, action, entityType, entityId !== null ? String(entityId) : null, JSON.stringify(details), new Date().toISOString());
}
