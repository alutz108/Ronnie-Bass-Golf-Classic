// Ronnie Bass Classic score alerts.
// The app tells this sender "something changed, go look" (/look). It then reads the same public scores everyone can see, works out
// whether a big moment happened, and sends it to every phone that turned alerts on. It never writes to the event, and it holds no
// event codes, so a stranger calling it can at most make it look again.
import { readEvent, moments } from './moments.js';
import { newKeys, vapid, encrypt, b64u } from './push.js';

const MAX_PHONES = 45;      // the free plan allows 50 outgoing requests per run
const GAP = 4000;           // look at most every 4 seconds
const FOLLOW = 20 * 60000;  // keep checking once a minute for 20 minutes after the last news, in case a "go look" got lost on a bad signal
const DAY_CAP = 1000;       // looks per day (each one costs about 14 database reads; the free Firebase plan allows 50,000 a day)
const HOSTS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const idOf = async e => b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(e)));
const okEndpoint = e => { try { const u = new URL(e); return u.protocol === 'https:' && e.length < 1000 && HOSTS.some(h => h.test(u.hostname)); } catch (x) { return false; } };

export default {
  async fetch(req, env) {
    const cors = { 'access-control-allow-origin': env.APP_ORIGIN, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', 'vary': 'origin' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res; try { res = await env.ALERTS.get(env.ALERTS.idFromName('event')).fetch(req); } catch (e) { res = json({ error: 'try again' }, 503); }
    res = new Response(res.body, res); for (const k in cors) res.headers.set(k, cors[k]); return res;
  }
};

export class Alerts {
  constructor(ctx, env) { this.db = ctx.storage; this.env = env; this.busy = null; this.jwt = {}; }
  async keys() { let k = await this.db.get('keys'); if (!k) { k = await newKeys(); await this.db.put('keys', k); } return k; }
  async phones() { return [...(await this.db.list({ prefix: 'sub:' })).values()]; }

  async fetch(req) {
    const u = new URL(req.url), path = u.pathname.replace(/\/+$/, '') || '/';
    if (req.method === 'GET' && path === '/key') return json({ key: (await this.keys()).pub });
    if (req.method === 'GET' && path === '/') {
      const n = (await this.phones()).length, l = await this.db.get('last');
      return new Response('Ronnie Bass Classic alerts are running.\n\nAddress to give Claude: ' + u.origin + '\n\nPhones with alerts on: ' + n + '\nLast look at the scores: ' + (l ? new Date(l.t).toUTCString() + (l.err ? ' (could not read the scores: ' + l.err + ')' : '') : 'not yet') + '\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
    if (req.method !== 'POST') return json({ error: 'not found' }, 404);
    if (path === '/look') { await this.look(); return json({ ok: true }); }
    let b; try { const t = await req.text(); if (t.length > 4000) throw 0; b = JSON.parse(t); } catch (e) { return json({ error: 'bad request' }, 400); }
    if (path === '/subscribe') {
      const s = b && b.sub, k = s && s.keys;
      if (!s || !okEndpoint(s.endpoint) || !k || !/^[\w-]{80,100}$/.test(k.p256dh || '') || !/^[\w-]{20,30}$/.test(k.auth || '')) return json({ error: 'bad request' }, 400);
      const id = 'sub:' + await idOf(s.endpoint);
      if (!(await this.db.get(id)) && (await this.phones()).length >= MAX_PHONES) return json({ error: 'full' }, 409);
      await this.db.put(id, { endpoint: s.endpoint, p256dh: k.p256dh, auth: k.auth, t: Date.now() });
      if (!(await this.db.get('state'))) await this.look(); // take a first reading now, so what already happened is not news
      return json({ ok: true });
    }
    if (path === '/unsubscribe') { if (b && typeof b.endpoint === 'string') await this.db.delete('sub:' + await idOf(b.endpoint)); return json({ ok: true }); }
    if (path === '/test') {
      const id = b && typeof b.endpoint === 'string' ? 'sub:' + await idOf(b.endpoint) : '', p = id && await this.db.get(id);
      if (!p) return json({ error: 'not on' }, 404);
      if (Date.now() - (p.test || 0) < 8000) return json({ error: 'wait' }, 429);
      await this.db.put(id, { ...p, test: Date.now() });
      const r = await this.send(p, { title: 'Alerts are on', body: 'This is how a score alert looks on this phone.' });
      return r.ok ? json({ ok: true }) : json({ error: 'refused', status: r.status }, 502);
    }
    return json({ error: 'not found' }, 404);
  }

  // look now, or a moment later if we only just looked; then keep following for a while
  async look() {
    const now = Date.now(); await this.db.put('until', now + FOLLOW);
    const l = await this.db.get('last');
    if (this.busy || (l && now - l.t < GAP)) { const at = await this.db.getAlarm(); if (!at || at > now + GAP) await this.db.setAlarm(now + GAP); return; }
    await this.check(); const at = await this.db.getAlarm(); if (!at) await this.db.setAlarm(Date.now() + 60000);
  }
  async alarm() { await this.check(); if (Date.now() < (await this.db.get('until') || 0)) await this.db.setAlarm(Date.now() + 60000); }
  check() { return this.busy || (this.busy = this.run().catch(async e => { await this.db.put('last', { t: Date.now(), err: String(e && e.message || e).slice(0, 80) }); }).finally(() => { this.busy = null; })); }

  async run() {
    const day = new Date().toISOString().slice(0, 10), c = await this.db.get('count'), n = c && c.day === day ? c.n : 0;
    if (n >= DAY_CAP) return; await this.db.put('count', { day, n: n + 1 });
    const base = 'https://firestore.googleapis.com/v1/projects/' + this.env.PROJECT + '/databases/(default)/documents/';
    const get = async p => { const r = await fetch(base + p); if (!r.ok) throw new Error('database answered ' + r.status); return r.json(); };
    const [m, meta] = await Promise.all([get('match?pageSize=20&mask.fieldPaths=struct'), get('meta/main?mask.fieldPaths=j')]);
    const docs = (m.documents || []).map(d => ({ id: d.name.split('/').pop(), struct: d.fields && d.fields.struct && d.fields.struct.stringValue })).filter(d => d.struct);
    const prev = await this.db.get('state'), out = moments(prev || { sent: {}, champ: null }, readEvent(docs, meta.fields && meta.fields.j && meta.fields.j.stringValue));
    if (!prev) out.alert = null; // the first reading only takes stock
    await this.db.put('state', out.state); await this.db.put('last', { t: Date.now() }); // remember first, then send: a crash can lose an alert but never repeats one
    if (out.alert) await Promise.all((await this.phones()).map(p => this.send(p, out.alert)));
  }

  async send(p, msg) {
    try {
      const origin = new URL(p.endpoint).origin, k = await this.keys(); let j = this.jwt[origin];
      if (!j || Date.now() - j.t > 6 * 3600000) j = this.jwt[origin] = { t: Date.now(), v: await vapid(k, origin, this.env.APP_URL) };
      const r = await fetch(p.endpoint, { method: 'POST', headers: { authorization: j.v, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '1800', urgency: 'high' }, body: await encrypt(JSON.stringify({ title: msg.title, body: msg.body }), p.p256dh, p.auth) });
      if (r.status === 404 || r.status === 410) await this.db.delete('sub:' + await idOf(p.endpoint)); // that phone turned alerts off or removed the app
      return { ok: r.ok, status: r.status };
    } catch (e) { return { ok: false, status: 0 }; }
  }
}
