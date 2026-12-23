import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'runway-'));
const { isPrivateIp, checkUrl } = await import('../lib/net.js');
const { htmlToText, fetchPage, realPages, findDocs } = await import('../lib/page.js');
const { quoteFound, checkClaim, urlKey, readLaunchPage } = await import('../lib/evidence.js');
const { validateGuide, routeLevel, toCalendarDays } = await import('../lib/schema.js');
const { probeOAuth, attemptRegistration, siteName } = await import('../lib/probe.js');
const { investigate, provider: pick } = await import('../lib/agent.js');
const { composioStatus } = await import('../lib/composio.js');
const { createServer } = await import('../server.js');
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));
const lib = fs.readdirSync(new URL('../data/guides/', import.meta.url)).map(f => JSON.parse(fs.readFileSync(new URL('../data/guides/' + f, import.meta.url))));

test('private addresses and odd URLs are refused', () => {
  for (const ip of ['127.0.0.1', '10.1.1.1', '169.254.169.254', '192.168.1.1', '::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::']) assert.ok(isPrivateIp(ip), ip);
  assert.ok(!isPrivateIp('140.82.112.3')); assert.ok(!isPrivateIp('2606:4700::1'));
  for (const u of ['file:///etc/passwd', 'http://localhost/', 'http://2130706433/', 'http://[::1]/', 'https://a.com:8443/', 'https://u:p@a.com/']) assert.throws(() => checkUrl(u), undefined, u);
});
test('text in collapsed sections is read, scripts are not', () => {
  const t = htmlToText('<div hidden>Tokens expire <b>seven days</b> after&nbsp;consent</div><script>secret()</script>');
  assert.equal(t, 'Tokens expire seven days after consent');
});
test('quotes must really be on the page', () => {
  assert.ok(quoteFound('“Review takes up to 10 weeks.”', 'Our review  takes up to\n10 weeks for new apps'));
  assert.ok(!quoteFound('review takes 3 days', 'review takes up to 10 weeks')); assert.ok(!quoteFound('10 weeks', 'up to 10 weeks'));
  const ctx = { pages: new Map([[urlKey('https://x.com/a/'), 'you need admin approval first']]), probes: new Map([['p1', { ok: true }]]) };
  const c = { id: 'c1', basis: 'documented', source_url: 'https://www.x.com/a', quote: 'you need admin approval' };
  assert.equal(checkClaim(c, ctx).basis, 'documented');
  assert.equal(checkClaim({ ...c, source_url: 'https://x.com/never-read' }, ctx).basis, 'inferred');
  assert.equal(checkClaim({ ...c, quote: 'no approval is needed' }, ctx).basis, 'inferred');
  assert.equal(checkClaim({ ...c, basis: 'tested', probe_id: 'p1' }, ctx).basis, 'tested');
  assert.equal(checkClaim({ ...c, basis: 'tested', probe_id: 'p9' }, ctx).basis, 'inferred');
});
test('library guides are valid, sourced and within the quote limit', () => {
  assert.ok(lib.length >= 6);
  for (const g of lib) {
    assert.deepEqual(validateGuide(g), [], g.app);
    for (const c of g.claims) { if (c.basis === 'documented') assert.ok(c.source_url, g.app + c.id); assert.ok(c.quote.split(' ').length < 15); }
    const ids = new Set(g.claims.map(c => c.id)); for (const x of [...g.routes, ...g.steps, ...g.blockers]) for (const e of x.evidence) assert.ok(ids.has(e));
  }
});
test('difficulty follows the rule', () => {
  const r = (gate, h, w) => routeLevel({ gate, hands_on_minutes: h, wait_days: w });
  assert.equal(r('none', [10, 60], [0, 0]), 'easy'); assert.equal(r('review', [10, 60], null), 'hard');
  assert.equal(r('review', [10, 60], [3, 14]), 'moderate'); assert.equal(r('security_assessment', [10, 60], [0, 5]), 'hard');
});
test('Composio directory lookup', () => { assert.equal(composioStatus('https://www.notion.so/')?.toolkit, 'Notion'); assert.equal(composioStatus('Google Calendar')?.toolkit, 'Google Calendar'); assert.equal(composioStatus('Nonesuch'), null); });

