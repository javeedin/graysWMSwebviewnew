/*
 * Internet Search — Buy & sell planner: the New plan wizard (window.ISPW), the "New plan" view of the Buy & sell tab.
 * Loaded after is-plan.js; it uses the planner's own data, plan builder, charts, saving and buying (ISPL's wizApi()).
 * Three steps:
 *   1. Sectors & stocks — one basket. A sector adds its recommended stocks; the search adds any NSE / BSE share (a share the
 *      Sectors tab does not follow yet joins Sectors › My picks, so its prices are read and it gets a call); quick fills: the
 *      planner's picks for your risk level, the top buy calls, the best stock in every sector. The basket shows its health:
 *      buy calls, average score, sectors (a donut), swings, beta.
 *   2. Your goal — how much, the profit you want, by when, a monthly top-up, risk and the market view. What it needs a year,
 *      Nifty's own record and the chance with this basket are worked out as you type (a light simulation of 800 futures).
 *   3. Preview & save — the full simulation (3,000 futures): verdict, chance, how long to stay invested, the fan, the buy list
 *      with shares you can set, the notes. Save it (My plans), paper trade it, record it as bought, or open it in the one-page planner.
 * A plan made here is stored like every other one (DuckDB w2_sx_plans, inp.wiz = true) and My plans tracks it the same way.
 * Information, not investment advice.
 */
