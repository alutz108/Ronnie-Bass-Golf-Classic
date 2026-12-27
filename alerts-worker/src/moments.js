// Works out the big moments from the public match records: a nine or a match decided, and the team that clinches the cup.
// Pure functions: no network and no storage, so they can be tested on their own.
const SEG = ['front nine', 'back nine', 'match'];
const FR = { 0.25: '\u00bc', 0.5: '\u00bd', 0.75: '\u00be' };
export const pts = x => { const w = Math.floor(x), f = FR[x - w] || ''; return f ? (w ? w + f : f) : String(w); };
const join = a => a.length < 3 ? a.join(' & ') : a.slice(0, -1).join(', ') + ' & ' + a[a.length - 1];

// docs: [{id:'m0', struct:'{"d":"Friday",...}'}], meta: the roster record's JSON text
export function readEvent(docs, meta) {
  let teams = [{ n: 'Team Lutz', p: [] }, { n: 'Team Guad', p: [] }], event = 'Ronnie Bass Classic';
  try { const j = JSON.parse(meta); if (Array.isArray(j.teams) && j.teams.length === 2) teams = j.teams; if (j.event) event = String(j.event); } catch (e) { }
  const matches = [];
  for (const d of docs) {
    const i = /^m(\d+)$/.exec(d.id); if (!i) continue;
    try { const m = JSON.parse(d.struct); if (m && Array.isArray(m.s) && Array.isArray(m.l) && Array.isArray(m.pv)) matches.push({ i: +i[1], d: m.d, l: m.l, pv: m.pv.map(Number), s: m.s.map(x => x && /^[ABH]$/.test(x.w) ? x.w : null) }); } catch (e) { }
  }
  matches.sort((a, b) => a.i - b.i);
  const c = {}; matches.forEach(m => { c[m.d] = (c[m.d] || 0) + 1; m.no = c[m.d]; });
  return { teams, event, matches };
}
export function tally(matches) {
  let a = 0, b = 0, all = 0, open = 0;
  matches.forEach(m => m.pv.forEach((p, k) => { all += p; const w = m.s[k]; if (!w) open += p; else if (w === 'H') { a += p / 2; b += p / 2; } else if (w === 'A') a += p; else b += p; }));
  return { a, b, all, open };
}
export function moments(prev, ev, total = 40) {
  const st = { sent: { ...(prev && prev.sent) }, champ: (prev && prev.champ) || null }, list = [], T = ev.teams.map(t => t.n), t = tally(ev.matches);
  const names = (m, ti) => { const n = (m.l[ti] || []).map(pi => ev.teams[ti].p[pi]).filter(Boolean); return n.length ? join(n) : T[ti]; };
  const verb = (m, ti) => (m.l[ti] || []).length > 1 ? 'win' : 'wins';
  for (const m of ev.matches) {
    const key = k => m.i + '.' + k;
    if (m.s.every(x => !x)) { [0, 1, 2].forEach(k => delete st.sent[key(k)]); continue; } // not started, or its scores were cleared
    const news = [];
    [2, 0, 1].forEach(k => { const w = m.s[k], was = st.sent[key(k)]; if (!w || w === was) return; st.sent[key(k)] = w;
      const x = w === 'H' ? (k === 2 ? names(m, 0) + ' v ' + names(m, 1) + ': match halved' : names(m, 0) + ' v ' + names(m, 1) + ': ' + SEG[k] + ' halved') : names(m, w === 'A' ? 0 : 1) + ' ' + verb(m, w === 'A' ? 0 : 1) + ' the ' + SEG[k];
      news.push({ k, text: (was ? 'Corrected: ' : '') + x }); });
    if (news.length) list.push({ big: news[0].k === 2 ? 2 : 1, where: m.d + ' match ' + m.no, lines: news.map(n => n.text) });
  }
  const whole = Math.max(total, t.all), left = whole - t.a - t.b, champ = t.a > whole / 2 ? 'A' : t.b > whole / 2 ? 'B' : (t.all >= whole && t.open === 0 && t.a === t.b) ? 'T' : null;
  const score = t.a === t.b ? 'All square, ' + pts(t.a) + '\u2013' + pts(t.b) : T[t.a > t.b ? 0 : 1] + ' leads ' + pts(Math.max(t.a, t.b)) + '\u2013' + pts(Math.min(t.a, t.b));
  let alert = null;
  if (champ && champ !== st.champ) {
    st.champ = champ; const w = champ === 'A' ? 0 : 1, hi = pts(Math.max(t.a, t.b)), lo = pts(Math.min(t.a, t.b));
    alert = champ === 'T' ? { title: ev.event + ' ends in a tie', body: 'Final score ' + hi + '\u2013' + lo } : { title: '\ud83c\udfc6 ' + T[w] + ' wins the ' + ev.event, body: hi + '\u2013' + lo + (left > 0 ? ', with ' + pts(left) + (left > 1 ? ' points' : ' point') + ' still to play' : ', final') };
    const L = list.sort((x, y) => y.big - x.big).flatMap(x => x.lines); if (L.length) alert.body = L.slice(0, 2).join('. ') + '. ' + alert.body;
  } else {
    if (champ) st.champ = champ; else if (st.champ) st.champ = null; // a fixed score took the clinch away: a later clinch is news again
    if (list.length) {
      list.sort((x, y) => y.big - x.big); const f = list[0], rest = f.lines.slice(1).concat(list.slice(1).flatMap(x => x.lines));
      alert = { title: f.lines[0], body: (rest.length ? rest.slice(0, 3).join('. ') + (rest.length > 3 ? '. And ' + (rest.length - 3) + ' more' : '') + '. ' : '') + (list.length === 1 ? f.where + ' \u00b7 ' : '') + score };
    }
  }
  return { state: st, alert };
}
