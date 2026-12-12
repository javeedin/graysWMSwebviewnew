/*
 * Internet Search — Buy & sell planner (window.ISPL), the "Buy & sell" tab. Loaded after is-sectors.js.
 * You say how much to invest, the profit you want and by when (e.g. ₹10 lakh, +₹5 lakh in 2 years); the planner:
 *   1. works out what that needs a year (and, with a monthly top-up, solves it exactly);
 *   2. ranks the sectors (growth score, the sector's earnings call, its movement, the season) and puts the money in the
 *      growing ones — or in the sectors / stocks you pick — with the stocks that have buy calls (is-reco-engine.js);
 *   3. weighs them by score and steadiness, tuned for your risk level, capped per stock and per sector;
 *   4. simulates a few thousand futures from the stocks' own monthly moves (is-plan-engine.js) and tells you the chance of
 *      the goal by your date, how long to stay invested, the worst 1 in 20, the falls on the way, tax and costs;
 *   5. lists what to buy (shares at today's prices, how to buy), when to sell (goal, stops, trailing stops, targets,
 *      review dates), what-if variants you can apply with one click, and an AI review with sources;
 *   6. saved plans (DuckDB w2_sx_plans) are tracked: value now against the plan's band, actual path over the fan,
 *      what you bought and sold, sell signals.
 * The prices, sector scores and stock calls are the Sectors tab's (window.ISX / ISXR): this tab mounts it when needed.
 * Information, not investment advice.
 */
