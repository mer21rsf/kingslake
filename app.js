/* LCEM public site: data store (PHP server or browser demo mode), page rendering, 3D explorer, forms, chat. */
(function () {
  'use strict';
  const API = 'datafile/api.php';
  // Demo-mode (no PHP) default login: admin / temporary password (stored only as a salted SHA-256 hash). On a PHP server the password is set in api.php.
  window.LCEM_ADMIN_H = '55c329e9cbe64548e95328fbede67f2acf3549efd6e25b14ed3a41e78fb0d94e';
  const LKEY = 'lcem_db_v2';
  const $ = s => document.querySelector(s);
  const clone = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = p => p + Date.now().toString(36).toUpperCase().slice(-5) + Math.random().toString(36).slice(2, 5).toUpperCase();
  const now = () => new Date().toISOString();

  /* ====================== DATA STORE ====================== */
  const Store = {
    mode: 'local', token: '',
    async init() {
      try { this.token = sessionStorage.getItem('lcem_tok') || ''; } catch (e) { }
      try {
        const r = await fetch(API + '?a=ping&_=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' });
        const j = await r.json();
        if (j && j.ok && j.php) this.mode = 'server';
      } catch (e) { this.mode = 'local'; }
      if (this.mode === 'local' && !window.LCEM_DEMO) await new Promise(res => { const sc = document.createElement('script'); sc.src = 'datafile/demo.js'; sc.onload = sc.onerror = res; document.head.appendChild(sc); });
      return this.mode;
    },
    async post(a, body) {
      const r = await fetch(API + '?a=' + a, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Token': this.token }, body: JSON.stringify(body || {}) });
      let j; try { j = await r.json(); } catch (e) { throw new Error('Server error (' + r.status + ')'); }
      if (!j.ok) { const er = new Error(j.error || 'Request failed'); er.auth = j.auth; throw er; }
      return j;
    },
    /* ---- local (demo) database ---- */
    db() {
      if (this._mem) return this._mem;
      let d = null;
      try { d = JSON.parse(localStorage.getItem(LKEY) || 'null'); } catch (e) { }
      if (!d) d = this.fresh();
      if (!d.users) d.users = [{ u: 'admin', name: 'Site Admin', role: 'admin', h: window.LCEM_ADMIN_H, active: true }];
      if (!d.biz) d.biz = { reservationFee: 5000, holdDays: 30, defaultRate: 5, autoAssign: true, notifyEmail: '', rr: 0, dpPercent: 20, dpDueDays: 7 };
      d.sales = d.sales || []; delete d.pass;
      this._mem = d; return d;
    },
    // a fresh database: Kingslake layout + sample activity (demo.js) when present
    fresh() {
      const d = clone(window.LCEM_SEED), dm = window.LCEM_DEMO ? clone(window.LCEM_DEMO) : null;
      d.requests = dm ? dm.requests : []; d.sales = dm ? dm.sales : []; d.chats = dm ? dm.chats : {};
      if (dm && dm.lotPatch) d.lots.forEach(l => { if (dm.lotPatch[l.id]) Object.assign(l, dm.lotPatch[l.id]); });
      d.users = [{ u: 'admin', name: 'Site Admin', role: 'admin', h: window.LCEM_ADMIN_H, active: true }].concat(dm && dm.users ? dm.users : []);
      return d;
    },
    save(d) {
      this._mem = d;
      try { localStorage.setItem(LKEY, JSON.stringify(d)); }
      catch (e) { if (/quota/i.test(e.name + e.message)) throw new Error('Browser storage is full. Use smaller images, or upload the site to a PHP server.'); }
    },
    pub(d) {
      const pending = d.requests.filter(r => r.kind === 'reservation' && (r.status === 'pending' || r.status === 'for_sales')).map(r => r.lotId);
      return { settings: d.settings, world: d.world, groups: d.groups, lots: d.lots.map(l => ({ id: l.id, g: l.g, poly: l.poly, status: l.status, price: l.price, type: l.type, photo: l.photo || '', desc: l.desc || '' })), pending };
    },
    async getPublic() {
      if (this.mode === 'server') return await this.post('public');
      return this.pub(this.db());
    },
    async submit(req) {
      if (this.mode === 'server') return await this.post('submit', req);
      const d = this.db();
      const r = Object.assign({}, req, { id: uid(req.kind === 'reservation' ? 'R' : req.kind === 'visit' ? 'V' : 'Q'), created: now(), status: req.kind === 'inquiry' ? 'new' : 'pending' });
      delete r.website;
      if (r.kind === 'reservation') { const l = d.lots.find(x => x.id === r.lotId); if (!l || l.status !== 'available') throw new Error('Sorry, this lot is no longer available.'); }
      if (d.biz && d.biz.autoAssign) { const ag = d.users.filter(u => u.role === 'agent' && u.active !== false); if (ag.length) { r.agent = ag[(d.biz.rr || 0) % ag.length].u; r.log = [{ t: now(), by: 'system', x: 'Auto-assigned to ' + r.agent }]; d.biz.rr = ((d.biz.rr || 0) + 1) % ag.length; } }
      d.requests.unshift(r); this.save(d); return { ok: true, id: r.id };
    },
    async chatSend(o) {
      if (this.mode === 'server') return await this.post('chat_send', o);
      const d = this.db(); let t = o.tid && d.chats[o.tid];
      if (!t || t.key !== o.key) { t = { id: uid('C'), key: Math.random().toString(36).slice(2) + Date.now().toString(36), created: now(), msgs: [], ua: 0, uv: 0 }; d.chats[t.id] = t; }
      if (o.name) t.name = String(o.name).slice(0, 80); if (o.contact) t.contact = String(o.contact).slice(0, 120);
      t.msgs.push({ f: 'v', t: now(), x: String(o.text).slice(0, 2000) }); t.ua++;
      if (o.bot) t.msgs.push({ f: 'b', t: now(), x: String(o.bot).slice(0, 3000) });
      t.updated = now(); this.save(d);
      return { ok: true, tid: t.id, key: t.key, msgs: t.msgs };
    },
    async chatPoll(tid, key) {
      if (this.mode === 'server') return await this.post('chat_poll', { tid, key });
      const d = this.db(), t = d.chats[tid];
      if (!t || t.key !== key) return { ok: true, msgs: [], gone: true };
      const uv = t.uv; t.uv = 0; this.save(d); return { ok: true, msgs: t.msgs, uv };
    }
  };

  /* ====================== HELPERS ====================== */
  let S = null, DATA = null;
  const money = v => (S ? S.currency || '₱' : '₱') + Number(v || 0).toLocaleString('en-PH', { maximumFractionDigits: 0 });
  function toast(t, ms) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('on'), ms || 3200); }
  function openModal(html, wide) {
    $('#modalBody').innerHTML = html; $('.modal-box').classList.toggle('wide', !!wide);
    $('#modal').hidden = false; document.body.style.overflow = 'hidden';
    const f = $('#modalBody').querySelector('input:not([type=hidden]):not(.hp input),select,textarea'); if (f && window.innerWidth > 700) setTimeout(() => { if (!$('#modalBody').contains(document.activeElement)) f.focus(); }, 50);
  }
  function closeModal() { $('#modal').hidden = true; document.body.style.overflow = ''; }
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });
  const lotDims = l => {
    const p = l.poly, U = CemViewer.util, area = Math.abs(U.polyArea(p));
    let dim = '';
    if (p.length === 4) { const a = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), b = Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]); dim = a.toFixed(1) + ' × ' + b.toFixed(1) + ' m'; }
    return { area: area.toFixed(1) + ' m²', dim };
  };
  const groupName = id => { const g = (DATA.groups || []).find(x => x.id === id); return g ? g.name : id; };
  const statusLabel = l => l.status === 'available' && l._pending ? 'pending' : l.status;
  const statusText = { available: 'Available', reserved: 'Reserved', sold: 'Sold', unavailable: 'Not for sale', pending: 'Available · pending review' };

  /* ====================== PAGE RENDER ====================== */
  function renderPage() {
    S = DATA.settings;
    document.title = S.siteName + ' — Lots for Sale';
    document.documentElement.style.setProperty('--brand', S.themeColor || '#2f6b4f');
    const tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.content = S.themeColor || '#2f6b4f';
    $('#siteName').textContent = S.siteName; const lg = $('#logoText');
    if (S.logoImage) { lg.className = 'logo-img'; lg.innerHTML = `<img src="${esc(S.logoImage)}" alt="${esc(S.siteName)}">`; $('#siteName').hidden = true; } else { $('#siteName').hidden = false; lg.className = 'logo'; lg.textContent = S.logoText || S.siteName.split(/\s+/).map(w => w[0]).join('').slice(0, 3); }
    const an = $('#announce'); an.hidden = !S.announcement; an.textContent = S.announcement || '';
    $('#tagline').textContent = S.tagline || ''; $('#heroTitle').textContent = S.heroTitle || ''; $('#heroSub').textContent = S.heroSubtitle || '';
    const hb = $('#heroBg');
    if (S.heroImage) { hb.className = 'hero-bg'; hb.style.backgroundImage = 'url("' + S.heroImage.replace(/"/g, '%22') + '")'; } else { hb.className = 'hero-bg default'; hb.style.backgroundImage = ''; }
    const lots = DATA.lots, av = lots.filter(l => l.status === 'available').length;
    const minP = Math.min(...lots.filter(l => l.status === 'available').map(l => +l.price || 0).filter(Boolean));
    $('#stats').innerHTML = `<div class="stat"><b>${av}</b><span>Lots available</span></div><div class="stat"><b>${lots.length}</b><span>Total lots</span></div>` + (isFinite(minP) ? `<div class="stat"><b>${money(minP)}</b><span>Starting price</span></div>` : '');
    $('#typeCards').innerHTML = (S.lotTypes || []).map((t, i) => {
      const n = lots.filter(l => l.type === t.name && l.status === 'available').length;
      return `<div class="card tcard">${t.img ? `<img class="timg" src="${esc(t.img)}" alt="">` : ''}<h3>${esc(t.name)}</h3><div class="sz">${esc(t.size)}</div><div class="pr"><small>from </small>${money(t.price)}</div><div class="av">${n} available</div><p>${esc(t.desc)}</p><button class="btn btn-line btn-sm" data-type="${i}">View on map</button></div>`;
    }).join('');
    $('#aboutText').textContent = S.about || '';
    $('#features').innerHTML = (S.features || []).map(f => `<div><div class="ic">${esc(f.icon)}</div><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p></div>`).join('');
    $('#payList').innerHTML = (S.payments || []).map(p => `<div><h3>${esc(p.title)}</h3><p>${esc(p.text)}</p></div>`).join('');
    $('#faqList').innerHTML = (S.faqs || []).map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('');
    const C = S.contact || {};
    $('#contactGrid').innerHTML = [
      C.phone && `<div><div class="ic">📞</div><h3>Phone</h3><p><a href="tel:${esc(C.phone.replace(/[^\d+]/g, ''))}">${esc(C.phone)}</a></p></div>`,
      C.email && `<div><div class="ic">✉️</div><h3>Email</h3><p><a href="mailto:${esc(C.email)}">${esc(C.email)}</a></p></div>`,
      C.address && `<div><div class="ic">📍</div><h3>Address</h3><p>${esc(C.address)}${C.mapLink ? `<br><a href="${esc(C.mapLink)}" target="_blank" rel="noopener">Get directions →</a>` : ''}</p></div>`,
      C.hours && `<div><div class="ic">🕘</div><h3>Office Hours</h3><p>${esc(C.hours)}</p></div>`,
      C.facebook && `<div><div class="ic">👍</div><h3>Facebook</h3><p><a href="${esc(C.facebook)}" target="_blank" rel="noopener">Visit our page</a></p></div>`
    ].filter(Boolean).join('');
    $('#footText').textContent = '© ' + new Date().getFullYear() + ' ' + S.siteName;
    $('#visitForm').innerHTML = visitFields() + '<button class="btn btn-lg" style="width:100%">Request Site Visit</button>';
    const types = [...new Set(lots.map(l => l.type).filter(Boolean))];
    const ts = $('#typeSel'), cur = ts.value; ts.innerHTML = '<option value="">All types</option>' + types.map(t => `<option>${esc(t)}</option>`).join(''); ts.value = types.includes(cur) ? cur : '';
    $('#chat').style.display = S.chat && S.chat.enabled === false ? 'none' : '';
    $('#chatTitle').textContent = (S.chat && S.chat.title) || 'Chat with us';
  }

  /* ====================== 3D EXPLORER ====================== */
  let viewer = null; const F = { status: 'all', type: '' };
  function applyFilter() {
    const f = (F.status === 'all' && !F.type) ? null : l => (F.status === 'all' || l.status === F.status) && (!F.type || l.type === F.type);
    viewer && viewer.setFilter(f);
  }
  function initViewer() {
    viewer = new CemViewer($('#viewer'), {
      onSelect: l => showLot(l),
      tipHTML: l => `<b>${esc(l.id)}</b> · <span class="badge b-${statusLabel(l)}">${esc(statusText[statusLabel(l)].split(' ·')[0])}</span><br>${esc(l.type || '')}<br><b style="color:var(--brand)">${money(l.price)}</b>`,
      onMode: m => { document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.m === m)); $('#exBox').classList.toggle('walking', m === 'walk'); }
    });
    $('#modeSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) viewer.setMode(b.dataset.m); });
    $('#chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; F.status = b.dataset.f; document.querySelectorAll('#chips button').forEach(x => x.classList.toggle('on', x === b)); applyFilter(); });
    $('#typeSel').addEventListener('change', e => { F.type = e.target.value; applyFilter(); });
    $('#searchF').addEventListener('submit', e => {
      e.preventDefault(); const q = $('#searchIn').value.trim().toUpperCase(); if (!q) return;
      const l = DATA.lots.find(x => x.id.toUpperCase() === q) || DATA.lots.find(x => x.id.toUpperCase().startsWith(q));
      if (l) focusLot(l.id); else toast('Lot "' + q + '" not found');
    });
    $('#fsBtn').addEventListener('click', () => { const b = $('#exBox'); b.classList.toggle('fs'); document.body.style.overflow = b.classList.contains('fs') ? 'hidden' : ''; $('#fsBtn').textContent = b.classList.contains('fs') ? '✕' : '⛶'; });
    $('#listBtn').addEventListener('click', showList);
  }
  function focusLot(id) {
    const ex = $('#exBox'); if (!ex.classList.contains('fs')) ex.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const l = viewer.select(id, true); if (l) showLot(l);
  }
  function showLot(l) {
    const P = $('#lotPanel');
    if (!l) { P.classList.remove('on'); return; }
    const st = statusLabel(l), d = lotDims(l), C = S.contact || {};
    P.innerHTML = `<div class="lp-in"><div class="lp-top"><div><p class="lp-id">${esc(l.id)}</p><div class="lp-grp">${esc(groupName(l.g))}</div></div><button class="lp-x" data-act="close" aria-label="Close">✕</button></div>
      <div style="margin-top:8px"><span class="badge b-${st}">${esc(statusText[st])}</span></div>
      ${l.status === 'available' || l.status === 'reserved' ? `<div class="lp-price">${money(l.price)}</div>` : ''}
      ${(l.status === 'available' || l.status === 'reserved') && S.priceNote !== '' ? `<div style="font-size:12px;color:var(--mut)">${esc(S.priceNote == null ? 'Price excludes applicable taxes and fees.' : S.priceNote)}</div>` : ''}
      <div class="lp-rows"><span>Type</span><b>${esc(l.type || '—')}</b>${d.dim ? `<span>Size</span><b>${d.dim}</b>` : ''}<span>Area</span><b>${d.area}</b></div>
      ${l.desc ? `<p style="font-size:14px;color:var(--mut)">${esc(l.desc)}</p>` : ''}
      ${l.photo ? `<img src="${esc(l.photo)}" alt="" style="border-radius:10px;margin:6px 0">` : ''}
      ${l._pending ? '<div class="lp-note">Someone has already requested this lot and it is under review. You may still send a request as a backup.</div>' : ''}
      ${l.status === 'reserved' ? '<div class="lp-note">This lot is reserved. Ask us about similar lots nearby.</div>' : ''}
      <div class="lp-btns">
        ${l.status === 'available' ? '<button class="btn" data-act="reserve">📝 Request Reservation</button>' : ''}
        <div class="row"><button class="btn btn-line btn-sm" data-act="ask">💬 Ask about lot</button><button class="btn btn-line btn-sm" data-act="visit">📅 Site visit</button></div>
        <button class="btn btn-line btn-sm" data-act="street">${viewer.mode === 'walk' ? '🗺️ Back to Map view' : '🚶 See in Street View'}</button>
        ${C.phone ? `<a class="btn btn-line btn-sm" href="tel:${esc(C.phone.replace(/[^\d+]/g, ''))}">📞 Call ${esc(C.phone)}</a>` : ''}
      </div></div>`;
    P.classList.add('on');
    P.onclick = e => {
      const a = e.target.closest('[data-act]'); if (!a) return;
      const act = a.dataset.act;
      if (act === 'close') { P.classList.remove('on'); viewer.select(null); }
      if (act === 'reserve') reserveForm(l);
      if (act === 'ask') inquiryForm(l);
      if (act === 'visit') visitModal(l);
      if (act === 'street') { viewer.setMode(viewer.mode === 'walk' ? 'map' : 'walk'); if (viewer.mode === 'map') viewer.flyTo(l); showLot(l); }
    };
  }
  function showList() {
    const groups = DATA.groups || [];
    openModal(`<h2>Lot List</h2><div class="form"><div class="two"><label>Status<select id="lsS"><option value="available">Available</option><option value="">All</option><option value="reserved">Reserved</option><option value="sold">Sold</option></select></label>
      <label>Area<select id="lsG"><option value="">All areas</option>${groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select></label></div></div><div id="lsT" style="max-height:55vh;overflow:auto"></div>`, true);
    const draw = () => {
      const s = $('#lsS').value, g = $('#lsG').value;
      const rows = DATA.lots.filter(l => (!s || l.status === s) && (!g || l.g === g));
      $('#lsT').innerHTML = rows.length ? `<table class="ltable"><thead><tr><th>Lot</th><th>Type</th><th>Price</th><th>Status</th></tr></thead><tbody>${rows.slice(0, 600).map(l => `<tr class="click" data-id="${esc(l.id)}"><td><b>${esc(l.id)}</b><br><small>${esc(groupName(l.g))}</small></td><td>${esc(l.type)}</td><td>${money(l.price)}</td><td><span class="badge b-${statusLabel(l)}">${esc(statusLabel(l))}</span></td></tr>`).join('')}</tbody></table>` : '<p>No lots found.</p>';
    };
    $('#lsS').onchange = draw; $('#lsG').onchange = draw; draw();
    $('#lsT').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) { closeModal(); focusLot(tr.dataset.id); } };
  }

  /* ====================== FORMS ====================== */
  const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const who = () => `<div class="two"><label>Full name *<input name="name" required maxlength="80" autocomplete="name"></label><label>Mobile number *<input name="phone" required maxlength="30" inputmode="tel" autocomplete="tel"></label></div>
    <label>Email<input name="email" type="email" maxlength="120" autocomplete="email"></label><div class="hp"><input name="website" tabindex="-1" autocomplete="off"></div>`;
  function visitFields(l) {
    return who() + `<div class="two"><label>Preferred date *<input name="date" type="date" required min="${today()}"></label><label>Preferred time<select name="time">${(S.visitTimes || []).map(t => `<option>${esc(t)}</option>`).join('')}</select></label></div>
      <div class="two"><label>Number of persons<input name="persons" type="number" min="1" max="50" value="2"></label><label>Lot of interest<input name="lotId" value="${l ? esc(l.id) : ''}" placeholder="optional"></label></div>
      <label>Message<textarea name="message" maxlength="1500" placeholder="Anything we should know?"></textarea></label>`;
  }
  function reserveForm(l) {
    openModal(`<h2>Request Reservation</h2><p style="color:var(--mut)">Lot <b>${esc(l.id)}</b> · ${esc(l.type)} · <b style="color:var(--brand)">${money(l.price)}</b><br><small>Your request will be reviewed by our office. The lot is blocked for you once approved.</small></p>
      <form class="form" data-kind="reservation"><input type="hidden" name="lotId" value="${esc(l.id)}">${who()}
      <label>Payment option<select name="payment">${(S.payments || []).map(p => `<option>${esc(p.title)}</option>`).join('')}<option>Not sure yet</option></select></label>
      <label>Message<textarea name="message" maxlength="1500" placeholder="Questions or notes (optional)"></textarea></label>
      <button class="btn btn-lg" style="width:100%">Send Reservation Request</button></form>`);
  }
  function inquiryForm(l) {
    openModal(`<h2>Send an Inquiry</h2>${l ? `<p style="color:var(--mut)">About lot <b>${esc(l.id)}</b></p>` : ''}<form class="form" data-kind="inquiry">${l ? `<input type="hidden" name="lotId" value="${esc(l.id)}">` : ''}${who()}
      <label>Your question *<textarea name="message" required maxlength="2000"></textarea></label><button class="btn btn-lg" style="width:100%">Send Inquiry</button></form>`);
  }
  function visitModal(l) { openModal(`<h2>Book a Site Visit</h2><form class="form" data-kind="visit">${visitFields(l)}<button class="btn btn-lg" style="width:100%">Request Site Visit</button></form>`); }
  async function submitForm(form, kind) {
    const fd = new FormData(form), o = { kind }; fd.forEach((v, k) => o[k] = String(v).trim());
    if (o.website) return; // bot
    if (!o.name || !o.phone) return toast('Please enter your name and mobile number.');
    if (!/^[+\d][\d\s\-()]{6,}$/.test(o.phone)) return toast('Please enter a valid mobile number.');
    if (kind === 'visit' && !o.date) return toast('Please choose a date.');
    const btn = form.querySelector('button:last-of-type'); btn.disabled = true; const bt = btn.textContent; btn.textContent = 'Sending…';
    try {
      const r = await Store.submit(o);
      form.reset && form.reset();
      const msg = { reservation: 'Your reservation request has been sent. Our office will contact you to confirm.', visit: 'Your site visit request has been sent. We will contact you to confirm the schedule.', inquiry: 'Your inquiry has been sent. We will get back to you soon.' }[kind];
      openModal(`<div class="ok-ic">✅</div><h2 style="text-align:center">Thank you!</h2><p style="text-align:center">${msg}</p><p style="text-align:center;color:var(--mut)">Reference no: <b>${esc(r.id)}</b></p><div class="center"><button class="btn" data-close>OK</button></div>`);
      if (kind === 'reservation') loadPublic(true);
    } catch (e) { toast(e.message || 'Could not send. Please try again.'); }
    finally { btn.disabled = false; btn.textContent = bt; }
  }
  document.addEventListener('submit', e => {
    const f = e.target;
    if (f.id === 'visitForm') { e.preventDefault(); submitForm(f, 'visit'); }
    else if (f.dataset && f.dataset.kind) { e.preventDefault(); submitForm(f, f.dataset.kind); }
  });
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-type]');
    if (t && t.closest('#typeCards')) { const lt = S.lotTypes[+t.dataset.type]; F.type = lt.name; F.status = 'available'; $('#typeSel').value = [...$('#typeSel').options].some(o => o.value === lt.name) ? lt.name : ''; document.querySelectorAll('#chips button').forEach(x => x.classList.toggle('on', x.dataset.f === 'available')); applyFilter(); $('#exBox').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  });
  $('#inqBtn').addEventListener('click', () => inquiryForm(null));
  $('#burger').addEventListener('click', () => $('#menu').classList.toggle('open'));
  $('#menu').addEventListener('click', e => { if (e.target.tagName === 'A') $('#menu').classList.remove('open'); });

  /* ====================== CHAT ====================== */
  function botReply(text, first) {
    if (!S.chat || S.chat.autoReply === false) return first ? (S.chat && S.chat.awayText) || '' : '';
    const t = ' ' + text.toLowerCase() + ' ', has = (...w) => w.some(x => t.includes(x)), C = S.contact || {};
    let a = '';
    if (has('price', 'presyo', 'magkano', 'how much', 'cost', 'halaga', 'rate')) a = 'Our lot prices:\n' + (S.lotTypes || []).map(x => `• ${x.name} (${x.size}) – from ${money(x.price)}`).join('\n') + '\n\nTap any green lot on the 3D map to see its exact price.';
    else if (has('install', 'payment', 'bayad', 'hulog', 'hulugan', 'terms', 'downpayment', 'down payment', 'monthly')) a = 'Payment options:\n' + (S.payments || []).map(p => `• ${p.title}: ${p.text}`).join('\n');
    else if (has('visit', 'tour', 'schedule', 'bisita', 'appointment', 'tingnan')) a = 'You can book a free site visit using the "Book a Site Visit" form on this page. Choose your date and time and we will confirm.';
    else if (has('reserve', 'reservation', 'reserba', 'hold', 'book a lot')) a = 'To reserve: tap a green lot on the 3D map, then press "Request Reservation". Our office reviews each request, and once approved the lot is blocked for you.';
    else if (has('where', 'location', 'address', 'saan', 'direction', 'located')) a = 'We are located at ' + (C.address || 'our office') + '.' + (C.mapLink ? '\nDirections: ' + C.mapLink : '');
    else if (has('hours', ' open', 'oras', 'bukas', 'close')) a = 'Office hours: ' + (C.hours || '');
    else if (has('contact', 'phone', 'number', ' call', 'email', 'tawag', 'cellphone')) a = 'You can call us at ' + (C.phone || '') + (C.email ? ' or email ' + C.email : '') + '.';
    else {
      const words = s => s.toLowerCase().match(/[a-zñ]{4,}/g) || [];
      const tw = new Set(words(text)); let best = null, bs = 0;
      (S.faqs || []).forEach(f => { const sc = words(f.q).filter(w => tw.has(w)).length; if (sc > bs) { bs = sc; best = f; } });
      if (best && bs >= 2) a = best.a;
    }
    if (a && first) a += '\n\n' + (S.chat.awayText || '');
    return a || (first ? S.chat.awayText || '' : '');
  }
  const Chat = {
    tid: '', key: '', msgs: [], open: false,
    init() {
      try { const c = JSON.parse(localStorage.getItem('lcem_chat') || '{}'); this.tid = c.tid || ''; this.key = c.key || ''; } catch (e) { }
      $('#chatFab').onclick = () => this.toggle(true); $('#chatClose').onclick = () => this.toggle(false);
      $('#chatForm').onsubmit = e => { e.preventDefault(); this.send($('#chatText').value); };
      $('#chatMsgs').onclick = e => { const b = e.target.closest('[data-q]'); if (b) this.send(b.dataset.q); };
      if (this.tid) { this.poll(); }
      setInterval(() => { if (this.tid && (this.open || Date.now() % 30000 < 6000)) this.poll(); }, 6000);
    },
    toggle(o) {
      this.open = o; $('#chatBox').hidden = !o; $('#chatFab').style.display = o && window.innerWidth <= 480 ? 'none' : '';
      if (o) { $('#chatBadge').hidden = true; this.render(); if (this.tid) this.poll(); if (window.innerWidth > 700) $('#chatText').focus(); }
    },
    render() {
      const box = $('#chatMsgs'), g = (S.chat && S.chat.greeting) || 'Hello! How can we help?';
      const tm = t => { try { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
      let h = `<div class="cm cm-bot">${esc(g)}</div>`;
      if (!this.msgs.length) h += `<div class="quick"><button data-q="How much are the lot prices?">Lot prices</button><button data-q="What are the payment options?">Payment plans</button><button data-q="How do I reserve a lot?">How to reserve</button><button data-q="I want to schedule a site visit">Site visit</button></div>`;
      h += this.msgs.map(m => `<div class="cm cm-${m.f === 'v' ? 'v' : m.f === 'a' ? 'a' : 'bot'}">${m.f === 'a' ? '<b style="font-size:11px;color:var(--brand)">Staff</b><br>' : ''}${esc(m.x)}<small>${tm(m.t)}</small></div>`).join('');
      box.innerHTML = h; box.scrollTop = box.scrollHeight;
      $('#chatWho').style.display = this.tid ? 'none' : '';
    },
    async send(text) {
      text = (text || '').trim(); if (!text) return;
      $('#chatText').value = '';
      const first = !this.tid;
      this.msgs.push({ f: 'v', t: now(), x: text }); this.render();
      try {
        const r = await Store.chatSend({ tid: this.tid, key: this.key, text, name: $('#chatName').value.trim(), contact: $('#chatContact').value.trim(), bot: botReply(text, first) });
        this.tid = r.tid; this.key = r.key; this.msgs = r.msgs;
        try { localStorage.setItem('lcem_chat', JSON.stringify({ tid: this.tid, key: this.key })); } catch (e) { }
        this.render();
      } catch (e) { toast(e.message || 'Message not sent'); }
    },
    async poll() {
      try {
        const r = await Store.chatPoll(this.tid, this.key);
        if (r.gone) { this.tid = ''; this.key = ''; this.msgs = []; localStorage.removeItem('lcem_chat'); return; }
        const changed = r.msgs.length !== this.msgs.length; this.msgs = r.msgs;
        if (changed && this.open) this.render();
        if (!this.open && r.uv > 0) { const b = $('#chatBadge'); b.hidden = false; b.textContent = r.uv; }
      } catch (e) { }
    }
  };

  /* ====================== BOOT ====================== */
  async function loadPublic(keepView) {
    try { DATA = await Store.getPublic(); }
    catch (e) { console.warn('Server data failed, using defaults', e); DATA = Store.pub(Store.db()); }
    const pend = new Set(DATA.pending || []);
    DATA.lots.forEach(l => { l._pending = l.status === 'available' && pend.has(l.id); });
    renderPage();
    if (viewer) viewer.setData({ world: DATA.world, groups: DATA.groups, lots: DATA.lots, siteName: DATA.settings.siteName });
    applyFilter();
  }
  function openAdmin() {
    const go = () => window.LcemAdmin.open();
    if (window.LcemAdmin) return go();
    const s = document.createElement('script'); s.src = 'datafile/admin.js'; s.onload = go; s.onerror = () => toast('Could not load admin module'); document.body.appendChild(s);
  }
  $('#adminLink').addEventListener('click', e => { e.preventDefault(); history.replaceState(null, '', '#admin'); openAdmin(); });

  window.LCEM = { Store, esc, money: v => money(v), toast, openModal, closeModal, reload: loadPublic, uid, now, clone, get data() { return DATA; } };

  (async function boot() {
    await Store.init();
    initViewer();
    await loadPublic();
    Chat.init();
    if (location.hash === '#admin') openAdmin();
    const m = location.hash.match(/^#lot=(.+)$/); if (m) focusLot(decodeURIComponent(m[1]));
  })();
})();
