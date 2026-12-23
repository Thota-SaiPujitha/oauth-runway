import { request } from './net.js';

// "notion" for both notion.so and developers.notion.com. Products and their docs often use different endings.
export function siteName(host) {
  const parts = String(host || '').replace(/^https?:\/\//, '').replace(/[:/].*$/, '').toLowerCase().split('.');
  const two = parts.length > 2 && /^(co|com|org|net|ac|gov)$/.test(parts.at(-2)) && parts.at(-1).length === 2;
  const base = parts.slice(two ? -3 : -2);
  return { name: base[0], base: base.join('.') };
}

const short = e => String(e?.message || e).slice(0, 120);

// Reads public OAuth metadata (RFC 8414, OpenID Connect discovery, RFC 9728). Creates nothing.
export async function probeOAuth({ host, authorize_url, token_url }, opts = {}) {
  const clean = String(host || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase();
  const checks = []; let metadata = null;
  if (clean) {
    const base = clean.replace(/^(www|docs|developers?|api|mcp|auth|accounts)\./, '');
    const hosts = [...new Set([clean, `mcp.${base}`, `auth.${base}`, `accounts.${base}`, `api.${base}`, base])];
    const paths = ['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration'];
    const scheme = opts.allowPrivate ? 'http' : 'https';
    const found = await Promise.all((opts.allowPrivate ? [clean] : hosts).flatMap(h => paths.map(async p => {
      const url = `${scheme}://${h}${p}`;
      try {
        const r = await request(url, { ...opts, timeout: 7000 });
        let j; try { j = JSON.parse(r.text); } catch { /* not JSON */ }
        const ok = r.status === 200 && !!(j?.authorization_endpoint || j?.token_endpoint);
        return { url, status: r.status, ok, j };
      } catch (e) { return { url, ok: false, error: short(e) }; }
    })));
    for (const { j, ...c } of found) checks.push(c);
    const hits = found.filter(f => f.ok);
    const best = hits.find(f => f.j.registration_endpoint) || hits[0];
    if (best) {
      const j = best.j;
      metadata = {
        found_at: best.url, issuer: j.issuer, authorization_endpoint: j.authorization_endpoint, token_endpoint: j.token_endpoint,
        registration_endpoint: j.registration_endpoint || null, grant_types: j.grant_types_supported,
        pkce: j.code_challenge_methods_supported || null, client_auth: j.token_endpoint_auth_methods_supported,
        scopes: j.scopes_supported?.slice(0, 40), client_id_metadata_document: j.client_id_metadata_document_supported ?? null,
      };
    }
  }
  for (const [label, url] of [['authorize_url', authorize_url], ['token_url', token_url]]) {
    if (!url) continue;
    try {
      const r = await request(url, { ...opts, follow: false, timeout: 7000 });
      checks.push({ label, url, status: r.status, ok: r.status !== 404 && r.status < 500 });
    } catch (e) { checks.push({ label, url, ok: false, error: short(e) }); }
  }
  return { ok: !!metadata || checks.some(c => c.ok), at: new Date().toISOString(), metadata, checks };
}

// RFC 7591 dynamic registration: a real setup attempt that leaves a client behind at the provider,
// so it runs only when an operator turns it on. Credentials are never returned, logged or stored.
export async function attemptRegistration(registration_endpoint, opts = {}) {
  const at = new Date().toISOString();
  const r = await request(registration_endpoint, {
    ...opts, method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ client_name: 'OAuth Runway setup check', redirect_uris: ['http://localhost:8787/callback'], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }),
  });
  let j = {}; try { j = JSON.parse(r.text); } catch { /* not JSON */ }
  const ok = r.status < 300 && !!j.client_id;
  let cleaned_up = false;
  if (ok && j.registration_client_uri && j.registration_access_token) {
    try {
      const d = await request(j.registration_client_uri, { ...opts, method: 'DELETE', headers: { authorization: `Bearer ${j.registration_access_token}` } });
      cleaned_up = d.status < 300;
    } catch { /* report as not cleaned up */ }
  }
  return { ok, at, endpoint: registration_endpoint, status: r.status, client_id_issued: !!j.client_id, client_secret_issued: !!j.client_secret, cleaned_up, error: ok ? undefined : String(j.error_description || j.error || '').slice(0, 200) };
}
