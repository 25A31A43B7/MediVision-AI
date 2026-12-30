import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const CDCI_SOURCE = 'https://www.nrces.in/services/national-releases';
export type CdciRecord = {
  id: string; kind: 'brand' | 'generic'; brand: string; product: string; generic: string;
  substances: string; supplier: string; country: string; dose_form: string; route: string;
  updated_on: string; match_type: 'name_match' | 'possible_match';
};
type CdciSearch = {
  status: 'ready' | 'unavailable'; source_url: string; release: string | null;
  items: CdciRecord[]; has_more: boolean;
};

export function searchCdci(rawQuery: string, databasePath = process.env.CDCI_DB_PATH || path.resolve('data/cdci.sqlite')): CdciSearch {
  const q = rawQuery.trim().toLowerCase().replace(/\s+/g, ' ');
  const empty: CdciSearch = { status: 'unavailable', source_url: CDCI_SOURCE, release: null, items: [], has_more: false };
  if (!fs.existsSync(databasePath)) return empty;
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(databasePath, { readOnly: true });
    const release = (db.prepare("SELECT value FROM metadata WHERE key = 'release'").get() as {value: string} | undefined)?.value;
    if (!release) return empty;
    if (q.length < 2 || q.length > 120) return { ...empty, status: 'ready', release };
    const columns = 'id, kind, brand, product, generic, substances, supplier, country, dose_form, route, updated_on';
    // Exact full names always precede any partial-name results. A matching product name
    // can correspond to more than one formulation; it is not a clinical equivalence claim.
    const exact = db.prepare(`
      SELECT ${columns} FROM catalog
      WHERE brand_norm = ? COLLATE NOCASE OR product_norm = ? COLLATE NOCASE OR generic_norm = ? COLLATE NOCASE
      ORDER BY CASE WHEN kind = 'generic' THEN 0 ELSE 1 END, brand_norm, id LIMIT 21
    `).all(q,q,q) as unknown as Omit<CdciRecord,'match_type'>[];
    const out: CdciRecord[] = exact.slice(0,20).map(r=>({...r, match_type:'name_match'}));
    let more = exact.length > 20;
    if (out.length < 20) {
      const like = q.replace(/[\\%_]/g, c => '\\' + c) + '%';
      const partial = db.prepare(`
        SELECT ${columns} FROM catalog
        WHERE (brand_norm LIKE ? ESCAPE '\\' OR product_norm LIKE ? ESCAPE '\\' OR generic_norm LIKE ? ESCAPE '\\')
          AND NOT (brand_norm = ? COLLATE NOCASE OR product_norm = ? COLLATE NOCASE OR generic_norm = ? COLLATE NOCASE)
        ORDER BY CASE WHEN kind = 'generic' THEN 0 ELSE 1 END, brand_norm, generic_norm, id LIMIT ?
      `).all(like,like,like,q,q,q,21-out.length) as unknown as Omit<CdciRecord,'match_type'>[];
      more = more || partial.length + out.length > 20;
      out.push(...partial.slice(0,20-out.length).map(r=>({...r, match_type:'possible_match' as const})));
    }
    return {status:'ready', source_url:CDCI_SOURCE, release, items:out, has_more:more};
  } catch (err) {
    console.error('CDCI index unavailable:', err instanceof Error ? err.message : String(err));
    return empty;
  } finally {
    db?.close();
  }
}