var ISPL = (function () {
    'use strict';
    var E = window.ISE, C = window.ISC, X = window.ISXE, P = window.ISPE, R = window.ISRE, esc = E.esc, DB = C.DB;
    var KEY = 'is.plan.v1', DAYMS = 86400000;
    var PAL = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], CASH = '#cbd5e1';
    var BAND = '#257de0', MED = '#1d4ed8', GOAL = '#008a17', ACT = '#f47230';
    var S = load(), el = null, ensure = null, DATA = null, RES = null, VAR = null, varRun = 0, SAVED = [], savedLoaded = false, OPEN = null, view = 'plan', dataTimer = null;

    function load() {
        var d = {
            amount: '10 lakh', target: '5 lakh', years: 2, monthly: '', risk: 'balanced', market: 'normal', mode: 'auto', sectors: [], stocks: [], exclude: [],
            maxStocks: '', cash: '', entry: 'now', afterTax: false, conf: 0.6, paths: 3000, ran: false,
            tax: { stcg: 20, ltcg: 12.5, exempt: 125000, cost: 0.15, cashRate: 6.5 }
        };
        try { var o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o) { Object.assign(d, o); d.tax = Object.assign({ stcg: 20, ltcg: 12.5, exempt: 125000, cost: 0.15, cashRate: 6.5 }, o.tax || {}); } } catch (e) { /* defaults */ }
        return d;
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* full */ } }
    function taxSet() { return { stcg: S.tax.stcg / 100, ltcg: S.tax.ltcg / 100, exempt: +S.tax.exempt || 0, cost: S.tax.cost / 100, cashRate: S.tax.cashRate / 100 }; }
    function each(box, sel, fn) { if (box) Array.prototype.forEach.call(box.querySelectorAll(sel), fn); }
    function json(s, d) { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }
    function inr(v, full) { return P.inr(v, full); }
    function pct(v, d) { return P.pct(v, d); }
    function code(sym) { return String(sym).replace(/\.(NS|BO)$/, ''); }
    function callChip(c) { return c ? '<span class="sx-call c' + c.tone + ' sm" title="' + esc(c.why || '') + '">' + esc(c.n) + '</span>' : ''; }
    function today() { return DATA && DATA.cal ? DATA.cal.days[DATA.cal.days.length - 1] : X.dayOf(Date.now()); }
    function monthDate(day, m) { var d = new Date(day * DAYMS); d.setUTCMonth(d.getUTCMonth() + Math.round(m)); return d.toLocaleDateString([], { month: 'short', year: 'numeric', timeZone: 'UTC' }); }
    function dayDate(day) { return new Date(day * DAYMS).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); }

    // ─────────────── the data: the Sectors tab's prices, scores and calls ───────────────
    function data() {
        if (!window.ISX || !ISX.mounted || !ISX.mounted()) return null;
        var st = ISX.state(), cal = st.CAL;
        if (!cal) return { ready: false, busy: st.busy };
        var rs = ISXR.state(), key = st.lastAt + '|' + cal.days.length + '|' + rs.F.ver + '|' + (st.S.custom || []).length;
        if (DATA && DATA.key === key) return DATA;
        var cands = [], secs = [], seen = {};
        ISX.sectors().forEach(function (sec) {
            var g = ISXR.recosOf(sec.k), r = st.RES[sec.k];
            if (!g || !r || !r.A) return;
            var items = g.items.filter(function (x) { return x.rec && x.tm; });
            secs.push({ k: sec.k, n: sec.n, short: sec.short, score: r.A.score, outlook: r.A.outlook, call: g.call ? g.call.score : null, callN: g.call ? g.call.n : '', dir: g.sctx.secDir, quad: g.sctx.quad,
                season: g.sctx.season ? g.sctx.season.tone : null, seasonText: g.sctx.season ? g.sctx.season.text : '', buys: items.filter(function (x) { return x.rec.call.tone > 0; }).length, n2: items.length });
            var M = r.A.M || [];
            items.forEach(function (x) {
                if (seen[x.sym]) return;
                var mm = M.filter(function (m) { return m.s === x.sym; })[0];
                if (!mm) return;
                seen[x.sym] = 1;
                cands.push({ sym: x.sym, n: x.n, k: sec.k, sn: sec.n, score: x.rec.score, tone: x.rec.call.tone, call: x.rec.call, conf: x.rec.conf.k, price: x.tm.price, plan: x.rec.plan, c: mm.c, secScore: r.A.score, x: x, hasF: !!x.fm });
            });
        });
        cands.forEach(function (c) {
            var al = P.alignReturns([c.c], cal.bench), s = P.stats(al.lr[0], al.rb);
            c.vol = s ? s.vol : null; c.beta = s ? s.beta : null; c.cagrHist = s ? s.cagr : null; c.maxDD = s ? s.maxDD : null; c.proxied = al.proxied[0];
        });
        DATA = { key: key, ready: true, cal: cal, cands: cands, secs: secs, busy: st.busy, H: st.H, lastAt: st.lastAt, fundN: cands.filter(function (c) { return c.hasF; }).length };
        return DATA;
    }
    function candOf(sym) { var D = data(); return D && D.ready ? D.cands.filter(function (c) { return c.sym === sym; })[0] : null; }
    function secInfo(k) { var D = data(); return D && D.ready ? D.secs.filter(function (s) { return s.k === k; })[0] : null; }

    // ─────────────── the inputs ───────────────
    function inputs() {
        var amount = P.parseAmount(S.amount), target = P.parseTarget(S.target, amount), years = +S.years, monthly = S.monthly ? P.parseAmount(S.monthly) : 0;
        var err = '';
        if (!(amount >= 10000)) err = 'Enter how much to invest — e.g. 10 lakh, 2.5 L, 1 cr, 5,00,000 (at least ₹10,000)';
        else if (!(target > 0)) err = 'Enter the profit you want — e.g. 5 lakh, or 50%';
        else if (!(years >= 0.5 && years <= 15)) err = 'Choose how long — between 6 months and 15 years';
        else if (S.monthly && monthly == null) err = 'The monthly top-up is not an amount — e.g. 10k, 25,000';
        var mx = S.maxStocks ? Math.round(+S.maxStocks) : null, cash = S.cash !== '' && S.cash != null ? +S.cash / 100 : null;
        return { err: err, inp: { amount: amount, target: target, years: years, monthly: monthly || 0, risk: S.risk, market: S.market, mode: S.mode, sectors: S.sectors.slice(), stocks: S.stocks.slice(), exclude: S.exclude.slice(),
            maxStocks: mx >= 1 && mx <= 30 ? mx : null, cash: cash != null && cash >= 0 && cash <= 0.5 ? cash : null, entry: S.entry, afterTax: !!S.afterTax } };
    }
    function sigOf(inp) { return [inp.amount, inp.target, inp.years, inp.monthly, inp.risk, inp.market, inp.mode, inp.sectors.join(','), inp.stocks.join(','), inp.exclude.join(','), inp.maxStocks, inp.cash, inp.afterTax ? 1 : 0, inp.shock ? 1 : 0].join('|'); }

    // ─────────────── the plan ───────────────
    function build(inp, o) {
        o = o || {};
        var D = data();
        if (!D || !D.ready) throw new Error('The sector prices are still being read — the plan is made as soon as they are in.');
        var need = P.needed({ amount: inp.amount, target: inp.target, years: inp.years, monthly: inp.monthly });
        var ranked = P.rankSectors(D.secs, inp.risk);
        var pk = P.pickStocks(D.cands, ranked, { risk: inp.risk, mode: inp.mode, sectors: inp.sectors, stocks: inp.stocks, exclude: inp.exclude, maxStocks: inp.maxStocks });
        if (!pk.picks.length) return { empty: true, inp: inp, need: need, ranked: ranked, pk: pk };
        var mkt = P.MARKET[inp.market] || P.MARKET.normal;
        var picks = pk.picks.map(function (p) {
            var e = P.expReturn({ score: p.score, conf: p.conf, secScore: p.secScore, beta: p.beta, cagrHist: p.cagrHist }, { market: mkt.r, rf: S.tax.cashRate / 100 });
            return Object.assign({}, p, { mu: e.mu, muParts: e.parts, betaUsed: e.beta });
        });
        var al = P.alignReturns(picks.map(function (p) { return p.c; }), D.cal.bench), cv = P.covariance(al.lr);
        var alloc = P.allocate(picks, cv.cov, { risk: inp.risk, cash: inp.cash });
        var mu = picks.map(function (p) { return p.mu; }), tax = taxSet();
        var port = P.portfolio(alloc.w, mu, cv.cov, alloc.cash, tax.cashRate);
        var bl = P.blocks(al.lr, mu), M = Math.min(180, Math.max(need.n * 2, need.n + 24));
        var sim = P.simulate({ bl: bl, w: alloc.w, cash: alloc.cash, cashRate: tax.cashRate, amount: inp.amount, monthly: inp.monthly, target: inp.target, months: need.n, maxMonths: M,
            paths: o.paths || S.paths, seed: P.hash(sigOf(inp) + '|' + D.key), tax: tax, afterTax: inp.afterTax,
            shock: inp.shock ? { size: -0.2, months: 3, beta: picks.map(function (p) { return p.betaUsed; }) } : null });
        var res = { inp: inp, need: need, ranked: ranked, pk: pk, picks: picks, alloc: alloc, port: port, sim: sim, rbar: cv.rbar, mkt: mkt, D: D, start: today(), verdict: P.verdict(sim.pHit), at: Date.now(), days: al.L };
        if (!o.light) {
            res.orders = P.orders(inp.amount, picks, alloc.w);
            res.exits = picks.map(function (p) { return P.exitFor(p, need.rate, inp.years, inp.risk); });
            res.schedule = P.buySchedule(inp.entry, today());
            res.taxAt = sim.atH ? P.taxOn(sim.atH.p50 - sim.atH.invested, sim.atH.p50, need.n, tax) : null;
        }
        return res;
    }
    function run(silent) {
        var r = inputs();
        if (r.err) { if (!silent) C.toast(r.err, 'err'); paintOut(); return; }
        var D = data();
        if (!D || !D.ready) { S.ran = true; save(); paintOut(); return; }
        var out = el && el.querySelector('.pl-out');
        if (out && !silent) out.classList.add('pl-busy');
        setTimeout(function () {
            try { RES = build(r.inp); S.ran = true; save(); }
            catch (e) { RES = null; C.toast(e.message, 'err'); }
            if (out) out.classList.remove('pl-busy');
            VAR = null; paintOut();
            if (RES && !RES.empty) whatIfs();
        }, 30);
    }

    // ─────────────── what if … ───────────────
    function whatIfs() {
        var base = RES, id = ++varRun, list = P.variants(base.inp, base.sim);
        VAR = { list: list.map(function (v) { return { v: v, res: null, err: '' }; }), done: 0 };
        paintWhatIf();
        var i = 0;
        function next() {
            if (id !== varRun || i >= VAR.list.length) return;
            var row = VAR.list[i++];
            try { row.res = build(row.v.inp, { light: true, paths: 1200 }); } catch (e) { row.err = e.message; }
            VAR.done++;
            paintWhatIf();
            setTimeout(next, 0);
        }
        setTimeout(next, 60);
    }
    function applyVariant(k) {
        var row = VAR && VAR.list.filter(function (x) { return x.v.k === k; })[0];
        if (!row) return;
        var i = row.v.inp;
        if (k === 'shock') { C.toast('A what-if only — the shock is not part of your plan'); return; }
        S.amount = P.inr(i.amount, true).replace('₹', ''); S.target = P.inr(i.target, true).replace('₹', ''); S.years = i.years; S.monthly = i.monthly ? P.inr(i.monthly, true).replace('₹', '') : '';
        S.risk = i.risk; S.market = i.market; save(); syncForm(); run();
        var f = el.querySelector('.pl-out'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // ─────────────── layout ───────────────
    function mountLauncher(host, ensureFn) {
        el = host; ensure = ensureFn;
        el.innerHTML =
            '<div class="pl">' +
            '<div class="mk-top"><div class="mk-title"><i class="fas fa-sack-dollar"></i> Buy &amp; sell planner</div><span class="mk-status pl-status"></span><span class="sp"></span>' +
            '<div class="seg pl-views"><button data-v="plan"><i class="fas fa-wand-magic-sparkles"></i> Plan</button><button data-v="saved"><i class="fas fa-folder-open"></i> My plans <span class="pl-savedn"></span></button></div>' +
            '<button class="btn pl-set" title="Tax rates, selling costs, interest on cash"><i class="fas fa-sliders"></i> Tax &amp; costs</button></div>' +
            '<div class="pl-planview"><div class="pl-grid"><div class="sx-card pl-form"></div><div class="pl-out"></div></div></div>' +
            '<div class="pl-savedview" hidden></div>' +
            '<div class="sx-foot muted"><i class="fas fa-circle-info"></i> The planner uses the Sectors tab\'s prices (NSE closes, Yahoo Finance), growth scores and stock calls. Expected growth is an estimate from the market view you choose, ' +
            'each stock\'s beta, call and sector; the futures are simulated from the stocks\' own monthly moves over the last two years, re-centred on that estimate — the past moves give the size of the swings, not the direction. ' +
            'Tax follows the rates in Tax &amp; costs (check the current law). Information, not investment advice — markets can do worse than any simulation.</div>' +
            '</div>';
        paintForm();
        el.querySelector('.pl-set').onclick = settingsDialog;
        each(el, '.pl-views [data-v]', function (b) { b.onclick = function () { setView(b.getAttribute('data-v')); }; });
        C.wireLinks(el);
        setView(view);
        loadSaved().then(function () { paintSavedN(); if (view === 'saved') paintSaved(); });
        onShow();
    }
    function onShow() {
        if (ensure) ensure();
        paintStatus(); paintHints();
        var D = data();
        if (S.ran && !RES && D && D.ready) run(true);
        else paintOut();
    }
    /** The Sectors tab computed new numbers: repaint the status; make the plan if it was waiting for the prices. */
    function onData() {
        if (!el) return;
        clearTimeout(dataTimer);
        dataTimer = setTimeout(function () {
            paintStatus();
            var D = data();
            if (!D || !D.ready) return;
            paintHints();
            if (S.ran && !RES) run(true);
            else if (RES && !RES.empty && RES.D.key !== D.key) refreshQuietly(D);
            if (view === 'saved') paintSaved();
        }, 700);
    }
    function planSig(r) { return r && !r.empty ? r.picks.map(function (p, k) { return p.sym + ':' + Math.round(r.alloc.w[k] * 200); }).join(',') + '|' + Math.round(r.sim.pHit * 50) : ''; }
    /** New numbers from the Sectors tab: the same plan again → nothing to say; a different one → replaced if it is fresh, else a banner. */
    function refreshQuietly(D) {
        var nr = null;
        try { nr = build(RES.inp); } catch (e) { return; }
        if (planSig(nr) === planSig(RES)) { RES.D = D; return; }
        if (Date.now() - RES.at < 90000) { RES = nr; VAR = null; paintOut(); whatIfs(); return; }
        paintStale();
    }
    function setView(v) {
        view = v;
        each(el, '.pl-views [data-v]', function (b) { b.classList.toggle('on', b.getAttribute('data-v') === v); });
        el.querySelector('.pl-planview').hidden = v !== 'plan';
        el.querySelector('.pl-savedview').hidden = v !== 'saved';
        if (v === 'saved') paintSaved();
    }
    function paintStatus() {
        var s = el && el.querySelector('.pl-status');
        if (!s) return;
        var D = data();
        if (!D) { s.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> starting the sector data…'; return; }
        if (!D.ready) { var st = window.ISX ? ISX.state() : null; s.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> reading the sector prices' + (st && st.busy ? '…' : ' (open inside the WMS app)'); return; }
        s.innerHTML = '<i class="fas fa-calendar-day"></i> closes to ' + esc(dayDate(today())) + ' · ' + D.cands.length + ' stocks with calls in ' + D.secs.length + ' sectors · earnings read for ' + D.fundN +
            (D.busy ? ' · <i class="fas fa-circle-notch fa-spin"></i> updating' : '');
    }
    function paintStale() {
        var b = el.querySelector('.pl-stale');
        if (b) { b.hidden = false; return; }
    }

    // ─────────────── the form ───────────────
    function paintForm() {
        var f = el.querySelector('.pl-form');
        var risk = Object.keys(P.RISK).map(function (k) { return '<button data-risk="' + k + '" title="' + esc(P.RISK[k].why) + '">' + P.RISK[k].n + '</button>'; }).join('');
        var mkt = Object.keys(P.MARKET).map(function (k) { return '<button data-mkt="' + k + '" title="Nifty ' + pct(P.MARKET[k].r, 0) + ' a year over your period">' + P.MARKET[k].n + ' ' + Math.round(P.MARKET[k].r * 100) + '%</button>'; }).join('');
        f.innerHTML =
            '<div class="pl-fh"><b><i class="fas fa-bullseye"></i> Your goal</b></div>' +
            '<label class="pl-l">Invest<input class="pl-in" data-f="amount" placeholder="10 lakh" autocomplete="off"><small class="pl-hint" data-h="amount"></small></label>' +
            '<label class="pl-l">Profit you want<input class="pl-in" data-f="target" placeholder="5 lakh or 50%" autocomplete="off"><small class="pl-hint" data-h="target"></small></label>' +
            '<label class="pl-chk"><input type="checkbox" data-c="afterTax"> the profit is after tax and costs</label>' +
            '<div class="pl-l">In<div class="pl-yrs"><div class="seg pl-yseg">' + [1, 2, 3, 5, 10].map(function (y) { return '<button data-y="' + y + '">' + y + (y === 1 ? ' year' : ' years') + '</button>'; }).join('') + '</div>' +
            '<input class="pl-in sm" data-f="years" type="number" min="0.5" max="15" step="0.5" title="Years"></div></div>' +
            '<label class="pl-l">Add every month <span class="muted">(optional)</span><input class="pl-in" data-f="monthly" placeholder="e.g. 10k" autocomplete="off"><small class="pl-hint" data-h="monthly"></small></label>' +
            '<div class="pl-need"></div>' +
            '<div class="pl-l">Risk<div class="seg pl-risk">' + risk + '</div><small class="pl-hint pl-riskwhy"></small></div>' +
            '<div class="pl-l">Market over your period<div class="seg pl-mkt">' + mkt + '</div><small class="pl-hint">Your view of Nifty a year; the stocks\' expected growth starts from it</small></div>' +
            '<div class="pl-l">Choose from<div class="seg pl-mode"><button data-mode="auto">Growing sectors</button><button data-mode="sectors">Sectors I pick</button><button data-mode="stocks">Stocks I pick</button></div></div>' +
            '<div class="pl-pick"></div>' +
            '<details class="pl-more"><summary>More choices</summary>' +
            '<label class="pl-l">At most how many stocks<input class="pl-in sm" data-f="maxStocks" type="number" min="1" max="30" placeholder="auto"></label>' +
            '<label class="pl-l">Keep in cash (%)<input class="pl-in sm" data-f="cash" type="number" min="0" max="50" step="1" placeholder="auto"></label>' +
            '<div class="pl-l">How to buy<div class="seg pl-entry"><button data-entry="now">All now</button><button data-entry="steps">In 3 steps</button><button data-entry="pullback">On pullbacks</button></div></div>' +
            '<div class="pl-l">"Stay invested" means a chance of<div class="seg pl-conf">' + [0.5, 0.6, 0.75, 0.9].map(function (c) { return '<button data-conf="' + c + '">' + Math.round(c * 100) + '%</button>'; }).join('') + '</div></div>' +
            '<div class="pl-excl"></div></details>' +
            '<button class="btn btn-primary pl-go"><i class="fas fa-wand-magic-sparkles"></i> Invest — make my plan</button>';
        each(f, '.pl-in', function (i) {
            i.oninput = function () { S[i.getAttribute('data-f')] = i.value; save(); paintHints(); };
            i.onkeydown = function (e) { if (e.key === 'Enter') run(); };
        });
        each(f, '[data-c]', function (c) { c.onchange = function () { S[c.getAttribute('data-c')] = c.checked; save(); paintHints(); }; });
        each(f, '.pl-yseg [data-y]', function (b) { b.onclick = function () { S.years = +b.getAttribute('data-y'); save(); syncForm(); }; });
        each(f, '.pl-risk [data-risk]', function (b) { b.onclick = function () { S.risk = b.getAttribute('data-risk'); save(); syncForm(); }; });
        each(f, '.pl-mkt [data-mkt]', function (b) { b.onclick = function () { S.market = b.getAttribute('data-mkt'); save(); syncForm(); }; });
        each(f, '.pl-mode [data-mode]', function (b) { b.onclick = function () { S.mode = b.getAttribute('data-mode'); save(); syncForm(); }; });
        each(f, '.pl-entry [data-entry]', function (b) { b.onclick = function () { S.entry = b.getAttribute('data-entry'); save(); syncForm(); }; });
        each(f, '.pl-conf [data-conf]', function (b) { b.onclick = function () { S.conf = +b.getAttribute('data-conf'); save(); syncForm(); if (RES) paintOut(); }; });
        f.querySelector('.pl-go').onclick = function () { run(); };
        syncForm();
    }
    function syncForm() {
        var f = el.querySelector('.pl-form');
        each(f, '.pl-in', function (i) { var k = i.getAttribute('data-f'); if (document.activeElement !== i) i.value = S[k] == null ? '' : S[k]; });
        each(f, '[data-c]', function (c) { c.checked = !!S[c.getAttribute('data-c')]; });
        each(f, '.pl-yseg [data-y]', function (b) { b.classList.toggle('on', +b.getAttribute('data-y') === +S.years); });
        each(f, '.pl-risk [data-risk]', function (b) { b.classList.toggle('on', b.getAttribute('data-risk') === S.risk); });
        each(f, '.pl-mkt [data-mkt]', function (b) { b.classList.toggle('on', b.getAttribute('data-mkt') === S.market); });
        each(f, '.pl-mode [data-mode]', function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === S.mode); });
        each(f, '.pl-entry [data-entry]', function (b) { b.classList.toggle('on', b.getAttribute('data-entry') === S.entry); });
        each(f, '.pl-conf [data-conf]', function (b) { b.classList.toggle('on', +b.getAttribute('data-conf') === +S.conf); });
        f.querySelector('.pl-riskwhy').textContent = (P.RISK[S.risk] || P.RISK.balanced).why;
        paintPick(); paintExcl(); paintHints();
    }
    function paintHints() {
        var f = el && el.querySelector('.pl-form');
        if (!f) return;
        var a = P.parseAmount(S.amount), t = P.parseTarget(S.target, a), m = S.monthly ? P.parseAmount(S.monthly) : null;
        f.querySelector('[data-h="amount"]').innerHTML = a != null ? esc(inr(a, true)) + (a >= 1e5 ? ' · ' + esc(inr(a)) : '') : S.amount ? '<span class="pl-bad">not an amount — try 10 lakh, 2.5 L, 1 cr</span>' : '';
        f.querySelector('[data-h="target"]').innerHTML = t != null ? esc(inr(t, true)) + (a ? ' · ' + pct(t / a, 0) + ' of what you invest' : '') : S.target ? '<span class="pl-bad">not an amount — try 5 lakh or 50%</span>' : '';
        f.querySelector('[data-h="monthly"]').innerHTML = m != null ? esc(inr(m, true)) + ' a month' : S.monthly ? '<span class="pl-bad">not an amount</span>' : '';
        var box = f.querySelector('.pl-need'), r = inputs();
        if (r.err) { box.innerHTML = ''; return; }
        var n = P.needed(r.inp), D = data(), lvl = n.rate == null ? '' : n.rate <= 0.1 ? 'ok' : n.rate <= 0.16 ? 'mid' : n.rate <= 0.25 ? 'hi' : 'xhi';
        box.innerHTML = '<div class="pl-needv ' + lvl + '"><span>Needs</span><b>' + pct(n.rate, 1) + '</b><span>a year</span></div><div class="pl-needt">' +
            esc(inr(n.invested)) + ' → ' + esc(inr(n.goal)) + ' by ' + esc(monthDate(D && D.ready ? today() : X.dayOf(Date.now()), n.n)) + '. ' +
            ({ ok: 'In line with what the market has usually given.', mid: 'Above the market\'s usual pace — stock picking has to help.', hi: 'Well above the market\'s usual pace — a stretch.', xhi: 'Far above what markets usually give — very unlikely without big risks.' }[lvl] || '') +
            ' <span class="pl-reality"></span></div>';
        reality(n.rate, r.inp.years);
    }
    var REAL = { years: null, rc: null, loading: null };
    /** How often Nifty itself grew this fast over the same length of time (its long history, kept on this PC). */
    function reality(rate, years) {
        var span = el && el.querySelector('.pl-reality');
        if (!span || rate == null) return;
        var yr = Math.max(1, Math.round(years));
        if (REAL.years === yr && REAL.rc) {
            var sh = REAL.rc.share(rate);
            span.innerHTML = REAL.rc.n ? '<i class="fas fa-landmark"></i> Nifty grew ' + pct(rate, 0) + '+ a year in <b>' + Math.round(sh * 100) + '%</b> of all ' + yr + '-year periods since ' + REAL.from + ' (typical ' + pct(REAL.rc.p50, 0) + ')' : '';
            return;
        }
        if (REAL.loading || !window.ISXS || !ISXS.benchLong || !(window.ISX && ISX.mounted && ISX.mounted())) return;
        REAL.loading = ISXS.benchLong(Math.max(10, yr + 6)).then(function (s) {
            REAL.loading = null;
            if (!s || !s.d || s.d.length < 300) return;
            REAL.rc = P.rollingCagr(s.d, s.c, yr); REAL.years = yr; REAL.from = new Date(s.d[0] * DAYMS).getUTCFullYear();
            paintHints();
            if (RES) paintHero();
        }, function () { REAL.loading = null; });
    }
    function paintPick() {
        var box = el.querySelector('.pl-pick'), D = data();
        if (S.mode === 'auto') { box.innerHTML = '<small class="pl-hint"><i class="fas fa-seedling"></i> The planner chooses the growing sectors and the stocks with buy calls in them.</small>'; return; }
        if (!D || !D.ready) { box.innerHTML = '<small class="pl-hint">The list appears when the sector prices are in.</small>'; return; }
        if (S.mode === 'sectors') {
            var ranked = P.rankSectors(D.secs, S.risk);
            box.innerHTML = '<div class="pl-chips">' + ranked.map(function (s) {
                var on = S.sectors.indexOf(s.k) >= 0, col = s.strength == null ? '#94a3b8' : s.strength >= 62 ? '#047857' : s.strength >= 50 ? '#0f766e' : s.strength >= 40 ? '#b45309' : '#b91c1c';
                return '<button class="pl-chip' + (on ? ' on' : '') + '" data-sec="' + esc(s.k) + '" title="' + esc(s.why.map(function (w) { return w.t; }).join(' · ')) + '"><i style="background:' + col + '"></i>' + esc(s.n) + ' <small>' + (s.strength == null ? '—' : s.strength) + '</small></button>';
            }).join('') + '</div><small class="pl-hint">' + (S.sectors.length ? S.sectors.length + ' picked' : 'Tick the sectors — the number is how strong it is now (growth, earnings, movement, season)') + '</small>';
            each(box, '[data-sec]', function (b) { b.onclick = function () { var k = b.getAttribute('data-sec'), i = S.sectors.indexOf(k); if (i >= 0) S.sectors.splice(i, 1); else S.sectors.push(k); save(); paintPick(); }; });
            return;
        }
        box.innerHTML = '<div class="pl-ssearch"><input class="pl-in pl-sq" placeholder="Find a stock — name, code or sector" autocomplete="off"><div class="pl-sugg" hidden></div></div>' +
            '<div class="pl-chips">' + S.stocks.map(function (s) { var c = candOf(s); return '<span class="pl-chip on">' + esc(c ? c.n : code(s)) + (c ? ' ' + callChip(c.call) : '') + ' <a href="#" data-rm="' + esc(s) + '" title="Remove">✕</a></span>'; }).join('') + '</div>' +
            '<small class="pl-hint">' + (S.stocks.length ? S.stocks.length + ' picked — the planner decides how much in each' : 'Pick the stocks; the planner sizes them and simulates the plan') + '</small>';
        var q = box.querySelector('.pl-sq'), sg = box.querySelector('.pl-sugg');
        q.oninput = function () {
            var t = q.value.trim().toLowerCase();
            if (!t) { sg.hidden = true; return; }
            var hits = D.cands.filter(function (c) { return S.stocks.indexOf(c.sym) < 0 && (c.n.toLowerCase().indexOf(t) >= 0 || code(c.sym).toLowerCase().indexOf(t) >= 0 || c.sn.toLowerCase().indexOf(t) >= 0); })
                .sort(function (a, b) { return b.score - a.score; }).slice(0, 8);
            sg.hidden = !hits.length;
            sg.innerHTML = hits.map(function (c) { return '<div data-add="' + esc(c.sym) + '"><b>' + esc(c.n) + '</b> <span class="muted">' + esc(code(c.sym)) + ' · ' + esc(c.sn) + '</span><span class="sp"></span>' + callChip(c.call) + '<small>' + c.score + '</small></div>'; }).join('');
            each(sg, '[data-add]', function (d) { d.onmousedown = function (e) { e.preventDefault(); S.stocks.push(d.getAttribute('data-add')); save(); paintPick(); var nq = el.querySelector('.pl-sq'); if (nq) nq.focus(); }; });
        };
        q.onblur = function () { setTimeout(function () { sg.hidden = true; }, 150); };
        each(box, '[data-rm]', function (a) { a.onclick = function (e) { e.preventDefault(); S.stocks = S.stocks.filter(function (x) { return x !== a.getAttribute('data-rm'); }); save(); paintPick(); }; });
    }
    function paintExcl() {
        var box = el.querySelector('.pl-excl');
        if (!S.exclude.length) { box.innerHTML = ''; return; }
        box.innerHTML = '<div class="pl-l">Left out by you<div class="pl-chips">' + S.exclude.map(function (s) { var c = candOf(s); return '<span class="pl-chip">' + esc(c ? c.n : code(s)) + ' <a href="#" data-back="' + esc(s) + '" title="Put it back">↩</a></span>'; }).join('') + '</div></div>';
        each(box, '[data-back]', function (a) { a.onclick = function (e) { e.preventDefault(); S.exclude = S.exclude.filter(function (x) { return x !== a.getAttribute('data-back'); }); save(); paintExcl(); run(); }; });
    }
    function settingsDialog() {
        var t = S.tax;
        C.modal({
            title: 'Tax & costs', html: '<div class="pl-setg">' +
                '<label>Short-term gains tax (sold within 12 months) %<input class="pl-in" data-t="stcg" type="number" step="0.5" value="' + t.stcg + '"></label>' +
                '<label>Long-term gains tax (held 12 months or more) %<input class="pl-in" data-t="ltcg" type="number" step="0.5" value="' + t.ltcg + '"></label>' +
                '<label>Long-term gains free of tax each year ₹<input class="pl-in" data-t="exempt" type="number" step="5000" value="' + t.exempt + '"></label>' +
                '<label>Costs per buy or sell (brokerage, STT, charges) %<input class="pl-in" data-t="cost" type="number" step="0.01" value="' + t.cost + '"></label>' +
                '<label>Interest on the cash part a year %<input class="pl-in" data-t="cashRate" type="number" step="0.25" value="' + t.cashRate + '"></label>' +
                '</div><p class="muted">Defaults follow listed Indian shares as of the 2024 budget (STCG 20 %, LTCG 12.5 % above ₹1.25 lakh a year). Rules change — check them before you rely on the numbers. Gains from monthly top-ups bought in the last 12 months are counted as long-term for simplicity.</p>',
            buttons: [{ label: 'Defaults', click: function (close, back) { var d = { stcg: 20, ltcg: 12.5, exempt: 125000, cost: 0.15, cashRate: 6.5 }; each(back, '[data-t]', function (i) { i.value = d[i.getAttribute('data-t')]; }); return false; } },
                { label: 'Cancel' }, { label: 'Save', kind: 'primary', click: function (close, back) { each(back, '[data-t]', function (i) { var v = +i.value; if (isFinite(v) && v >= 0) S.tax[i.getAttribute('data-t')] = v; }); save(); if (RES) run(true); } }]
        });
    }

    // ─────────────── the result ───────────────
    function paintOut() {
        var out = el && el.querySelector('.pl-out');
        if (!out) return;
        var D = data(), r = inputs();
        if (!RES) {
            var wait = S.ran && (!D || !D.ready);
            out.innerHTML = '<div class="sx-card pl-intro">' +
                (wait ? '<div class="pl-wait"><i class="fas fa-circle-notch fa-spin"></i> Reading the sector prices and the stock calls — your plan is made as soon as they are in.</div>' : '') +
                '<h3><i class="fas fa-route"></i> From a goal to a plan you can follow</h3><ol class="pl-steps">' +
                '<li><b>Your goal</b> — how much, the profit you want and by when. It shows at once what that needs a year and how often Nifty itself managed it.</li>' +
                '<li><b>Invest</b> — the money goes to the growing sectors (or the ones you pick) and the stocks with buy calls in them, sized by score and steadiness for your risk level.</li>' +
                '<li><b>The futures</b> — a few thousand simulated futures from the stocks\' own monthly moves: the chance you get there by your date and how long to stay invested.</li>' +
                '<li><b>Buy &amp; sell</b> — what to buy (shares at today\'s prices), when to sell (goal, stops, targets, review dates), what-if changes with one click — then save it and track it.</li></ol>' +
                (r.err ? '<p class="pl-bad">' + esc(r.err) + '</p>' : '') + '</div>';
            return;
        }
        if (RES.empty) {
            out.innerHTML = '<div class="sx-card pl-intro"><h3><i class="fas fa-triangle-exclamation"></i> Nothing to invest in with these choices</h3><ul class="pl-notes">' +
                (RES.pk.notes.length ? RES.pk.notes : ['No stock passed the rules — try Bold risk, pick sectors or stocks yourself, or wait for the calls to load']).map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></div>';
            return;
        }
        out.innerHTML =
            '<div class="pl-stale sx-card" hidden><i class="fas fa-rotate"></i> New prices are in. <button class="btn sm btn-primary pl-upd">Update the plan</button></div>' +
            '<div class="sx-card pl-hero"></div>' +
            '<div class="pl-row2"><div class="sx-card pl-fan"><div class="sx-h"><b>Your money over time</b><span class="muted">' + RES.sim.P.toLocaleString() + ' simulated futures · hover for any month</span></div><div class="pl-fanbox"></div><div class="pl-leg"></div></div>' +
            '<div class="sx-card pl-hitc"><div class="sx-h"><b>When you get there</b></div><div class="pl-hitbox"></div><div class="pl-hitt"></div></div></div>' +
            '<div class="sx-card pl-alloc"></div>' +
            '<div class="pl-row2 b"><div class="sx-card pl-what"></div><div class="sx-card pl-why"></div></div>' +
            '<div class="sx-card pl-sell"></div>' +
            '<div class="pl-aibox"></div>' +
            '<details class="sx-card pl-assume"><summary><b>How these numbers are made</b></summary><div class="pl-assumeb"></div></details>';
        out.querySelector('.pl-upd').onclick = function () { run(); };
        paintHero(); paintFan(); paintHit(); paintAlloc(); paintWhy(); paintWhatIf(); paintSell(); paintAssume();
        if (RES.D.key !== (data() || {}).key) paintStale();
    }
    function ringSvg(p, tone, size) {
        size = size || 112;
        var r = size / 2 - 8, c = 2 * Math.PI * r, col = tone >= 2 ? '#047857' : tone >= 1 ? '#16a34a' : tone >= -1 ? '#d97706' : '#b91c1c';
        return '<svg class="pl-ring" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="Chance ' + Math.round(p * 100) + ' percent">' +
            '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="#e2e8f0" stroke-width="9"/>' +
            '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + col + '" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + (c * p).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' +
            '<text x="50%" y="46%" text-anchor="middle" dominant-baseline="central" font-size="' + Math.round(size * 0.24) + '" font-weight="800" fill="#0f172a">' + Math.round(p * 100) + '%</text>' +
            '<text x="50%" y="68%" text-anchor="middle" dominant-baseline="central" font-size="' + Math.round(size * 0.095) + '" fill="#64748b">chance</text></svg>';
    }
    function holdFor() { return RES.sim.holdFor(+S.conf || 0.6); }
    /** The value the portfolio has to reach on your date: what you put in + the profit (grossed up for tax and costs when the goal is after tax). */
    function goalValue(r) {
        r = r || RES;
        var n = r.need, i = r.inp, t = taxSet();
        if (!i.afterTax) return n.goal;
        var lo = n.goal, hi = n.goal * 3;
        for (var k = 0; k < 60; k++) { var mid = (lo + hi) / 2; if (P.taxOn(mid - n.invested, mid, n.n, t).net >= i.target) hi = mid; else lo = mid; }
        return hi;
    }
    /** Growth a year that turns what you put in (with the top-ups) into `value` by your date. */
    function rateTo(value, r) {
        r = r || RES;
        if (!(value > 0)) return null;
        var n = r.need.n, i = r.inp, lo = -0.95, hi = 20;
        for (var k = 0; k < 120; k++) { var mid = (lo + hi) / 2; if (P.fv(i.amount, i.monthly, mid, n) < value) lo = mid; else hi = mid; }
        return (lo + hi) / 2;
    }
    function paintHero() {
        var box = el.querySelector('.pl-hero');
        if (!box || !RES) return;
        var s = RES.sim, n = RES.need, i = RES.inp, v = RES.verdict, hf = holdFor(), by = monthDate(RES.start, n.n), mh = s.medHit;
        var goalTxt = inr(i.target) + ' profit' + (i.afterTax ? ' after tax' : '');
        var stay = hf ? 'Stay invested about <b>' + P.months(hf) + '</b> (to ' + monthDate(RES.start, hf) + '): by then ' + Math.round((+S.conf || 0.6) * 100) + '% of the futures have reached your goal' + (mh ? '; half get there by ' + P.months(mh) : '') + '.'
            : 'Even in ' + P.months(s.M) + ' fewer than ' + Math.round((+S.conf || 0.6) * 100) + '% of the futures reach the goal — see the what-ifs below.';
        var g50 = rateTo(s.atH.p50), g25 = rateTo(s.atH.p25), g75 = rateTo(s.atH.p75);
        var gap = g50 != null && n.rate != null ? g50 - n.rate : null;
        var real = REAL.rc && REAL.years === Math.max(1, Math.round(i.years)) && REAL.rc.n ? Math.round(REAL.rc.share(n.rate) * 100) : null;
        box.innerHTML = '<div class="pl-hgrid">' + ringSvg(s.pHit, v.tone) +
            '<div class="pl-htxt"><div class="pl-verd v' + v.tone + '">' + esc(v.n) + '</div>' +
            '<div class="pl-head">' + Math.round(s.pHit * 100) + '% chance of ' + esc(goalTxt) + ' by ' + esc(by) + '</div>' +
            '<div class="pl-sub">' + stay + ' ' + esc(v.t.charAt(0).toUpperCase() + v.t.slice(1)) + '.</div>' +
            (s.pAt < s.pHit - 0.05 ? '<div class="pl-sub muted"><i class="fas fa-circle-info"></i> ' + Math.round(s.pHit * 100) + '% touch the goal by then, ' + Math.round(s.pAt * 100) + '% are still above it on the day — selling when it is reached matters.</div>' : '') +
            '</div></div>' +
            '<div class="pl-tiles">' +
            tile('Needs', pct(n.rate, 1), 'a year, every year', gap != null ? (gap >= 0 ? 'ok' : gap > -0.05 ? 'mid' : 'bad') : '') +
            tile('This plan typically grows', pct(g50, 1), 'a year · 1 in 4 below ' + pct(g25, 0) + ', 1 in 4 above ' + pct(g75, 0), '') +
            tile('Stay invested', hf ? P.months(hf) : 'over ' + P.months(s.M), hf ? Math.round((+S.conf || 0.6) * 100) + '% reach the goal by then' : 'the goal is far for this plan', hf && hf <= n.n ? 'ok' : hf ? 'mid' : 'bad') +
            tile('Typical value on ' + by, inr(s.atH.p50), 'invested ' + inr(s.atH.invested) + ' · profit ' + inr(s.atH.profit.p50), '') +
            tile('Worst 1 in 20 on ' + by, inr(s.atH.p5), s.atH.p5 < s.atH.invested ? 'a loss of ' + inr(s.atH.invested - s.atH.p5) : 'still above what you put in', s.atH.p5 < s.atH.invested ? 'bad' : 'ok') +
            tile('Falls on the way', pct(s.dd.med, 0), 'a typical drop from a high · 1 in 10 see ' + pct(s.dd.p10, 0), '') +
            tile('Chance of a loss on ' + by, Math.round(s.pLoss * 100) + '%', 'worth less than you put in', s.pLoss > 0.25 ? 'bad' : s.pLoss > 0.12 ? 'mid' : 'ok') +
            (RES.taxAt ? tile('Tax + costs at the typical result', inr(RES.taxAt.tax + RES.taxAt.cost), RES.need.n >= 12 ? 'long-term gains tax' : 'short-term gains tax', '') : '') +
            '</div>' +
            (real != null ? '<div class="pl-realbar"><i class="fas fa-landmark"></i> Reality check: Nifty grew ' + pct(n.rate, 0) + '+ a year in <b>' + real + '%</b> of all ' + REAL.years + '-year periods since ' + REAL.from + ' (typical ' + pct(REAL.rc.p50, 0) + ', best 1 in 10 ' + pct(REAL.rc.p90, 0) + ').</div>' : '') +
            '<div class="pl-acts"><button class="btn btn-primary pl-save"><i class="fas fa-floppy-disk"></i> Save &amp; track this plan</button>' +
            '<button class="btn pl-ai"><i class="fas fa-wand-magic-sparkles"></i> AI review</button><button class="btn pl-xls"><i class="fas fa-file-excel"></i> Excel</button><button class="btn pl-copy"><i class="fas fa-copy"></i> Copy</button></div>';
        box.querySelector('.pl-save').onclick = savePlanDialog;
        box.querySelector('.pl-ai').onclick = aiReview;
        box.querySelector('.pl-xls').onclick = exportExcel;
        box.querySelector('.pl-copy').onclick = function () { var t = planText(); C.copy(t, E.md(t)); };
    }
    function mShort(m) { if (m == null) return '—'; var y = Math.floor(m / 12), r = Math.round(m - y * 12); if (r === 12) { y++; r = 0; } return (y ? y + ' yr' : '') + (y && r ? ' ' : '') + (r || !y ? r + ' mo' : ''); }
    function tile(l, v, s, tone) { return '<div class="pl-tile ' + (tone || '') + '"><span>' + esc(l) + '</span><b>' + esc(v) + '</b><small>' + esc(s) + '</small></div>'; }

    // ─────────────── charts ───────────────
    /** The fan: 5–95 % and 25–75 % of the futures, the typical path, what you put in, the goal; `actual` [{m, v}] for a saved plan. */
    function drawFan(box, sim, o) {
        if (!box) return;
        var W = Math.max(420, box.clientWidth || 760), Hh = 300, pl = 74, pr = 96, pt = 16, pb = 30, M = sim.M, b = sim.bands;
        var goal = function (m) { return o.amount + (o.monthly || 0) * m + o.target; };
        var hi = Math.max(b.p95[M], goal(M)) * 1.04, lo = Math.min(b.p5.reduce(function (a, v) { return Math.min(a, v); }, Infinity), o.amount) * 0.92;
        (o.actual || []).forEach(function (a) { hi = Math.max(hi, a.v * 1.04); lo = Math.min(lo, a.v * 0.96); });
        var x = function (m) { return pl + (W - pl - pr) * m / M; }, y = function (v) { return pt + (Hh - pt - pb) * (1 - (v - lo) / (hi - lo)); };
        function area(a, z) { var s = 'M' + x(0) + ',' + y(a[0]); for (var m = 1; m <= M; m++) s += 'L' + x(m) + ',' + y(a[m]); for (var k = M; k >= 0; k--) s += 'L' + x(k) + ',' + y(z[k]); return s + 'Z'; }
        function line(f) { var s = ''; for (var m = 0; m <= M; m++) s += (m ? 'L' : 'M') + x(m).toFixed(1) + ',' + y(f(m)).toFixed(1); return s; }
        var ticks = [], step = (hi - lo) / 5;
        var mag = Math.pow(10, Math.floor(Math.log10(step))), nice = [1, 2, 2.5, 5, 10].map(function (k) { return k * mag; }).filter(function (k) { return k >= step; })[0];
        for (var v = Math.ceil(lo / nice) * nice; v <= hi; v += nice) ticks.push(v);
        var mstep = M <= 24 ? 6 : M <= 60 ? 12 : M <= 120 ? 24 : 36, xt = [];
        for (var mm = 0; mm <= M; mm += mstep) xt.push(mm);
        var hf = o.holdFor, H = sim.H;
        var svg = '<svg class="pl-fsvg" width="' + W + '" height="' + Hh + '" role="img" aria-label="Simulated value of the plan month by month">' +
            ticks.map(function (t) { return '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(t) + '" y2="' + y(t) + '" class="gr"/><text x="' + (pl - 6) + '" y="' + y(t) + '" class="ax" text-anchor="end" dominant-baseline="central">' + esc(inr(t)) + '</text>'; }).join('') +
            xt.map(function (m) { return '<text x="' + x(m) + '" y="' + (Hh - 10) + '" class="ax" text-anchor="middle">' + esc(m ? monthDate(o.start, m) : 'Now') + '</text>'; }).join('') +
            '<path d="' + area(b.p95, b.p5) + '" fill="' + BAND + '" fill-opacity=".13"/>' +
            '<path d="' + area(b.p75, b.p25) + '" fill="' + BAND + '" fill-opacity=".24"/>' +
            '<path d="' + line(function (m) { return m < sim.invested.length ? sim.invested[m] : o.amount + (o.monthly || 0) * m; }) + '" class="inv"/>' +
            '<path d="' + line(goal) + '" class="goal" stroke="' + GOAL + '"/>' +
            '<path d="' + line(function (m) { return b.p50[m]; }) + '" class="med" stroke="' + MED + '"/>' +
            '<line x1="' + x(H) + '" x2="' + x(H) + '" y1="' + pt + '" y2="' + (Hh - pb) + '" class="hz"/><text x="' + (x(H) + 4) + '" y="' + (pt + 10) + '" class="lb">your date</text>' +
            (hf && hf !== H && hf <= M ? '<line x1="' + x(hf) + '" x2="' + x(hf) + '" y1="' + pt + '" y2="' + (Hh - pb) + '" class="hf"/><text x="' + (x(hf) + 4) + '" y="' + (pt + 24) + '" class="lb hfl">stay invested</text>' : '') +
            (o.actual && o.actual.length ? '<path d="' + o.actual.map(function (a, k) { return (k ? 'L' : 'M') + x(a.m).toFixed(1) + ',' + y(a.v).toFixed(1); }).join('') + '" class="act" stroke="' + ACT + '"/>' +
                '<circle cx="' + x(o.actual[o.actual.length - 1].m) + '" cy="' + y(o.actual[o.actual.length - 1].v) + '" r="4.5" fill="' + ACT + '" stroke="#fff" stroke-width="2"/>' : '') +
            '<text x="' + (W - pr + 6) + '" y="' + y(goal(M)) + '" class="lb" fill="' + GOAL + '" dominant-baseline="central">goal ' + esc(inr(goal(M))) + '</text>' +
            '<text x="' + (W - pr + 6) + '" y="' + Math.min(Hh - pb - 6, Math.max(pt + 8, y(b.p50[M]) + (Math.abs(y(b.p50[M]) - y(goal(M))) < 14 ? 14 : 0))) + '" class="lb" fill="' + MED + '" dominant-baseline="central">typical ' + esc(inr(b.p50[M])) + '</text>' +
            '<line class="cx" x1="0" x2="0" y1="' + pt + '" y2="' + (Hh - pb) + '" hidden/><rect class="hit" x="' + pl + '" y="' + pt + '" width="' + (W - pl - pr) + '" height="' + (Hh - pt - pb) + '" fill="transparent"/></svg><div class="pl-tip" hidden></div>';
        box.innerHTML = svg;
        var rect = box.querySelector('.hit'), cx = box.querySelector('.cx'), tip = box.querySelector('.pl-tip');
        rect.addEventListener('mousemove', function (e) {
            var bb = rect.getBoundingClientRect(), m = Math.max(0, Math.min(M, Math.round((e.clientX - bb.left) / bb.width * M)));
            cx.setAttribute('x1', x(m)); cx.setAttribute('x2', x(m)); cx.hidden = false;
            var act = (o.actual || []).filter(function (a) { return Math.abs(a.m - m) < 0.6; }).pop();
            tip.hidden = false;
            tip.innerHTML = '<b>' + esc(m ? monthDate(o.start, m) + ' · month ' + m : 'Now') + '</b>' +
                '<div><i style="background:' + MED + '"></i>typical ' + esc(inr(b.p50[m])) + '</div>' +
                '<div><i style="background:' + BAND + ';opacity:.5"></i>half between ' + esc(inr(b.p25[m])) + ' and ' + esc(inr(b.p75[m])) + '</div>' +
                '<div><i style="background:' + BAND + ';opacity:.25"></i>1 in 20 below ' + esc(inr(b.p5[m])) + ', above ' + esc(inr(b.p95[m])) + '</div>' +
                '<div><i class="dash" style="border-color:' + GOAL + '"></i>goal ' + esc(inr(goal(m))) + ' · ' + Math.round((sim.hit[m] || 0) * 100) + '% reached it by now</div>' +
                (act ? '<div><i style="background:' + ACT + '"></i>yours ' + esc(inr(act.v)) + '</div>' : '');
            var left = x(m) + 14; if (left > W - 250) left = x(m) - 254;
            tip.style.left = left + 'px'; tip.style.top = '18px';
        });
        rect.addEventListener('mouseleave', function () { cx.hidden = true; tip.hidden = true; });
    }
    function legendHtml(actual) {
        return '<span><i style="background:' + MED + '"></i>typical future</span><span><i style="background:' + BAND + ';opacity:.45"></i>half of the futures</span><span><i style="background:' + BAND + ';opacity:.2"></i>9 in 10</span>' +
            '<span><i class="dash" style="border-color:' + GOAL + '"></i>your goal</span><span><i class="dash" style="border-color:#94a3b8"></i>what you put in</span>' + (actual ? '<span><i style="background:' + ACT + '"></i>your plan so far</span>' : '');
    }
    function paintFan() {
        var box = el.querySelector('.pl-fanbox');
        if (!box) return;
        drawFan(box, RES.sim, { amount: RES.inp.amount, monthly: RES.inp.monthly, target: goalValue() - RES.need.invested, start: RES.start, holdFor: holdFor() });
        el.querySelector('.pl-leg').innerHTML = legendHtml(false);
    }
    /** Share of the futures that reached the goal by each month. */
    function drawHit(box, sim, start, conf) {
        var W = Math.max(260, box.clientWidth || 320), Hh = 230, pl = 38, pr = 12, pt = 12, pb = 30, M = sim.M;
        var x = function (m) { return pl + (W - pl - pr) * m / M; }, y = function (p) { return pt + (Hh - pt - pb) * (1 - p); };
        var path = sim.hit.map(function (p, m) { return (m ? 'L' : 'M') + x(m).toFixed(1) + ',' + y(p).toFixed(1); }).join('');
        var lv = [0.5, conf].filter(function (c, i, a) { return a.indexOf(c) === i; }).sort();
        var marks = lv.map(function (c, i) {
            var m = sim.holdFor(c);
            if (!m) return '';
            var left = lv.length > 1 && i === 0, tx = left ? x(m) - 7 : x(m) + 7;
            return '<line x1="' + x(m) + '" x2="' + x(m) + '" y1="' + y(c) + '" y2="' + (Hh - pb) + '" class="hf"/><circle cx="' + x(m) + '" cy="' + y(c) + '" r="4" fill="' + MED + '"/>' +
                '<text x="' + tx + '" y="' + (y(c) + (left ? 4 : -6)) + '" class="lb" text-anchor="' + (left ? 'end' : 'start') + '">' + Math.round(c * 100) + '% by ' + esc(monthDate(start, m)) + '</text>';
        }).join('');
        var mstep = M <= 24 ? 6 : M <= 60 ? 12 : 24, xt = [];
        for (var m = 0; m <= M; m += mstep) xt.push(m);
        box.innerHTML = '<svg class="pl-fsvg" width="' + W + '" height="' + Hh + '" role="img" aria-label="Share of futures that reached the goal by each month">' +
            [0, 0.25, 0.5, 0.75, 1].map(function (p) { return '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(p) + '" y2="' + y(p) + '" class="gr"/><text x="' + (pl - 5) + '" y="' + y(p) + '" class="ax" text-anchor="end" dominant-baseline="central">' + Math.round(p * 100) + '%</text>'; }).join('') +
            xt.map(function (mm) { return '<text x="' + x(mm) + '" y="' + (Hh - 10) + '" class="ax" text-anchor="middle">' + (mm ? mm + 'm' : 'now') + '</text>'; }).join('') +
            '<path d="' + path + 'L' + x(M) + ',' + y(0) + 'L' + x(0) + ',' + y(0) + 'Z" fill="' + GOAL + '" fill-opacity=".1"/><path d="' + path + '" fill="none" stroke="' + GOAL + '" stroke-width="2"/>' +
            '<line x1="' + x(sim.H) + '" x2="' + x(sim.H) + '" y1="' + pt + '" y2="' + (Hh - pb) + '" class="hz"/>' + marks + '</svg>';
    }
    function paintHit() {
        var box = el.querySelector('.pl-hitbox');
        if (!box) return;
        var s = RES.sim, c = +S.conf || 0.6;
        drawHit(box, s, RES.start, c);
        var q = s.hitQ;
        el.querySelector('.pl-hitt').innerHTML = q ? '<p>Of the futures that reach the goal within ' + P.months(s.M) + ', 1 in 4 get there by <b>' + P.months(Math.round(q.p25)) + '</b>, half by <b>' + P.months(Math.round(q.p50)) + '</b>, 3 in 4 by <b>' + P.months(Math.round(q.p75)) + '</b>.</p>' +
            '<p class="muted">' + Math.round(q.share * 100) + '% reach it at some point in ' + P.months(s.M) + '. Sell when it is reached: holding on longer brings back the risk of falling below it.</p>'
            : '<p>None of the futures reach the goal within ' + P.months(s.M) + '.</p>';
    }

    // ─────────────── where the money goes ───────────────
    function secColors() {
        var ks = []; RES.picks.forEach(function (p) { if (ks.indexOf(p.k) < 0) ks.push(p.k); });
        var o = {}; ks.forEach(function (k, i) { o[k] = PAL[i % PAL.length]; }); return o;
    }
    function howToBuy(p, k) {
        var ex = RES.exits[k];
        if (S.entry === 'steps') return '40% now · 30% in 3 weeks · 30% in 6 weeks';
        if (S.entry === 'pullback' && ex && ex.entry) return 'Limit order at ' + X.num(ex.entry) + ' (' + pct(ex.entry / p.price - 1, 1) + ' — its 20-day average)';
        if (ex && ex.entry && S.entry !== 'pullback') return 'Now, or wait for ' + X.num(ex.entry) + ' (stretched)';
        return 'Now, near ' + X.num(p.price);
    }
    function paintAlloc() {
        var box = el.querySelector('.pl-alloc');
        if (!box) return;
        var cols = secColors(), w = RES.alloc.w, by = {}, ord = RES.orders, i = RES.inp;
        RES.picks.forEach(function (p, k) { by[p.k] = (by[p.k] || 0) + w[k]; });
        var segs = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; });
        var cashW = 1 - w.reduce(function (a, v) { return a + v; }, 0);
        var noF = RES.picks.filter(function (p) { return !p.hasF; });
        box.innerHTML = '<div class="sx-h"><b>Where the money goes</b><span class="muted">' + RES.picks.length + ' stocks in ' + segs.length + ' sectors · ' + esc((P.RISK[i.risk] || P.RISK.balanced).n) + ' risk</span><span class="sp"></span>' +
            (noF.length ? '<button class="btn sm pl-readf" title="Read their results (Screener.in) so the calls use earnings too"><i class="fas fa-file-invoice"></i> Read earnings of ' + noF.length + '</button>' : '') + '</div>' +
            '<div class="pl-bar" role="img" aria-label="Share of the money per sector">' + segs.map(function (k) { var s = secInfo(k); return '<i style="width:' + (by[k] * 100).toFixed(2) + '%;background:' + cols[k] + '" title="' + esc((s ? s.n : k) + ' ' + pct(by[k], 0)) + '"></i>'; }).join('') +
            (cashW > 0.001 ? '<i style="width:' + (cashW * 100).toFixed(2) + '%;background:' + CASH + '" title="Cash ' + pct(cashW, 0) + '"></i>' : '') + '</div>' +
            '<div class="pl-barleg">' + segs.map(function (k) { var s = secInfo(k); return '<span><i style="background:' + cols[k] + '"></i>' + esc(s ? s.n : k) + ' <b>' + pct(by[k], 0) + '</b> · ' + esc(inr(i.amount * by[k])) + '</span>'; }).join('') +
            (cashW > 0.001 ? '<span><i style="background:' + CASH + '"></i>Cash <b>' + pct(cashW, 0) + '</b></span>' : '') + '</div>' +
            '<div class="sx-scroll"><table class="sx-rt pl-tbl"><thead><tr><th>Stock</th><th>Sector</th><th>Call</th><th class="r">Share</th><th class="r">Amount</th><th class="r">Buy</th><th>How to buy</th><th class="r">Stop</th><th class="r">Target</th><th class="r" title="Expected growth a year (estimate) — hover a value for its parts">Growth / yr</th><th class="r" title="How much it swings in a year (two-year history)">Swings / yr</th><th></th></tr></thead><tbody>' +
            RES.picks.map(function (p, k) {
                var o = ord.rows.filter(function (r) { return r.sym === p.sym; })[0], ex = RES.exits[k];
                return '<tr data-sym="' + esc(p.sym) + '" data-k="' + esc(p.k) + '"><td><span class="pl-dot" style="background:' + cols[p.k] + '"></span><a href="#" class="pl-stk"><b>' + esc(p.n) + '</b></a> <span class="muted">' + esc(code(p.sym)) + '</span>' + (p.hasF ? '' : ' <i class="fas fa-chart-line muted" title="Price-based call — earnings not read yet"></i>') + '</td>' +
                    '<td>' + esc(p.sn) + '</td><td>' + callChip(p.call) + ' <small class="muted">' + p.score + '</small></td><td class="r"><b>' + pct(w[k], 1) + '</b></td><td class="r">' + esc(inr(i.amount * w[k], true)) + '</td>' +
                    '<td class="r">' + (o ? o.qty + ' × ' + X.num(o.price) : '—') + '</td><td class="pl-how">' + esc(howToBuy(p, k)) + '</td>' +
                    '<td class="r">' + X.num(ex.stop) + ' <small class="muted">' + pct(ex.stop / p.price - 1, 0) + '</small></td><td class="r">' + (ex.target ? X.num(ex.target) + ' <small class="muted">' + pct(ex.target / p.price - 1, 0) + '</small>' : '—') + '</td>' +
                    '<td class="r" title="' + esc(p.muParts.map(function (x) { return x.t + ': ' + pct(x.v, 1); }).join('\n')) + '">' + pct(p.mu, 1) + '</td><td class="r">' + pct(p.vol, 0) + '</td>' +
                    '<td><a href="#" class="pl-x" title="Leave it out and plan again">✕</a></td></tr>';
            }).join('') + '</tbody><tfoot><tr><td colspan="4"><b>Total</b></td><td class="r"><b>' + esc(inr(ord.invested)) + '</b></td><td colspan="7" class="muted">in shares at today\'s prices · ' + esc(inr(ord.cash)) + ' stays in cash' +
            (i.monthly ? ' · each month put ' + esc(inr(i.monthly)) + ' in the same shares' : '') + '</td></tr></tfoot></table></div>' +
            (RES.alloc.notes.length || RES.pk.notes.length ? '<ul class="pl-notes">' + RES.pk.notes.concat(RES.alloc.notes).map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' : '');
        each(box, '.pl-stk', function (a) { a.onclick = function (e) { e.preventDefault(); var tr = a.closest('tr'); ISXR.openStock(tr.getAttribute('data-sym'), tr.getAttribute('data-k')); }; });
        each(box, '.pl-x', function (a) { a.onclick = function (e) { e.preventDefault(); var s = a.closest('tr').getAttribute('data-sym'); if (S.exclude.indexOf(s) < 0) S.exclude.push(s); if (S.mode === 'stocks') S.stocks = S.stocks.filter(function (x) { return x !== s; }); save(); syncForm(); run(); }; });
        var rf = box.querySelector('.pl-readf');
        if (rf) rf.onclick = function () {
            rf.disabled = true; rf.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Reading…';
            ISXR.readFunds(noF.map(function (p) { return p.sym; })).then(function () { DATA = null; run(); });
        };
    }
    function paintWhy() {
        var box = el.querySelector('.pl-why');
        if (!box) return;
        var cols = secColors(), chosen = RES.pk.sectors, ranked = RES.ranked;
        var others = ranked.filter(function (s) { return chosen.indexOf(s.k) < 0; }).slice(0, 4);
        function secRow(s, on) {
            var info = secInfo(s.k);
            return '<div class="pl-sr' + (on ? '' : ' off') + '"><div class="pl-srh">' + (on ? '<span class="pl-dot" style="background:' + cols[s.k] + '"></span>' : '') + '<b>' + esc(s.n) + '</b><span class="pl-str" title="Strength now: growth score, the sector\'s earnings call, its movement, the season">' + (s.strength == null ? '—' : s.strength) + '</span>' +
                (info && info.callN ? '<span class="muted">' + esc(info.callN) + '</span>' : '') + '</div><div class="pl-srw">' + s.why.map(function (w) { return '<span class="g' + (w.g > 0 ? 1 : w.g < 0 ? -1 : 0) + '">' + esc(w.t) + '</span>'; }).join('') + '</div></div>';
        }
        box.innerHTML = '<div class="sx-h"><b>' + (RES.inp.mode === 'auto' ? 'Why these sectors' : 'Your sectors') + '</b></div>' + ranked.filter(function (s) { return chosen.indexOf(s.k) >= 0; }).map(function (s) { return secRow(s, true); }).join('') +
            (RES.inp.mode === 'auto' && others.length ? '<div class="sx-h pl-sub2"><b>Next in line</b><span class="muted">not chosen this time</span></div>' + others.map(function (s) { return secRow(s, false); }).join('') : '') +
            (RES.pk.skipped.length ? '<details class="pl-skip"><summary>' + RES.pk.skipped.length + ' stocks left out by the rules</summary><ul>' + RES.pk.skipped.slice(0, 30).map(function (x) { return '<li><b>' + esc(x.n) + '</b> — ' + esc(x.why) + '</li>'; }).join('') + '</ul></details>' : '');
    }
    function paintWhatIf() {
        var box = el && el.querySelector('.pl-what');
        if (!box || !RES || RES.empty) return;
        var base = RES.sim;
        box.innerHTML = '<div class="sx-h"><b>What if …</b><span class="muted">' + (VAR && VAR.done < VAR.list.length ? '<i class="fas fa-circle-notch fa-spin"></i> ' + VAR.done + ' / ' + VAR.list.length : 'each simulated the same way') + '</span></div>' +
            '<table class="sx-rt pl-wtbl"><thead><tr><th></th><th class="r">Chance by the date</th><th class="r">Stay invested</th><th class="r">Typical profit</th><th></th></tr></thead><tbody>' +
            '<tr class="pl-base"><td><b>Your plan</b></td><td class="r"><b>' + Math.round(base.pHit * 100) + '%</b></td><td class="r">' + mShort(holdFor()) + '</td><td class="r">' + esc(inr(base.atH.profit.p50)) + '</td><td></td></tr>' +
            (VAR ? VAR.list.map(function (r) {
                if (!r.res) return '<tr><td>' + esc(r.v.label) + '</td><td colspan="4" class="muted">' + (r.err ? esc(r.err) : '…') + '</td></tr>';
                if (r.res.empty) return '<tr><td>' + esc(r.v.label) + '</td><td colspan="4" class="muted">no stocks pass the rules</td></tr>';
                var s = r.res.sim, d = s.pHit - base.pHit, hf = s.holdFor(+S.conf || 0.6);
                return '<tr><td>' + esc(r.v.label) + '</td><td class="r"><b>' + Math.round(s.pHit * 100) + '%</b> <small class="' + (d > 0.005 ? 'up' : d < -0.005 ? 'down' : 'muted') + '">' + (Math.abs(d) < 0.005 ? '' : (d > 0 ? '+' : '−') + Math.round(Math.abs(d) * 100)) + '</small></td>' +
                    '<td class="r">' + (hf ? mShort(hf) : '> ' + mShort(s.M)) + '</td><td class="r">' + esc(inr(s.atH.profit.p50)) + '</td><td>' + (r.v.k === 'shock' ? '<span class="muted">test only</span>' : '<a href="#" data-use="' + esc(r.v.k) + '">Use</a>') + '</td></tr>';
            }).join('') : '') + '</tbody></table>';
        each(box, '[data-use]', function (a) { a.onclick = function (e) { e.preventDefault(); applyVariant(a.getAttribute('data-use')); }; });
    }
    function paintSell() {
        var box = el.querySelector('.pl-sell');
        if (!box) return;
        var i = RES.inp, s = RES.sim, hf = holdFor(), netGoal = goalValue();
        var rules = [
            { ic: 'fa-flag-checkered', t: 'Sell when the profit reaches ' + inr(i.target) + (i.afterTax ? ' after tax and costs' : '') + ' — the portfolio worth about ' + inr(netGoal) + (i.monthly ? ' plus your top-ups' : '') + '. Move it to something safer (a liquid or debt fund) rather than staying in for more.' },
            { ic: 'fa-hourglass-half', t: hf ? 'If it is not there by ' + monthDate(RES.start, hf) + ' (' + P.months(hf) + '), review the plan: ' + Math.round((+S.conf || 0.6) * 100) + '% of the futures had reached it by then.' : 'The goal is far for this plan — set a review date a year from now.' },
            { ic: 'fa-scale-balanced', t: 'Every 3 months: sell what grew more than 5 points above its share, buy what fell below it, and replace any stock whose call turned to Reduce or Sell (the Sectors tab shows the calls).' },
            { ic: 'fa-shield-halved', t: 'A fall of ' + pct(-s.dd.p10, 0) + ' from the portfolio\'s high happens in 1 future in 10 — if it falls further, stop adding money and review the sectors.' },
            { ic: 'fa-receipt', t: 'Tax: sold within 12 months the gain is taxed at ' + S.tax.stcg + '%; after 12 months at ' + S.tax.ltcg + '% above ' + inr(S.tax.exempt) + ' a year. Holding past 12 months usually keeps more of the profit.' }
        ];
        box.innerHTML = '<div class="sx-h"><b>When to sell</b><span class="muted">the plan and each stock</span></div><ul class="pl-rules">' + rules.map(function (r) { return '<li><i class="fas ' + r.ic + '"></i>' + esc(r.t) + '</li>'; }).join('') + '</ul>' +
            (RES.schedule.length > 1 ? '<div class="pl-sched"><b>Buying in steps:</b> ' + RES.schedule.map(function (x) { return esc(x.t) + ' ' + pct(x.share, 0) + ' (' + esc(inr(RES.orders.invested * x.share)) + ', ' + esc(dayDate(x.d)) + ')'; }).join(' · ') + '</div>' : '') +
            '<p class="pl-each"><b>Each stock:</b> sell if it closes below its stop, or falls by its trailing stop from its high since you bought; book part of the profit at its target; review it if its call turns to Reduce / Sell, its sector turns down or its results turn to a loss. My plans warns you about each of these.</p>' +
            '<div class="sx-scroll"><table class="sx-rt"><thead><tr><th>Stock</th><th>Sector</th><th class="r">Bought near</th><th class="r" title="Sell if it closes below">Stop</th><th class="r" title="Sell if it falls this much from its high since you bought">Trailing stop</th><th class="r" title="Book part of the profit here">Target</th><th class="r" title="The price that meets your goal on its own by your date">Goal price on ' + esc(monthDate(RES.start, RES.need.n)) + '</th></tr></thead><tbody>' +
            RES.picks.map(function (p, k) {
                var ex = RES.exits[k];
                return '<tr><td><b>' + esc(p.n) + '</b></td><td class="muted">' + esc(p.sn) + '</td><td class="r">' + X.num(p.price) + '</td><td class="r">' + X.num(ex.stop) + ' <small class="muted">' + pct(ex.stop / p.price - 1, 0) + '</small></td><td class="r">' + pct(ex.trail, 0) + '</td>' +
                    '<td class="r">' + (ex.target ? X.num(ex.target) + ' <small class="muted">' + pct(ex.target / p.price - 1, 0) + '</small>' : '—') + '</td><td class="r">' + (ex.goalPrice ? X.num(ex.goalPrice) + ' <small class="muted">' + pct(ex.goalPrice / p.price - 1, 0) + '</small>' : '—') + '</td></tr>';
            }).join('') + '</tbody></table></div>';
    }
    function paintAssume() {
        var box = el.querySelector('.pl-assumeb');
        if (!box) return;
        var i = RES.inp, R0 = P.RISK[i.risk] || P.RISK.balanced;
        box.innerHTML = '<ul class="pl-notes">' +
            '<li><b>Expected growth of each stock</b> = the market (your view: ' + RES.mkt.n + ', Nifty ' + pct(RES.mkt.r, 0) + ' a year) scaled by its beta against Nifty, plus up to ±6 % for its call (less when the call has little data), ±3 % for its sector, and 20 % weight on its own last two years; kept between −15 % and +35 %. Hover a stock\'s growth for its parts.</li>' +
            '<li><b>Sectors</b> are ranked on strength now: growth score 45 %, the sector\'s earnings call 30 %, its movement 15 %, the season 10 %. ' + R0.n + ' risk takes up to ' + R0.nSec + ' growing sectors, ' + R0.perSec + '–' + (R0.perSec + 1) + ' stocks in each, at most ' + R0.maxStocks + ' stocks.</li>' +
            '<li><b>Weights</b>: score-tilted risk parity (higher score, steadier price = more), then a mean–variance step for ' + R0.n.toLowerCase() + ' risk; at most ' + pct(RES.alloc.cap, 0) + ' in one stock and ' + pct(RES.alloc.capS, 0) + ' in one sector, ' + pct(RES.alloc.cash, 0) + ' in cash at ' + S.tax.cashRate + '% a year. The stocks moved together with an average correlation of ' + RES.rbar.toFixed(2) + '.</li>' +
            '<li><b>The futures</b>: ' + RES.sim.P.toLocaleString() + ' runs, month by month for ' + P.months(RES.sim.M) + '. Each month is one of the ' + RES.days + ' trading-day history\'s 21-day stretches of all the stocks together (runs of a few months kept in order, so crashes and rallies keep their shape), re-centred so each stock grows at its expected rate. Rebalanced every month.</li>' +
            '<li><b>Costs</b> ' + S.tax.cost + '% on every buy and sale; <b>tax</b> ' + S.tax.stcg + '% within 12 months, ' + S.tax.ltcg + '% after, above ' + inr(S.tax.exempt) + ' — ' + (i.afterTax ? 'the goal counts the profit after them' : 'the goal counts the profit before tax (tick "after tax" to count it after)') + '.</li>' +
            '<li>Not included: dividends (a small plus), stocks being replaced at rebalancing, and events the last two years did not see. Information, not investment advice.</li></ul>';
    }

    // ─────────────── text, Excel, AI ───────────────
    function planText() {
        if (!RES || RES.empty) return '';
        var i = RES.inp, s = RES.sim, hf = holdFor();
        return '# Investment plan — ' + inr(i.amount) + ' → +' + inr(i.target) + ' in ' + P.months(RES.need.n) + '\n\n' +
            '- Needs **' + pct(RES.need.rate, 1) + '** a year · ' + (P.RISK[i.risk] || {}).n + ' risk · market view ' + RES.mkt.n + ' (' + pct(RES.mkt.r, 0) + ')' + (i.monthly ? ' · ' + inr(i.monthly) + ' a month' : '') + '\n' +
            '- **' + RES.verdict.n + '**: ' + Math.round(s.pHit * 100) + '% chance by ' + monthDate(RES.start, RES.need.n) + '; stay invested about ' + (hf ? P.months(hf) : 'more than ' + P.months(s.M)) + '\n' +
            '- Typical growth ' + pct(rateTo(s.atH.p50), 1) + ' a year; typical value on the date ' + inr(s.atH.p50) + '; worst 1 in 20 ' + inr(s.atH.p5) + '; typical fall on the way ' + pct(s.dd.med, 0) + '\n\n' +
            '| Stock | Sector | Call | Share | Amount | Buy | Stop | Target |\n|---|---|---|---|---|---|---|---|\n' +
            RES.picks.map(function (p, k) { var o = RES.orders.rows.filter(function (r) { return r.sym === p.sym; })[0], ex = RES.exits[k]; return '| ' + p.n + ' (' + code(p.sym) + ') | ' + p.sn + ' | ' + p.call.n + ' ' + p.score + ' | ' + pct(RES.alloc.w[k], 1) + ' | ' + inr(i.amount * RES.alloc.w[k]) + ' | ' + (o ? o.qty + ' × ' + X.num(o.price) : '') + ' | ' + X.num(ex.stop) + ' | ' + (ex.target ? X.num(ex.target) : '—') + ' |'; }).join('\n') +
            '\n\nCash: ' + inr(RES.orders.cash) + '. Information, not investment advice.';
    }
    function exportExcel() {
        if (!RES || RES.empty) return;
        var i = RES.inp, rows = RES.picks.map(function (p, k) {
            var o = RES.orders.rows.filter(function (r) { return r.sym === p.sym; })[0], ex = RES.exits[k];
            return [p.n, code(p.sym), p.sn, p.call.n, p.score, p.conf, (RES.alloc.w[k] * 100).toFixed(2), Math.round(i.amount * RES.alloc.w[k]), o ? o.qty : '', p.price.toFixed(2), howToBuy(p, k), ex.stop.toFixed(2), ex.target ? ex.target.toFixed(2) : '', (ex.trail * 100).toFixed(0), ex.goalPrice ? ex.goalPrice.toFixed(2) : '', (p.mu * 100).toFixed(1), p.vol != null ? (p.vol * 100).toFixed(0) : ''];
        });
        rows.push([]); rows.push(['Plan', inr(i.amount, true) + ' → +' + inr(i.target, true) + ' in ' + P.months(RES.need.n), 'Needs ' + pct(RES.need.rate, 1) + ' a year', RES.verdict.n, Math.round(RES.sim.pHit * 100) + '% chance', 'Stay invested ' + (holdFor() ? P.months(holdFor()) : '—'), 'Cash ' + Math.round(RES.orders.cash)]);
        C.saveExcel('investment-plan-' + new Date().toISOString().slice(0, 10) + '.xls',
            ['Stock', 'Code', 'Sector', 'Call', 'Score', 'Confidence', 'Share %', 'Amount ₹', 'Shares', 'Price', 'How to buy', 'Stop', 'Target', 'Trailing stop %', 'Goal price', 'Expected growth % a year', 'Swings % a year'], rows);
    }
    function aiReview() {
        var box = el.querySelector('.pl-aibox');
        if (!RES || RES.empty || !box) return;
        box.innerHTML = ISX.running('Claude is reviewing the plan and checking the news on its stocks…');
        var tm = ISX.ticking(box), i = RES.inp, s = RES.sim;
        var s1 = planText().replace(/\*\*/g, '') + '\nPortfolio expected growth ' + pct(RES.port.mu, 1) + ' a year, volatility ' + pct(RES.port.vol, 0) + '; chance of the goal at the date ' + Math.round(s.pAt * 100) + '%, chance of a loss ' + Math.round(s.pLoss * 100) + '%';
        var s2 = RES.picks.map(function (p) { return R.recoLine(p.n, p.sym, p.x.tm, p.x.fm, p.x.rec); }).join('\n');
        var s3 = RES.ranked.slice(0, 12).map(function (r) { return r.n + ': strength ' + r.strength + (RES.pk.sectors.indexOf(r.k) >= 0 ? ' (CHOSEN)' : '') + ' — ' + r.why.map(function (w) { return w.t; }).join('; '); }).join('\n');
        C.aiStatus().then(function (st) {
            if (!st.ok) throw new Error(st.why);
            return C.ask({
                web: true, maxUses: 6, purpose: 'plan_review', country: 'IN', maxTokens: 6000,
                context: [{ n: 'S1', title: 'The investment plan and its simulation', url: 'https://finance.yahoo.com', text: s1 },
                    { n: 'S2', title: 'Each stock — call, earnings, price, plan', url: 'https://www.screener.in', text: s2 },
                    { n: 'S3', title: 'Sectors ranked today', url: 'https://finance.yahoo.com', text: s3 }],
                query: 'Review this investment plan for an Indian investor (' + inr(i.amount) + ' to make ' + inr(i.target) + ' profit in ' + P.months(RES.need.n) + ', ' + (P.RISK[i.risk] || {}).n + ' risk), ' + new Date().toDateString() + ':\n' +
                    '1. **Is the goal realistic?** — compare the needed ' + pct(RES.need.rate, 1) + ' a year with [S1] and with what Indian equities usually give.\n' +
                    '2. **The sectors** — do the chosen ones [S3] make sense now? What in the news supports or threatens each?\n' +
                    '3. **The stocks** [S2] — any that should be swapped, and why (results, valuation, news).\n' +
                    '4. **Concentration and risk** — too much in one sector or theme? What could go wrong for the whole plan?\n' +
                    '5. **Buying and selling** — anything to change in when to buy and when to sell.\n' +
                    'Under 450 words, a short table where it helps. Cite the news. This is information, not investment advice.'
            });
        }).then(function (d) {
            clearInterval(tm);
            var row = { k: 'plan|' + P.hash(sigOf(i)) + '|' + Date.now(), kind: 'plan', sec: String(P.hash(sigOf(i))), title: 'Plan review — ' + inr(i.amount) + ' → +' + inr(i.target), d: d, at: Date.now() };
            if (window.ISXM && ISXM.AI) ISXM.AI.save(row);
            var c = ISX.aiCard(row.title, d, 'plan-review', row.at); box.innerHTML = c.html; c.wire(box);
        }).catch(function (e) { clearInterval(tm); box.innerHTML = '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + '</div>'; });
    }

    // ─────────────── saved plans: kept on this PC, tracked ───────────────
    function loadSaved() {
        return DB.select('w2_sx_plans', {}, null, { col: 'created_at', desc: true }).then(function (rows) {
            SAVED = rows.map(function (x) { return { id: x.plan_id, name: x.name, created: +x.created_at || 0, status: x.status || 'PLANNED', p: json(x.plan_json, null) }; }).filter(function (x) { return x.p; });
            savedLoaded = true;
        }, function () { savedLoaded = true; });
    }
    function persistPlan(pl) {
        return DB.put('w2_sx_plans', { plan_id: pl.id }, [{ plan_id: pl.id, name: pl.name, created_at: String(pl.created), start_day: String(pl.p.start), status: pl.status, plan_json: JSON.stringify(pl.p), saved_at: new Date().toISOString(), by_user: C.user() || '' }])
            .then(null, function (e) { C.toast('Not kept on this PC: ' + e.message, 'err'); });
    }
    function paintSavedN() { var n = el && el.querySelector('.pl-savedn'); if (n) n.textContent = SAVED.length ? '(' + SAVED.length + ')' : ''; }
    function savePlanDialog() {
        if (!RES || RES.empty) return;
        var i = RES.inp, def = inr(i.amount) + ' → +' + inr(i.target) + ' in ' + P.months(RES.need.n) + ' · ' + (P.RISK[i.risk] || {}).n;
        C.modal({
            title: 'Save & track this plan', html: '<label class="pl-l">Name<input class="pl-in pl-nm" value="' + esc(def) + '"></label><label class="pl-chk"><input type="checkbox" class="pl-bought"> I have bought these shares today at these prices</label>' +
                '<p class="muted">The plan is kept on this PC with its futures, so you can see later whether you are ahead of it or behind, and which stocks to sell.</p>',
            buttons: [{ label: 'Cancel' }, {
                label: 'Save', kind: 'primary', click: function (close, back) {
                    var b = back.querySelector('.pl-bought').checked, s = RES.sim, hf = holdFor();
                    var pl = { id: 'pl' + Date.now().toString(36), name: back.querySelector('.pl-nm').value.trim() || def, created: Date.now(), status: b ? 'ACTIVE' : 'PLANNED',
                        p: { inp: RES.inp, start: RES.start, need: RES.need, verdict: RES.verdict.k, pHit: s.pHit, holdFor: hf, conf: +S.conf || 0.6, M: s.M, H: s.H,
                            bands: s.bands, hit: s.hit, invested: s.invested, amount: i.amount, monthly: i.monthly, target: i.target, goalAdd: goalValue() - RES.need.invested, mkt: RES.mkt.k, cash: RES.orders.cash,
                            holdings: RES.picks.map(function (p, k) { var o = RES.orders.rows.filter(function (r) { return r.sym === p.sym; })[0]; return { sym: p.sym, n: p.n, k: p.k, sn: p.sn, w: RES.alloc.w[k], qty: o ? o.qty : 0, price: p.price, buy: p.price, exit: RES.exits[k], call0: p.call.k }; }) } };
                    SAVED.unshift(pl); paintSavedN();
                    persistPlan(pl).then(function () { C.toast('Saved — open it from My plans', 'ok'); });
                }
            }]
        });
    }
    function priceNow(sym) { var D = data(), h = D && D.H && D.H[sym]; return h && h.s && h.s.c.length ? h.s.c[h.s.c.length - 1] : null; }
    /** The plan's value every trading day since it started (closes kept by the Sectors tab). */
    function actualPath(p) {
        var D = data(); if (!D || !D.ready) return [];
        var out = [], days = D.cal.days, idx = {};
        p.holdings.forEach(function (h) { var x = D.H[h.sym]; if (x && x.s) { var o = {}; x.s.d.forEach(function (d, k) { o[d] = x.s.c[k]; }); idx[h.sym] = o; } });
        var last = {};
        days.forEach(function (d) {
            if (d < p.start) return;
            var v = p.cash || 0, ok = true;
            p.holdings.forEach(function (h) {
                var c = idx[h.sym] && idx[h.sym][d];
                if (c != null) last[h.sym] = c;
                if (h.sold && h.soldDay != null && d >= h.soldDay) { v += h.qty * h.sold; return; }
                if (last[h.sym] == null) { ok = false; return; }
                v += h.qty * last[h.sym];
            });
            if (ok) out.push({ m: (d - p.start) / 30.4375, v: v });
        });
        return out;
    }
    function highSince(sym, start) { var D = data(), x = D && D.H && D.H[sym], hi = 0; if (x && x.s) x.s.d.forEach(function (d, k) { if (d >= start) hi = Math.max(hi, x.s.c[k]); }); return hi; }
    function trackOf(pl) {
        var p = pl.p, now = {}, high = {}, extra = {};
        p.holdings.forEach(function (h) {
            now[h.sym] = priceNow(h.sym); high[h.sym] = highSince(h.sym, pl.status === 'ACTIVE' && p.boughtDay != null ? p.boughtDay : p.start);
            var c = candOf(h.sym), s = c && secInfo(c.k); extra[h.sym] = { tone: c ? c.tone : null, secDir: s ? s.dir : null };
        });
        return P.track(p, now, high, today(), extra);
    }
    function paintSaved() {
        var box = el && el.querySelector('.pl-savedview');
        if (!box) return;
        if (OPEN) { paintTracker(box); return; }
        if (!savedLoaded) { box.innerHTML = '<div class="sx-card"><i class="fas fa-circle-notch fa-spin"></i> Loading your plans…</div>'; return; }
        if (!SAVED.length) { box.innerHTML = '<div class="sx-card pl-intro"><h3><i class="fas fa-folder-open"></i> No saved plans yet</h3><p>Make a plan, then <b>Save &amp; track this plan</b>. Saved plans show whether you are ahead of the plan or behind it, your profit so far, and which stocks to sell.</p><p class="muted">' + esc(DB.note || '') + '</p></div>'; return; }
        box.innerHTML = '<div class="pl-cards">' + SAVED.map(function (pl) {
            var t = trackOf(pl), p = pl.p;
            return '<div class="sx-card pl-pc" data-id="' + esc(pl.id) + '"><div class="pl-pch"><b>' + esc(pl.name) + '</b><span class="pl-st s-' + pl.status.toLowerCase() + '">' + esc({ PLANNED: 'Planned', ACTIVE: 'Bought', CLOSED: 'Closed' }[pl.status] || pl.status) + '</span></div>' +
                '<div class="muted">' + esc(dayDate(p.start)) + ' · ' + p.holdings.length + ' stocks · ' + Math.round(p.pHit * 100) + '% chance when made · stay ' + (p.holdFor ? P.months(p.holdFor) : '—') + '</div>' +
                '<div class="pl-pcv"><div><span>Worth now</span><b>' + esc(inr(t.value)) + '</b></div><div><span>Profit</span><b class="' + (Math.abs(t.gain) < t.invested * 0.005 ? '' : t.gain >= 0 ? 'up' : 'down') + '">' + esc(inr(t.gain)) + '</b><small>' + pct(t.gain / t.invested, 1) + '</small></div>' +
                '<div><span>Against the plan</span>' + (t.pos ? '<b class="pl-pos p' + t.pos.tone + '">' + esc(t.pos.n) + '</b>' : '<b>—</b>') + '</div></div>' +
                (t.signals.length ? '<div class="pl-sigs">' + t.signals.slice(0, 3).map(function (s) { return '<span class="pl-sig t' + s.tone + '">' + esc((s.n ? s.n + ': ' : '') + s.t) + '</span>'; }).join('') + (t.signals.length > 3 ? '<span class="muted">+' + (t.signals.length - 3) + ' more</span>' : '') + '</div>' : '<div class="muted">No sell signals</div>') +
                '<div class="pl-pca"><button class="btn sm btn-primary" data-open="' + esc(pl.id) + '">Open</button><button class="btn sm" data-del="' + esc(pl.id) + '"><i class="fas fa-trash"></i></button></div></div>';
        }).join('') + '</div>';
        each(box, '[data-open]', function (b) { b.onclick = function () { OPEN = b.getAttribute('data-open'); paintSaved(); }; });
        each(box, '[data-del]', function (b) {
            b.onclick = function () {
                var id = b.getAttribute('data-del'), pl = SAVED.filter(function (x) { return x.id === id; })[0];
                C.modal({ title: 'Delete this plan?', html: '<p>' + esc(pl.name) + '</p>', buttons: [{ label: 'Cancel' }, { label: 'Delete', kind: 'danger', click: function () { SAVED = SAVED.filter(function (x) { return x.id !== id; }); DB.put('w2_sx_plans', { plan_id: id }, []); paintSavedN(); paintSaved(); } }] });
            };
        });
    }
    function paintTracker(box) {
        var pl = SAVED.filter(function (x) { return x.id === OPEN; })[0];
        if (!pl) { OPEN = null; paintSaved(); return; }
        var p = pl.p, t = trackOf(pl), act = actualPath(p);
        var sim = { M: p.M, H: p.H, bands: p.bands, hit: p.hit, invested: p.invested };
        box.innerHTML = '<div class="sx-card pl-trk"><div class="sx-h"><a href="#" class="pl-back"><i class="fas fa-arrow-left"></i> My plans</a><b>' + esc(pl.name) + '</b><span class="pl-st s-' + pl.status.toLowerCase() + '">' + esc({ PLANNED: 'Planned', ACTIVE: 'Bought', CLOSED: 'Closed' }[pl.status] || pl.status) + '</span><span class="sp"></span>' +
            (pl.status === 'PLANNED' ? '<button class="btn sm btn-primary pl-mark">I bought them today</button>' : '') + (pl.status !== 'CLOSED' ? '<button class="btn sm pl-close">Close the plan</button>' : '<button class="btn sm pl-reopen">Reopen</button>') + '</div>' +
            '<div class="pl-tiles">' + tile('Worth now', inr(t.value), 'invested ' + inr(t.invested), '') + tile('Profit', inr(t.gain), pct(t.gain / t.invested, 1) + (t.realized ? ' · booked ' + inr(t.realized) : ''), Math.abs(t.gain) < t.invested * 0.005 ? '' : t.gain >= 0 ? 'ok' : 'bad') +
            tile('Against the plan', t.pos ? t.pos.n : '—', t.band ? (t.band.p95 - t.band.p5 < t.value * 0.01 ? 'just started — the futures spread out from here' : 'half of the futures between ' + inr(t.band.p25) + ' and ' + inr(t.band.p75) + ' now') : '', t.pos ? (t.pos.tone > 0 ? 'ok' : t.pos.tone === -1 ? 'mid' : 'bad') : '') +
            tile('Time', P.months(Math.round(t.months)), 'of ' + (p.holdFor ? P.months(p.holdFor) : '—') + ' planned', '') + tile('Goal', inr(p.target) + ' profit', inr(Math.max(0, p.target - t.gain)) + ' to go', '') + '</div>' +
            '<div class="pl-sigbox">' + (t.signals.length ? t.signals.map(function (s) { return '<div class="pl-sig t' + s.tone + '"><i class="fas ' + ({ goal: 'fa-flag-checkered', stop: 'fa-hand', trail: 'fa-arrow-trend-down', target: 'fa-bullseye', call: 'fa-thumbs-down', sector: 'fa-layer-group', time: 'fa-hourglass-end' }[s.k] || 'fa-bell') + '"></i>' + esc((s.n ? s.n + ': ' : '') + s.t) + '</div>'; }).join('') : '<div class="muted"><i class="fas fa-circle-check"></i> No sell signals today.</div>') + '</div>' +
            '<div class="pl-fanbox pl-tfan"></div><div class="pl-leg">' + legendHtml(true) + '</div>' +
            '<div class="sx-scroll"><table class="sx-rt pl-htbl"><thead><tr><th>Stock</th><th class="r">Shares</th><th class="r">Bought at</th><th class="r">Now</th><th class="r">Value</th><th class="r">Profit</th><th class="r">Stop</th><th class="r">Target</th><th>Call now</th><th></th></tr></thead><tbody>' +
            p.holdings.map(function (h, k) {
                var now = priceNow(h.sym), c = candOf(h.sym), px = h.sold || now, gain = px != null ? h.qty * (px - h.buy) : null;
                return '<tr data-i="' + k + '"><td><b>' + esc(h.n) + '</b> <span class="muted">' + esc(code(h.sym)) + '</span></td>' +
                    '<td class="r"><input class="pl-in xs" data-e="qty" type="number" min="0" value="' + h.qty + '"' + (h.sold ? ' disabled' : '') + '></td>' +
                    '<td class="r"><input class="pl-in xs" data-e="buy" type="number" min="0" step="0.05" value="' + (+h.buy).toFixed(2) + '"' + (h.sold ? ' disabled' : '') + '></td>' +
                    '<td class="r">' + (h.sold ? '<span title="Sold">sold ' + X.num(h.sold) + '</span>' : now != null ? X.num(now) : '—') + '</td><td class="r">' + (px != null ? esc(inr(h.qty * px)) : '—') + '</td>' +
                    '<td class="r ' + (gain >= 0 ? 'up' : 'down') + '">' + (gain != null ? esc(inr(gain)) + ' <small>' + pct(px / h.buy - 1, 1) + '</small>' : '—') + '</td>' +
                    '<td class="r">' + (h.exit ? X.num(h.exit.stop) : '—') + '</td><td class="r">' + (h.exit && h.exit.target ? X.num(h.exit.target) : '—') + '</td><td>' + (c ? callChip(c.call) : '<span class="muted">—</span>') + '</td>' +
                    '<td>' + (h.sold ? '<a href="#" data-unsell="' + k + '">Undo sale</a>' : '<a href="#" data-sell="' + k + '">Sold</a>') + '</td></tr>';
            }).join('') + '</tbody><tfoot><tr><td colspan="4"><b>Cash</b></td><td class="r">' + esc(inr(p.cash || 0)) + '</td><td colspan="5"></td></tr></tfoot></table></div>' +
            '<p class="muted">Edit the shares and prices to what you really bought. Mark a stock "Sold" at the price you sold it — the plan then counts that money as booked.</p></div>';
        drawFan(box.querySelector('.pl-tfan'), sim, { amount: p.amount, monthly: p.monthly, target: p.goalAdd || p.target, start: p.start, holdFor: p.holdFor, actual: act });
        box.querySelector('.pl-back').onclick = function (e) { e.preventDefault(); OPEN = null; paintSaved(); };
        var mk = box.querySelector('.pl-mark');
        if (mk) mk.onclick = function () { pl.status = 'ACTIVE'; p.boughtDay = today(); p.holdings.forEach(function (h) { var n0 = priceNow(h.sym); if (n0) h.buy = n0; }); persistPlan(pl); paintSaved(); };
        var cl = box.querySelector('.pl-close'); if (cl) cl.onclick = function () { pl.status = 'CLOSED'; persistPlan(pl); paintSaved(); };
        var ro = box.querySelector('.pl-reopen'); if (ro) ro.onclick = function () { pl.status = 'ACTIVE'; persistPlan(pl); paintSaved(); };
        each(box, '[data-e]', function (inp) {
            inp.onchange = function () {
                var h = p.holdings[+inp.closest('tr').getAttribute('data-i')], v = +inp.value;
                if (!(v >= 0)) return;
                h[inp.getAttribute('data-e')] = v; persistPlan(pl); paintSaved();
            };
        });
        each(box, '[data-sell]', function (a) {
            a.onclick = function (e) {
                e.preventDefault();
                var h = p.holdings[+a.getAttribute('data-sell')], now = priceNow(h.sym);
                C.modal({ title: 'Sold ' + h.n, html: '<label class="pl-l">Price you sold at<input class="pl-in pl-sp" type="number" step="0.05" value="' + (now != null ? now.toFixed(2) : '') + '"></label>',
                    buttons: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', click: function (close, back) { var v = +back.querySelector('.pl-sp').value; if (!(v > 0)) return false; h.sold = v; h.soldDay = today(); persistPlan(pl); paintSaved(); } }] });
            };
        });
        each(box, '[data-unsell]', function (a) { a.onclick = function (e) { e.preventDefault(); var h = p.holdings[+a.getAttribute('data-unsell')]; delete h.sold; delete h.soldDay; persistPlan(pl); paintSaved(); }; });
    }

    return {
        mountLauncher: mountLauncher, onShow: onShow, onData: onData, run: run, applyVariant: applyVariant,
        state: function () { return { S: S, RES: RES, VAR: VAR, SAVED: SAVED, OPEN: OPEN, view: view, DATA: DATA, REAL: REAL }; },
        _build: build, _inputs: inputs
    };
})();