// A fake provider with docs, metadata and registration, and a scripted model that cheats once.
let registered = 0;
const provider = http.createServer((q, s) => {
  const base = `http://${q.headers.host}`, j = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
  if (q.url === '/docs') { s.writeHead(200, { 'content-type': 'text/html' }); return s.end(`<html><body><h1>OAuth apps</h1><p>${'Create an OAuth app in the console. '.repeat(15)}</p><details><p>App review takes up to five business days.</p></details><a href="/oauth/review">OAuth review</a></body></html>`); }
  if (q.url === '/spa') { s.writeHead(200, { 'content-type': 'text/html' }); return s.end('<html><body><div id="root"></div></body></html>'); }
  if (q.url === '/jump') { s.writeHead(302, { location: '/docs' }); return s.end(); }
  if (q.url === '/.well-known/oauth-authorization-server') return j(200, { issuer: base, authorization_endpoint: base + '/a', token_endpoint: base + '/t', registration_endpoint: base + '/register', code_challenge_methods_supported: ['S256'] });
  if (q.url === '/register' && q.method === 'POST') { registered++; return j(201, { client_id: 'SECRETID', client_secret: 'SECRETVALUE', registration_client_uri: base + '/register/1', registration_access_token: 'RAT' }); }
  if (q.url === '/register/1' && q.method === 'DELETE') { s.writeHead(204); return s.end(); }
  j(404, {});
});
const net = { allowPrivate: true };
test('page reader follows redirects and flags script-rendered pages; registration never returns credentials', async () => {
  const p = await listen(provider);
  assert.match((await fetchPage(p + '/jump', net)).text, /five business days/); assert.match((await fetchPage(p + '/spa', net)).note, /JavaScript/);
  await assert.rejects(fetchPage(p + '/docs'), /not allowed/);
  const m = await probeOAuth({ host: p }, net); assert.equal(m.metadata.registration_endpoint, p + '/register');
  const r = await attemptRegistration(m.metadata.registration_endpoint, net); assert.ok(r.ok && r.cleaned_up); assert.ok(!JSON.stringify(r).includes('SECRET')); provider.close();
});

test('full investigation: a made-up quote is sent back, then downgraded, and the guide is served', async () => {
  const p = await listen(provider), before = registered, seen = [];
  const g = structuredClone(lib.find(x => x.app === 'GitHub')); for (const k of ['slug', 'meta']) delete g[k];
  g.app = 'Acme Docs'; g.website = p; g.steps[0].url = 'https://made-up.example/console';
  g.claims = [
    { id: 'c1', text: 'Review takes five days.', basis: 'documented', source_url: p + '/docs', quote: 'takes up to five business days', probe_id: '' },
    { id: 'c2', text: 'No fee.', basis: 'documented', source_url: p + '/docs', quote: 'there is absolutely no fee', probe_id: '' },
    { id: 'c3', text: 'Clients can self-register.', basis: 'tested', source_url: '', quote: '', probe_id: 'p1' }];
  const T = (name, input) => ({ type: 'tool_use', id: 't' + Math.random(), name, input });
  const script = [
    { stop_reason: 'pause_turn', content: [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'acme oauth' } }] },
    { stop_reason: 'tool_use', content: [T('probe_oauth', { host: p }), T('fetch_page', { url: p + '/docs' }), T('attempt_registration', { registration_endpoint: p + '/register' })] },
    { stop_reason: 'tool_use', content: [T('publish_guide', g)] }, { stop_reason: 'tool_use', content: [T('publish_guide', g)] }];
  const model = http.createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { seen.push(JSON.parse(b)); s.setHeader('content-type', 'application/json'); s.end(JSON.stringify(script[seen.length - 1])); }); });
  const baseUrl = await listen(model);
  const app = createServer({ live: true, investigate: (q, emit) => investigate(q, emit, { apiKey: 'k', baseUrl, net, allowRegistration: false }) }), url = await listen(app);

  const { id } = await (await fetch(url + '/api/investigations', { method: 'POST', body: JSON.stringify({ query: 'acme' }) })).json();
  const ev = await (await fetch(`${url}/api/investigations/${id}/events`)).text();
  assert.match(ev, /1 of 3 claims failed the evidence check/); assert.match(ev, /"type":"done","slug":"acme-docs"/);
  assert.equal(seen.length, 4); assert.equal(registered, before, 'registration is off by default');
  assert.equal(seen[1].messages.at(-1).role, 'assistant', 'paused turns are resumed unchanged');
  const out = await (await fetch(url + '/api/guides/acme-docs')).json();
  assert.deepEqual(out.claims.map(c => c.basis), ['documented', 'inferred', 'tested']); assert.equal(out.claims[1].quote, '');
  assert.ok(out.steps[0].url_unverified); assert.equal(out.meta.sent_back, 1);
  assert.match(await (await fetch(url + '/g/acme-docs.md')).text(), /# Acme Docs/);
  for (const [u, c] of [['/g/slack', 200], ['/g/nope', 404], ['/api/guides/nope', 404], ['/..%2fserver.js', 404], ['/%2e%2e/package.json', 404]]) assert.equal((await fetch(url + u)).status, c, u);
  assert.equal((await fetch(url + '/api/investigations', { method: 'POST', body: '{"query":""}' })).status, 400);
  app.close(); model.close(); provider.close();
});
test('without a key the library works and live runs say why they are off', async () => {
  const app = createServer({ live: false }), url = await listen(app);
  assert.equal((await (await fetch(url + '/api/guides')).json()).guides.length, lib.length);
  const r = await fetch(url + '/api/investigations', { method: 'POST', body: '{"query":"notion"}' }); assert.equal(r.status, 503); assert.match((await r.json()).error, /ANTHROPIC_API_KEY/); app.close();
});

