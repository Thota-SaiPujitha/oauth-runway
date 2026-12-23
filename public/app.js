// All provider and model text goes through text nodes, never innerHTML.
const app = document.getElementById('app');
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v; else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(k => k != null && k !== false && k !== ''));
  return el;
}
const mount = (...kids) => app.replaceChildren(...kids.flat(9).filter(k => k != null && k !== false && k !== ''));
const safe = u => /^https?:\/\//i.test(u || '') ? u : null;
const link = (u, text) => safe(u) ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, text || u) : document.createTextNode(text || u || '');
const api = async (p, o) => { const r = await fetch(p, o); const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'The server did not answer.'), { status: r.status }); return j; };

/* time axis: log scale, 10 minutes to 120 days */
const A = Math.log(10), Z = Math.log(120 * 1440);
const pos = m => Math.max(2, Math.min(100, (Math.log(Math.max(m, 10)) - A) / (Z - A) * 100));
const TICKS = [[60, '1 hour'], [480, '8 hours'], [1440, '1 day'], [10080, '1 week'], [43200, '1 month']];
const axis = label => h('div', { class: 'axis' }, h('span', {}, label), h('div', { class: 'ticks', 'aria-hidden': 'true' }, TICKS.map(([m, t]) => h('i', { style: { left: pos(m) + '%' } }, t))));
const mins = ([a, b]) => { const f = m => m < 60 ? `${m} min` : `${+(m / 60).toFixed(1)} h`; return a === b ? f(a) : `${f(a)} to ${f(b)}`; };
const wait = (w, r) => !w ? (r?.wait_unresearched ? 'wait unknown' : 'no published wait found') : w[1] === 0 ? 'no wait' : w[0] === 0 ? `up to ${w[1]} days wait` : w[0] === w[1] ? `about ${w[0]} days wait` : `${w[0]} to ${w[1]} days wait`;
const LEVEL = { easy: 'Easy', moderate: 'Moderate', hard: 'Hard', closed: 'Closed' };
const GATE = { none: 'no approval', usage_cap: 'works with a cap', self_serve_form: 'form to clear', review: 'provider review', security_assessment: 'security assessment', partner_approval: 'partner approval', closed: 'not open' };
function strip(r) {
  const work = r.hands_on_minutes ? pos(r.hands_on_minutes[1]) : 4, out = [...TICKS.map(([m]) => h('i', { style: { left: pos(m) + '%' } })), h('b', { class: 'work', style: { width: work + '%' } })];
  if (!r.wait_days) out.push(h('b', { class: 'open', style: { left: work + '%', right: '0' } }));
  else if (r.wait_days[1]) out.push(h('b', { class: 'wait', style: { left: work + '%', width: pos((r.hands_on_minutes?.[1] || 0) + r.wait_days[1] * 1440) - work + '%' } }));
  return h('div', { class: 'strip', 'aria-hidden': 'true' }, out);
}
const lane = (r, name) => h('div', { class: 'lane' }, strip(r), h('div', { class: 'cap' }, name && h('span', {}, h('strong', {}, r.name)), h('span', { class: `lvl ${r.level}` }, LEVEL[r.level]), h('span', {}, `${r.hands_on_minutes ? mins(r.hands_on_minutes) + ' work' : 'work unknown'}, ${wait(r.wait_days, r)}`), !name && h('span', { class: 'dim' }, GATE[r.gate])));
const key = () => h('div', { class: 'key' }, [['work', 'Your work (estimate)'], ['wait', 'Waiting on the provider, longest case'], ['open', 'Wait expected, no published figure found']].map(([c, t]) => h('span', {}, h('span', { class: 'strip' }, h('b', { class: c })), t)));

