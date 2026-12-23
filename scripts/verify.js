// npm run verify   Re-reads the pages behind every quote in the library and records the result.
// The outcome shows on each guide, including failures: "could not read" is not treated as "wrong".
import fs from 'node:fs/promises';
import { fetchPage } from '../lib/page.js';
import { quoteFound } from '../lib/evidence.js';
const dir = new URL('../data/guides/', import.meta.url), out = {}, cache = new Map();
let ok = 0, changed = 0, unread = 0;
for (const f of (await fs.readdir(dir)).filter(f => f.endsWith('.json'))) {
  const g = JSON.parse(await fs.readFile(new URL(f, dir), 'utf8'));
  for (const c of g.claims.filter(c => c.quote)) {
    if (!cache.has(c.source_url)) cache.set(c.source_url, await fetchPage(c.source_url).catch(e => ({ error: e.message })));
    const p = cache.get(c.source_url), at = new Date().toISOString();
    const bad = p.error || (p.status >= 400 && `HTTP ${p.status}`) || (p.note && 'page is rendered by JavaScript');
    const found = !bad && quoteFound(c.quote, p.text);
    out[`${g.slug}:${c.id}`] = { found, at, note: found ? 'quote found' : bad ? `could not read the page (${bad})` : 'the page no longer contains this quote, so check the claim' };
    found ? ok++ : bad ? unread++ : changed++;
    console.log(`${found ? 'found  ' : bad ? 'unread ' : 'CHANGED'} ${g.slug}:${c.id}  ${bad || c.source_url}`);
  }
}
await fs.writeFile(new URL('../data/checks.json', import.meta.url), JSON.stringify(out, null, 2));
console.log(`\n${ok} found, ${changed} changed, ${unread} could not be read. Saved to data/checks.json`);
process.exit(changed ? 1 : 0);