test('the same investigation runs on Gemini: quota pause, model fallback, search, signatures, evidence check', async () => {
  assert.equal(pick({ GEMINI_API_KEY: 'g' }), 'gemini'); assert.equal(pick({ GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a' }), 'anthropic');
  assert.equal(pick({ GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a', LLM_PROVIDER: 'gemini' }), 'gemini'); assert.equal(pick({}), null);
  const docs = http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end('<p>' + 'About OAuth apps. '.repeat(40) + 'App review takes up to five business days.</p>'); }), p = await listen(docs);
  const g = structuredClone(lib.find(x => x.app === 'GitHub')); g.app = 'Beta App';
  g.claims = [{ id: 'c1', text: 'Review: five days.', basis: 'documented', source_url: p + '/docs', quote: 'takes up to five business days', probe_id: '' }];
  const fc = (name, args, extra) => ({ candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ functionCall: { name, args, id: 'n' + name }, thoughtSignature: 'SIG', ...extra }] } }] });
  const script = [fc('web_search', { query: 'beta oauth' }), fc('fetch_page', { url: p + '/docs' }), fc('publish_guide', g), fc('publish_guide', g)], main = []; let limited = 0;
  const api = http.createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
    const body = JSON.parse(b), send = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
    assert.equal(q.headers['x-goog-api-key'], 'k'); assert.ok(!q.url.includes('key='));
    if (body.tools[0].google_search) return send(200, { candidates: [{ content: { parts: [{ text: 'See docs' }] }, groundingMetadata: { groundingChunks: [{ web: { uri: p + '/docs', title: 'Docs' } }] } }] });
    if (q.url.includes('gemini-3.5-flash')) return send(404, { error: { message: 'not found' } });
    if (!limited++) return send(429, { error: { details: [{ retryDelay: '3s' }] } });
    main.push(body); send(200, script[main.length - 1]);
  }); }), baseUrl = await listen(api), events = [];
  const r = await investigate('beta', e => events.push(e), { provider: 'gemini', apiKey: 'k', baseUrl, net, waitScale: 0.001 });
  assert.equal(r.status, 'published'); assert.equal(r.guide.meta.model, 'gemini-2.5-flash'); assert.match(JSON.stringify(main[3].contents.at(-1)), /only 1 claims are backed/); assert.ok(events.some(e => /too thin/.test(e.text))); assert.equal(r.guide.claims[0].basis, 'documented');
  assert.ok(events.some(e => e.type === 'wait')); assert.equal(main[1].contents[1].parts[0].thoughtSignature, 'SIG');
  assert.deepEqual(Object.keys(main[1].contents[2].parts[0].functionResponse).sort(), ['id', 'name', 'response']);
  docs.close(); api.close();
});

