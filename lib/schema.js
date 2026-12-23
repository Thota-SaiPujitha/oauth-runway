export const GATES = {
  none: 'No approval', usage_cap: 'Works, with a cap', self_serve_form: 'Form to clear', review: 'Provider review',
  security_assessment: 'Security assessment', partner_approval: 'Partner approval', closed: 'Not open',
};
export const BASIS = ['tested', 'documented', 'inferred', 'unknown'];

const str = (description) => ({ type: 'string', description });
const arr = (items, description) => ({ type: 'array', items, description });
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
const evidence = arr({ type: 'string' }, 'ids of the claims that support this');
const range = d => ({ type: ['array', 'null'], items: { type: 'number' }, minItems: 2, maxItems: 2, description: d });

export const guideSchema = obj({
  app: str('Product name'),
  website: str('Official website, https URL'),
  headline: str('One sentence, under 25 words: how long until real users can connect, and the main thing in the way'),
  oauth_support: { type: 'string', enum: ['yes', 'partial', 'no', 'unknown'] },
  routes: arr(obj({
    name: str('Short name, e.g. "Your own workspace" or "Any customer"'),
    for_whom: str('Who can connect on this route'),
    gate: { type: 'string', enum: Object.keys(GATES) },
    hands_on_minutes: range('[min, max] minutes of actual work. Your estimate.'),
    wait_days: range('[min, max] calendar days waiting on the provider. Convert business days first: 5 business days is 7 calendar days. [0,0] if none. null when the provider publishes no figure. Never invent one.'),
    wait_note: str('What the provider says about timing, or that it says nothing'),
    limits: str('Caps or catches on this route. Empty string if none.'),
    primary: { type: 'boolean', description: 'true on exactly one route: the one for letting external customers connect' },
    evidence,
  }), '1 to 4 routes, quickest first'),
  before_you_start: arr({ type: 'string' }, 'Things to have ready: accounts, plan tier, admin role, domain, privacy policy'),
  steps: arr(obj({
    phase: { type: 'string', enum: ['build', 'launch'] },
    title: str('Imperative'), detail: str('What to do and why it matters. Name exact menu items and fields.'),
    owner: { type: 'string', enum: ['agent', 'human', 'together'], description: 'agent: a coding agent can do it with no login or legal decision. human: needs sign-in, identity, payment, terms or judgment. together: agent drafts, human submits.' },
    minutes: { type: 'number' }, url: str('Where to do it, or empty string'), done_when: str('Observable check that the step worked'), evidence,
  }), '4 to 10 steps in order'),
  config: obj({
    console_url: str('Where the OAuth app is created'), authorize_url: str('or empty string'), token_url: str('or empty string'),
    redirect_rules: str('HTTPS, localhost, count, matching rules'), token_lifetime: str('Access and refresh token behaviour'), pkce: str('Support and method'),
    scopes: arr(obj({ name: str(''), use: str('What an agent would use it for'), gate: str('What approval it triggers, or "none"') })),
  }),
  blockers: arr(obj({ symptom: str('What the developer sees'), fix: str('What to do next'), evidence }), '3 to 6 likely blockers'),
  escalation: obj({ where: str('Official support or partner contact page URL, or empty string'), message: str('Short message the developer can send, with [placeholders]') }),
  claims: arr(obj({
    id: str('c1, c2, ...'), text: str('One checkable fact'),
    basis: { type: 'string', enum: BASIS, description: 'tested: a probe in this run showed it. documented: an official page you fetched says it. inferred: your reasoning. unknown: could not establish.' },
    source_url: str('Page you fetched, or empty string'),
    quote: str('For documented claims: 4 to 14 words copied exactly from that page. Otherwise empty string.'),
    probe_id: str('For tested claims: the probe id. Otherwise empty string.'),
  }), 'Every time, limit, gate and requirement in the guide needs a claim'),
  open_questions: arr(obj({ question: str(''), how_to_resolve: str('') }), 'What you could not establish'),
});

function walk(schema, v, path, errs) {
  const types = [].concat(schema.type);
  if (v === null && types.includes('null')) return;
  const t = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
  if (!types.includes(t)) return void errs.push(`${path || 'guide'}: expected ${types.join(' or ')}, got ${t}`);
  if (schema.enum && !schema.enum.includes(v)) errs.push(`${path}: "${v}" is not one of ${schema.enum.join(', ')}`);
  if (t === 'array') {
    if (schema.minItems && (v.length < schema.minItems || v.length > schema.maxItems)) errs.push(`${path}: needs ${schema.minItems} items`);
    v.forEach((x, i) => walk(schema.items, x, `${path}[${i}]`, errs));
  }
  if (t === 'object') {
    for (const k of schema.required || []) if (!(k in v)) errs.push(`${path ? path + '.' : ''}${k}: missing`);
    for (const [k, s] of Object.entries(schema.properties)) if (k in v) walk(s, v[k], path ? `${path}.${k}` : k, errs);
  }
}

export function validateGuide(g) {
  const errs = []; walk(guideSchema, g, '', errs);
  if (errs.length) return errs;
  if (!g.app.trim()) errs.push('app: empty');
  if (!g.steps.length) errs.push('steps: empty');
  if (!g.routes.length) errs.push('routes: empty');
  else if (g.routes.filter(r => r.primary).length !== 1) errs.push('routes: exactly one route must have primary=true');
  for (const r of g.routes) for (const k of ['hands_on_minutes', 'wait_days']) if (r[k] && !(r[k][0] >= 0 && r[k][1] >= r[k][0])) errs.push(`route "${r.name}": ${k} must be [min, max]`);
  return errs;
}

// Providers quote business days and the time axis uses calendar days. Models copy the number across
// unconverted (the first live Notion run did), so convert whenever the note shows that happened.
export function toCalendarDays(r) {
  if (!r.wait_days) return r;
  const text = `${r.wait_note} ${r.limits}`, cal = n => Math.ceil(n * 7 / 5);
  for (const m of text.matchAll(/(?:(\d+)\s*(?:-|–|to)\s*)?(\d+)\s*(?:business|working)\s+days/gi)) {
    const max = +m[2], min = m[1] ? +m[1] : null;
    if (max && r.wait_days[1] === max && (min === null || r.wait_days[0] === min)) return { ...r, wait_days: [cal(r.wait_days[0]), cal(max)] };
  }
  return r;
}

// Difficulty is a fixed rule, not the model's opinion, so guides stay comparable.
export function routeLevel(r) {
  if (r.gate === 'closed') return 'closed';
  if (r.gate === 'partner_approval' || r.gate === 'security_assessment') return 'hard';
  if (r.gate === 'review') return r.wait_days && r.wait_days[1] <= 21 ? 'moderate' : 'hard';
  if (r.gate === 'usage_cap' || r.gate === 'self_serve_form') return 'moderate';
  return r.hands_on_minutes && r.hands_on_minutes[1] > 120 ? 'moderate' : 'easy';
}

// True quotes do not make a useful guide. This catches a run that stopped researching too early.
export function thinSpots(g) {
  if (g.oauth_support === 'no') return [];
  const backed = g.claims.filter(c => c.basis === 'documented' || c.basis === 'tested').length, out = [];
  if (backed < 6) out.push(`only ${backed} claims are backed by a source; aim for at least 8`);
  if (g.steps.length < 4) out.push(`only ${g.steps.length} steps; cover the path from creating the app to a customer connecting`);
  if (g.blockers.length < 3) out.push(`only ${g.blockers.length} blockers; cover the likely failures`);
  if (g.meta?.launch_unread) out.push('no page about review or publishing was opened');
  return out;
}

export const slugify = s => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