async function submit(q, msg, btn, guides = [], refresh = false) {
  const k = s => s.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const hit = guides.find(g => k(g.app) === k(q) || k(g.website) === k(q)); if (hit) return void (location.href = `/g/${hit.slug}`);
  btn.disabled = true; msg.className = 'msg'; msg.textContent = 'Starting the investigation';
  try { const { id, slug } = await api('/api/investigations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: q, refresh }) }); location.href = slug ? `/g/${slug}` : `/live/${id}?q=${encodeURIComponent(q)}`; }
  catch (e) { msg.className = 'msg bad'; msg.textContent = e.message; btn.disabled = false; }
}
function ask(guides, value = '') {
  const input = h('input', { type: 'text', name: 'q', maxlength: 120, required: true, placeholder: 'App name or website', 'aria-label': 'App name or website', autocomplete: 'off', value });
  const btn = h('button', { type: 'submit' }, 'Get the guide'), msg = h('div', { class: 'msg', role: 'status' });
  return h('div', {}, h('form', { class: 'ask', onsubmit: e => { e.preventDefault(); if (input.value.trim()) submit(input.value.trim(), msg, btn, guides); } }, input, btn), msg);
}

async function home() {
  const { guides, live, composio } = await api('/api/guides');
  const main = g => g.routes.find(r => r.primary);
  const rank = r => ({ easy: 0, moderate: 1, hard: 2, closed: 3 }[r.level]) * 1e6 + (r.hands_on_minutes?.[1] || 0);
  guides.sort((a, b) => rank(main(a)) - rank(main(b)));
  mount(
    h('section', { class: 'hero' }, h('h1', {}, 'How long until your users can connect?'),
      h('p', {}, 'Before your agent can use someone\'s account, the provider may want an OAuth app, a review, or an audit. Name an app to see the work, the wait and the first step.'),
      ask(guides), h('p', { class: 'hint' }, live ? 'If it is not in the library, an agent investigates it while you watch. That takes a few minutes.' : 'Live investigation is off on this server. The library below still works.')),
    h('section', {}, h('h2', { class: 'head' }, 'Library'), h('p', { class: 'dim', style: { marginBottom: '14px' } }, 'Time to let any customer connect, easiest first.'),
      h('div', { class: 'board' }, axis('App'), guides.map(g => h('a', { class: 'row', href: `/g/${g.slug}` }, h('div', { class: 'txt' }, h('h3', {}, g.app), h('p', {}, g.headline)), h('div', {}, lane(main(g))))), key())),
    h('section', { class: 'sect cols' },
      h('div', {}, h('h2', { class: 'head' }, 'What you are setting up'), h('p', {}, 'A provider OAuth app is your product\'s registration with a provider such as Google. It gives you a client ID and secret. You create it once. Each user then approves your app on the provider\'s screen, and you get a separate token for that user.'), h('p', { class: 'gap' }, 'The provider reviews your app, not your users. That review is where weeks can disappear.')),
      h('div', {}, h('h2', { class: 'head' }, 'You may not need one'), h('p', {}, `Composio lists a managed OAuth app for ${composio.managed} toolkits, and ${composio.own} where you bring your own (as of ${composio.as_of}). A managed app is the quick way to start. Your own app puts your name on the consent screen and gives you your own scopes and rate limits.`))));
}

function live(id) {
  const q = new URLSearchParams(location.search).get('q') || 'this app', K = { start: 'Start', search: 'Search', read: 'Read', test: 'Test', found: 'Found', miss: 'No luck', check: 'Check', wait: 'Waiting' };
  const log = h('ul', { class: 'log', 'aria-live': 'polite' }), end = h('div', { class: 'gap' });
  document.title = `Investigating ${q}`;
  mount(h('section', { class: 'top' }, h('h1', {}, `Investigating ${q}`), h('p', { class: 'lead' }, 'The agent reads official docs and checks live endpoints. Every quote it cites is matched against the page before the guide is published. You can leave this page open or come back to it.')), log, end);
  const es = new EventSource(`/api/investigations/${encodeURIComponent(id)}/events`);
  const stop = (text, sugg = []) => { es.close(); log.lastChild?.classList.remove('now'); end.replaceChildren(h('div', { class: 'note warn', role: 'alert' }, text), sugg.length ? h('p', {}, `Did you mean: ${sugg.join(', ')}?`) : '', ask([], sugg[0] || q)); };
  es.onmessage = m => {
    const e = JSON.parse(m.data);
    if (e.type === 'done') { es.close(); location.replace(`/g/${e.slug}`); return; }
    if (e.type === 'error') return stop(e.text);
    if (e.type === 'unidentified') return stop(e.text, e.did_you_mean);
    log.lastChild?.classList.remove('now');
    log.append(h('li', { class: `${e.type} now` }, h('span', { class: 'k' }, K[e.type] || e.type), h('span', {}, e.text)));
  };
  es.onerror = () => { if (es.readyState === EventSource.CLOSED) stop('This investigation is no longer available. The server may have restarted. Start it again below.'); };
}

async function guide(slug) {
  let g; try { g = await api(`/api/guides/${slug}`); } catch (e) {
    return mount(h('section', { class: 'top' }, h('h1', {}, e.status === 404 ? 'No guide here yet' : 'The guide did not load'), h('p', { class: 'lead' }, e.status === 404 ? 'Name the app and an agent will investigate it.' : e.message), h('div', { class: 'gap' }, ask([], slug.replace(/-/g, ' ')))));
  }
  const byId = new Map(g.claims.map(c => [c.id, c]));
  const refs = ids => (ids || []).map(i => byId.get(i)).filter(Boolean).map(c => h('a', { class: `ref ${c.basis}`, href: `#${c.id}`, title: c.text }, c.basis));
  const store = `runway:${g.slug}`; let done = {}; try { done = JSON.parse(localStorage.getItem(store)) || {}; } catch { /* storage blocked */ }
  const count = h('span', {}); const tally = () => { const n = g.steps.filter(s => done[s.title]).length; count.textContent = `${n} of ${g.steps.length} done`; };
  const copy = (label, text, plain) => { const b = h('button', { class: `btn ${plain ? 'plain' : ''}`, onclick: async () => { try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = 'Copying is blocked by the browser'; } setTimeout(() => b.textContent = label, 1800); } }, label); return b; };
  const OWNER = { agent: ['Agent', 'can do this'], human: ['You', 'must do this'], together: ['Agent drafts', 'you submit'] };
  const step = s => { const li = h('li', { class: done[s.title] ? 'did' : '' },
    h('input', { type: 'checkbox', 'aria-label': `Done: ${s.title}`, checked: !!done[s.title], onchange: e => { done[s.title] = e.target.checked; li.classList.toggle('did', e.target.checked); try { localStorage.setItem(store, JSON.stringify(done)); } catch { /* storage blocked */ } tally(); } }),
    h('div', { class: 'body' }, h('h3', {}, s.title), h('p', {}, s.detail, refs(s.evidence)), h('p', { class: 'small' }, h('strong', {}, 'Done when: '), s.done_when), safe(s.url) && h('p', { class: 'small' }, link(s.url), s.url_unverified && h('span', { class: 'dim' }, ' (link not opened during research)'))),
    h('div', { class: `who ${s.owner}` }, OWNER[s.owner][0], h('small', {}, OWNER[s.owner][1]), h('small', {}, `about ${mins([s.minutes, s.minutes])}`))); return li; };
  const phase = (p, t) => { const ss = g.steps.filter(s => s.phase === p); return ss.length ? [h('h3', { class: 'phase' }, t), h('ol', { class: 'steps' }, ss.map(step))] : []; };
  const n = b => g.claims.filter(c => b.includes(c.basis)).length, date = g.meta.generated_at.slice(0, 10), c = g.config;
  const how = k => k.recheck ? (k.recheck.found ? `Quote matched again on ${k.recheck.at.slice(0, 10)}` : `Recheck on ${k.recheck.at.slice(0, 10)}: ${k.recheck.note}`)
    : k.how || ({ quote_found: 'Quote matched against the page', probe_ok: 'Seen in a live check', no_probe: 'Agent said tested, but no successful check was recorded, so it was downgraded', page_not_read: 'Agent cited a page it had not read, so it was downgraded', quote_not_found: 'Quote was not on the cited page, so it was downgraded' }[k.check] || 'Reasoning, not a source');
  const again = h('button', { class: 'btn plain' }, 'Investigate again'), againMsg = h('div', { class: 'msg', role: 'status' });
  again.addEventListener('click', () => submit(g.meta.query || g.app, againMsg, again, [], true));
  document.title = `${g.app}: getting an OAuth app live`; tally();
  mount(
    h('section', { class: 'top' }, h('h1', {}, g.app), h('p', { class: 'lead' }, g.headline),
      h('div', { class: 'acts' }, copy('Copy brief for a coding agent', g.brief), copy('Copy link', `${location.origin}/g/${g.slug}`, true), h('a', { class: 'btn plain', href: `/g/${g.slug}.md` }, 'View as Markdown'), g.meta.origin === 'live' && again), g.meta.origin === 'live' && againMsg,
      h('p', { class: 'small dim gap' }, `${g.meta.origin === 'live' ? `Generated by an agent${g.meta.model ? ` (${g.meta.model})` : ''} on ${date}${g.meta.seconds ? ` in ${Math.max(1, Math.round(g.meta.seconds / 60))} min` : ''}` : `Researched ${date}`}. Of ${g.claims.length} claims, ${n(['tested'])} tested live, ${n(['documented'])} documented, ${n(['inferred', 'unknown'])} inferred or unknown.`)),
    g.meta.launch_unread && h('div', { class: 'note warn' }, h('strong', {}, 'Approval was not researched. '), 'The agent did not open a page about review or publishing. Treat the approval step and any wait as unknown.'),
    g.thin && !g.meta.launch_unread && h('div', { class: 'note warn' }, h('strong', {}, 'This guide is short. '), 'The agent found little it could back with a source, so important requirements may be missing. Investigate again, or check the provider\'s docs before you rely on it.'),
    g.composio?.managed && h('div', { class: 'note' }, h('strong', {}, 'You may be able to skip this. '), `Composio lists a managed OAuth app for ${g.composio.toolkit} (as of ${g.composio.as_of}). Set up your own if you need your name on the consent screen, custom scopes or your own rate limits. `, link(g.composio.source, 'See the directory')),
    g.oauth_support !== 'yes' && h('div', { class: 'note warn' }, { partial: 'OAuth covers only part of what this provider offers.', no: 'This provider does not appear to offer OAuth. The steps below cover the alternative.', unknown: 'It is not clear that this provider offers OAuth. See what was not established, below.' }[g.oauth_support]),
    h('section', { class: 'board' }, axis('Who can connect'), g.routes.map(r => h('div', { class: 'row' }, h('div', { class: 'txt' }, h('h3', {}, r.name), h('p', {}, r.for_whom)), h('div', {}, lane(r), h('p', { class: 'small gap' }, h('strong', {}, GATE[r.gate][0].toUpperCase() + GATE[r.gate].slice(1) + '. '), [r.wait_note, r.limits].filter(Boolean).join(' '), refs(r.evidence))))), key()),
    h('section', { class: 'sect' }, h('h2', {}, 'Have ready'), h('ul', { class: 'list' }, g.before_you_start.map(x => h('li', {}, x)))),
    h('section', { class: 'sect' }, h('h2', {}, 'Steps'), h('p', { class: 'dim' }, count, '. Ticks are saved in this browser.'), phase('build', 'Get it working'), phase('launch', 'Get it live')),
    h('section', { class: 'sect' }, h('h2', {}, 'If you get stuck'), h('dl', { class: 'gap' }, g.blockers.map(b => [h('dt', {}, b.symptom), h('dd', {}, b.fix, refs(b.evidence))])),
      g.escalation.message && [h('h3', { class: 'phase' }, 'Message to send the provider'), h('pre', {}, g.escalation.message), h('div', { class: 'acts', style: { alignItems: 'center' } }, copy('Copy message', g.escalation.message, true), safe(g.escalation.where) ? h('span', {}, link(g.escalation.where), g.escalation.where_unverified && h('span', { class: 'dim small' }, ' (link not opened during research)')) : h('span', { class: 'dim' }, 'No official contact page found'))]),
    h('section', { class: 'sect' }, h('h2', {}, 'Settings'), h('div', { class: 'scroll gap' }, h('table', {}, [['Create the app', c.console_url], ['Authorize URL', c.authorize_url], ['Token URL', c.token_url], ['Redirect URIs', c.redirect_rules], ['Token lifetime', c.token_lifetime], ['PKCE', c.pkce]].filter(x => x[1]).map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, k), h('td', {}, k === 'Create the app' ? link(v) : v))))),
      c.scopes.length > 0 && h('div', { class: 'scroll gap' }, h('table', {}, h('tr', {}, ['Scope', 'What an agent uses it for', 'Approval it triggers'].map(t => h('th', { scope: 'col' }, t))), c.scopes.map(s => h('tr', {}, h('td', {}, h('code', {}, s.name)), h('td', {}, s.use), h('td', {}, s.gate)))))),
    g.open_questions.length > 0 && h('section', { class: 'sect' }, h('h2', {}, 'Not established'), h('dl', { class: 'gap' }, g.open_questions.map(q => [h('dt', {}, q.question), h('dd', {}, q.how_to_resolve)]))),
    h('section', { class: 'sect' }, h('h2', {}, 'Evidence'), h('p', { class: 'dim' }, 'Documented means an official page says it. Tested means a live check showed it. Treat the rest as unconfirmed.'),
      h('div', { class: 'scroll' }, h('table', { class: 'ev' }, g.claims.map(k => h('tr', { id: k.id }, h('td', {}, h('span', { class: `verdict ${k.basis}` }, k.basis[0].toUpperCase() + k.basis.slice(1))), h('td', {}, k.text, k.quote && h('div', { class: 'small' }, `“${k.quote}”`), h('div', { class: 'small dim' }, how(k), safe(k.source_url) && ['. ', link(k.source_url, new URL(k.source_url).host)])))))),
      g.probes?.length > 0 && [h('h3', { class: 'phase' }, 'Live checks'), h('div', { class: 'scroll' }, h('table', {}, g.probes.map(p => h('tr', {}, h('td', {}, p.kind === 'registration' ? 'Client registration' : `OAuth metadata, ${p.host || ''}`), h('td', {}, p.kind === 'registration' ? (p.ok ? `Issued a client with no human step.${p.cleaned_up ? ' Deleted afterwards.' : ' The test client was not deleted.'}` : `Refused (${p.status}). ${p.error || ''}`) : p.metadata ? `Found at ${p.metadata.found_at}. ${p.metadata.registration_endpoint ? 'It advertises self-registration, which was not attempted in this check.' : 'No self-registration endpoint.'} PKCE: ${p.metadata.pkce?.join(', ') || 'not listed'}.` : p.ok ? 'No metadata published. The documented endpoints respond.' : 'Nothing found.'), h('td', {}, (p.at || '').slice(0, 10))))))]));
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

const [, area, id] = location.pathname.split('/');
(async () => area === "g" ? guide(id) : area === "live" ? live(id) : home())().catch(e => mount(h("div", { class: "note warn gap" }, `This page did not load. ${e.message}`)));
