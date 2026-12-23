// npm run probe -- linear mcp.linear.app              read live OAuth metadata, attach it to the guide
// npm run probe -- linear mcp.linear.app --register   also register a real test client (leaves one behind if the provider has no delete)
import fs from 'node:fs/promises';
import { probeOAuth, attemptRegistration } from '../lib/probe.js';
import { slugify } from '../lib/schema.js';
const args = process.argv.slice(2), [name, host] = args.filter(a => !a.startsWith('--'));
if (!name || !host) { console.error('Usage: npm run probe -- <guide-slug> <host> [--register]'); process.exit(1); }
const out = [{ id: 'p1', kind: 'metadata', host, ...await probeOAuth({ host }) }];
const ep = out[0].metadata?.registration_endpoint;
if (args.includes('--register')) {
  if (!ep) console.log('No registration endpoint published, so nothing to attempt.');
  else out.push({ id: 'p2', kind: 'registration', ...await attemptRegistration(ep) });
}
const file = new URL(`../data/probes/${slugify(name)}.json`, import.meta.url);
await fs.mkdir(new URL('.', file), { recursive: true }); await fs.writeFile(file, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2)); console.log(`\nSaved to data/probes/${slugify(name)}.json. It now shows under "Live checks" on the guide.`);
