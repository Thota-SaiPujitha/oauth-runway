// The model proposes evidence; this code decides whether to believe it.
export const norm = s => s.normalize('NFKC').replace(/[‘’`]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, '-').replace(/[\u200b\u200c\u200d\ufeff]/g, '')
  .replace(/[*_]{2}|`/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
export const urlKey = u => { try { const x = new URL(u); return (x.host + x.pathname).replace(/^www\./, '').replace(/\/$/, '').toLowerCase() + x.search; } catch { return ''; } };

export function quoteFound(quote, text) {
  const q = norm(quote).replace(/^["'.]+|["'.]+$/g, '');
  return q.split(' ').length >= 3 && norm(text).includes(q);
}

// "The provider publishes no review time" means nothing unless the agent opened a page where one would be.
const LAUNCH = /review|publish|distribut|marketplace|verif|submi|partner|production|listing|go-?live|launch|approv|certif|beta/i;
export const isLaunchLink = l => { try { return LAUNCH.test(new URL(l.url).pathname) || LAUNCH.test(l.label || ''); } catch { return false; } };
export function readLaunchPage(pages) {
  return [...pages].some(([key, text]) => {
    const path = key.slice(key.indexOf('/'));
    if (/llms\.txt$/.test(path)) return false; // an index names review pages but is not one
    if (key.includes('/') && LAUNCH.test(path)) return true;
    return /\/\d+$/.test(path) && /(review|verification|approval) (process|time|takes|requirements|can)/i.test(text); // help centres with numbered pages
  });
}

// Without a review page there is no basis for any verdict on approval, wherever the model wrote it.
export function withdrawApproval(g) {
  return { ...g,
    headline: `Setup steps for ${g.app}. Whether customers can connect without approval, and how long that takes, is not known yet.`,
    routes: g.routes.map(r => r.gate === 'none' ? r : { ...r, wait_days: null, wait_unresearched: true, wait_note: 'Unknown. The agent did not open a page about review times.' }) };
}

export function checkClaim(c, { pages, probes }) {
  if (c.basis === 'tested') {
    const p = probes.get(c.probe_id);
    return p?.ok ? { ...c, check: 'probe_ok' } : { ...c, basis: 'inferred', check: 'no_probe', was: 'tested' };
  }
  if (c.basis === 'documented') {
    const page = pages.get(urlKey(c.source_url));
    if (!page) return { ...c, basis: 'inferred', check: 'page_not_read', was: 'documented' };
    if (!quoteFound(c.quote || '', page)) return { ...c, quote: '', basis: 'inferred', check: 'quote_not_found', was: 'documented' };
    return { ...c, check: 'quote_found' };
  }
  return { ...c, quote: '' };
}

export function checkGuide(guide, ctx) {
  const claims = guide.claims.map(c => checkClaim(c, ctx));
  const ids = new Set(claims.map(c => c.id));
  const keep = x => ({ ...x, evidence: x.evidence.filter(id => ids.has(id)) });
  const seenHosts = new Set([...ctx.seen].map(u => { try { return new URL(u).host; } catch { return ''; } }));
  const steps = guide.steps.map(s => {
    let ok = !s.url;
    try { ok ||= ctx.seen.has(s.url) || ctx.pages.has(urlKey(s.url)) || seenHosts.has(new URL(s.url).host); } catch { return keep({ ...s, url: '' }); }
    return keep(ok ? s : { ...s, url_unverified: true });
  });
  return { ...guide, claims, steps, routes: guide.routes.map(keep), blockers: guide.blockers.map(keep) };
}
