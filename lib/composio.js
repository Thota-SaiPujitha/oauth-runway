import fs from 'node:fs';
const data = JSON.parse(fs.readFileSync(new URL('../data/composio-managed.json', import.meta.url), 'utf8'));
const key = s => s.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\.(com|app|io|so|co|net|org)(\/.*)?$/, '').replace(/[^a-z0-9]/g, '');
const index = new Map(data.toolkits.map(n => [key(n), n]));
index.set('googlemail', 'Gmail'); index.set('quickbooksonline', 'QuickBooks');
export function composioStatus(name) {
  const hit = index.get(key(name));
  return hit ? { managed: true, toolkit: hit, as_of: data.as_of, source: data.source } : null;
}
export const composioFacts = { managed: data.toolkits.length, own: data.bring_your_own_count, as_of: data.as_of };
