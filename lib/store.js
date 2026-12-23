// Curated guides ship in the repo. Live ones go to disk, plus Upstash Redis when configured,
// because free hosts wipe the disk on restart and a shared link should outlive that.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composioStatus } from './composio.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LIBRARY = path.join(root, 'data/guides');
const LIVE = process.env.DATA_DIR || path.join(root, 'data/live');
const { UPSTASH_REDIS_REST_URL: RURL, UPSTASH_REDIS_REST_TOKEN: RTOK } = process.env;
const okSlug = s => /^[a-z0-9-]{1,60}$/.test(s);
const readJson = async f => { try { return JSON.parse(await fs.readFile(f, 'utf8')); } catch { return null; } };

async function redis(...cmd) {
  if (!RURL || !RTOK) return null;
  try {
    const r = await fetch(RURL, { method: 'POST', headers: { authorization: `Bearer ${RTOK}` }, body: JSON.stringify(cmd), signal: AbortSignal.timeout(4000) });
    return (await r.json()).result ?? null;
  } catch (e) { console.error('redis', e.message); return null; }
}

async function library(slug) {
  const g = await readJson(path.join(LIBRARY, `${slug}.json`));
  if (!g) return null;
  const checks = await readJson(path.join(root, 'data/checks.json'));
  const probe = await readJson(path.join(root, 'data/probes', `${slug}.json`));
  if (checks) for (const c of g.claims) { const k = checks[`${slug}:${c.id}`]; if (k) c.recheck = k; }
  return { ...g, composio: composioStatus(g.app), probes: [...(g.probes || []), ...(probe || [])] };
}

export async function getGuide(slug) {
  if (!okSlug(slug)) return null;
  const lib = await library(slug); if (lib) return lib;
  const disk = await readJson(path.join(LIVE, `${slug}.json`)); if (disk) return disk;
  const raw = await redis('GET', `guide:${slug}`);
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}

export async function saveLive(guide) {
  if (!okSlug(guide.slug)) throw new Error('bad slug');
  await fs.mkdir(LIVE, { recursive: true });
  await fs.writeFile(path.join(LIVE, `${guide.slug}.json`), JSON.stringify(guide, null, 2));
  await redis('SET', `guide:${guide.slug}`, JSON.stringify(guide));
}

export async function listGuides() {
  const names = (await fs.readdir(LIBRARY)).filter(f => f.endsWith('.json'));
  return Promise.all(names.map(f => library(f.slice(0, -5))));
}