test('business days become calendar days, once', () => {
  const r = (wait_days, wait_note) => toCalendarDays({ wait_days, wait_note, limits: '' }).wait_days;
  assert.deepEqual(r([5, 10], 'Review takes 5 to 10 business days.'), [7, 14]); assert.deepEqual(r([5, 10], '5-10 business days'), [7, 14]);
  assert.deepEqual(r([0, 10], 'Up to 10 business days'), [0, 14]); assert.deepEqual(r([7, 14], '5 to 10 business days'), [7, 14]);
  assert.deepEqual(r([5, 10], '5 to 10 days'), [5, 10]); assert.equal(r(null, '5 business days'), null);
});
test('a product is recognised across domain endings', () => {
  assert.equal(siteName('notion.so').name, siteName('developers.notion.com').name); assert.equal(siteName('developers.notion.com').base, 'notion.com');
  assert.equal(siteName('https://api.shop.co.uk/x').base, 'shop.co.uk'); assert.notEqual(siteName('medium.com').name, siteName('notion.so').name);
});

test('a silent or overloaded Gemini model is replaced, and total silence gives a clear error', async () => {
  let mode = 'mixed'; const tried = [];
  const api = http.createServer((q, s) => { q.resume(); q.on('end', () => {
    const m = q.url.match(/models\/([^:]+)/)[1]; tried.push(m);
    if (mode === 'silent' || m === 'gemini-3.5-flash') return; // never answers
    if (m === 'gemini-2.5-flash') { s.writeHead(503); return s.end('{"error":{"message":"overloaded"}}'); }
    s.setHeader('content-type', 'application/json');
    s.end(JSON.stringify({ candidates: [{ content: { parts: [{ functionCall: { name: 'cannot_identify', args: { reason: 'Test', did_you_mean: [] } } }] } }] }));
  }); }), baseUrl = await listen(api), events = [], cfg = { provider: 'gemini', apiKey: 'k', baseUrl, net, waitScale: 0.001, timeoutScale: 0.005 };
  assert.equal((await investigate('x', e => events.push(e), cfg)).status, 'unidentified');
  assert.equal(tried.at(-1), 'gemini-3.1-flash-lite'); assert.equal(tried.filter(m => m === 'gemini-3.5-flash').length, 1); assert.ok(events.some(e => /slow to answer/.test(e.text)));
  mode = 'silent'; await assert.rejects(investigate('x', () => {}, cfg), /very slow right now/);
  api.closeAllConnections(); api.close();
});

test('a full guide is reused, and a thinner rerun never replaces it', async () => {
  const full = structuredClone(lib.find(x => x.app === 'Gmail')); full.app = 'Gamma'; full.slug = 'gamma'; full.meta = { origin: 'live', query: 'gamma', generated_at: new Date().toISOString(), pages_read: [] };
  const thin = structuredClone(full); thin.claims = thin.claims.slice(0, 2); let next = full, runs = 0;
  const app = createServer({ live: true, investigate: async () => { runs++; return { status: 'published', guide: structuredClone(next) }; } }), url = await listen(app);
  const go = async b => { const r = await (await fetch(url + '/api/investigations', { method: 'POST', body: JSON.stringify(b) })).json(); if (r.id) r.log = await (await fetch(`${url}/api/investigations/${r.id}/events`)).text(); return r; };
  await go({ query: 'gamma' }); assert.equal((await go({ query: 'gamma' })).slug, 'gamma'); assert.equal(runs, 1);
  next = thin; assert.match((await go({ query: 'gamma', refresh: true })).log, /earlier one was kept/); assert.equal(runs, 2);
  assert.equal((await (await fetch(url + '/api/guides/gamma')).json()).claims.length, full.claims.length);
  assert.equal((await go({ query: 'slack' })).slug, 'slack'); app.close();
});

