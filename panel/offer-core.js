/* Hub Panel offer rules and carrier search (v4.38.1). COPIED FROM THE HUB APP WHEN THIS WAS BUILT: don't edit here.
   Source in Hub App v4.38.1.html: the V45-CORE block, v40Phone, baseKey0, lev, carrierSearch, v45CarByNum, v45CarHits and EQUIP.
   The few lines marked PANEL are the only ones written for the panel: they hand the Hub's search the list the Hub shared. */
window.FHCore = (function () {
/* PANEL */ let PIDX = { list: [] }; const carrierSearchIndex = () => PIDX; const rpmHas = () => false; const RPMR = { list: [] }; const HW = {}; const rpmOnlyCarrier = () => null; const findCarrier = () => null; const tcase = x => x;

const baseKey0 = n => String(n || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').replace(/\b(l ?l ?c|inc|incorporated|corp|corporation|co|company|ltd|limited|lp|the)\b/g, ' ').replace(/\s+/g, '').trim();
/* PANEL */ const baseKey = baseKey0; const carrierKey = baseKey0;

function lev(a, b) { if (Math.abs(a.length - b.length) > 2) return 9; const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }

function v40Phone(s) {
  const t = String(s == null ? '' : s).trim(); if (!t) return t;
  const m = /^(.*?)(?:\s*,?\s*(?:x|ext\.?|extension|#)\s*(\d{1,6}))\s*$/i.exec(t); const main = m ? m[1] : t; const ext = m ? m[2] : '';
  if (/[a-z]{3,}/i.test(main.replace(/\b(?:ext|tel|ph|cell|office|main)\b/gi, ''))) return t;   // "Lalit Rana" is a name, not a phone
  let d = main.replace(/\D/g, ''); const x = ext ? ' x ' + ext : '';
  if (/^\+?52/.test(main.replace(/[^\d+]/g, '')) && (d.length === 12 || d.length === 13)) { d = d.slice(2); if (d.length === 11 && d[0] === '1') d = d.slice(1); if (/^(55|33|81)/.test(d)) return '+52 ' + d.slice(0, 2) + ' ' + d.slice(2, 6) + ' ' + d.slice(6) + x; return '+52 ' + d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6) + x; }
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  if (d.length !== 10) return t;
  return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) + x;
}

/** USD per 1 unit of CAD / MXN from Bank of Canada rates (FXUSDCAD = CAD per USD, FXMXNCAD = CAD per MXN). */
function v45FxRates(o) { if (!o || !(o.usdcad > 0)) return null; const r = { date: o.d || o.date || '', usdcad: +o.usdcad, cadusd: 1 / o.usdcad }; if (o.mxncad > 0) { r.mxncad = +o.mxncad; r.mxnusd = o.mxncad / o.usdcad; r.usdmxn = o.usdcad / o.mxncad; } return r; }
/** amount in cur → USD (to the cent). cur: USD, CAD or MXN. null when the rate is missing. */
function v45ToUsd(amt, cur, R) { amt = +amt; if (!isFinite(amt)) return null; cur = String(cur || 'USD').toUpperCase(); if (cur === 'USD') return Math.round(amt * 100) / 100;
  if (!R) return null; const k = cur === 'CAD' ? R.cadusd : cur === 'MXN' ? R.mxnusd : null; return k ? Math.round(amt * k * 100) / 100 : null; }
/** Gap rule: battery load + carrier not approved = whole shipment; otherwise the shipment above the carrier's cargo (USD). Cost $1 per $1,000 (rounded up), × 1.5 on a battery load. */
function v45Gap(o) { const ship = +o.ship || 0; const bat = !!o.battery; let insured = 0, why = '';
  if (bat && !o.batApproved) { insured = ship; why = 'battery'; }
  else if (o.carUsd == null || o.carUsd === '' || !isFinite(+o.carUsd)) return { needed: null, insured: null, rounded: null, cost: null, why: 'unknown' };
  else if (ship > +o.carUsd) { insured = Math.round((ship - o.carUsd) * 100) / 100; why = 'over'; }
  if (!(insured > 0)) return { needed: false, insured: 0, rounded: 0, cost: 0, why: '' };
  const rounded = Math.ceil(Math.round(insured * 100) / 100000 - 1e-9) * 1000; const cost = Math.round(rounded / 1000 * (bat ? 1.5 : 1) * 100) / 100;
  return { needed: true, insured, rounded, cost, why }; }
/** "$1,450" (cents only when there are cents) */
function v45Usd(n) { if (n == null || n === '' || !isFinite(+n)) return ''; n = +n; const c = Math.round(n * 100) % 100 !== 0; return (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: c ? 2 : 0, maximumFractionDigits: c ? 2 : 0 }); }
/** Carrier Cargo Value text: "$108,450 USD ($150,000 CAD)" or "$100,000" */
function v45CargoText(usd, native, cur) { cur = String(cur || 'USD').toUpperCase(); if (cur === 'USD' || native == null) return usd == null ? '' : v45Usd(Math.round(usd)); return (usd == null ? '?' : v45Usd(Math.round(usd))) + ' USD (' + v45Usd(native) + ' ' + cur + ')'; }
/** M/D/YYYY */
const v45Mdy = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? (+m[2]) + '/' + (+m[3]) + '/' + m[1] : ''; };
/** ran with RPM within the last n months (calendar): latest of the RPM last date and my last load */
function v45Ran(lastISO, todayISO, months) { months = months || 6; if (!lastISO) return { yes: false, last: '' }; const t = /^(\d{4})-(\d{2})-(\d{2})/.exec(todayISO); let y = +t[1], m = +t[2] - months; while (m < 1) { m += 12; y--; }
  const cut = y + '-' + String(m).padStart(2, '0') + '-' + t[3]; return { yes: String(lastISO).slice(0, 10) >= cut, last: String(lastISO).slice(0, 10), cut }; }
/** the exact Copy offer text (Andrew's 12 lines) */
function v45OfferText(o) { const yn = v => v ? 'Yes' : 'No';
  const car = (o.carrier || '') + (o.mc ? ' (MC ' + o.mc + ')' : '');
  const ifNo = o.ran ? '' : (o.last ? v45Mdy(o.last) : 'Never');
  const ct = [o.phone, o.email].filter(Boolean).join(' / ');
  return ['Carrier Name or MC - ' + car, 'When & Where Empty - ' + (o.empty || ''), 'Rate - ' + v45Usd(o.rate), 'How many loads with RPM - ' + (o.rpmLoads == null ? '' : o.rpmLoads),
    'Ran with RPM within the last 6 months - ' + yn(o.ran), '- If No, when was their last shipment ran - ' + ifNo, 'Verified Contact Phone/Email - ' + ct, 'Shipment Cargo Value - ' + v45Usd(o.ship),
    'Battery load - ' + yn(o.battery), 'Carrier Cargo Value - ' + (o.cargoText || ''), 'Carrier Battery Approved - ' + yn(o.batApproved), 'Gap Needed - ' + yn(o.gapNeeded)].join('\n'); }
/** offer expiry: the earliest pickup of its loads, else 24 h after it was made */
function v45Expiry(createdMs, pickMsList) { const p = (pickMsList || []).filter(x => x && isFinite(x)); return p.length ? Math.min(...p) : createdMs + 24 * 3600e3; }
/** Open until it expires or gets an outcome */
const v45OfferOpen = (o, now) => !o.outcome && !(o.expMs && o.expMs <= now) && o.status !== 'Archived';
/** "Houston TX, Wed 9/23 0800" */
function v45EmptyText(city, dateISO, hhmm) { const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateISO || '')); let s = String(city || '').trim();
  if (d) { const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(+d[1], +d[2] - 1, +d[3])).getUTCDay()]; s += (s ? ', ' : '') + dow + ' ' + (+d[2]) + '/' + (+d[3]); }
  const t = String(hhmm || '').replace(/\D/g, ''); if (t.length >= 3) s += ' ' + t.padStart(4, '0').slice(0, 4); return s; }
