// The only way this app touches a provider's site. URLs come from users and from a model,
// so every hop is resolved and checked before we connect (SSRF guard).
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';

const UA = 'OAuthRunway/1.0 (OAuth setup research; reads public docs only)';
const MAX_BYTES = 2_500_000;

const blocked = new net.BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(ip, bits, 'ipv4');

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) return blocked.check(ip, 'ipv4');
  // Only global unicast IPv6 (2000::/3) is allowed; 6to4 and Teredo can wrap private IPv4 addresses.
  const v6 = ip.toLowerCase();
  return !/^[23]/.test(v6) || v6.startsWith('2002:') || /^2001:0{0,4}:/.test(v6);
}

function safeLookup(hostname, options, cb) {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some(a => isPrivateIp(a.address))) return cb(new Error('address not allowed'));
    options.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
  });
}

export function checkUrl(raw, { allowPrivate = false } = {}) {
  const u = new URL(raw);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('only http(s) URLs are allowed');
  if (u.username || u.password) throw new Error('credentials in URLs are not allowed');
  if (allowPrivate) return u;
  if (u.port && !['80', '443'].includes(u.port)) throw new Error('port not allowed');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) ? isPrivateIp(host) : !host.includes('.')) throw new Error('address not allowed');
  return u;
}

function once(u, { method, headers, body, timeout, allowPrivate }) {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method, ...(allowPrivate ? {} : { lookup: safeLookup }),
      headers: { 'user-agent': UA, accept: 'text/html,application/json,text/markdown,text/plain;q=0.9,*/*;q=0.5', 'accept-encoding': 'gzip, br', ...headers },
    }, res => {
      const enc = res.headers['content-encoding'];
      const stream = enc === 'gzip' ? res.pipe(zlib.createGunzip()) : enc === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res;
      const chunks = []; let size = 0;
      const done = () => { clearTimeout(timer); resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }); };
      stream.on('data', c => { size += c.length; if (size > MAX_BYTES) { done(); req.destroy(); } else chunks.push(c); });
      stream.on('end', done);
      stream.on('error', reject); res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error('timed out')), timeout);
    req.on('error', e => { clearTimeout(timer); reject(e); });
    req.end(body);
  });
}

export async function request(raw, { method = 'GET', headers = {}, body, timeout = 12_000, follow = true, allowPrivate = false } = {}) {
  let u = checkUrl(raw, { allowPrivate });
  for (let hop = 0; hop < 6; hop++) {
    const res = await once(u, { method, headers, body, timeout, allowPrivate });
    if (follow && method === 'GET' && res.status >= 300 && res.status < 400 && res.headers.location) {
      u = checkUrl(new URL(res.headers.location, u).href, { allowPrivate });
      continue;
    }
    return { ...res, url: u.href };
  }
  throw new Error('too many redirects');
}
