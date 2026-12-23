// npm run generate -- "Notion"            investigate one app, save to data/live
// npm run generate -- --batch apps.txt    one name per line; existing guides are skipped
// Move a guide you have reviewed from data/live to data/guides to add it to the library.
import fs from 'node:fs/promises';
import { investigate, provider } from '../lib/agent.js';
import { getGuide, saveLive } from '../lib/store.js';
import { slugify } from '../lib/schema.js';
const args = process.argv.slice(2);
if (!provider() || !args.length) { console.error('Set GEMINI_API_KEY or ANTHROPIC_API_KEY in .env, then: npm run generate -- "App name"'); process.exit(1); }
const batch = args[0] === '--batch';
const names = batch ? (await fs.readFile(args[1], 'utf8')).split('\n').map(s => s.trim()).filter(Boolean) : [args.join(' ')];
let failed = 0;
for (const name of names) {
  if (batch && await getGuide(slugify(name))) { console.log(`skip   ${name}`); continue; }
  try {
    const r = await investigate(name, e => console.log(`${e.type.padEnd(7)}${e.text}`));
    if (r.status === 'published') { await saveLive(r.guide); console.log(`saved  data/live/${r.guide.slug}.json in ${r.guide.meta.seconds}s\n`); }
    else { failed++; console.log(`stop   ${r.reason}\n`); }
  } catch (e) { failed++; console.error(`failed ${name}: ${e.message}\n`); }
}
process.exit(failed ? 1 : 0);
