import { request } from './net.js';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…' };
const decode = s => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});

// Reads the whole document, not just what is visible. Provider help pages hide the important part
// (Google's 7-day test-token expiry, for one) inside collapsed sections.
export function htmlToText(html) {
  return decode(html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(\/?)(p|div|li|tr|h[1-6]|br|section|article|td|th|pre|ul|ol|table)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

export function extractLinks(html, base) {
  const out = new Map();
  for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)[^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const u = new URL(decode(m[1]), base);
      const label = htmlToText(m[2]).replace(/\s+/g, ' ').slice(0, 70);
      if (/^https?:$/.test(u.protocol) && label && !out.has(u.href)) out.set(u.href, label);
    } catch { /* bad href */ }
  }
  return [...out].map(([url, label]) => ({ url, label }));
}

export function markdownLinks(text, base) {
  const out = new Map();
  for (const m of text.matchAll(/\[([^\]\n]{1,120})\]\(([^)\s]+)[^)]*\)/g)) {
    try { const u = new URL(m[2], base); if (/^https?:$/.test(u.protocol) && !out.has(u.href)) out.set(u.href, m[1].slice(0, 70)); } catch { /* bad link */ }
  }
  return [...out].map(([url, label]) => ({ url, label }));
}

const RELEVANT = /oauth|auth|app|review|verif|publish|market|partner|scope|token|credential|develop|submit|approv|production|beta|distribut|api/i;
const THIN = 400;

export async function fetchPage(url, opts = {}) {
  let res = await request(url, opts);
  let isHtml = /html/i.test(res.headers['content-type'] || '') || /^\s*<(!doctype|html)/i.test(res.text);
  let text = isHtml ? htmlToText(res.text) : res.text.trim();
  let note;
  if (res.status < 400 && isHtml && text.length < THIN) {
    // Client-rendered docs. Many docs hosts also serve plain markdown at the same path.
    try {
      const md = await request(new URL(res.url).origin + new URL(res.url).pathname.replace(/\/$/, '') + '.md', opts);
      if (md.status === 200 && !/^\s*</.test(md.text) && md.text.length > THIN) { res = md; text = md.text; isHtml = false; }
    } catch { /* keep the thin page */ }
    if (text.length < THIN) note = 'This page is rendered by JavaScript, so its text could not be read. Do not guess what it says: find another official source or list it as unknown.';
  }
  const links = (isHtml ? extractLinks(res.text, res.url) : markdownLinks(res.text, res.url)).filter(l => RELEVANT.test(l.url + l.label)).slice(0, 45);
  return { url: res.url, requested: url, status: res.status, text, links, note };
}

// When an address does not exist, offer real ones from the same site: its llms.txt index, sitemap, or home page.
export async function realPages(url, opts = {}) {
  const origin = new URL(url).origin, rank = l => /oauth|authoriz/i.test(l.url + l.label) ? 0 : /review|publish|distribut|submi|verif|beta/i.test(l.url + l.label) ? 1 : 2;
  for (const path of ['/llms.txt', '/sitemap.xml', '/docs', '/']) {
    try {
      const r = await request(origin + path, { ...opts, timeout: 8000 });
      if (r.status !== 200) continue;
      const found = path === '/sitemap.xml' ? [...r.text.matchAll(/<loc>\s*([^<\s]+)/g)].map(m => ({ url: decode(m[1]), label: '' }))
        : /^\s*</.test(r.text) ? extractLinks(r.text, r.url) : markdownLinks(r.text, r.url);
      // Large sites split llms.txt into one index per topic (Zoom does). Open the OAuth and review ones.
      const nested = found.filter(l => /\/llms\.txt$/.test(l.url) && new URL(l.url).origin === origin);
      const wanted = [0, 1].flatMap(n => nested.filter(l => rank(l) === n).slice(0, 3));
      const inner = await Promise.all(wanted.map(async l => {
        try { const x = await request(l.url, { ...opts, timeout: 8000 }); return x.status === 200 ? markdownLinks(x.text, x.url) : []; } catch { return []; }
      }));
      const pages = [...new Map([...inner.flat(), ...found].filter(l => !/\/llms\.txt$/.test(l.url)).map(l => [l.url, l])).values()];
      const good = pages.filter(l => /^https?:/.test(l.url) && RELEVANT.test(new URL(l.url).pathname + l.label) && !/\.xml$/.test(l.url));
      // Half for setup, half for review, so one topic cannot crowd out the other.
      const top = [0, 1, 2].flatMap(n => good.filter(l => rank(l) === n).slice(0, n === 2 ? 5 : 12));
      if (top.length >= 3) return top;
    } catch { /* try the next index */ }
  }
  return [];
}

// Real documentation pages for a product, found before the model has a chance to guess any.
export async function findDocs(origins, opts = {}) {
  const lists = await Promise.all(origins.map(o => realPages(o, opts).catch(() => [])));
  return lists.find(l => l.some(x => /oauth|authoriz/i.test(x.url + x.label))) || lists.find(l => l.length) || [];
}
