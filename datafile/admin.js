/* LCEM Admin — users & roles, requests, agent assignment, chat, map/area editor, lots, pricing, sales & commission, site content. */
(function () {
  'use strict';
  const L = window.LCEM, Store = L.Store, esc = L.esc, toast = L.toast, clone = L.clone, uid = L.uid, now = L.now;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const money = v => L.money(v);
  const U = window.CemViewer.util;
  const r2 = v => Math.round(v * 100) / 100;
  const fmtD = t => { if (!t) return ''; try { const d = new Date(t); return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { return t; } };

  /* ---------- sha256 (demo mode only; the PHP server uses password_hash) ---------- */
  function sha256(s) {
    s = unescape(encodeURIComponent(s));
    const K = [], H = []; let p = 0;
    const isP = n => { for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; };
    for (let n = 2; p < 64; n++) if (isP(n)) { if (p < 8) H[p] = (Math.pow(n, .5) * 4294967296) | 0; K[p++] = (Math.pow(n, 1 / 3) * 4294967296) | 0; }
    const w = [], l = s.length * 8; s += '\x80'; while (s.length % 64 - 56) s += '\x00';
    for (let i = 0; i < s.length; i++) w[i >> 2] |= s.charCodeAt(i) << ((3 - i) % 4) * 8;
    w[w.length] = (l / 4294967296) | 0; w[w.length] = l;
    const rr = (v, n) => (v >>> n) | (v << (32 - n));
    for (let j = 0; j < w.length;) {
      const W = w.slice(j, j += 16), o = H.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = W[i - 15], w2 = W[i - 2], a = H[0], e = H[4];
        const t1 = H[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & H[5]) ^ (~e & H[6])) + K[i] + (W[i] = i < 16 ? W[i] : (W[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + W[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        const t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & H[1]) ^ (a & H[2]) ^ (H[1] & H[2]));
        H.unshift((t1 + t2) | 0); H[4] = (H[4] + t1) | 0; H.length = 8;
      }
      for (let i = 0; i < 8; i++) H[i] = (H[i] + o[i]) | 0;
    }
    return H.map(v => ('00000000' + (v >>> 0).toString(16)).slice(-8)).join('');
  }
  const ph = (u, p) => sha256('lcem:' + u.toLowerCase() + ':' + p);


  /* ---------- in-page dialogs (native confirm/prompt are blocked in some viewers) ---------- */
  function ask(msg, o) {
    o = o || {};
    return new Promise(res => {
      const w = document.createElement('div'); w.className = 'modal'; w.style.zIndex = 500;
      w.innerHTML = `<div class="modal-box" style="max-width:420px"><p style="white-space:pre-line;font-size:16px;margin:0 0 14px">${esc(msg)}</p>${o.input != null ? `<input class="ask-in" style="width:100%;padding:11px;border:1px solid #d6d2c6;border-radius:10px;font:16px var(--sans);margin-bottom:14px" value="${esc(o.input)}">` : ''}
        <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button class="btn btn-line" data-r="0">${esc(o.no || 'Cancel')}</button><button class="btn ${o.danger ? 'btn-red' : ''}" data-r="1">${esc(o.yes || 'OK')}</button></div></div>`;
      document.body.appendChild(w);
      const inp = w.querySelector('.ask-in'); if (inp) setTimeout(() => { inp.focus(); inp.select(); }, 30); else setTimeout(() => w.querySelector('[data-r="1"]').focus(), 30);
      const done = v => { w.remove(); res(v); };
      w.onclick = e => { const b = e.target.closest('[data-r]'); if (b) done(o.input != null ? (b.dataset.r === '1' ? inp.value : null) : b.dataset.r === '1'); };
      w.onkeydown = e => { if (e.key === 'Enter' && inp) done(inp.value); if (e.key === 'Escape') done(o.input != null ? null : false); };
    });
  }
  const askText = (msg, def) => ask(msg, { input: def == null ? '' : def });
  const SS = { m: {}, get(k) { try { return sessionStorage.getItem(k); } catch (e) { return this.m[k] || null; } }, set(k, v) { this.m[k] = v; try { sessionStorage.setItem(k, v); } catch (e) { } }, del(k) { delete this.m[k]; try { sessionStorage.removeItem(k); } catch (e) { } } };

  /* ---------- roles & permissions ---------- */
  const ROLES = { admin: 'Site Admin', manager: 'Manager', sales: 'Sales Department', accounting: 'Sales Accounting', agent: 'Agent / Employee' };
  const PERMS = {
    admin: ['users', 'content', 'layout', 'system', 'reqdelete', 'chatdelete', 'upload', 'assign', 'chat', 'accounts'],
    manager: ['content', 'layout', 'pricing', 'lots', 'approve', 'sell', 'commission', 'reqdelete', 'chatdelete', 'upload', 'assign', 'chat', 'agent_ops', 'sales_ops', 'accounts', 'payments', 'payfix', 'commission_pay', 'breakdown'],
    sales: ['sales_ops', 'accounts', 'payments', 'breakdown'],
    accounting: ['accounts', 'payments', 'payfix', 'commission_pay', 'breakdown'],
    agent: ['chat', 'agent_ops']
  };
  // reservation pipeline: pending (agent calls client) -> for_sales (sales sets downpayment) -> reserved (lot blocked, payments) -> sold (fully paid)
  const STAGE = { pending: 'With agent', for_sales: 'Sales: set downpayment', reserved: 'Reserved · paying', approved: 'Reserved · paying', sold: 'Sold', rejected: 'Rejected', cancelled: 'Cancelled' };
  const BIZ0 = { reservationFee: 5000, holdDays: 30, defaultRate: 5, autoAssign: true, notifyEmail: '', rr: 0, dpPercent: 20, dpDueDays: 7, taxName: 'VAT', taxRate: 12, taxApply: true, taxOnReceipt: true, fees: [{ name: 'Documentation & processing fee', type: 'fixed', v: 3500 }, { name: 'Perpetual care fee', type: 'percent', v: 5 }] };
  const r2m = v => Math.round((+v || 0) * 100) / 100;
  // agents and receipts only ever see the total contract amount
  const forAgent = r => { const c = r.contract; if (!c) return r; return Object.assign({}, r, { contract: { price: c.price, dp: c.dp, dpDue: c.dpDue, months: c.months, monthly: c.monthly, terms: c.terms } }); };
  const paidOf = r => (r.payments || []).reduce((a, p) => a + (+p.amt || 0), 0);
  const todayS = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const dpOverdue = r => (r.status === 'reserved' || r.status === 'approved') && r.contract && r.contract.dpDue && paidOf(r) < +r.contract.dp && r.contract.dpDue < todayS();
  let ME = null; // logged-in user
  const can = p => ME && (PERMS[ME.role] || []).includes(p);

  /* ====================== LOCAL (DEMO) API — mirrors api.php ====================== */
  function ensureDb(d) {
    d.requests = d.requests || []; d.chats = d.chats || {}; d.sales = d.sales || [];
    d.users = d.users || [{ u: 'admin', name: 'Site Admin', role: 'admin', h: window.LCEM_ADMIN_H, active: true }];
    d.biz = Object.assign({}, BIZ0, d.biz || {});
    return d;
  }
  const pubUser = u => ({ u: u.u, name: u.name, role: u.role, rate: u.rate, phone: u.phone, email: u.email, active: u.active !== false });
  function filtered(d, me) {
    const mine = r => r.agent === me.u;
    const out = { settings: d.settings, world: d.world, groups: d.groups, lots: d.lots, me: pubUser(me) };
    const office = me.role === 'sales' || me.role === 'accounting';
    out.requests = me.role === 'agent' ? d.requests.filter(mine).map(forAgent) : office ? d.requests.filter(r => r.kind === 'reservation') : d.requests;
    const ch = office ? [] : Object.values(d.chats).filter(t => me.role !== 'agent' || !t.agent || t.agent === me.u).map(t => { const c = Object.assign({}, t); delete c.key; return c; });
    out.chats = ch.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
    out.sales = me.role === 'agent' ? d.sales.filter(mine) : d.sales;
    out.users = me.role === 'admin' ? d.users.map(pubUser) : d.users.filter(u => me.role === 'manager' || u.u === me.u).map(pubUser);
    if (me.role === 'agent' || office) out.users = d.users.map(u => u.u === me.u ? pubUser(u) : { u: u.u, name: u.name, role: u.role, active: u.active !== false });
    out.biz = me.role === 'agent' ? { reservationFee: d.biz.reservationFee, holdDays: d.biz.holdDays } : d.biz;
    return out;
  }
  const deny = () => { throw new Error('You do not have permission for this.'); };
  const resGet = (d, id) => { const r = d.requests.find(x => x.id === id); if (!r || r.kind !== 'reservation') throw new Error('Reservation not found'); return r; };
  const wlog = (r, me, x) => (r.log = r.log || []).push({ t: now(), by: me.u, x });
  const keepBiz = (o, n) => { const k = ['status', 'price', 'holder', 'agent', 'reqId', 'saleId', 'notes']; k.forEach(f => { if (o[f] !== undefined) n[f] = o[f]; else delete n[f]; }); };
  function sellLot(d, me, b) {
    const lot = d.lots.find(l => l.id === b.lotId); if (!lot) throw new Error('Lot not found');
    if (lot.status === 'sold') throw new Error('Lot is already sold');
    const ag = b.agent && d.users.find(u => u.u === b.agent);
    const rate = b.rate !== '' && b.rate != null ? +b.rate : (ag && ag.rate != null && ag.rate !== '' ? +ag.rate : +d.biz.defaultRate || 0);
    const price = +b.price || +lot.price || 0;
    const s = { total: +b.total || price, tax: +b.tax || 0, id: uid('S'), lotId: lot.id, buyer: String(b.buyer || lot.holder || '').slice(0, 100), phone: b.phone || '', price, agent: ag ? ag.u : '', rate: ag ? rate : 0, amount: ag ? Math.round(price * rate) / 100 : 0, date: b.date || now().slice(0, 10), paid: false, by: me.u, reqId: b.reqId || lot.reqId || '', created: now(), terms: b.terms || '' };
    d.sales.unshift(s);
    Object.assign(lot, { status: 'sold', holder: s.buyer, agent: s.agent, saleId: s.id });
    if (s.reqId) { const r = d.requests.find(x => x.id === s.reqId); if (r) { r.status = 'sold'; (r.log = r.log || []).push({ t: now(), by: me.u, x: 'Sold' }); } }
    return s;
  }
  const LocalAPI = {
    me(d, me) { return { user: pubUser(me) }; },
    all(d, me) { return filtered(d, me); },
    save_content(d, me, b) {
      if (!can('content')) deny();
      const s = Object.assign({}, b.settings);
      if (!can('pricing')) { s.lotTypes = d.settings.lotTypes; s.payments = d.settings.payments; s.currency = d.settings.currency; }
      d.settings = s;
    },
    save_pricing(d, me, b) {
      if (!can('pricing')) deny();
      Object.assign(d.settings, { lotTypes: b.lotTypes, payments: b.payments, currency: b.currency });
      const rr = d.biz.rr; d.biz = Object.assign({}, BIZ0, b.biz, { rr, fees: (b.biz.fees || []).filter(f => f && f.name).map(f => ({ name: String(f.name).slice(0, 60), type: f.type === 'percent' ? 'percent' : 'fixed', v: Math.max(0, +f.v || 0) })) });
      (b.rates || []).forEach(x => { const u = d.users.find(y => y.u === x.u); if (u) u.rate = x.rate === '' ? '' : +x.rate; });
      if (b.bulk) d.lots.forEach(l => { if ((!b.bulk.g || l.g === b.bulk.g) && (!b.bulk.type || l.type === b.bulk.type) && l.status === 'available') l.price = +b.bulk.price; });
    },
    save_layout(d, me, b) {
      if (!can('layout')) deny();
      const old = {}; d.lots.forEach(l => old[l.id] = l);
      const types = {}; (d.settings.lotTypes || []).forEach(t => types[t.name] = t.price);
      const lots = b.lots.map(n => {
        n = Object.assign({}, n);
        if (!can('lots')) { if (old[n.id]) keepBiz(old[n.id], n); else { n.status = 'available'; n.price = types[n.type] || 0; delete n.holder; delete n.agent; } }
        return n;
      });
      if (!can('lots')) { const gone = d.lots.filter(l => l.status !== 'available' && !lots.some(n => n.id === l.id)); if (gone.length) throw new Error('Only a manager can remove lots that are reserved or sold: ' + gone.map(l => l.id).slice(0, 5).join(', ')); }
      d.lots = lots; d.world = b.world; d.groups = b.groups;
    },
    save_lots(d, me, b) {
      if (!can('lots')) deny();
      (b.changes || []).forEach(c => { const l = d.lots.find(x => x.id === c.id); if (l) ['price', 'status', 'type', 'holder', 'agent', 'desc', 'notes'].forEach(k => { if (c[k] !== undefined) l[k] = k === 'price' ? +c[k] : c[k]; }); });
      if (b.remove) d.lots = d.lots.filter(l => !b.remove.includes(l.id));
    },
    req_update(d, me, b) {
      const r = d.requests.find(x => x.id === b.id); if (!r) throw new Error('Request not found');
      if (me.role === 'agent' && r.agent !== me.u) deny();
      if (me.role === 'sales' && r.kind !== 'reservation') deny();
      const log = (x) => (r.log = r.log || []).push({ t: now(), by: me.u, x });
      if (b.agent !== undefined) { if (!can('assign')) deny(); r.agent = b.agent; log(b.agent ? 'Assigned to ' + b.agent : 'Unassigned'); }
      if (b.note !== undefined && b.note !== r.note) { r.note = String(b.note).slice(0, 3000); log('Note updated'); }
      if (b.status && b.status !== r.status) {
        const lot = r.lotId && d.lots.find(l => l.id === r.lotId);
        if (r.kind === 'reservation') {
          if (!['rejected', 'cancelled', 'pending'].includes(b.status)) throw new Error('Use the reservation workflow buttons.');
          if (r.status === 'sold') throw new Error('This reservation is already sold.');
          const okAgent = can('agent_ops') && (me.role !== 'agent' || r.agent === me.u);
          if (r.status === 'pending' && !okAgent && !can('sales_ops')) deny();
          if (r.status !== 'pending' && !can('sales_ops') && !(b.status === 'pending' && okAgent && ['rejected', 'cancelled'].includes(r.status) && !r.contract)) deny();
          if (lot && lot.reqId === r.id && lot.status === 'reserved') { lot.status = 'available'; delete lot.holder; delete lot.reqId; log('Lot ' + lot.id + ' released'); }
          if (b.status === 'pending') { delete r.contract; }
        }
        log('Status: ' + b.status); r.status = b.status;
      }
      r.updated = now();
    },
    req_delete(d, me, b) { if (!can('reqdelete')) deny(); d.requests = d.requests.filter(r => r.id !== b.id); },
    res_forward(d, me, b) { // agent talked to client -> Sales Department
      const r = resGet(d, b.id);
      if (!can('agent_ops') || (me.role === 'agent' && r.agent !== me.u)) deny();
      if (r.status !== 'pending') throw new Error('This reservation is not waiting for the agent.');
      const lot = d.lots.find(l => l.id === r.lotId); if (!lot) throw new Error('Lot not found');
      if (lot.status !== 'available' && lot.reqId !== r.id) throw new Error('Lot ' + lot.id + ' is already ' + lot.status + '. Offer the client another lot.');
      if (!r.agent && me.role === 'agent') r.agent = me.u;
      r.status = 'for_sales'; r.fwdAt = now(); if (b.note) r.agentNote = String(b.note).slice(0, 1500);
      wlog(r, me, 'Agent approved — forwarded to Sales' + (b.note ? ': ' + b.note : '')); r.updated = now();
    },
    res_back(d, me, b) {
      const r = resGet(d, b.id); if (!can('sales_ops')) deny();
      if (r.status !== 'for_sales') throw new Error('Only reservations waiting for Sales can be sent back.');
      r.status = 'pending'; wlog(r, me, 'Sent back to agent' + (b.note ? ': ' + b.note : '')); r.updated = now();
    },
    res_setdp(d, me, b) { // sales sets downpayment -> lot becomes RESERVED on the main page
      const r = resGet(d, b.id); if (!can('sales_ops')) deny();
      if (!['for_sales', 'reserved', 'approved'].includes(r.status)) throw new Error('This reservation is not with Sales.');
      const lot = d.lots.find(l => l.id === r.lotId); if (!lot) throw new Error('Lot not found');
      if (lot.status !== 'available' && lot.reqId !== r.id) throw new Error('Lot ' + lot.id + ' is already ' + lot.status + ' by another client.');
      const selling = can('lots') && +b.selling > 0 ? +b.selling : (r.contract && r.contract.selling) || +lot.price;
      const taxRate = b.applyTax ? +d.biz.taxRate || 0 : 0, tax = r2m(selling * taxRate / 100);
      const fees = (Array.isArray(b.fees) ? b.fees : []).map(f => ({ name: String(f.name || 'Fee').slice(0, 60), amt: r2m(Math.max(0, +f.amt || 0)) })).filter(f => f.amt > 0).slice(0, 12);
      const misc = r2m(fees.reduce((a, f) => a + f.amt, 0)); if (misc > selling) throw new Error('Misc fees look too high — please check the amounts.');
      const price = r2m(selling + tax + misc);
      const dp = +b.dp, months = Math.max(0, Math.min(120, parseInt(b.months, 10) || 0));
      if (!(dp > 0) || dp > price) throw new Error('Enter a downpayment between 1 and the contract price.');
      if (!b.dpDue) throw new Error('Set the downpayment due date.');
      const first = !r.contract;
      r.contract = { selling, taxName: d.biz.taxName || 'Tax', taxRate, tax, fees, misc, price, dp, dpDue: b.dpDue, months, monthly: months ? Math.round((price - dp) / months * 100) / 100 : 0, terms: String(b.terms || '').slice(0, 200), setBy: me.u, setAt: now() };
      Object.assign(lot, { status: 'reserved', holder: r.name, reqId: r.id, agent: r.agent || '' });
      r.status = 'reserved';
      wlog(r, me, (first ? 'Downpayment set' : 'Terms updated') + ': ' + money(dp) + ' due ' + b.dpDue + (months ? ', balance in ' + months + ' months' : ', balance in full') + ' — lot ' + lot.id + ' RESERVED');
      r.updated = now();
    },
    res_pay(d, me, b) { // record a payment; full payment -> SOLD automatically
      const r = resGet(d, b.id); if (!can('payments')) deny();
      if (!['reserved', 'approved'].includes(r.status) || !r.contract) throw new Error('Set the downpayment first.');
      const amt = Math.round((+b.amt || 0) * 100) / 100; if (!(amt > 0)) throw new Error('Enter the amount received.');
      const before = paidOf(r);
      (r.payments = r.payments || []).push({ id: uid('P'), amt, date: b.date || todayS(), ref: String(b.ref || '').slice(0, 60), method: String(b.method || '').slice(0, 30), by: me.u, t: now() });
      const total = before + amt;
      wlog(r, me, 'Payment ' + money(amt) + (b.ref ? ' (OR ' + b.ref + ')' : '') + ' — total paid ' + money(total));
      if (before < r.contract.dp && total >= r.contract.dp) { r.dpPaidAt = now(); wlog(r, me, 'Downpayment complete'); }
      r.updated = now();
      if (total >= r.contract.price - 0.009) {
        sellLot(d, me, { lotId: r.lotId, reqId: r.id, buyer: r.name, phone: r.phone, price: r.contract.selling || r.contract.price, total: r.contract.price, tax: r.contract.tax || 0, agent: r.agent, date: b.date || todayS(), terms: r.contract.months ? r.contract.months + ' months' : 'Full payment' });
        return { sold: true };
      }
      return { sold: false };
    },
    res_paydel(d, me, b) {
      const r = resGet(d, b.id); if (!can('payfix')) deny();
      if (r.status === 'sold') throw new Error('Sold accounts cannot be changed. Delete the sale record first.');
      const p = (r.payments || []).find(x => x.id === b.pid); if (!p) throw new Error('Payment not found');
      r.payments = r.payments.filter(x => x !== p); wlog(r, me, 'Payment ' + money(p.amt) + ' removed (correction)');
    },
    sell(d, me, b) { if (!can('sell')) deny(); return { sale: sellLot(d, me, b) }; },
    sale_update(d, me, b) {
      if (!can('commission') && !(can('commission_pay') && Object.keys(b).every(k => k === 'id' || k === 'paid'))) deny();
      const s = d.sales.find(x => x.id === b.id); if (!s) throw new Error('Sale not found');
      if (b.paid !== undefined) { s.paid = !!b.paid; s.paidDate = s.paid ? now().slice(0, 10) : ''; }
      if (b.agent !== undefined || b.rate !== undefined || b.price !== undefined) {
        if (b.agent !== undefined) s.agent = b.agent; if (b.rate !== undefined) s.rate = +b.rate; if (b.price !== undefined) s.price = +b.price;
        s.amount = s.agent ? Math.round(s.price * s.rate) / 100 : 0;
        const lot = d.lots.find(l => l.id === s.lotId); if (lot && lot.saleId === s.id) lot.agent = s.agent;
      }
    },
    sale_delete(d, me, b) {
      if (!can('commission')) deny();
      const s = d.sales.find(x => x.id === b.id); if (!s) return;
      d.sales = d.sales.filter(x => x.id !== b.id);
      const lot = d.lots.find(l => l.id === s.lotId);
      if (b.restore && lot && lot.saleId === s.id) { lot.status = 'available'; ['holder', 'agent', 'saleId', 'reqId'].forEach(k => delete lot[k]); }
    },
    chat_reply(d, me, b) {
      if (!can('chat')) deny();
      const t = d.chats[b.tid]; if (!t) throw new Error('Chat not found');
      if (me.role === 'agent' && t.agent && t.agent !== me.u) deny();
      if (me.role === 'agent' && !t.agent) t.agent = me.u;
      t.msgs.push({ f: 'a', t: now(), x: String(b.text).slice(0, 3000), by: me.name || me.u }); t.uv = (t.uv || 0) + 1; t.ua = 0; t.updated = now();
    },
    chat_read(d, me, b) { const t = d.chats[b.tid]; if (t) t.ua = 0; },
    chat_assign(d, me, b) { if (!can('assign')) deny(); const t = d.chats[b.tid]; if (t) t.agent = b.agent; },
    chat_delete(d, me, b) { if (!can('chatdelete')) deny(); delete d.chats[b.tid]; },
    user_save(d, me, b) {
      if (!can('users')) deny();
      const un = String(b.u || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(un)) throw new Error('Username: 3–30 letters, numbers, dot, dash or underscore.');
      let u = d.users.find(x => x.u === un);
      if (!u) { if (!b.password) throw new Error('Set a password for the new user.'); u = { u: un, created: now() }; d.users.push(u); }
      if (u.u === me.u && b.role !== 'admin') throw new Error('You cannot remove your own admin role.');
      if (u.u === me.u && b.active === false) throw new Error('You cannot deactivate yourself.');
      Object.assign(u, { name: b.name || un, role: ROLES[b.role] ? b.role : 'agent', phone: b.phone || '', email: b.email || '', active: b.active !== false });
      if (u.rate === undefined) u.rate = '';
      if (b.password) { if (b.password.length < 8) throw new Error('Password must be at least 8 characters.'); u.h = ph(u.u, b.password); }
    },
    user_delete(d, me, b) { if (!can('users')) deny(); if (b.u === me.u) throw new Error('You cannot delete yourself.'); d.users = d.users.filter(u => u.u !== b.u); },
    password(d, me, b) {
      const u = d.users.find(x => x.u === me.u);
      if (u.h !== ph(u.u, b.old || '')) throw new Error('Current password is wrong.');
      if (!b.new || b.new.length < 8) throw new Error('New password must be at least 8 characters.');
      u.h = ph(u.u, b.new);
    },
    export(d, me) { if (!can('system')) deny(); const o = clone(d); return { data: o }; },
    import(d, me, b) {
      if (!can('system')) deny();
      const n = b.data; if (!n || !n.settings || !n.lots) throw new Error('Invalid backup file');
      Object.keys(d).forEach(k => delete d[k]); Object.assign(d, n); ensureDb(d);
      if (!d.users.some(u => u.role === 'admin' && u.active !== false)) d.users.push({ u: 'admin', name: 'Site Admin', role: 'admin', h: window.LCEM_ADMIN_H, active: true });
    },
    reset(d, me) {
      if (!can('system')) deny();
      const keepU = d.users; const s = clone(window.LCEM_SEED);
      Object.keys(d).forEach(k => delete d[k]); Object.assign(d, s); ensureDb(d); d.users = keepU;
    }
  };

  /* ---------- unified admin calls ---------- */
  const API = {
    async call(a, b) {
      if (Store.mode === 'server') {
        try { return await Store.post(a, b || {}); }
        catch (e) { if (e.auth) { logoutLocal(); showLogin('Your session expired. Please log in again.'); } throw e; }
      }
      const d = ensureDb(Store.db());
      const me = d.users.find(u => u.u === SS.get('lcem_local_user') && u.active !== false);
      if (!me) { showLogin('Please log in.'); throw new Error('Not logged in'); }
      ME = pubUser(me);
      const r = LocalAPI[a](d, me, b || {}) || {};
      Store.save(d); return Object.assign({ ok: true }, r);
    },
    async login(u, p) {
      u = u.trim().toLowerCase();
      if (Store.mode === 'server') { const j = await Store.post('login', { u, p }); Store.token = j.token; SS.set('lcem_tok', j.token); return j.user; }
      const d = ensureDb(Store.db()); const me = d.users.find(x => x.u === u && x.active !== false);
      if (!me || me.h !== ph(u, p)) { await new Promise(r => setTimeout(r, 600)); throw new Error('Wrong username or password.'); }
      Store.save(d); SS.set('lcem_local_user', u); return pubUser(me);
    },
    async upload(file, kind) {
      if (!can('upload')) throw new Error('No permission to upload.');
      const max = kind === 'map' ? 4096 : kind === 'hero' ? 2200 : 1200;
      const blob = await shrink(file, Store.mode === 'server' ? max : Math.min(max, kind === 'map' ? 2600 : 1600), Store.mode === 'server' ? .9 : .8);
      if (Store.mode !== 'server') return await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
      const fd = new FormData(); fd.append('file', blob, (file.name || 'image').replace(/\.[^.]+$/, '') + '.jpg'); fd.append('kind', kind);
      const r = await fetch('datafile/api.php?a=upload', { method: 'POST', body: fd, credentials: 'same-origin', headers: { 'X-Token': Store.token } });
      const j = await r.json().catch(() => ({ ok: false, error: 'Upload failed (' + r.status + ')' }));
      if (!j.ok) throw new Error(j.error || 'Upload failed'); return j.url;
    }
  };
  function shrink(file, max, q) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        let w = img.naturalWidth, h = img.naturalHeight; const k = Math.min(1, max / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
        const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url); c.toBlob(b => b ? res(b) : rej(new Error('Image conversion failed')), 'image/jpeg', q);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Not a valid image file')); };
      img.src = url;
    });
  }
  function logoutLocal() { ME = null; SS.del('lcem_tok'); SS.del('lcem_local_user'); Store.token = ''; }

  /* ====================== SHELL ====================== */
  let root, D = null, tab = 'dash', dirty = false, pollT = null;
  const CSS = `
.adm{position:fixed;inset:0;z-index:150;background:#f2f1ec;display:flex;flex-direction:column;font-family:var(--sans);color:var(--ink)}
.adm-top{display:flex;align-items:center;gap:10px;padding:10px 14px;background:#1f2a24;color:#fff;flex-wrap:wrap}
.adm-top b{font:600 17px var(--serif)}.adm-top .sp{flex:1}
.adm-top button,.adm-top a{background:rgba(255,255,255,.12);color:#fff;border:0;border-radius:8px;padding:7px 12px;font:600 13px var(--sans);cursor:pointer;text-decoration:none}
.adm-who{font-size:12px;opacity:.85}
.mode-b{font-size:11px;padding:3px 8px;border-radius:6px;background:#3b7a55}.mode-b.demo{background:#b8860b}
.adm-tabs{display:flex;gap:2px;overflow-x:auto;background:#fff;border-bottom:1px solid var(--line);padding:0 8px;-webkit-overflow-scrolling:touch;flex:none}
.adm-tabs button{border:0;background:none;padding:12px 13px;font:600 14px var(--sans);color:var(--mut);cursor:pointer;white-space:nowrap;border-bottom:3px solid transparent;position:relative}
.adm-tabs button.on{color:var(--brand);border-color:var(--brand)}
.adm-tabs i{font-style:normal;background:#d93025;color:#fff;border-radius:9px;font-size:11px;padding:1px 6px;margin-left:4px}
.adm-main{flex:1;overflow:auto;padding:18px;-webkit-overflow-scrolling:touch}
.adm-main.full{padding:0;overflow:hidden;display:flex}
.adm h2{font-size:1.4rem;margin:0 0 14px}.adm h3{font-size:1.1rem;margin:18px 0 10px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:18px}
.kpi{background:#fff;border-radius:12px;padding:14px 16px;border:1px solid var(--line)}.kpi b{display:block;font:700 1.6rem var(--serif)}.kpi span{font-size:13px;color:var(--mut)}
.box{background:#fff;border-radius:12px;border:1px solid var(--line);padding:16px;margin-bottom:14px}
.row-f{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px}
.adm input,.adm select,.adm textarea{border:1px solid #d6d2c6;border-radius:8px;padding:8px 10px;font:14px var(--sans);background:#fff;color:var(--ink);max-width:100%}
.adm textarea{width:100%;min-height:70px}
.adm .btn{padding:8px 14px;font-size:14px}.adm .btn-sm{padding:6px 11px;font-size:13px}
.btn-red{background:#c0392b}.btn-red:hover{background:#a03024}
.rq{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:10px}
.rq-h{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.rq-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:4px 14px;font-size:14px;margin:10px 0}
.rq-g span{color:var(--mut)}
.rq-a{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.k-reservation{background:#e3eefc;color:#1d4f91}.k-visit{background:#efe6fb;color:#5b2b91}.k-inquiry{background:#fdeee4;color:#9a4a12}
.s-pending,.s-new{background:#fff3cd;color:#8a6500}.s-approved,.s-done,.s-sold,.s-confirmed{background:#dff3e5;color:#1d7a3c}.s-rejected,.s-cancelled{background:#f8e0de;color:#a12d22}
.log{font-size:12px;color:var(--mut);margin-top:6px}
.tbl{width:100%;border-collapse:collapse;font-size:13.5px;background:#fff}
.tbl th,.tbl td{padding:8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle}
.tbl th{background:#faf9f5;position:sticky;top:0;z-index:1}
.tbl input,.tbl select{padding:5px 7px;font-size:13px}
.tw{overflow:auto;max-height:65vh;border:1px solid var(--line);border-radius:10px}
.fgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px 16px}
.fgrid label,.fl{display:block;font-size:12.5px;font-weight:600;color:var(--mut)}
.fgrid input,.fgrid select,.fgrid textarea,.fl input,.fl select,.fl textarea{display:block;width:100%;margin-top:3px}
.le-row{display:grid;gap:6px;align-items:start;background:#faf9f5;border:1px solid var(--line);border-radius:10px;padding:8px;margin-bottom:6px}
.le-row .le-b{display:flex;gap:4px}
.le-row button{border:1px solid var(--line);background:#fff;border-radius:6px;cursor:pointer;padding:4px 8px}
.pipe{display:flex;align-items:stretch;gap:4px;margin:0 0 14px;overflow-x:auto}.pipe i{align-self:center;color:var(--mut);font-style:normal;font-size:20px}
.pipe button{flex:1;min-width:130px;background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px 12px;text-align:left;cursor:pointer;font:13px var(--sans);color:var(--mut)}
.pipe button b{display:block;font:700 1.4rem var(--serif);color:var(--ink)}.pipe button.on{border-color:var(--brand);box-shadow:0 0 0 2px rgba(47,107,79,.2)}
.stp{display:flex;gap:4px;margin:10px 0 2px;flex-wrap:wrap}.stp span{font-size:12px;padding:3px 10px;border-radius:999px;background:#efede6;color:var(--mut)}.stp .dn{background:#dff3e5;color:#1d7a3c}.stp .cu{background:var(--brand);color:#fff;font-weight:600}
.bd{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px;margin-bottom:8px;padding-bottom:8px;border-bottom:1px dashed #cfd9cc}.bd span{white-space:nowrap}
.fee{margin-bottom:6px}.fee input{margin-top:0!important}
.payb{background:#f7f9f5;border:1px solid #dfe8dc;border-radius:10px;padding:10px 12px;margin-top:8px}
.bar{height:8px;background:#e6e3da;border-radius:6px;overflow:hidden}.bar i{display:block;height:100%;background:linear-gradient(90deg,var(--brand),#58a77a)}
.s-for_sales,.s-reserved{background:#e3eefc;color:#1d4f91}
.savebar{position:sticky;bottom:-18px;background:rgba(242,241,236,.95);padding:12px 0;display:flex;gap:8px;align-items:center;margin-top:10px}
.login{max-width:380px;margin:8vh auto;background:#fff;padding:28px;border-radius:16px;box-shadow:var(--sh)}
.login input{width:100%;margin:6px 0 12px;padding:12px}
.hint{font-size:12.5px;color:var(--mut)}
.warnbox{background:#fff7e0;border:1px solid #f0d77a;color:#6d5300;border-radius:10px;padding:10px 12px;font-size:13px;margin-bottom:12px}
/* chat */
.ach{display:flex;gap:12px;height:calc(100vh - 160px);min-height:420px}
.ach-l{width:300px;flex:none;background:#fff;border:1px solid var(--line);border-radius:12px;overflow:auto}
.ach-l div{padding:10px 12px;border-bottom:1px solid var(--line);cursor:pointer;font-size:13px}
.ach-l div.on{background:#eef5f0}.ach-l div b{font-size:14px}.ach-l i{font-style:normal;background:#d93025;color:#fff;border-radius:9px;font-size:11px;padding:1px 6px;float:right}
.ach-r{flex:1;display:flex;flex-direction:column;background:#fff;border:1px solid var(--line);border-radius:12px;overflow:hidden;min-width:0}
.ach-r .chat-msgs .cm-v{align-self:flex-start;background:#fff;color:var(--ink);border:1px solid var(--line)}
.ach-r .chat-msgs .cm-a{align-self:flex-end;background:var(--brand);color:#fff}
@media(max-width:760px){.ach{flex-direction:column;height:auto}.ach-l{width:auto;max-height:220px}.ach-r{height:65vh}}
/* map editor */
.me{display:flex;flex:1;min-height:0;width:100%}
.me-c{flex:1;position:relative;min-width:0;background:#dfe6d6}
.me-c canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block}
.me-tools{position:absolute;left:8px;top:8px;right:8px;display:flex;flex-wrap:wrap;gap:5px;z-index:2;pointer-events:none}
.me-tools button{pointer-events:auto;border:0;background:#fff;border-radius:9px;padding:8px 10px;font:600 13px var(--sans);box-shadow:0 2px 6px rgba(0,0,0,.15);cursor:pointer}
.me-tools button.on{background:var(--brand);color:#fff}
.me-tools .save{background:#c9a24a;color:#fff}.me-tools .save.dirty{background:#d35400;animation:pl 1.2s infinite}
@keyframes pl{50%{box-shadow:0 0 0 5px rgba(211,84,0,.25)}}
.me-help{position:absolute;left:8px;bottom:8px;background:rgba(255,255,255,.92);border-radius:8px;padding:6px 10px;font-size:12px;z-index:2;max-width:70%}
.me-s{width:330px;flex:none;overflow:auto;background:#fff;border-left:1px solid var(--line);padding:14px}
@media(max-width:860px){.me{flex-direction:column}.me-c{flex:none;height:58vh}.me-s{width:auto;border-left:0;border-top:1px solid var(--line);flex:1}}
.adm-main.full.mob{overflow:auto}
`;
  function build() {
    if (root) return;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement('div'); root.className = 'adm'; root.hidden = true;
    $('#adminRoot').appendChild(root);
  }
  async function close() {
    if (dirty && !await ask('You have unsaved changes. Close anyway?')) return;
    dirty = false; root.hidden = true; document.body.style.overflow = ''; clearInterval(pollT);
    history.replaceState(null, '', location.pathname + location.search); L.reload(true);
  }
  function showLogin(msg) {
    root.innerHTML = `<div class="adm-top"><b>Admin Login</b><span class="sp"></span><button data-x="close">✕ Back to site</button></div>
      <div class="adm-main"><form class="login" id="lgF"><h2>Sign in</h2>${msg ? `<div class="warnbox">${esc(msg)}</div>` : ''}
      <label class="fl">Username<input name="u" autocomplete="username" required autocapitalize="none"></label>
      <label class="fl">Password<input name="p" type="password" autocomplete="current-password" required></label>
      <button class="btn" style="width:100%">Log in</button>
      <p class="hint" style="margin-top:14px">${Store.mode === 'server' ? 'Connected to server.' : '⚠ Demo mode (no PHP server detected): data is saved only in this browser.'}</p></form></div>`;
    $('#lgF', root).onsubmit = async e => {
      e.preventDefault(); const f = e.target, b = f.querySelector('button'); b.disabled = true;
      try { ME = await API.login(f.u.value, f.p.value); await loadAll(); renderShell(); } catch (er) { toast(er.message); } finally { b.disabled = false; }
    };
  }
  async function loadAll() { D = await API.call('all'); ME = D.me; }
  function renderShell() {
    const tabs = [['dash', '📊 Dashboard'], ['req', ME.role === 'sales' || ME.role === 'accounting' ? '📥 Reservations' : '📥 Requests'], ['chat', '💬 Chat', 'chat'], ['acc', '💵 Accounts & Payments', 'accounts'], ['map', '🗺️ Map & Areas', 'layout'], ['lots', '🪦 Lots'], ['sales', '💰 Sales & Commission'], ['pricing', '🏷️ Pricing & Business', 'pricing'], ['content', '📝 Site Content', 'content'], ['users', '👥 Users', 'users'], ['acct', '⚙️ Account & System']]
      .filter(t => !t[2] || can(t[2]));
    if (!tabs.some(t => t[0] === tab)) tab = 'dash';
    root.innerHTML = `<div class="adm-top"><b>${esc(D.settings.siteName)}</b><span class="mode-b ${Store.mode === 'server' ? '' : 'demo'}">${Store.mode === 'server' ? 'Server' : 'Demo mode'}</span><span class="sp"></span>
      <span class="adm-who">👤 ${esc(ME.name)} · ${esc(ROLES[ME.role])}</span><button data-x="close">View site</button><button data-x="logout">Log out</button></div>
      <div class="adm-tabs">${tabs.map(t => `<button data-t="${t[0]}" class="${t[0] === tab ? 'on' : ''}">${t[1]}<span data-badge="${t[0]}"></span></button>`).join('')}</div>
      <div class="adm-main" id="am"></div>`;
    badges(); show(tab);
    clearInterval(pollT); pollT = setInterval(poll, 10000);
  }
  function badges() {
    const nr = D.requests.filter(needsMe).length;
    const nc = D.chats.reduce((a, t) => a + (t.ua || 0), 0);
    const set = (k, n) => { const el = root.querySelector(`[data-badge="${k}"]`); if (el) el.innerHTML = n ? `<i>${n}</i>` : ''; };
    set('req', nr); set('chat', nc);
  }
  async function poll() {
    if (root.hidden || !ME || dirty) return;
    try {
      const old = JSON.stringify([D.requests.length, D.chats.map(c => c.msgs.length + ':' + c.ua)]);
      const n = await API.call('all'); const chg = old !== JSON.stringify([n.requests.length, n.chats.map(c => c.msgs.length + ':' + c.ua)]);
      if (!chg) return;
      D = n; badges();
      if (tab === 'chat') Chat.refresh(); else if (tab === 'dash' || tab === 'req') show(tab);
    } catch (e) { }
  }
  async function show(t) {
    if (dirty && t !== tab && !await ask('You have unsaved changes on this tab. Leave without saving?')) return;
    dirty = false; tab = t;
    $$('.adm-tabs button', root).forEach(b => b.classList.toggle('on', b.dataset.t === t));
    const m = $('#am', root); m.className = 'adm-main'; m.onclick = null; m.oninput = null; m.onchange = null;
    ({ dash: Dash, req: Req, chat: Chat, acc: Accounts, map: MapEd, lots: Lots, sales: Sales, pricing: Pricing, content: Content, users: Users, acct: Acct })[t].render(m);
  }
  function wire() {
    root.addEventListener('click', async e => {
      const x = e.target.closest('[data-x]'); if (x) { if (x.dataset.x === 'close') close(); if (x.dataset.x === 'logout') { if (dirty && !await ask('Discard unsaved changes?')) return; dirty = false; if (Store.mode === 'server') { try { await Store.post('logout'); } catch (er) { } } logoutLocal(); showLogin('Logged out.'); } return; }
      const t = e.target.closest('.adm-tabs [data-t]'); if (t) show(t.dataset.t);
    });
    window.addEventListener('beforeunload', e => { if (dirty && !root.hidden) { e.preventDefault(); e.returnValue = ''; } });
  }
  const agents = () => (D.users || []).filter(u => (u.role === 'agent' || u.role === 'manager') && u.active !== false);
  // what needs the logged-in user's action
  function needsMe(r) {
    if (r.kind !== 'reservation') return (r.status === 'pending' || r.status === 'new') && ME.role !== 'sales';
    if (r.status === 'pending') return ME.role === 'agent' ? r.agent === ME.u : ME.role === 'manager' || (ME.role === 'admin' && !r.agent);
    if (r.status === 'for_sales') return can('sales_ops');
    if (dpOverdue(r)) return can('sales_ops') || can('payments');
    return false;
  }
  const uname = u => { const x = (D.users || []).find(y => y.u === u); return x ? x.name : (u || ''); };
  const agentSel = (v, attrs) => `<select ${attrs || ''}><option value="">— Unassigned —</option>${agents().map(a => `<option value="${esc(a.u)}" ${a.u === v ? 'selected' : ''}>${esc(a.name)} (${esc(ROLES[a.role].split(' ')[0])})</option>`).join('')}</select>`;
  const gName = id => { const g = (D.groups || []).find(x => x.id === id); return g ? g.name : id; };
  function csv(name, rows) {
    const s = rows.map(r => r.map(v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + s], { type: 'text/csv' })); a.download = name; a.click();
  }

  /* ====================== DASHBOARD ====================== */
  const Dash = {
    render(m) {
      const lots = D.lots, c = s => lots.filter(l => l.status === s).length;
      const R = D.requests.filter(r => r.kind === 'reservation'), cnt = st => R.filter(r => st.includes(r.status)).length;
      const pr = cnt(['pending']), fs = cnt(['for_sales']), rs = cnt(['reserved', 'approved']), od = R.filter(dpOverdue).length;
      const mon = todayS().slice(0, 7), coll = R.reduce((a, r) => a + (r.payments || []).filter(p => (p.date || '').slice(0, 7) === mon).reduce((x, p) => x + +p.amt, 0), 0);
      const pv = D.requests.filter(r => r.kind === 'visit' && r.status === 'pending').length;
      const ni = D.requests.filter(r => r.kind === 'inquiry' && r.status === 'new').length;
      const uc = D.chats.reduce((a, t) => a + (t.ua || 0), 0);
      const sold = D.sales.reduce((a, s) => a + (+s.price || 0), 0), com = D.sales.reduce((a, s) => a + (+s.amount || 0), 0), unpaid = D.sales.filter(s => !s.paid).reduce((a, s) => a + (+s.amount || 0), 0);
      const today = new Date().toISOString().slice(0, 10);
      const visits = D.requests.filter(r => r.kind === 'visit' && ['pending', 'approved'].includes(r.status) && r.date >= today).sort((a, b) => (a.date || '').localeCompare(b.date || '')).slice(0, 6);
      m.innerHTML = `${Store.mode !== 'server' ? '<div class="warnbox">Demo mode: no PHP server detected, so all data is saved only in this browser. Upload the site to a PHP host (Apache / IIS / Nginx with PHP) for real use.</div>' : ''}
      <h2>Welcome, ${esc(ME.name)}</h2>
      <div class="kpis">
        ${ME.role !== 'agent' ? `<div class="kpi"><b>${c('available')}</b><span>Available lots</span></div><div class="kpi"><b>${c('reserved')}</b><span>Reserved</span></div><div class="kpi"><b>${c('sold')}</b><span>Sold</span></div>` : ''}
        <div class="kpi"><b>${pr}</b><span>${ME.role === 'agent' ? 'Clients to call (reservations)' : 'Reservations with agents'}</span></div>
        <div class="kpi"><b>${fs}</b><span>Waiting for Sales (downpayment)</span></div><div class="kpi"><b>${rs}</b><span>Reserved · paying</span></div>
        ${od ? `<div class="kpi" style="border-color:#e0a39b;background:#fdf1ef"><b style="color:#a12d22">${od}</b><span>Downpayments overdue</span></div>` : ''}
        ${can('accounts') ? `<div class="kpi"><b>${money(coll)}</b><span>Collected this month</span></div>` : ''}
        ${ME.role !== 'sales' ? `<div class="kpi"><b>${pv}</b><span>Site visits to confirm</span></div><div class="kpi"><b>${ni}</b><span>New inquiries</span></div><div class="kpi"><b>${uc}</b><span>Unread chat messages</span></div>` : ''}
        ${ME.role === 'sales' ? '' : ME.role === 'agent' ? `<div class="kpi"><b>${money(com)}</b><span>My total commission</span></div><div class="kpi"><b>${money(unpaid)}</b><span>Unpaid commission</span></div>` : `<div class="kpi"><b>${money(sold)}</b><span>Total sales</span></div><div class="kpi"><b>${money(unpaid)}</b><span>Unpaid commissions</span></div>`}
      </div>
      ${pipeHTML()}
      <div class="fgrid"><div class="box"><h3 style="margin-top:0">Upcoming site visits</h3>${visits.length ? visits.map(v => `<div style="padding:6px 0;border-bottom:1px solid var(--line);font-size:14px"><b>${esc(v.date)} ${esc(v.time || '')}</b> — ${esc(v.name)} (${esc(v.persons || 1)} pax) <span class="badge s-${v.status}">${v.status === 'approved' ? 'confirmed' : v.status}</span>${v.agent ? ` · ${esc(uname(v.agent))}` : ''}</div>`).join('') : '<p class="hint">No upcoming visits.</p>'}</div>
      <div class="box"><h3 style="margin-top:0">Latest requests</h3>${D.requests.slice(0, 6).map(r => `<div style="padding:6px 0;border-bottom:1px solid var(--line);font-size:14px"><span class="badge k-${r.kind}">${r.kind}</span> <b>${esc(r.name)}</b> ${r.lotId ? '· ' + esc(r.lotId) : ''} <span class="badge s-${r.status}">${esc(r.kind === 'reservation' ? STAGE[r.status] || r.status : r.status)}</span><br><small class="hint">${fmtD(r.created)}${r.agent ? ' · ' + esc(uname(r.agent)) : ''}</small></div>`).join('') || '<p class="hint">No requests yet.</p>'}
      <p><button class="btn btn-sm" onclick="document.querySelector('.adm-tabs [data-t=req]').click()">Open requests</button></p></div></div>`;
    }
  };

  /* ---------- reservation pipeline bar ---------- */
  function pipeHTML() {
    const R = D.requests.filter(r => r.kind === 'reservation'), n = st => R.filter(r => st.includes(r.status)).length;
    const steps = [['pending', '1 · Agent talks to client', ['pending']], ['for_sales', '2 · Sales sets downpayment', ['for_sales']], ['reserved', '3 · Reserved · paying', ['reserved', 'approved']], ['sold', '4 · Fully paid · Sold', ['sold']]];
    return `<div class="pipe">${steps.map(s => `<button data-pipe="${s[0]}" class="${RF.kind === 'reservation' && RF.status === s[0] && tab === 'req' ? 'on' : ''}"><b>${n(s[2])}</b><span>${s[1]}</span></button>`).join('<i>›</i>')}</div>`;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-pipe]'); if (!b || !root || root.hidden) return;
    RF.kind = 'reservation'; RF.status = b.dataset.pipe; if (tab === 'req') Req.render($('#am')); else show('req');
  });
  function stepper(r) {
    const order = ['pending', 'for_sales', 'reserved', 'sold'], cur = r.status === 'approved' ? 'reserved' : r.status, ci = order.indexOf(cur);
    if (ci < 0) return '';
    const lbl = ['Agent', 'Sales', 'Reserved', 'Sold'];
    return `<div class="stp">${lbl.map((t, i) => `<span class="${i < ci ? 'dn' : i === ci ? 'cu' : ''}">${i < ci ? '✓' : i + 1} ${t}</span>`).join('')}</div>`;
  }
  function payBlock(r) {
    const c = r.contract; if (!c) return '';
    const paid = paidOf(r), bal = Math.max(0, c.price - paid), pct = Math.min(100, Math.round(paid / c.price * 100)), dpLeft = Math.max(0, c.dp - paid);
    const bd = can('breakdown') && c.selling != null ? `<div class="bd"><span>Selling price ${money(c.selling)}</span>${c.tax ? `<span>+ ${esc(c.taxName || 'Tax')} ${esc(c.taxRate)}% ${money(c.tax)}</span>` : ''}${(c.fees || []).map(f => `<span>+ ${esc(f.name)} ${money(f.amt)}</span>`).join('')}<small class="hint">fees hidden from agents &amp; receipts</small></div>` : '';
    return `<div class="payb">${bd}<div class="rq-g" style="margin:0 0 8px"><div><span>Total contract amount:</span> <b>${money(c.price)}</b></div>
      <div><span>Downpayment:</span> <b>${money(c.dp)}</b> ${dpLeft ? `due ${esc(c.dpDue)} ${dpOverdue(r) ? '<span class="badge s-rejected">overdue</span>' : ''}` : '<span class="badge s-done">paid</span>'}</div>
      <div><span>Balance terms:</span> ${c.months ? `${c.months} months × ${money(c.monthly)}` : 'Full payment'}</div><div><span>Paid / balance:</span> <b>${money(paid)}</b> / ${money(bal)}</div></div>
      <div class="bar"><i style="width:${pct}%"></i></div><small class="hint">${pct}% paid</small>
      ${(r.payments || []).length ? `<table class="tbl" style="margin-top:8px;font-size:13px"><tr><th>Date</th><th>Amount</th><th>OR / Ref</th><th>Method</th><th>By</th>${can('payments') ? '<th></th>' : ''}</tr>${r.payments.map(p => `<tr><td>${esc(p.date)}</td><td><b>${money(p.amt)}</b></td><td>${esc(p.ref)}</td><td>${esc(p.method)}</td><td>${esc(uname(p.by))}</td>${can('payments') ? `<td style="white-space:nowrap"><button class="btn btn-sm btn-line" data-rcpt="${esc(p.id)}">🧾 Receipt</button>${can('payfix') && r.status !== 'sold' ? ` <button class="btn btn-sm btn-line" data-paydel="${esc(p.id)}">✕</button>` : ''}</td>` : ''}</tr>`).join('')}</table>` : ''}</div>`;
  }

  /* ====================== REQUESTS ====================== */
  const RF = { kind: '', status: 'open', q: '', agent: '' };
  const Req = {
    render(m) {
      const office = ME.role === 'sales' || ME.role === 'accounting';
      if (office) RF.kind = 'reservation';
      m.innerHTML = `<h2>${office ? 'Reservations' : 'Requests'}${ME.role === 'agent' ? ' assigned to me' : ''}</h2>${pipeHTML()}
      <div class="row-f">${office ? '<input type="hidden" id="rfK" value="reservation">' : '<select id="rfK"><option value="">All types</option><option value="reservation">Reservations</option><option value="visit">Site visits</option><option value="inquiry">Inquiries</option></select>'}
      <select id="rfS"><option value="mine">Needs my action</option><option value="open">All open</option><option value="">All statuses</option><option value="pending">With agent / pending</option><option value="for_sales">Waiting for Sales</option><option value="reserved">Reserved · paying</option><option value="sold">Sold</option><option value="approved">Visit confirmed</option><option value="done">Done</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option></select>
      ${ME.role !== 'agent' ? `<select id="rfA"><option value="">All agents</option><option value="-">Unassigned</option>${agents().map(a => `<option value="${esc(a.u)}">${esc(a.name)}</option>`).join('')}</select>` : ''}
      <input id="rfQ" placeholder="Search name, phone, lot…"><button class="btn btn-line btn-sm" id="rfCsv">⬇ CSV</button></div><div id="rqL"></div>`;
      $('#rfK').value = RF.kind; $('#rfS').value = RF.status; $('#rfQ').value = RF.q; if ($('#rfA')) $('#rfA').value = RF.agent;
      const draw = () => {
        RF.kind = $('#rfK').value; RF.status = $('#rfS').value; RF.q = $('#rfQ').value.toLowerCase(); RF.agent = $('#rfA') ? $('#rfA').value : '';
        const rows = this.rows();
        $('#rqL').innerHTML = rows.length ? rows.map(r => this.card(r)).join('') : '<div class="box hint">No requests found.</div>';
      };
      m.onchange = e => { if (e.target.id && e.target.id.startsWith('rf')) { draw(); $$('.pipe button', m).forEach(b => b.classList.toggle('on', RF.kind === 'reservation' && b.dataset.pipe === RF.status)); } };
      m.oninput = e => { if (e.target.id === 'rfQ') draw(); };
      m.onclick = e => this.act(e, draw);
      draw();
    },
    rows() {
      const stOk = r => RF.status === 'mine' ? needsMe(r) : RF.status === 'open' ? ['pending', 'new', 'for_sales', 'reserved', 'approved'].includes(r.status) && !(r.kind !== 'reservation' && r.status === 'approved') || (r.kind === 'visit' && r.status === 'approved') : RF.status === 'reserved' ? ['reserved', 'approved'].includes(r.status) && r.kind === 'reservation' : !RF.status || r.status === RF.status;
      return D.requests.filter(r => (!RF.kind || r.kind === RF.kind) && stOk(r)
        && (!RF.agent || (RF.agent === '-' ? !r.agent : r.agent === RF.agent))
        && (!RF.q || [r.name, r.phone, r.email, r.lotId, r.id, r.message].join(' ').toLowerCase().includes(RF.q)));
    },
    card(r) {
      const lot = r.lotId && D.lots.find(l => l.id === r.lotId);
      const lotWarn = r.kind === 'reservation' && ['pending', 'for_sales'].includes(r.status) && lot && lot.status !== 'available' && lot.reqId !== r.id ? `<div class="warnbox" style="margin:6px 0">Lot ${esc(lot.id)} is already ${esc(lot.status)} by another client.</div>` : '';
      const st = r.kind === 'visit' && r.status === 'approved' ? 'confirmed' : r.kind === 'reservation' ? (STAGE[r.status] || r.status) : r.status;
      let acts = '';
      if (r.kind === 'reservation') {
        const okAgent = can('agent_ops') && (ME.role !== 'agent' || r.agent === ME.u);
        if (r.status === 'pending') {
          if (okAgent) acts += `<button class="btn btn-sm" data-wf="forward">✔ Talked to client — forward to Sales</button><button class="btn btn-sm btn-red" data-st="rejected">✖ Client not interested</button>`;
          else acts += `<span class="hint">${r.agent ? 'Waiting for ' + esc(uname(r.agent)) + ' to talk to the client' : 'Assign an agent to call the client'}</span>`;
        }
        if (r.status === 'for_sales') {
          if (can('sales_ops')) acts += `<button class="btn btn-sm" data-wf="setdp">💵 Set downpayment &amp; reserve lot</button><button class="btn btn-sm btn-line" data-wf="back">↩ Back to agent</button><button class="btn btn-sm btn-red" data-st="rejected">✖ Reject</button>`;
          else acts += '<span class="hint">With the Sales Department for downpayment</span>';
        }
        if (r.status === 'reserved' || r.status === 'approved') {
          if (can('payments')) acts += `<button class="btn btn-sm btn-gold" data-wf="pay">➕ Record payment</button>`;
          if (can('sales_ops')) acts += `<button class="btn btn-sm btn-line" data-wf="setdp">✏️ Edit terms</button><button class="btn btn-sm btn-red" data-st="cancelled">Cancel &amp; release lot</button>`;
          if (!can('payments') && !can('sales_ops')) acts += '<span class="hint">Lot reserved — Sales is collecting payments</span>';
        }
        if (['rejected', 'cancelled'].includes(r.status) && (can('sales_ops') || (okAgent && !r.contract))) acts += `<button class="btn btn-sm btn-line" data-st="pending">Reopen</button>`;
      } else if (r.kind === 'visit') {
        if (r.status === 'pending') acts += `<button class="btn btn-sm" data-st="approved">✔ Confirm visit</button><button class="btn btn-sm btn-red" data-st="cancelled">Cancel</button>`;
        if (r.status === 'approved') acts += `<button class="btn btn-sm" data-st="done">Mark visited</button><button class="btn btn-sm btn-red" data-st="cancelled">Cancel</button>`;
      } else if (r.status === 'new') acts += `<button class="btn btn-sm" data-st="done">✔ Mark answered</button>`;
      if (r.kind !== 'reservation' && ['done', 'rejected', 'cancelled'].includes(r.status)) acts += `<button class="btn btn-sm btn-line" data-st="${r.kind === 'inquiry' ? 'new' : 'pending'}">Reopen</button>`;
      return `<div class="rq" data-id="${esc(r.id)}"><div class="rq-h"><div><span class="badge k-${r.kind}">${r.kind}</span> <span class="badge s-${esc(r.status)}">${esc(st)}</span> <b style="margin-left:4px">${esc(r.name)}</b>${dpOverdue(r) ? ' <span class="badge s-rejected">DP overdue</span>' : ''}</div><small class="hint">#${esc(r.id)} · ${fmtD(r.created)}</small></div>${r.kind === 'reservation' ? stepper(r) : ''}
        <div class="rq-g"><div><span>Phone:</span> <a href="tel:${esc((r.phone || '').replace(/[^\d+]/g, ''))}">${esc(r.phone)}</a></div>${r.email ? `<div><span>Email:</span> <a href="mailto:${esc(r.email)}">${esc(r.email)}</a></div>` : ''}
        ${r.lotId ? `<div><span>Lot:</span> <b>${esc(r.lotId)}</b>${lot ? ` · ${money(lot.price)} · ${esc(lot.status)}` : ' (not found)'}</div>` : ''}${r.payment ? `<div><span>Payment:</span> ${esc(r.payment)}</div>` : ''}
        ${r.date ? `<div><span>Visit:</span> <b>${esc(r.date)} ${esc(r.time || '')}</b> · ${esc(r.persons || 1)} pax</div>` : ''}${r.holdUntil ? `<div><span>Hold until:</span> ${esc(r.holdUntil)}</div>` : ''}</div>
        ${r.message ? `<div style="background:#faf9f5;border-radius:8px;padding:8px 10px;font-size:14px;white-space:pre-wrap">${esc(r.message)}</div>` : ''}${lotWarn}
        ${r.agentNote ? `<div style="font-size:13px;margin-top:6px"><span class="hint">Agent's note to Sales:</span> ${esc(r.agentNote)}</div>` : ''}${payBlock(r)}
        <div class="row-f" style="margin:10px 0 6px"><label class="hint">Assigned agent: ${can('assign') ? agentSel(r.agent, 'data-assign') : `<b>${esc(uname(r.agent) || '—')}</b>`}</label></div>
        <textarea data-note placeholder="Internal notes (visible to staff only)">${esc(r.note || '')}</textarea>
        <div class="rq-a" style="margin-top:8px">${acts}<button class="btn btn-sm btn-line" data-savenote>Save note</button>${can('reqdelete') ? '<button class="btn btn-sm btn-line" data-del style="margin-left:auto">🗑</button>' : ''}</div>
        ${r.log && r.log.length ? `<div class="log">${r.log.slice(-5).map(x => `${fmtD(x.t)} · ${esc(uname(x.by))}: ${esc(x.x)}`).join('<br>')}</div>` : ''}</div>`;
    },
    async act(e, draw) {
      if (e.target.id === 'rfCsv') return csv('requests.csv', [['ID', 'Type', 'Status', 'Created', 'Name', 'Phone', 'Email', 'Lot', 'Payment', 'Visit date', 'Time', 'Persons', 'Agent', 'Message', 'Notes'], ...this.rows().map(r => [r.id, r.kind, r.status, r.created, r.name, r.phone, r.email, r.lotId, r.payment, r.date, r.time, r.persons, uname(r.agent), r.message, r.note])]);
      const card = e.target.closest('.rq'); if (!card) return; const id = card.dataset.id, r = D.requests.find(x => x.id === id);
      const b = e.target.closest('button'); if (!b) return;
      const note = $('[data-note]', card).value;
      try {
        if (b.dataset.st) {
          const s = b.dataset.st;
          if (r.kind === 'reservation' && s === 'cancelled' && !await ask(`Cancel ${r.name}'s reservation and make lot ${r.lotId} available again?` + (paidOf(r) ? `\n\n${money(paidOf(r))} was already paid — handle the refund separately.` : ''), { yes: 'Cancel reservation', danger: true })) return;
          if (r.kind === 'reservation' && s === 'rejected' && !await ask(`Reject ${r.name}'s reservation of lot ${r.lotId}?`, { yes: 'Reject', danger: true })) return;
          await API.call('req_update', { id, status: s, note }); toast('Updated');
        } else if (b.dataset.wf === 'forward') {
          const n = await askText(`Forward ${r.name}'s reservation of lot ${r.lotId} to the Sales Department?\n\nNote for Sales (optional) — e.g. preferred payment plan:`, note || r.payment || '');
          if (n === null) return; await API.call('req_update', { id, note }); await API.call('res_forward', { id, note: n }); toast('Forwarded to Sales ✔');
        } else if (b.dataset.wf === 'back') {
          const n = await askText('Send back to the agent. Reason:', ''); if (n === null) return; await API.call('res_back', { id, note: n }); toast('Sent back to agent');
        } else if (b.dataset.wf === 'setdp') { return dpDialog(r); }
        else if (b.dataset.wf === 'pay') { return payDialog(r); }
        else if (b.dataset.rcpt) { return printReceipt(r, b.dataset.rcpt); }
        else if (b.dataset.paydel) { if (!await ask('Remove this payment entry? (for corrections only)', { danger: true, yes: 'Remove' })) return; await API.call('res_paydel', { id, pid: b.dataset.paydel }); toast('Payment removed');
        } else if (b.dataset.savenote !== undefined) { await API.call('req_update', { id, note }); toast('Note saved'); }
        else if (b.dataset.del !== undefined) { if (!await ask('Delete this request permanently?')) return; await API.call('req_delete', { id }); toast('Deleted'); }
        else if (b.dataset.sell) { return sellDialog(r.lotId, { reqId: r.id, buyer: r.name, phone: r.phone, agent: r.agent, terms: r.payment }); }
        else return;
        await loadAll(); badges(); draw();
      } catch (er) { toast(er.message); }
    }
  };
  document.addEventListener('change', async e => {
    if (!root || root.hidden || !e.target.matches('[data-assign]')) return;
    const card = e.target.closest('.rq'); if (!card) return;
    try { await API.call('req_update', { id: card.dataset.id, agent: e.target.value }); await loadAll(); toast(e.target.value ? 'Assigned to ' + uname(e.target.value) : 'Unassigned'); } catch (er) { toast(er.message); }
  });

  /* ---------- sales: downpayment & payment dialogs ---------- */
  async function afterWf(msg) { L.closeModal(); toast(msg, 4000); await loadAll(); badges(); show(tab); L.reload(true); }
  function dpDialog(r) {
    const lot = D.lots.find(l => l.id === r.lotId) || {}, c = r.contract || {}, B = Object.assign({}, BIZ0, D.biz || {});
    const selling = c.selling || +lot.price || 0, plans = [0, 6, 12, 18, 24, 36, 48, 60];
    const due = c.dpDue || new Date(Date.now() + (+B.dpDueDays || 7) * 864e5).toISOString().slice(0, 10);
    const feeRows = c.fees ? c.fees.map(f => ({ name: f.name, amt: f.amt, on: true })) : (B.fees || []).map(f => ({ name: f.name, amt: f.type === 'percent' ? r2m(selling * f.v / 100) : +f.v, pct: f.type === 'percent' ? +f.v : 0, on: true }));
    const taxOn = c.selling != null ? !!c.tax : B.taxApply !== false;
    L.openModal(`<h2>${r.contract ? 'Edit terms' : 'Set downpayment'} — ${esc(r.lotId)}</h2><p class="hint">Client: <b>${esc(r.name)}</b> · ${esc(r.phone)}${r.payment ? ' · asked for: ' + esc(r.payment) : ''}${r.agentNote ? '<br>Agent: ' + esc(r.agentNote) : ''}</p>
      <form class="form" id="dpF"><label>Selling price<input name="selling" type="number" min="1" value="${esc(selling)}" ${can('lots') ? '' : 'readonly title="Only the Manager can change prices"'}></label>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="applyTax" ${taxOn ? 'checked' : ''} style="width:auto">Add ${esc(B.taxName || 'tax')} ${esc(B.taxRate)}% on the selling price</label>
      <div class="hint" style="margin:4px 0 6px;font-weight:600">Misc fees (added to the total — not shown to agents or on receipts)</div>
      <div id="feeL">${feeRows.map((f, i) => `<div class="two fee" data-pct="${f.pct || 0}"><label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" data-on ${f.on ? 'checked' : ''} style="width:auto"><input data-fn value="${esc(f.name)}"></label><label style="margin:0"><input data-fa type="number" min="0" step="0.01" value="${esc(f.amt)}"></label></div>`).join('')}</div>
      <button type="button" class="btn btn-sm btn-line" id="feeAdd" style="margin:6px 0 12px">＋ Add fee</button>
      <div class="two"><label>Downpayment amount *<input name="dp" type="number" min="1" step="0.01" required></label><label>Downpayment due date *<input name="dpDue" type="date" required value="${esc(due)}"></label></div>
      <div class="two"><label>Balance payment<select name="months">${plans.map(m => `<option value="${m}" ${(c.months || 0) === m ? 'selected' : ''}>${m ? m + ' monthly installments' : 'Full balance (spot)'}</option>`).join('')}</select></label><label>Terms / remarks<input name="terms" value="${esc(c.terms || r.payment || '')}"></label></div>
      <div class="payb" id="dpP" style="font-size:14px"></div>
      <button class="btn btn-lg" style="width:100%;margin-top:12px">${r.contract ? 'Save terms' : 'Set downpayment &amp; RESERVE lot'}</button></form>`);
    const f = $('#dpF');
    const fees = () => $$('#feeL .fee', f).filter(x => x.querySelector('[data-on]').checked).map(x => ({ name: x.querySelector('[data-fn]').value, amt: +x.querySelector('[data-fa]').value || 0 }));
    const calc = () => { const sp = +f.selling.value || 0, tx = f.applyTax.checked ? r2m(sp * (+B.taxRate || 0) / 100) : 0, mi = r2m(fees().reduce((a, x) => a + x.amt, 0)); return { sp, tx, mi, tot: r2m(sp + tx + mi) }; };
    let dpTouched = !!c.dp; f.dp.value = c.dp || Math.round(calc().tot * (+B.dpPercent || 20) / 100);
    const upd = e => {
      if (e && e.target === f.selling) $$('#feeL .fee', f).forEach(x => { const p = +x.dataset.pct; if (p) x.querySelector('[data-fa]').value = r2m((+f.selling.value || 0) * p / 100); });
      const k = calc(); if (e && e.target === f.dp) dpTouched = true; if (!dpTouched) f.dp.value = Math.round(k.tot * (+B.dpPercent || 20) / 100);
      const dp = +f.dp.value || 0, m = +f.months.value;
      $('#dpP').innerHTML = `Selling price ${money(k.sp)}${k.tx ? `<br>+ ${esc(B.taxName)} ${esc(B.taxRate)}% ${money(k.tx)}` : ''}${k.mi ? `<br>+ Misc fees ${money(k.mi)}` : ''}<br><b>Total contract amount ${money(k.tot)}</b><br>Downpayment ${money(dp)} (${Math.round(dp / k.tot * 100) || 0}%) · balance ${money(k.tot - dp)}${m ? ` · ${money((k.tot - dp) / m)} × ${m} months` : ''}${r.contract ? '' : '<br><small>The lot shows as <b>Reserved</b> on the website right away.</small>'}`;
    };
    f.oninput = upd; f.onchange = upd; upd();
    $('#feeAdd').onclick = () => { $('#feeL').insertAdjacentHTML('beforeend', `<div class="two fee" data-pct="0"><label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" data-on checked style="width:auto"><input data-fn placeholder="Fee name"></label><label style="margin:0"><input data-fa type="number" min="0" step="0.01" value="0"></label></div>`); };
    f.onsubmit = async e => { e.preventDefault(); try { await API.call('res_setdp', { id: r.id, selling: f.selling.value, applyTax: f.applyTax.checked, fees: fees(), dp: f.dp.value, dpDue: f.dpDue.value, months: f.months.value, terms: f.terms.value }); await afterWf(r.contract ? 'Terms updated' : 'Downpayment set — lot ' + r.lotId + ' is now RESERVED'); } catch (er) { toast(er.message); } };
  }
  // amount in words for receipts (Philippine style: "... Pesos and 50/100")
  function words(n) {
    const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'], t = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const h = x => (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + (x % 100 < 20 ? a[x % 100] : t[Math.floor(x % 100 / 10)] + (x % 10 ? '-' + a[x % 10] : ''));
    let i = Math.floor(n), c = Math.round((n - i) * 100), out = [], sc = ['', ' Thousand', ' Million', ' Billion'], k = 0;
    if (!i) out.push('Zero'); while (i > 0) { const g = i % 1000; if (g) out.unshift(h(g) + sc[k]); i = Math.floor(i / 1000); k++; }
    return out.join(' ') + ' Pesos' + (c ? ' and ' + c + '/100' : ' Only');
  }
  function printReceipt(r, pid) {
    const ps = r.payments || [], ix = ps.findIndex(p => p.id === pid), p = ps[ix]; if (!p) return;
    const c = r.contract, toDate = ps.slice(0, ix + 1).reduce((a, x) => a + +x.amt, 0), S = D.settings, C = S.contact || {}, B = Object.assign({}, BIZ0, D.biz || {});
    const kind = toDate - p.amt < c.dp ? (toDate >= c.dp ? 'Downpayment' : 'Partial downpayment') : toDate >= c.price - 0.009 ? 'Full payment' : 'Installment';
    const rows = [['Received from', r.name], ['Lot', r.lotId], ['Payment for', kind], ['Method', p.method], ['Amount', '<b>' + money(p.amt) + '</b>'], ['In words', words(+p.amt)], ['Total contract amount', money(c.price) + (B.taxOnReceipt && c.tax ? ` <small>(inclusive of ${esc(c.taxName || 'tax')} ${money(c.tax)})</small>` : '')], ['Total paid to date', money(toDate)], ['Remaining balance', money(Math.max(0, c.price - toDate))]];
    const html = `<div class="rc"><div class="rc-h"><b>${esc(S.siteName)}</b><br>${esc(C.address || '')}<br>${esc(C.phone || '')} ${esc(C.email || '')}</div>
      <h3>ACKNOWLEDGEMENT RECEIPT</h3><div class="rc-n"><span>No. <b>${esc(p.ref || p.id)}</b></span><span>Date: <b>${esc(p.date)}</b></span></div>
      <table>${rows.map(x => `<tr><td>${x[0]}</td><td>${x[0] === 'Received from' || x[0] === 'Lot' || x[0] === 'Method' || x[0] === 'Payment for' ? esc(x[1]) : x[1]}</td></tr>`).join('')}</table>
      <div class="rc-s"><div>${esc(uname(p.by))}<br><span>Received by</span></div><div><br><span>Client signature</span></div></div></div>`;
    const css = `.rc{max-width:620px;margin:0 auto;font:14px/1.5 Georgia,serif;color:#111}.rc-h{text-align:center;border-bottom:2px solid #111;padding-bottom:10px}.rc h3{text-align:center;letter-spacing:2px;margin:14px 0}.rc-n{display:flex;justify-content:space-between;margin-bottom:10px}.rc table{width:100%;border-collapse:collapse}.rc td{padding:6px 4px;border-bottom:1px dotted #999;vertical-align:top}.rc td:first-child{width:42%;color:#444}.rc-s{display:flex;justify-content:space-between;margin-top:48px;text-align:center}.rc-s div{width:45%;border-top:1px solid #111;padding-top:4px}.rc-s span{font-size:12px;color:#555}`;
    L.openModal(`<style>${css}</style>${html}<div class="center" style="margin-top:18px"><button class="btn" id="rcPrint">🖨 Print</button></div>`, true);
    $('#rcPrint').onclick = () => {
      const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'; document.body.appendChild(fr);
      fr.contentDocument.open(); fr.contentDocument.write(`<!DOCTYPE html><html><head><title>Receipt ${esc(p.ref || p.id)}</title><style>body{margin:24px}${css}</style></head><body>${html}</body></html>`); fr.contentDocument.close();
      setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { toast('Printing is not available here'); } setTimeout(() => fr.remove(), 1500); }, 200);
    };
  }
  function payDialog(r) {
    const c = r.contract, paid = paidOf(r), bal = c.price - paid, sug = paid < c.dp ? c.dp - paid : Math.min(bal, c.monthly || bal);
    L.openModal(`<h2>Record payment — ${esc(r.lotId)}</h2><p class="hint">${esc(r.name)} · paid ${money(paid)} of ${money(c.price)} · balance <b>${money(bal)}</b></p>
      <form class="form" id="payF"><div class="two"><label>Amount received *<input name="amt" type="number" min="0.01" step="0.01" required value="${esc(Math.round(sug * 100) / 100)}"></label><label>Date<input name="date" type="date" value="${todayS()}"></label></div>
      <div class="two"><label>OR / reference no.<input name="ref"></label><label>Method<select name="method"><option>Cash</option><option>Bank transfer</option><option>GCash</option><option>Maya</option><option>Check</option><option>Card</option></select></label></div>
      <div class="row-f"><button type="button" class="btn btn-sm btn-line" data-full>Pay full balance (${money(bal)})</button></div>
      <p class="hint" id="payP"></p><button class="btn btn-lg" style="width:100%">Save payment</button></form>`);
    const f = $('#payF'), upd = () => { const a = +f.amt.value || 0; $('#payP').innerHTML = a >= bal - 0.009 ? '✅ This completes the payment — the lot will be marked <b>SOLD</b> and the agent\'s commission (on the selling price) recorded.' : `Remaining after this: ${money(bal - a)}`; };
    f.oninput = upd; upd(); f.querySelector('[data-full]').onclick = () => { f.amt.value = Math.round(bal * 100) / 100; upd(); };
    f.onsubmit = async e => { e.preventDefault(); try { const res = await API.call('res_pay', { id: r.id, amt: f.amt.value, date: f.date.value, ref: f.ref.value, method: f.method.value }); await afterWf(res.sold ? '🎉 Fully paid — lot ' + r.lotId + ' is now SOLD' : 'Payment recorded'); const nr = D.requests.find(x => x.id === r.id); if (nr && nr.payments && nr.payments.length) printReceipt(nr, nr.payments[nr.payments.length - 1].id); } catch (er) { toast(er.message); } };
  }

  /* ---------- sell dialog ---------- */
  function sellDialog(lotId, pre) {
    pre = pre || {}; const lot = D.lots.find(l => l.id === lotId); if (!lot) return toast('Lot not found');
    const ag = a => { const u = (D.users || []).find(x => x.u === a); return u && u.rate !== '' && u.rate != null ? u.rate : D.biz.defaultRate; };
    L.openModal(`<h2>Record Sale — ${esc(lot.id)}</h2><form class="form" id="sellF">
      <div class="two"><label>Buyer name *<input name="buyer" required value="${esc(pre.buyer || lot.holder || '')}"></label><label>Buyer phone<input name="phone" value="${esc(pre.phone || '')}"></label></div>
      <div class="two"><label>Sale price *<input name="price" type="number" min="0" step="1" required value="${esc(lot.price)}"></label><label>Sale date<input name="date" type="date" value="${new Date().toISOString().slice(0, 10)}"></label></div>
      <div class="two"><label>Agent (commission)${agentSel(pre.agent || lot.agent, 'name="agent"')}</label><label>Commission rate %<input name="rate" type="number" min="0" max="100" step="0.1" value="${esc(ag(pre.agent || lot.agent))}"></label></div>
      <label>Payment terms<input name="terms" value="${esc(pre.terms || '')}"></label>
      <p class="hint" id="comP"></p><button class="btn btn-lg" style="width:100%">Mark as SOLD</button></form>`);
    const f = $('#sellF'), upd = () => { $('#comP').textContent = f.agent.value ? 'Commission: ' + money((+f.price.value || 0) * (+f.rate.value || 0) / 100) : 'No agent selected — no commission.'; };
    f.agent.onchange = () => { f.rate.value = ag(f.agent.value); upd(); }; f.oninput = upd; upd();
    f.onsubmit = async e => {
      e.preventDefault();
      try { await API.call('sell', { lotId, reqId: pre.reqId || '', buyer: f.buyer.value, phone: f.phone.value, price: f.price.value, date: f.date.value, agent: f.agent.value, rate: f.rate.value, terms: f.terms.value }); L.closeModal(); toast('Sale recorded'); await loadAll(); show(tab); }
      catch (er) { toast(er.message); }
    };
  }

  /* ====================== CHAT ====================== */
  const Chat = {
    cur: '',
    render(m) {
      m.innerHTML = `<h2>Customer Chat</h2><div class="ach"><div class="ach-l" id="chL"></div><div class="ach-r" id="chR"><div class="chat-msgs" style="align-items:center;justify-content:center"><p class="hint">Select a conversation</p></div></div></div>`;
      this.list();
      if (this.cur && D.chats.some(t => t.id === this.cur)) this.open(this.cur);
      m.onclick = e => { const it = e.target.closest('[data-tid]'); if (it) this.open(it.dataset.tid); };
    },
    list() {
      const L1 = $('#chL'); if (!L1) return;
      L1.innerHTML = D.chats.length ? D.chats.map(t => { const last = t.msgs[t.msgs.length - 1] || {}; return `<div data-tid="${esc(t.id)}" class="${t.id === this.cur ? 'on' : ''}">${t.ua ? `<i>${t.ua}</i>` : ''}<b>${esc(t.name || 'Visitor')}</b> ${t.contact ? '· ' + esc(t.contact) : ''}<br><span class="hint">${esc((last.x || '').slice(0, 60))}</span><br><small class="hint">${fmtD(t.updated)}${t.agent ? ' · ' + esc(uname(t.agent)) : ''}</small></div>`; }).join('') : '<div class="hint">No conversations yet.</div>';
    },
    async open(id) {
      this.cur = id; const t = D.chats.find(x => x.id === id); if (!t) return;
      const R = $('#chR');
      R.innerHTML = `<div class="chat-head" style="flex-wrap:wrap;gap:6px"><span><b>${esc(t.name || 'Visitor')}</b> <small>${esc(t.contact || '')}</small></span>
        <span style="display:flex;gap:6px;align-items:center">${can('assign') ? agentSel(t.agent, 'id="chA" style="padding:4px;font-size:12px"') : ''}${can('chatdelete') ? '<button id="chDel" title="Delete">🗑</button>' : ''}</span></div>
        <div class="chat-msgs" id="chM"></div><form class="chat-in" id="chF"><input id="chT" placeholder="Type a reply…" autocomplete="off"><button>➤</button></form>`;
      this.msgs(t); this.list();
      $('#chF').onsubmit = async e => { e.preventDefault(); const v = $('#chT').value.trim(); if (!v) return; $('#chT').value = ''; try { await API.call('chat_reply', { tid: id, text: v }); await this.refresh(true); } catch (er) { toast(er.message); } };
      if ($('#chA')) $('#chA').onchange = async e => { try { await API.call('chat_assign', { tid: id, agent: e.target.value }); toast('Chat assigned'); await this.refresh(true); } catch (er) { toast(er.message); } };
      if ($('#chDel')) $('#chDel').onclick = async () => { if (!await ask('Delete this conversation?')) return; await API.call('chat_delete', { tid: id }); this.cur = ''; await loadAll(); this.render($('#am')); };
      if (t.ua) { try { await API.call('chat_read', { tid: id }); t.ua = 0; badges(); this.list(); } catch (e) { } }
    },
    msgs(t) {
      const M = $('#chM'); if (!M) return;
      M.innerHTML = t.msgs.map(m => `<div class="cm cm-${m.f === 'v' ? 'v' : m.f === 'a' ? 'a' : 'bot'}">${m.f === 'b' ? '<b style="font-size:11px">Auto-reply</b><br>' : m.f === 'a' ? `<b style="font-size:11px">${esc(m.by || 'Staff')}</b><br>` : ''}${esc(m.x)}<small>${fmtD(m.t)}</small></div>`).join('');
      M.scrollTop = M.scrollHeight;
    },
    async refresh(reload) {
      if (reload) await loadAll();
      this.list(); const t = D.chats.find(x => x.id === this.cur); if (t) { this.msgs(t); if (t.ua) { await API.call('chat_read', { tid: t.id }); t.ua = 0; } } badges();
    }
  };

  /* ====================== MAP & AREA EDITOR ====================== */
  const MapEd = {
    render(m) {
      m.className = 'adm-main full' + (window.innerWidth <= 860 ? ' mob' : '');
      const W = this.w = clone(D.world), G = this.g = clone(D.groups), LT = this.lots = clone(D.lots);
      this.undo = []; this.sel = null; this.tool = 'select'; this.draft = null; this.curG = (G[0] || {}).id || 'A';
      m.innerHTML = `<div class="me"><div class="me-c" id="meC"><canvas></canvas>
        <div class="me-tools"><button data-tool="select" class="on">✋ Select / Move</button><button data-tool="rect">▭ Rectangle lot</button><button data-tool="poly">⬠ Free-shape area</button><button data-tool="grid">▦ Grid of lots</button><button data-tool="scale">📏 Set scale</button>
        <button data-do="undo">↶ Undo</button><button data-do="fit">⤢ Fit</button><button data-do="save" class="save">💾 Save</button></div>
        <div class="me-help" id="meH"></div></div><div class="me-s" id="meS"></div></div>`;
      this.cv = $('#meC canvas'); this.ctx = this.cv.getContext('2d'); this.ptr = new Map();
      this.img = null;
      if (W.mapImage) { const im = new Image(); im.onload = () => { this.img = im; W.mapH = W.mapW * im.naturalHeight / im.naturalWidth; this.fit(); }; im.src = W.mapImage; }
      this.bind(); this.resize(); this.fit(); this.side(); this.help();
      this._ro = new ResizeObserver(() => { this.resize(); this.draw(); }); this._ro.observe($('#meC'));
    },
    B() { const w = this.w; if (w.mapImage && w.mapW) { const H = w.mapH || w.mapW * .75; return { x0: -w.mapW / 2, x1: w.mapW / 2, z0: -H / 2, z1: H / 2 }; } if (w.boundary && w.boundary.length > 2) { const xs = w.boundary.map(p => p[0]), zs = w.boundary.map(p => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; } return { x0: -w.w / 2, x1: w.w / 2, z0: -w.d / 2, z1: w.d / 2 }; },
    resize() { const r = this.cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); this.dpr = d; this.cv.width = r.width * d; this.cv.height = r.height * d; this.W = r.width; this.H = r.height; },
    fit() { const B = this.B(); this.v = { x: (B.x0 + B.x1) / 2, z: (B.z0 + B.z1) / 2, s: Math.min(this.W / (B.x1 - B.x0), this.H / (B.z1 - B.z0)) * .9 || 3 }; this.draw(); },
    sx(x) { return (x - this.v.x) * this.v.s + this.W / 2; }, sy(z) { return (z - this.v.z) * this.v.s + this.H / 2; },
    wx(px) { return (px - this.W / 2) / this.v.s + this.v.x; }, wz(py) { return (py - this.H / 2) / this.v.s + this.v.z; },
    mark() { dirty = true; const b = $('.me-tools .save'); if (b) b.classList.add('dirty'); },
    snap() { this.undo.push(JSON.stringify(this.lots)); if (this.undo.length > 40) this.undo.shift(); },
    help() {
      const t = { select: 'Tap a lot to select it. Drag a selected lot to move it; drag its corner dots to reshape. Drag empty space to pan; pinch or scroll to zoom.', rect: 'Drag on the map to draw a rectangular lot.', poly: 'Tap to add corner points. Tap the first point (or press Finish) to close the area.', grid: 'Drag a rectangle over a section — it will be filled with rows and columns of lots.', scale: 'Drag a line between two points with a known distance (e.g. along a 10 m road), then enter the real length.' }[this.tool];
      $('#meH').innerHTML = esc(t) + (this.tool === 'poly' && this.draft && this.draft.pts.length >= 3 ? ' <button class="btn btn-sm" id="pFin">Finish</button> <button class="btn btn-sm btn-line" id="pCan">Cancel</button>' : '');
      const f = $('#pFin'); if (f) f.onclick = () => this.finishPoly(); const c = $('#pCan'); if (c) c.onclick = () => { this.draft = null; this.help(); this.draw(); };
    },
    color(l) { return { available: '#4dbd6b', reserved: '#f5b32e', sold: '#a9a29c', unavailable: '#6b6b72' }[l.status] || '#4dbd6b'; },
    draw() {
      const c = this.ctx, d = this.dpr; if (!c) return;
      c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, this.W, this.H);
      const B = this.B(), w = this.w;
      if (this.img) c.drawImage(this.img, this.sx(B.x0), this.sy(B.z0), (B.x1 - B.x0) * this.v.s, (B.z1 - B.z0) * this.v.s);
      else {
        const pth = p => { c.beginPath(); p.forEach((q, i) => i ? c.lineTo(this.sx(q[0]), this.sy(q[1])) : c.moveTo(this.sx(q[0]), this.sy(q[1]))); c.closePath(); };
        if (w.boundary && w.boundary.length > 2) { pth(w.boundary); c.fillStyle = '#b9d3a6'; c.fill(); } else { c.fillStyle = '#b9d3a6'; c.fillRect(this.sx(B.x0), this.sy(B.z0), (B.x1 - B.x0) * this.v.s, (B.z1 - B.z0) * this.v.s); }
        (w.blocks || []).forEach(p => { pth(p); c.fillStyle = '#9fc58c'; c.fill(); c.strokeStyle = '#d8d2c2'; c.lineWidth = 2; c.stroke(); });
        c.strokeStyle = 'rgba(0,0,0,.06)'; c.lineWidth = 1;
        for (let x = Math.ceil(B.x0 / 10) * 10; x <= B.x1; x += 10) { c.beginPath(); c.moveTo(this.sx(x), this.sy(B.z0)); c.lineTo(this.sx(x), this.sy(B.z1)); c.stroke(); }
        for (let z = Math.ceil(B.z0 / 10) * 10; z <= B.z1; z += 10) { c.beginPath(); c.moveTo(this.sx(B.x0), this.sy(z)); c.lineTo(this.sx(B.x1), this.sy(z)); c.stroke(); }
        if (w.showRoads !== false) (w.roads || []).forEach(r => { c.strokeStyle = '#8a8a8e'; c.lineWidth = r[4] * this.v.s; c.lineCap = 'square'; c.beginPath(); c.moveTo(this.sx(r[0]), this.sy(r[1])); c.lineTo(this.sx(r[2]), this.sy(r[3])); c.stroke(); });
        if (w.showRoads !== false) (w.circles || []).forEach(o => { c.strokeStyle = '#8a8a8e'; c.lineWidth = o.w * this.v.s; c.beginPath(); c.arc(this.sx(o.x), this.sy(o.z), (o.r + o.w / 2) * this.v.s, 0, 7); c.stroke(); c.fillStyle = '#7fb3d6'; c.beginPath(); c.arc(this.sx(o.x), this.sy(o.z), Math.min(4, o.r * .4) * this.v.s, 0, 7); c.fill(); });
        if (w.showChapel !== false && w.chapel) { c.fillStyle = '#c47a5a'; c.fillRect(this.sx(w.chapel[0] - 7), this.sy(w.chapel[1] - 9), 14 * this.v.s, 22 * this.v.s); }
      }
      c.strokeStyle = '#444'; c.lineWidth = 1.5;
      if (!this.img && w.boundary && w.boundary.length > 2) { c.beginPath(); w.boundary.forEach((q, i) => i ? c.lineTo(this.sx(q[0]), this.sy(q[1])) : c.moveTo(this.sx(q[0]), this.sy(q[1]))); c.closePath(); c.stroke(); }
      else c.strokeRect(this.sx(B.x0), this.sy(B.z0), (B.x1 - B.x0) * this.v.s, (B.z1 - B.z0) * this.v.s);
      const path = p => { c.beginPath(); p.forEach((q, i) => i ? c.lineTo(this.sx(q[0]), this.sy(q[1])) : c.moveTo(this.sx(q[0]), this.sy(q[1]))); c.closePath(); };
      c.lineWidth = 1;
      for (const l of this.lots) { path(l.poly); c.globalAlpha = .82; c.fillStyle = this.color(l); c.fill(); c.globalAlpha = 1; c.strokeStyle = 'rgba(0,0,0,.45)'; c.stroke(); }
      if (this.v.s > 9) {
        c.fillStyle = '#123'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `600 ${Math.min(12, this.v.s * .55)}px system-ui`;
        for (const l of this.lots) { const ce = U.centroid(l.poly); c.fillText(l.id, this.sx(ce[0]), this.sy(ce[1])); }
      }
      const s = this.sel && this.lots.find(l => l.id === this.sel);
      if (s) { path(s.poly); c.strokeStyle = '#ffb300'; c.lineWidth = 3; c.stroke(); s.poly.forEach(q => { c.beginPath(); c.arc(this.sx(q[0]), this.sy(q[1]), 7, 0, 7); c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#d35400'; c.lineWidth = 2; c.stroke(); }); }
      const dr = this.draft;
      if (dr) {
        c.strokeStyle = '#d35400'; c.lineWidth = 2; c.setLineDash([6, 4]); c.fillStyle = 'rgba(211,84,0,.15)';
        if (dr.a && dr.b && (this.tool === 'rect' || this.tool === 'grid')) { const x = this.sx(Math.min(dr.a[0], dr.b[0])), y = this.sy(Math.min(dr.a[1], dr.b[1])), ww = Math.abs(dr.a[0] - dr.b[0]) * this.v.s, hh = Math.abs(dr.a[1] - dr.b[1]) * this.v.s; c.fillRect(x, y, ww, hh); c.strokeRect(x, y, ww, hh); c.setLineDash([]); c.fillStyle = '#000'; c.font = '600 12px system-ui'; c.fillText(Math.abs(dr.a[0] - dr.b[0]).toFixed(1) + ' × ' + Math.abs(dr.a[1] - dr.b[1]).toFixed(1) + ' m', x + ww / 2, y - 8); }
        if (dr.a && dr.b && this.tool === 'scale') { c.beginPath(); c.moveTo(this.sx(dr.a[0]), this.sy(dr.a[1])); c.lineTo(this.sx(dr.b[0]), this.sy(dr.b[1])); c.stroke(); }
        if (dr.pts) { c.beginPath(); dr.pts.forEach((q, i) => i ? c.lineTo(this.sx(q[0]), this.sy(q[1])) : c.moveTo(this.sx(q[0]), this.sy(q[1]))); if (dr.hover) c.lineTo(this.sx(dr.hover[0]), this.sy(dr.hover[1])); c.stroke(); c.setLineDash([]); dr.pts.forEach((q, i) => { c.beginPath(); c.arc(this.sx(q[0]), this.sy(q[1]), i ? 5 : 8, 0, 7); c.fillStyle = i ? '#d35400' : '#fff'; c.fill(); c.stroke(); }); }
        c.setLineDash([]);
      }
      // scale bar
      const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500]; const m = nice.find(n => n * this.v.s > 70) || 500;
      c.fillStyle = 'rgba(255,255,255,.9)'; c.fillRect(this.W - m * this.v.s - 26, this.H - 34, m * this.v.s + 18, 24);
      c.fillStyle = '#222'; c.fillRect(this.W - m * this.v.s - 18, this.H - 18, m * this.v.s, 4); c.font = '600 11px system-ui'; c.textAlign = 'center'; c.fillText(m + ' m', this.W - m * this.v.s / 2 - 18, this.H - 25);
    },
    hitLot(x, z) { for (let i = this.lots.length - 1; i >= 0; i--) if (U.pointInPoly(x, z, this.lots[i].poly)) return this.lots[i]; return null; },
    bind() {
      const cv = this.cv, P = this.ptr, pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      $('.me-tools').onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.tool) { this.tool = b.dataset.tool; this.draft = null; $$('.me-tools [data-tool]').forEach(x => x.classList.toggle('on', x === b)); this.help(); this.draw(); }
        if (b.dataset.do === 'undo') { const s = this.undo.pop(); if (s) { this.lots = JSON.parse(s); this.sel = null; this.mark(); this.side(); this.draw(); } else toast('Nothing to undo'); }
        if (b.dataset.do === 'fit') this.fit();
        if (b.dataset.do === 'save') this.save();
      };
      cv.addEventListener('pointerdown', e => {
        cv.setPointerCapture(e.pointerId); const p = pos(e);
        P.set(e.pointerId, { x: p[0], y: p[1], sx: p[0], sy: p[1], t: Date.now() });
        if (P.size === 2) { this.op = { k: 'pinch' }; this.draft = this.tool === 'poly' ? this.draft : null; return; }
        if (P.size > 2) return;
        const x = this.wx(p[0]), z = this.wz(p[1]);
        this.op = { k: 'pan' };
        if (this.tool === 'select') {
          const s = this.sel && this.lots.find(l => l.id === this.sel);
          if (s) {
            const vi = s.poly.findIndex(q => Math.hypot(this.sx(q[0]) - p[0], this.sy(q[1]) - p[1]) < 14);
            if (vi >= 0) { this.op = { k: 'vert', lot: s, i: vi, snapped: false }; return; }
            if (U.pointInPoly(x, z, s.poly)) { this.op = { k: 'move', lot: s, lx: x, lz: z, snapped: false }; return; }
          }
        } else if (this.tool === 'rect' || this.tool === 'grid' || this.tool === 'scale') { this.draft = { a: [x, z], b: [x, z] }; this.op = { k: 'draw' }; }
      });
      cv.addEventListener('pointermove', e => {
        const p = pos(e);
        if (this.tool === 'poly' && this.draft && P.size === 0) { this.draft.hover = [this.wx(p[0]), this.wz(p[1])]; this.draw(); }
        const q = P.get(e.pointerId); if (!q) return;
        const dx = p[0] - q.x, dy = p[1] - q.y; q.x = p[0]; q.y = p[1];
        if (Math.hypot(p[0] - q.sx, p[1] - q.sy) > 6) q.moved = true;
        const op = this.op || {};
        if (P.size === 2) {
          const [a, b] = [...P.values()], cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = Math.hypot(a.x - b.x, a.y - b.y);
          if (op.d) { const wx = this.wx(op.cx), wz = this.wz(op.cy); this.v.s = Math.max(.3, Math.min(200, this.v.s * d / op.d)); this.v.x = wx - (cx - this.W / 2) / this.v.s; this.v.z = wz - (cy - this.H / 2) / this.v.s; }
          Object.assign(op, { cx, cy, d }); this.op = op; this.draw(); return;
        }
        if (op.k === 'pan') { this.v.x -= dx / this.v.s; this.v.z -= dy / this.v.s; }
        else if (op.k === 'move') { if (!op.snapped) { this.snap(); op.snapped = true; } const x = this.wx(p[0]), z = this.wz(p[1]); op.lot.poly = op.lot.poly.map(v => [r2(v[0] + x - op.lx), r2(v[1] + z - op.lz)]); op.lx = x; op.lz = z; this.mark(); }
        else if (op.k === 'vert') { if (!op.snapped) { this.snap(); op.snapped = true; } op.lot.poly[op.i] = [r2(this.wx(p[0])), r2(this.wz(p[1]))]; this.mark(); }
        else if (op.k === 'draw' && this.draft) this.draft.b = [this.wx(p[0]), this.wz(p[1])];
        this.draw();
      });
      const up = e => {
        const q = P.get(e.pointerId); if (!q) return; P.delete(e.pointerId);
        const op = this.op || {}; if (P.size) return; this.op = null;
        const tap = !q.moved && Date.now() - q.t < 600 && op.k !== 'pinch';
        const x = this.wx(q.x), z = this.wz(q.y);
        if (op.k === 'move' || op.k === 'vert') { this.side(); return; }
        if (op.k === 'draw' && this.draft) {
          const { a, b } = this.draft;
          if (this.tool === 'scale') { const len = Math.hypot(b[0] - a[0], b[1] - a[1]); this.draft = null; this.draw(); if (len > .5) this.scaleTo(len); return; }
          if (Math.abs(a[0] - b[0]) < .4 || Math.abs(a[1] - b[1]) < .4) { this.draft = null; this.draw(); return; }
          const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), z0 = Math.min(a[1], b[1]), z1 = Math.max(a[1], b[1]);
          this.draft = null;
          if (this.tool === 'rect') this.addLot([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(v => [r2(v[0]), r2(v[1])]));
          else this.gridDialog(x0, z0, x1, z1);
          this.draw(); return;
        }
        if (!tap) return;
        if (this.tool === 'select') { const l = this.hitLot(x, z); this.sel = l ? l.id : null; this.side(); this.draw(); }
        if (this.tool === 'poly') {
          if (!this.draft) this.draft = { pts: [] };
          const pts = this.draft.pts;
          if (pts.length >= 3 && Math.hypot(this.sx(pts[0][0]) - q.x, this.sy(pts[0][1]) - q.y) < 16) return this.finishPoly();
          pts.push([r2(x), r2(z)]); this.help(); this.draw();
        }
      };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      cv.addEventListener('wheel', e => { e.preventDefault(); const p = pos(e), wx = this.wx(p[0]), wz = this.wz(p[1]); this.v.s = Math.max(.3, Math.min(200, this.v.s * Math.exp(-e.deltaY * .0015))); this.v.x = wx - (p[0] - this.W / 2) / this.v.s; this.v.z = wz - (p[1] - this.H / 2) / this.v.s; this.draw(); }, { passive: false });
      cv.addEventListener('dblclick', () => { if (this.tool === 'poly' && this.draft && this.draft.pts.length >= 3) this.finishPoly(); });
    },
    nextId(g) { let n = this.lots.filter(l => l.g === g).length + 1; while (this.lots.some(l => l.id === g + '-' + n)) n++; return g + '-' + n; },
    defType() { const lt = D.settings.lotTypes || []; return lt[0] ? lt[0].name : 'Lawn Lot'; },
    typePrice(t) { const x = (D.settings.lotTypes || []).find(y => y.name === t); return x ? +x.price : 0; },
    addLot(poly) {
      this.snap(); const type = this.lastType || this.defType();
      const l = { id: this.nextId(this.curG), g: this.curG, poly, status: 'available', price: this.typePrice(type), type };
      this.lots.push(l); this.sel = l.id; this.mark(); this.side(); this.draw(); toast('Lot ' + l.id + ' added');
    },
    finishPoly() { const pts = this.draft.pts; this.draft = null; if (pts.length >= 3) this.addLot(pts); this.help(); this.draw(); },
    async scaleTo(len) {
      const real = parseFloat(await askText('This line is ' + len.toFixed(2) + ' m on the current scale.\nEnter the REAL length in meters:', len.toFixed(1)));
      if (!real || real <= 0) return;
      const k = real / len, sc = await ask('Also resize all existing lots, roads and buildings with the map? (Recommended if you drew lots on the map before setting the scale.)', { yes: 'Yes, resize', no: 'Only the map' });
      this.snap(); const w = this.w;
      if (w.mapImage) { w.mapW = r2(w.mapW * k); w.mapH = (w.mapH || 0) * k; } else { w.w = r2(w.w * k); w.d = r2(w.d * k); }
      if (sc) {
        this.lots.forEach(l => l.poly = l.poly.map(p => [r2(p[0] * k), r2(p[1] * k)]));
        w.roads = (w.roads || []).map(r => [r2(r[0] * k), r2(r[1] * k), r2(r[2] * k), r2(r[3] * k), r[4]]);
        if (w.chapel) w.chapel = [r2(w.chapel[0] * k), r2(w.chapel[1] * k)]; if (w.office) w.office = [r2(w.office[0] * k), r2(w.office[1] * k)];
        const sp = p => [r2(p[0] * k), r2(p[1] * k)];
        if (w.boundary) w.boundary = w.boundary.map(sp); if (w.blocks) w.blocks = w.blocks.map(b => b.map(sp)); if (w.gate) w.gate = sp(w.gate);
        if (w.circles) w.circles = w.circles.map(o => Object.assign({}, o, { x: r2(o.x * k), z: r2(o.z * k), r: r2(o.r * k) }));
      }
      this.v.s /= k; this.v.x *= k; this.v.z *= k; this.mark(); this.side(); this.draw(); toast('Scale updated — map is now ' + (w.mapImage ? w.mapW : w.w) + ' m wide');
    },
    gridDialog(x0, z0, x1, z1) {
      const types = (D.settings.lotTypes || []).map(t => t.name);
      L.openModal(`<h2>Fill area with lots</h2><p class="hint">Area: ${(x1 - x0).toFixed(1)} × ${(z1 - z0).toFixed(1)} m</p><form class="form" id="gF">
        <div class="two"><label>Section / area${this.groupSel(this.curG, 'name="g"')}</label><label>ID prefix<input name="pre" value="${esc(this.curG)}"></label></div>
        <div class="two"><label>Rows<input name="rows" type="number" min="1" max="200" value="${Math.max(1, Math.round((z1 - z0) / 3.1))}"></label><label>Columns<input name="cols" type="number" min="1" max="200" value="${Math.max(1, Math.round((x1 - x0) / 1.9))}"></label></div>
        <div class="two"><label>Gap between lots (m)<input name="gap" type="number" step="0.1" min="0" value="0.5"></label><label>Rotate (degrees)<input name="rot" type="number" step="1" value="0"></label></div>
        <div class="two"><label>Lot type<input name="type" list="ltL" value="${esc(this.lastType || this.defType())}"><datalist id="ltL">${types.map(t => `<option>${esc(t)}</option>`).join('')}</datalist></label>
        ${can('lots') ? `<label>Price each<input name="price" type="number" min="0" value="${this.typePrice(this.lastType || this.defType())}"></label>` : '<label>Price<input disabled value="Set by manager (type default)"></label>'}</div>
        <p class="hint" id="gP"></p><button class="btn btn-lg" style="width:100%">Create lots</button></form>`);
      const f = $('#gF'), prev = () => { const r = +f.rows.value || 1, c = +f.cols.value || 1, g = +f.gap.value || 0; $('#gP').textContent = `${r * c} lots, each ${((x1 - x0 - g * (c - 1)) / c).toFixed(2)} × ${((z1 - z0 - g * (r - 1)) / r).toFixed(2)} m`; };
      f.oninput = prev; prev(); f.g.onchange = () => { f.pre.value = f.g.value; };
      f.onsubmit = e => {
        e.preventDefault();
        const R = Math.min(200, +f.rows.value || 1), C = Math.min(200, +f.cols.value || 1), gap = +f.gap.value || 0, rot = (+f.rot.value || 0) * Math.PI / 180;
        const lw = (x1 - x0 - gap * (C - 1)) / C, ld = (z1 - z0 - gap * (R - 1)) / R; if (lw <= .1 || ld <= .1) return toast('Lots too small — reduce rows/columns or gap');
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, cs = Math.cos(rot), sn = Math.sin(rot), T = (x, z) => [r2(cx + (x - cx) * cs - (z - cz) * sn), r2(cz + (x - cx) * sn + (z - cz) * cs)];
        const type = f.type.value.trim() || this.defType(), price = can('lots') ? +f.price.value || 0 : this.typePrice(type), pre = f.pre.value.trim() || f.g.value;
        this.snap(); let n = 0, dup = 0;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          const ax = x0 + c * (lw + gap), az = z0 + r * (ld + gap);
          let id = `${pre}-${r + 1}-${c + 1}`; if (this.lots.some(l => l.id === id)) { dup++; let k = 2; while (this.lots.some(l => l.id === id + '-' + k)) k++; id = id + '-' + k; }
          this.lots.push({ id, g: f.g.value, poly: [T(ax, az), T(ax + lw, az), T(ax + lw, az + ld), T(ax, az + ld)], status: 'available', price, type }); n++;
        }
        this.curG = f.g.value; this.lastType = type; L.closeModal(); this.mark(); this.side(); this.draw();
        toast(n + ' lots created' + (dup ? ` (${dup} IDs renamed to avoid duplicates)` : ''));
      };
    },
    groupSel(v, attrs) { return `<select ${attrs}>${this.g.map(g => `<option value="${esc(g.id)}" ${g.id === v ? 'selected' : ''}>${esc(g.id)} — ${esc(g.name)}</option>`).join('')}</select>`; },
    side() {
      const S = $('#meS'); if (!S) return;
      const l = this.sel && this.lots.find(x => x.id === this.sel), w = this.w, types = (D.settings.lotTypes || []).map(t => t.name), biz = can('lots');
      let h = '';
      if (l) {
        const area = Math.abs(U.polyArea(l.poly));
        h += `<div class="box" id="lotF"><h3 style="margin-top:0">Lot ${esc(l.id)}</h3><p class="hint">Area ${area.toFixed(1)} m²${l.poly.length === 4 ? ' · ' + Math.hypot(l.poly[1][0] - l.poly[0][0], l.poly[1][1] - l.poly[0][1]).toFixed(2) + ' × ' + Math.hypot(l.poly[2][0] - l.poly[1][0], l.poly[2][1] - l.poly[1][1]).toFixed(2) + ' m' : ''}</p>
        <div class="fgrid" style="grid-template-columns:1fr 1fr">
        <label>Lot ID<input data-f="id" value="${esc(l.id)}"></label><label>Section${this.groupSel(l.g, 'data-f="g"')}</label>
        <label>Status<select data-f="status" ${biz ? '' : 'disabled'}>${['available', 'reserved', 'sold', 'unavailable'].map(s => `<option ${s === l.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label>Price<input data-f="price" type="number" min="0" value="${esc(l.price)}" ${biz ? '' : 'disabled title="Only a manager can change prices"'}></label>
        <label style="grid-column:1/-1">Type<input data-f="type" list="ltL2" value="${esc(l.type || '')}"><datalist id="ltL2">${types.map(t => `<option>${esc(t)}</option>`).join('')}</datalist></label>
        ${biz ? `<label style="grid-column:1/-1">Owner / holder<input data-f="holder" value="${esc(l.holder || '')}"></label>` : ''}
        <label style="grid-column:1/-1">Public description<textarea data-f="desc" style="min-height:50px">${esc(l.desc || '')}</textarea></label>
        ${biz ? `<label style="grid-column:1/-1">Internal notes<textarea data-f="notes" style="min-height:50px">${esc(l.notes || '')}</textarea></label>` : ''}
        </div>${biz ? '' : '<p class="hint">Price and status are managed by the Manager account.</p>'}
        <div class="row-f" style="margin-top:10px"><button class="btn btn-sm btn-line" data-rot="-15">⟲ 15°</button><button class="btn btn-sm btn-line" data-rot="15">⟳ 15°</button><button class="btn btn-sm btn-line" data-rot="90">⟳ 90°</button></div>
        <div class="row-f"><button class="btn btn-sm btn-line" data-dup>⧉ Duplicate →</button>${biz && l.status === 'available' ? '<button class="btn btn-sm btn-gold" data-sold>💰 Sell</button>' : ''}<button class="btn btn-sm btn-red" data-delete>🗑 Delete</button></div></div>`;
      } else h += `<div class="box"><h3 style="margin-top:0">Map &amp; Areas</h3><p class="hint">Select a lot to edit it, or use the tools to draw new lots for sale. Changes are saved when you press 💾 Save.</p><p class="hint"><b>${this.lots.length}</b> lots · ${this.lots.filter(x => x.status === 'available').length} available</p>
        <p class="hint">New lots go into section: ${this.groupSel(this.curG, 'id="curG"')}</p></div>`;
      h += `<div class="box"><h3 style="margin-top:0">Site map image</h3>
        ${w.mapImage ? `<img src="${esc(w.mapImage)}" style="border-radius:8px;max-height:140px;display:block;margin-bottom:8px">` : '<p class="hint">Upload a site plan, drone photo or satellite screenshot of the cemetery. It becomes the ground of the 3D map.</p>'}
        ${can('upload') ? `<label class="btn btn-sm" style="cursor:pointer">📤 ${w.mapImage ? 'Replace' : 'Upload'} map<input type="file" accept="image/*" id="mapUp" hidden></label>` : ''} ${w.mapImage ? '<button class="btn btn-sm btn-line" id="mapRm">Remove</button>' : ''}
        <div class="fgrid" style="grid-template-columns:1fr 1fr;margin-top:10px">${w.mapImage ? `<label>Map width (m)<input type="number" min="10" id="mapW" value="${esc(w.mapW)}"></label>` : `<label>Park width (m)<input type="number" min="20" id="wW" value="${esc(w.w)}"></label><label>Park depth (m)<input type="number" min="20" id="wD" value="${esc(w.d)}"></label>`}</div>
        <p class="hint">Tip: use 📏 Set scale to measure a known distance on your map.</p>
        <h3>3D scene</h3>${[['showRoads', 'Roads'], ['showChapel', 'Chapel & office'], ['showTrees', 'Trees'], ['showFence', 'Fence & gate']].map(([k, t]) => `<label style="display:inline-flex;gap:5px;margin-right:12px;font-size:14px"><input type="checkbox" data-w="${k}" ${w[k] !== false ? 'checked' : ''}>${t}</label>`).join('')}
        <p class="hint">Turn off roads/chapel if your uploaded map already shows them.</p></div>
        <div class="box"><h3 style="margin-top:0">Sections / areas</h3><div id="grpL">${this.g.map((g, i) => `<div class="row-f" style="margin-bottom:6px"><input data-gi="${i}" data-gk="id" value="${esc(g.id)}" style="width:60px"><input data-gi="${i}" data-gk="name" value="${esc(g.name)}" style="flex:1"><span class="hint">${this.lots.filter(l => l.g === g.id).length}</span><button class="btn btn-sm btn-line" data-gdel="${i}">✕</button></div>`).join('')}</div>
        <button class="btn btn-sm btn-line" id="grpAdd">＋ Add section</button>
        <p class="hint" style="margin-top:12px">Starting with your own map? Remove the demo lots first:</p><button class="btn btn-sm btn-red" id="lotClr">🗑 Delete all available lots</button></div>`;
      S.innerHTML = h;
      S.oninput = e => {
        const t = e.target;
        if (t.dataset.f && l) {
          const k = t.dataset.f;
          if (k === 'id') { const v = t.value.trim(); if (!v || this.lots.some(x => x !== l && x.id === v)) { t.style.borderColor = 'red'; return; } t.style.borderColor = ''; l.id = v; this.sel = v; }
          else if (k === 'price') l.price = +t.value || 0; else { l[k] = t.value; if (k === 'type') this.lastType = t.value; }
          this.mark(); this.draw();
        }
        if (t.dataset.gi) { const g = this.g[+t.dataset.gi], k = t.dataset.gk; if (k === 'id') { const old = g.id; g.id = t.value.trim(); this.lots.forEach(x => { if (x.g === old) x.g = g.id; }); } else g.name = t.value; this.mark(); }
        if (t.id === 'mapW') { const v = +t.value; if (v >= 10) { const k = v / w.mapW; w.mapH = (w.mapH || 0) * k; w.mapW = v; this.mark(); this.draw(); } }
        if (t.id === 'wW' && +t.value >= 20) { w.w = +t.value; this.mark(); this.draw(); }
        if (t.id === 'wD' && +t.value >= 20) { w.d = +t.value; this.mark(); this.draw(); }
      };
      S.onchange = async e => {
        const t = e.target;
        if (t.dataset.f === 'g' && l) { l.g = t.value; this.mark(); }
        if (t.dataset.f === 'status' && l) { l.status = t.value; this.mark(); this.draw(); }
        if (t.id === 'curG') this.curG = t.value;
        if (t.dataset.w) { w[t.dataset.w] = t.checked; this.mark(); this.draw(); }
        if (t.id === 'mapUp' && t.files[0]) {
          try {
            toast('Uploading map…', 8000); const url = await API.upload(t.files[0], 'map');
            const im = new Image(); im.onload = () => { const first = !w.mapImage; w.mapImage = url; this.img = im; if (first) w.mapW = w.mapW || w.w || 200; w.mapH = w.mapW * im.naturalHeight / im.naturalWidth; if (first) { w.showRoads = false; w.showChapel = false; } this.mark(); this.fit(); this.side(); toast('Map uploaded. Use 📏 Set scale, then draw your lots and Save.', 5000); }; im.src = url;
          } catch (er) { toast(er.message); }
        }
      };
      S.onclick = async e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.rot && l) { this.snap(); const a = +b.dataset.rot * Math.PI / 180, c = U.centroid(l.poly), cs = Math.cos(a), sn = Math.sin(a); l.poly = l.poly.map(p => [r2(c[0] + (p[0] - c[0]) * cs - (p[1] - c[1]) * sn), r2(c[1] + (p[0] - c[0]) * sn + (p[1] - c[1]) * cs)]); this.mark(); this.draw(); }
        if (b.dataset.dup !== undefined && l) { this.snap(); const xs = l.poly.map(p => p[0]), dx = Math.max(...xs) - Math.min(...xs) + .5; const n = clone(l); n.id = this.nextId(l.g); n.poly = l.poly.map(p => [r2(p[0] + dx), p[1]]); n.status = 'available'; delete n.holder; delete n.agent; delete n.reqId; delete n.saleId; this.lots.push(n); this.sel = n.id; this.mark(); this.side(); this.draw(); }
        if (b.dataset.delete !== undefined && l) { if (l.status !== 'available' && !await ask(`Lot ${l.id} is ${l.status}. Delete anyway?`)) return; this.snap(); this.lots = this.lots.filter(x => x !== l); this.sel = null; this.mark(); this.side(); this.draw(); }
        if (b.dataset.sold !== undefined && l) { if (dirty) return toast('Save the layout first, then record the sale.'); sellDialog(l.id); }
        if (b.id === 'mapRm') { if (!await ask('Remove the map image?')) return; w.mapImage = ''; this.img = null; this.mark(); this.fit(); this.side(); }
        if (b.id === 'lotClr') { const n = this.lots.filter(x => x.status === 'available').length; if (!n || !await ask(`Delete ${n} available lots? (Reserved and sold lots are kept.) You can still Undo before saving.`)) return; this.snap(); this.lots = this.lots.filter(x => x.status !== 'available'); this.sel = null; this.mark(); this.side(); this.draw(); }
        if (b.id === 'grpAdd') { let c = 65; while (this.g.some(g => g.id === String.fromCharCode(c)) && c < 90) c++; this.g.push({ id: String.fromCharCode(c), name: 'New Section' }); this.mark(); this.side(); }
        if (b.dataset.gdel) { const g = this.g[+b.dataset.gdel]; const n = this.lots.filter(x => x.g === g.id).length; if (n) return toast(`Section has ${n} lots — move or delete them first`); this.g.splice(+b.dataset.gdel, 1); this.mark(); this.side(); }
      };
    },
    async save() {
      const ids = new Set(); for (const l of this.lots) { if (ids.has(l.id)) return toast('Duplicate lot ID: ' + l.id); ids.add(l.id); }
      if (this.g.some(g => !g.id)) return toast('Every section needs an ID');
      try { await API.call('save_layout', { world: this.w, groups: this.g, lots: this.lots }); dirty = false; $('.me-tools .save').classList.remove('dirty'); toast('Layout saved ✔'); await loadAll(); L.reload(true); }
      catch (e) { toast(e.message, 5000); }
    }
  };

  /* ====================== LOTS TABLE ====================== */
  const LF = { q: '', g: '', s: '', t: '' };
  const Lots = {
    render(m) {
      const ed = can('lots'); this.ch = {}; this.rm = new Set(); this.limit = 200;
      const types = [...new Set(D.lots.map(l => l.type).filter(Boolean))];
      m.innerHTML = `<h2>Lots</h2>${ed ? '' : '<div class="warnbox">View only — prices and statuses are managed by the Manager account.</div>'}
      <div class="row-f"><input id="lfQ" placeholder="Search lot ID / holder"><select id="lfG"><option value="">All sections</option>${D.groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select>
      <select id="lfS"><option value="">All statuses</option><option>available</option><option>reserved</option><option>sold</option><option>unavailable</option></select>
      <select id="lfT"><option value="">All types</option>${types.map(t => `<option>${esc(t)}</option>`).join('')}</select><button class="btn btn-line btn-sm" id="lfCsv">⬇ CSV</button></div>
      ${ed ? `<div class="row-f box" style="padding:10px"><b style="font-size:13px">Selected (<span id="selN">0</span>):</b>
        <select id="bS"><option value="">Set status…</option><option>available</option><option>reserved</option><option>sold</option><option>unavailable</option></select>
        <input id="bP" type="number" placeholder="Set price" style="width:120px"><input id="bT" placeholder="Set type" list="ltL3" style="width:150px"><datalist id="ltL3">${(D.settings.lotTypes || []).map(t => `<option>${esc(t.name)}</option>`).join('')}</datalist>
        <button class="btn btn-sm" id="bApply">Apply</button></div>` : ''}
      <div class="tw"><table class="tbl"><thead><tr>${ed ? '<th><input type="checkbox" id="lAll"></th>' : ''}<th>Lot</th><th>Section</th><th>Type</th><th>Price</th><th>Status</th><th>Holder</th><th>Agent</th><th></th></tr></thead><tbody id="lB"></tbody></table></div>
      <div id="lMore"></div>${ed ? '<div class="savebar"><button class="btn" id="lSave">💾 Save changes</button><span class="hint" id="lDirty"></span></div>' : ''}`;
      ['q', 'g', 's', 't'].forEach(k => { const el = $('#lf' + k.toUpperCase()); el.value = LF[k]; });
      const draw = () => {
        LF.q = $('#lfQ').value.toLowerCase(); LF.g = $('#lfG').value; LF.s = $('#lfS').value; LF.t = $('#lfT').value;
        const rows = this.rows();
        $('#lB').innerHTML = rows.slice(0, this.limit).map(l => {
          const c = Object.assign({}, l, this.ch[l.id] || {});
          return `<tr data-id="${esc(l.id)}">${ed ? `<td><input type="checkbox" data-sel ${this.sel && this.sel.has(l.id) ? 'checked' : ''}></td>` : ''}<td><b>${esc(l.id)}</b></td><td>${esc(gName(l.g))}</td>
          <td>${ed ? `<input data-k="type" value="${esc(c.type || '')}" style="width:130px">` : esc(c.type)}</td>
          <td>${ed ? `<input data-k="price" type="number" value="${esc(c.price)}" style="width:110px">` : money(c.price)}</td>
          <td>${ed ? `<select data-k="status">${['available', 'reserved', 'sold', 'unavailable'].map(s => `<option ${s === c.status ? 'selected' : ''}>${s}</option>`).join('')}</select>` : `<span class="badge b-${c.status}">${c.status}</span>`}</td>
          <td>${ed ? `<input data-k="holder" value="${esc(c.holder || '')}" style="width:130px">` : esc(c.holder || '')}</td>
          <td>${ed ? agentSel(c.agent, 'data-k="agent"') : esc(uname(c.agent))}</td>
          <td style="white-space:nowrap">${ed && c.status === 'available' ? '<button class="btn btn-sm btn-gold" data-sell>Sell</button>' : ''}</td></tr>`;
        }).join('');
        $('#lMore').innerHTML = rows.length > this.limit ? `<p class="center"><button class="btn btn-line btn-sm" id="lMoreB">Show more (${rows.length - this.limit})</button></p>` : `<p class="hint">${rows.length} lots</p>`;
      };
      this.sel = new Set();
      m.oninput = e => { if (/^lf/.test(e.target.id)) { this.limit = 200; draw(); } };
      m.onchange = e => {
        const t = e.target;
        if (/^lf/.test(t.id)) { this.limit = 200; return draw(); }
        const tr = t.closest('tr[data-id]');
        if (t.dataset.sel !== undefined && tr) { t.checked ? this.sel.add(tr.dataset.id) : this.sel.delete(tr.dataset.id); $('#selN').textContent = this.sel.size; return; }
        if (t.id === 'lAll') { this.rows().forEach(l => t.checked ? this.sel.add(l.id) : this.sel.delete(l.id)); $('#selN').textContent = this.sel.size; return draw(); }
        if (t.dataset.k && tr) { (this.ch[tr.dataset.id] = this.ch[tr.dataset.id] || {})[t.dataset.k] = t.value; dirty = true; $('#lDirty').textContent = Object.keys(this.ch).length + ' lots changed — not saved'; }
      };
      m.onclick = async e => {
        const t = e.target;
        if (t.id === 'lMoreB') { this.limit += 300; draw(); }
        if (t.id === 'lfCsv') csv('lots.csv', [['Lot', 'Section', 'Type', 'Price', 'Status', 'Holder', 'Agent', 'Area m2'], ...this.rows().map(l => [l.id, gName(l.g), l.type, l.price, l.status, l.holder, uname(l.agent), Math.abs(U.polyArea(l.poly)).toFixed(1)])]);
        if (t.id === 'bApply') {
          const s = $('#bS').value, p = $('#bP').value, ty = $('#bT').value.trim(); if (!this.sel.size) return toast('Select lots first (checkboxes)');
          this.sel.forEach(id => { const c = this.ch[id] = this.ch[id] || {}; if (s) c.status = s; if (p !== '') c.price = p; if (ty) c.type = ty; });
          dirty = true; $('#lDirty').textContent = Object.keys(this.ch).length + ' lots changed — not saved'; draw();
        }
        if (t.id === 'lSave') { try { await API.call('save_lots', { changes: Object.entries(this.ch).map(([id, c]) => Object.assign({ id }, c)) }); dirty = false; this.ch = {}; toast('Saved ✔'); await loadAll(); $('#lDirty').textContent = ''; draw(); L.reload(true); } catch (er) { toast(er.message); } }
        if (t.dataset.sell !== undefined) { if (dirty) return toast('Save your changes first'); sellDialog(t.closest('tr').dataset.id); }
      };
      draw();
    },
    rows() { return D.lots.filter(l => (!LF.g || l.g === LF.g) && (!LF.s || l.status === LF.s) && (!LF.t || l.type === LF.t) && (!LF.q || (l.id + ' ' + (l.holder || '')).toLowerCase().includes(LF.q))); }
  };

  /* ====================== SALES & COMMISSION ====================== */
  const Sales = {
    render(m) {
      const ed = can('commission'), payEd = ed || can('commission_pay'), sales = D.sales;
      const by = {}; sales.forEach(s => { if (!s.agent) return; const b = by[s.agent] = by[s.agent] || { n: 0, total: 0, com: 0, unpaid: 0 }; b.n++; b.total += +s.price; b.com += +s.amount; if (!s.paid) b.unpaid += +s.amount; });
      m.innerHTML = `<h2>Sales &amp; Commission</h2>
      <div class="kpis"><div class="kpi"><b>${sales.length}</b><span>Sales</span></div><div class="kpi"><b>${money(sales.reduce((a, s) => a + +s.price, 0))}</b><span>Total sales value</span></div>
      <div class="kpi"><b>${money(sales.reduce((a, s) => a + +s.amount, 0))}</b><span>Total commission</span></div><div class="kpi"><b>${money(sales.filter(s => !s.paid).reduce((a, s) => a + +s.amount, 0))}</b><span>Unpaid commission</span></div></div>
      <h3>By agent</h3><div class="tw" style="max-height:none"><table class="tbl"><thead><tr><th>Agent</th><th>Rate</th><th>Sales</th><th>Sales value</th><th>Commission</th><th>Unpaid</th></tr></thead><tbody>
      ${Object.entries(by).map(([u, b]) => { const us = (D.users || []).find(x => x.u === u) || {}; return `<tr><td><b>${esc(uname(u))}</b></td><td>${us.rate !== '' && us.rate != null ? esc(us.rate) + '%' : 'default ' + esc(D.biz.defaultRate || 0) + '%'}</td><td>${b.n}</td><td>${money(b.total)}</td><td>${money(b.com)}</td><td>${money(b.unpaid)}</td></tr>`; }).join('') || '<tr><td colspan="6" class="hint">No agent sales yet.</td></tr>'}</tbody></table></div>
      <h3>All sales <button class="btn btn-line btn-sm" id="sCsv">⬇ CSV</button></h3>
      <div class="tw"><table class="tbl"><thead><tr><th>Date</th><th>Lot</th><th>Buyer</th><th>Price</th><th>Agent</th><th>Rate</th><th>Commission</th><th>Paid</th>${ed ? '<th></th>' : ''}</tr></thead><tbody>
      ${sales.map(s => `<tr data-id="${esc(s.id)}"><td>${esc(s.date)}</td><td><b>${esc(s.lotId)}</b></td><td>${esc(s.buyer)}<br><small class="hint">${esc(s.phone || '')}</small></td><td>${money(s.price)}</td>
        <td>${ed ? agentSel(s.agent, 'data-sa') : esc(uname(s.agent) || '—')}</td><td>${ed ? `<input data-sr type="number" step="0.1" value="${esc(s.rate)}" style="width:70px">` : esc(s.rate) + '%'}</td><td><b>${money(s.amount)}</b></td>
        <td>${payEd ? `<label><input type="checkbox" data-paid ${s.paid ? 'checked' : ''}> ${s.paid ? esc(s.paidDate || '') : ''}</label>` : (s.paid ? '✔ ' + esc(s.paidDate || '') : 'Unpaid')}</td>
        ${ed ? '<td><button class="btn btn-sm btn-line" data-sdel>🗑</button></td>' : ''}</tr>`).join('') || `<tr><td colspan="9" class="hint">No sales recorded yet. ${ed ? 'Use "Mark lot sold" on an approved reservation, or "Sell" in the Lots tab.' : ''}</td></tr>`}</tbody></table></div>`;
      m.onchange = async e => {
        const tr = e.target.closest('tr[data-id]'); if (!tr) return; const id = tr.dataset.id;
        try {
          if (e.target.dataset.paid !== undefined) await API.call('sale_update', { id, paid: e.target.checked });
          if (e.target.dataset.sa !== undefined) { const u = (D.users || []).find(x => x.u === e.target.value); await API.call('sale_update', { id, agent: e.target.value, rate: u && u.rate !== '' && u.rate != null ? u.rate : D.biz.defaultRate }); }
          if (e.target.dataset.sr !== undefined) await API.call('sale_update', { id, rate: e.target.value });
          await loadAll(); this.render(m); toast('Updated');
        } catch (er) { toast(er.message); }
      };
      m.onclick = async e => {
        if (e.target.id === 'sCsv') return csv('sales.csv', [['Date', 'Lot', 'Buyer', 'Phone', 'Price', 'Agent', 'Rate %', 'Commission', 'Paid', 'Paid date', 'Terms'], ...D.sales.map(s => [s.date, s.lotId, s.buyer, s.phone, s.price, uname(s.agent), s.rate, s.amount, s.paid ? 'Yes' : 'No', s.paidDate, s.terms])]);
        if (e.target.dataset.sdel !== undefined) {
          const id = e.target.closest('tr').dataset.id; if (!await ask('Delete this sale record?')) return;
          const restore = await ask('Also make the lot AVAILABLE again?', { yes: 'Make available', no: 'Keep it sold' });
          try { await API.call('sale_delete', { id, restore }); await loadAll(); this.render(m); toast('Deleted'); } catch (er) { toast(er.message); }
        }
      };
    }
  };

  /* ====================== ACCOUNTS & PAYMENTS ====================== */
  const Accounts = {
    render(m) {
      const acc = D.requests.filter(r => r.kind === 'reservation' && r.contract && ['reserved', 'approved', 'sold'].includes(r.status));
      const led = []; acc.forEach(r => (r.payments || []).forEach(p => led.push(Object.assign({ r }, p)))); led.sort((a, b) => (b.date + b.t).localeCompare(a.date + a.t));
      const tot = acc.reduce((a, r) => a + +r.contract.price, 0), col = acc.reduce((a, r) => a + paidOf(r), 0), mon = todayS().slice(0, 7);
      m.innerHTML = `<h2>Accounts &amp; Payments</h2>${pipeHTML()}
      <div class="kpis"><div class="kpi"><b>${acc.filter(r => r.status !== 'sold').length}</b><span>Open accounts (reserved)</span></div><div class="kpi"><b>${money(col)}</b><span>Total collected</span></div>
      <div class="kpi"><b>${money(tot - col)}</b><span>Total receivable</span></div><div class="kpi"><b>${money(led.filter(p => (p.date || '').slice(0, 7) === mon).reduce((a, p) => a + +p.amt, 0))}</b><span>Collected this month</span></div></div>
      <h3>Client accounts <button class="btn btn-line btn-sm" id="acCsv">⬇ CSV</button></h3>
      <div class="tw"><table class="tbl"><thead><tr><th>Client</th><th>Lot</th><th>Agent</th><th>Contract</th><th>Downpayment</th><th>Paid</th><th>Balance</th><th>Progress</th><th>Status</th></tr></thead><tbody>
      ${acc.map(r => { const c = r.contract, p = paidOf(r), pct = Math.min(100, Math.round(p / c.price * 100)); return `<tr class="click" data-open="${esc(r.id)}" style="cursor:pointer"><td><b>${esc(r.name)}</b><br><small class="hint">${esc(r.phone)}</small></td><td>${esc(r.lotId)}</td><td>${esc(uname(r.agent))}</td><td>${money(c.price)}${c.selling != null ? `<br><small class="hint">${money(c.selling)}${c.tax ? ' + tax ' + money(c.tax) : ''}${c.misc ? ' + fees ' + money(c.misc) : ''}</small>` : ''}</td>
        <td>${money(c.dp)}<br><small class="hint">${p >= c.dp ? 'paid' : 'due ' + esc(c.dpDue)}</small>${dpOverdue(r) ? ' <span class="badge s-rejected">overdue</span>' : ''}</td><td>${money(p)}</td><td>${money(Math.max(0, c.price - p))}</td><td style="min-width:110px"><div class="bar"><i style="width:${pct}%"></i></div><small class="hint">${pct}%</small></td><td><span class="badge s-${r.status === 'sold' ? 'sold' : 'pending'}">${esc(STAGE[r.status])}</span></td></tr>`; }).join('') || '<tr><td colspan="9" class="hint">No accounts yet. Accounts appear when Sales sets a downpayment.</td></tr>'}</tbody></table></div>
      <h3>Payment ledger <button class="btn btn-line btn-sm" id="pyCsv">⬇ CSV</button></h3>
      <div class="tw"><table class="tbl"><thead><tr><th>Date</th><th>Client</th><th>Lot</th><th>Amount</th><th>OR / Ref</th><th>Method</th><th>Received by</th></tr></thead><tbody>
      ${led.map(p => `<tr><td>${esc(p.date)}</td><td>${esc(p.r.name)}</td><td>${esc(p.r.lotId)}</td><td><b>${money(p.amt)}</b></td><td>${esc(p.ref)}</td><td>${esc(p.method)}</td><td>${esc(uname(p.by))}</td></tr>`).join('') || '<tr><td colspan="7" class="hint">No payments yet.</td></tr>'}</tbody></table></div>`;
      m.onclick = e => {
        if (e.target.id === 'acCsv') return csv('accounts.csv', [['Client', 'Phone', 'Lot', 'Agent', 'Selling price', 'Tax', 'Misc fees', 'Total contract', 'Downpayment', 'DP due', 'Months', 'Monthly', 'Paid', 'Balance', 'Status'], ...acc.map(r => [r.name, r.phone, r.lotId, uname(r.agent), r.contract.selling, r.contract.tax, r.contract.misc, r.contract.price, r.contract.dp, r.contract.dpDue, r.contract.months, r.contract.monthly, paidOf(r), r.contract.price - paidOf(r), STAGE[r.status]])]);
        if (e.target.id === 'pyCsv') return csv('payments.csv', [['Date', 'Client', 'Lot', 'Amount', 'OR/Ref', 'Method', 'Received by'], ...led.map(p => [p.date, p.r.name, p.r.lotId, p.amt, p.ref, p.method, uname(p.by)])]);
        const tr = e.target.closest('[data-open]'); if (tr) { RF.kind = 'reservation'; RF.status = ''; RF.q = tr.dataset.open.toLowerCase(); show('req'); }
      };
    }
  };

  /* ---------- generic list editor ---------- */
  function listEd(arr, fields) {
    return `<div data-list>${arr.map((it, i) => `<div class="le-row" data-i="${i}" style="grid-template-columns:${fields.map(f => f.w || '1fr').join(' ')} auto">${fields.map(f => f.opts ? `<select data-lk="${f.k}">${f.opts.map(o => `<option value="${o[0]}" ${it[f.k] === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>` : f.ta ? `<textarea data-lk="${f.k}" placeholder="${esc(f.p)}">${esc(it[f.k])}</textarea>` : `<input data-lk="${f.k}" ${f.n ? 'type="number"' : ''} placeholder="${esc(f.p)}" value="${esc(it[f.k])}">`).join('')}<div class="le-b"><button type="button" data-up>↑</button><button type="button" data-rm>✕</button></div></div>`).join('')}<button type="button" class="btn btn-sm btn-line" data-add>＋ Add</button></div>`;
  }
  function listWire(el, arr, fields, redraw) {
    const setv = e => { const r = e.target.closest('.le-row'); if (!r || !e.target.dataset.lk) return; const f = fields.find(x => x.k === e.target.dataset.lk); arr[+r.dataset.i][f.k] = f.n ? +e.target.value : e.target.value; dirty = true; };
    el.addEventListener('input', setv); el.addEventListener('change', setv);
    el.addEventListener('click', e => {
      const r = e.target.closest('.le-row');
      if (e.target.dataset.add !== undefined) { const o = {}; fields.forEach(f => o[f.k] = f.n ? 0 : ''); arr.push(o); dirty = true; redraw(); }
      if (r && e.target.dataset.rm !== undefined) { arr.splice(+r.dataset.i, 1); dirty = true; redraw(); }
      if (r && e.target.dataset.up !== undefined && +r.dataset.i > 0) { const i = +r.dataset.i; [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; dirty = true; redraw(); }
    });
  }
  const getP = (o, p) => p.split('.').reduce((a, k) => a == null ? a : a[k], o);
  const setP = (o, p, v) => { const ks = p.split('.'); let a = o; ks.slice(0, -1).forEach(k => a = a[k] = a[k] || {}); a[ks[ks.length - 1]] = v; };

  /* ====================== PRICING & BUSINESS (manager) ====================== */
  const Pricing = {
    render(m) {
      const s = this.s = { lotTypes: clone(D.settings.lotTypes || []), payments: clone(D.settings.payments || []), currency: D.settings.currency || '₱', biz: Object.assign({}, clone(BIZ0), clone(D.biz)) };
      const ag = agents();
      m.innerHTML = `<h2>Pricing &amp; Business Settings</h2><p class="hint">Only the Manager account can change these.</p>
      <div class="box"><h3 style="margin-top:0">Lot types &amp; starting prices</h3><div id="ltE"></div></div>
      <div class="box"><h3 style="margin-top:0">Bulk price update</h3><p class="hint">Set a new price for all <b>available</b> lots in a section and/or type (applied when you press Save).</p>
        <div class="row-f"><select id="bkG"><option value="">All sections</option>${D.groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select>
        <select id="bkT"><option value="">All types</option>${[...new Set(D.lots.map(l => l.type))].map(t => `<option>${esc(t)}</option>`).join('')}</select><input id="bkP" type="number" placeholder="New price"></div></div>
      <div class="box"><h3 style="margin-top:0">Payment options</h3><div id="pyE"></div></div>
      <div class="box"><h3 style="margin-top:0">Tax &amp; misc fees</h3><div class="fgrid">
        <label>Tax name<input data-b="biz.taxName" value="${esc(s.biz.taxName)}"></label><label>Tax rate % (on selling price)<input data-b="biz.taxRate" type="number" step="0.01" min="0" value="${esc(s.biz.taxRate)}"></label>
        <label style="display:flex;gap:8px;align-items:center;margin-top:18px"><input type="checkbox" data-b="biz.taxApply" ${s.biz.taxApply !== false ? 'checked' : ''} style="width:auto">Apply tax to new contracts by default</label>
        <label style="display:flex;gap:8px;align-items:center;margin-top:18px"><input type="checkbox" data-b="biz.taxOnReceipt" ${s.biz.taxOnReceipt !== false ? 'checked' : ''} style="width:auto">Show tax amount on receipts</label></div>
        <h3>Misc fees</h3><p class="hint">Added to the total contract amount. Agents and receipts only see the total. Sales can adjust or untick fees per contract.</p><div id="feE"></div></div>
      <div class="box"><h3 style="margin-top:0">Business rules</h3><div class="fgrid">
        <label>Currency symbol<input data-b="currency" value="${esc(s.currency)}"></label>
        <label>Reservation fee<input data-b="biz.reservationFee" type="number" value="${esc(s.biz.reservationFee)}"></label>
        <label>Reservation hold (days)<input data-b="biz.holdDays" type="number" value="${esc(s.biz.holdDays)}"></label>
        <label>Default commission rate %<input data-b="biz.defaultRate" type="number" step="0.1" value="${esc(s.biz.defaultRate)}"></label>
        <label>Suggested downpayment %<input data-b="biz.dpPercent" type="number" step="1" min="0" max="100" value="${esc(s.biz.dpPercent == null ? 20 : s.biz.dpPercent)}"></label>
        <label>Downpayment due in (days)<input data-b="biz.dpDueDays" type="number" step="1" min="1" value="${esc(s.biz.dpDueDays == null ? 7 : s.biz.dpDueDays)}"></label>
        <label>Email for new-request alerts<input data-b="biz.notifyEmail" type="email" value="${esc(s.biz.notifyEmail || '')}" placeholder="sales@yourdomain.com"></label>
        <label style="display:flex;gap:8px;align-items:center;margin-top:18px"><input type="checkbox" data-b="biz.autoAssign" ${s.biz.autoAssign ? 'checked' : ''} style="width:auto">Auto-assign new reservations, inquiries &amp; chats to agents (round-robin)</label>
      </div><p class="hint">Email alerts need PHP mail() enabled on your hosting.</p></div>
      <div class="box"><h3 style="margin-top:0">Agent commission rates</h3>${ag.length ? `<table class="tbl"><thead><tr><th>Agent</th><th>Role</th><th>Commission %</th></tr></thead><tbody>${ag.map(a => `<tr><td>${esc(a.name)} <small class="hint">${esc(a.u)}</small></td><td>${esc(ROLES[a.role])}</td><td><input data-rate="${esc(a.u)}" type="number" step="0.1" value="${esc(a.rate == null ? '' : a.rate)}" placeholder="default ${esc(s.biz.defaultRate)}" style="width:110px"></td></tr>`).join('')}</tbody></table>` : '<p class="hint">No agents yet — the Site Admin can add them under Users.</p>'}</div>
      <div class="savebar"><button class="btn" id="prSave">💾 Save pricing &amp; settings</button></div>`;
      const lf = [{ k: 'name', p: 'Type name' }, { k: 'size', p: 'Size', w: '.6fr' }, { k: 'price', p: 'Price from', n: 1, w: '.6fr' }, { k: 'desc', p: 'Description', w: '1.4fr' }];
      const pf = [{ k: 'title', p: 'Title', w: '.6fr' }, { k: 'text', p: 'Details', w: '1.6fr' }];
      const dl = () => { $('#ltE').innerHTML = listEd(s.lotTypes, lf); }, dp = () => { $('#pyE').innerHTML = listEd(s.payments, pf); };
      dl(); dp(); listWire($('#ltE'), s.lotTypes, lf, dl); listWire($('#pyE'), s.payments, pf, dp);
      const ff = [{ k: 'name', p: 'Fee name', w: '1.4fr' }, { k: 'type', opts: [['fixed', 'Fixed amount'], ['percent', '% of selling price']], w: '.8fr' }, { k: 'v', p: 'Amount or %', n: 1, w: '.6fr' }];
      s.biz.fees = s.biz.fees || []; const df = () => { $('#feE').innerHTML = listEd(s.biz.fees, ff); }; df(); listWire($('#feE'), s.biz.fees, ff, df);
      m.oninput = m.onchange = e => { const t = e.target; if (t.dataset.b) { setP(s, t.dataset.b, t.type === 'checkbox' ? t.checked : t.type === 'number' ? +t.value : t.value); dirty = true; } if (t.dataset.rate !== undefined || /^bk/.test(t.id)) dirty = true; };
      m.onclick = async e => {
        if (e.target.id !== 'prSave') return;
        const rates = $$('[data-rate]', m).map(i => ({ u: i.dataset.rate, rate: i.value }));
        const bp = $('#bkP').value, bulk = bp !== '' ? { g: $('#bkG').value, type: $('#bkT').value, price: +bp } : null;
        if (bulk && !await ask(`Set price ${money(bulk.price)} for all available lots${bulk.g ? ' in ' + gName(bulk.g) : ''}${bulk.type ? ' of type ' + bulk.type : ''}?`)) return;
        try { await API.call('save_pricing', Object.assign({}, s, { rates, bulk })); dirty = false; toast('Saved ✔'); await loadAll(); this.render(m); L.reload(true); } catch (er) { toast(er.message); }
      };
    }
  };

  /* ====================== SITE CONTENT ====================== */
  const Content = {
    render(m) {
      const s = this.s = clone(D.settings); if (s.priceNote == null) s.priceNote = 'Price excludes applicable taxes and fees.';
      const F = (k, t, o) => { o = o || {}; const v = getP(s, k); return `<label${o.full ? ' style="grid-column:1/-1"' : ''}>${t}${o.ta ? `<textarea data-c="${k}">${esc(v)}</textarea>` : `<input data-c="${k}" ${o.type ? `type="${o.type}"` : ''} value="${esc(v == null ? '' : v)}">`}</label>`; };
      m.innerHTML = `<h2>Site Content</h2>
      <div class="box"><h3 style="margin-top:0">Brand</h3><div class="fgrid">${F('siteName', 'Park name')}${F('logoText', 'Logo letters')}${F('tagline', 'Tagline')}${F('themeColor', 'Theme color', { type: 'color' })}${F('announcement', 'Announcement bar (leave empty to hide)', { full: 1 })}</div></div>
      <div class="box"><h3 style="margin-top:0">Main page photo &amp; headline</h3>
        <div id="heroP">${s.heroImage ? `<img src="${esc(s.heroImage)}" style="max-height:160px;border-radius:10px">` : '<p class="hint">No photo yet — a soft illustrated background is shown.</p>'}</div>
        <div class="row-f">${can('upload') ? '<label class="btn btn-sm" style="cursor:pointer">📤 Upload photo<input type="file" accept="image/*" id="heroUp" hidden></label>' : ''}<button class="btn btn-sm btn-line" id="heroRm">Remove photo</button></div>
        <div class="fgrid">${F('heroTitle', 'Headline', { full: 1 })}${F('heroSubtitle', 'Sub-headline', { ta: 1, full: 1 })}${F('priceNote', 'Note under lot prices (leave empty to hide)', { full: 1 })}</div></div>
      <div class="box"><h3 style="margin-top:0">About</h3><div class="fgrid">${F('about', 'About text', { ta: 1, full: 1 })}</div><h3>Amenities / features</h3><div id="ftE"></div></div>
      <div class="box"><h3 style="margin-top:0">FAQs</h3><div id="fqE"></div></div>
      <div class="box"><h3 style="margin-top:0">Contact</h3><div class="fgrid">${F('contact.phone', 'Phone')}${F('contact.email', 'Email')}${F('contact.address', 'Address')}${F('contact.hours', 'Office hours')}${F('contact.mapLink', 'Google Maps link')}${F('contact.facebook', 'Facebook page link')}</div></div>
      <div class="box"><h3 style="margin-top:0">Site visit time slots</h3><div class="fgrid">${F('visitTimesTxt', 'Times (comma separated)', { full: 1 })}</div></div>
      <div class="box"><h3 style="margin-top:0">Chat box</h3><div class="fgrid">
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-cb="chat.enabled" ${s.chat && s.chat.enabled !== false ? 'checked' : ''} style="width:auto">Show chat box</label>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-cb="chat.autoReply" ${s.chat && s.chat.autoReply !== false ? 'checked' : ''} style="width:auto">Automatic answers (prices, payments, FAQs)</label>
        ${F('chat.title', 'Chat title')}${F('chat.greeting', 'Greeting', { ta: 1, full: 1 })}${F('chat.awayText', 'Message after the first customer message', { ta: 1, full: 1 })}</div></div>
      ${can('pricing') ? '' : '<p class="hint">Lot types, prices and payment options are managed by the Manager under Pricing &amp; Business.</p>'}
      <div class="savebar"><button class="btn" id="cSave">💾 Save content</button></div>`;
      $('[data-c="visitTimesTxt"]', m).value = (s.visitTimes || []).join(', ');
      const ff = [{ k: 'icon', p: '🌳', w: '60px' }, { k: 'title', p: 'Title', w: '.7fr' }, { k: 'text', p: 'Text', w: '1.5fr' }], qf = [{ k: 'q', p: 'Question' }, { k: 'a', p: 'Answer', ta: 1, w: '1.6fr' }];
      s.features = s.features || []; s.faqs = s.faqs || [];
      const df = () => { $('#ftE').innerHTML = listEd(s.features, ff); }, dq = () => { $('#fqE').innerHTML = listEd(s.faqs, qf); };
      df(); dq(); listWire($('#ftE'), s.features, ff, df); listWire($('#fqE'), s.faqs, qf, dq);
      m.oninput = e => { const t = e.target; if (t.dataset.c) { setP(s, t.dataset.c, t.value); dirty = true; } if (t.dataset.cb) { setP(s, t.dataset.cb, t.checked); dirty = true; } };
      m.onchange = async e => {
        if (e.target.dataset.cb) { setP(s, e.target.dataset.cb, e.target.checked); dirty = true; }
        if (e.target.id === 'heroUp' && e.target.files[0]) { try { toast('Uploading…', 8000); s.heroImage = await API.upload(e.target.files[0], 'hero'); $('#heroP').innerHTML = `<img src="${esc(s.heroImage)}" style="max-height:160px;border-radius:10px">`; dirty = true; toast('Photo uploaded — press Save'); } catch (er) { toast(er.message); } }
      };
      m.onclick = async e => {
        if (e.target.id === 'heroRm') { s.heroImage = ''; $('#heroP').innerHTML = '<p class="hint">Photo removed — press Save.</p>'; dirty = true; }
        if (e.target.id === 'cSave') {
          s.visitTimes = (s.visitTimesTxt != null ? s.visitTimesTxt : (s.visitTimes || []).join(',')).split(',').map(x => x.trim()).filter(Boolean); delete s.visitTimesTxt;
          try { await API.call('save_content', { settings: s }); dirty = false; toast('Saved ✔'); await loadAll(); L.reload(true); renderShell(); } catch (er) { toast(er.message); }
        }
      };
    }
  };

  /* ====================== USERS (site admin) ====================== */
  const Users = {
    render(m) {
      m.innerHTML = `<h2>Users &amp; Access</h2>
      <div class="box hint"><b>Site Admin</b>: users, map layout, site content, backups. <b>Manager</b>: prices, business settings, reservation approval, sales &amp; commission, agent assignment. <b>Sales Department</b>: sets downpayments, tax and fees (which reserves the lot), records payments. <b>Sales Accounting</b>: records payments, prints receipts, tracks accounts, marks commissions paid. <b>Agent / Employee</b>: talks to assigned clients and forwards reservations to Sales; handles visits and chats; earns commission.</div>
      <div class="tw" style="max-height:none"><table class="tbl"><thead><tr><th>Username</th><th>Name</th><th>Role</th><th>Contact</th><th>Status</th><th></th></tr></thead><tbody>
      ${D.users.map(u => `<tr><td><b>${esc(u.u)}</b></td><td>${esc(u.name)}</td><td>${esc(ROLES[u.role])}</td><td>${esc(u.phone || '')} ${esc(u.email || '')}</td><td>${u.active !== false ? '✔ Active' : '⛔ Disabled'}</td>
      <td style="white-space:nowrap"><button class="btn btn-sm btn-line" data-ue="${esc(u.u)}">Edit</button>${u.u !== ME.u ? ` <button class="btn btn-sm btn-line" data-ud="${esc(u.u)}">🗑</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <p><button class="btn" id="uAdd">＋ Add user</button></p>`;
      m.onclick = async e => {
        const t = e.target;
        if (t.id === 'uAdd') this.form(null);
        if (t.dataset.ue) this.form(D.users.find(u => u.u === t.dataset.ue));
        if (t.dataset.ud) { if (!await ask('Delete user ' + t.dataset.ud + '?')) return; try { await API.call('user_delete', { u: t.dataset.ud }); await loadAll(); this.render(m); toast('Deleted'); } catch (er) { toast(er.message); } }
      };
    },
    form(u) {
      L.openModal(`<h2>${u ? 'Edit user' : 'Add user'}</h2><form class="form" id="uF">
        <div class="two"><label>Username *<input name="u" required value="${esc(u ? u.u : '')}" ${u ? 'readonly' : ''} autocapitalize="none"></label><label>Full name *<input name="name" required value="${esc(u ? u.name : '')}"></label></div>
        <div class="two"><label>Role<select name="role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${u && u.role === k ? 'selected' : (!u && k === 'agent' ? 'selected' : '')}>${v}</option>`).join('')}</select></label>
        <label>Status<select name="active"><option value="1">Active</option><option value="0" ${u && u.active === false ? 'selected' : ''}>Disabled</option></select></label></div>
        <div class="two"><label>Phone<input name="phone" value="${esc(u ? u.phone || '' : '')}"></label><label>Email<input name="email" type="email" value="${esc(u ? u.email || '' : '')}"></label></div>
        <label>${u ? 'New password (leave empty to keep)' : 'Password *'}<input name="password" type="password" minlength="8" autocomplete="new-password" ${u ? '' : 'required'}></label>
        <p class="hint">Commission rates are set by the Manager under Pricing &amp; Business.</p>
        <button class="btn btn-lg" style="width:100%">Save user</button></form>`);
      $('#uF').onsubmit = async e => {
        e.preventDefault(); const f = e.target;
        try { await API.call('user_save', { u: f.u.value, name: f.name.value, role: f.role.value, active: f.active.value === '1', phone: f.phone.value, email: f.email.value, password: f.password.value }); L.closeModal(); toast('User saved'); await loadAll(); Users.render($('#am')); }
        catch (er) { toast(er.message); }
      };
    }
  };

  /* ====================== ACCOUNT & SYSTEM ====================== */
  const Acct = {
    render(m) {
      m.innerHTML = `<h2>Account &amp; System</h2>
      <div class="box"><h3 style="margin-top:0">Change my password</h3><form id="pwF" class="fgrid"><label>Current password<input name="old" type="password" required autocomplete="current-password"></label><label>New password (min 8)<input name="new" type="password" minlength="8" required autocomplete="new-password"></label><label>Repeat new password<input name="new2" type="password" required autocomplete="new-password"></label><div><button class="btn" style="margin-top:18px">Update password</button></div></form></div>
      ${can('system') ? `<div class="box"><h3 style="margin-top:0">Backup &amp; restore</h3><p class="hint">Download all data (settings, lots, requests, chats, sales, users) as one file. Keep backups regularly.</p>
        <div class="row-f"><button class="btn" id="bkD">⬇ Download backup</button><label class="btn btn-line" style="cursor:pointer">⬆ Restore from file<input type="file" accept=".json,application/json" id="bkU" hidden></label></div></div>
        <div class="box"><h3 style="margin-top:0">Reset to demo layout</h3><p class="hint">Replaces lots, settings, requests, chats and sales with the original demo data. User accounts are kept.</p><button class="btn btn-red" id="rst">Reset data…</button></div>` : ''}
      <div class="box"><h3 style="margin-top:0">System</h3><p class="hint">Mode: <b>${Store.mode === 'server' ? 'PHP server — data saved in datafile/data/' : 'Demo — data saved only in this browser'}</b></p></div>`;
      $('#pwF').onsubmit = async e => {
        e.preventDefault(); const f = e.target; if (f.new.value !== f.new2.value) return toast('New passwords do not match');
        try { await API.call('password', { old: f.old.value, new: f.new.value }); f.reset(); toast('Password updated ✔'); } catch (er) { toast(er.message); }
      };
      m.onclick = async e => {
        if (e.target.id === 'bkD') { try { const r = await API.call('export'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(r.data, null, 1)], { type: 'application/json' })); a.download = 'lcem-backup-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); } catch (er) { toast(er.message); } }
        if (e.target.id === 'rst') { if ((await askText('Type RESET to confirm', '')) !== 'RESET') return; try { await API.call('reset'); await loadAll(); toast('Data reset'); L.reload(true); renderShell(); } catch (er) { toast(er.message); } }
      };
      m.onchange = async e => {
        if (e.target.id !== 'bkU' || !e.target.files[0]) return;
        try { const data = JSON.parse(await e.target.files[0].text()); if (!await ask('Replace ALL current data with this backup?')) return; await API.call('import', { data }); await loadAll(); toast('Backup restored'); L.reload(true); renderShell(); }
        catch (er) { toast(er.message || 'Invalid file'); }
      };
    }
  };

  /* ====================== OPEN ====================== */
  window.LcemAdmin = {
    async open() {
      build(); if (!root._w) { wire(); root._w = 1; }
      root.hidden = false; document.body.style.overflow = 'hidden';
      try { await loadAll(); renderShell(); } catch (e) { showLogin(); }
    }
  };
})();
