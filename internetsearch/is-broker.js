/*
 * Internet Search — Buy & sell planner › Trading accounts (window.ISBK). Loaded after is-broker-engine.js (ISBE), before is-plan.js.
 *   · connect a demat / trading account: Zerodha, ICICI Direct, Upstox, FYERS, Angel One (sign in on the broker's own page in a
 *     window of this app), Dhan (a pasted access token), Axis Direct or any other broker (a holdings file);
 *   · read its holdings, positions and funds (read-only — the host keeps every key and session, DPAPI-encrypted: Form1_BrokerHandlers.cs);
 *   · the holdings next to your plans: which plan holds what, today's call for each stock, stocks the planner does not follow yet;
 *   · link a plan to an account (shown on every card / list row): the plan against the account — record what differs as trades
 *     (the price of shares bought since is read from the change in the average cost), "I bought them" filled in from the account;
 *   · make a plan from your holdings; send a buy / rebalance list to Kite as a basket (you place each order in Kite), or copy it.
 * Kept on this PC: w2_bk_files (file accounts), w2_bk_hold (the last holdings read per account). Information, not investment advice.
 */
var ISBK = (function () {
    'use strict';
    var E = window.ISE, C = window.ISC, B = window.ISBE, esc = E.esc, DB = C.DB;
    var WEB = { zerodha: 'https://kite.zerodha.com', icici: 'https://secure.icicidirect.com', upstox: 'https://pro.upstox.com', fyers: 'https://trade.fyers.in', angel: 'https://trade.angelone.in', dhan: 'https://web.dhan.co', axis: 'https://simplehai.axisdirect.in' };
    var API = null, el = null, loadP = null, readAt = {}, autoDone = false;
    var ST = { accts: [], files: [], hold: {}, loaded: false, caps: null, why: '', sel: 'all', q: '', sort: 'value', dir: -1, busy: {} };
    var MAPKEY = 'is.bk.isin', MAP = (function () { try { return JSON.parse(localStorage.getItem(MAPKEY) || '{}') || {}; } catch (e) { return {}; } })();

    function inr(v, full) { return window.ISPE ? ISPE.inr(v, full) : '₹' + Math.round(v || 0).toLocaleString('en-IN'); }
    function pct(v, d) { return window.ISPE ? ISPE.pct(v, d) : (v * 100).toFixed(d || 1) + '%'; }
    function num(v, d) { return v == null || !isFinite(v) ? '—' : (+v).toLocaleString('en-IN', { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }); }
    function each(box, sel, fn) { if (box) Array.prototype.forEach.call(box.querySelectorAll(sel), fn); }
    function json(s, d) { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }
    function ago(ms) {
        if (!ms) return '';
        var m = Math.round((Date.now() - ms) / 60000);
        return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short' });
    }
    function tone(v) { return v == null || Math.abs(v) < 0.5 ? '' : v >= 0 ? 'up' : 'down'; }

    // ─────────────── loading ───────────────
    function init(api) { API = api; load(); if (window.ISLV) { ISLV.watch('accounts', liveSyms); ISLV.on(liveTick); } }
    /** Live prices (is-live.js): the stocks held, while this page is on screen; each tick changes the numbers in place. */
    function liveSyms() {
        if (!el || el.offsetParent === null || !ST.loaded) return [];
        var s = {};
        Object.keys(ST.hold).forEach(function (k) { ST.hold[k].rows.forEach(function (r) { if (r.sym) s[r.sym] = 1; }); });
        var out = Object.keys(s);
        if (out.length) out.push('^NSEI');
        return out;
    }
    function liveTick() {
        if (!el || el.offsetParent === null || !ST.loaded) return;
        refreshPrices();
        var root = el.querySelector('.bk');
        if (!root || !ISLV.morph(root, pageHtml(), 'bk:')) { paint(); return; }
        var hc = el.querySelector('.bk-holdc');
        if (hc && !ISLV.morph(hc, holdModel().html, 'bh:')) paintHold();
    }
    function hostOk() { return ST.caps && ST.caps.broker; }
    function load(force) {
        if (loadP && !force) return loadP;
        loadP = C.caps().then(function (c) {
            ST.caps = c || {};
            ST.why = !C.hosted() ? 'Signing in to a broker works inside the WMS app — here you can import a holdings file.' : !ST.caps.broker ? 'This WMS app is older than trading accounts — update it to sign in to a broker. Holdings files work already.' : '';
            return Promise.all([
                hostOk() ? C.host({ action: 'brokerStatus', appUser: C.user() }, 15000).then(function (d) { return d && d.accounts || []; }, function () { return []; }) : Promise.resolve([]),
                DB.select('w2_bk_files', {}).then(null, function () { return []; }),
                DB.select('w2_bk_hold', {}).then(null, function () { return []; })
            ]);
        }).then(function (r) {
            ST.accts = r[0]; ST.files = r[1];
            r[2].forEach(function (x) { ST.hold[x.acct_id] = { rows: json(x.rows_json, []), funds: json(x.funds_json, {}), at: Date.parse(x.read_at) || 0, src: x.src, file: x.file_name || '' }; });
            ST.loaded = true;
            refreshPrices();
            changed();
            autoRead();
        }, function (e) { ST.loaded = true; ST.why = e.message; changed(); });
        return loadP;
    }
    function status() {
        if (!hostOk()) return Promise.resolve();
        return C.host({ action: 'brokerStatus', appUser: C.user() }, 15000).then(function (d) { if (d && d.accounts) ST.accts = d.accounts; changed(); }, function () { /* keep */ });
    }
    /** Accounts connected and not read for 30 minutes are read once when the planner opens. */
    function autoRead() {
        if (autoDone) return;
        autoDone = true;
        list().filter(function (a) { return a.how !== 'file' && state(a).k !== 'off' && (!ST.hold[a.id] || Date.now() - ST.hold[a.id].at > 1800000); })
            .forEach(function (a, i) { setTimeout(function () { read(a, true); }, 800 + i * 1500); });
    }
    function changed() {
        if (API) API.repaint();
        if (el && el.offsetParent !== null) paint(el);
    }
    function onPlans() { changed(); }

    // ─────────────── accounts ───────────────
    function list() {
        var out = ST.accts.map(function (a) { var d = B.broker(a.broker) || {}; return Object.assign({}, a, { def: d, how: d.how || a.how, label: a.label || d.n }); });
        ST.files.forEach(function (f) { var d = B.broker(f.broker) || B.broker('file'); out.push({ id: f.acct_id, broker: f.broker, def: d, how: 'file', label: f.label || d.n, created: f.created_at, file: true }); });
        return out;
    }
    function acct(id) { return list().filter(function (a) { return a.id === id; })[0] || null; }
    function hold(id) { return ST.hold[id] || null; }
    function state(a) { var h = hold(a.id); return B.tokenState({ how: a.how, hasToken: a.hasToken, expiresAt: a.expiresAt, lastSync: h && h.at }); }
    function needsSignIn() { return list().some(function (a) { return a.how !== 'file' && state(a).k === 'off'; }); }
    function logo(d, cls) { d = d || {}; return '<span class="bk-logo ' + (cls || '') + '" style="background:' + esc(d.color || '#475569') + '">' + esc(d.ab || '?') + '</span>'; }
    function who(a) { return [a.def.n !== a.label ? a.def.n : '', a.clientId ? B.mask(a.clientId) : '', a.userName || ''].filter(Boolean).join(' · '); }
    function nameOf(pl) { var a = pl && pl.p && pl.p.acct && acct(pl.p.acct.id); return a ? a.label : pl && pl.p && pl.p.acct ? pl.p.acct.label : ''; }

    // ─────────────── holdings ───────────────
    function priceFill(rows) {
        rows.forEach(function (r) {
            var lv = r.sym && window.ISLV ? ISLV.ltp(r.sym) : null;
            if (lv != null) { if (r.ltpFrom !== 'live') r.ltpBroker = r.ltp; r.ltp = lv; r.ltpFrom = 'live'; }
            else if (r.ltpFrom === 'live') { r.ltp = r.ltpBroker != null ? r.ltpBroker : null; r.ltpFrom = null; }
            if (r.ltp == null && r.sym && API) { var p = API.priceNow(r.sym); if (p != null) { r.ltp = p; r.ltpFrom = 'nse'; } }
            r.value = r.qty * (r.ltp != null ? r.ltp : r.avg != null ? r.avg : 0);
            if (r.ltp != null && r.avg != null) r.pnl = r.qty * (r.ltp - r.avg);
        });
        return rows;
    }
    function refreshPrices() { Object.keys(ST.hold).forEach(function (k) { priceFill(ST.hold[k].rows); }); }
    /** Holdings known only by ISIN (ICICI, files) or by name: Yahoo's search gives the NSE symbol; kept on this PC. */
    function resolve(rows) {
        var need = rows.filter(function (r) { return !r.sym && (r.isin || r.name); });
        need.forEach(function (r) { var k = r.isin || 'N:' + String(r.name).toUpperCase(), v = MAP[k]; if (v) { r.code = v.replace(/\.(NS|BO)$/, ''); r.sym = v; } });
        var todo = need.filter(function (r) { return !r.sym && MAP[r.isin || 'N:' + String(r.name).toUpperCase()] !== ''; });
        if (!todo.length) return Promise.resolve(rows);
        var i = 0;
        function next() {
            if (i >= todo.length) return Promise.resolve();
            var r = todo[i++], k = r.isin || 'N:' + String(r.name).toUpperCase();
            return C.getJson('https://query2.finance.yahoo.com/v1/finance/search?q=' + encodeURIComponent(r.isin || r.name) + '&quotesCount=6&newsCount=0', { timeoutS: 12 }).then(function (d) {
                var q = (d && d.quotes || []).filter(function (x) { return x.symbol && (!x.quoteType || x.quoteType === 'EQUITY'); });
                var hit = q.filter(function (x) { return /\.NS$/.test(x.symbol); })[0] || q.filter(function (x) { return /\.BO$/.test(x.symbol); })[0];
                MAP[k] = hit ? hit.symbol : '';
                if (hit) { r.sym = hit.symbol; r.code = hit.symbol.replace(/\.(NS|BO)$/, ''); if (!r.name) r.name = hit.shortname || hit.longname || ''; }
            }, function () { /* tried again next time */ }).then(next);
        }
        return Promise.all([next(), next(), next()]).then(function () {
            try { localStorage.setItem(MAPKEY, JSON.stringify(MAP)); } catch (e) { /* full */ }
            return rows;
        });
    }
    function keepHold(id, rows, funds, src, file) {
        var h = { rows: rows, funds: funds || {}, at: Date.now(), src: src, file: file || '' };
        ST.hold[id] = h;
        var value = rows.reduce(function (a, r) { return a + (r.value || 0); }, 0);
        return DB.put('w2_bk_hold', { acct_id: id }, [{ acct_id: id, read_at: new Date(h.at).toISOString(), src: src, file_name: file || '', n: rows.length, value: Math.round(value), rows_json: JSON.stringify(rows), funds_json: JSON.stringify(funds || {}) }])
            .then(null, function (e) { C.toast('Holdings not kept on this PC: ' + e.message, 'err'); });
    }
    /** Read an account: holdings + funds (+ the profile once) → normalised, symbols matched, prices filled, kept. */
    function read(a, quiet) {
        if (!a || a.how === 'file') return Promise.resolve();
        if (ST.busy[a.id]) return ST.busy[a.id];
        if (!hostOk()) { if (!quiet) C.toast(ST.why, 'err'); return Promise.resolve(); }
        function call(what) { return C.host({ action: 'brokerRead', id: a.id, what: what, appUser: C.user() }, 60000); }
        var p = call('holdings').then(function (h) {
            if (!h || !h.ok) throw Object.assign(new Error((h && h.error) || 'No answer'), { expired: h && h.expired });
            return Promise.all([Promise.resolve(h), call('funds').then(null, function () { return null; }), a.userName ? Promise.resolve(null) : call('profile').then(null, function () { return null; })]);
        }).then(function (r) {
            var rows = B.normHoldings(a.broker, r[0].data), funds = r[1] && r[1].ok ? B.normFunds(a.broker, r[1].data) : {};
            return resolve(rows).then(function () { priceFill(rows); return keepHold(a.id, rows, funds, 'api'); }).then(function () { return status(); }).then(function () {
                if (!quiet) C.toast(a.label + ': ' + rows.length + ' holding' + (rows.length === 1 ? '' : 's') + ' read', 'ok');
            });
        }).then(null, function (e) {
            if (!quiet || e.expired) C.toast(a.label + ': ' + e.message, 'err');
            return status();
        }).then(function () { delete ST.busy[a.id]; changed(); });
        ST.busy[a.id] = p;
        changed();
        return p;
    }
    function readAll() { return Promise.all(list().filter(function (a) { return a.how !== 'file' && state(a).k !== 'off'; }).map(function (a) { return read(a, true); })); }

    // ─────────────── the plans and the accounts ───────────────
    function planSyms(pl) {
        var p = pl.p, s = {};
        if (p.trades) { var b = API.bookOf(p); Object.keys(b.pos).forEach(function (k) { if (b.pos[k].qty > 0) s[k] = 1; }); Object.keys(API.targetOf(p)).forEach(function (k) { s[k] = 1; }); }
        else (p.holdings || []).forEach(function (h) { s[h.sym] = 1; });
        return Object.keys(s);
    }
    function plansOf(sym) { return API ? API.saved().filter(function (pl) { return pl.status !== 'CLOSED' && planSyms(pl).indexOf(sym) >= 0; }) : []; }
    /** The plan against its account: {kind, text, tone, rec, held, of}. */
    function recOf(pl, a) {
        var h = hold(a.id);
        if (!h) return { text: a.how === 'file' ? 'no file yet' : 'not read yet', tone: 0 };
        var p = pl.p, syms = planSyms(pl);
        if (p.trades && p.kind === 'real') {
            var rec = B.reconcile(API.bookOf(p).pos, syms, h.rows);
            return { kind: 'real', rec: rec, tone: rec.differ ? -1 : 1, text: rec.differ ? rec.differ + ' of ' + rec.rows.filter(function (r) { return r.st !== 'none'; }).length + ' differ' : 'matches your account' };
        }
        var by = {}; h.rows.forEach(function (r) { if (r.sym) by[r.sym] = r; });
        var held = syms.filter(function (s) { return by[s]; }).length;
        return { kind: p.trades ? 'paper' : 'planned', held: held, of: syms.length, tone: 0, text: 'holds ' + held + ' of ' + syms.length };
    }
    function chip(pl, sm) {
        if (!pl || pl.status === 'CLOSED' && !pl.p.acct) return '';
        var ln = pl.p.acct, id = esc(pl.id);
        if (!ln) return sm ? '<button class="bk-link" data-acct="' + id + '" title="Link a trading account"><i class="fas fa-link"></i> Link</button>'
            : '<div class="bk-pchip none"><i class="fas fa-building-columns"></i><span>No trading account linked</span><a href="#" data-acct="' + id + '">Link one</a></div>';
        var a = acct(ln.id);
        if (!a) return '<div class="bk-pchip gone' + (sm ? ' sm' : '') + '"><i class="fas fa-link-slash"></i><span>' + esc(ln.label || 'Account') + ' — removed</span><a href="#" data-acct="' + id + '">' + (sm ? 'Link' : 'Link another') + '</a></div>';
        var st = state(a), r = recOf(pl, a), h = hold(a.id);
        var tip = a.def.n + (a.clientId ? ' · ' + a.clientId : '') + ' — ' + st.text + (h ? ' · read ' + ago(h.at) : '') + ' · ' + r.text;
        if (sm) return '<div class="bk-pchip sm" title="' + esc(tip) + '" data-acct="' + id + '">' + logo(a.def, 'sm') + '<b>' + esc(a.label) + '</b><span class="bk-dot k-' + st.k + '"></span><small class="t' + r.tone + '">' + esc(r.text) + '</small></div>';
        return '<div class="bk-pchip" title="' + esc(tip) + '">' + logo(a.def, 'sm') + '<b>' + esc(a.label) + '</b>' + (a.clientId ? '<span class="muted">' + esc(B.mask(a.clientId)) + '</span>' : '') +
            '<span class="bk-dot k-' + st.k + '" title="' + esc(st.text) + '"></span><small class="t' + r.tone + '">' + esc(r.text) + (h ? ' · ' + esc(ago(h.at)) : '') + '</small><a href="#" data-acct="' + id + '">change</a></div>';
    }
    function wireChips(box, byId) {
        each(box, '[data-acct]', function (x) {
            x.onclick = function (e) { e.preventDefault(); e.stopPropagation(); var pl = byId(x.getAttribute('data-acct')); if (pl) linkDialog(pl); };
        });
    }
    function linkDialog(pl) {
        var all = list(), cur = pl.p.acct ? pl.p.acct.id : '';
        C.modal({
            title: 'Trading account for "' + pl.name + '"',
            html: '<p class="muted">The plan is compared with this account every time the account is read' + (pl.p.trades && pl.p.kind === 'real' ? ' — what differs can be recorded as trades.' : pl.p.trades ? ' — for reference: paper trades are never sent anywhere.' : ' — "I bought them" can then be filled in from it.') + '</p>' +
                '<div class="bk-pick">' + all.map(function (a) {
                    var st = state(a), h = hold(a.id);
                    return '<label class="bk-prow"><input type="radio" name="bkl" value="' + esc(a.id) + '"' + (a.id === cur ? ' checked' : '') + '>' + logo(a.def) + '<span><b>' + esc(a.label) + '</b><small>' + esc(who(a) || a.def.api) + ' · ' + esc(st.text) + (h ? ' · ' + h.rows.length + ' holdings' : '') + '</small></span></label>';
                }).join('') +
                '<label class="bk-prow"><input type="radio" name="bkl" value=""' + (!cur ? ' checked' : '') + '><span class="bk-logo none"><i class="fas fa-ban"></i></span><span><b>No account</b><small>the plan stands on its own</small></span></label></div>' +
                (!all.length ? '<p>No trading account yet.</p>' : ''),
            buttons: [{ label: '<i class="fas fa-plus"></i> Add a trading account', click: function () { API.setView('accts'); setTimeout(addDialog, 50); } }, { label: 'Cancel' }, {
                label: 'Save', kind: 'primary', click: function (close, back) {
                    var v = (back.querySelector('input[name=bkl]:checked') || {}).value || '', a = v ? acct(v) : null;
                    pl.p.acct = a ? { id: a.id, broker: a.broker, label: a.label } : undefined;
                    if (!a) delete pl.p.acct;
                    API.persist(pl); API.repaint();
                    C.toast(a ? 'Linked to ' + a.label : 'No account linked', 'ok');
                    if (a && !hold(a.id) && a.how !== 'file' && state(a).k !== 'off') read(a, true);
                }
            }]
        });
    }

    // ─────────────── the accounts page ───────────────
    function paint(box) {
        if (box) el = box;
        if (!el) return;
        if (!ST.loaded) { el.innerHTML = '<div class="sx-card"><i class="fas fa-circle-notch fa-spin"></i> Reading your trading accounts…</div>'; load(); return; }
        el.innerHTML = pageHtml();
        wirePage();
    }
    /** The accounts page (hero tiles, account cards, an empty holdings card) — values with data-lv keys "bk:…" for live ticks. */
    function pageHtml() {
        var all = list(), tot = { value: 0, inv: 0, pnl: 0, cash: 0, n: 0, cashN: 0 }, cov = { inPlans: 0, followed: 0, n: 0 };
        all.forEach(function (a) {
            var h = hold(a.id); if (!h) return;
            h.rows.forEach(function (r) { tot.value += r.value || 0; if (r.avg != null) tot.inv += r.qty * r.avg; tot.n++; cov.n++; if (r.sym && plansOf(r.sym).length) cov.inPlans++; if (r.sym && API.candOf(r.sym)) cov.followed++; });
            if (h.funds && h.funds.avail != null) { tot.cash += h.funds.avail; tot.cashN++; }
        });
        tot.pnl = tot.value - tot.inv;
        return '<div class="bk">' +
            '<div class="sx-card bk-hero"><div class="bk-hh"><div><h3><i class="fas fa-building-columns"></i> Trading accounts</h3>' +
            '<p>Connect your demat / trading account and the planner shows your <b>real holdings</b> next to your plans: which plan holds what, today\'s call for each stock, what differs from the plan — record it in one click — and buy lists you send to your broker. <b>Read-only:</b> it reads holdings, positions and funds; it never places an order through the API.</p></div>' +
            '<div class="bk-hb"><button class="btn btn-primary bk-add"><i class="fas fa-plus"></i> Add a trading account</button>' +
            (all.some(function (a) { return a.how !== 'file'; }) ? '<button class="btn bk-readall"><i class="fas fa-rotate"></i> Read all</button>' : '') +
            '<button class="btn bk-log" title="Every call to a broker: what, when, the answer\'s status"><i class="fas fa-code"></i> API log</button></div></div>' +
            (window.ISLV && all.some(function (a) { return hold(a.id); }) ? '<div class="bk-live">' + ISLV.controls('accts') + '</div>' : '') +
            (ST.why ? '<div class="bk-why"><i class="fas fa-circle-info"></i> ' + esc(ST.why) + '</div>' : '') +
            (tot.n ? '<div class="bk-tot">' + tileT('Holdings', inrL(tot.value), tot.n + ' stock' + (tot.n === 1 ? '' : 's') + ' in ' + all.filter(function (a) { return hold(a.id); }).length + ' account' + (all.length === 1 ? '' : 's'), '', 'bk:tv', tot.value) +
                tileT('Profit on them', inrL(tot.pnl), tot.inv ? pct(tot.pnl / tot.inv, 1) + ' on ' + inr(tot.inv) + ' paid' : '', tone(tot.pnl), 'bk:tp', tot.pnl) +
                (dayAll(all) ? tileT('Today', (dayAll(all).amt >= 0 ? '+' : '') + inr(dayAll(all).amt, true), (dayAll(all).pct >= 0 ? '+' : '') + (dayAll(all).pct * 100).toFixed(2) + '% since yesterday\'s close', tone(dayAll(all).amt), 'bk:td', dayAll(all).amt) : '') +
                (tot.cashN ? tileT('Cash to invest', inr(tot.cash), 'available in the accounts read') : '') +
                tileT('In your plans', cov.inPlans + ' of ' + cov.n, 'stocks held that a saved plan holds too') +
                tileT('Followed by the planner', cov.followed + ' of ' + cov.n, cov.followed < cov.n ? 'the rest can be followed — see below' : 'every stock has a call today') + '</div>' : '') +
            '</div>' +
            '<div class="bk-cards">' + all.map(acctCard).join('') + '<div class="sx-card bk-card bk-new"><button class="bk-add2"><i class="fas fa-plus"></i><b>Add a trading account</b><small>Zerodha · ICICI Direct · Upstox · FYERS · Angel One · Dhan · Axis Direct · any broker\'s holdings file</small></button></div></div>' +
            (all.some(function (a) { return hold(a.id); }) ? '<div class="sx-card bk-holdc"></div>' : '') +
            '<div class="sx-card bk-safe"><b><i class="fas fa-shield-halved"></i> What is kept where</b><ul>' +
            '<li>API keys, secrets and sessions stay on this PC, encrypted for your Windows user (DPAPI) in the WMS app — this page never sees them, and they are never sent anywhere but to your broker.</li>' +
            '<li>Signing in happens on your broker\'s own login page, in a window of this app; the app catches the address the broker sends you back to and swaps its one-time code for a session. Brokers end sessions every day (SEBI) — sign in once a day.</li>' +
            '<li>The last holdings read are kept on this PC (encrypted DuckDB) so the page opens with them; read again any time.</li>' +
            '<li>Orders are never placed by the app: a buy or rebalance list goes to Kite as a basket that you check and place yourself, or is copied for your broker.</li></ul></div>' +
            '</div>';
    }
    function wirePage() {
        el.querySelector('.bk-add').onclick = addDialog;
        el.querySelector('.bk-add2').onclick = addDialog;
        el.querySelector('.bk-log').onclick = logDialog;
        var ra = el.querySelector('.bk-readall'); if (ra) ra.onclick = function () { readAll(); };
        each(el, '[data-k]', function (b) {
            b.onclick = function () {
                var a = acct(b.getAttribute('data-id')), k = b.getAttribute('data-k');
                if (!a) return;
                ({ read: function () { read(a); }, signin: function () { signIn(a); }, edit: function () { a.how === 'file' ? fileDialog(a.def, a) : setupDialog(a.def, a); }, file: function () { fileDialog(a.def, a); },
                    plan: function () { planDialog(a); }, show: function () { ST.sel = a.id; paintHold(); var hc = el.querySelector('.bk-holdc'); if (hc) hc.scrollIntoView({ behavior: 'smooth' }); },
                    out: function () { signOut(a); }, del: function () { removeAcct(a); } })[k]();
            };
        });
        wireOpenPlan(el);
        if (window.ISLV) ISLV.wire(el);
        if (el.querySelector('.bk-holdc')) paintHold();
    }
    function lvA(key, n) { return window.ISLV ? ISLV.attr(key, n) : ''; }
    /** Rupees in full while prices are live (every tick shows), compact otherwise. */
    function inrL(v) { return window.ISLV && ISLV.has() ? inr(v, true) : inr(v); }
    function tileT(k, v, s, cls, key, n) { return '<div class="bk-t"' + (key ? lvA(key, n) : '') + '><span>' + esc(k) + '</span><b class="' + (cls || '') + '">' + esc(v) + '</b><small>' + esc(s || '') + '</small></div>'; }
    /** Today's change of every holding priced live (null without live prices). */
    function dayAll(all) {
        if (!window.ISLV) return null;
        var pos = [];
        all.forEach(function (a) { var h = hold(a.id); if (h) h.rows.forEach(function (r) { if (r.sym) pos.push({ sym: r.sym, qty: r.qty }); }); });
        return ISLV.day(pos);
    }
    function acctCard(a) {
        var st = state(a), h = hold(a.id), busy = !!ST.busy[a.id], id = esc(a.id), plans = API ? API.saved().filter(function (pl) { return pl.p.acct && pl.p.acct.id === a.id; }) : [];
        var v = h ? h.rows.reduce(function (s, r) { return s + (r.value || 0); }, 0) : 0, inv = h ? h.rows.reduce(function (s, r) { return s + (r.avg != null ? r.qty * r.avg : 0); }, 0) : 0;
        var main = a.how === 'file' ? '<button class="btn sm btn-primary" data-k="file" data-id="' + id + '"><i class="fas fa-file-import"></i> ' + (h ? 'Import a new file' : 'Import the file') + '</button>'
            : st.k === 'off' ? '<button class="btn sm btn-primary" data-k="' + (a.how === 'token' ? 'edit' : 'signin') + '" data-id="' + id + '"><i class="fas fa-right-to-bracket"></i> ' + (a.how === 'token' ? 'Paste a new token' : 'Sign in') + '</button>'
                : '<button class="btn sm btn-primary" data-k="read" data-id="' + id + '"' + (busy ? ' disabled' : '') + '><i class="fas ' + (busy ? 'fa-circle-notch fa-spin' : 'fa-rotate') + '"></i> ' + (busy ? 'Reading…' : 'Read now') + '</button>';
        return '<div class="sx-card bk-card" data-acct-card="' + id + '"><div class="bk-ch">' + logo(a.def) + '<div class="bk-cn"><b>' + esc(a.label) + '</b><small>' + esc(a.def.n + ' · ' + a.def.api + (a.clientId ? ' · ' + B.mask(a.clientId) : '') + (a.userName ? ' · ' + a.userName : '')) + '</small></div>' +
            '<span class="bk-st k-' + st.k + '"><span class="bk-dot k-' + st.k + '"></span>' + esc(st.text) + '</span></div>' +
            (h ? '<div class="bk-cv"><div><span>Holdings</span><b' + lvA('bk:' + a.id + ':v', v) + '>' + esc(inrL(v)) + '</b><small>' + h.rows.length + ' stock' + (h.rows.length === 1 ? '' : 's') + '</small></div>' +
                '<div><span>Profit</span><b class="' + tone(v - inv) + '"' + lvA('bk:' + a.id + ':p', v - inv) + '>' + esc(inrL(v - inv)) + '</b><small' + lvA('bk:' + a.id + ':pp') + '>' + (inv ? pct((v - inv) / inv, 1) : '') + '</small></div>' +
                '<div><span>Cash</span><b>' + (h.funds && h.funds.avail != null ? esc(inr(h.funds.avail)) : '—') + '</b><small>' + (a.how === 'file' ? 'not in a file' : 'available') + '</small></div></div>'
                : '<div class="muted bk-cempty">' + (a.how === 'file' ? 'Import the holdings file to see them here.' : st.k === 'off' ? 'Sign in to read your holdings.' : 'Not read yet.') + '</div>') +
            '<div class="bk-cm muted">' + (h ? (a.how === 'file' ? 'File ' + esc(h.file || '') + ' · imported ' : 'Read ') + esc(ago(h.at)) : '') +
            (plans.length ? ' · linked to ' + plans.map(function (pl) { return '<a href="#" data-openplan="' + esc(pl.id) + '">' + esc(pl.name) + '</a>'; }).join(', ') : '') + '</div>' +
            (a.lastError && st.k !== 'on' ? '<div class="bk-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(a.lastError) + '</div>' : '') +
            '<div class="bk-ca">' + main + (h ? '<button class="btn sm" data-k="show" data-id="' + id + '"><i class="fas fa-list"></i> Holdings</button><button class="btn sm" data-k="plan" data-id="' + id + '" title="A plan with these stocks, filled in from this account"><i class="fas fa-wand-magic-sparkles"></i> Make a plan</button>' : '') +
            '<span class="sp"></span><button class="btn sm" data-k="edit" data-id="' + id + '" title="Edit"><i class="fas fa-pen"></i></button>' +
            (a.how === 'oauth' && st.k !== 'off' ? '<button class="btn sm" data-k="out" data-id="' + id + '" title="Sign out (forget the session)"><i class="fas fa-right-from-bracket"></i></button>' : '') +
            '<button class="btn sm" data-k="del" data-id="' + id + '" title="Remove"><i class="fas fa-trash"></i></button></div></div>';
    }
    function paintHold() {
        var box = el && el.querySelector('.bk-holdc');
        if (!box) return;
        var M = holdModel(), shown = M.shown, nf = M.nf;
        box.innerHTML = M.html;
        wireHold(box, shown, nf);
    }
    /** The holdings card: rows of the chosen account(s), filtered and sorted; price / value / profit cells keyed "bh:…" for live ticks. */
    function holdModel() {
        var all = list().filter(function (a) { return hold(a.id); });
        if (ST.sel !== 'all' && !hold(ST.sel)) ST.sel = 'all';
        var rows = [];
        all.forEach(function (a) { if (ST.sel === 'all' || ST.sel === a.id) hold(a.id).rows.forEach(function (r) { rows.push(Object.assign({ acct: a }, r)); }); });
        var tv = rows.reduce(function (s, r) { return s + (r.value || 0); }, 0);
        rows.forEach(function (r) { r.share = tv ? (r.value || 0) / tv : 0; r.ret = r.avg ? (r.ltp != null ? r.ltp / r.avg - 1 : null) : null; r.cand = r.sym && API.candOf(r.sym); r.plans = r.sym ? plansOf(r.sym) : []; });
        var q = ST.q.trim().toLowerCase();
        var shown = rows.filter(function (r) { return !q || q.split(/\s+/).every(function (w) { return ((r.code || '') + ' ' + (r.bcode || '') + ' ' + (r.name || '') + ' ' + (r.isin || '') + ' ' + r.acct.label + ' ' + (r.cand ? r.cand.call.n + ' ' + r.cand.sn : 'not followed')).toLowerCase().indexOf(w) >= 0; }); });
        var key = { name: function (r) { return (r.code || r.bcode || '').toLowerCase(); }, qty: function (r) { return r.qty; }, value: function (r) { return r.value || 0; }, pnl: function (r) { return r.pnl || 0; },
            ret: function (r) { return r.ret == null ? -9 : r.ret; }, share: function (r) { return r.share; }, call: function (r) { return r.cand ? r.cand.score : -1; } }[ST.sort] || function (r) { return r.value || 0; };
        shown.sort(function (a, b) { var x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * ST.dir; });
        var nf = rows.filter(function (r) { return !r.cand; }), unk = rows.filter(function (r) { return !r.sym; });
        function th(k, n, cls) { var on = ST.sort === k; return '<th class="' + (cls || '') + (on ? ' on' : '') + '" data-hs="' + k + '">' + n + (on ? ' <i class="fas fa-caret-' + (ST.dir > 0 ? 'up' : 'down') + '"></i>' : '') + '</th>'; }
        var rk = function (r) { return 'bh:' + r.acct.id + ':' + (r.code || r.bcode || r.isin || r.name); };
        var tvS = shown.reduce(function (s, r) { return s + (r.value || 0); }, 0), tpS = shown.reduce(function (s, r) { return s + (r.pnl || 0); }, 0);
        var html = '<div class="sx-h"><b>Holdings</b><div class="bk-sel">' + (all.length > 1 ? '<button class="pl-chip' + (ST.sel === 'all' ? ' on' : '') + '" data-hsel="all">All accounts</button>' : '') +
            all.map(function (a) { return '<button class="pl-chip' + (ST.sel === a.id || all.length === 1 ? ' on' : '') + '" data-hsel="' + esc(a.id) + '">' + esc(a.label) + '</button>'; }).join('') + '</div><span class="sp"></span>' +
            '<label class="pl-mpq"><i class="fas fa-magnifying-glass"></i><input class="pl-in bk-q" placeholder="Find a stock, a call, an account" value="' + esc(ST.q) + '"></label>' +
            '<button class="btn sm bk-csv"><i class="fas fa-file-csv"></i> CSV</button></div>' +
            (nf.length ? '<div class="bk-follow"><i class="fas fa-binoculars"></i><span><b>' + nf.length + '</b> of your stocks ' + (nf.length === 1 ? 'is' : 'are') + ' not followed by the planner' + (unk.length ? ' (' + unk.length + ' not matched to an NSE symbol yet)' : '') + ' — so they have no call and cannot be planned. Follow them: the Sectors tab reads their prices and gives each a call.</span>' +
                (nf.length > unk.length ? '<button class="btn sm btn-primary bk-fol">Follow ' + (nf.length - unk.length) + '</button>' : '') + '</div>' : '') +
            '<div class="sx-scroll"><table class="sx-rt bk-htbl"><thead><tr>' + th('name', 'Stock') + (ST.sel === 'all' && all.length > 1 ? '<th>Account</th>' : '') + th('qty', 'Shares', 'r') + '<th class="r">Avg cost</th><th class="r">Price</th>' + th('value', 'Value', 'r') +
            th('pnl', 'Profit', 'r') + th('share', 'Share', 'r') + th('call', 'Call today') + '<th>In plans</th></tr></thead><tbody>' +
            shown.map(function (r) {
                return '<tr><td><b>' + esc(r.code || r.bcode || r.name || r.isin) + '</b>' + (r.name && r.name !== r.code ? ' <span class="muted">' + esc(r.name) + '</span>' : '') + (!r.sym ? ' <span class="bk-tag warn" title="' + esc(r.isin ? 'ISIN ' + r.isin : '') + '">not matched</span>' : '') + (r.t1 ? ' <span class="bk-tag" title="Bought in the last day — not settled yet">T1 ' + r.t1 + '</span>' : '') + '</td>' +
                    (ST.sel === 'all' && all.length > 1 ? '<td>' + logo(r.acct.def, 'xs') + ' ' + esc(r.acct.label) + '</td>' : '') +
                    '<td class="r">' + num(r.qty, 0) + '</td><td class="r">' + num(r.avg) + '</td><td class="r"' + lvA(rk(r) + ':px', r.ltp) + '>' + num(r.ltp) + (r.ltpFrom === 'nse' ? ' <small class="muted" title="Your broker sent no price — this is the last NSE close">*</small>' : r.ltpFrom === 'live' ? liveChip(r.sym) : '') + '</td><td class="r"' + lvA(rk(r) + ':v', r.value) + '>' + esc(inrL(r.value || 0)) + '</td>' +
                    '<td class="r ' + tone(r.pnl) + '"' + lvA(rk(r) + ':g', r.pnl) + '>' + (r.pnl != null ? esc(inrL(r.pnl)) + ' <small>' + (r.ret != null ? pct(r.ret, 1) : '') + '</small>' : '—') + '</td><td class="r"' + lvA(rk(r) + ':s') + '>' + pct(r.share, 1) + '</td>' +
                    '<td>' + (r.cand ? '<span class="sx-call c' + r.cand.call.tone + ' sm" title="' + esc(r.cand.call.why || '') + '">' + esc(r.cand.call.n) + '</span> <small class="muted">' + esc(r.cand.sn) + '</small>' : '<span class="muted">not followed</span>') + '</td>' +
                    '<td>' + (r.plans.length ? r.plans.map(function (pl) { return '<a href="#" class="bk-plink" data-openplan="' + esc(pl.id) + '">' + esc(pl.name) + '</a>'; }).join(' ') : '<span class="muted">—</span>') + '</td></tr>';
            }).join('') + '</tbody><tfoot><tr><td><b>' + shown.length + ' stock' + (shown.length === 1 ? '' : 's') + '</b></td>' + (ST.sel === 'all' && all.length > 1 ? '<td></td>' : '') + '<td></td><td></td><td></td><td class="r"' + lvA('bh:tv', tvS) + '><b>' + esc(inrL(tvS)) + '</b></td>' +
            '<td class="r"' + lvA('bh:tp', tpS) + '><b>' + esc(inrL(tpS)) + '</b></td><td colspan="3"></td></tr></tfoot></table></div>';
        return { html: html, shown: shown, nf: nf };
    }
    /** "▲ 0.42%" — the change today of a stock priced live. */
    function liveChip(sym) {
        var q = window.ISLV && ISLV.quote(sym);
        if (!q || !(q.prev > 0)) return ' <small class="bk-lv" title="Live price">●</small>';
        var c = q.ltp / q.prev - 1;
        return ' <small class="pl-dc ' + (c >= 0 ? 'up' : 'down') + '" title="Live price · since yesterday\'s close">' + (c >= 0 ? '▲' : '▼') + Math.abs(c * 100).toFixed(2) + '%</small>';
    }
    function wireHold(box, shown, nf) {
        each(box, '[data-hsel]', function (b) { b.onclick = function () { ST.sel = b.getAttribute('data-hsel'); paintHold(); }; });
        each(box, '[data-hs]', function (t) { t.onclick = function () { var k = t.getAttribute('data-hs'); if (ST.sort === k) ST.dir = -ST.dir; else { ST.sort = k; ST.dir = k === 'name' ? 1 : -1; } paintHold(); }; });
        var qi = box.querySelector('.bk-q'), qt = null;
        qi.oninput = function () { clearTimeout(qt); qt = setTimeout(function () { ST.q = qi.value; var pos = qi.selectionStart; paintHold(); var n = el.querySelector('.bk-q'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 200); };
        box.querySelector('.bk-csv').onclick = function () {
            var cols = ['Account', 'Stock', 'Name', 'ISIN', 'Shares', 'Avg cost', 'Price', 'Value', 'Profit', 'Call today', 'Sector', 'In plans'];
            var lines = [cols].concat(shown.map(function (r) { return [r.acct.label, r.code || r.bcode, r.name, r.isin, r.qty, r.avg, r.ltp, Math.round(r.value || 0), r.pnl != null ? Math.round(r.pnl) : '', r.cand ? r.cand.call.n : 'not followed', r.cand ? r.cand.sn : '', r.plans.map(function (p) { return p.name; }).join('; ')]; }));
            C.saveText('holdings-' + new Date().toISOString().slice(0, 10) + '.csv', '﻿' + lines.map(function (l) { return l.map(function (c) { c = c == null ? '' : String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n'), 'CSV (*.csv)|*.csv');
        };
        var fol = box.querySelector('.bk-fol');
        if (fol) fol.onclick = function () { follow(nf.filter(function (r) { return r.sym; }).map(function (r) { return r.sym; }), fol); };
        wireOpenPlan(box);
    }
    function wireOpenPlan(box) { each(box, '[data-openplan]', function (a) { a.onclick = function (e) { e.preventDefault(); API.open(a.getAttribute('data-openplan')); }; }); }
    /** Stocks the planner does not follow → a theme of your own in the Sectors tab (prices read, calls given), then planned like any other. */
    function follow(syms, btn) {
        if (!window.ISX || !ISX.addTheme || !syms.length) return Promise.resolve();
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Reading their prices…'; }
        return ISX.addTheme('My holdings', syms, 'my portfolio stocks India').then(function (keys) {
            C.toast(keys.length ? 'Followed — ' + syms.length + ' stock' + (syms.length === 1 ? '' : 's') + ' now have prices and calls (Sectors › My holdings)' : 'They are followed already', 'ok');
            setTimeout(changed, 1200);
        }, function (e) { C.toast('Could not follow them: ' + e.message, 'err'); if (btn) { btn.disabled = false; btn.textContent = 'Try again'; } });
    }

    // ─────────────── adding an account ───────────────
    function addDialog() {
        C.modal({
            title: 'Add a trading account', wide: true,
            html: '<p class="muted">Pick your broker. Brokers with an API sign in on their own login page, in a window of this app. For the others, download your holdings file and drop it here.</p>' +
                '<div class="bk-grid">' + B.BROKERS.map(function (d) {
                    var tag = d.how === 'oauth' ? 'Sign in' : d.how === 'token' ? 'Access token' : 'Holdings file';
                    return '<button class="bk-tile" data-b="' + d.k + '">' + logo(d, 'lg') + '<b>' + esc(d.n) + '</b><small>' + esc(d.api) + '</small><span class="bk-tag ' + d.how + '">' + tag + '</span><small class="muted">' + esc(String(d.cost).split(/[.—]/)[0]) + '</small></button>';
                }).join('') + '</div>' +
                '<p class="muted bk-note"><i class="fas fa-lock"></i> Keys and sessions are kept only on this PC, encrypted for your Windows user. The planner reads holdings, positions and funds — it never places an order through the API.</p>',
            onOpen: function (back) {
                each(back, '[data-b]', function (b) {
                    b.onclick = function () {
                        var d = B.broker(b.getAttribute('data-b'));
                        back.querySelector('.is-modal-x').click();
                        setTimeout(function () { d.how === 'file' ? fileDialog(d, null) : setupDialog(d, null); }, 30);
                    };
                });
            },
            buttons: [{ label: 'Close' }]
        });
    }
    function stepsHtml(d, redirect) {
        return '<ol class="bk-steps">' + d.steps.map(function (s) {
            var t = esc(s.t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>');
            return '<li><span>' + t + '</span>' + (s.copy === 'redirect' ? '<div class="bk-redir"><code>' + esc(redirect) + '</code><button class="btn sm" data-copy="' + esc(redirect) + '"><i class="fas fa-copy"></i> Copy</button></div>' : '') +
                (s.url ? ' <a href="#" class="bk-ext" data-href="' + esc(s.url) + '">' + esc(s.url.replace(/^https?:\/\//, '').replace(/\/$/, '')) + ' <i class="fas fa-arrow-up-right-from-square"></i></a>' : '') + '</li>';
        }).join('') + '</ol>';
    }
    function setupDialog(d, a) {
        var redirect = (a && a.redirect) || B.redirectOf(d.k), canHost = hostOk();
        C.modal({
            title: (a ? 'Edit — ' : 'Connect ') + d.n + ' (' + d.api + ')', wide: true,
            html: '<div class="bk-setup"><div class="bk-sl"><div class="bk-sh">' + logo(d, 'lg') + '<div><b>How to connect ' + esc(d.n) + '</b><small>about 5 minutes, once</small></div></div>' + stepsHtml(d, redirect) +
                '<div class="bk-facts"><div><i class="fas fa-indian-rupee-sign"></i> ' + esc(d.cost) + '</div><div><i class="fas fa-clock"></i> ' + esc(d.life) + '</div>' + (d.note ? '<div><i class="fas fa-circle-info"></i> ' + esc(d.note) + '</div>' : '') + (d.hint ? '<div><i class="fas fa-lightbulb"></i> ' + esc(d.hint) + '</div>' : '') + '</div>' +
                (d.docs ? '<a href="#" class="bk-ext" data-href="' + esc(d.docs) + '">' + esc(d.api) + ' documentation <i class="fas fa-arrow-up-right-from-square"></i></a>' : '') + '</div>' +
                '<div class="bk-sr"><label class="pl-l">Name in the planner<input class="pl-in bk-f-label" value="' + esc(a ? a.label : d.n) + '" placeholder="e.g. Zerodha — family"></label>' +
                d.fields.map(function (f) {
                    var have = a && (f.k === 'apiKey' ? a.hasKey : f.k === 'apiSecret' ? a.hasSecret : f.k === 'accessToken' ? a.hasToken : false);
                    var val = a && f.k === 'clientId' ? a.clientId || '' : '';
                    var ph = have ? (f.k === 'apiKey' && a.keyTail ? 'saved (…' + a.keyTail + ') — leave empty to keep it' : 'saved — leave empty to keep it') : f.ph || '';
                    return '<label class="pl-l"><span>' + esc(f.n) + (f.opt ? ' <small class="muted">(optional)</small>' : '') + (f.secret ? ' <i class="fas fa-lock muted" title="Kept encrypted on this PC, never shown again"></i>' : '') + '</span>' +
                        (f.area ? '<textarea class="pl-in bk-f-' + f.k + '" rows="3" placeholder="' + esc(ph) + '" autocomplete="off" spellcheck="false"></textarea>' : '<input class="pl-in bk-f-' + f.k + '" type="' + (f.secret ? 'password' : 'text') + '" value="' + esc(val) + '" placeholder="' + esc(ph) + '" autocomplete="off" spellcheck="false">') + '</label>';
                }).join('') +
                (d.how === 'oauth' ? '<details class="bk-adv"><summary>Redirect URL</summary><label class="pl-l">The address registered with ' + esc(d.n) + '<input class="pl-in bk-f-redirect" value="' + esc(redirect) + '"></label><p class="muted">Use exactly the address you gave ' + esc(d.n) + '. Nothing has to run there — the sign-in window of this app catches it.</p></details>' : '') +
                (!canHost ? '<p class="pl-bad"><i class="fas fa-triangle-exclamation"></i> ' + esc(ST.why) + '</p>' : '') +
                '<p class="muted bk-note"><i class="fas fa-lock"></i> Saved in the WMS app on this PC, encrypted for your Windows user. Never shown again, never sent anywhere but ' + esc(d.n) + '.</p></div></div>',
            onOpen: function (back) {
                each(back, '[data-copy]', function (b) { b.onclick = function () { C.copy(b.getAttribute('data-copy')); }; });
                each(back, '.bk-ext', function (x) { x.onclick = function (e) { e.preventDefault(); C.open(x.getAttribute('data-href')); }; });
            },
            buttons: [{ label: 'Cancel' }, {
                label: d.how === 'token' ? '<i class="fas fa-plug"></i> Save &amp; test' : '<i class="fas fa-right-to-bracket"></i> Save &amp; sign in', kind: 'primary', click: function (close, back) {
                    if (!canHost) { C.toast(ST.why, 'err'); return false; }
                    function v(k) { var x = back.querySelector('.bk-f-' + k); return x ? x.value.trim() : ''; }
                    var msg = { action: 'brokerSave', appUser: C.user(), id: a ? a.id : undefined, broker: d.k, label: v('label'), clientId: v('clientId'), redirect: v('redirect'), apiKey: v('apiKey'), apiSecret: v('apiSecret'), accessToken: v('accessToken').replace(/\s+/g, '') };
                    var btn = back.querySelector('.is-modal-f .btn-primary'); btn.disabled = true; btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Saving…';
                    C.host(msg, 60000).then(function (r) {
                        if (!r || !r.ok) throw new Error((r && r.error) || 'Not saved');
                        close();
                        return status().then(function () {
                            var na = acct(r.id);
                            if (d.how === 'token') {
                                if (r.test && r.test.ok === false) C.toast('Saved, but ' + d.n + ' refused the token: ' + r.test.error, 'err');
                                else { C.toast('Connected to ' + d.n, 'ok'); read(na); }
                            } else signIn(na);
                        });
                    }).then(null, function (e) { btn.disabled = false; btn.innerHTML = 'Try again'; C.toast(e.message, 'err'); });
                    return false;
                }
            }]
        });
    }
    function signIn(a) {
        if (!a) return;
        if (!hostOk()) { C.toast(ST.why, 'err'); return; }
        C.host({ action: 'brokerSignIn', id: a.id, appUser: C.user() }, 20000).then(function (r) {
            if (!r || !r.ok) throw new Error((r && r.error) || 'Could not open the sign-in');
            waitDialog(a, r.redirect);
        }).then(null, function (e) { C.toast(e.message, 'err'); });
    }
    function waitDialog(a, redirect) {
        var t = null, m = C.modal({
            title: 'Sign in to ' + a.def.n,
            html: '<div class="bk-wait"><div class="bk-wl">' + logo(a.def, 'lg') + '<div><b class="bk-ws"><i class="fas fa-circle-notch fa-spin"></i> Waiting for you to sign in…</b>' +
                '<p>' + esc(a.def.n) + '\'s login opened in a window of this app. Sign in there (user ID, password, OTP / TOTP); the window closes by itself and this page reads your holdings.</p></div></div>' +
                '<details class="bk-adv"><summary>Signed in in your browser instead?</summary><p class="muted">Copy the whole address the browser landed on (it starts with ' + esc(redirect || '') + ' — the page itself may say it cannot be reached) and paste it here:</p>' +
                '<div class="bk-paste"><input class="pl-in bk-purl" placeholder="https://…?request_token=… / ?code=…"><button class="btn sm bk-pgo">Use this address</button></div></details></div>',
            onClose: function () { clearInterval(t); },
            onOpen: function (back) {
                back.querySelector('.bk-pgo').onclick = function () {
                    var u = back.querySelector('.bk-purl').value.trim(); if (!u) return;
                    C.host({ action: 'brokerSignInPaste', id: a.id, url: u, appUser: C.user() }, 60000).then(function (r) { if (r && r.ok) done(r.userName); else fail((r && r.error) || 'Not connected'); }, function (e) { fail(e.message); });
                };
            },
            buttons: [{ label: 'Close' }]
        });
        function done(name) { clearInterval(t); m.close(); C.toast('Connected to ' + a.def.n + (name ? ' as ' + name : ''), 'ok'); status().then(function () { read(acct(a.id)); }); }
        function fail(err) { var s = m.el.querySelector('.bk-ws'); if (s) s.innerHTML = '<span class="pl-bad"><i class="fas fa-circle-xmark"></i> ' + esc(err) + '</span> <button class="btn sm bk-again">Try again</button>'; var g = m.el.querySelector('.bk-again'); if (g) g.onclick = function () { m.close(); signIn(a); }; }
        t = setInterval(function () {
            C.host({ action: 'brokerSignInState' }, 8000).then(function (s) {
                if (!s || s.id !== a.id) return;
                if (s.state === 'done') done(s.userName);
                else if (s.state === 'error' || s.state === 'closed') { clearInterval(t); fail(s.error || 'Not connected'); }
                else if (s.state === 'working') { var w = m.el.querySelector('.bk-ws'); if (w) w.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Signed in — opening the session…'; }
            }, function () { /* keep waiting */ });
        }, 1500);
    }
    function signOut(a) {
        C.modal({ title: 'Sign out of ' + a.label + '?', html: '<p>The session is forgotten on this PC' + (/zerodha|upstox/.test(a.broker) ? ' and ended at ' + esc(a.def.n) : '') + '. The holdings already read stay; sign in again any time.</p>',
            buttons: [{ label: 'Cancel' }, { label: 'Sign out', kind: 'danger', click: function () { C.host({ action: 'brokerSignOut', id: a.id, appUser: C.user() }, 30000).then(function () { status(); }); } }] });
    }
    function removeAcct(a) {
        var plans = API.saved().filter(function (pl) { return pl.p.acct && pl.p.acct.id === a.id; });
        C.modal({
            title: 'Remove ' + a.label + '?',
            html: '<p>' + (a.how === 'file' ? 'Its imported holdings are removed from this PC.' : 'Its keys and session are deleted from this PC, and the holdings read.') + (plans.length ? ' ' + plans.length + ' plan' + (plans.length === 1 ? ' is' : 's are') + ' linked to it — they stay, without an account.' : '') + '</p>',
            buttons: [{ label: 'Cancel' }, {
                label: 'Remove', kind: 'danger', click: function () {
                    var p = a.how === 'file' ? DB.put('w2_bk_files', { acct_id: a.id }, []) : C.host({ action: 'brokerDelete', id: a.id, appUser: C.user() }, 20000);
                    p.then(function () { delete ST.hold[a.id]; return DB.put('w2_bk_hold', { acct_id: a.id }, []); }).then(function () {
                        plans.forEach(function (pl) { delete pl.p.acct; API.persist(pl); });
                        if (a.how === 'file') ST.files = ST.files.filter(function (f) { return f.acct_id !== a.id; });
                        return status();
                    }).then(function () { changed(); C.toast('Removed', 'ok'); });
                }
            }]
        });
    }

    // ─────────────── a holdings file ───────────────
    function loadExcelJs() {
        if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
        return new Promise(function (res, rej) {
            var s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
            s.onload = function () { window.ExcelJS ? res(window.ExcelJS) : rej(new Error('Excel reader not loaded')); };
            s.onerror = function () { rej(new Error('The Excel reader could not be loaded — save the file as CSV, or paste the table.')); };
            document.head.appendChild(s);
        });
    }
    /** A file → rows (Excel: the sheet with most filled rows) or text. */
    function readFile(f) {
        var n = (f.name || '').toLowerCase();
        if (/\.xls$/.test(n)) return Promise.reject(new Error('Old .xls files cannot be read here — open it in Excel and save it as .xlsx or CSV, or copy the table and paste it.'));
        if (/\.xlsx$|\.xlsm$/.test(n)) {
            return Promise.all([loadExcelJs(), f.arrayBuffer()]).then(function (r) {
                var wb = new r[0].Workbook();
                return wb.xlsx.load(r[1]).then(function () {
                    var best = null;
                    wb.eachSheet(function (ws) {
                        var rows = [];
                        ws.eachRow({ includeEmpty: true }, function (row) { var a = []; row.eachCell({ includeEmpty: true }, function (c, i) { var v = c.value; if (v && typeof v === 'object') v = v.result != null ? v.result : v.text != null ? v.text : v.richText ? v.richText.map(function (t) { return t.text; }).join('') : String(v); a[i - 1] = v == null ? '' : v; }); rows.push(a); });
                        if (!best || rows.length > best.length) best = rows;
                    });
                    return best || [];
                });
            });
        }
        return f.text();
    }
    function fileDialog(d, a) {
        var src = null, map = {}, fname = '', parsed = null;
        var m = C.modal({
            title: (a ? 'Import a new file — ' + a.label : 'Import holdings — ' + d.n), wide: true,
            html: '<div class="bk-setup"><div class="bk-sl"><div class="bk-sh">' + logo(d, 'lg') + '<div><b>' + esc(d.n) + '</b><small>holdings file</small></div></div>' + stepsHtml(d, '') + (d.note ? '<div class="bk-facts"><div><i class="fas fa-circle-info"></i> ' + esc(d.note) + '</div></div>' : '') + '</div>' +
                '<div class="bk-sr"><label class="pl-l">Name in the planner<input class="pl-in bk-f-label" value="' + esc(a ? a.label : d.k === 'file' ? 'My broker' : d.n) + '"></label>' +
                '<div class="bk-drop"><i class="fas fa-file-arrow-up"></i><b>Drop the file here</b><small>Excel (.xlsx) or CSV — or <a href="#" class="bk-pick">choose it</a></small><input type="file" class="bk-file" accept=".csv,.txt,.xlsx,.xlsm,.xls" hidden></div>' +
                '<label class="pl-l">…or paste the table<textarea class="pl-in bk-pastet" rows="3" placeholder="Copy the holdings table in Excel or on the broker\'s page and paste it here"></textarea></label>' +
                '<div class="bk-prev"></div></div></div>',
            onOpen: function (back) {
                var drop = back.querySelector('.bk-drop'), fi = back.querySelector('.bk-file');
                back.querySelector('.bk-pick').onclick = function (e) { e.preventDefault(); fi.click(); };
                fi.onchange = function () { if (fi.files[0]) take(fi.files[0]); };
                drop.ondragover = function (e) { e.preventDefault(); drop.classList.add('on'); };
                drop.ondragleave = function () { drop.classList.remove('on'); };
                drop.ondrop = function (e) { e.preventDefault(); drop.classList.remove('on'); if (e.dataTransfer.files[0]) take(e.dataTransfer.files[0]); };
                var pt = null; back.querySelector('.bk-pastet').oninput = function () { var v = this.value; clearTimeout(pt); pt = setTimeout(function () { if (v.trim()) { src = v; fname = 'pasted table'; map = {}; preview(); } }, 300); };
                each(back, '.bk-ext', function (x) { x.onclick = function (e) { e.preventDefault(); C.open(x.getAttribute('data-href')); }; });
            },
            buttons: [{ label: 'Cancel' }, {
                label: '<i class="fas fa-file-import"></i> Import', kind: 'primary', click: function (close, back) {
                    if (!parsed || !parsed.rows.length) { C.toast('Nothing to import yet — drop the file or paste the table', 'err'); return false; }
                    var label = back.querySelector('.bk-f-label').value.trim() || d.n, id = a ? a.id : 'bf' + Date.now().toString(36);
                    var rows = parsed.rows.map(function (r) { return Object.assign({}, r); });
                    var btn = back.querySelector('.is-modal-f .btn-primary'); btn.disabled = true; btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Matching symbols…';
                    resolve(rows).then(function () {
                        priceFill(rows);
                        var f = { acct_id: id, broker: d.k, label: label, created_at: a && a.created ? a.created : new Date().toISOString(), by_user: C.user() };
                        return DB.put('w2_bk_files', { acct_id: id }, [f]).then(function () {
                            ST.files = ST.files.filter(function (x) { return x.acct_id !== id; }).concat([f]);
                            return keepHold(id, rows, {}, 'file', fname);
                        });
                    }).then(function () {
                        close(); changed();
                        var un = rows.filter(function (r) { return !r.sym; }).length;
                        C.toast(rows.length + ' holdings imported' + (un ? ' — ' + un + ' not matched to an NSE symbol' : ''), un ? 'err' : 'ok');
                    }, function (e) { btn.disabled = false; btn.textContent = 'Import'; C.toast(e.message, 'err'); });
                    return false;
                }
            }]
        });
        function take(f) {
            fname = f.name;
            readFile(f).then(function (x) { src = x; map = {}; preview(); }, function (e) { C.toast(e.message, 'err'); });
        }
        function preview() {
            var box = m.el.querySelector('.bk-prev');
            parsed = B.parseTable(src, Object.keys(map).length ? map : null);
            var heads = parsed.headers.length ? parsed.headers : (typeof src === 'string' ? B.splitCsv(src)[0] || [] : src[0] || []);
            var roles = [['code', 'Symbol'], ['isin', 'ISIN'], ['name', 'Name'], ['qty', 'Shares'], ['avg', 'Avg cost'], ['ltp', 'Price']];
            box.innerHTML = '<div class="bk-cols">' + roles.map(function (r) {
                var cur = parsed.cols[r[0]];
                return '<label>' + r[1] + '<select class="pl-in" data-role="' + r[0] + '"><option value="">—</option>' + heads.map(function (h, i) { return '<option value="' + i + '"' + (cur === i ? ' selected' : '') + '>' + esc(String(h).slice(0, 30) || 'column ' + (i + 1)) + '</option>'; }).join('') + '</select></label>';
            }).join('') + '</div>' +
                (parsed.warnings.length ? '<div class="bk-warn">' + parsed.warnings.map(esc).join('<br>') + '</div>' : '') +
                (parsed.rows.length ? '<div class="sx-scroll bk-pt"><table class="sx-rt"><thead><tr><th>Stock</th><th>ISIN</th><th class="r">Shares</th><th class="r">Avg cost</th><th class="r">Price</th></tr></thead><tbody>' +
                    parsed.rows.slice(0, 40).map(function (r) { return '<tr><td><b>' + esc(r.code || '') + '</b> <span class="muted">' + esc(r.name || '') + '</span></td><td class="muted">' + esc(r.isin || '') + '</td><td class="r">' + num(r.qty, 0) + '</td><td class="r">' + num(r.avg) + '</td><td class="r">' + num(r.ltp) + '</td></tr>'; }).join('') +
                    '</tbody></table></div><p class="muted">' + parsed.rows.length + (parsed.rows.length === 1 ? ' holding · ' : ' holdings · ') + esc(fname) + (parsed.skipped ? ' · ' + parsed.skipped + (parsed.skipped === 1 ? ' row' : ' rows') + ' without a quantity left out' : '') + (parsed.rows.length > 40 ? ' · the first 40 shown' : '') + '</p>' : '');
            each(box, '[data-role]', function (s) { s.onchange = function () { map = {}; each(box, '[data-role]', function (x) { map[x.getAttribute('data-role')] = x.value === '' ? -1 : +x.value; }); preview(); }; });
        }
    }

    // ─────────────── a plan from your holdings ───────────────
    function planDialog(a) {
        var h = hold(a.id); if (!h) return;
        var rows = h.rows.map(function (r) { return Object.assign({ cand: r.sym && API.candOf(r.sym) }, r); }).sort(function (x, y) { return (y.value || 0) - (x.value || 0); });
        var tick = {}; rows.forEach(function (r) { if (r.cand) tick[r.sym] = true; });
        var nf = rows.filter(function (r) { return !r.cand && r.sym; });
        C.modal({
            title: 'A plan from your ' + a.label + ' holdings', wide: true,
            html: '<p class="muted">Your stocks become a plan: the money is what they are worth today, each stock keeps its share of it (you can change the shares on the plan), and the planner adds the futures, the chance of your goal, stops and targets, and the calls. <b>Save &amp; track</b> then records them as bought at your average cost.</p>' +
                '<div class="sx-scroll bk-pdt"><table class="sx-rt"><thead><tr><th></th><th>Stock</th><th class="r">Shares</th><th class="r">Value</th><th class="r">Share</th><th>Call today</th></tr></thead><tbody class="bk-pdb"></tbody></table></div>' +
                (nf.length ? '<div class="bk-follow"><i class="fas fa-binoculars"></i><span>' + nf.length + ' of them ' + (nf.length === 1 ? 'is' : 'are') + ' not followed by the planner yet (' + esc(nf.slice(0, 6).map(function (r) { return r.code; }).join(', ')) + (nf.length > 6 ? ' …' : '') + ') — follow them to plan with them too.</span><button class="btn sm btn-primary bk-fol2">Follow ' + nf.length + '</button></div>' : '') +
                '<div class="pl-setg bk-pg"><label>Profit you want<input class="pl-in bk-pt2" placeholder="e.g. 3 lakh or 30%"></label><label>In<select class="pl-in bk-py">' + [1, 2, 3, 5, 7, 10].map(function (y) { return '<option value="' + y + '"' + (y === 3 ? ' selected' : '') + '>' + y + ' year' + (y === 1 ? '' : 's') + '</option>'; }).join('') + '</select></label>' +
                '<label>Risk<select class="pl-in bk-pr"><option value="careful">Careful</option><option value="balanced" selected>Balanced</option><option value="bold">Bold</option></select></label></div><p class="muted bk-psum"></p>',
            onOpen: function (back) {
                function draw() {
                    var tv = rows.reduce(function (s, r) { return s + (tick[r.sym] ? r.value || 0 : 0); }, 0);
                    back.querySelector('.bk-pdb').innerHTML = rows.map(function (r) {
                        var ok = !!r.cand;
                        return '<tr class="' + (ok ? '' : 'pl-rno') + '"><td>' + (ok ? '<input type="checkbox" data-pt="' + esc(r.sym) + '"' + (tick[r.sym] ? ' checked' : '') + '>' : '') + '</td><td><b>' + esc(r.code || r.bcode) + '</b> <span class="muted">' + esc(r.name || (r.cand ? r.cand.n : '')) + '</span></td>' +
                            '<td class="r">' + num(r.qty, 0) + '</td><td class="r">' + esc(inr(r.value || 0)) + '</td><td class="r">' + (tick[r.sym] && tv ? pct((r.value || 0) / tv, 1) : '—') + '</td><td>' + (ok ? '<span class="sx-call c' + r.cand.call.tone + ' sm">' + esc(r.cand.call.n) + '</span>' : '<span class="muted">' + (r.sym ? 'not followed' : 'not matched') + '</span>') + '</td></tr>';
                    }).join('');
                    var n = Object.keys(tick).filter(function (k) { return tick[k]; }).length;
                    back.querySelector('.bk-psum').textContent = n + ' stock' + (n === 1 ? '' : 's') + ' worth ' + inr(tv) + ' — the plan starts with this money.';
                    var pt = back.querySelector('.bk-pt2'); if (!pt.value) pt.placeholder = 'e.g. ' + inr(Math.round(tv * 0.12 * +back.querySelector('.bk-py').value / 1000) * 1000, true).replace('₹', '') + ' (about 12 % a year)';
                    each(back, '[data-pt]', function (c) { c.onchange = function () { tick[c.getAttribute('data-pt')] = c.checked; draw(); }; });
                }
                draw();
                back.querySelector('.bk-py').onchange = draw;
                var f2 = back.querySelector('.bk-fol2'); if (f2) f2.onclick = function () { follow(nf.map(function (r) { return r.sym; }), f2).then(function () { setTimeout(function () { rows.forEach(function (r) { r.cand = r.sym && API.candOf(r.sym); if (r.cand && tick[r.sym] == null) tick[r.sym] = true; }); draw(); }, 1500); }); };
            },
            buttons: [{ label: 'Cancel' }, {
                label: '<i class="fas fa-wand-magic-sparkles"></i> Make the plan', kind: 'primary', click: function (close, back) {
                    var sel = rows.filter(function (r) { return tick[r.sym] && r.cand; });
                    if (!sel.length) { C.toast('Tick at least one stock the planner follows', 'err'); return false; }
                    var tv = sel.reduce(function (s, r) { return s + (r.value || 0); }, 0), w = {}, pre = {};
                    sel.forEach(function (r) { w[r.sym] = (r.value || 0) / tv; pre[r.sym] = { qty: r.qty, price: r.avg != null ? r.avg : r.ltp }; });
                    var years = +back.querySelector('.bk-py').value, tIn = back.querySelector('.bk-pt2').value.trim();
                    var target = tIn ? ISPE.parseTarget(tIn, tv) : Math.round(tv * (Math.pow(1.12, years) - 1) / 1000) * 1000;
                    if (!(target > 0)) { C.toast('The profit wanted is not an amount — e.g. 3 lakh or 30%', 'err'); return false; }
                    API.fromHoldings({ acct: { id: a.id, broker: a.broker, label: a.label }, syms: sel.map(function (r) { return r.sym; }), weights: w, amount: tv, target: target, years: years, risk: back.querySelector('.bk-pr').value, pre: pre });
                }
            }]
        });
    }

    // ─────────────── a plan's account, in the plan ───────────────
    function trackerPanel(box, pl, t) {
        if (!box) return;
        var ln = pl.p.acct, a = ln && acct(ln.id), p = pl.p;
        if (!ln || !a) {
            box.innerHTML = '<div class="bk-tp none"><i class="fas fa-building-columns"></i><span>' + (ln ? esc(ln.label || 'The linked account') + ' was removed.' : 'No trading account linked.') + ' Link one to compare this plan with your real holdings' + (p.trades ? '' : ' and fill in "I bought them" from it') + '.</span>' +
                '<button class="btn sm" data-acct="' + esc(pl.id) + '"><i class="fas fa-link"></i> Link an account</button></div>';
            wireChips(box, function () { return pl; });
            return;
        }
        var st = state(a), h = hold(a.id), r = recOf(pl, a), busy = !!ST.busy[a.id];
        var head = '<div class="bk-tph">' + logo(a.def) + '<div><b>' + esc(a.label) + '</b><small>' + esc(who(a) || a.def.api) + '</small></div><span class="bk-st k-' + st.k + '"><span class="bk-dot k-' + st.k + '"></span>' + esc(st.text) + '</span>' +
            '<span class="muted">' + (h ? (a.how === 'file' ? 'imported ' : 'read ') + esc(ago(h.at)) : '') + '</span><span class="sp"></span>' +
            (a.how === 'file' ? '<button class="btn sm" data-tk="file"><i class="fas fa-file-import"></i> New file</button>' : st.k === 'off' ? '<button class="btn sm btn-primary" data-tk="signin"><i class="fas fa-right-to-bracket"></i> Sign in</button>' : '<button class="btn sm" data-tk="read"' + (busy ? ' disabled' : '') + '><i class="fas ' + (busy ? 'fa-circle-notch fa-spin' : 'fa-rotate') + '"></i> Read now</button>') +
            '<button class="btn sm" data-acct="' + esc(pl.id) + '" title="Link another account"><i class="fas fa-link"></i></button></div>';
        var bodyH = '';
        if (!h) bodyH = '<p class="muted">' + (a.how === 'file' ? 'Import the holdings file to compare.' : st.k === 'off' ? 'Sign in to read the account.' : 'Not read yet.') + '</p>';
        else if (r.kind === 'real') {
            var rec = r.rec, diff = rec.rows.filter(function (x) { return x.st === 'more' || x.st === 'less' || x.st === 'missing'; });
            bodyH = '<div class="bk-tps t' + r.tone + '"><i class="fas ' + (diff.length ? 'fa-code-compare' : 'fa-circle-check') + '"></i> ' + (diff.length ? '<b>' + diff.length + ' stock' + (diff.length === 1 ? '' : 's') + '</b> differ' + (diff.length === 1 ? 's' : '') + ' between the plan and your account.' : 'The plan matches your account: every stock has the same number of shares.') + '</div>' +
                '<div class="sx-scroll"><table class="sx-rt bk-rtbl"><thead><tr><th>Stock</th><th class="r">Plan</th><th class="r">Account</th><th class="r">Difference</th><th class="r">Avg cost plan / account</th><th></th></tr></thead><tbody>' +
                rec.rows.filter(function (x) { return x.st !== 'none'; }).map(function (x) {
                    var m = API.metaOf(p, x.sym);
                    return '<tr class="st-' + x.st + '"><td><b>' + esc(m.n) + '</b> <span class="muted">' + esc(x.code) + '</span></td><td class="r">' + x.planQty + '</td><td class="r">' + x.brkQty + '</td><td class="r ' + (x.diff > 0 ? 'up' : x.diff < 0 ? 'down' : '') + '">' + (x.diff > 0 ? '+' : '') + x.diff + '</td>' +
                        '<td class="r">' + num(x.planAvg) + ' / ' + num(x.brkAvg) + '</td><td><span class="bk-rs st-' + x.st + '">' + esc({ same: 'same', more: 'account has more', less: 'account has fewer', missing: 'not in the account' }[x.st]) + '</span></td></tr>';
                }).join('') + '</tbody></table></div>' +
                (rec.extra.length ? '<p class="muted">Also in the account, not in this plan: ' + esc(rec.extra.slice(0, 12).map(function (e) { return e.code || e.bcode; }).join(', ')) + (rec.extra.length > 12 ? ' …' : '') + '.</p>' : '') +
                (diff.length && pl.status === 'ACTIVE' ? '<div class="bk-tpa"><button class="btn sm btn-primary" data-tk="rec"><i class="fas fa-file-pen"></i> Record the differences in the plan</button><span class="muted">Trades you made outside the planner — the plan follows the account. The price of shares bought since is read from the change in the average cost.</span></div>' : '');
        } else if (r.kind === 'planned') {
            var by = {}; h.rows.forEach(function (x) { if (x.sym) by[x.sym] = x; });
            var found = (p.holdings || []).filter(function (x) { return by[x.sym]; });
            bodyH = '<div class="bk-tps t0"><i class="fas fa-circle-info"></i> Your account holds <b>' + found.length + ' of the ' + (p.holdings || []).length + '</b> planned stocks.</div>' +
                '<div class="bk-tpa">' + (found.length ? '<button class="btn sm btn-primary" data-tk="buyfrom"><i class="fas fa-indian-rupee-sign"></i> I bought them — fill in from my account</button>' : '') +
                (canSend(pl) ? '<button class="btn sm" data-tk="send"><i class="fas fa-paper-plane"></i> ' + esc(sendLabel(pl, true)) + '</button>' : '') +
                '<span class="muted">' + (found.length ? 'Your shares and average cost go into the buy (correct anything that differs); the plan is then locked.' : 'Buy the plan at your broker, read the account, then fill in the buy from it.') + '</span></div>';
        } else {
            bodyH = '<div class="bk-tps t0"><i class="fas fa-flask"></i> Paper trading — the account is shown for reference (it holds ' + r.held + ' of the ' + r.of + ' stocks). Paper trades are never sent to a broker.</div>';
        }
        box.innerHTML = '<div class="bk-tp">' + head + bodyH + '</div>';
        wireChips(box, function () { return pl; });
        each(box, '[data-tk]', function (b) {
            b.onclick = function () {
                var k = b.getAttribute('data-tk');
                if (k === 'read') read(a);
                else if (k === 'signin') signIn(a);
                else if (k === 'file') fileDialog(a.def, a);
                else if (k === 'rec') reconcileDialog(pl, a);
                else if (k === 'buyfrom') {
                    var pre = {}; h.rows.forEach(function (x) { if (x.sym) pre[x.sym] = { qty: x.qty, price: x.avg != null ? x.avg : x.ltp }; });
                    API.buyFrom(pl, pre);
                } else if (k === 'send') {
                    sendOrders(pl, (p.holdings || []).filter(function (x) { return x.qty > 0; }).map(function (x) { var now = API.priceNow(x.sym); return { sym: x.sym, n: x.n, side: 'BUY', qty: x.qty, price: now != null ? now : x.price }; }), 'The plan\'s buy list');
                }
            };
        });
    }
    function reconcileDialog(pl, a) {
        var p = pl.p, h = hold(a.id), rec = B.reconcile(API.bookOf(p).pos, planSyms(pl), h.rows), day = API.today();
        var rows = rec.rows.filter(function (x) { return x.diff !== 0 && x.st !== 'none'; }), tick = {}, at = 'implied';
        rows.forEach(function (x) { tick[x.sym] = true; });
        function trades() { return B.adjustTrades(rec, day, API.priceNow, { at: at === 'today' ? 'today' : null, only: rows.filter(function (x) { return tick[x.sym]; }).map(function (x) { return x.sym; }) }); }
        C.modal({
            title: 'Record what differs — ' + pl.name, wide: true,
            html: '<p class="muted">These trades make the plan\'s book match your ' + esc(a.label) + ' account (read ' + esc(ago(h.at)) + '). Shares the account has more of are recorded as bought, fewer as sold. Change any price before recording.</p>' +
                '<label class="pl-rth">Price of shares bought since <select class="pl-in sm bk-at"><option value="implied">from the change in the average cost</option><option value="today">today\'s price</option></select></label>' +
                '<div class="sx-scroll"><table class="sx-rt pl-btab"><thead><tr><th></th><th>Action</th><th>Stock</th><th class="r">Shares</th><th class="r">Price</th><th class="r">Value</th></tr></thead><tbody class="bk-rb"></tbody></table></div>',
            onOpen: function (back) {
                function draw() {
                    var tr = trades(), by = {}; tr.forEach(function (x) { by[x.sym] = x; });
                    back.querySelector('.bk-rb').innerHTML = rows.map(function (x) {
                        var t = by[x.sym], m = API.metaOf(p, x.sym), side = x.diff > 0 ? 'BUY' : 'SELL';
                        return '<tr><td><input type="checkbox" data-rt="' + esc(x.sym) + '"' + (tick[x.sym] ? ' checked' : '') + '></td><td><span class="pl-side ' + side.toLowerCase() + '">' + (side === 'BUY' ? 'Bought' : 'Sold') + '</span></td><td><b>' + esc(m.n) + '</b></td><td class="r">' + Math.abs(x.diff) + '</td>' +
                            '<td class="r">' + (t ? '<input class="pl-in xs" data-rpx="' + esc(x.sym) + '" type="number" step="0.05" value="' + t.price.toFixed(2) + '">' : '—') + '</td><td class="r">' + (t ? esc(inr(t.qty * t.price, true)) : '') + '</td></tr>';
                    }).join('');
                    each(back, '[data-rt]', function (c) { c.onchange = function () { tick[c.getAttribute('data-rt')] = c.checked; draw(); }; });
                }
                draw();
                back.querySelector('.bk-at').onchange = function () { at = this.value; draw(); };
            },
            buttons: [{ label: 'Cancel' }, {
                label: '<i class="fas fa-file-pen"></i> Record these trades', kind: 'primary', click: function (close, back) {
                    var tr = trades().map(function (x) {
                        var inp = back.querySelector('[data-rpx="' + x.sym + '"]'), pr = inp ? +inp.value : x.price, m = API.metaOf(p, x.sym);
                        pr = pr > 0 ? pr : x.price;
                        return Object.assign({}, x, { n: m.n, k: m.k, price: pr, cost: Math.round(x.qty * pr * API.costPct()) / 100 });
                    });
                    if (!tr.length) { C.toast('Nothing ticked', 'err'); return false; }
                    API.addTrades(pl, tr, tr.length + ' trade' + (tr.length === 1 ? '' : 's') + ' recorded from ' + a.label);
                }
            }]
        });
    }

    // ─────────────── orders: a Kite basket or a list for your broker ───────────────
    function linked(pl) { return pl && pl.p && pl.p.acct ? acct(pl.p.acct.id) : null; }
    function canSend(pl) { return !!linked(pl); }
    function sendLabel(pl, plan) { var a = linked(pl); return a && a.broker === 'zerodha' ? (plan ? 'Buy it in Kite' : 'Send to Kite') : 'Copy the orders for ' + (a ? a.def.n : 'your broker'); }
    /** orders [{sym, n, side, qty, price}] → Kite basket (you check and place them in Kite) or a list to copy. */
    function sendOrders(pl, orders, title) {
        var a = linked(pl); if (!a) return;
        var kite = a.broker === 'zerodha', type = 'LIMIT';
        orders = orders.filter(function (o) { return o.qty > 0; });
        function olist() { return orders.map(function (o) { return { sym: o.sym, code: String(o.sym).replace(/\.(NS|BO)$/, ''), side: o.side, qty: o.qty, price: type === 'MARKET' ? 0 : o.price }; }); }
        C.modal({
            title: title + ' — ' + (kite ? 'to Kite' : a.def.n), wide: true,
            html: '<p class="muted">' + (kite ? 'Kite opens in a window of this app with these orders in a basket. <b>Nothing is placed until you check each one and place it in Kite.</b> Delivery (CNC) on NSE.'
                : esc(a.def.n) + ' has no basket the app can fill: copy the list (or save it) and place the orders in ' + esc(a.def.n) + '.') + '</p>' +
                '<label class="pl-rth">Orders <select class="pl-in sm bk-ot"><option value="LIMIT">at a limit — the prices below</option><option value="MARKET">at the market price</option></select></label>' +
                '<div class="sx-scroll"><table class="sx-rt pl-btab"><thead><tr><th>Action</th><th>Stock</th><th class="r">Shares</th><th class="r">Limit price</th><th class="r">Value</th></tr></thead><tbody>' +
                orders.map(function (o, k) {
                    return '<tr><td><span class="pl-side ' + o.side.toLowerCase() + '">' + (o.side === 'BUY' ? 'Buy' : 'Sell') + '</span></td><td><b>' + esc(String(o.sym).replace(/\.(NS|BO)$/, '')) + '</b> <span class="muted">' + esc(o.n || '') + '</span></td><td class="r">' + o.qty + '</td>' +
                        '<td class="r"><input class="pl-in xs" data-op="' + k + '" type="number" step="0.05" value="' + (o.price || 0).toFixed(2) + '"></td><td class="r">' + esc(inr(o.qty * (o.price || 0), true)) + '</td></tr>';
                }).join('') + '</tbody></table></div>' +
                '<p class="muted"><i class="fas fa-rotate"></i> After the orders are filled: <b>Read now</b> on the account, then <b>Record the differences in the plan</b> — the plan gets your real prices.</p>',
            onOpen: function (back) {
                back.querySelector('.bk-ot').onchange = function () { type = this.value; each(back, '[data-op]', function (x) { x.disabled = type === 'MARKET'; }); };
                each(back, '[data-op]', function (x) { x.oninput = function () { var v = +x.value; if (v > 0) orders[+x.getAttribute('data-op')].price = v; }; });
            },
            buttons: [{ label: 'Cancel' }, {
                label: '<i class="fas fa-copy"></i> Copy the list', click: function () { C.copy('Action\tStock\tExchange\tShares\tPrice\tProduct\n' + B.orderText(olist())); return false; }
            }].concat(kite ? [{
                label: '<i class="fas fa-paper-plane"></i> Open in Kite', kind: 'primary', click: function () {
                    if (!hostOk()) { C.toast(ST.why, 'err'); return false; }
                    C.host({ action: 'brokerBasket', id: a.id, appUser: C.user(), orders: olist().map(function (o) { return { code: o.code, side: o.side, qty: o.qty, price: o.price, type: type }; }) }, 20000).then(function (r) {
                        if (!r || !r.ok) throw new Error((r && r.error) || 'Kite did not open');
                        C.toast(r.n + ' orders are in Kite — check and place them there', 'ok');
                    }).then(null, function (e) { C.toast(e.message, 'err'); });
                }
            }] : [{ label: '<i class="fas fa-arrow-up-right-from-square"></i> Open ' + esc(a.def.n), kind: 'primary', click: function () { C.copy('Action\tStock\tExchange\tShares\tPrice\tProduct\n' + B.orderText(olist())); if (WEB[a.broker]) C.open(WEB[a.broker]); } }])
        });
    }

    function logDialog() {
        var p = hostOk() ? C.host({ action: 'brokerLog' }, 10000) : Promise.resolve({ calls: [] });
        p.then(function (d) {
            var calls = d && d.calls || [];
            C.modal({
                title: 'Calls to your brokers', wide: true,
                html: '<p class="muted">The last calls this PC made to a broker (newest first). No key, secret, session or answer is kept here — only what was asked and how it went.</p>' +
                    (calls.length ? '<div class="sx-scroll"><table class="sx-rt bk-ltbl"><thead><tr><th>Time</th><th>Account</th><th>What</th><th>Call</th><th class="r">Status</th><th class="r">ms</th><th class="r">Size</th><th>Error</th></tr></thead><tbody>' +
                        calls.map(function (c) { var a = acct(c.id); return '<tr><td>' + esc(c.at) + '</td><td>' + esc(a ? a.label : c.broker) + '</td><td>' + esc(c.what) + '</td><td><code>' + esc(c.method + ' ' + c.host + c.path) + '</code></td><td class="r ' + (c.status >= 400 || !c.status && c.error ? 'down' : '') + '">' + (c.status || '—') + '</td><td class="r">' + c.ms + '</td><td class="r">' + (c.bytes ? Math.round(c.bytes / 1024) + ' KB' : '') + '</td><td class="muted">' + esc(c.error || '') + '</td></tr>'; }).join('') + '</tbody></table></div>'
                        : '<p class="muted">' + (hostOk() ? 'No calls yet.' : esc(ST.why)) + '</p>'),
                buttons: [{ label: 'Close' }]
            });
        });
    }

    return {
        init: init, load: load, list: list, acct: acct, hold: hold, state: state, needsSignIn: needsSignIn, chip: chip, nameOf: nameOf, wireChips: wireChips,
        paint: paint, onPlans: onPlans, trackerPanel: trackerPanel, read: read, readAll: readAll, canSend: canSend, sendLabel: sendLabel, sendOrders: sendOrders,
        linkDialog: linkDialog, addDialog: addDialog, planDialog: planDialog, follow: follow, _ST: ST
    };
})();
