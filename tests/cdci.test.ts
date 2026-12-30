import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchCdci } from '../server/cdci.ts';
import path from 'node:path';
import fs from 'node:fs';

const dbPath = path.resolve('data/cdci.sqlite');
test('missing catalog is unavailable, not an empty verified result', () => {
  const r = searchCdci('Dolo',path.resolve('data/nonexistent-test-db.sqlite'));
  assert.equal(r.status,'unavailable');
  assert.equal(r.release,null);
});
test('official catalog: name, strength, unmatched and literal wildcard', {skip:!fs.existsSync(dbPath)}, () => {
  const brand = searchCdci('Dolo',dbPath);
  assert.equal(brand.status,'ready');
  assert.ok(brand.items.length);
  assert.ok(brand.items.some(x=>x.product==='Dolo'&&x.match_type==='name_match'));
  const strength = searchCdci('Dolo 650',dbPath);
  assert.ok(strength.items.some(x=>x.brand.includes('650 mg')));
  assert.ok(strength.items.every(x=>x.match_type==='possible_match'||x.brand.toLowerCase()==='dolo 650'));
  for(const q of ['zzqnotamedicine678','%_'])assert.equal(searchCdci(q,dbPath).items.length,0);
  assert.ok(brand.items.every(x=>!('price' in x)&&!('dosage_info' in x)));
});
