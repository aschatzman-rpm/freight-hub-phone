/* Hub Panel rate con reader (v4.39). COPIED FROM THE HUB APP WHEN THIS WAS BUILT: don't edit here.
   Source in Hub App v4.39.html: the v4.31 RC Reader (v431ParseRC, v431PdfLines, v431Equip, v431Enrich, v431Read, the small helpers,
   v431Checks and the notes line of v431Use), fmtMoney and the pdf.js loader (pdf.js 3.11.174 from cdnjs, loaded only when a PDF is read).
   The lines marked PANEL are the only ones written for the panel. */
window.FHRc = (function () {
/* PANEL */ const V431 = { cache: {} }; let V4132PDFP = null;

const fmtMoney = (n, dec = 2) => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: dec, maximumFractionDigits: dec});

const V4132_PDF = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';

function v4132LoadScript(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = () => ok(); s.onerror = () => no(new Error('Couldn’t load the PDF reader. Check the internet connection and try again.')); document.head.appendChild(s); }); }

function v4132Pdfjs() { if (window.pdfjsLib && window.pdfjsLib.getDocument) return Promise.resolve(window.pdfjsLib); if (V4132PDFP) return V4132PDFP;
  V4132PDFP = v4132LoadScript(V4132_PDF + 'pdf.min.js').then(() => v4132LoadScript(V4132_PDF + 'pdf.worker.min.js')).then(() => { const L = window.pdfjsLib; if (!L) throw new Error('The PDF reader didn’t start.'); L.GlobalWorkerOptions.workerSrc = V4132_PDF + 'pdf.worker.min.js'; return L; }).catch(e => { V4132PDFP = null; throw e; }); return V4132PDFP; }