/** phone digits: last 10, extension dropped. "" when fewer than 7. */
function v45Digits(s) { const m = /^(.*?)(?:\s*(?:x|ext\.?|extension|#)\s*\d{1,6})?\s*$/i.exec(String(s || '')); let d = (m ? m[1] : String(s || '')).replace(/\D/g, ''); if (d.length === 11 && d[0] === '1') d = d.slice(1); return d.length >= 7 ? d.slice(-10) : ''; }
/** split "(585) 672-1496 x 434" → { main: "(585) 672-1496", ext: "434" } */
function v45SplitExt(s) { const m = /^(.*?)\s*(?:x|ext\.?|extension|#)\s*(\d{1,6})\s*$/i.exec(String(s || '').trim()); return m ? { main: m[1].trim(), ext: m[2] } : { main: String(s || '').trim(), ext: '' }; }
/** what a search box query is: load / mc / phone / email / text */
function v45QKind(q) { q = String(q || '').trim(); if (/^\d{5}-\d{5}$/.test(q)) return { k: 'load', v: q };
  const mc = /^(mc|dot|usdot)[\s#:-]*(\d{3,8})$/i.exec(q); if (mc) return { k: /dot/i.test(mc[1]) ? 'dot' : 'mc', v: mc[2].replace(/^0+/, '') };
  if (/@/.test(q)) return { k: 'email', v: q.toLowerCase() };
  const d = q.replace(/\D/g, ''); if (/^[\d\s().+-]+(?:\s*(?:x|ext\.?)\s*\d+)?$/i.test(q) && d.length >= 7) return { k: 'phone', v: v45Digits(q), num: d.length <= 8 ? d.replace(/^0+/, '') : '' };
  if (/^\d{4,8}$/.test(q)) return { k: 'num', v: q.replace(/^0+/, '') };
  return { k: 'text', v: q }; }
/** Profile check review list: who qualifies */
function v45PcWhy(rpmN, meN, T) { const w = []; if (rpmN >= T.rpm) w.push('rpm'); if (meN >= T.me) w.push('me'); return w; }
/** Offers report: this week, booked %, top lost reasons, offered vs booked rate */
function v45OfferReport(list, sinceISO) { const wk = list.filter(o => String(o.at || '').slice(0, 10) >= sinceISO); const done = wk.filter(o => o.outcome); const bk = done.filter(o => o.outcome === 'Booked');
  const lost = {}; done.filter(o => o.outcome !== 'Booked').forEach(o => { lost[o.outcome] = (lost[o.outcome] || 0) + 1; });
  const avg = a => a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length) : null;
  return { n: wk.length, decided: done.length, booked: bk.length, pct: done.length ? Math.round(bk.length / done.length * 100) : null, lost: Object.entries(lost).sort((a, b) => b[1] - a[1]).slice(0, 3),
    avgOffered: avg(wk.map(o => +o.rate).filter(x => x > 0)), avgBooked: avg(bk.map(o => +(o.bookedRate || o.rate)).filter(x => x > 0)) }; }
/** contact marks on a load: ✉ n · ☎ n · last time */
function v45Marks(rows) { let e = 0, c = 0, last = ''; rows.forEach(r => { if (r.em) { e++; if (r.em > last) last = r.em; } if (r.ca) { c++; if (r.ca > last) last = r.ca; } }); return { e, c, last, any: e + c > 0 }; }
/** Rate check list: flagged loads plus Kwik Line deliveries in the last 14 days, not approved */
function v45RateList(rows, todayISO, showApproved) { const cut = (() => { const d = new Date(todayISO + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 14); return d.toISOString().slice(0, 10); })();
  return rows.filter(r => (r.flag || (r.kwik && r.deliv && r.deliv >= cut && r.deliv <= todayISO)) && (showApproved || !r.confirmed)).sort((a, b) => String(b.deliv || '').localeCompare(String(a.deliv || ''))); }

function carrierSearch(q, n = 12) {
  q = String(q || '').trim(); if (q.length < 2) return []; const ql = q.toLowerCase(); const qd = q.replace(/\D/g, ''); const qk = baseKey(q); const out = [];
  const isDigits = /^[\d\s().+-]+$/.test(q) && qd.length >= 3; const isMail = /@/.test(q);
  for (const x of carrierSearchIndex().list) { let s = 0, why = '';
    const hit = (sc, w) => { if (sc > s) { s = sc; why = w; } };
    x.names.forEach((nm, i) => { const l = nm.toLowerCase(); if (l.startsWith(ql)) hit(100 - i, i ? 'also written “' + nm + '”' : ''); else if (l.includes(' ' + ql) || l.includes(ql)) hit(80 - i, i ? 'also written “' + nm + '”' : ''); });
    if (!s && qk.length >= 4) { const k = x.c.k; if (k.includes(qk)) hit(60, ''); else if (qk.length >= 5 && typeof lev === 'function') { for (const w of [k.slice(0, qk.length), k.slice(0, qk.length + 1)]) if (lev(qk, w) <= (qk.length >= 8 ? 2 : 1)) { hit(45, 'spelled like ' + x.c.name); break; } } }
    if (isDigits) { const zz = v => String(v || '').replace(/\D/g, '').replace(/^0+/, ''); const qz = qd.replace(/^0+/, '');
      if (zz(x.mc) && zz(x.mc) === qz) hit(120, 'MC ' + x.mc); else if (zz(x.dot) && zz(x.dot) === qz) hit(118, 'DOT ' + x.dot); else if (qz.length >= 4 && (zz(x.mc).startsWith(qz) || zz(x.dot).startsWith(qz))) hit(70, zz(x.mc).startsWith(qz) ? 'MC ' + x.mc : 'DOT ' + x.dot);
      if (qd.length >= 4) for (const p of x.people) { const pd = String(p.phone || '').replace(/\D/g, ''); if (pd && pd.includes(qd)) { hit(110, 'phone ' + p.phone + (p.name ? ', ' + p.name : '')); break; } } }
    if (isMail || ql.length >= 3) for (const p of x.people) { if (p.email && p.email.toLowerCase().includes(ql)) { hit(isMail ? 105 : 50, 'email ' + p.email); break; } }
    if (!isDigits && ql.length >= 3) { for (const p of x.people) if (p.name && p.name.toLowerCase().split(/\s+/).some(w => w.startsWith(ql))) { hit(55, 'contact ' + p.name + (p.role ? ' (' + p.role + ')' : '')); break; }
      if (x.scac && x.scac.toLowerCase() === ql) hit(115, 'SCAC ' + x.scac); if (x.home && x.home.toLowerCase().includes(ql)) hit(40, 'home ' + x.home); }
    if (s) out.push({ c: x.c, why, s: s + Math.min(x.c.count || 0, 60) / 10 }); }
  if (rpmHas() && out.length < n && !isDigits && ql.length >= 3) { const have = new Set(out.map(o => o.c.k)); for (const o of RPMR.list) { if (out.length >= n * 2) break; if (have.has(o.ck)) continue; if (o.name.toLowerCase().includes(ql) || (qk && o.base.includes(qk))) { const c = rpmOnlyCarrier(o.name); if (c) out.push({ c, why: 'RPM network', s: 20 }); } } }
  return out.sort((a, b) => b.s - a.s).slice(0, n);
}

function v45CarByNum(kind, n) { n = String(n || '').replace(/^0+/, ''); if (!n) return []; const out = []; const z = v => String(v || '').replace(/\D/g, '').replace(/^0+/, '');
  for (const x of carrierSearchIndex().list) { const mcs = String(x.mc || '').split(/[\/,;\s]+/).map(z); if ((kind !== 'dot' && mcs.includes(n)) || (kind !== 'mc' && z(x.dot) === n)) out.push({ c: x.c, why: (kind !== 'dot' && mcs.includes(n) ? 'MC ' : 'DOT ') + n }); }
  if (!out.length && HW.byMc) { const h = (kind !== 'dot' && HW.byMc.get(n)) || (kind !== 'mc' && HW.byDot && HW.byDot.get(n)); if (h) { const nm = tcase(h.legal || ''); if (nm) out.push({ c: findCarrier(nm) || { name: nm, k: carrierKey(nm) }, why: 'Highway · ' + (HW.byMc.get(n) === h ? 'MC ' : 'DOT ') + n }); } }
  return out.slice(0, 8); }

function v45CarHits(q, n) { const K = v45QKind(q); if (K.k === 'mc' || K.k === 'dot' || K.k === 'num') { const a = v45CarByNum(K.k === 'num' ? '' : K.k, K.v); if (a.length) return a; } return carrierSearch(q, n || 8); }

return { v40Phone: v40Phone, v45FxRates: v45FxRates, v45ToUsd: v45ToUsd, v45Gap: v45Gap, v45Usd: v45Usd, v45CargoText: v45CargoText, v45Mdy: v45Mdy, v45Ran: v45Ran, v45OfferText: v45OfferText, v45EmptyText: v45EmptyText,
  v45Digits: v45Digits, v45QKind: v45QKind, lev: lev, baseKey: baseKey0, search: v45CarHits, setIndex: function (list) { PIDX = { list: list || [] }; }, equip: ["Van", "Reefer", "Flatbed", "Power Only"] };
})();
