/* Freight Hub phone and tablet app, v4.21.
   Talks only to the Freight Hub Outlook API address in config.js, with this phone's own key.
   Keeps the key and a few settings on the phone (localStorage). Load data stays in memory only. */
(function () {
  'use strict';
  const APP_VER = '4.21';
  const CFG = window.FH_CONFIG || {};
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('fh.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('fh.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
    del(k) { try { localStorage.removeItem('fh.' + k); } catch (e) { /* ignore */ } }
  };
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const S = { tab: 'track', me: null, loads: null, podsIn: [], at: '', q: '', sel: null, detail: {}, eta: {}, cc: {}, ccMethod: {}, docLoad: '', docType: 'POD', files: [], conflicts: [], saving: false,
    avail: {}, list: 'all', open: null, carriers: {}, outcome: {}, add: {}, addErr: {}, compose: null, settings: false, find: null, alerts: [], locked: false, pendingLog: null, gated: false, unpair: false };
  const TITLES = { track: 'Tracking', docs: 'Paperwork', match: 'Load Matches', add: 'Add load' };
  const STATUS_BTNS = [['Dispatched', /^(Dispatched|Covered)/i], ['At Pickup', /^At Pickup/i], ['Loaded', /^$/], ['En Route', /^(En Route|In Transit)/i], ['At Delivery', /^At Delivery/i], ['Delivered', /^$/]];
  const PILL = [[/^(Covered|Dispatched)/i, 'blue'], [/^At Pickup/i, 'amber'], [/^(En Route|In Transit)/i, 'green'], [/^At Delivery/i, 'teal'], [/^Pending Delivery/i, 'amber'], [/^Upcoming/i, 'violet'], [/^DROP/i, 'slate'],
    [/(TONU|^Need to|REJECTED|Payout Error|Issue)/i, 'red'], [/^(Pending Final|Stat?us Update)/i, 'amber'], [/Needed/i, 'orange'], [/(Submitted|Pending Payment|Processing)/i, 'blue'], [/Approved/i, 'teal'], [/^(Paid|Completed)/i, 'green']];
  const pillClass = st => { const m = PILL.find(p => p[0].test(String(st || ''))); return m ? m[1] : 'slate'; };
  const pill = st => '<span class="pill ' + pillClass(st) + '">' + esc(st || 'No status') + '</span>';
  const digits = s => String(s || '').replace(/\D/g, '');
  const money = n => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const first = s => String(s || '').trim().split(/[\s,·]+/)[0] || '';
  const byId = id => (S.loads || []).find(l => l.id === id) || (S.find && S.find.loads || []).find(l => l.id === id) || (S.detail[id] && S.detail[id].load) || null;
  const fmtTime = t => { const d = digits(t); return d.length === 4 ? d.slice(0, 2) + ':' + d.slice(2) : String(t || ''); };
  const pickMs = L => { const d = String(L.shipISO || ''); const t = digits(L.pickTime); if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || t.length !== 4) return 0; return new Date(d + 'T' + t.slice(0, 2) + ':' + t.slice(2) + ':00').getTime() || 0; };

  /* ---------------- talking to the Hub ---------------- */
  let rn = 0; const rid = () => 'p' + Date.now().toString(36) + (rn++) + Math.random().toString(36).slice(2, 8);
  async function post(body, timeout) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null; const t = setTimeout(() => { if (ctl) ctl.abort(); }, timeout || 45000);
    try { const r = await fetch(CFG.api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow', signal: ctl ? ctl.signal : undefined });
      const txt = await r.text(); try { return JSON.parse(txt); } catch (e) { throw new Error(r.ok ? 'The Hub sent an answer the app couldn\'t read.' : 'The Hub answered with error ' + r.status + '.'); } }
    catch (e) { if (e && e.name === 'AbortError') throw Object.assign(new Error('The Hub took too long. Check your signal and try again.'), { net: true }); if (e && e.message && !/fetch|network|load failed/i.test(e.message)) throw e;
      throw Object.assign(new Error(navigator.onLine === false ? 'No signal. Try again when you\'re back online.' : 'Couldn\'t reach the Hub. Check your signal and try again.'), { net: true }); }
    finally { clearTimeout(t); }
  }
  async function api(action, data, opt) {
    opt = opt || {}; const body = Object.assign({ action, key: LS.get('key', ''), client: 'phone ' + APP_VER }, data || {}); if (opt.write) body.requestId = rid();
    let res; try { res = await post(body, opt.timeout); } catch (e) { if (e.net && opt.write) { res = await post(body, opt.timeout); } else throw e; }   // a write tried twice is saved once (same request ID)
    if (res && res.auth) { LS.del('key'); gate('pair', res.message); throw Object.assign(new Error(res.message), { quiet: true }); }
    if (res && res.off) { gate('off', res.message); throw Object.assign(new Error(res.message), { quiet: true }); }
    if (!res || res.ok === false) throw Object.assign(new Error((res && res.message) || 'The Hub said no.'), { res });
    return res;
  }

  /* ---------------- toast + undo ---------------- */
  let toastT = 0;
  function toast(msg, o) { o = o || {}; const h = $('#toast'); h.innerHTML = '<div class="toast' + (o.bad ? ' bad' : '') + '" role="status"><span>' + esc(msg) + '</span>' + (o.undo ? '<button id="undoBtn" data-track="ph.undo">Undo</button>' : '') + '</div>';
    if (o.undo) $('#undoBtn').onclick = () => doUndo(o.undo, o.after); clearTimeout(toastT); toastT = setTimeout(() => { h.innerHTML = ''; }, o.undo ? 9000 : 4500); }
  async function doUndo(tok, after) { $('#toast').innerHTML = ''; try { await api('phUndo', { undoToken: tok }, { write: true }); toast('Undone'); if (after) after(); await refresh(true); } catch (e) { if (!e.quiet) toast(e.message, { bad: 1 }); } }
  const fail = e => { if (e && !e.quiet) toast(e.message || String(e), { bad: 1 }); };

  /* ---------------- gates: setup, pairing, off, lock ---------------- */
  function gate(kind, msg) {
    S.gated = true; document.body.classList.add('gated'); $('#tabs').hidden = true; $('#btnRefresh').hidden = true; $('#btnSettings').hidden = kind !== 'off'; $('#who').hidden = true; $('#banner').hidden = true; $('#layer').innerHTML = '';
    const v = $('#view'); v.classList.remove('two'); $('#title').textContent = 'Freight Hub';
    if (kind === 'setup') { v.innerHTML = '<div class="gate"><img class="logo" src="icon-192.png" alt=""><h2>Almost there</h2><p class="sub">config.js is missing the Hub\'s address. On the computer: Freight Hub › More › Outlook › Phone app › Download config.js, then upload it to GitHub with the other files.</p></div>'; return; }
    if (kind === 'off') { v.innerHTML = '<div class="gate"><img class="logo" src="icon-192.png" alt=""><h2>Turned off</h2><p class="sub">' + esc(msg || 'The phone app is turned off in the Hub.') + '</p><button class="btn pri" id="gateRetry" data-track="ph.gate.retry">Try again</button></div>'; $('#gateRetry').onclick = () => location.reload(); return; }
    v.innerHTML = '<div class="gate"><img class="logo" src="icon-192.png" alt=""><h2>Pair this ' + (window.innerWidth >= 768 ? 'tablet' : 'phone') + '</h2>' + (msg ? '<p class="warn">' + esc(msg) + '</p>' : '') +
      '<ol><li>On the computer, open Freight Hub › More › Outlook › Phone app.</li><li>Type a device name and click <b>Show a pairing code</b>.</li><li>Type the 6 digits here.</li></ol>' +
      '<input class="input code" id="pairCode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000 000" aria-label="Pairing code" data-track="ph.pair.code">' +
      '<button class="btn pri full" id="pairGo" data-track="ph.pair.go">Pair</button><p class="sub">The code works once, for 10 minutes. Each phone gets its own key, which you can turn off in the Hub.</p></div>';
    const go = async () => { const code = digits($('#pairCode').value); if (code.length !== 6) { toast('Type the 6 digits from the Hub.', { bad: 1 }); return; } const b = $('#pairGo'); b.disabled = true; b.textContent = 'Pairing…';
      try { const r = await post({ action: 'phPair', code, client: 'phone ' + APP_VER }); if (!r || !r.ok) throw new Error((r && r.message) || 'That didn\'t work.'); LS.set('key', r.key); LS.set('me', { name: r.name, owner: false, label: r.label }); toast('Paired as ' + r.name); start(); }
      catch (e) { toast(e.message, { bad: 1 }); b.disabled = false; b.textContent = 'Pair'; } };
    $('#pairGo').onclick = go; $('#pairCode').onkeydown = e => { if (e.key === 'Enter') go(); }; setTimeout(() => { try { $('#pairCode').focus(); } catch (e) { /* ignore */ } }, 100);
  }
  function ungate() { S.gated = false; document.body.classList.remove('gated'); $('#tabs').hidden = false; $('#btnRefresh').hidden = false; $('#btnSettings').hidden = false; }

  const b64 = buf => btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = s => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
  const rand = n => crypto.getRandomValues(new Uint8Array(n));
  const lockOn = () => !!LS.get('lockId', '');
  async function lockEnable() {
    if (!window.PublicKeyCredential || !navigator.credentials) throw new Error('This phone can\'t do Face ID or fingerprint for web apps.');
    const ok = PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable ? await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() : true; if (!ok) throw new Error('Turn on Face ID, Touch ID or a fingerprint in the phone\'s settings first.');
    const cred = await navigator.credentials.create({ publicKey: { challenge: rand(32), rp: { name: 'Freight Hub' }, user: { id: rand(16), name: (S.me && S.me.user) || 'freight-hub', displayName: (S.me && S.me.name) || 'Freight Hub' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000, attestation: 'none' } });
    LS.set('lockId', b64(cred.rawId)); }
  function lockScreen() {
    if (S.locked) return; S.locked = true; const d = document.createElement('div'); d.className = 'lockscreen'; d.id = 'lockscreen';
    d.innerHTML = '<div class="gate" style="height:100%"><img class="logo" src="icon-192.png" alt=""><h2>Freight Hub is locked</h2><p class="sub">Locked after 15 minutes away.</p><button class="btn pri full" id="unlockGo" data-track="ph.lock.unlock">Unlock with Face ID</button><button class="btn full" id="unlockPair" data-track="ph.lock.pair">Pair again with a Hub code</button></div>';
    document.body.appendChild(d);
    $('#unlockGo').onclick = async () => { try { await navigator.credentials.get({ publicKey: { challenge: rand(32), allowCredentials: [{ type: 'public-key', id: unb64(LS.get('lockId', '')) }], userVerification: 'required', timeout: 60000 } }); unlockDone(); } catch (e) { toast('Not unlocked. Try again, or pair again with a Hub code.', { bad: 1 }); } };
    $('#unlockPair').onclick = () => { LS.del('key'); LS.del('lockId'); unlockDone(true); gate('pair'); };
  }
  function unlockDone(noLoad) { S.locked = false; const d = $('#lockscreen'); if (d) d.remove(); if (!noLoad) { if (!S.me) start(); else refresh(true); } }

  /* ---------------- start ---------------- */
  async function start() {
    if (!CFG.api) { gate('setup'); return; } if (!LS.get('key', '')) { gate('pair'); return; }
    ungate(); const me0 = LS.get('me', null); S.me = me0; showWho(); render();
    if (lockOn() && !S.locked && !start.unlocked) { start.unlocked = true; lockScreen(); return; }
    try { const r = await api('phBoot'); S.me = r; LS.set('me', { name: r.name, owner: r.owner, label: (me0 && me0.label) || '' }); showWho(); checkVersion(r); } catch (e) { fail(e); if (e.quiet) return; }
    await refresh(true);
  }
  function showWho() { const w = $('#who'); if (S.me && S.me.name) { w.textContent = first(S.me.name); w.hidden = false; } }
  function checkVersion(r) { const v = s => String(s || '0').split('.').map(Number); const a = v(r.ph), b = v(APP_VER); const newer = (a[0] - b[0]) || (a[1] - b[1]) || ((a[2] || 0) - (b[2] || 0));
    if (newer > 0) { S.update = true; renderBanner(); } }
  async function refresh(quiet) {
    if (S.gated || S.locked || refresh.busy) return; refresh.busy = true; $('#btnRefresh').classList.add('spin');
    try { const r = await api('phLoads'); S.loads = r.loads || []; S.podsIn = r.podsIn || []; S.at = r.at; computeAlerts(); setBadge(); if (S.sel && S.detail[S.sel]) loadDetail(S.sel, true); }
    catch (e) { if (!quiet || !S.loads) fail(e); } finally { refresh.busy = false; $('#btnRefresh').classList.remove('spin'); render(); }
  }
  async function loadDetail(id, quiet) { const d = S.detail[id] = S.detail[id] || {}; d.loading = !d.load; if (!quiet) render();
    try { const r = await api('phLoad', { loadId: id }); Object.assign(d, { load: r.load, docs: r.docs, calls: r.calls, drafts: r.drafts, loading: false }); } catch (e) { d.loading = false; d.err = e.message; fail(e); } render(); }

  /* ---------------- alerts + icon number ---------------- */
  function computeAlerts() {
    const seen = LS.get('seen', {}); const now = Date.now(); Object.keys(seen).forEach(k => { if (now - seen[k] > 3 * 864e5) delete seen[k]; }); LS.set('seen', seen); const out = [];
    (S.loads || []).forEach(L => {
      if (L.overdue && !seen['o' + L.id]) out.push({ k: 'o' + L.id, id: L.id, t: 'Check call overdue · ' + L.id, s: L.pickup + ' → ' + L.delivery + (L.last ? ' · last ' + L.last.when : ' · no check call yet') });
      const pm = pickMs(L); if (pm && /^(Upcoming|Covered)/i.test(L.status) && pm - now < 2 * 3600e3 && pm - now > -3600e3 && !seen['p' + L.id]) out.push({ k: 'p' + L.id, id: L.id, t: 'Pickup at ' + fmtTime(L.pickTime) + ', not dispatched · ' + L.id, s: L.pickup + ' → ' + L.delivery + ' · ' + L.carrier });
    });
    (S.podsIn || []).forEach(p => { if (!seen['d' + p.id + p.at]) out.push({ k: 'd' + p.id + p.at, id: p.id, t: 'POD came in · ' + p.id, s: (p.by ? p.by + ' · ' : '') + p.when }); });
    S.alerts = out; renderBanner(); }
  function attention() { return (S.loads || []).filter(L => L.stage === 'paperwork' || L.overdue).length; }
  function setBadge() { const n = attention(); try { if (navigator.setAppBadge) { if (n) navigator.setAppBadge(n).catch(() => {}); else navigator.clearAppBadge().catch(() => {}); } } catch (e) { /* not supported */ }
    const db = $('#docBadge'); const p = (S.loads || []).filter(L => L.stage === 'paperwork').length; db.hidden = !p; db.textContent = p; }
  function renderBanner() { const b = $('#banner'); if (S.gated) { b.hidden = true; return; } const a = S.alerts.slice(0, 1); const more = S.alerts.length - a.length;
    let h = S.update ? '<button class="alert" id="updGo" data-track="ph.update"><span><b>Update ready</b><span class="meta">Tap to load the new version of the phone app.</span></span></button>' : '';
    h += a.map(x => '<div class="alert" role="status"><button class="card" style="border:0;padding:0;box-shadow:none;background:none" data-alert="' + esc(x.k) + '" data-id="' + esc(x.id) + '" data-track="ph.alert.open"><b>' + esc(x.t) + '</b><span class="meta">' + esc(x.s) + '</span></button><button class="x" data-alertx="' + esc(x.k) + '" aria-label="Dismiss" data-track="ph.alert.dismiss">×</button></div>').join('');
    if (more > 0) h += '<span class="meta" style="text-align:center">+' + more + ' more</span>'; b.innerHTML = h; b.hidden = !h;
    const u = $('#updGo'); if (u) u.onclick = updateNow; }
  function seeAlert(k) { const s = LS.get('seen', {}); s[k] = Date.now(); LS.set('seen', s); S.alerts = S.alerts.filter(a => a.k !== k); renderBanner(); }
  async function updateNow() { try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg) { await reg.update(); if (reg.waiting) reg.waiting.postMessage('skip'); } } catch (e) { /* reload anyway */ } setTimeout(() => location.reload(), 300); }

  /* ---------------- calls and texts ---------------- */
  const callsVia = () => LS.get('calls', 'rc');
  function contactLinks(num, msg) { const d = digits(num); if (d.length < 10) return null; const rc = callsVia() === 'rc';
    return { call: rc ? 'rcmobile://call?number=' + d : 'tel:' + d, text: rc ? 'rcmobile://sms?number=' + d + '&type=new' : 'sms:' + d + (isIOS ? '&' : '?') + 'body=' + encodeURIComponent(msg) }; }
  const drvMsg = L => 'Hi ' + (first(L.driver) || 'there') + ', RPM checking in on load ' + L.id + '. Where are you now and what is your ETA?';
  const dispMsg = L => 'Hi ' + (first(L.dispatch) || 'there') + ', RPM checking in on load ' + L.id + ' (' + L.pickup + ' to ' + L.delivery + '). Can you send an update and ETA?';
  function contactRow(L, who, name, num, msg) { const ln = contactLinks(num, msg); const nm = name || (who === 'd' ? 'Driver' : 'Dispatch');
    return '<div class="row"><div><b>' + esc(nm) + '</b> <span class="meta">' + (who === 'd' ? 'driver' : 'dispatch') + '</span><div class="phone">' + esc(num || 'no phone') + '</div></div>' + (num ? '<button class="btn sm" data-copy="' + esc(num) + '" data-track="ph.copy.' + who + '">Copy</button>' : '') + '</div>' +
      (ln ? '<div class="btns"><a class="btn" href="' + esc(ln.call) + '" data-contact="call" data-who="' + who + '" data-id="' + esc(L.id) + '" data-name="' + esc(nm) + '" data-track="ph.call.' + who + '">Call</a><a class="btn pri" href="' + esc(ln.text) + '" data-contact="text" data-who="' + who + '" data-id="' + esc(L.id) + '" data-name="' + esc(nm) + '" data-msg="' + esc(msg) + '" data-track="ph.text.' + who + '">Text</a></div>' : ''); }
  async function copyText(t) { try { await navigator.clipboard.writeText(t); return true; } catch (e) { return false; } }

  /* ---------------- tracking ---------------- */
  function loadCard(L) { const need = L.stage === 'paperwork' ? (/rejected/i.test(L.status) ? 'Invoice rejected' : 'POD missing · delivered ' + (L.deliveredAt ? L.deliveredAt.slice(5, 10).replace('-', '/') : L.deliv)) + (L.asked ? ' · asked ' + L.asked.slice(5, 10).replace('-', '/') : '') : '';
    return '<button class="card' + (S.sel === L.id && S.tab === 'track' ? ' sel' : '') + '" data-open="' + esc(L.id) + '" data-track="ph.load.open"><div class="row">' + pill(L.status) + '<span class="id">' + esc(L.id) + '</span></div>' +
      '<div class="route">' + esc(L.pickup) + '<span class="arr">→</span>' + esc(L.delivery) + '</div><div class="meta">' + esc([L.carrier, L.driver].filter(Boolean).join(' · ') || 'No carrier yet') + '</div>' +
      '<div class="meta">' + esc(need || (L.last ? 'Last update ' + L.last.when + (L.last.note ? ' · ' + L.last.note.slice(0, 60) : '') : 'Pick ' + L.ship + ' ' + fmtTime(L.pickTime))) + '</div>' + (L.overdue ? '<span class="warn">Check call overdue</span>' : '') + (L.issue ? '<span class="warn">Open issue</span>' : '') + '</button>'; }
  function listHTML() {
    if (!S.loads) return '<div class="loading"><i></i>Loading your loads…</div>';
    const q = S.q.trim().toLowerCase(); const m = S.loads.filter(L => !q || [L.id, L.pickup, L.delivery, L.carrier, L.driver, L.status].join(' ').toLowerCase().indexOf(q) >= 0);
    const road = m.filter(L => L.stage === 'active'), pw = m.filter(L => L.stage === 'paperwork');
    let h = '<div class="chips"><span class="chip">' + S.loads.filter(L => L.stage === 'active').length + ' on the road</span><span class="chip">' + S.loads.filter(L => L.overdue).length + ' overdue</span><span class="chip">' + S.loads.filter(L => L.stage === 'paperwork').length + ' need paperwork</span></div>';
    h += '<input class="input" id="search" type="search" placeholder="Search load #, city, carrier or driver" value="' + esc(S.q) + '" aria-label="Search loads" data-track="ph.search">';
    if (q.length >= 2) h += '<button class="btn full" id="findAll" data-track="ph.search.all">Search all loads in the Hub for "' + esc(S.q.trim()) + '"</button>';
    if (S.find && S.find.q === q) h += '<div class="sec">All loads · ' + S.find.loads.length + (S.find.more ? ' (+' + S.find.more + ' more)' : '') + '</div>' + (S.find.loads.map(loadCard).join('') || '<div class="empty">No load in the Hub matches.</div>');
    h += '<div class="sec">On the road · ' + road.length + '</div>' + (road.map(loadCard).join('') || '<div class="empty">' + (q ? 'No load on the road matches.' : 'Nothing on the road.') + '</div>');
    h += '<div class="sec">Waiting on paperwork · ' + pw.length + '</div>' + (pw.map(loadCard).join('') || '<div class="empty">' + (q ? 'Nothing matches.' : 'No POD missing.') + '</div>');
    if (S.at) h += '<p class="sub" style="text-align:center">Updated ' + esc(S.at.slice(11, 16)) + ' · tap ↻ to refresh</p>'; return h; }
  function stopsHTML(L) { const maps = c => (isIOS ? 'https://maps.apple.com/?q=' : 'https://www.google.com/maps/search/?api=1&query=') + encodeURIComponent(c);
    return (L.stops || []).map((s, i, a) => '<div class="stop"><div class="row"><b>' + (s.t === 'P' ? 'Pickup' : 'Delivery') + (a.length > 2 ? ' ' + (i + 1) + ' of ' + a.length : '') + ' · ' + esc(s.city || '—') + '</b>' + (s.sched ? '<span class="pill slate">' + esc(s.sched) + '</span>' : '') + '</div>' +
      '<div class="meta">' + esc([s.date ? new Date(s.date + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' }) : '', fmtTime(s.time), s.act].filter(Boolean).join(' · ') || 'No date yet') + '</div>' +
      (s.ref ? '<div class="row"><span class="phone">' + esc(s.ref) + '</span><button class="btn sm" data-copy="' + esc(s.ref) + '" data-track="ph.copy.ref">Copy</button></div>' : '') +
      (s.city ? '<a class="btn sm" href="' + esc(maps(s.city)) + '" target="_blank" rel="noopener" data-track="ph.maps">Open ' + esc(s.city) + ' in Maps</a>' : '') + '</div>').join(''); }
  function detailHTML(id) {
    const d = S.detail[id] || {}; const L = d.load || byId(id); if (!L) return '<div class="loading"><i></i>Loading…</div>';
    const cur = (STATUS_BTNS.find(b => b[1].test(L.status)) || [''])[0]; const closed = L.stage === 'closed' || /^(Paid|Completed|Shipment Cancel|TONU)/i.test(L.status);
    let h = '<div class="row"><span class="id">' + esc(L.id) + (L.board ? ' · ' + esc(L.board) : '') + '</span>' + (S.wide ? '' : '<button class="btn sm" id="closeDetail" data-track="ph.load.close">Close</button>') + '</div>';
    h += '<div>' + pill(L.status) + '</div><div class="route">' + esc(L.pickup) + '<span class="arr">→</span>' + esc(L.delivery) + '</div>';
    h += '<div class="meta">Pick ' + esc(L.ship + ' ' + fmtTime(L.pickTime)) + ' · Deliver ' + esc(L.deliv + ' ' + fmtTime(L.delivTime)) + (L.eta ? ' · ETA ' + esc(L.eta) : '') + '</div>';
    if (L.next) h += '<div class="note">Next: ' + esc(L.next) + '</div>'; if (L.issue) h += '<div class="warn">Open issue: ' + esc(L.issue) + '</div>';
    if (L.overdue) h += '<div class="warn">Check call overdue' + (L.last ? ' · last ' + esc(L.last.when) : '') + '</div>';
    h += '<div class="card"><div class="row"><b>' + esc(L.carrier || 'No carrier yet') + '</b>' + (L.truck || L.trailer ? '<span class="meta">' + esc(['Truck ' + (L.truck || '—'), 'Trailer ' + (L.trailer || '—')].join(' · ')) + '</span>' : '') + '</div>' +
      (L.dispPhone || L.dispatch ? contactRow(L, 'p', L.dispatch, L.dispPhone, dispMsg(L)) : '') + (L.driverPhone || L.driver ? contactRow(L, 'd', L.driver, L.driverPhone, drvMsg(L)) : '<div class="meta">No driver info yet.</div>') + '</div>';
    if (L.pay) h += '<div class="pay" aria-label="Pay (Andrew only)"><div><b>' + money(L.pay['Customer Pay']) + '</b><span>Customer Pay</span></div><div><b>' + money(L.pay['Carrier Pay']) + '</b><span>Carrier Pay</span></div><div><b>' + money(L.pay['Margin $']) + '</b><span>Margin $</span></div></div>';
    h += '<div class="card"><div class="sec" style="margin:0">Pickup and delivery</div>' + stopsHTML(L) + '</div>';
    h += '<div class="sec">Ask the carrier by email</div>' + (d.loading ? '<div class="meta">Loading templates…</div>' : (d.drafts || []).length ? '<div class="chips">' + d.drafts.map(t => '<button class="chip" data-draft="' + esc(t.id) + '" data-track="ph.email.' + esc(t.id) + '">' + esc(t.name) + '</button>').join('') + '</div>' : '<div class="meta">No email templates (no carrier email on this load?).</div>');
    if (L.asked) h += '<div class="meta">Paperwork requested ' + esc(L.asked.replace('T', ' ')) + '</div>';
    if (!closed) {
      h += '<div class="sec">Update status</div><div class="field"><label for="eta">ETA (optional, for Dispatched and En Route)</label><input class="input" id="eta" inputmode="numeric" placeholder="1600" maxlength="12" value="' + esc(S.eta[L.id] || '') + '" data-track="ph.status.eta"></div>';
      h += '<div class="btns3">' + STATUS_BTNS.map(b => '<button class="btn' + (b[0] === cur ? ' on' : '') + '" data-status="' + esc(b[0]) + '" data-track="ph.status.' + b[0].toLowerCase().replace(/\s/g, '') + '">' + esc(b[0]) + '</button>').join('') + '</div>';
    }
    h += '<div class="field"><label for="cc">Check call</label><textarea class="input" id="cc" rows="2" placeholder="Where is the driver? Any delay?" data-track="ph.cc.note">' + esc(S.cc[L.id] || '') + '</textarea></div><button class="btn full" id="ccSave" data-track="ph.cc.save">Save check call</button>';
    h += '<div class="sec">Paperwork</div>' + (d.loading ? '<div class="meta">Loading files…</div>' : (d.docs || []).length ? d.docs.map(x => '<div class="row"><span><b>' + esc(x.type) + '</b> <span class="meta">' + esc(x.name) + '</span></span><span class="meta">' + esc(x.at) + '</span></div>').join('') : '<div class="meta">No files on this load yet.</div>');
    h += '<button class="btn full" data-adddoc="' + esc(L.id) + '" data-track="ph.doc.forload">Add paperwork to this load</button>';
    if ((d.calls || []).length) h += '<div class="sec">Recent check calls</div>' + d.calls.map(c => '<div class="meta"><b>' + esc(c.when) + '</b> · ' + esc([c.status, c.loc, c.note].filter(Boolean).join(' · ')) + (c.by ? ' (' + esc(first(c.by)) + ')' : '') + '</div>').join('');
    return h; }
  function openLoad(id) { S.tab = 'track'; S.sel = id; render(); loadDetail(id); }
  async function setStatus(id, btn) {
    const L = byId(id); if (!L) return; const eta = (S.eta[id] || '').trim(); const bs = document.querySelectorAll('[data-status]'); bs.forEach(b => { b.disabled = true; });
    try { const r = await api('phStatus', { loadId: id, status: btn, eta }, { write: true }); delete S.eta[id]; toast(r.text, { undo: r.undoToken });
      if (btn === 'Delivered') { await refresh(true); await loadDetail(id, true); const t = ((S.detail[id] || {}).drafts || []).find(x => x.id === 'pod'); if (t) openCompose(id, 'pod'); }
      else { await refresh(true); } }
    catch (e) { fail(e); } finally { render(); } }
  async function saveCc(id) { const note = (S.cc[id] || '').trim(); if (!note) { toast('Type the check call first.', { bad: 1 }); return; } const b = $('#ccSave'); if (b) b.disabled = true;
    try { const r = await api('phCc', { loadId: id, note, method: S.ccMethod[id] || '' }, { write: true }); delete S.cc[id]; delete S.ccMethod[id]; toast(r.text, { undo: r.undoToken }); await refresh(true); } catch (e) { fail(e); if (b) b.disabled = false; } }

  /* ---------------- email requests ---------------- */
  function openCompose(id, tid) { const t = ((S.detail[id] || {}).drafts || []).find(x => x.id === tid); if (!t) return; S.compose = { id, tid, name: t.name, to: (t.to || []).join(', '), subject: t.subject, body: t.body }; render(); }
  const mailto = c => 'mailto:' + encodeURIComponent(c.to).replace(/%2C/g, ',').replace(/%40/g, '@') + '?subject=' + encodeURIComponent(c.subject) + '&body=' + encodeURIComponent(c.body);
  function composeHTML() { const c = S.compose; return '<div class="scrim" id="scrimC"><div class="sheet" role="dialog" aria-label="' + esc(c.name) + '"><div class="grab"></div><div class="row"><button class="btn sm" id="composeX" data-track="ph.email.close">Back</button><b>' + esc(c.name) + ' · ' + esc(c.id) + '</b></div>' +
    '<div class="field"><label for="cTo">To</label><input class="input" id="cTo" type="email" multiple value="' + esc(c.to) + '" data-track="ph.email.to"></div>' + (c.to ? '' : '<div class="warn">No carrier email on this load. Type one.</div>') +
    '<div class="field"><label for="cSubj">Subject</label><input class="input" id="cSubj" value="' + esc(c.subject) + '" data-track="ph.email.subject"></div>' +
    '<div class="field"><label for="cBody">Message</label><textarea class="input" id="cBody" rows="9" data-track="ph.email.body">' + esc(c.body) + '</textarea></div>' +
    '<a class="btn pri full" id="mailGo" href="' + esc(mailto(c)) + '" data-track="ph.email.open">Open in Outlook</a><p class="sub">Opens your phone\'s mail app with everything filled in, and you tap Send there. To use Outlook, make it the default mail app (iPhone: Settings › Apps › Default Apps › Email). No pay or rates go in these emails.</p></div></div>'; }
  async function composeSent() { const c = S.compose; S.compose = null; render(); if (c.tid !== 'pod' && c.tid !== 'inv') { toast('Email opened in your mail app'); return; }
    try { const r = await api('phAsked', { loadId: c.id, tpl: c.tid }, { write: true }); toast('Email opened · Paperwork Requested stamped', { undo: r.undoToken }); refresh(true); } catch (e) { fail(e); } }

  /* ---------------- paperwork ---------------- */
  const TYPE_GUESS = n => /pod|deliver|signed bol/i.test(n) ? 'POD' : /inv/i.test(n) ? 'Invoice' : /bol|lading/i.test(n) ? 'BOL' : /lumper/i.test(n) ? 'Lumper' : /scale/i.test(n) ? 'Scale' : /rate|\brc\b|confirm/i.test(n) ? 'Rate Con (Signed)' : '';
  function docsHTML() {
    const loads = (S.loads || []).slice(); if (S.docLoad && !loads.some(l => l.id === S.docLoad) && byId(S.docLoad)) loads.unshift(byId(S.docLoad));
    if (!S.docLoad && loads.length) S.docLoad = (loads.find(l => l.stage === 'paperwork') || loads[0]).id; const types = (S.me && S.me.docTypes) || ['POD', 'Rate Con (Signed)', 'Invoice', 'BOL', 'Lumper', 'Scale', 'Other'];
    let h = '<div class="field"><label for="docLoad">Load</label><select class="input" id="docLoad" data-track="ph.doc.load">' + (loads.length ? loads.map(l => '<option value="' + esc(l.id) + '"' + (l.id === S.docLoad ? ' selected' : '') + '>' + esc(l.id + ' · ' + l.pickup + ' → ' + l.delivery) + '</option>').join('') : '<option value="">Loading loads…</option>') + '</select></div>';
    h += '<div class="field"><label>Type</label><div class="chips">' + types.filter(t => t !== 'Email').map(t => '<button class="chip" data-type="' + esc(t) + '" aria-pressed="' + (t === S.docType) + '" data-track="ph.doc.type">' + esc(t) + '</button>').join('') + '</div></div>';
    h += '<div class="drop"><div><b>Choose a file</b><div class="sub">From Files, OneDrive, Downloads or an attachment you saved from Outlook. PDFs and photos, up to 20 MB each.</div></div><label class="btn pri" for="file" data-track="ph.doc.choose">Choose file</label><input id="file" type="file" accept="application/pdf,image/*" multiple hidden data-track="ph.doc.file">' +
      (S.files.length ? '<div class="files">' + S.files.map((f, i) => '<div class="row"><span>' + esc(f.name) + ' <span class="meta">' + Math.max(1, Math.round(f.size / 1024)) + ' KB</span></span><button class="btn sm" data-unfile="' + i + '" data-track="ph.doc.remove" aria-label="Remove ' + esc(f.name) + '">Remove</button></div>').join('') + '</div>' : '') + '</div>';
    h += '<button class="btn pri full" id="docSave" data-track="ph.doc.save" ' + (S.files.length && S.docLoad && !S.saving ? '' : 'disabled') + '>' + (S.saving ? 'Saving…' : 'Save ' + esc(S.docType) + (S.docLoad ? ' to ' + esc(S.docLoad) : '')) + '</button>';
    if (S.conflicts.length) h += S.conflicts.map((c, i) => '<div class="card" style="border-color:var(--amber-fg)"><b>' + esc(c.name) + '</b><div class="meta">' + esc(c.text) + '</div><div class="btns3"><button class="btn" data-resolve="replace" data-i="' + i + '" data-track="ph.doc.replace">Replace</button><button class="btn" data-resolve="new" data-i="' + i + '" data-track="ph.doc.new">Save as ' + esc(c.next || '(2)') + '</button><button class="btn" data-resolve="skip" data-i="' + i + '" data-track="ph.doc.skip">Skip</button></div></div>').join('');
    h += '<p class="note">A file still sitting in an email? Open the email in Outlook on your phone › ⋯ › Apps › Freight Hub, and save it from there. It lands in the same load folder.</p>';
    const pw = (S.loads || []).filter(l => l.stage === 'paperwork');
    h += '<div class="sec">Waiting on paperwork · ' + pw.length + '</div>' + (pw.map(l => '<button class="card' + (l.id === S.docLoad ? ' sel' : '') + '" data-pick="' + esc(l.id) + '" data-track="ph.doc.pick"><div class="row">' + pill(l.status) + '<span class="id">' + esc(l.id) + '</span></div><div class="route">' + esc(l.pickup) + '<span class="arr">→</span>' + esc(l.delivery) + '</div><div class="meta">' + esc(l.carrier) + (l.asked ? ' · requested ' + esc(l.asked.slice(5, 10).replace('-', '/')) : '') + '</div></button>').join('') || '<div class="empty">No POD missing.</div>');
    return h; }
  const readB64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, '')); r.onerror = () => no(new Error('Couldn\'t read ' + f.name)); r.readAsDataURL(f); });
  async function saveDocs() {
    if (!S.files.length || !S.docLoad) return; const big = S.files.find(f => f.size > 20 * 1024 * 1024); if (big) { toast(big.name + ' is bigger than 20 MB.', { bad: 1 }); return; }
    S.saving = true; render(); const id = S.docLoad, type = S.docType;
    try { const files = []; for (const f of S.files) files.push({ name: f.name, contentType: f.type || 'application/octet-stream', base64: await readB64(f) });
      const r = await api('phDoc', { loadId: id, type, files }, { write: true, timeout: 180000 }); S.files = []; S.conflicts = (r.conflicts || []).map(c => Object.assign({ loadId: id }, c));
      const parts = []; if (r.saved.length) parts.push(r.saved.length === 1 ? type + ' saved to ' + id : r.saved.length + ' files saved to ' + id); if (r.stamp) parts.push(r.stamp); if (r.skipped.length) parts.push(r.skipped.length + ' already on the load'); if (r.refused.length) parts.push(r.refused.map(x => x.name + ': ' + x.why).join('; ')); if (r.conflicts.length) parts.push('choose what to do below');
      toast(parts.join(' · ') || 'Nothing saved', { undo: r.undoToken || null }); delete S.detail[id]; refresh(true); }
    catch (e) { fail(e); } finally { S.saving = false; render(); } }
  async function resolve(i, choice) { const c = S.conflicts[i]; if (!c) return; try { const r = await api('phResolve', { docId: c.docId, choice }, { write: true }); S.conflicts.splice(i, 1); toast(choice === 'skip' ? 'Skipped' : 'Saved as ' + r.name, { undo: r.undoToken || null }); delete S.detail[c.loadId]; refresh(true); } catch (e) { fail(e); } render(); }

  /* ---------------- load matches ---------------- */
  const LISTS = [['all', 'All'], ['van', 'Van'], ['poweronly', 'Power Only'], ['flatbed', 'Flatbed'], ['reefer', 'Reefer'], ['todaytomorrow', 'Today & Tomorrow']];
  const EQ = { van: 'v', reefer: 'r', flatbed: 'f', poweronly: 'p' };
  function matchHTML() {
    const A = S.avail[S.list]; let h = '<div class="chips">' + LISTS.map(l => '<button class="chip" data-list="' + l[0] + '" aria-pressed="' + (S.list === l[0]) + '" data-track="ph.match.list">' + l[1] + '</button>').join('') + '</div>';
    if (!A) { loadAvail(); return h + '<div class="loading"><i></i>Loading available freight…</div>'; } if (A.err) return h + '<div class="empty">' + esc(A.err) + '</div>';
    h += '<div class="sub">' + A.total + ' load' + (A.total === 1 ? '' : 's') + (A.total > A.rows.length ? ' · showing ' + A.rows.length : '') + ' · Available Loads tab</div>';
    h += A.rows.map(r => { const open = S.open === r.id; const C = S.carriers[r.id];
      let c = '<div class="card"><div class="row"><span class="id">' + esc(r.id) + '</span><span class="pill slate">' + esc(r.equip || '—') + '</span></div><div class="route">' + esc(r.origin) + '<span class="arr">→</span>' + esc(r.dest) + '</div>' +
        '<div class="meta">' + esc([r.pickLab, fmtTime(r.pickTime), r.sched, r.miles ? r.miles + ' mi' : ''].filter(Boolean).join(' · ')) + '</div><button class="btn" data-carriers="' + esc(r.id) + '" aria-expanded="' + open + '" data-track="ph.match.carriers">' + (open ? 'Hide carriers' : 'Carriers who ran this lane') + '</button>';
      if (open) { if (!C) c += '<div class="loading"><i></i>Looking in RPM history…</div>'; else if (C.err) c += '<div class="meta">' + esc(C.err) + '</div>'; else if (!C.carriers.length) c += '<div class="meta">' + esc(C.note || 'No carriers found.') + '</div>';
        else c += C.carriers.map((x, i) => { const k = r.id + '|' + x.name; const done = S.outcome[k]; const msg = 'Hi ' + (first(x.dispatch) || 'there') + ', RPM has a load ' + r.origin + ' to ' + r.dest + ', pickup ' + r.pickLab + (r.pickTime ? ' ' + fmtTime(r.pickTime) : '') + ', ' + (r.equip || 'van') + '. Do you have a truck?'; const ln = contactLinks(x.phone, msg);
          return '<div class="carr"><div class="row"><b>' + esc(x.name) + '</b>' + (done ? '<span class="pill ' + ({ Booked: 'green', Passed: 'slate', 'No capacity': 'amber', Called: 'blue' }[done] || 'blue') + '">' + esc(done) + '</span>' : '') + '</div>' +
            '<div class="meta">' + esc([x.why, x.loads + ' load' + (x.loads === 1 ? '' : 's') + (x.loads90 ? ' (' + x.loads90 + ' in 90 days)' : ''), x.last ? 'last ' + x.last : '', x.onTime != null ? x.onTime + '% on time' : ''].filter(Boolean).join(' · ')) + '</div>' +
            (x.phone ? '<div class="row"><span class="phone">' + esc(x.phone) + (x.dispatch ? ' · ' + esc(x.dispatch) : '') + '</span><button class="btn sm" data-copy="' + esc(x.phone) + '" data-track="ph.copy.carrier">Copy</button></div>' : '<div class="meta">No phone in Carriers.</div>') +
            (ln ? '<div class="btns"><a class="btn" href="' + esc(ln.call) + '" data-track="ph.match.call">Call</a><a class="btn" href="' + esc(ln.text) + '" data-msg="' + esc(msg) + '" data-contact="mtext" data-track="ph.match.text">Text</a></div>' : '') +
            '<div class="chips">' + ['Called', 'Booked', 'Passed', 'No capacity'].map(o => '<button class="chip" data-out="' + o + '" data-row="' + esc(r.id) + '" data-ci="' + i + '" data-track="ph.match.' + o.toLowerCase().replace(/\s/g, '') + '">' + o + '</button>').join('') + '</div></div>'; }).join(''); }
      return c + '</div>'; }).join('') || '<div class="empty">No available freight on this list.</div>';
    return h; }
  async function loadAvail() { const l = S.list; if (loadAvail[l]) return; loadAvail[l] = 1; try { S.avail[l] = await api('phAvail', { list: l }); } catch (e) { S.avail[l] = { err: e.message }; } loadAvail[l] = 0; render(); }
  async function loadCarriers(r) { try { const q = { o: { city: r.ocity, state: r.ostate }, d: { city: r.dcity, state: r.dstate }, eq: EQ[(r.lists || [])[0]] || '' }; S.carriers[r.id] = await api('phCarriers', { q }); } catch (e) { S.carriers[r.id] = { err: e.message }; } render(); }
  async function outreach(rowId, ci, result) { const A = S.avail[S.list]; const r = A && A.rows.find(x => x.id === rowId); const c = r && S.carriers[rowId] && S.carriers[rowId].carriers[ci]; if (!c) return;
    try { const res = await api('phOutreach', { result, row: r, carrier: c }, { write: true }); const k = rowId + '|' + c.name; S.outcome[k] = result; render(); toast(res.text, { undo: res.undoToken, after: () => { delete S.outcome[k]; render(); } }); } catch (e) { fail(e); } }

  /* ---------------- add load ---------------- */
  const ADD_F = [['Load ID', 'text', '31599-00001'], ['Board', 'board'], ['Pickup', 'text', 'Elwood, IL'], ['Delivery', 'text', 'Columbus, OH'], ['Ship Date', 'date'], ['Pick Time', 'time'], ['Deliv. Date', 'date'], ['Carrier', 'text', 'Carrier name'], ['Driver Phone', 'tel', '(555) 555-0100']];
  function addHTML() {
    const owner = S.me && S.me.owner; const boards = (S.me && S.me.boards) || ['Active Loads']; const v = k => S.add[k] == null ? (k === 'Board' ? boards[0] : '') : S.add[k];
    const fld = f => { const id = 'add-' + f[0].replace(/\W+/g, ''); const e = S.addErr[f[0]];
      const inp = f[1] === 'board' ? '<select class="input" id="' + id + '" data-add="' + esc(f[0]) + '" data-track="ph.add.board">' + boards.map(b => '<option' + (b === v(f[0]) ? ' selected' : '') + '>' + esc(b) + '</option>').join('') + '</select>'
        : '<input class="input" id="' + id + '" type="' + f[1] + '" data-add="' + esc(f[0]) + '" value="' + esc(v(f[0])) + '"' + (f[2] ? ' placeholder="' + esc(f[2]) + '"' : '') + (f[0] === 'Load ID' ? ' inputmode="numeric" autocomplete="off"' : '') + (f[1] === 'money' ? ' inputmode="decimal"' : '') + ' data-track="ph.add.' + id.slice(4).toLowerCase() + '">';
      return '<div class="field"><label for="' + id + '">' + esc(f[0]) + '</label>' + inp + (e ? '<span class="err">' + esc(e) + '</span>' : '') + '</div>'; };
    let h = '<p class="sub">The short form. The load starts as Upcoming Pickup with the Hub\'s default load type; finish the rest on the computer.</p>';
    h += fld(ADD_F[0]) + fld(ADD_F[1]) + fld(ADD_F[2]) + fld(ADD_F[3]) + '<div class="grid2">' + fld(ADD_F[4]) + fld(ADD_F[5]) + '</div>' + fld(ADD_F[6]) + fld(ADD_F[7]) + fld(ADD_F[8]);
    if (owner) h += '<div class="grid2">' + fld(['Customer Pay', 'money', '1150']) + fld(['Carrier Pay', 'money', '875']) + '</div>';
    h += '<button class="btn pri full" id="addSave" data-track="ph.add.save">Save load</button>'; return h; }
  async function saveAdd() {
    S.addErr = {}; const f = Object.assign({}, S.add); if (!f.Board) f.Board = ((S.me && S.me.boards) || ['Active Loads'])[0]; const id = String(f['Load ID'] || '').trim();
    if (!/^\d{5}-\d{5}$/.test(id)) S.addErr['Load ID'] = 'Type the Load ID as 12345-67890.'; if (!String(f.Pickup || '').trim()) S.addErr.Pickup = 'Type the pickup city.'; if (!String(f.Delivery || '').trim()) S.addErr.Delivery = 'Type the delivery city.';
    if (Object.keys(S.addErr).length) { render(); toast('Fix the fields in red, then save.', { bad: 1 }); return; }
    const b = $('#addSave'); if (b) { b.disabled = true; b.textContent = 'Saving…'; }
    try { const r = await api('phAdd', { fields: f }, { write: true }); S.add = {}; toast(r.text, { undo: r.undoToken }); await refresh(true); openLoad(id); }
    catch (e) { if (e.res && e.res.field) S.addErr[e.res.field] = e.message; fail(e); render(); } }

  /* ---------------- settings ---------------- */
  function settingsHTML() { const via = callsVia(); const me = S.me || {};
    return '<div class="scrim" id="scrimS"><div class="sheet" role="dialog" aria-label="Settings"><div class="grab"></div><div class="row"><b style="font-size:18px">Settings</b><button class="btn sm" id="setX" data-track="ph.settings.close">Done</button></div>' +
      '<div class="meta">Signed in as <b>' + esc(me.name || '—') + '</b>' + (LS.get('me', {}).label ? ' · ' + esc(LS.get('me', {}).label) : '') + '</div>' +
      '<div class="field"><label>Calls and texts use</label><div class="seg" role="group" aria-label="Calls and texts use"><button data-via="rc" aria-pressed="' + (via === 'rc') + '" data-track="ph.settings.rc">RingCentral</button><button data-via="phone" aria-pressed="' + (via === 'phone') + '" data-track="ph.settings.phoneapps">Phone apps</button></div>' +
      '<span class="sub">' + (via === 'rc' ? 'Call and Text open the RingCentral app from your RPM number. RingCentral can\'t take the message, so it\'s copied for you to paste.' : 'Calls and texts use the phone\'s own Phone and Messages apps, from your personal number. The message is filled in.') + '</span></div>' +
      '<label class="row" style="justify-content:flex-start;gap:10px"><input type="checkbox" id="lockT" ' + (lockOn() ? 'checked' : '') + ' data-track="ph.settings.lock"> <span><b>Face ID or fingerprint lock</b><br><span class="sub">Locks the app after 15 minutes away.</span></span></label>' +
      '<button class="btn full" id="updCheck" data-track="ph.settings.update">Check for an update</button>' +
      (S.unpair ? '<div class="card" style="border-color:var(--red-fg)"><b>Unpair this phone?</b><span class="sub">The app forgets its key. Also turn the key off in the Hub (More › Outlook › Phone app).</span><div class="btns"><button class="btn" id="unpairNo" data-track="ph.settings.unpair.no">Keep it</button><button class="btn pri" id="unpairYes" data-track="ph.settings.unpair.yes">Unpair</button></div></div>'
        : '<button class="btn full" id="unpair" data-track="ph.settings.unpair">Unpair this phone</button>') +
      '<p class="sub" style="text-align:center">Phone app ' + APP_VER + (me.hub ? ' · Hub ' + esc(me.hub) : '') + '</p></div></div>'; }

  /* ---------------- render ---------------- */
  function render() {
    if (S.gated) return; const wide = S.wide = window.matchMedia('(min-width:768px)').matches; $('#title').textContent = TITLES[S.tab];
    document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === S.tab ? 'page' : 'false'));
    const v = $('#view'); const keep = { v: v.scrollTop, l: ($('#paneL') || {}).scrollTop, r: ($('#paneR') || {}).scrollTop }; const focus = document.activeElement && document.activeElement.id; const caret = focus && document.activeElement.selectionStart;
    const two = wide && S.tab === 'track'; v.classList.toggle('two', two);
    if (S.tab === 'track') { if (two && !S.sel && S.loads && S.loads.length) { S.sel = S.loads[0].id; loadDetail(S.sel, true); }
      v.innerHTML = two ? '<div class="split"><div class="pane" id="paneL">' + listHTML() + '</div><div class="pane" id="paneR">' + (S.sel ? detailHTML(S.sel) : '<div class="empty">Tap a load.</div>') + '</div></div>' : listHTML(); }
    else v.innerHTML = S.tab === 'docs' ? docsHTML() : S.tab === 'match' ? matchHTML() : addHTML();
    let layer = ''; if (!two && S.tab === 'track' && S.sel) layer += '<div class="scrim" id="scrimD"><div class="sheet" role="dialog" aria-label="Load ' + esc(S.sel) + '"><div class="grab"></div>' + detailHTML(S.sel) + '</div></div>';
    if (S.compose) layer += composeHTML(); if (S.settings) layer += settingsHTML();
    const L0 = $('#layer'); const sk = (L0.querySelector('.sheet') || {}).scrollTop; L0.innerHTML = layer; const sh = L0.querySelector('#scrimD .sheet'); if (sh && sk) sh.scrollTop = sk;
    v.scrollTop = keep.v || 0; if ($('#paneL') && keep.l) $('#paneL').scrollTop = keep.l; if ($('#paneR') && keep.r) $('#paneR').scrollTop = keep.r;
    if (focus && $('#' + focus) && /^(search|eta|cc|cTo|cSubj|cBody|add-)/.test(focus)) { const el = $('#' + focus); el.focus(); try { if (caret != null) el.setSelectionRange(caret, caret); } catch (e) { /* not text */ } }
    setBadge(); renderBanner(); }

  /* ---------------- events ---------------- */
  document.addEventListener('click', e => {
    const t = e.target.closest('button,a,[data-open]'); if (!t || S.gated && !t.closest('.gate')) return;
    if (t.id === 'btnRefresh') { S.avail = {}; S.carriers = {}; refresh(); return; }
    if (t.id === 'btnSettings') { S.settings = true; S.unpair = false; render(); return; }
    if (t.dataset.tab) { S.tab = t.dataset.tab; if (!S.wide) S.sel = null; S.compose = null; $('#view').scrollTop = 0; render(); return; }
    if (t.dataset.alert) { seeAlert(t.dataset.alert); openLoad(t.dataset.id); return; }
    if (t.dataset.alertx) { seeAlert(t.dataset.alertx); return; }
    if (t.dataset.open) { openLoad(t.dataset.open); return; }
    if (t.id === 'closeDetail') { S.sel = null; render(); return; }
    if (t.id === 'findAll') { const q = S.q.trim().toLowerCase(); t.disabled = true; api('phFind', { q }).then(r => { S.find = { q, loads: r.loads || [], more: r.more || 0 }; render(); }).catch(fail); return; }
    if (t.dataset.copy != null) { copyText(t.dataset.copy).then(ok => toast(ok ? 'Copied ' + t.dataset.copy : t.dataset.copy)); return; }
    if (t.dataset.contact) { const msg = t.dataset.msg || ''; if (t.dataset.contact === 'text' || t.dataset.contact === 'mtext') { if (callsVia() === 'rc' && msg) copyText(msg).then(ok => toast(ok ? 'Message copied. In RingCentral, long-press and paste.' : 'RingCentral is opening. Type: ' + msg)); }
      if (t.dataset.id) S.pendingLog = { id: t.dataset.id, kind: t.dataset.contact, who: t.dataset.who, name: t.dataset.name, at: Date.now() }; return; }   // the link itself opens RingCentral / Phone / Messages
    if (t.dataset.status) { setStatus(S.sel, t.dataset.status); return; }
    if (t.id === 'ccSave') { saveCc(S.sel); return; }
    if (t.dataset.draft) { openCompose(S.sel, t.dataset.draft); return; }
    if (t.id === 'composeX') { S.compose = null; render(); return; }
    if (t.id === 'mailGo') { const c = S.compose; c.to = $('#cTo').value; c.subject = $('#cSubj').value; c.body = $('#cBody').value; t.href = mailto(c); setTimeout(composeSent, 400); return; }
    if (t.dataset.adddoc) { S.docLoad = t.dataset.adddoc; S.tab = 'docs'; S.sel = S.wide ? S.sel : null; S.files = []; render(); return; }
    if (t.dataset.type) { S.docType = t.dataset.type; render(); return; }
    if (t.dataset.unfile != null) { S.files.splice(+t.dataset.unfile, 1); render(); return; }
    if (t.id === 'docSave') { saveDocs(); return; }
    if (t.dataset.resolve) { resolve(+t.dataset.i, t.dataset.resolve); return; }
    if (t.dataset.pick) { S.docLoad = t.dataset.pick; $('#view').scrollTop = 0; render(); return; }
    if (t.dataset.list) { S.list = t.dataset.list; S.open = null; render(); return; }
    if (t.dataset.carriers) { const id = t.dataset.carriers; S.open = S.open === id ? null : id; render(); if (S.open && !S.carriers[id]) { const r = S.avail[S.list].rows.find(x => x.id === id); loadCarriers(r); } return; }
    if (t.dataset.out) { outreach(t.dataset.row, +t.dataset.ci, t.dataset.out); return; }
    if (t.id === 'addSave') { saveAdd(); return; }
    if (t.id === 'setX') { S.settings = false; render(); return; }
    if (t.dataset.via) { LS.set('calls', t.dataset.via); render(); return; }
    if (t.id === 'updCheck') { updateNow(); return; }
    if (t.id === 'unpair') { S.unpair = true; render(); return; }
    if (t.id === 'unpairNo') { S.unpair = false; render(); return; }
    if (t.id === 'unpairYes') { LS.del('key'); LS.del('me'); LS.del('lockId'); S.settings = false; S.loads = null; S.detail = {}; gate('pair', 'This phone is unpaired. Turn its key off in the Hub too.'); return; }
  });
  document.addEventListener('click', e => { if (e.target.id === 'scrimD') { S.sel = null; render(); } else if (e.target.id === 'scrimS') { S.settings = false; render(); } else if (e.target.id === 'scrimC') { S.compose = null; render(); } });
  document.addEventListener('input', e => { const t = e.target;
    if (t.id === 'search') { S.q = t.value; clearTimeout(S.qt); S.qt = setTimeout(render, 200); return; }
    if (t.id === 'eta') { S.eta[S.sel] = t.value; return; } if (t.id === 'cc') { S.cc[S.sel] = t.value; return; }
    if (t.dataset.add) { S.add[t.dataset.add] = t.value; if (S.addErr[t.dataset.add]) { delete S.addErr[t.dataset.add]; } return; }
    if (S.compose && (t.id === 'cTo' || t.id === 'cSubj' || t.id === 'cBody')) { S.compose[{ cTo: 'to', cSubj: 'subject', cBody: 'body' }[t.id]] = t.value; const a = $('#mailGo'); if (a) a.href = mailto(S.compose); } });
  document.addEventListener('change', async e => { const t = e.target;
    if (t.id === 'docLoad') { S.docLoad = t.value; render(); return; }
    if (t.id === 'file') { const fs = Array.from(t.files || []); S.files = S.files.concat(fs).slice(0, 8); const g = fs.length === 1 && TYPE_GUESS(fs[0].name); if (g) S.docType = g; S.conflicts = []; render(); return; }
    if (t.dataset.add) { S.add[t.dataset.add] = t.value; return; }
    if (t.id === 'lockT') { if (t.checked) { try { await lockEnable(); toast('Lock on. Freight Hub locks after 15 minutes away.'); } catch (err) { t.checked = false; toast(err && err.name === 'NotAllowedError' ? 'Face ID was cancelled. The lock stays off.' : (err.message || 'Couldn\'t turn the lock on.'), { bad: 1 }); } } else { LS.del('lockId'); toast('Lock off'); } return; } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (S.compose) S.compose = null; else if (S.settings) S.settings = false; else if (S.sel && !S.wide) S.sel = null; render(); } });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { LS.set('hiddenAt', Date.now()); return; }
    const away = Date.now() - (LS.get('hiddenAt', 0) || Date.now()); if (lockOn() && away > 15 * 60000 && LS.get('key', '')) { lockScreen(); return; }
    const p = S.pendingLog; if (p && Date.now() - p.at < 20 * 60000) { S.pendingLog = null; const L = byId(p.id); const verb = p.kind === 'call' ? 'Called' : 'Texted';
      S.cc[p.id] = (S.cc[p.id] ? S.cc[p.id] + ' ' : '') + verb + ' ' + (p.name || (p.who === 'd' ? 'the driver' : 'dispatch')) + ' for an update. '; S.ccMethod[p.id] = (p.who === 'd' ? '' : 'd') + (p.kind === 'call' ? 'call' : 'text');
      if (L) { openLoad(p.id); toast('Back from ' + (callsVia() === 'rc' ? 'RingCentral' : (p.kind === 'call' ? 'the call' : 'Messages')) + '. Finish the check call and tap Save.'); setTimeout(() => { const c = $('#cc'); if (c) { c.focus(); c.setSelectionRange(c.value.length, c.value.length); c.scrollIntoView({ block: 'center' }); } }, 300); } return; }
    if (away > 60000) refresh(true); });
  window.addEventListener('resize', () => { clearTimeout(S.rt); S.rt = setTimeout(() => { const w = window.matchMedia('(min-width:768px)').matches; if (w !== S.wide) render(); }, 150); });
  setInterval(() => { if (document.visibilityState === 'visible' && !S.gated && !S.locked) refresh(true); }, 5 * 60000);
  window.addEventListener('online', () => refresh(true));

  /* ---------------- service worker (the app's own files only) ---------------- */
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').then(reg => { reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) { S.update = true; renderBanner(); } }); }); }).catch(() => { /* works without it */ });
    let reloaded = false; navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }
  window.__fh = { S, api, render, refresh, LS };   // for tests
  start();
})();