const v431ParseRC = (function () {
// RPM carrier rate confirmation parser (prototype, no AI).
// Input: the PDF's text, one line per text line. Output: load fields plus "check" flags.
const MON = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
const TAGS = ['Pickup appointment', 'GPS tracking', 'Straps', 'Excessive value', 'Delivery Appointment', 'Team', 'Hazmat', 'Tarps', 'Load bars'];
const SUFFIX = /\b(ROAD|RD|STREET|ST|AVENUE|AVE|WAY|DRIVE|DR|BLVD|BOULEVARD|HWY|HIGHWAY|LANE|LN|PKWY|PARKWAY|COURT|CT|CIRCLE|CIR|PLACE|PL|TRAIL|TRL|PIKE|SUITE \w+|STE \w+|UNIT \w+)\b,?/gi;
const NOTE_RULES = [
  [/notif(y|ied) RPM 30 MIN|RPM MUST BE NOTIFIED 30 MINUTES/i, 'Call RPM 30 min before detention'],
  [/\$(\d+) FEE FOR MISSED APPOINTMENT/i, m => `$${m[1]} missed-appointment fee`],
  [/REQUIRES (\d+) STRAPS/i, m => `${m[1]} straps required`],
  [/STRAPS OR BARS/i, 'Secure with straps or bars'],
  [/CDL# need to be reported/i, 'Driver CDL# to RPM before pickup'],
  [/\$50 CHARGE IF POD IS NOT/i, 'POD within 24 hrs or $50 charge'],
  [/ACCESSORIALS MUST BE SUBMITTED WITHIN 24 HOURS/i, 'Accessorials within 24 hrs with signed POD'],
  [/Pictures and\s+Videos are strictly forbidden|Pictures and Videos are strictly forbidden/i, 'No photos or videos of freight'],
  [/Safety Vest/i, 'Safety vest and closed-toe shoes'],
  [/valid, unexpired driver's license/i, "Driver's license + registration at gate"],
  [/CHECK INS AFTER APPT TIME WILL BE WORK IN/i, 'Late check-in = work-in, no detention'],
  [/PU & DEL appt in TVP/i, 'Appointments set in TVP'],
];

function clean(t) { return t.replace(/Ã¢ÂÂ|â€"|â€”/g, '-').replace(/\r/g, ''); }
const money = s => +String(s).replace(/[$,]/g, '');

function parseRC(raw) {
  const L = clean(raw).split('\n').map(s => s.trim()).filter(Boolean);
  // a repeated page header mid-document (Page / date / Rate Confirmation / Shipment ID / id) splits fields: drop it
  for (let i = 1; i < L.length - 4; i++) if (L[i] === 'Page' && /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(L[i + 1]) && L[i + 2] === 'Rate Confirmation' && L[i + 3] === 'Shipment ID' && /^\d{5}-\d{5}$/.test(L[i + 4])) { let n = 5; while (n < 9 && L[i + n] && /^(\d+ [^\n]*, MI,? \d{5}|Contact: .*|Phone:.*)$/.test(L[i + n])) n++; L.splice(i, n); i--; }
  for (let i = L.length - 1; i >= 0; i--) if (/^\d{1,2}\.$/.test(L[i])) L.splice(i, 1);
  const all = L.join('\n');
  const head = all.split(/TERMS AND CONDITIONS/)[0];
  const out = { check: [] };
  out.shipmentId = (all.match(/Shipment ID\s*(\d{5}-\d{5})/) || [])[1] || null;
  out.rcDate = (all.match(new RegExp(`Page\\s*((?:${MON}) \\d{1,2}, \\d{4})`)) || [])[1] || null;
  out.rep = (head.match(/Contact:\s*([^\n(]+?)\s*\(/) || [])[1] || null;

  // ---- stops ----
  const H = head.split('\n');
  const isType = s => /^(Route )?(Pickup|Delivery)$/.test(s);
  const endStops = H.findIndex((s, i) => i > 0 && (TAGS.some(t => s.startsWith(t)) || /^Items /.test(s) || /^Equipment /.test(s)) && H.slice(0, i).some(isType));
  const stopLines = H.slice(0, endStops < 0 ? H.length : endStops);
  const stops = []; let cur = null;
  for (let i = 0; i < stopLines.length; i++) {
    const s = stopLines[i];
    if (isType(s)) { cur = { type: s.replace('Route ', ''), lines: [] }; stops.push(cur); continue; }
    if (cur) cur.lines.push(s);
  }
  out.stops = stops.map(st => parseStop(st));

  // tags line(s)
  const tagLine = H.slice(endStops).find(s => TAGS.some(t => s.startsWith(t))) || '';
  out.requirements = TAGS.filter(t => tagLine.includes(t));

  // ---- items ----
  const items = head.match(/Items ([^\n]+)\n([\s\S]*?)Total - (\d+) items/);
  if (items) {
    out.commodity = items[1].trim();
    const pal = items[2].match(/(\d+)\s+Pallets?/i); out.pallets = pal ? +pal[1] : null;
    out.cities = [...items[2].replace(/\n/g, ' ').matchAll(/\(([^()]+?), ([A-Z]{2})\)/g)].map(m => ({ city: m[1], st: m[2] }));
    const cv = head.match(/Total Cargo Value\s*-?\s*\$([\d,.]+)/); out.cargoValue = cv ? money(cv[1]) : null;
  } else out.check.push('No Items section: commodity and pallets not on the RC');

  // ---- equipment ----
  const eq = head.match(/Equipment ([^\n]+)(?:\n(\d+) ?ft(?: - ([\d,.]+) lbs)?)?/);   // length and weight are sometimes left off; "53ft" happens
  if (eq) {
    const DEG = /(-?\d+)\s*(?:°|\uFFFD|Â°)\s*F/;
    const temp = eq[1].match(DEG);
    out.equipment = eq[1].replace(DEG, '').replace(/\s+Other$/i, '').trim();
    out.tempF = temp ? +temp[1] : null;
    if (out.tempF === 0 && !/reefer/i.test(eq[1])) { out.tempF = null; } // Turvo prints 0°F on vans with no temp set
    out.lengthFt = eq[2] ? +eq[2] : null; out.weightLb = eq[3] ? money(eq[3]) : null;
    // "Van or Reefer" means either equipment type is accepted on the load (no choice needed).
    out.equipmentOptions = out.equipment.split(/\s+or\s+/i).map(t => t.trim()).filter(Boolean);
  } else out.check.push('Equipment not found');

  // ---- carrier ----
  const ca = head.match(/Carrier ([^\n]+)\nP: ([^\n]+)(?:\n([^\n]+)\n(\d{10}) Dispatcher)?/);   // dispatcher lines are optional
  if (ca) {
    out.carrier = ca[1].replace(/\s+Dispatch Office$/i, '').trim();
    const ph = ca[2].match(/\(?(\d{3})\)?[\s-]*(\d{3})-(\d{4})/g) || [];
    out.carrierPhone = ph[0] || null; out.carrierFax = /F:/.test(ca[2]) ? ph[1] || null : null;
    out.dispatcher = ca[3] ? ca[3].trim() : null;
    out.dispatcherPhone = ca[4] ? ca[4].replace(/(\d{3})(\d{3})(\d{4})/, '($1) $2-$3') : null;
  } else out.check.push('Carrier block not found');

  // ---- rate ----
  const rb = head.match(/\nRate ([\s\S]*?)\nTotal \$([\d,.]+)/);
  if (rb) {
    out.carrierPay = money(rb[2]);
    const lines = rb[1].split('\n');
    out.rateLines = [];
    for (let i = 0; i < lines.length; i++) {
      const q = (lines[i + 1] || '').match(/^([\d.]+) x \$([\d,.]+)/);
      const same = lines[i].match(/^(.*?) \$([\d,.]+)$/);
      if (q && same && !/^\$[\d,.]+$/.test(lines[i + 2] || '')) { out.rateLines.push({ label: same[1].replace(/^Rate /, '').trim(), qty: +q[1], rate: money(q[2]), amount: money(same[2]) }); i += 1; continue; }
      if (q && /^\$[\d,.]+$/.test(lines[i + 2] || '')) { out.rateLines.push({ label: lines[i].replace(/^Rate /,'').trim(), qty: +q[1], rate: money(q[2]), amount: money(lines[i + 2]) }); i += 2; }
    }
    const sum = out.rateLines.reduce((a, r) => a + r.amount, 0);
    if (Math.abs(sum - out.carrierPay) > 0.005) out.check.push(`Rate lines add to $${sum.toFixed(2)}, total says $${out.carrierPay.toFixed(2)}`);
  } else out.check.push('Rate total not found');

  // ---- city per stop: Items section first, then street-suffix rule ----
  out.stops.forEach((s, i) => {
    const byItems = out.cities && (i === 0 ? out.cities[0] : i === out.stops.length - 1 ? out.cities[out.cities.length - 1] : null);
    if (byItems && byItems.st === s.st) { s.city = titleCase(byItems.city); s.cityFrom = 'items'; }
    if (!s.city) s.check = (s.check || []).concat('City is a guess');
  });
  if (out.stops.length > 2) out.check.push(`${out.stops.length} stops`);
  if (out.stops.length && out.stops[0].name === out.stops[out.stops.length - 1].name) out.check.push('Round trip: first pickup and last delivery are the same place');
  return out;
}

function parseStop(st) {
  const s = { type: st.type };
  // header tokens: date (maybe split over lines) and time / window
  let i = 0, hdr = [];
  const TOK = /^((Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)|\d{1,2},?|\d{4}|-|\d{1,2}:\d{2}|Apt|FCFS)$/;
  while (i < st.lines.length && st.lines[i].split(' ').every(t => TOK.test(t))) hdr.push(st.lines[i++]);
  const h = hdr.join(' ');
  s.date = (h.match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2},? \d{4}/) || [''])[0].replace(/,? (\d{4})/, ', $1');
  const times = h.match(/\d{1,2}:\d{2}/g) || [];
  s.kind = /FCFS/.test(h) ? 'FCFS' : /Apt/.test(h) ? 'Appointment' : '';
  s.from = times[0] || null; s.to = times[1] || null;
  // name lines until the "street, ST zip" line
  const rest = st.lines.slice(i);
  const ai = rest.findIndex(l => /,\s*[A-Z]{2}\s+\d{5}(-\d{4})?$/.test(l) && !/, US, \d{5}$/.test(l));
  s.name = rest.slice(0, ai).join(' ').replace(/\s+,/g, ',').replace(/,\s*[^,]+, [A-Z]{2}, US, \d{5}$/, '').replace(/^US-[A-Z]{2}-([^-]+)-.*$/, 'Tesla $1').trim();
  s.address = rest[ai] || '';
  const m = s.address.match(/^(.*),\s*([A-Z]{2})\s+(\d{5})/);
  if (m) {
    s.st = m[2]; s.zip = m[3];
    const parts = m[1].split(SUFFIX); // city = words after the last street word
    const tail = parts[parts.length - 1].replace(/^,?\s*/, '').trim();
    s.cityGuess = titleCase(tail || m[1].split(' ').pop());
    s.city = null;
  }
  const refRe = new RegExp(`^${s.type} # (.+)$`);
  const ri = rest.findIndex(l => refRe.test(l));
  s.ref = ri >= 0 ? rest[ri].match(refRe)[1].trim() : null;
  const notes = rest.slice(Math.max(ri + 1, ai + 1)).join(' ');
  s.flags = [...new Set(NOTE_RULES.filter(([re]) => re.test(notes)).map(([re, f]) => typeof f === 'function' ? f(notes.match(re)) : f))];
  const shp = notes.match(/SHP\d{4}-[A-Z0-9]+/); if (shp) s.customerRef = shp[0];
  s.notes = notes;
  if (!s.date) s.check = ['Date not found'];
  return s;
}
function titleCase(t) { return t.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()); }

  return parseRC; })();
/** the PDF's text in the order the PDF draws it (the parser was tested on this order: pdftotext -raw) */
async function v431PdfLines(buf) { const L = await v4132Pdfjs(); const doc = await L.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise; const out = [];
  for (let p = 1; p <= doc.numPages; p++) { const tc = await (await doc.getPage(p)).getTextContent(); let line = '', y = null;
    for (const it of tc.items) { const iy = it.transform[5]; if (y !== null && Math.abs(iy - y) > 2 && line.trim()) { out.push(line.trim()); line = ''; }
      if (it.str) { line += (line && !line.endsWith(' ') ? ' ' : '') + it.str; y = iy; } if (it.hasEOL && line.trim()) { out.push(line.trim()); line = ''; } }
    if (line.trim()) out.push(line.trim()); }
  try { doc.destroy(); } catch (e) { /* done */ } return out.map(l => l.replace(/\s+/g, ' ')).join('\n'); }
async function v431Sha(buf) { try { const h = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return 'n' + buf.byteLength; } }
const V431_ACC_RE = /accessorial|detention|lumper|layover|tonu|stop.?off|extra stop|driver assist/i;
/** equipment names cleaned up (Andrew's pick): power-only variants → Power only; flatbed + tarp note; "Van or Reefer" stays two options */
function v431Equip(e) { const s = String(e || '').trim(); if (!s) return { eq: '', opts: [], note: '', odd: false };
  if (/power (only|unit)/i.test(s)) return { eq: 'Power only', opts: ['Power only'], note: '', odd: false };
  const tarp = /flatbed/i.test(s) && /(\d+)\s*'\s*tarp/i.exec(s); if (/flatbed/i.test(s)) return { eq: 'Flatbed', opts: ['Flatbed'], note: tarp ? tarp[1] + "' tarp" : '', odd: false };
  if (/^van(\s*-\s*dry)?$/i.test(s)) return { eq: 'Van', opts: ['Van'], note: '', odd: false };
  const parts = s.split(/\s+or\s+/i).map(x => x.trim()).filter(Boolean); const known = parts.every(x => /^(van|reefer|flatbed|step ?deck|conestoga)$/i.test(x));
  return { eq: s, opts: parts, note: '', odd: !known }; }
/** everything the Hub needs from one parsed RC */
function v431Enrich(r) { const x = Object.assign({}, r); const lines = r.rateLines || [];
  x.kp = Math.round(lines.filter(l => !V431_ACC_RE.test(l.label)).reduce((a, l) => a + l.amount, 0) * 100) / 100;
  x.acc = lines.filter(l => V431_ACC_RE.test(l.label)).map(l => ({ label: l.label.replace(/^Accessorial\s*-\s*/i, ''), amount: l.amount }));
  x.payOk = !r.check.some(c => /Rate lines add|Rate total not found/.test(c)) && lines.length > 0;
  const E = v431Equip(r.equipment); x.eq = E.eq; x.eqOpts = E.opts; x.eqNote = E.note; x.eqOdd = E.odd;
  x.stops = (r.stops || []).map(s => Object.assign({}, s, { city: s.city ? String(s.city).replace(/\bMc(\w)/g, (m, c) => 'Mc' + c.toUpperCase()) : (s.cityGuess || ''), apptNeeded: s.kind === 'Appointment' && !s.from }));
  x.appt = x.stops.filter(s => s.apptNeeded); return x; }
async function v431Read(buf, name) { const sha = await v431Sha(buf); if (V431.cache[sha]) return V431.cache[sha];
  const text = await v431PdfLines(buf); const r = v431ParseRC(text); if (!r.shipmentId) throw new Error((name || 'That PDF') + ' doesn\'t look like an RPM carrier rate confirmation (no Shipment ID).');
  const out = { r: v431Enrich(r), sha, name: name || 'Rate confirmation.pdf' }; V431.cache[sha] = out; return out; }
const v431Iso = d => { const t = Date.parse(String(d || '')); if (isNaN(t)) return ''; const z = new Date(t); return z.getFullYear() + '-' + String(z.getMonth() + 1).padStart(2, '0') + '-' + String(z.getDate()).padStart(2, '0'); };
const v431Time = s => !s || !s.from ? '' : s.from.replace(':', '') + (s.to ? '-' + s.to.replace(':', '') : '');
const v431Place = s => s ? (s.city ? s.city + ' ' : '') + (s.st || '') : '';
const v431Digits = s => String(s || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
const v431Phone = s => { const d = v431Digits(s); return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : String(s || ''); };
const v431Money = n => n == null ? '' : fmtMoney(n);


function v431Checks(x) { const c = [];
  if (x.payOk) c.push(['ok', 'Rate lines add up: ' + (x.rateLines || []).map(l => l.label + ' ' + v431Money(l.amount)).join(' + ') + ' = ' + v431Money(x.carrierPay)]); else c.push(['r', 'The rate lines don\'t add up to the total, so pay isn\'t filled. Check the RC.']);
  if (x.acc.length) c.push(['w', v431Money(x.acc.reduce((a, l) => a + l.amount, 0)) + ' of accessorials (' + x.acc.map(a => a.label).join(', ') + ') go to Accessorial Pay, not Carrier Pay']);
  if (x.stops.length > 2) c.push(['i', x.stops.length + ' stops: every one goes into the Stops']);
  if (x.check.some(k => /Round trip/.test(k))) c.push(['i', 'Round trip: the first pickup and the last delivery are the same place']);
  x.appt.forEach(s => c.push(['w', s.type + ' appointment needed (' + v431Place(s) + ', ' + s.date + '): no time on the RC. You\'ll get a reminder on the pickup day.']));
  if (x.eqOdd) c.push(['w', 'Equipment "' + x.equipment + '" kept as written: check it']);
  if (x.eqOpts.length > 1) c.push(['i', x.eqOpts.join(' or ') + ': both accepted, shown as two pills']);
  if (!x.carrier) c.push(['w', 'No carrier on this RC yet']);
  x.stops.filter(s => s.check && s.check.length).forEach(s => c.push(['w', s.type + ' ' + v431Place(s) + ': ' + s.check.join(', ')]));
  c.push(['i', 'Not on a carrier RC: Customer and Customer Pay']); return c; }
/* PANEL */ function refsOf(x) {
  const refs = [x.stops.map(z => z.ref ? (z.type === 'Pickup' ? 'PU#' : 'DEL#') + ' ' + z.ref : '').filter(Boolean).join(', '), (x.stops.find(z => z.customerRef) || {}).customerRef || '', x.acc.map(a => 'Accessorial: ' + a.label + ' ' + v431Money(a.amount)).join('; '), x.eqNote, x.requirements.length ? 'Requirements: ' + x.requirements.join(', ') : ''].filter(Boolean).join(' · '); return refs; }
return { read: v431Read, parse: v431ParseRC, enrich: v431Enrich, pdfLines: v431PdfLines, iso: v431Iso, time: v431Time, place: v431Place, phone: v431Phone, digits: v431Digits, money: v431Money, checks: v431Checks, refs: refsOf, equip: v431Equip };
})();