test('no wait-time verdict without opening a review page, and bad formatting does not use up the research pass', async () => {
  const P = o => new Map(Object.entries(o));
  assert.ok(!readLaunchPage(P({ 'developers.zoom.us/docs/integrations/create': 'x', 'marketplace.zoom.us/docs': 'x', 'marketplace.zoom.us': 'x' })));
  assert.ok(!readLaunchPage(P({ 'developers.zoom.us/docs/distribute/llms.txt': 'x' }))); assert.ok(readLaunchPage(P({ 'developers.zoom.us/docs/distribute/app-review-process': 'x' }))); assert.ok(readLaunchPage(P({ 'support.x.com/a/123': 'The verification process can take weeks' })));
  const docs = http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end('<p>' + 'Create an OAuth app. '.repeat(40) + '</p><a href="/distribute/app-review">App review</a>'); }), p = await listen(docs);
  const g = structuredClone(lib.find(x => x.app === 'Gmail')); g.app = 'Delta'; g.claims.forEach(c => { c.basis = 'documented'; c.source_url = p + '/oauth'; c.quote = 'Create an OAuth app.'; });
  g.routes.at(-1).wait_note = 'Delta does not publish a review time.'; const broken = structuredClone(g); delete broken.steps;
  const T = (name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'x' + Math.random(), name, input }] }), seen = [];
  const script = [T('fetch_page', { url: p + '/oauth' }), T('publish_guide', broken), T('publish_guide', g), T('publish_guide', g)];
  const model = http.createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { seen.push(JSON.parse(b)); s.end(JSON.stringify(script[seen.length - 1])); }); }), baseUrl = await listen(model);
  const r = await investigate('delta', () => {}, { provider: 'anthropic', apiKey: 'k', baseUrl, net });
  const back = JSON.stringify(seen[3].messages.at(-1)); assert.match(back, /have not opened any page about review/); assert.match(back, /distribute\/app-review/);
  assert.ok(r.guide.meta.launch_unread); assert.match(r.guide.routes.at(-1).wait_note, /^Unknown/); assert.match(r.guide.headline, /not known yet/); assert.ok(r.guide.routes.filter(x => x.gate !== 'none').every(x => x.wait_days === null)); assert.ok(r.guide.routes.at(-1).wait_unresearched);
  docs.close(); model.close();
});

test('a guessed address leads to real pages for both setup and review', async () => {
  let kind = 'llms';
  const site = http.createServer((q, s) => {
    if (kind === 'llms' && q.url === '/llms.txt') return s.end('# Docs\n- [OAuth apps](/docs/oauth.md)\n- [App review process](/docs/distribute/review.md)\n- [Beta sharing](/docs/beta.md)\n- [Company news](/news)');
    if (kind === 'map' && q.url === '/sitemap.xml') return s.end('<urlset><url><loc>https://x.com/docs/oauth</loc></url><url><loc>https://x.com/docs/submit</loc></url><url><loc>https://x.com/docs/api</loc></url></urlset>');
    if (kind === 'nested') {
      if (q.url === '/llms.txt') return s.end('- [User OAuth](/docs/oauth/llms.txt): 11 pages.\n- [App Distribution](/docs/distribute/llms.txt): 42 pages.\n- [Video SDK](/docs/video/llms.txt): 302 pages.');
      if (q.url === '/docs/oauth/llms.txt') return s.end('- [Create an OAuth app](/docs/oauth/create)');
      if (q.url === '/docs/distribute/llms.txt') return s.end('- [App Review Process](/docs/distribute/app-review-process)\n- [Sharing beta apps](/docs/distribute/sharing-beta)');
    }
    s.statusCode = 404; s.end('no');
  }), p = await listen(site);
  const got = await realPages(p + '/docs/guess', net); assert.deepEqual(got.map(l => l.label), ['OAuth apps', 'App review process', 'Beta sharing']); assert.equal(got[0].url, p + '/docs/oauth.md');
  assert.equal((await findDocs(['http://127.0.0.1:1', p], net)).length, 3);
  kind = 'map'; assert.deepEqual((await realPages(p + '/x', net)).map(l => l.url), ['https://x.com/docs/oauth', 'https://x.com/docs/submit', 'https://x.com/docs/api']);
  kind = 'nested'; assert.deepEqual((await realPages(p + '/x', net)).map(l => new URL(l.url).pathname), ['/docs/oauth/create', '/docs/distribute/app-review-process', '/docs/distribute/sharing-beta']);
  kind = 'none'; assert.deepEqual(await realPages(p + '/x', net), []); site.close();
});