var ISPW = (function () {
    'use strict';
    var E = window.ISE, C = window.ISC, P = window.ISPE, esc = E.esc;
    var KEY = 'is.plan.wiz.v1';
    var PAL = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647', '#0ea5e9', '#a16207'], CASH = '#cbd5e1';
    var STEPS = [{ n: 'Sectors & stocks', ic: 'fa-layer-group' }, { n: 'Your goal', ic: 'fa-bullseye' }, { n: 'Preview & save', ic: 'fa-eye' }];
    var A = null, el = null, W = load(), PRE = null, preT = null, live = { res: null, err: '', busy: false, sig: '' }, liveT = null;

    function blank() {
        return { step: 1, basket: [], amount: '10 lakh', target: '5 lakh', years: 2, monthly: '', afterTax: false, risk: 'balanced', market: 'normal', cash: '', locks: {}, name: '', open: '', filt: 'all' };
    }
    function load() {
        try { var o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o && Array.isArray(o.basket)) { o = Object.assign(blank(), o); if (!o.locks || typeof o.locks !== 'object') o.locks = {}; return o; } } catch (e) { /* a new one */ }
        return blank();
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(W)); } catch (e) { /* full */ } }
    function each(box, sel, fn) { if (box) Array.prototype.forEach.call(box.querySelectorAll(sel), fn); }
    function $(sel) { return el ? el.querySelector(sel) : null; }
    function inr(v, full) { return A.inr(v, full); }
    function pct(v, d) { return A.pct(v, d); }
    function code(s) { return A.code(s); }
    function D() { return A ? A.data() : null; }
    function ready() { var d = D(); return !!(d && d.ready); }

    // ─────────────── the basket ───────────────
    function inBasket(sym) { return W.basket.some(function (b) { return b.sym === sym; }); }
    function syms() { return W.basket.map(function (b) { return b.sym; }); }
    /** Add stocks: [{sym, n, k}] (a cand works too) → how many were new. */
    function add(list, via) {
        var n = 0;
        list.forEach(function (x) {
            if (!x || !x.sym || inBasket(x.sym)) return;
            W.basket.push({ sym: x.sym, n: x.n || code(x.sym), k: x.k || '', via: via || 'you', pend: !!x.pend });
            n++;
        });
        if (n) { PRE = null; save(); }
        return n;
    }
    function remove(sym) { W.basket = W.basket.filter(function (b) { return b.sym !== sym; }); delete W.locks[sym]; PRE = null; save(); }
    /** The basket's stocks with their data today (followed and priced) — the rest are still being read or have no prices. */
    function rows() {
        return W.basket.map(function (b) {
            var c = A.candOf(b.sym);
            if (c) { b.k = c.k; b.n = c.n; b.pend = false; b.bad = false; }
            return { b: b, c: c };
        });
    }
    function secName(k) { var s = k && A.secInfo(k); return s ? s.n : k ? k : 'Not followed yet'; }
    function secColors(ks) { var o = {}; ks.forEach(function (k, i) { o[k] = PAL[i % PAL.length]; }); return o; }

    // ─────────────── the plan's inputs ───────────────
    function inpOf() {
        var amount = P.parseAmount(W.amount), target = P.parseTarget(W.target, amount), years = +W.years, monthly = W.monthly ? P.parseAmount(W.monthly) : 0;
        var priced = rows().filter(function (r) { return r.c; }), err = '';
        if (!W.basket.length) err = 'Add at least one stock to the basket';
        else if (!priced.length) err = 'The stocks in the basket have no prices yet — wait a moment, or add followed ones';
        else if (!(amount >= 10000)) err = 'Enter how much to invest — e.g. 10 lakh, 2.5 L, 1 cr (at least ₹10,000)';
        else if (!(target > 0)) err = 'Enter the profit you want — e.g. 5 lakh, or 50%';
        else if (!(years >= 0.5 && years <= 15)) err = 'Choose how long — between 6 months and 15 years';
        else if (W.monthly && monthly == null) err = 'The monthly top-up is not an amount — e.g. 10k, 25,000';
        var locks = {};
        priced.forEach(function (r) { if (W.locks[r.b.sym] != null) locks[r.b.sym] = W.locks[r.b.sym]; });
        var cash = W.cash !== '' && W.cash != null && isFinite(+W.cash) ? Math.min(0.5, Math.max(0, +W.cash / 100)) : null;
        return { err: err, inp: { amount: amount, target: target, years: years, monthly: monthly || 0, risk: W.risk, market: W.market, mode: 'stocks', sectors: [], stocks: syms(), exclude: [], add: [], boost: {},
            locks: locks, maxStocks: null, cash: cash, entry: 'now', afterTax: !!W.afterTax, wiz: true } };
    }
    function goalErr() { var r = inpOf(); return r.err && !/basket|prices yet/.test(r.err) ? r.err : ''; }

    // ─────────────── layout ───────────────
    function init(box, api) {
        el = box; A = api;
        el.innerHTML = '<div class="pw"><div class="pw-steps"></div><div class="pw-body"></div><div class="pw-nav"></div></div>';
    }
    function show() { if (!el) return; paint(); }
    function paint() {
        paintSteps();
        var body = $('.pw-body');
        if (W.step === 1) paint1(body); else if (W.step === 2) paint2(body); else paint3(body);
        paintNav();
    }
    function stepSummary(i) {
        if (i === 1) { var r = rows(), ks = {}; r.forEach(function (x) { if (x.c) ks[x.c.k] = 1; }); return W.basket.length ? W.basket.length + ' stock' + (W.basket.length === 1 ? '' : 's') + ' · ' + Object.keys(ks).length + ' sector' + (Object.keys(ks).length === 1 ? '' : 's') : 'pick what to invest in'; }
        if (i === 2) { var g = inpOf().inp; return g.amount && g.target ? inr(g.amount) + ' → +' + inr(g.target) + ' in ' + P.months(Math.round(g.years * 12)) : 'how much, by when'; }
        return PRE && PRE.res && !PRE.res.empty ? Math.round(PRE.res.sim.pHit * 100) + '% chance · ' + PRE.res.verdict.n : 'the futures, what to buy';
    }
    function canGo(step) {
        if (step >= 2 && !W.basket.length) return 'Add at least one stock first';
        if (step >= 3) { var e = inpOf().err; if (e) return e; }
        return '';
    }
    function go(step) {
        var why = canGo(step);
        if (why && step > W.step) { C.toast(why, 'err'); return; }
        W.step = step; save(); paint();
        var top = $('.pw-steps'); if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    function paintSteps() {
        var box = $('.pw-steps');
        box.innerHTML = STEPS.map(function (s, i) {
            var n = i + 1, st = n < W.step ? 'done' : n === W.step ? 'on' : 'todo', ok = !canGo(n);
            return (i ? '<i class="pw-stl' + (n <= W.step ? ' on' : '') + '"></i>' : '') +
                '<button class="pw-st ' + st + (ok ? '' : ' locked') + '" data-step="' + n + '" title="' + esc(ok ? s.n : canGo(n)) + '"><span class="pw-stn">' + (st === 'done' ? '<i class="fas fa-check"></i>' : n) + '</span>' +
                '<span class="pw-stt"><b><i class="fas ' + s.ic + '"></i> ' + esc(s.n) + '</b><small>' + esc(stepSummary(n)) + '</small></span></button>';
        }).join('') + '<span class="sp"></span>' +
            (W.basket.length || W.step > 1 ? '<button class="btn sm pw-reset" title="Empty the basket and start again (the goal stays)"><i class="fas fa-rotate-left"></i> Start over</button>' : '');
        each(box, '[data-step]', function (b) { b.onclick = function () { go(+b.getAttribute('data-step')); }; });
        var rs = box.querySelector('.pw-reset');
        if (rs) rs.onclick = function () {
            if (W.basket.length && !confirm('Empty the basket and start a new plan?')) return;
            var g = { amount: W.amount, target: W.target, years: W.years, monthly: W.monthly, afterTax: W.afterTax, risk: W.risk, market: W.market };
            W = Object.assign(blank(), g); PRE = null; live = { res: null, err: '', busy: false, sig: '' }; save(); paint();
        };
    }
    function paintNav() {
        var box = $('.pw-nav'), why = canGo(W.step + 1);
        var next = W.step === 1 ? 'Next: your goal' : W.step === 2 ? 'Next: preview the plan' : '';
        box.innerHTML = (W.step > 1 ? '<button class="btn pw-back"><i class="fas fa-arrow-left"></i> Back</button>' : '<span class="muted pw-navt"><i class="fas fa-circle-info"></i> Step 1 of 3 — the plan is made from the stocks in your basket</span>') +
            '<span class="sp"></span>' +
            (W.step < 3 ? (why ? '<span class="pw-navw">' + esc(why) + '</span>' : '') + '<button class="btn btn-primary pw-next"' + (why ? ' disabled' : '') + '>' + esc(next) + ' <i class="fas fa-arrow-right"></i></button>'
                : PRE && PRE.res && !PRE.res.empty ? '<button class="btn pw-paper2"><i class="fas fa-flask"></i> Paper trade</button><button class="btn btn-primary pw-save2"><i class="fas fa-floppy-disk"></i> Save plan</button>' : '');
        var b = box.querySelector('.pw-back'); if (b) b.onclick = function () { go(W.step - 1); };
        var n = box.querySelector('.pw-next'); if (n) n.onclick = function () { go(W.step + 1); };
        var s2 = box.querySelector('.pw-save2'); if (s2) s2.onclick = function () { savePlan(); };
        var p2 = box.querySelector('.pw-paper2'); if (p2) p2.onclick = function () { buy('paper'); };
    }
    /** New prices / calls from the Sectors tab. */
    function onData() {
        if (!el || el.hidden) return;
        if (W.step === 1) { paintBasket(); paintSecs(); paintSteps(); paintNav(); }
        else if (W.step === 2) scheduleLive();
        else if (!PRE) paint();
    }

    // ═══════════════ step 1: sectors & stocks ═══════════════
    function paint1(body) {
        body.innerHTML = '<div class="pw-s1"><div class="pw-main">' +
            '<div class="sx-card pw-find"><div class="sx-h"><b><i class="fas fa-magnifying-glass"></i> Find any stock</b><span class="muted">every NSE share — the followed ones have a call today; any other is added and its prices are read</span></div>' +
            '<div class="pw-sbox"></div>' +
            '<div class="pw-quick"><span class="muted">Quick fill:</span>' +
            '<button class="btn sm" data-fill="planner" title="What the planner itself would pick for your risk level: the growing sectors, the stocks with buy calls"><i class="fas fa-seedling"></i> The planner\'s picks</button>' +
            '<button class="btn sm" data-fill="top" title="The ten strongest buy calls, at most two per sector"><i class="fas fa-trophy"></i> Top buy calls</button>' +
            '<button class="btn sm" data-fill="all" title="The best stock in every sector that has a buy call — a spread over the market"><i class="fas fa-border-all"></i> Best in every sector</button></div></div>' +
            '<div class="sx-card pw-secs"></div></div>' +
            '<aside class="sx-card pw-basket"></aside></div>';
        A.searchBox(body.querySelector('.pw-sbox'), {
            placeholder: 'Search any NSE stock — name or code, e.g. Larsen, LT, NSE:IRCTC, Tata Motors',
            skip: inBasket,
            pick: function (it) {
                if (it.cand) { add([it.cand], 'search'); C.toast(it.cand.n + ' added', 'ok'); paintBasket(); paintSecs(); paintSteps(); paintNav(); return; }
                add([{ sym: it.sym, n: it.n, pend: true }], 'search');
                C.toast(it.n + ' added — reading its prices…');
                paintBasket(); paintSteps(); paintNav();
                A.followStock(it.sym, it).then(function () {
                    var b = W.basket.filter(function (x) { return x.sym === it.sym; })[0], c = A.candOf(it.sym);
                    if (b) { b.pend = false; b.bad = !c; save(); }
                    var fn = A.followNote(it.sym, it.n);
                    C.toast(fn.text, fn.ok ? 'ok' : 'err');
                    if (W.step === 1) { paintBasket(); paintSecs(); }
                    paintSteps(); paintNav();
                }, function (e) { C.toast(e.message, 'err'); });
            }
        });
        each(body, '[data-fill]', function (b) { b.onclick = function () { quickFill(b.getAttribute('data-fill')); }; });
        paintSecs(); paintBasket();
    }
    function quickFill(k) {
        var d = D();
        if (!d || !d.ready) { C.toast('The sector prices are still being read', 'err'); return; }
        var list = [];
        if (k === 'top') {
            var per = {};
            list = d.cands.filter(function (c) { return c.tone > 0; }).sort(function (a, b) { return b.score - a.score; }).filter(function (c) { per[c.k] = (per[c.k] || 0) + 1; return per[c.k] <= 2; }).slice(0, 10);
        } else {
            var pk = P.pickStocks(d.cands, P.rankSectors(d.secs, W.risk), { risk: W.risk, mode: k === 'all' ? 'all' : 'auto' });
            list = pk.picks;
        }
        var n = add(list, k);
        C.toast(n ? 'Added ' + n + ' stock' + (n === 1 ? '' : 's') : 'They are in the basket already', n ? 'ok' : '');
        paintBasket(); paintSecs(); paintSteps(); paintNav();
    }
    function strengthCol(v) { return v == null ? '#94a3b8' : v >= 62 ? '#047857' : v >= 50 ? '#0f766e' : v >= 40 ? '#b45309' : '#b91c1c'; }
    function paintSecs() {
        var box = $('.pw-secs');
        if (!box) return;
        var d = D();
        if (!d || !d.ready) { box.innerHTML = '<div class="pw-wait"><i class="fas fa-circle-notch fa-spin"></i> Reading the sector prices and the stock calls — the sectors appear as soon as they are in. You can search for stocks meanwhile.</div>'; return; }
        var ranked = P.rankSectors(d.secs, W.risk), cnt = {};
        W.basket.forEach(function (b) { var c = A.candOf(b.sym); if (c) cnt[c.k] = (cnt[c.k] || 0) + 1; });
        var shown = ranked.filter(function (s) { var i = A.secInfo(s.k); return W.filt === 'grow' ? s.eligible : W.filt === 'buy' ? i && i.buys > 0 : W.filt === 'mine' ? cnt[s.k] : true; });
        box.innerHTML = '<div class="sx-h"><b><i class="fas fa-layer-group"></i> Sectors</b><span class="muted">strongest first — growth, earnings, movement, season · click one to see its stocks</span><span class="sp"></span>' +
            '<div class="seg pw-filt">' + [['all', 'All ' + ranked.length], ['grow', 'Growing'], ['buy', 'With buy calls'], ['mine', 'In my basket']].map(function (f) { return '<button data-filt="' + f[0] + '" class="' + (W.filt === f[0] ? 'on' : '') + '">' + esc(f[1]) + '</button>'; }).join('') + '</div></div>' +
            '<div class="pw-sgrid">' + (shown.length ? shown.map(function (s) {
                var i = A.secInfo(s.k) || {}, on = W.open === s.k, col = strengthCol(s.strength);
                return '<button class="pw-sc' + (on ? ' on' : '') + (cnt[s.k] ? ' has' : '') + '" data-sec="' + esc(s.k) + '" title="' + esc(s.why.map(function (w) { return w.t; }).join(' · ')) + '">' +
                    '<span class="pw-sct"><b>' + esc(s.n) + '</b><span class="pw-scn" style="color:' + col + '">' + (s.strength == null ? '—' : s.strength) + '</span></span>' +
                    '<span class="pw-scbar"><i style="width:' + Math.max(4, s.strength || 0) + '%;background:' + col + '"></i></span>' +
                    '<span class="pw-scm">' + (i.dir > 0 ? '<span class="up"><i class="fas fa-arrow-trend-up"></i> up</span>' : i.dir < 0 ? '<span class="down"><i class="fas fa-arrow-trend-down"></i> down</span>' : '<span class="muted">—</span>') +
                    '<span>' + (i.buys || 0) + ' buy' + (i.buys === 1 ? '' : 's') + '</span>' + (i.quad ? '<span class="muted">' + esc(i.quad) + '</span>' : '') + (s.eligible ? '<span class="pw-grow" title="A growing sector today"><i class="fas fa-seedling"></i></span>' : '') + '</span>' +
                    (cnt[s.k] ? '<span class="pw-scin"><i class="fas fa-basket-shopping"></i> ' + cnt[s.k] + '</span>' : '') + '</button>';
            }).join('') : '<div class="muted pw-none">No sector matches this filter.</div>') + '</div>' +
            (W.open && ranked.some(function (s) { return s.k === W.open; }) ? '<div class="pw-secp"></div>' : '');
        each(box, '[data-filt]', function (b) { b.onclick = function () { W.filt = b.getAttribute('data-filt'); save(); paintSecs(); }; });
        each(box, '[data-sec]', function (b) {
            b.onclick = function () {
                var k = b.getAttribute('data-sec');
                W.open = W.open === k ? '' : k; save(); paintSecs();
                var p = $('.pw-secp'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            };
        });
        if ($('.pw-secp')) paintSecPanel(ranked.filter(function (s) { return s.k === W.open; })[0]);
    }
    function paintSecPanel(s) {
        var box = $('.pw-secp'), d = D(), info = A.secInfo(s.k) || {};
        var list = P.sectorStocks(d.cands, s.k, { risk: W.risk }), okL = list.filter(function (x) { return x.ok; }), inB = list.filter(function (x) { return inBasket(x.sym); });
        box.innerHTML = '<div class="pw-sph"><b>' + esc(s.n) + '</b>' + (info.callN ? ' <span class="muted">' + esc(info.callN) + '</span>' : '') +
            '<span class="pw-why">' + s.why.map(function (w) { return '<span class="pw-wc g' + (w.g > 0 ? 'p' : w.g < 0 ? 'n' : 'z') + '">' + esc(w.t) + '</span>'; }).join('') + '</span><span class="sp"></span>' +
            (okL.some(function (x) { return !inBasket(x.sym); }) ? '<button class="btn sm btn-primary pw-addrec"><i class="fas fa-plus"></i> Add the ' + okL.length + ' recommended</button>' : '') +
            (inB.length ? '<button class="btn sm pw-rmsec"><i class="fas fa-minus"></i> Take out its ' + inB.length + '</button>' : '') +
            '<button class="btn sm pw-close" title="Close"><i class="fas fa-xmark"></i></button></div>' +
            (list.length ? '<div class="sx-scroll"><table class="sx-rt pw-stab"><thead><tr><th></th><th>Stock</th><th>Call</th><th class="r">Price</th><th class="r" title="The last three months">3 months</th><th class="r" title="How much it swings in a year · beta: how much it moves with Nifty">Swings · beta</th><th>For your risk level</th></tr></thead><tbody>' +
                list.map(function (x) {
                    var c = A.candOf(x.sym) || {}, on = inBasket(x.sym);
                    return '<tr class="' + (on ? 'on' : '') + (x.ok ? '' : ' off') + '"><td><button class="pw-tg' + (on ? ' on' : '') + '" data-tg="' + esc(x.sym) + '" title="' + (on ? 'Take it out of the basket' : 'Put it in the basket') + '"><i class="fas ' + (on ? 'fa-check' : 'fa-plus') + '"></i></button></td>' +
                        '<td><a href="#" class="pw-stk" data-sym="' + esc(x.sym) + '"><b>' + esc(x.n) + '</b></a> <span class="muted">' + esc(code(x.sym)) + '</span></td>' +
                        '<td>' + A.callChip(c.call) + ' <small class="muted">' + x.score + '</small></td><td class="r">' + (c.price != null ? esc(window.ISXE.num(c.price)) : '—') + '</td>' +
                        '<td class="r ' + (c.ret3 > 0 ? 'up' : c.ret3 < 0 ? 'down' : '') + '">' + (c.ret3 != null ? (c.ret3 > 0 ? '+' : '') + pct(c.ret3, 0) : '—') + '</td>' +
                        '<td class="r">' + (c.vol != null ? pct(c.vol, 0) : '—') + (c.beta != null ? ' <small class="muted">β' + c.beta.toFixed(2) + '</small>' : '') + '</td>' +
                        '<td>' + (x.ok ? '<span class="up"><i class="fas fa-circle-check"></i> recommended</span>' : '<small class="muted">' + esc(x.why) + '</small>') + '</td></tr>';
                }).join('') + '</tbody></table></div>' : '<p class="muted">No stock with prices in this sector yet.</p>') +
            (!okL.length && list.length ? '<p class="muted"><i class="fas fa-circle-info"></i> None of its stocks passes the rules for ' + esc((P.RISK[W.risk] || P.RISK.balanced).n.toLowerCase()) + ' risk today — you can still add any of them.</p>' : '');
        box.querySelector('.pw-close').onclick = function () { W.open = ''; save(); paintSecs(); };
        var ar = box.querySelector('.pw-addrec'); if (ar) ar.onclick = function () { var n = add(okL.map(function (x) { return A.candOf(x.sym); }), 'sector'); C.toast('Added ' + n + ' from ' + s.n, 'ok'); refresh1(); };
        var rs = box.querySelector('.pw-rmsec'); if (rs) rs.onclick = function () { inB.forEach(function (x) { remove(x.sym); }); refresh1(); };
        each(box, '[data-tg]', function (b) { b.onclick = function () { var sym = b.getAttribute('data-tg'); if (inBasket(sym)) remove(sym); else add([A.candOf(sym)], 'sector'); refresh1(); }; });
        each(box, '.pw-stk', function (a) { a.onclick = function (e) { e.preventDefault(); if (window.ISXR && ISXR.openStock) ISXR.openStock(a.getAttribute('data-sym'), s.k); }; });
    }
    function refresh1() { paintSecs(); paintBasket(); paintSteps(); paintNav(); }
    function donut(parts) {
        var tot = parts.reduce(function (a, p) { return a + p.v; }, 0); if (!tot) return '';
        var r = 34, c = 2 * Math.PI * r, off = 0;
        return '<svg class="pw-donut" width="92" height="92" viewBox="0 0 92 92" role="img" aria-label="The basket by sector">' + parts.map(function (p) {
            var len = c * p.v / tot, s = '<circle cx="46" cy="46" r="' + r + '" fill="none" stroke="' + p.col + '" stroke-width="14" stroke-dasharray="' + len.toFixed(2) + ' ' + (c - len).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 46 46)"><title>' + esc(p.n + ': ' + p.v) + '</title></circle>';
            off += len; return s;
        }).join('') + '<text x="46" y="44" text-anchor="middle" font-size="18" font-weight="800" fill="#0f172a">' + parts.length + '</text><text x="46" y="60" text-anchor="middle" font-size="9.5" fill="#64748b">sector' + (parts.length === 1 ? '' : 's') + '</text></svg>';
    }
    function avg(a) { var v = a.filter(function (x) { return x != null && isFinite(x); }); return v.length ? v.reduce(function (s, x) { return s + x; }, 0) / v.length : null; }
    function paintBasket() {
        var box = $('.pw-basket');
        if (!box) return;
        var rr = rows(), by = {}, order = [];
        rr.forEach(function (r) { var k = r.c ? r.c.k : ''; if (!by[k]) { by[k] = []; order.push(k); } by[k].push(r); });
        order.sort(function (a, b) { return (a ? 0 : 1) - (b ? 0 : 1) || by[b].length - by[a].length; });
        var ks = order.filter(Boolean), cols = secColors(ks), priced = rr.filter(function (r) { return r.c; });
        if (!rr.length) {
            box.innerHTML = '<div class="sx-h"><b><i class="fas fa-basket-shopping"></i> Your basket</b></div><div class="pw-empty"><i class="fas fa-basket-shopping"></i><p>Empty for now.</p><p class="muted">Open a sector and add its recommended stocks, search for any NSE share, or use a quick fill. Mix them as you like — the planner then sizes each one.</p></div>';
            return;
        }
        var buys = priced.filter(function (r) { return r.c.tone > 0; }).length, sells = priced.filter(function (r) { return r.c.tone < 0; });
        var sc = avg(priced.map(function (r) { return r.c.score; })), vol = avg(priced.map(function (r) { return r.c.vol; })), beta = avg(priced.map(function (r) { return r.c.beta; }));
        var top = ks.length ? Math.max.apply(null, ks.map(function (k) { return by[k].length; })) / priced.length : 0;
        var spread = ks.length >= 4 && top <= 0.35 ? { n: 'Well spread', t: 'ok' } : ks.length >= 2 && top <= 0.6 ? { n: 'Focused', t: 'mid' } : { n: 'Concentrated', t: 'bad' };
        var warn = [];
        if (sells.length) warn.push(sells.length + ' with a Reduce / Sell call today: ' + sells.map(function (r) { return r.c.n; }).join(', '));
        if (priced.length && ks.length === 1) warn.push('All in one sector — the plan rises and falls with ' + secName(ks[0]));
        if (priced.length > 25) warn.push(priced.length + ' stocks — more than 25 makes small positions');
        var pend = rr.filter(function (r) { return !r.c; });
        box.innerHTML = '<div class="sx-h"><b><i class="fas fa-basket-shopping"></i> Your basket</b><span class="muted">' + rr.length + ' stock' + (rr.length === 1 ? '' : 's') + '</span><span class="sp"></span><button class="btn sm pw-clear" title="Empty the basket"><i class="fas fa-trash-can"></i></button></div>' +
            (priced.length ? '<div class="pw-health">' + donut(ks.map(function (k) { return { n: secName(k), v: by[k].length, col: cols[k] }; })) +
                '<div class="pw-hk"><div><span>Buy calls</span><b>' + buys + ' / ' + priced.length + '</b></div><div><span>Average score</span><b>' + (sc != null ? Math.round(sc) : '—') + '</b></div>' +
                '<div><span>Swings a year</span><b>' + (vol != null ? pct(vol, 0) : '—') + '</b></div><div><span>Beta</span><b>' + (beta != null ? beta.toFixed(2) : '—') + '</b></div>' +
                '<div class="pw-spread ' + spread.t + '"><span>Spread</span><b>' + spread.n + '</b></div></div></div>' : '') +
            '<div class="pw-bl">' + order.map(function (k) {
                return '<div class="pw-bg"><div class="pw-bgh"><i style="background:' + (k ? cols[k] : CASH) + '"></i>' + esc(secName(k)) + ' <small class="muted">' + by[k].length + '</small></div>' +
                    by[k].map(function (r) {
                        var c = r.c;
                        var why = !c && r.b.bad ? A.followNote(r.b.sym, r.b.n).text : '';
                        var pi = window.ISX && ISX.priceInfo ? ISX.priceInfo(r.b.sym) : null, web = pi && /website/.test(pi.src || '') ? pi.src : '';
                        return '<div class="pw-bi"><span class="pw-bin"><b title="' + esc(c ? c.n : r.b.n) + '">' + esc(c ? c.n : r.b.n) + '</b><small class="muted" title="Code ' + esc(code(r.b.sym)) + ' on the ' + A.exOf(r.b.sym) + (web ? ' · prices from the ' + web : '') + '">' +
                            esc(code(r.b.sym)) + ' · ' + A.exOf(r.b.sym) + (web ? ' · ' + esc(web) : '') + A.newTag(c) + '</small></span><span class="sp"></span>' +
                            (c ? A.callChip(c.call) + ' <small class="muted">' + c.score + '</small>' : r.b.bad ? '<small class="pl-bad" title="' + esc(why) + '">no prices yet</small>' : '<small class="muted"><i class="fas fa-circle-notch fa-spin"></i> reading prices</small>') +
                            '<button class="pw-rm" data-rm="' + esc(r.b.sym) + '" title="Take it out"><i class="fas fa-xmark"></i></button></div>';
                    }).join('') + '</div>';
            }).join('') + '</div>' +
            (warn.length ? '<ul class="pl-notes pl-warn">' + warn.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>' : '') +
            (pend.length ? '<p class="muted pw-pend"><i class="fas fa-circle-info"></i> ' + pend.length + ' still without prices — the plan uses the others; they join as soon as their prices are in.</p>' : '');
        each(box, '[data-rm]', function (b) { b.onclick = function () { remove(b.getAttribute('data-rm')); refresh1(); }; });
        box.querySelector('.pw-clear').onclick = function () { if (!confirm('Empty the basket?')) return; W.basket = []; W.locks = {}; PRE = null; save(); refresh1(); };
    }

    // ═══════════════ step 2: your goal ═══════════════
    function paint2(body) {
        var risk = Object.keys(P.RISK).map(function (k) { var r = P.RISK[k]; return '<button class="pw-rk' + (W.risk === k ? ' on' : '') + '" data-risk="' + k + '"><b>' + esc(r.n) + '</b><small>' + esc(r.why) + '</small></button>'; }).join('');
        var mkt = Object.keys(P.MARKET).map(function (k) { return '<button data-mkt="' + k + '" class="' + (W.market === k ? 'on' : '') + '" title="Nifty ' + pct(P.MARKET[k].r, 0) + ' a year over your period">' + P.MARKET[k].n + ' ' + Math.round(P.MARKET[k].r * 100) + '%</button>'; }).join('');
        body.innerHTML = '<div class="pw-s2"><div class="sx-card pw-goal">' +
            '<div class="pw-gf"><label class="pl-l">Invest<input class="pl-in" data-f="amount" placeholder="10 lakh" autocomplete="off"><small class="pl-hint" data-h="amount"></small></label>' +
            '<div class="pw-ch">' + ['1 lakh', '5 lakh', '10 lakh', '25 lakh', '50 lakh', '1 cr'].map(function (v) { return '<button class="pl-chip" data-set="amount" data-v="' + v + '">' + v + '</button>'; }).join('') + '</div></div>' +
            '<div class="pw-gf"><label class="pl-l">Profit you want<input class="pl-in" data-f="target" placeholder="5 lakh or 50%" autocomplete="off"><small class="pl-hint" data-h="target"></small></label>' +
            '<div class="pw-ch">' + ['25%', '50%', '100%', '1 lakh', '5 lakh'].map(function (v) { return '<button class="pl-chip" data-set="target" data-v="' + v + '">+' + v + '</button>'; }).join('') + '</div>' +
            '<label class="pl-chk"><input type="checkbox" data-c="afterTax"> the profit is after tax and costs</label></div>' +
            '<div class="pw-gf"><div class="pl-l">In<div class="pl-yrs"><div class="seg pw-yseg">' + [1, 2, 3, 5, 10].map(function (y) { return '<button data-y="' + y + '">' + y + (y === 1 ? ' year' : ' years') + '</button>'; }).join('') + '</div>' +
            '<input class="pl-in sm" data-f="years" type="number" min="0.5" max="15" step="0.5" title="Years"></div></div></div>' +
            '<div class="pw-gf"><label class="pl-l"><span>Add every month <span class="muted">(optional)</span></span><input class="pl-in" data-f="monthly" placeholder="e.g. 10k" autocomplete="off"><small class="pl-hint" data-h="monthly"></small></label></div>' +
            '<div class="pw-gf"><div class="pl-l">Risk</div><div class="pw-risk">' + risk + '</div></div>' +
            '<div class="pw-gf"><div class="pl-l">Market over your period</div><div class="seg pw-mkt">' + mkt + '</div><small class="pl-hint">Your view of Nifty a year — each stock\'s expected growth starts from it (its beta, call and sector on top)</small></div>' +
            '<div class="pw-gf"><label class="pl-l"><span>Keep in cash (%) <span class="muted">— empty = the planner decides</span></span><input class="pl-in sm" data-f="cash" type="number" min="0" max="50" step="1" placeholder="auto"></label></div>' +
            '</div><div class="sx-card pw-live"></div></div>';
        each(body, '[data-f]', function (i) {
            var k = i.getAttribute('data-f'); i.value = W[k] == null ? '' : W[k];
            i.oninput = function () { W[k] = i.value; if (k === 'years') syncYears(body); PRE = null; save(); hints2(body); scheduleLive(); paintSteps(); paintNav(); };
            i.onkeydown = function (e) { if (e.key === 'Enter' && !canGo(3)) go(3); };
        });
        each(body, '[data-set]', function (b) { b.onclick = function () { var k = b.getAttribute('data-set'); W[k] = b.getAttribute('data-v'); body.querySelector('[data-f="' + k + '"]').value = W[k]; PRE = null; save(); hints2(body); scheduleLive(); paintSteps(); paintNav(); }; });
        each(body, '[data-c]', function (c) { var k = c.getAttribute('data-c'); c.checked = !!W[k]; c.onchange = function () { W[k] = c.checked; PRE = null; save(); hints2(body); scheduleLive(); }; });
        each(body, '[data-y]', function (b) { b.onclick = function () { W.years = +b.getAttribute('data-y'); body.querySelector('[data-f="years"]').value = W.years; syncYears(body); PRE = null; save(); hints2(body); scheduleLive(); paintSteps(); }; });
        each(body, '[data-risk]', function (b) { b.onclick = function () { W.risk = b.getAttribute('data-risk'); each(body, '[data-risk]', function (x) { x.classList.toggle('on', x === b); }); PRE = null; save(); scheduleLive(); }; });
        each(body, '[data-mkt]', function (b) { b.onclick = function () { W.market = b.getAttribute('data-mkt'); each(body, '[data-mkt]', function (x) { x.classList.toggle('on', x === b); }); PRE = null; save(); scheduleLive(); }; });
        syncYears(body); hints2(body); scheduleLive();
        var f = body.querySelector('[data-f="amount"]'); if (f && !W.amount) f.focus();
    }
    function syncYears(body) { each(body, '[data-y]', function (b) { b.classList.toggle('on', +b.getAttribute('data-y') === +W.years); }); }
    function hints2(body) {
        var a = P.parseAmount(W.amount), t = P.parseTarget(W.target, a), m = W.monthly ? P.parseAmount(W.monthly) : null;
        function h(k, v) { var x = body.querySelector('[data-h="' + k + '"]'); if (x) x.innerHTML = v; }
        h('amount', a != null ? esc(inr(a, true)) + (a >= 1e5 ? ' · ' + esc(inr(a)) : '') : W.amount ? '<span class="pl-bad">not an amount — try 10 lakh, 2.5 L, 1 cr</span>' : '');
        h('target', t != null ? esc(inr(t, true)) + (a ? ' · ' + pct(t / a, 0) + ' of what you invest' : '') : W.target ? '<span class="pl-bad">not an amount — try 5 lakh or 50%</span>' : '');
        h('monthly', m != null ? esc(inr(m, true)) + ' a month' : W.monthly ? '<span class="pl-bad">not an amount</span>' : '');
    }
    function scheduleLive() { clearTimeout(liveT); live.busy = true; paintLive(); liveT = setTimeout(runLive, 450); }
    function runLive() {
        var r = inpOf(), d = D();
        if (r.err) { live = { res: null, err: r.err, busy: false, sig: '' }; paintLive(); return; }
        if (!d || !d.ready) { live = { res: null, err: '', busy: true, sig: '' }; paintLive(); return; }
        var sig = JSON.stringify(r.inp) + '|' + d.key;
        if (sig === live.sig && live.res) { live.busy = false; paintLive(); return; }
        setTimeout(function () {
            try { live.res = A.build(r.inp, { light: true, paths: 800 }); live.err = ''; live.sig = sig; } catch (e) { live.res = null; live.err = e.message; }
            live.busy = false; paintLive();
        }, 15);
    }
    function paintLive() {
        var box = $('.pw-live');
        if (!box || W.step !== 2) return;
        var r = inpOf(), n = r.inp.amount && r.inp.target && r.inp.years ? P.needed(r.inp) : null, gerr = goalErr();
        var lvl = !n || n.rate == null ? '' : n.rate <= 0.1 ? 'ok' : n.rate <= 0.16 ? 'mid' : n.rate <= 0.25 ? 'hi' : 'xhi';
        var real = n && n.rate != null ? A.realityOf(n.rate, r.inp.years, paintLive) : null;
        var html = '<div class="sx-h"><b><i class="fas fa-gauge-high"></i> As you type</b><span class="muted">with the ' + W.basket.length + ' stock' + (W.basket.length === 1 ? '' : 's') + ' in your basket</span></div>';
        if (gerr || !n) html += '<p class="pl-bad">' + esc(gerr || 'Enter the amount, the profit and how long') + '</p>';
        else {
            html += '<div class="pw-need"><div class="pl-needv ' + lvl + '"><span>Needs</span><b>' + pct(n.rate, 1) + '</b><span>a year</span></div><div>' + esc(inr(n.invested)) + ' → <b>' + esc(inr(n.goal)) + '</b> by ' + esc(A.monthDate(A.today(), n.n)) + '. ' +
                ({ ok: 'In line with what the market has usually given.', mid: 'Above the market\'s usual pace — stock picking has to help.', hi: 'Well above the market\'s usual pace — a stretch.', xhi: 'Far above what markets usually give — very unlikely without big risks.' }[lvl] || '') +
                (real ? '<div class="pw-real"><i class="fas fa-landmark"></i> Nifty grew ' + pct(n.rate, 0) + '+ a year in <b>' + Math.round(real.share * 100) + '%</b> of all ' + real.years + '-year periods since ' + real.from + ' (typical ' + pct(real.p50, 0) + ')</div>' : '') + '</div></div>';
            var res = live.res;
            if (live.err && !live.busy) html += '<p class="pl-bad">' + esc(live.err) + '</p>';
            else if (res && res.empty) html += '<p class="pl-bad">None of the basket\'s stocks can be planned — ' + esc((res.pk.notes || []).join(' · ') || 'they have no prices yet') + '</p>';
            else if (res) {
                var s = res.sim, hf = A.holdFor(res), g50 = A.rateTo(s.atH.p50, res), v = res.verdict;
                html += '<div class="pw-lv' + (live.busy ? ' busy' : '') + '">' + A.ringSvg(s.pHit, v.tone, 104) + '<div class="pw-lvt"><span class="pl-verd v' + v.tone + '">' + esc(v.n) + '</span>' +
                    '<div class="pw-lvh">' + Math.round(s.pHit * 100) + '% chance of +' + esc(inr(r.inp.target)) + (r.inp.afterTax ? ' after tax' : '') + ' by ' + esc(A.monthDate(res.start, n.n)) + '</div>' +
                    '<div class="pw-gap">' + gapBar(n.rate, g50) + '</div>' +
                    '<div class="muted">' + (hf ? 'Stay invested about <b>' + P.months(hf) + '</b>' : 'Fewer than ' + Math.round(A.conf() * 100) + '% reach it within ' + P.months(s.M)) + ' · worst 1 in 20 ' + esc(inr(s.atH.p5)) + ' · chance of a loss ' + Math.round(s.pLoss * 100) + '%</div></div></div>' +
                    '<p class="muted pw-rough"><i class="fas fa-circle-info"></i> A quick estimate from 800 futures — the preview runs 3,000 and lists what to buy.</p>';
            } else html += '<div class="pw-wait"><i class="fas fa-circle-notch fa-spin"></i> ' + (ready() ? 'Working out the chance…' : 'Reading the sector prices — the chance appears as soon as they are in') + '</div>';
        }
        box.innerHTML = html;
    }
    /** Two bars: what the goal needs a year against what this basket typically grows. */
    function gapBar(need, grow) {
        if (need == null || grow == null) return '';
        var mx = Math.max(0.05, need, grow) * 1.15, w = function (v) { return Math.max(2, Math.min(100, v / mx * 100)).toFixed(1); }, ok = grow >= need;
        return '<div class="pw-gb"><span>Needs</span><i class="need" style="width:' + w(need) + '%"></i><b>' + pct(need, 1) + '</b></div>' +
            '<div class="pw-gb"><span>Typically grows</span><i class="' + (ok ? 'ok' : 'short') + '" style="width:' + w(Math.max(0, grow)) + '%"></i><b>' + pct(grow, 1) + '</b></div>';
    }

    // ═══════════════ step 3: preview & save ═══════════════
    function paint3(body) {
        var r = inpOf(), d = D();
        if (r.err) { body.innerHTML = '<div class="sx-card"><p class="pl-bad">' + esc(r.err) + '</p></div>'; return; }
        if (!d || !d.ready) { body.innerHTML = '<div class="sx-card pw-wait"><i class="fas fa-circle-notch fa-spin"></i> Reading the sector prices and the stock calls — the preview is made as soon as they are in.</div>'; return; }
        var sig = JSON.stringify(r.inp) + '|' + d.key;
        if (PRE && PRE.sig === sig) { draw3(body); return; }
        body.innerHTML = '<div class="sx-card pw-wait"><i class="fas fa-circle-notch fa-spin"></i> Simulating 3,000 futures for your basket…</div>';
        setTimeout(function () {
            try { PRE = { sig: sig, res: A.build(r.inp) }; } catch (e) { PRE = null; body.innerHTML = '<div class="sx-card"><p class="pl-bad">' + esc(e.message) + '</p></div>'; return; }
            if (W.step === 3) { draw3(body); paintSteps(); paintNav(); }
        }, 30);
    }
    function defName(res) {
        var i = res.inp, secs = {}; res.picks.forEach(function (p) { secs[p.sn] = 1; });
        var sn = Object.keys(secs);
        return (sn.length === 1 ? sn[0] : sn.length === 2 ? sn.join(' & ') : res.picks.length + ' stocks') + ' · ' + inr(i.amount) + ' → +' + inr(i.target) + ' in ' + P.months(res.need.n);
    }
    function draw3(body) {
        var res = PRE.res;
        if (res.empty) {
            body.innerHTML = '<div class="sx-card pl-intro"><h3><i class="fas fa-triangle-exclamation"></i> Nothing to invest in</h3><ul class="pl-notes">' + (res.pk.notes.length ? res.pk.notes : ['None of the basket\'s stocks has prices yet']).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
            return;
        }
        var s = res.sim, n = res.need, i = res.inp, v = res.verdict, hf = A.holdFor(res), by = A.monthDate(res.start, n.n), g50 = A.rateTo(s.atH.p50, res), g25 = A.rateTo(s.atH.p25, res), g75 = A.rateTo(s.atH.p75, res);
        if (!W.name) W.name = '';
        body.innerHTML =
            '<div class="sx-card pw-hero"><div class="pl-hgrid">' + A.ringSvg(s.pHit, v.tone) +
            '<div class="pl-htxt"><div class="pl-verdrow"><div class="pl-verd v' + v.tone + '">' + esc(v.n) + '</div></div>' +
            '<div class="pl-head">' + Math.round(s.pHit * 100) + '% chance of ' + esc(inr(i.target)) + ' profit' + (i.afterTax ? ' after tax' : '') + ' by ' + esc(by) + '</div>' +
            '<div class="pl-sub">' + (hf ? 'Stay invested about <b>' + P.months(hf) + '</b> (to ' + esc(A.monthDate(res.start, hf)) + '): by then ' + Math.round(A.conf() * 100) + '% of the futures reach your goal' + (s.medHit ? '; half get there by ' + P.months(s.medHit) : '') + '.' : 'Even in ' + P.months(s.M) + ' fewer than ' + Math.round(A.conf() * 100) + '% of the futures reach the goal — a longer time, a smaller profit or a bolder basket would help.') + ' ' + esc(v.t.charAt(0).toUpperCase() + v.t.slice(1)) + '.</div>' +
            '<div class="pw-gap wide">' + gapBar(n.rate, g50) + '</div></div></div>' +
            '<div class="pl-tiles">' +
            A.tile('Needs', pct(n.rate, 1), 'a year, every year', g50 != null ? (g50 >= n.rate ? 'ok' : g50 > n.rate - 0.05 ? 'mid' : 'bad') : '') +
            A.tile('Typically grows', pct(g50, 1), 'a year · 1 in 4 below ' + pct(g25, 0) + ', 1 in 4 above ' + pct(g75, 0), '') +
            A.tile('Typical value on ' + by, inr(s.atH.p50), 'invested ' + inr(s.atH.invested) + ' · profit ' + inr(s.atH.profit.p50), '') +
            A.tile('Worst 1 in 20 on ' + by, inr(s.atH.p5), s.atH.p5 < s.atH.invested ? 'a loss of ' + inr(s.atH.invested - s.atH.p5) : 'still above what you put in', s.atH.p5 < s.atH.invested ? 'bad' : 'ok') +
            A.tile('Falls on the way', pct(s.dd.med, 0), 'a typical drop from a high · 1 in 10 see ' + pct(s.dd.p10, 0), '') +
            A.tile('Chance of a loss on ' + by, Math.round(s.pLoss * 100) + '%', 'worth less than you put in', s.pLoss > 0.25 ? 'bad' : s.pLoss > 0.12 ? 'mid' : 'ok') +
            (res.taxAt ? A.tile('Tax + costs at the typical result', inr(res.taxAt.tax + res.taxAt.cost), n.n >= 12 ? 'long-term gains tax' : 'short-term gains tax', '') : '') + '</div></div>' +
            '<div class="pw-row"><div class="sx-card pw-fan"><div class="sx-h"><b>Your money over time</b><span class="muted">' + s.P.toLocaleString() + ' simulated futures · hover for any month</span></div><div class="pw-fanbox"></div><div class="pl-leg"></div></div>' +
            '<div class="sx-card pw-keep"><div class="sx-h"><b><i class="fas fa-floppy-disk"></i> Keep it</b></div>' +
            '<label class="pl-l">Name<input class="pl-in pw-nm" value="' + esc(W.name || defName(res)) + '"></label>' +
            '<div class="pw-acts"><button class="btn btn-primary pw-save"><i class="fas fa-floppy-disk"></i> Save plan</button>' +
            '<button class="btn pw-paper" title="Buy these shares on paper at ' + esc('the last close') + ' and follow them day by day — the plan is locked once you confirm"><i class="fas fa-flask"></i> Paper trade</button>' +
            '<button class="btn pw-real" title="You bought them for real: enter the shares and prices you paid — the plan is locked"><i class="fas fa-indian-rupee-sign"></i> I bought it</button></div>' +
            '<p class="muted">Saved plans are in <b>My plans</b>: what it would be worth if bought today, sell signals, and whether you are ahead of the plan.</p>' +
            '<button class="btn sm pw-full" title="The one-page planner: what-ifs, high-growth boosters, protection (hedges) and the backtest for this basket"><i class="fas fa-up-right-from-square"></i> Open in the one-page planner</button></div></div>' +
            '<div class="sx-card pw-buy"></div>';
        A.drawFan(body.querySelector('.pw-fanbox'), s, { amount: i.amount, monthly: i.monthly, target: A.goalValue(res) - n.invested, start: res.start, holdFor: hf });
        body.querySelector('.pl-leg').innerHTML = A.legendHtml(false);
        body.querySelector('.pw-nm').oninput = function () { W.name = this.value; save(); };
        body.querySelector('.pw-save').onclick = function () { savePlan(); };
        body.querySelector('.pw-paper').onclick = function () { buy('paper'); };
        body.querySelector('.pw-real').onclick = function () { buy('real'); };
        body.querySelector('.pw-full').onclick = function () { A.toPlanner(i); };
        paintBuy();
    }
    function paintBuy() {
        var box = $('.pw-buy');
        if (!box || !PRE || !PRE.res || PRE.res.empty) return;
        var res = PRE.res, w = res.alloc.w, base = res.wBase || w, i = res.inp, ord = res.orders, cashW = Math.max(0, res.alloc.cash);
        var ks = []; res.picks.forEach(function (p) { if (ks.indexOf(p.k) < 0) ks.push(p.k); });
        var cols = secColors(ks), by = {};
        res.picks.forEach(function (p, k) { by[p.k] = (by[p.k] || 0) + w[k]; });
        var nL = Object.keys(i.locks || {}).length, tot = cashW + w.reduce(function (a, x) { return a + x; }, 0);
        var notes = (res.mix ? res.mix.notes.concat(res.mix.warn || []) : []).concat(res.pk.notes, res.alloc.notes);
        box.innerHTML = '<div class="sx-h"><b>What to buy</b><span class="muted">' + res.picks.length + ' stocks · ' + esc((P.RISK[i.risk] || P.RISK.balanced).n) + ' risk · shares sized by score and steadiness</span>' +
            (nL ? '<span class="pl-yours"><i class="fas fa-lock"></i> ' + nL + ' share' + (nL === 1 ? '' : 's') + ' set by you</span><button class="btn sm pw-rmix"><i class="fas fa-rotate-left"></i> The planner\'s mix</button>' : '<span class="pl-edithint"><i class="fas fa-pen"></i> type a share to change it — the rest follows</span>') +
            '<span class="pl-a100 ' + (Math.abs(tot - 1) < 0.0005 ? 'ok' : 'bad') + '"><i class="fas fa-circle-check"></i> ' + pct(tot, 1) + ' allocated</span></div>' +
            '<div class="pl-bar" role="img" aria-label="Share of the money per sector">' + ks.map(function (k) { return '<i style="width:' + (by[k] * 100).toFixed(2) + '%;background:' + cols[k] + '" title="' + esc(secName(k) + ' ' + pct(by[k], 0)) + '"></i>'; }).join('') +
            (cashW > 0.001 ? '<i style="width:' + (cashW * 100).toFixed(2) + '%;background:' + CASH + '" title="Cash ' + pct(cashW, 0) + '"></i>' : '') + '</div>' +
            '<div class="pl-barleg">' + ks.map(function (k) { return '<span><i style="background:' + cols[k] + '"></i>' + esc(secName(k)) + ' ' + pct(by[k], 1) + '</span>'; }).join('') + '<span><i style="background:' + CASH + '"></i>Cash ' + pct(cashW, 1) + '</span></div>' +
            '<div class="sx-scroll"><table class="sx-rt pl-tbl"><thead><tr><th>Stock</th><th>Sector</th><th>Call</th><th class="r">Share <i class="fas fa-pen muted"></i></th><th class="r">Amount</th><th class="r">Buy</th><th class="r" title="Sell if it closes below the stop · book part of the profit at the target">Stop · target</th><th class="r" title="Expected growth a year (estimate)">Growth / yr</th></tr></thead><tbody>' +
            res.picks.map(function (p, k) {
                var o = ord.rows.filter(function (x) { return x.sym === p.sym; })[0], ex = res.exits[k], isL = i.locks && i.locks[p.sym] != null, diff = Math.abs(w[k] - base[k]) > 0.0005;
                return '<tr class="' + (isL ? 'pl-locked' : '') + '"><td><span class="pl-dot" style="background:' + cols[p.k] + '"></span><b>' + esc(p.n) + '</b> <span class="muted">' + esc(code(p.sym)) + '</span></td><td>' + esc(p.sn) + '</td><td>' + A.callChip(p.call) + ' <small class="muted">' + p.score + '</small></td>' +
                    '<td class="r pl-wc"><span class="pl-wedit"><input class="pl-in xs pw-w" data-w="' + esc(p.sym) + '" type="number" min="0" max="100" step="0.5" value="' + (w[k] * 100).toFixed(1) + '"><b>%</b>' +
                    (isL ? '<button class="pl-lk" data-ul="' + esc(p.sym) + '" title="You set this share — click to let the planner decide"><i class="fas fa-lock"></i></button>' : '<span class="pl-lk off"><i class="fas fa-lock-open"></i></span>') + '</span>' + (diff ? '<small class="pl-wbase">planner ' + pct(base[k], 1) + '</small>' : '') + '</td>' +
                    '<td class="r">' + esc(inr(i.amount * w[k], true)) + '</td><td class="r">' + (o ? o.qty + ' × ' + esc(window.ISXE.num(o.price)) : '—') + '</td>' +
                    '<td class="r">' + esc(window.ISXE.num(ex.stop)) + ' <small class="muted">' + pct(ex.stop / p.price - 1, 0) + '</small><br><span class="muted">' + (ex.target ? '→ ' + esc(window.ISXE.num(ex.target)) + ' <small>+' + pct(ex.target / p.price - 1, 0) + '</small>' : 'no target') + '</span></td>' +
                    '<td class="r">' + pct(p.mu, 1) + '</td></tr>';
            }).join('') +
            '<tr class="pl-cashrow"><td><span class="pl-dot" style="background:' + CASH + '"></span><b>Cash</b> <span class="muted">kept aside</span></td><td class="muted">—</td><td class="muted"><small>earns ~' + pct(A.cashRate(), 1) + ' a year</small></td>' +
            '<td class="r pl-wc"><span class="pl-wedit"><input class="pl-in xs pw-wc" type="number" min="0" max="50" step="0.5" value="' + (cashW * 100).toFixed(1) + '"><b>%</b><span class="pl-lk off"><i class="fas fa-wallet"></i></span></span></td>' +
            '<td class="r">' + esc(inr(i.amount * cashW, true)) + '</td><td colspan="3" class="muted">For the top-ups and the next buys on pullbacks</td></tr></tbody>' +
            '<tfoot><tr class="pl-total"><td colspan="3"><b>Total</b> <span class="muted">in whole shares at today\'s prices: ' + esc(inr(ord.invested)) + ' in shares + ' + esc(inr(ord.cash)) + ' in cash</span></td><td class="r"><b>' + pct(tot, 1) + '</b></td><td class="r"><b>' + esc(inr(i.amount, true)) + '</b></td><td colspan="3"></td></tr></tfoot></table></div>' +
            (notes.length ? '<ul class="pl-notes">' + notes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '');
        each(box, '.pw-w', function (inp) {
            inp.onkeydown = function (e) { if (e.key === 'Enter') inp.blur(); };
            inp.onchange = function () { var v = +inp.value; if (!(v >= 0)) return; W.locks[inp.getAttribute('data-w')] = Math.min(100, v) / 100; save(); rebuild(); };
        });
        each(box, '[data-ul]', function (b) { b.onclick = function () { delete W.locks[b.getAttribute('data-ul')]; save(); rebuild(); }; });
        var wc = box.querySelector('.pw-wc');
        wc.onkeydown = function (e) { if (e.key === 'Enter') wc.blur(); };
        wc.onchange = function () { var v = +wc.value; if (!(v >= 0 && v <= 50)) { C.toast('Cash: between 0 and 50 %', 'err'); wc.value = (cashW * 100).toFixed(1); return; } W.cash = String(v); save(); rebuild(); };
        var rm = box.querySelector('.pw-rmix'); if (rm) rm.onclick = function () { W.locks = {}; save(); rebuild(); };
    }
    function rebuild() { clearTimeout(preT); preT = setTimeout(function () { var b = $('.pw-body'); if (b && W.step === 3) { paint3(b); paintSteps(); paintNav(); } }, 60); }
    function planOf() {
        if (!PRE || !PRE.res || PRE.res.empty) return null;
        var nm = $('.pw-nm'), name = (nm && nm.value.trim()) || defName(PRE.res);
        return A.planFromRes(name, PRE.res);
    }
    /** The plan is kept: the wizard starts afresh (the goal stays) and My plans opens on it. */
    function done(pl) {
        var g = { amount: W.amount, target: W.target, years: W.years, monthly: W.monthly, afterTax: W.afterTax, risk: W.risk, market: W.market };
        W = Object.assign(blank(), g); PRE = null; live = { res: null, err: '', busy: false, sig: '' }; save();
        if (pl) A.open(pl.id);
    }
    function savePlan() {
        var pl = planOf(); if (!pl) return;
        A.addPlan(pl).then(function () { C.toast('Saved — "' + pl.name + '" is in My plans', 'ok'); });
        done(pl);
    }
    function buy(kind) {
        var pl = planOf(); if (!pl) return;
        A.confirmBuy(pl, kind, true, null, function () { done(null); });
    }
    /** Plan again (My plans): the saved plan's basket and goal in the wizard. */
    function load2(inp, name) {
        W = blank();
        (inp.stocks || []).forEach(function (sym) { var c = A && A.candOf(sym); W.basket.push({ sym: sym, n: c ? c.n : code(sym), k: c ? c.k : '', via: 'again' }); });
        W.amount = P.inr(inp.amount, true).replace('₹', ''); W.target = P.inr(inp.target, true).replace('₹', ''); W.years = inp.years; W.monthly = inp.monthly ? P.inr(inp.monthly, true).replace('₹', '') : '';
        W.afterTax = !!inp.afterTax; W.risk = inp.risk || 'balanced'; W.market = inp.market || 'normal'; W.locks = Object.assign({}, inp.locks || {}); W.cash = inp.cash != null ? String(Math.round(inp.cash * 1000) / 10) : '';
        W.name = name ? name + ' (again)' : ''; W.step = 1; PRE = null; save();
    }

    return { init: init, show: show, onData: onData, load: load2, state: function () { return { W: W, PRE: PRE, live: live }; }, _go: go };
})();
