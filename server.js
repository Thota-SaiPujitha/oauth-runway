import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { investigate, provider } from './lib/agent.js';
import { getGuide, listGuides, saveLive } from './lib/store.js';
import { toMarkdown, toBrief } from './lib/markdown.js';
import { composioFacts } from './lib/composio.js';
import { slugify, routeLevel, thinSpots } from './lib/schema.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'";
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function createServer(opts = {}) {
  const run = opts.investigate || investigate;
  const live = () => opts.live ?? !!provider();
  const PER_IP = +(process.env.RUNS_PER_IP_HOUR || 6), PER_DAY = +(process.env.RUNS_PER_DAY || 40), AT_ONCE = 3;
  const jobs = new Map(), hits = new Map(); let day = '', dayCount = 0;

  const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  const readBody = req => new Promise((ok, no) => { let s = ''; req.on('data', c => { s += c; if (s.length > 4000) { no(new Error('too large')); req.destroy(); } }); req.on('end', () => ok(s)); req.on('error', no); });

  function allow(ip) {
    const now = Date.now(), today = new Date().toISOString().slice(0, 10);
    if (today !== day) { day = today; dayCount = 0; hits.clear(); }
    const mine = (hits.get(ip) || []).filter(t => now - t < 3_600_000);
    if ([...jobs.values()].filter(j => !j.done).length >= AT_ONCE) return 'Three investigations are already running. Try again in a couple of minutes.';
    if (mine.length >= PER_IP) return 'You have reached the hourly limit for new investigations.';
    if (dayCount >= PER_DAY) return 'Today\'s limit for new investigations has been reached. The library still works.';
    mine.push(now); hits.set(ip, mine); dayCount++; return null;
  }

  function start(query) {
    const job = { id: crypto.randomUUID(), key: slugify(query), query, events: [], listeners: new Set(), done: false };
    const emit = e => { job.events.push({ ...e, at: Date.now() }); job.listeners.forEach(f => f()); };
    jobs.set(job.id, job);
    run(query, emit).then(async r => {
      if (r.status === 'published') {
        // A curated guide is never overwritten by a live run.
        const curated = await getGuide(r.guide.slug);
        if (curated && curated.meta.origin !== 'live') r.guide.slug = `${r.guide.slug.slice(0, 55)}-live`;
        const before = curated?.meta.origin === 'live' ? curated : null;
        if (before && thinSpots(r.guide).length && !thinSpots(before).length) emit({ type: 'check', text: 'This run found less than the earlier guide, so the earlier one was kept' });
        else await saveLive(r.guide); emit({ type: 'done', slug: r.guide.slug });
      } else emit({ type: 'unidentified', text: r.reason, did_you_mean: r.did_you_mean });
    }).catch(e => { console.error('job failed', query, e.message); emit({ type: 'error', text: e.message }); })
      .finally(() => { job.done = true; job.listeners.forEach(f => f()); setTimeout(() => jobs.delete(job.id), 30 * 60_000).unref(); });
    return job;
  }

  return http.createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
    try {
      const url = new URL(req.url, 'http://x'), p = url.pathname;
      const origin = process.env.PUBLIC_URL || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;

      if (p === '/healthz') return json(res, 200, { ok: true });
      if (p === '/api/guides' && req.method === 'GET') {
        const gs = await listGuides();
        return json(res, 200, { live: live(), composio: composioFacts, guides: gs.map(g => ({ slug: g.slug, app: g.app, website: g.website, headline: g.headline, routes: g.routes.map(r => ({ ...r, level: routeLevel(r) })), managed: !!g.composio })) });
      }
      let m;
      if ((m = p.match(/^\/api\/guides\/([a-z0-9-]+)$/))) {
        const g = await getGuide(m[1]); if (!g) return json(res, 404, { error: 'No guide here.' });
        return json(res, 200, { ...g, routes: g.routes.map(r => ({ ...r, level: routeLevel(r) })), thin: g.meta.origin === 'live' && thinSpots(g).length > 0, brief: toBrief(g, origin) });
      }
      if (p === '/api/investigations' && req.method === 'POST') {
        if (!live()) return json(res, 503, { error: 'Live investigation is off on this server because no GEMINI_API_KEY or ANTHROPIC_API_KEY is set. The library still works.' });
        let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'Send JSON with a "query".' }); }
        const q = String(body?.query ?? '').replace(/[\u0000-\u001f]/g, ' ').trim();
        if (q.length < 2 || q.length > 120) return json(res, 400, { error: 'Enter an app name or website, up to 120 characters.' });
        // A recent, complete guide is reused, which saves quota. "Investigate again" asks for a new run.
        const kept = body.refresh === true ? null : await getGuide(slugify(q));
        if (kept && (kept.meta.origin !== 'live' || (Date.now() - Date.parse(kept.meta.generated_at) < 7 * 86_400_000 && !thinSpots(kept).length))) return json(res, 200, { slug: kept.slug });
        const same = [...jobs.values()].find(j => !j.done && j.key && j.key === slugify(q)); if (same) return json(res, 200, { id: same.id });
        const no = allow(String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim());
        return no ? json(res, 429, { error: no }) : json(res, 202, { id: start(q).id });
      }
      if ((m = p.match(/^\/api\/investigations\/([\w-]+)\/events$/))) {
        const job = jobs.get(m[1]); if (!job) return json(res, 404, { error: 'This investigation is no longer available.' });
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
        let i = +(req.headers['last-event-id'] ?? -1) + 1;
        const push = () => { while (i < job.events.length) { res.write(`id: ${i}\ndata: ${JSON.stringify(job.events[i])}\n\n`); i++; } if (job.done) stop(); };
        const beat = setInterval(() => res.write(': waiting\n\n'), 15_000);
        const stop = () => { clearInterval(beat); job.listeners.delete(push); res.end(); };
        job.listeners.add(push); req.on('close', stop); return push();
      }
      if ((m = p.match(/^\/g\/([a-z0-9-]+)\.(md|json)$/))) {
        const g = await getGuide(m[1]); if (!g) return json(res, 404, { error: 'No guide here.' });
        if (m[2] === 'json') return json(res, 200, g);
        res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' }); return res.end(toMarkdown(g, origin));
      }
      const page = p === '/' || /^\/(g|live)\/[\w-]+$/.test(p);
      if (page) {
        let html = await fs.readFile(path.join(PUBLIC, 'index.html'), 'utf8'), code = 200;
        if (p.startsWith('/g/')) {
          const g = await getGuide(p.slice(3)); if (!g) code = 404;
          else html = html.replace(/<title>.*?<\/title>/, () => `<title>${esc(g.app)}: getting an OAuth app live</title>\n<meta property="og:title" content="${esc(g.app)}: getting an OAuth app live">`).replace(/(<meta name="description" content=")[^"]*/, (_, a) => a + esc(g.headline));
        }
        res.writeHead(code, { 'content-type': TYPES['.html'], 'content-security-policy': CSP }); return res.end(html);
      }
      const file = path.join(PUBLIC, path.normalize(p));
      if (file.startsWith(PUBLIC + path.sep) && TYPES[path.extname(file)]) {
        const data = await fs.readFile(file).catch(() => null);
        if (data) { res.writeHead(200, { 'content-type': TYPES[path.extname(file)], 'cache-control': 'no-cache' }); return res.end(data); }
      }
      json(res, 404, { error: 'Not found' });
    } catch (e) { console.error(e); if (!res.headersSent) json(res, 500, { error: 'Something went wrong on the server.' }); else res.end(); }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const port = process.env.PORT || 3000;
  createServer().listen(port, () => console.log(`OAuth Runway on http://localhost:${port}  live investigations: ${provider() ? `on (${provider()})` : 'off (set GEMINI_API_KEY or ANTHROPIC_API_KEY in .env)'}`));
}
