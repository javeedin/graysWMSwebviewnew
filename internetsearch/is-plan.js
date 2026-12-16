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
    var MODES = [{ k: 'auto', n: 'Growing sectors', s: 'the planner picks', ic: 'fa-seedling', t: 'The strongest growing sectors right now, two or three stocks with buy calls in each' },
        { k: 'one', n: 'One sector', s: 'its best stocks', ic: 'fa-bullseye', t: 'Everything in one sector you choose — its recommended stocks' },
        { k: 'sectors', n: 'Several sectors', s: 'tick them', ic: 'fa-layer-group', t: 'The sectors you tick — the recommended stocks of each' },
        { k: 'all', n: 'All sectors', s: 'best stock in each', ic: 'fa-border-all', t: 'A spread over the whole market: the best stock in every sector with a buy call' },
        { k: 'stocks', n: 'Stocks I pick', s: 'search them', ic: 'fa-star', t: 'Exactly the stocks you pick — the planner sizes them' }];
    var S = load(), el = null, ensure = null, DATA = null, RES = null, VAR = null, varRun = 0, SAVED = [], savedLoaded = false, OPEN = null, view = 'plan', dataTimer = null;

    function load() {
        var d = {
            amount: '10 lakh', target: '5 lakh', years: 2, monthly: '', risk: 'balanced', market: 'normal', mode: 'auto', sectors: [], sector1: '', stocks: [], exclude: [],
            add: [], boost: {}, locks: {}, maxStocks: '', cash: '', entry: 'now', afterTax: false, conf: 0.6, paths: 3000, ran: false,
            tax: { stcg: 20, ltcg: 12.5, exempt: 125000, cost: 0.15, cashRate: 6.5 }
        };
        try { var o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o) { Object.assign(d, o); d.tax = Object.assign({ stcg: 20, ltcg: 12.5, exempt: 125000, cost: 0.15, cashRate: 6.5 }, o.tax || {}); } } catch (e) { /* defaults */ }
        if (!Array.isArray(d.add)) d.add = [];
        if (!d.boost || typeof d.boost !== 'object') d.boost = {};
        if (!d.locks || typeof d.locks !== 'object') d.locks = {};
        d.mp = Object.assign({ view: 'cards', kind: 'all', q: '', sort: 'new', dir: -1, acct: '' }, d.mp && typeof d.mp === 'object' ? d.mp : {});
        return d;
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* full */ } }
    function taxSet() { return { stcg: S.tax.stcg / 100, ltcg: S.tax.ltcg / 100, exempt: +S.tax.exempt || 0, cost: S.tax.cost / 100, cashRate: S.tax.cashRate / 100, fo: (window.ISPH ? +ISPH.settings().fo : 30) / 100 }; }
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
            c.own = al.own[0] + 1; c.scaleK = al.scale[0]; c.isNew = c.proxied > 0 && c.own < 200;   // own = days of its own prices (a year from the BSE website is not "new")
            var L = c.c.length - 1; while (L >= 0 && c.c[L] == null) L--;
            var j = L - 63; while (j >= 0 && c.c[j] == null) j--;
            c.ret3 = L >= 0 && j >= 0 && c.c[j] > 0 ? c.c[L] / c.c[j] - 1 : null;
        });
        DATA = { key: key, ready: true, cal: cal, cands: cands, secs: secs, busy: st.busy, H: st.H, lastAt: st.lastAt, fundN: cands.filter(function (c) { return c.hasF; }).length };
        return DATA;
    }
    function candOf(sym) { var D = data(); return D && D.ready ? D.cands.filter(function (c) { return c.sym === sym; })[0] : null; }
    function secInfo(k) { var D = data(); return D && D.ready ? D.secs.filter(function (s) { return s.k === k; })[0] : null; }

    // ─────────────── finding a stock: the followed ones (they have a call), then any NSE / BSE share (Yahoo search) ───────────────
    /** "NSE:LT", "NSE LT", "BSE-500510", "lt.ns" → the company part of what was typed. */
    function cleanQ(t) {
        var s = String(t || '').trim().replace(/\s+/g, ' ');
        var m = s.match(/^(?:NSE|BSE|NSI|BOM)\s*[:\-\s]\s*(.+)$/i);
        if (m && m[1].trim()) s = m[1].trim();
        return s.replace(/\.(NS|BO)$/i, '').trim();
    }
    /** The followed stocks (Sectors tab: prices + a call) that match every word typed, exact code first, then by score. */
    function localHits(t, skip) {
        var D = data(), q = cleanQ(t).toLowerCase(), words = q.split(' ').filter(Boolean);
        if (!D || !D.ready || !words.length) return [];
        return D.cands.filter(function (c) {
            if (skip && skip(c.sym)) return false;
            var hay = (c.n + ' ' + code(c.sym) + ' ' + c.sn).toLowerCase();
            return words.every(function (w) { return hay.indexOf(w) >= 0; });
        }).sort(function (a, b) { var ea = code(a.sym).toLowerCase() === q ? 1 : 0, eb = code(b.sym).toLowerCase() === q ? 1 : 0; return eb - ea || (b.score || 0) - (a.score || 0); });
    }
    var SQ = {};
    /** Shares listed on NSE (.NS) — and BSE (.BO) when the company has no NSE line in the answer — from Yahoo's search, kept 10 min. */
    function webHits(t) {
        var q = cleanQ(t), k = q.toLowerCase();
        if (q.length < 2) return Promise.resolve([]);
        if (SQ[k] && Date.now() - SQ[k].at < 600000) return Promise.resolve(SQ[k].v);
        return C.getJson('https://query2.finance.yahoo.com/v1/finance/search?quotesCount=15&newsCount=0&listsCount=0&enableFuzzyQuery=true&q=' + encodeURIComponent(q), { timeoutS: 10 }).then(function (j) {
            var eq = (j.quotes || []).filter(function (x) { return x.symbol && /\.(NS|BO)$/i.test(x.symbol) && (!x.quoteType || x.quoteType === 'EQUITY'); })
                .map(function (x) { var sym = String(x.symbol).toUpperCase(); return { sym: sym, n: String(x.shortname || x.longname || sym).slice(0, 48), exch: /\.NS$/.test(sym) ? 'NSE' : 'BSE' }; });
            var nse = {}; eq.forEach(function (x) { if (x.exch === 'NSE') nse[x.n.toLowerCase()] = 1; });
            var v = eq.filter(function (x) { return x.exch === 'NSE' || !nse[x.n.toLowerCase()]; }).sort(function (a, b) { return (a.exch === 'NSE' ? 0 : 1) - (b.exch === 'NSE' ? 0 : 1); });
            SQ[k] = { at: Date.now(), v: v };
            return v;
        });
    }
    /** The NSE and BSE websites' own search (when Yahoo finds nothing): shares only, NSE first, the same company once (ISIN / code / name). */
    function exHits(t) {
        var q = cleanQ(t), k = 'ex|' + q.toLowerCase();
        if (q.length < 2) return Promise.resolve({ v: [], err: '' });
        if (SQ[k] && Date.now() - SQ[k].at < 600000) return Promise.resolve(SQ[k].v);
        var qq = q.replace(/[^\p{L}\p{N} &.'()\-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
        return Promise.all([C.exchange('NSE', 'search', { q: qq }), C.exchange('BSE', 'search', { q: qq })]).then(function (rs) {
            var nse = rs[0].ok ? E.nseHits(rs[0].body) : [], bse = rs[1].ok ? E.bseHits(rs[1].body) : [], seen = {}, out = [];
            nse.concat(bse).forEach(function (x) {
                var keys = [x.isin && 'i' + x.isin, 'c' + x.code, 'n' + String(x.name || '').toLowerCase().replace(/\b(limited|ltd)\b\.?/g, '').replace(/[^a-z0-9]/g, '')].filter(Boolean);
                if (keys.some(function (y) { return seen[y]; })) return;
                keys.forEach(function (y) { seen[y] = 1; });
                out.push({ sym: x.sym, n: String(x.name || x.code).slice(0, 48), exch: x.ex, src: x.src, sc: x.sc || '' });
            });
            var errs = [rs[0], rs[1]].map(function (r, i) { return r.ok ? '' : (i ? 'BSE' : 'NSE') + ': ' + (r.error || 'no answer'); }).filter(Boolean);
            var v = { v: out, err: out.length ? '' : errs.join(' · ') };
            if (out.length || !errs.length) SQ[k] = { at: Date.now(), v: v };
            return v;
        });
    }
    /**
     * A search box for stocks: the followed ones at once, then any NSE / BSE share from Yahoo (followed on pick, so they get prices and a call);
     * when Yahoo finds nothing (or on request) the NSE and BSE websites' own search.
     * o = {placeholder, skip(sym) → true to hide, pick(item) — item {sym, n, cand (followed) | web: true}, focus}
     */
    function searchBox(host, o) {
        o = o || {};
        host.innerHTML = '<div class="pl-ssearch"><input class="pl-in pl-sq" placeholder="' + esc(o.placeholder || 'Find any NSE stock — name or code, e.g. Larsen, LT, NSE:IRCTC') + '" autocomplete="off" spellcheck="false"><div class="pl-sugg" hidden></div></div>';
        var q = host.querySelector('.pl-sq'), sg = host.querySelector('.pl-sugg'), seq = 0, t = null, items = [], cur = -1;
        function row(it, i) {
            var c = it.cand;
            if (c) return '<div data-i="' + i + '"><b>' + esc(c.n) + '</b> <span class="muted">' + esc(code(c.sym)) + ' · ' + esc(c.sn) + '</span><span class="sp"></span>' + callChip(c.call) + '<small>' + c.score + '</small></div>';
            var fol = window.ISX && ISX.follows && ISX.follows(it.sym);
            return '<div data-i="' + i + '" class="pl-sgw"><b>' + esc(it.n) + '</b> <span class="muted">' + esc(code(it.sym)) + ' · ' + it.exch + '</span>' +
                (it.src ? '<span class="pl-exsrc" title="Found on the ' + it.src + ' website (Yahoo does not list it) — its prices are read from there">' + it.src + ' website</span>' : '') + '<span class="sp"></span><small class="pl-sgn">' + (fol ? '<i class="fas fa-circle-notch fa-spin"></i> reading its prices' : '<i class="fas fa-plus"></i> add — its prices and call are read') + '</small></div>';
        }
        var last = { loc: [], web: [] };
        function paint(loc, web, busy, err, ex) {
            last = { loc: loc, web: web };
            items = loc.map(function (c) { return { sym: c.sym, n: c.n, cand: c }; }).concat(web.map(function (w) { return Object.assign({ web: true }, w); }));
            cur = items.length ? 0 : -1;
            var html = loc.length ? '<div class="pl-sgh">Followed — with a call today</div>' + loc.map(function (c, i) { return row(items[i], i); }).join('') : '';
            if (web.length) html += '<div class="pl-sgh">More NSE / BSE shares</div>' + web.map(function (w, j) { return row(items[loc.length + j], loc.length + j); }).join('');
            if (busy) html += '<div class="pl-sgh muted"><i class="fas fa-circle-notch fa-spin"></i> ' + (busy === 'ex' ? 'searching the NSE and BSE websites…' : 'searching every NSE share…') + '</div>';
            if (err) html += '<div class="pl-sgh pl-bad">' + esc(err) + '</div>';
            if (!busy && ex && cleanQ(q.value).length >= 2) html += '<div class="pl-sgh pl-sgex" data-ex="1"><i class="fas fa-building-columns"></i> ' + (web.length || loc.length ? 'Not here? ' : '') + 'Search the NSE and BSE websites</div>';
            if (!html) html = '<div class="pl-sgh muted">No share matches “' + esc(cleanQ(q.value)) + '”</div>';
            sg.innerHTML = html; sg.hidden = false; mark();
            each(sg, '[data-i]', function (d) { d.onmousedown = function (e) { e.preventDefault(); choose(+d.getAttribute('data-i')); }; });
            each(sg, '[data-ex]', function (d) { d.onmousedown = function (e) { e.preventDefault(); askEx(); }; });
        }
        function fresh(list, have) { return list.filter(function (x) { return !have[x.sym] && !candOf(x.sym) && !(o.skip && o.skip(x.sym)); }); }
        /** The NSE / BSE websites for what is typed (automatic when Yahoo found nothing, else from the last row). */
        function askEx(yErr) {
            var v = q.value, my = seq, loc = last.loc, web = last.web, have = {};
            loc.concat(web).forEach(function (x) { have[x.sym] = 1; have[code(x.sym)] = 1; });
            paint(loc, web, 'ex');
            exHits(v).then(function (r) {
                if (my !== seq) return;
                var add = fresh(r.v, have).filter(function (x) { return !have[code(x.sym)]; }).slice(0, 8);
                paint(loc, web.concat(add), false, add.length ? '' : (r.err ? 'The NSE / BSE websites: ' + r.err : yErr || 'Not on the NSE or BSE website either'));
            }, function (e) { if (my === seq) paint(loc, web, false, 'The NSE / BSE websites did not answer (' + e.message + ')'); });
        }
        function mark() { each(sg, '[data-i]', function (d) { d.classList.toggle('on', +d.getAttribute('data-i') === cur); }); }
        function choose(i) {
            var it = items[i]; if (!it) return;
            q.value = ''; sg.hidden = true; items = [];
            if (o.pick) o.pick(it);
            q.focus();
        }
        q.oninput = function () {
            var v = q.value, my = ++seq; clearTimeout(t);
            if (!cleanQ(v)) { sg.hidden = true; return; }
            var loc = localHits(v, o.skip).slice(0, 8), have = {};
            loc.forEach(function (c) { have[c.sym] = 1; });
            paint(loc, [], cleanQ(v).length >= 2);
            if (cleanQ(v).length < 2) return;
            t = setTimeout(function () {
                webHits(v).then(function (w) {
                    if (my !== seq) return;
                    var web = fresh(w, have).slice(0, 8);
                    if (!web.length && !loc.length && cleanQ(v).length >= 3) { last = { loc: loc, web: [] }; askEx(); return; }
                    paint(loc, web, false, '', true);
                }, function (e) {
                    if (my !== seq) return;
                    last = { loc: loc, web: [] };
                    if (cleanQ(v).length >= 3) askEx('Yahoo did not answer (' + e.message + ')');
                    else paint(loc, [], false, 'Yahoo did not answer (' + e.message + ') — only the followed stocks are shown');
                });
            }, 280);
        };
        q.onkeydown = function (e) {
            if (sg.hidden || !items.length) { if (e.key === 'Escape' && q.value) { q.value = ''; e.stopPropagation(); } return; }
            if (e.key === 'ArrowDown') { e.preventDefault(); cur = Math.min(items.length - 1, cur + 1); mark(); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); cur = Math.max(0, cur - 1); mark(); }
            else if (e.key === 'Enter') { e.preventDefault(); if (cur >= 0) choose(cur); }
            else if (e.key === 'Escape') { e.stopPropagation(); sg.hidden = true; }
        };
        q.onblur = function () { setTimeout(function () { sg.hidden = true; }, 150); };
        if (o.focus) setTimeout(function () { q.focus(); }, 0);
        return q;
    }
    /** A share that is not followed yet: it joins Sectors › My picks so the Sectors tab reads its prices and gives it a call. */
    /** The exchange a symbol trades on (Yahoo suffix .BO = BSE, else NSE). */
    function exOf(sym) { return /\.BO$/i.test(sym) ? 'BSE' : 'NSE'; }
    /** A small "new · 56 days" tag for a recent listing (its call has low confidence). */
    function newTag(c) {
        if (!c || !c.isNew) return '';
        return ' <small class="pl-new" title="Listed recently: only ' + c.own + ' days of its own prices. Its call has low confidence, and the simulation fills the time before its listing with Nifty\'s moves' +
            (c.scaleK && Math.abs(c.scaleK - 1) > 0.05 ? ' × ' + c.scaleK.toFixed(1) + ' (its own swings so far)' : '') + '.">new · ' + c.own + ' days</small>';
    }
    /** After a stock was followed: what to tell the person (it has a call, too few days, or no prices and why). */
    function followNote(sym, n) {
        var c = candOf(sym), pi = window.ISX && ISX.priceInfo ? ISX.priceInfo(sym) : null, src = pi && pi.src && pi.src !== 'Yahoo' ? ' · prices from the ' + pi.src : '';
        if (c) return { ok: true, text: (n || c.n) + ' is in — ' + c.call.n + ' call, score ' + c.score + (c.isNew ? ' (a new listing: ' + c.own + ' days of prices, low confidence)' : '') + src };
        if (pi && pi.days) return { ok: false, text: (n || code(sym)) + ': only ' + pi.days + ' days of prices so far — it gets a call from 15 days' + src };
        return { ok: false, text: (n || code(sym)) + ': no prices — ' + (pi && pi.err ? pi.err.replace(/\.$/, '') : 'none found yet') + '. It is tried again later.' };
    }
    /** `it` = a symbol, or a search hit {sym, n, sc} (a share found on the BSE website keeps its scrip code). */
    function followStock(sym, it) {
        if (!window.ISX || !ISX.follow) return Promise.reject(new Error('The Sectors tab is not ready'));
        return ISX.follow([it && typeof it === 'object' ? { s: sym, n: it.n, sc: it.sc } : sym]).then(function (r) { DATA = null; return r; });
    }

    // ─────────────── the inputs ───────────────
    function inputs() {
        var amount = P.parseAmount(S.amount), target = P.parseTarget(S.target, amount), years = +S.years, monthly = S.monthly ? P.parseAmount(S.monthly) : 0;
        var err = '';
        if (!(amount >= 10000)) err = 'Enter how much to invest — e.g. 10 lakh, 2.5 L, 1 cr, 5,00,000 (at least ₹10,000)';
        else if (!(target > 0)) err = 'Enter the profit you want — e.g. 5 lakh, or 50%';
        else if (!(years >= 0.5 && years <= 15)) err = 'Choose how long — between 6 months and 15 years';
        else if (S.monthly && monthly == null) err = 'The monthly top-up is not an amount — e.g. 10k, 25,000';
        else if (S.mode === 'one' && !S.sector1) err = 'Choose the sector to invest in';
        else if (S.mode === 'sectors' && !S.sectors.length) err = 'Tick at least one sector';
        else if (S.mode === 'stocks' && !S.stocks.length) err = 'Pick at least one stock';
        var mx = S.maxStocks ? Math.round(+S.maxStocks) : null, cash = S.cash !== '' && S.cash != null ? +S.cash / 100 : null;
        return { err: err, inp: { amount: amount, target: target, years: years, monthly: monthly || 0, risk: S.risk, market: S.market, mode: S.mode, sectors: S.mode === 'one' ? (S.sector1 ? [S.sector1] : []) : S.sectors.slice(),
            stocks: S.stocks.slice(), exclude: S.exclude.slice(), add: S.add.slice(), boost: Object.assign({}, S.boost), locks: Object.assign({}, S.locks),
            maxStocks: mx >= 1 && mx <= 30 ? mx : null, cash: cash != null && cash >= 0 && cash <= 0.5 ? cash : null, entry: S.entry, afterTax: !!S.afterTax } };
    }
    function lockSig(l) { return Object.keys(l || {}).sort().map(function (k) { return k + ':' + Math.round(l[k] * 10000); }).join(','); }
    function sigOf(inp) {
        return [inp.amount, inp.target, inp.years, inp.monthly, inp.risk, inp.market, inp.mode, inp.sectors.join(','), inp.stocks.join(','), inp.exclude.join(','), inp.maxStocks, inp.cash, inp.afterTax ? 1 : 0, inp.shock ? 1 : 0,
            (inp.add || []).join(','), Object.keys(inp.boost || {}).sort().join(','), lockSig(inp.locks)].join('|');
    }
    /** The goal and the choices of the form only (not the shares you set in the table): has the form changed since the plan was made? */
    function formSig(inp) { return [inp.amount, inp.target, inp.years, inp.monthly, inp.risk, inp.market, inp.mode, inp.sectors.join(','), inp.stocks.join(','), inp.maxStocks, inp.cash, inp.afterTax ? 1 : 0].join('|'); }

    // ─────────────── the plan ───────────────
    function build(inp, o) {
        o = o || {};
        var D = data();
        if (!D || !D.ready) throw new Error('The sector prices are still being read — the plan is made as soon as they are in.');
        var need = P.needed({ amount: inp.amount, target: inp.target, years: inp.years, monthly: inp.monthly });
        var ranked = P.rankSectors(D.secs, inp.risk);
        var pk = P.pickStocks(D.cands, ranked, { risk: inp.risk, mode: inp.mode, sectors: inp.sectors, stocks: inp.stocks, exclude: inp.exclude, maxStocks: inp.maxStocks, add: inp.add, boost: inp.boost });
        if (!pk.picks.length) return { empty: true, inp: inp, need: need, ranked: ranked, pk: pk };
        pk.picks.forEach(function (p) {
            if (!p.isNew) return;
            var t = 'has only ' + p.own + ' days of prices (a new listing) — before that the simulation uses Nifty\'s moves' + (p.scaleK && Math.abs(p.scaleK - 1) > 0.05 ? ' × ' + p.scaleK.toFixed(1) + ' (its own swings so far)' : '') + '; its call has low confidence';
            if (pk.notes.indexOf(p.n + ' ' + t) < 0) pk.notes.push(p.n + ' ' + t);
        });
        var mkt = P.MARKET[inp.market] || P.MARKET.normal;
        var picks = pk.picks.map(function (p) {
            var e = P.expReturn({ score: p.score, conf: p.conf, secScore: p.secScore, beta: p.beta, cagrHist: p.cagrHist }, { market: mkt.r, rf: S.tax.cashRate / 100 });
            return Object.assign({}, p, { mu: e.mu, muParts: e.parts, split: e.split, betaUsed: e.beta });
        });
        var al = P.alignReturns(picks.map(function (p) { return p.c; }), D.cal.bench), cv = P.covariance(al.lr);
        var alloc = P.allocate(picks, cv.cov, { risk: inp.risk, cash: inp.cash, capS: inp.mode === 'one' ? 1 : undefined });
        // the shares you set stay; every other stock shares the rest in the planner's proportions
        var wBase = alloc.w.slice(), cashBase = alloc.cash, locked = {}, nLock = 0, mix = null;
        picks.forEach(function (p, k) { if (inp.locks && inp.locks[p.sym] != null) { locked[k] = inp.locks[p.sym]; nLock++; } });
        if (nLock) {
            mix = P.adjust(wBase, locked, 1 - cashBase);
            mix.warn = P.mixNotes(mix.w, picks.map(function (p) { return p.sn; }), picks.map(function (p) { return p.n; }), alloc.cap, alloc.capS, mix.cash);
            mix.locked = locked;
            alloc = Object.assign({}, alloc, { w: mix.w, cash: mix.cash });
        }
        var mu = picks.map(function (p) { return p.mu; }), tax = taxSet();
        var port = P.portfolio(alloc.w, mu, cv.cov, alloc.cash, tax.cashRate);
        var bl = P.blocks(al.lr, mu), M = Math.min(180, Math.max(need.n * 2, need.n + 24));
        // one seed for every plan made from the same prices: two plans differ because of their choices, not the dice
        var simArgs = { bl: bl, cashRate: tax.cashRate, amount: inp.amount, monthly: inp.monthly, target: inp.target, months: need.n, maxMonths: M,
            paths: o.paths || S.paths, seed: P.hash('plan|' + D.key), tax: tax, afterTax: inp.afterTax,
            shock: inp.shock ? { size: -0.2, months: 3, beta: picks.map(function (p) { return p.betaUsed; }) } : null };
        var sim = P.simulate(Object.assign({ w: alloc.w, cash: alloc.cash }, simArgs));
        var res = { inp: inp, need: need, ranked: ranked, pk: pk, picks: picks, alloc: alloc, port: port, sim: sim, rbar: cv.rbar, mkt: mkt, D: D, start: today(), verdict: P.verdict(sim.pHit), at: Date.now(), days: al.L,
            wBase: wBase, cashBase: cashBase, mix: mix, simArgs: simArgs, al: al };
        if (nLock && !o.light) res.baseSim = P.simulate(Object.assign({ w: wBase, cash: cashBase }, simArgs));
        if (!o.light) {
            res.orders = P.orders(inp.amount, picks, alloc.w);
            res.exits = picks.map(function (p) { return P.exitFor(p, need.rate, inp.years, inp.risk); });
            res.schedule = P.buySchedule(inp.entry, today());
            res.taxAt = sim.atH ? P.taxOn(sim.atH.p50 - sim.atH.invested, sim.atH.p50, need.n, tax) : null;
            var have = {}; picks.forEach(function (p) { have[p.sym] = 1; });
            res.boost = P.boosters(D.cands, have, { market: mkt.r, rf: tax.cashRate, portMu: port.mu, exclude: inp.exclude, n: 8 });
            res.boost.forEach(function (b) { b.swap = P.swapFor(b, picks); });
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
            var fk = focusKey();
            try { RES = build(r.inp); S.ran = true; save(); }
            catch (e) { RES = null; C.toast(e.message, 'err'); }
            if (out) out.classList.remove('pl-busy');
            VAR = null; BP = null; paintOut();
            if (fk) refocus(fk);
            if (RES && !RES.empty) { whatIfs(); boostPreviews(); }
        }, 30);
    }
    /** A copy of the inputs with `list` (boosters) added and `share` of the money split between them. */
    function boostInp(inp, list, share) {
        var add = (inp.add || []).slice(), boost = Object.assign({}, inp.boost), locks = Object.assign({}, inp.locks);
        list.forEach(function (b) { if (add.indexOf(b.sym) < 0) add.push(b.sym); boost[b.sym] = 1; locks[b.sym] = Math.round(share / list.length * 10000) / 10000; });
        return Object.assign({}, inp, { add: add, boost: boost, locks: locks });
    }
    /** The strongest boosters, from different sectors where the list allows it. */
    function topBoosters(list, n) {
        var out = [], secs = {};
        list.forEach(function (b) { if (out.length < n && !secs[b.k]) { out.push(b); secs[b.k] = 1; } });
        list.forEach(function (b) { if (out.length < n && out.indexOf(b) < 0) out.push(b); });
        return out;
    }
    /** The booster card's sleeves: 10 / 20 / 30 % in the three strongest boosters, each simulated with the plan's own futures. */
    var BP = null, bpRun = 0;
    function boostPreviews() {
        if (!RES || RES.empty || !RES.boost || RES.boost.length < 2) { BP = null; paintBoost(); return; }
        var id = ++bpRun, top = topBoosters(RES.boost, 3);
        BP = { top: top, rows: [0.1, 0.2, 0.3].map(function (sh) { return { share: sh, res: null, err: '' }; }), done: 0 };
        paintBoost();
        var i = 0;
        function next() {
            if (id !== bpRun || !BP || i >= BP.rows.length) return;
            var row = BP.rows[i++];
            try { row.res = build(boostInp(RES.inp, top, row.share), { light: true }); } catch (e) { row.err = e.message; }
            BP.done++;
            paintBoost();
            setTimeout(next, 0);
        }
        setTimeout(next, 120);
    }

    // ─────────────── what if … ───────────────
    function whatIfs() {
        var base = RES, id = ++varRun, list = P.variants(base.inp, base.sim);
        if (base.boost && base.boost.length >= 2) {
            var top = topBoosters(base.boost, 3);
            list.push({ k: 'boost20', label: 'Put 20 % in high-growth boosters (' + top.map(function (b) { return b.n; }).join(', ') + ')', inp: boostInp(base.inp, top, 0.2) });
        }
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
        S.risk = i.risk; S.market = i.market; S.add = (i.add || []).slice(); S.boost = Object.assign({}, i.boost); S.locks = Object.assign({}, i.locks); save(); syncForm(); run();
        var f = el.querySelector('.pl-out'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // ─────────────── layout ───────────────
    function mountLauncher(host, ensureFn) {
        el = host; ensure = ensureFn;
        el.innerHTML =
            '<div class="pl">' +
            '<div class="mk-top"><div class="mk-title"><i class="fas fa-sack-dollar"></i> Buy &amp; sell planner</div><span class="mk-status pl-status"></span><span class="sp"></span>' +
            '<div class="seg pl-views">' + (window.ISPW ? '<button data-v="new" class="pl-vnew" title="A new plan in three steps: sectors &amp; stocks, your goal, preview &amp; save"><i class="fas fa-plus"></i> New plan</button>' : '') + '<button data-v="plan" title="The planner on one page — every choice, what-ifs, boosters, hedges and the backtest"><i class="fas fa-wand-magic-sparkles"></i> Plan</button><button data-v="saved"><i class="fas fa-folder-open"></i> My plans <span class="pl-savedn"></span></button>' +
                (window.ISBK ? '<button data-v="accts" title="Your demat / trading accounts: holdings next to your plans"><i class="fas fa-building-columns"></i> Trading accounts <span class="pl-acctn"></span></button>' : '') + '</div>' +
            '<button class="btn pl-set" title="Tax rates, selling costs, interest on cash"><i class="fas fa-sliders"></i> Tax &amp; costs</button></div>' +
            '<div class="pl-wizview" hidden></div>' +
            '<div class="pl-planview"><div class="pl-grid"><div class="sx-card pl-form"></div><div class="pl-out"></div></div></div>' +
            '<div class="pl-savedview" hidden></div>' +
            '<div class="pl-acctview" hidden></div>' +
            '<div class="sx-foot muted"><i class="fas fa-circle-info"></i> The planner uses the Sectors tab\'s prices (NSE closes, Yahoo Finance), growth scores and stock calls. Expected growth is an estimate from the market view you choose, ' +
            'each stock\'s beta, call and sector; the futures are simulated from the stocks\' own monthly moves over the last two years, re-centred on that estimate — the past moves give the size of the swings, not the direction. ' +
            'Tax follows the rates in Tax &amp; costs (check the current law). Information, not investment advice — markets can do worse than any simulation.</div>' +
            '</div>';
        paintForm();
        el.querySelector('.pl-set').onclick = settingsDialog;
        each(el, '.pl-views [data-v]', function (b) { b.onclick = function () { setView(b.getAttribute('data-v')); }; });
        C.wireLinks(el);
        if (window.ISBK) ISBK.init(brokerApi());
        if (window.ISLV) { ISLV.watch('plans', liveSyms); ISLV.on(liveTick); }
        if (window.ISPW) ISPW.init(el.querySelector('.pl-wizview'), wizApi());
        setView(view);
        loadSaved().then(function () { paintSavedN(); if (view === 'saved') paintSaved(); if (window.ISBK) ISBK.onPlans(); });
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
            if (window.ISPW) ISPW.onData();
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
        el.querySelector('.pl-wizview').hidden = v !== 'new';
        if (v === 'new' && window.ISPW) ISPW.show();
        el.querySelector('.pl-savedview').hidden = v !== 'saved';
        el.querySelector('.pl-acctview').hidden = v !== 'accts';
        if (v === 'saved') paintSaved();
        if (v === 'accts' && window.ISBK) ISBK.paint(el.querySelector('.pl-acctview'));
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
    /** The form was changed after the plan was made: say so above the plan, and the Invest button becomes "Update my plan". */
    function paintDirty() {
        var b = el && el.querySelector('.pl-dirty'), go = el && el.querySelector('.pl-go'), r = inputs();
        var dirty = !!(RES && !r.err && formSig(r.inp) !== formSig(RES.inp));
        if (go) { go.classList.toggle('pl-pulse', dirty); go.innerHTML = RES && !RES.empty && dirty ? '<i class="fas fa-rotate"></i> Update my plan' : '<i class="fas fa-wand-magic-sparkles"></i> Invest — make my plan'; }
        if (!b) return;
        b.hidden = !dirty;
        if (!dirty) return;
        var i = RES.inp;
        b.innerHTML = '<i class="fas fa-pen-to-square"></i><span>You changed the goal — the plan below is still for <b>' + esc(inr(i.amount)) + ' → +' + esc(inr(i.target)) + ' in ' + esc(P.months(RES.need.n)) + '</b>, ' + esc((P.RISK[i.risk] || P.RISK.balanced).n.toLowerCase()) + ' risk, ' + esc(modeText(i)) + '.</span>' +
            '<button class="btn sm btn-primary pl-upd2"><i class="fas fa-rotate"></i> Update my plan</button>';
        b.querySelector('.pl-upd2').onclick = function () { run(); };
    }
    function modeText(i) {
        var n = function (k) { var s = secInfo(k); return s ? s.n : k; };
        return { auto: 'the growing sectors', one: 'one sector (' + (i.sectors[0] ? n(i.sectors[0]) : '—') + ')', sectors: i.sectors.length + ' sector' + (i.sectors.length === 1 ? '' : 's') + ' you picked', all: 'all sectors', stocks: i.stocks.length + ' stock' + (i.stocks.length === 1 ? '' : 's') + ' you picked' }[i.mode] || '';
    }

    // ─────────────── the form ───────────────
    function paintForm() {
        var f = el.querySelector('.pl-form');
        var risk = Object.keys(P.RISK).map(function (k) { return '<button data-risk="' + k + '" title="' + esc(P.RISK[k].why) + '">' + P.RISK[k].n + '</button>'; }).join('');
        var mkt = Object.keys(P.MARKET).map(function (k) { return '<button data-mkt="' + k + '" title="Nifty ' + pct(P.MARKET[k].r, 0) + ' a year over your period">' + P.MARKET[k].n + ' ' + Math.round(P.MARKET[k].r * 100) + '%</button>'; }).join('');
        f.innerHTML =
            '<div class="pl-fh"><b><i class="fas fa-layer-group"></i> <span class="pl-step">1</span> Invest in</b></div>' +
            '<div class="pl-modes pl-mode pl-top">' + MODES.map(function (m) { return '<button data-mode="' + m.k + '" title="' + esc(m.t) + '"><i class="fas ' + m.ic + '"></i><b>' + esc(m.n) + '</b><small>' + esc(m.s) + '</small></button>'; }).join('') + '</div>' +
            '<div class="pl-pick"></div>' +
            '<div class="pl-fh pl-fh2"><b><i class="fas fa-bullseye"></i> <span class="pl-step">2</span> Your goal</b></div>' +
            '<label class="pl-l">Invest<input class="pl-in" data-f="amount" placeholder="10 lakh" autocomplete="off"><small class="pl-hint" data-h="amount"></small></label>' +
            '<label class="pl-l">Profit you want<input class="pl-in" data-f="target" placeholder="5 lakh or 50%" autocomplete="off"><small class="pl-hint" data-h="target"></small></label>' +
            '<label class="pl-chk"><input type="checkbox" data-c="afterTax"> the profit is after tax and costs</label>' +
            '<div class="pl-l">In<div class="pl-yrs"><div class="seg pl-yseg">' + [1, 2, 3, 5, 10].map(function (y) { return '<button data-y="' + y + '">' + y + (y === 1 ? ' year' : ' years') + '</button>'; }).join('') + '</div>' +
            '<input class="pl-in sm" data-f="years" type="number" min="0.5" max="15" step="0.5" title="Years"></div></div>' +
            '<label class="pl-l">Add every month <span class="muted">(optional)</span><input class="pl-in" data-f="monthly" placeholder="e.g. 10k" autocomplete="off"><small class="pl-hint" data-h="monthly"></small></label>' +
            '<div class="pl-need"></div>' +
            '<div class="pl-l">Risk<div class="seg pl-risk">' + risk + '</div><small class="pl-hint pl-riskwhy"></small></div>' +
            '<div class="pl-l">Market over your period<div class="seg pl-mkt">' + mkt + '</div><small class="pl-hint">Your view of Nifty a year; the stocks\' expected growth starts from it</small></div>' +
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
        if (r.err && !/^(Choose the sector|Tick at least|Pick at least)/.test(r.err)) { box.innerHTML = ''; paintDirty(); return; }
        var n = P.needed(r.inp), D = data(), lvl = n.rate == null ? '' : n.rate <= 0.1 ? 'ok' : n.rate <= 0.16 ? 'mid' : n.rate <= 0.25 ? 'hi' : 'xhi';
        box.innerHTML = '<div class="pl-needv ' + lvl + '"><span>Needs</span><b>' + pct(n.rate, 1) + '</b><span>a year</span></div><div class="pl-needt">' +
            esc(inr(n.invested)) + ' → ' + esc(inr(n.goal)) + ' by ' + esc(monthDate(D && D.ready ? today() : X.dayOf(Date.now()), n.n)) + '. ' +
            ({ ok: 'In line with what the market has usually given.', mid: 'Above the market\'s usual pace — stock picking has to help.', hi: 'Well above the market\'s usual pace — a stretch.', xhi: 'Far above what markets usually give — very unlikely without big risks.' }[lvl] || '') +
            ' <span class="pl-reality"></span></div>';
        reality(n.rate, r.inp.years);
        paintDirty();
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
    /** The sector chips (strongest first) and, for the chosen ones, the recommended stocks the planner would take — each can be left out here. */
    function paintPick() {
        var box = el.querySelector('.pl-pick'), D = data();
        if (S.mode === 'auto') { box.innerHTML = '<small class="pl-hint"><i class="fas fa-seedling"></i> The planner chooses the growing sectors and the stocks with buy calls in them.</small>'; return; }
        if (!D || !D.ready) { box.innerHTML = '<small class="pl-hint">The list appears when the sector prices are in.</small>'; return; }
        var ranked = P.rankSectors(D.secs, S.risk);
        if (S.mode === 'all') {
            var withBuy = ranked.filter(function (s) { var i = secInfo(s.k); return i && i.buys > 0; });
            box.innerHTML = '<small class="pl-hint"><i class="fas fa-border-all"></i> The best stock in each sector with a buy call — <b>' + withBuy.length + '</b> of ' + ranked.length + ' sectors today: ' + esc(withBuy.slice(0, 8).map(function (s) { return s.n; }).join(', ')) + (withBuy.length > 8 ? ' …' : '') + '. A spread over the whole market; set "At most how many stocks" in More choices to keep only the strongest sectors.</small>';
            return;
        }
        if (S.mode === 'sectors' || S.mode === 'one') {
            var one = S.mode === 'one', sel = one ? (S.sector1 ? [S.sector1] : []) : S.sectors;
            box.innerHTML = '<div class="pl-chips">' + ranked.map(function (s) {
                var on = sel.indexOf(s.k) >= 0, col = s.strength == null ? '#94a3b8' : s.strength >= 62 ? '#047857' : s.strength >= 50 ? '#0f766e' : s.strength >= 40 ? '#b45309' : '#b91c1c', info = secInfo(s.k);
                return '<button class="pl-chip' + (on ? ' on' : '') + '" data-sec="' + esc(s.k) + '" title="' + esc(s.why.map(function (w) { return w.t; }).join(' · ')) + '"><i style="background:' + col + '"></i>' + esc(s.n) + ' <small>' + (s.strength == null ? '—' : s.strength) + (info && info.buys ? ' · ' + info.buys + ' buy' : '') + '</small></button>';
            }).join('') + '</div><small class="pl-hint">' + (sel.length ? (one ? 'The planner takes the recommended stocks of this sector' : sel.length + ' picked — the planner takes the recommended stocks of each') : one ? 'Choose the sector — the number is how strong it is now (growth, earnings, movement, season), then how many stocks have a buy call' : 'Tick the sectors — the number is how strong it is now (growth, earnings, movement, season)') + '</small>' +
                sel.map(function (k) { return stockPreview(D, k, one); }).join('');
            each(box, '[data-sec]', function (b) {
                b.onclick = function () {
                    var k = b.getAttribute('data-sec');
                    if (one) S.sector1 = S.sector1 === k ? '' : k;
                    else { var i = S.sectors.indexOf(k); if (i >= 0) S.sectors.splice(i, 1); else S.sectors.push(k); }
                    save(); paintPick(); paintHints();
                };
            });
            each(box, '[data-tog]', function (a) {
                a.onclick = function (e) {
                    e.preventDefault();
                    var s = a.getAttribute('data-tog'), i = S.exclude.indexOf(s);
                    if (i >= 0) S.exclude.splice(i, 1); else S.exclude.push(s);
                    save(); paintPick(); paintExcl(); paintDirty();
                };
            });
            return;
        }
        box.innerHTML = '<div class="pl-sbox"></div>' +
            '<div class="pl-chips">' + S.stocks.map(function (s) { var c = candOf(s), pi = !c && window.ISX && ISX.priceInfo ? ISX.priceInfo(s) : null; return '<span class="pl-chip on">' + esc(c ? c.n : code(s)) + (c ? ' ' + callChip(c.call) + newTag(c) : pi && pi.err && !pi.days ? ' <small class="pl-bad" title="' + esc(pi.err) + ' — it is tried again later">no prices</small>' : ' <small><i class="fas fa-circle-notch fa-spin"></i> reading prices</small>') + ' <a href="#" data-rm="' + esc(s) + '" title="Remove">✕</a></span>'; }).join('') + '</div>' +
            '<small class="pl-hint">' + (S.stocks.length ? S.stocks.length + ' picked — the planner decides how much in each' : 'Pick the stocks — any NSE share; the planner sizes them and simulates the plan') + '</small>';
        searchBox(box.querySelector('.pl-sbox'), {
            skip: function (sym) { return S.stocks.indexOf(sym) >= 0; },
            pick: function (it) {
                if (S.stocks.indexOf(it.sym) < 0) S.stocks.push(it.sym);
                save(); paintPick(); paintHints();
                var nq = el.querySelector('.pl-sq'); if (nq) nq.focus();
                if (it.web) followStock(it.sym, it).then(function () { paintPick(); var fn = followNote(it.sym, it.n); C.toast(fn.text, fn.ok ? 'ok' : 'err'); }, function (e) { C.toast(e.message, 'err'); });
            }
        });
        each(box, '[data-rm]', function (a) { a.onclick = function (e) { e.preventDefault(); S.stocks = S.stocks.filter(function (x) { return x !== a.getAttribute('data-rm'); }); save(); paintPick(); }; });
    }
    function stockPreview(D, k, one) {
        var info = secInfo(k), list = P.sectorStocks(D.cands, k, { risk: S.risk, exclude: S.exclude });
        if (!list.length) return '<div class="pl-prev"><b>' + esc(info ? info.n : k) + '</b><small class="muted"> — no stock with a call in this sector</small></div>';
        var shown = list.slice(0, one ? 12 : 6);
        return '<div class="pl-prev"><div class="pl-prevh"><b>' + esc(info ? info.n : k) + '</b>' + (info && info.callN ? ' <span class="muted">' + esc(info.callN) + '</span>' : '') + '<span class="sp"></span><small class="muted">' + list.filter(function (x) { return x.ok; }).length + ' recommended</small></div>' +
            shown.map(function (x) {
                var c = candOf(x.sym);
                return '<div class="pl-prow' + (x.ok ? '' : ' off') + '"><i class="fas ' + (x.ok ? 'fa-circle-check' : 'fa-circle-minus') + '"></i><span class="pl-pn">' + esc(x.n) + '</span>' + (c ? callChip(c.call) : '') + ' <small class="muted">' + x.score + '</small>' +
                    (x.why ? '<small class="pl-pwhy">' + esc(x.why) + '</small>' : '') + '<span class="sp"></span><a href="#" data-tog="' + esc(x.sym) + '" title="' + (x.why === 'left out by you' ? 'Put it back' : 'Leave it out') + '">' + (x.why === 'left out by you' ? '↩' : '✕') + '</a></div>';
            }).join('') + (list.length > shown.length ? '<small class="muted">+' + (list.length - shown.length) + ' more</small>' : '') + '</div>';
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
            '<div class="pl-dirty sx-card" hidden></div>' +
            (S.src && S.src.acct ? '<div class="sx-card pl-srcb"><i class="fas fa-building-columns"></i><span>Planned from your <b>' + esc(S.src.acct.label) + '</b> holdings — <b>Save &amp; track</b> records them as bought (your shares and average cost) and links the plan to the account.</span><button class="btn sm pl-srcx" title="Plan without the account">✕</button></div>' : '') +
            '<div class="sx-card pl-hero"></div>' +
            '<div class="pl-row2"><div class="sx-card pl-fan"><div class="sx-h"><b>Your money over time</b><span class="muted">' + RES.sim.P.toLocaleString() + ' simulated futures · hover for any month</span></div><div class="pl-fanbox"></div><div class="pl-leg"></div></div>' +
            '<div class="sx-card pl-hitc"><div class="sx-h"><b>When you get there</b></div><div class="pl-hitbox"></div><div class="pl-hitt"></div></div></div>' +
            '<div class="sx-card pl-alloc"></div>' +
            '<div class="sx-card pl-boost"></div>' +
            '<div class="pl-row2 b"><div class="sx-card pl-what"></div><div class="sx-card pl-why"></div></div>' +
            '<div class="sx-card pl-sell"></div>' +
            '<div class="sx-card pl-bt"></div>' +
            '<div class="sx-card pl-hedge"></div>' +
            '<div class="pl-aibox"></div>' +
            '<details class="sx-card pl-assume"><summary><b>How these numbers are made</b></summary><div class="pl-assumeb"></div></details>';
        out.querySelector('.pl-upd').onclick = function () { run(); };
        var srcx = out.querySelector('.pl-srcx'); if (srcx) srcx.onclick = function () { S.src = null; save(); paintOut(); };
        paintHero(); paintFan(); paintHit(); paintAlloc(); paintBoost(); paintWhy(); paintWhatIf(); paintSell(); paintBt(); paintHedge(); paintAssume(); paintDirty();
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
    function holdFor(r) { return (r || RES).sim.holdFor(+S.conf || 0.6); }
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
            '<div class="pl-htxt"><div class="pl-verdrow"><div class="pl-verd v' + v.tone + '">' + esc(v.n) + '</div><button class="pl-whyb" title="Why this verdict — the gap, where the growth comes from, and what would make the goal reachable"><i class="fas fa-circle-question"></i> ' + (v.tone > 0 ? 'Why it works' : 'Why?') + '</button></div>' +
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
            (window.ISPH ? '<div class="pl-hsig">' + ISPH.chip() + '</div>' : '') +
            (real != null ? '<div class="pl-realbar"><i class="fas fa-landmark"></i> Reality check: Nifty grew ' + pct(n.rate, 0) + '+ a year in <b>' + real + '%</b> of all ' + REAL.years + '-year periods since ' + REAL.from + ' (typical ' + pct(REAL.rc.p50, 0) + ', best 1 in 10 ' + pct(REAL.rc.p90, 0) + ').</div>' : '') +
            '<div class="pl-acts"><button class="btn btn-primary pl-paper" title="Buy these shares on paper at the last close and follow them day by day — the plan is locked once you confirm"><i class="fas fa-flask"></i> Paper trade this plan</button>' +
            '<button class="btn pl-save"><i class="fas fa-floppy-disk"></i> Save &amp; track</button>' +
            '<button class="btn pl-ai"><i class="fas fa-wand-magic-sparkles"></i> AI review</button><button class="btn pl-xls"><i class="fas fa-file-excel"></i> Excel</button><button class="btn pl-copy"><i class="fas fa-copy"></i> Copy</button></div>';
        box.querySelector('.pl-whyb').onclick = whyDialog;
        var hc = box.querySelector('.ph-chip'); if (hc) hc.onclick = function (e) { e.preventDefault(); var hb = el.querySelector('.pl-hedge'); if (hb) hb.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
        box.querySelector('.pl-save').onclick = savePlanDialog;
        box.querySelector('.pl-paper').onclick = paperFromPlan;
        box.querySelector('.pl-ai').onclick = aiReview;
        box.querySelector('.pl-xls').onclick = exportExcel;
        box.querySelector('.pl-copy').onclick = function () { var t = planText(); C.copy(t, E.md(t)); };
    }
    function mShort(m) { if (m == null) return '—'; var y = Math.floor(m / 12), r = Math.round(m - y * 12); if (r === 12) { y++; r = 0; } return (y ? y + ' yr' : '') + (y && r ? ' ' : '') + (r || !y ? r + ' mo' : ''); }
    function tile(l, v, s, tone, key, n) { return '<div class="pl-tile ' + (tone || '') + '"' + (key && window.ISLV ? ISLV.attr(key, n) : '') + '><span>' + esc(l) + '</span><b>' + esc(v) + '</b><small>' + esc(s) + '</small></div>'; }

    // ─────────────── why: the gap, where the growth comes from, what would make the goal reachable ───────────────
    function whyFacts() {
        var s = RES.sim, n = RES.need, i = RES.inp, t = taxSet(), gv = goalValue();
        var needG = rateTo(gv), g50 = rateTo(s.atH.p50), g25 = rateTo(s.atH.p25), g75 = rateTo(s.atH.p75), g5 = rateTo(s.atH.p5);
        var br = P.growthBridge(RES.picks, RES.alloc.w, { cash: RES.alloc.cash, cashRate: t.cashRate, vol: RES.port.vol, typical: g50, years: i.years, cost: t.cost });
        var yr = Math.max(1, Math.round(i.years)), real = REAL.rc && REAL.years === yr && REAL.rc.n ? { share: REAL.rc.share(needG), p50: REAL.rc.p50, p90: REAL.rc.p90, years: yr, from: REAL.from } : null;
        return { s: s, n: n, i: i, gv: gv, needG: needG, needRaw: n.rate, g50: g50, g25: g25, g75: g75, g5: g5, br: br, real: real, mkt: RES.mkt, cash: RES.alloc.cash, vol: RES.port.vol };
    }
    function whyReasons(d) {
        var R = [], s = d.s, i = d.i, gap = d.g50 != null && d.needG != null ? d.g50 - d.needG : null;
        function r(tone, ic, t) { R.push({ tone: tone, ic: ic, t: t }); }
        if (gap != null && gap >= 0) r(2, 'fa-circle-check', 'The goal needs ' + pct(d.needG, 1) + ' a year and this plan typically grows ' + pct(d.g50, 1) + ' — the typical future already gets there; ' + Math.round(s.pHit * 100) + ' % of them do by your date.');
        else if (gap != null) r(-2, 'fa-arrows-left-right', 'The goal needs ' + pct(d.needG, 1) + ' a year; this plan typically grows ' + pct(d.g50, 1) + ' — ' + pct(-gap, 1) + ' short. ' + (s.pHit < 0.005 ? 'None of the simulated futures grow that fast in time.' : 'Only the luckiest ' + Math.round(s.pHit * 100) + ' % of the futures grow that fast.'));
        if (d.n.n <= 18) r(-1, 'fa-hourglass-half', 'Only ' + P.months(d.n.n) + ': over a short time luck decides more than growth — half of the futures end between ' + pct(d.g25, 0) + ' and ' + pct(d.g75, 0) + ' a year, and a big profit has to be earned in one go.');
        if (d.needG != null && d.mkt && d.needG >= d.mkt.r * 2) r(-2, 'fa-chart-line', 'It needs ' + (d.needG / d.mkt.r).toFixed(1) + '× your market view (' + pct(d.mkt.r, 0) + ' a year). Good picks add a few points (calls, sectors, beta: ' + pct(d.br.rows.filter(function (x) { return x.k !== 'mkt' && x.k !== 'cash'; }).reduce(function (a, x) { return a + x.v; }, 0), 1) + ' here) — not several times the market.');
        if (d.real && d.real.share != null) r(d.real.share < 0.1 ? -2 : d.real.share < 0.3 ? -1 : 1, 'fa-landmark', 'Nifty itself grew ' + pct(d.needG, 0) + '+ a year in ' + Math.round(d.real.share * 100) + ' % of all ' + d.real.years + '-year periods since ' + d.real.from + ' (typical ' + pct(d.real.p50, 0) + ', best 1 in 10 ' + pct(d.real.p90, 0) + ').');
        if (i.afterTax && d.needRaw != null && d.needG - d.needRaw > 0.002) r(-1, 'fa-receipt', 'After tax and costs: the profit before tax has to be ' + inr(d.gv - d.n.invested) + ', so the growth needed goes from ' + pct(d.needRaw, 1) + ' to ' + pct(d.needG, 1) + ' a year.');
        if (d.cash >= 0.1) r(-1, 'fa-wallet', pct(d.cash, 0) + ' in cash earns about ' + pct(taxSet().cashRate, 1) + ' — it steadies the plan and slows it by about ' + pct(d.cash * Math.max(0, d.mkt.r - taxSet().cashRate), 1) + ' a year.');
        if (d.br.drag < -0.02) r(-1, 'fa-wave-square', 'The plan swings ' + pct(d.vol, 0) + ' a year: its typical future grows ' + pct(-d.br.drag, 1) + ' a year less than its average (big falls take bigger rises to win back).');
        var call = d.br.rows.filter(function (x) { return x.k === 'call'; })[0];
        if (call && call.v < 0) r(-1, 'fa-thumbs-down', 'On average the stocks\' calls are weak (' + pct(call.v, 1) + ' a year) — the plan holds stocks without strong buy calls.');
        var noF = RES.picks.filter(function (p) { return !p.hasF; }).length;
        if (noF * 2 >= RES.picks.length) r(0, 'fa-file-invoice', noF + ' of ' + RES.picks.length + ' calls come from prices only — read their earnings (Where the money goes) for firmer calls.');
        if (i.market === 'cautious') r(0, 'fa-cloud', 'You chose a cautious market (' + pct(d.mkt.r, 0) + ' a year) — everything starts from that.');
        if (i.shock) r(-1, 'fa-bolt', 'This is the 20 % fall in the first three months what-if.');
        return R;
    }
    /** The ways to close the gap, worked out with quick simulations of the same futures. */
    function whyLevers(d) {
        var s = d.s, i = d.i, L = [], st = RES.start;
        var m50 = s.holdFor(0.5), m70 = s.holdFor(0.7);
        L.push({ k: 'time', ic: 'fa-hourglass-end', n: 'Give it more time', p50: m50, p70: m70,
            t: m50 ? 'Half of the futures reach ' + inr(i.target) + ' by ' + monthDate(st, m50) + ' (' + P.months(m50) + ')' + (m70 ? ', 7 in 10 by ' + monthDate(st, m70) + ' (' + P.months(m70) + ')' : '') + '.' : 'Even in ' + P.months(s.M) + ' fewer than half of the futures get there — change the goal or the money instead.',
            uses: (function () {
                var u70 = m70 && m70 > d.n.n ? { l: P.months(Math.ceil(m70 / 6) * 6) + ' · 70 %', f: { years: Math.ceil(m70 / 6) / 2 } } : null;
                var u50 = m50 && m50 > d.n.n && (!u70 || Math.ceil(m50 / 6) !== Math.ceil(m70 / 6)) ? { l: P.months(Math.ceil(m50 / 6) * 6) + ' · 50 %', f: { years: Math.ceil(m50 / 6) / 2 } } : null;
                return [u50, u70].filter(Boolean);   // the same half-year for both: one button (70 %)
            })() });
        var pr = s.atH.profit, t50 = Math.floor(pr.p50 / 10000) * 10000, t70 = Math.floor(pr.p30 / 10000) * 10000;
        L.push({ k: 'goal', ic: 'fa-bullseye', n: 'Aim for a smaller profit', t: pr.p50 > 0 ? 'By ' + monthDate(st, d.n.n) + ' half of the futures make ' + inr(pr.p50) + ' or more' + (pr.p30 > 0 ? ', 7 in 10 make ' + inr(pr.p30) : '') + (i.afterTax ? ' (after tax)' : '') + '.' : 'Half of the futures make no profit by then — more time is the lever here.',
            uses: [t50 > 0 && t50 < i.target ? { l: inr(t50) + ' · 50 %', f: { target: t50 } } : null, t70 > 0 && t70 < i.target ? { l: inr(t70) + ' · 70 %', f: { target: t70 } } : null].filter(Boolean) });
        if (!i.monthly && pr.p50 > 0) {
            var a50 = Math.ceil(i.target / (pr.p50 / i.amount) / 10000) * 10000, a70 = pr.p30 > 0 ? Math.ceil(i.target / (pr.p30 / i.amount) / 10000) * 10000 : null;
            L.push({ k: 'amount', ic: 'fa-coins', n: 'Invest more', t: 'The same ' + inr(i.target) + ' profit is about 50 % likely from ' + inr(a50) + (a70 ? ', about 70 % from ' + inr(a70) : '') + ' (the same plan, more money).',
                uses: [a50 > i.amount ? { l: inr(a50) + ' · 50 %', f: { amount: a50 } } : null, a70 && a70 > i.amount ? { l: inr(a70) + ' · 70 %', f: { amount: a70 } } : null].filter(Boolean) });
        }
        // a monthly top-up that makes it 50 % likely (bisection on the same futures)
        var sa = RES.simArgs, base = Object.assign({}, sa, { w: RES.alloc.w, cash: RES.alloc.cash, paths: 700 });
        function chance(mo) { return P.simulate(Object.assign({}, base, { monthly: mo })).pHit; }
        // at most a fifth of the starting amount a month — beyond that it is a different plan, not a top-up
        var lo = i.monthly || 0, cap = Math.max(5000, Math.round(i.amount * 0.2 / 1000) * 1000), hi = Math.max(lo, cap), mo = null, pCap = null;
        if (s.pHit < 0.5) {
            pCap = chance(hi);
            if (pCap >= 0.5) { for (var k = 0; k < 14; k++) { var mid = (lo + hi) / 2; if (chance(mid) >= 0.5) hi = mid; else lo = mid; } mo = Math.ceil(hi / 1000) * 1000; }
        }
        if (mo) L.push({ k: 'monthly', ic: 'fa-calendar-plus', n: 'Add money every month', t: 'Adding ' + inr(mo) + ' a month makes it about 50 % likely by your date (the profit counts over everything you put in).', uses: [{ l: inr(mo) + ' a month', f: { monthly: mo } }] });
        else if (pCap != null) L.push({ k: 'monthly', ic: 'fa-calendar-plus', n: 'Add money every month', p: pCap, t: 'Top-ups alone do not get there: even ' + inr(cap) + ' a month makes it ' + Math.round(pCap * 100) + ' % likely by your date — the time is too short for the new money to grow.', uses: [] });
        // other risk levels and the boosters (quick plans of the same futures)
        var rl = [];
        Object.keys(P.RISK).forEach(function (rk) {
            if (rk === i.risk) return;
            try { var b = build(Object.assign({}, i, { risk: rk }), { light: true, paths: 800 }); if (b && !b.empty) rl.push({ rk: rk, p: b.sim.pHit, p5: b.sim.atH.p5 }); } catch (e) { /* skip */ }
        });
        if (rl.length) {
            var bestR = rl.slice().sort(function (a, b) { return b.p - a.p; })[0];
            L.push({ k: 'risk', ic: 'fa-sliders', n: 'Another risk level', p: bestR.p,
                t: rl.map(function (x) { return P.RISK[x.rk].n + ': ' + Math.round(x.p * 100) + ' % chance, worst 1 in 20 ' + inr(x.p5); }).join(' · ') + ' (now ' + Math.round(s.pHit * 100) + ' %, ' + inr(s.atH.p5) + ').' + (bestR.p > s.pHit + 0.01 ? '' : ' The risk level does not change much here.'),
                uses: rl.filter(function (x) { return x.p > s.pHit + 0.01; }).map(function (x) { return { l: 'Use ' + P.RISK[x.rk].n, f: { risk: x.rk } }; }) });
        }
        if (BP && BP.rows && BP.done) {
            var best = BP.rows.filter(function (x) { return x.res && x.res.sim; }).sort(function (a, b) { return b.res.sim.pHit - a.res.sim.pHit; })[0];
            if (best && best.res.sim.pHit > s.pHit + 0.01) L.push({ k: 'boost', ic: 'fa-bolt', n: 'Add high-growth boosters', p: best.res.sim.pHit, t: Math.round(best.share * 100) + ' % in ' + BP.top.map(function (b) { return b.n; }).join(', ') + ' → ' + Math.round(best.res.sim.pHit * 100) + ' % chance, but worst 1 in 20 ' + inr(best.res.sim.atH.p5) + ' (now ' + inr(s.atH.p5) + ').', uses: [{ l: 'Use ' + Math.round(best.share * 100) + ' %', boost: best.share }] });
        }
        return L;
    }
    function whyScale(d) {
        var vals = [d.needG, d.g25, d.g75, d.g50, d.real && d.real.p90, d.real && d.real.p50, d.mkt && d.mkt.r].filter(function (v) { return v != null && isFinite(v); });
        var lo = Math.min(0, Math.min.apply(null, vals)), hi = Math.max.apply(null, vals) * 1.12 + 0.01, W = 640, pl = 10, pr = 10;
        var x = function (v) { return pl + (W - pl - pr) * (v - lo) / (hi - lo); };
        var ticks = []; for (var tv = Math.ceil(lo * 10) / 10; tv <= hi; tv += hi - lo > 0.8 ? 0.2 : 0.1) ticks.push(tv);
        // two labels on one row: when close, the left one ends at its line and the right one starts at its own
        function pair(a, b, top) {
            var list = [a, b].filter(function (m) { return m && m.v != null && isFinite(m.v); }).sort(function (p1, p2) { return p1.v - p2.v; }), out = '';
            list.forEach(function (m, k) {
                var X0 = x(m.v), close = list.length === 2 && Math.abs(x(list[1].v) - x(list[0].v)) < 170;
                var anc = close ? (k === 0 ? 'end' : 'start') : X0 > W - 110 ? 'end' : X0 < 110 ? 'start' : 'middle', dx = anc === 'end' ? -4 : anc === 'start' ? 4 : 0;
                out += '<line x1="' + X0 + '" x2="' + X0 + '" y1="' + (top ? 18 : 30) + '" y2="' + (top ? 60 : 70) + '" stroke="' + m.col + '" stroke-width="2.5"' + (m.dash ? ' stroke-dasharray="3 3"' : '') + '/>' +
                    '<text x="' + (X0 + dx) + '" y="' + (top ? 13 : 82) + '" text-anchor="' + anc + '" font-size="11.5" font-weight="700" fill="' + m.col + '">' + esc(m.l) + '</text>';
            });
            return out;
        }
        return '<svg class="pl-wyscale" viewBox="0 0 ' + W + ' 96" role="img" aria-label="What the goal needs against what the plan grows">' +
            ticks.map(function (tv) { return '<line x1="' + x(tv) + '" x2="' + x(tv) + '" y1="30" y2="58" stroke="#e2e8f0"/><text x="' + x(tv) + '" y="94" font-size="10" text-anchor="middle" fill="#94a3b8">' + Math.round(tv * 100) + '%</text>'; }).join('') +
            '<rect x="' + x(d.g25) + '" y="30" width="' + Math.max(2, x(d.g75) - x(d.g25)) + '" height="28" rx="5" fill="#dbeafe"/>' +
            pair({ v: d.g50, col: '#1d4ed8', l: 'Typically ' + pct(d.g50, 1) }, { v: d.needG, col: '#b91c1c', l: 'Needs ' + pct(d.needG, 1) }, true) +
            (d.real ? pair({ v: d.real.p50, col: '#64748b', l: 'Nifty typical ' + pct(d.real.p50, 0), dash: true }, { v: d.real.p90, col: '#94a3b8', l: 'Nifty best 1 in 10 ' + pct(d.real.p90, 0), dash: true }, false)
                : pair({ v: d.mkt.r, col: '#64748b', l: 'Market view ' + pct(d.mkt.r, 0), dash: true }, null, false)) + '</svg>' +
            '<div class="pl-wyleg"><span><i style="background:#dbeafe"></i>half of the plan\'s futures (' + pct(d.g25, 0) + ' – ' + pct(d.g75, 0) + ' a year)</span><span><i style="background:#1d4ed8"></i>the typical future</span><span><i style="background:#b91c1c"></i>what the goal needs</span><span><i style="background:#64748b"></i>Nifty</span></div>';
    }
    function whyBridge(d) {
        var br = d.br, rows = br.rows.slice(), mx = 0.0001;
        rows.push({ k: 'mean', t: 'Expected growth (the average future)', v: br.mean, sum: true });
        rows.push({ k: 'drag', t: 'Swings: the typical future grows less than the average', v: br.drag });
        if (br.costs != null) rows.push({ k: 'costs', t: 'Costs of buying and selling', v: br.costs });
        if (br.other != null && Math.abs(br.other) > 0.0005) rows.push({ k: 'other', t: 'The rest (the order of the months' + (d.i.monthly ? ', the top-ups' : '') + ')', v: br.other });
        if (br.typical != null) rows.push({ k: 'typ', t: 'This plan typically grows', v: br.typical, sum: true });
        rows.forEach(function (r) { mx = Math.max(mx, Math.abs(r.v)); });
        return '<table class="pl-wybr">' + rows.map(function (r) {
            var w = Math.abs(r.v) / mx * 100;
            return '<tr class="' + (r.sum ? 'sum' : '') + '"><td>' + esc(r.t) + '</td><td class="r ' + (r.sum ? '' : r.v >= 0 ? 'up' : 'down') + '">' + (r.sum ? '' : r.v >= 0 ? '+' : '') + pct(r.v, 1) + '</td><td class="bar"><i class="' + (r.sum ? 'sum' : r.v >= 0 ? 'up' : 'down') + '" style="width:' + w.toFixed(1) + '%"></i></td></tr>';
        }).join('') + '<tr class="need"><td>What the goal needs</td><td class="r"><b>' + pct(d.needG, 1) + '</b></td><td class="bar"><i class="need" style="width:' + Math.min(100, Math.abs(d.needG) / mx * 100).toFixed(1) + '%"></i></td></tr></table>';
    }
    function whyLadder(d) {
        var s = d.s, pts = [6, 12, 18, 24, 36, 48, 60, 84, 120].filter(function (m) { return m <= s.M; });
        if (pts.indexOf(d.n.n) < 0 && d.n.n <= s.M) { pts.push(d.n.n); pts.sort(function (a, b) { return a - b; }); }
        return '<div class="pl-wylad">' + pts.map(function (m) {
            var p = s.hit[m] || 0, me = m === d.n.n;
            return '<div class="' + (me ? 'me' : '') + '"><span>' + esc(monthDate(RES.start, m)) + '</span><i><b style="height:' + Math.max(2, p * 100).toFixed(0) + '%" class="' + (p >= 0.75 ? 'g2' : p >= 0.5 ? 'g1' : p >= 0.25 ? 'g0' : 'gn') + '"></b></i><em>' + Math.round(p * 100) + '%</em><small>' + esc(mShort(m)) + (me ? ' · your date' : '') + '</small></div>';
        }).join('') + '</div>';
    }
    function whyDialog() {
        if (!RES || RES.empty) return;
        var d = whyFacts(), s = d.s, v = RES.verdict, R = whyReasons(d);
        var m = C.modal({
            title: 'Why "' + v.n + '"?', wide: true,
            html: '<div class="pl-wy"><div class="pl-wyh">' + ringSvg(s.pHit, v.tone, 84) + '<div><div class="pl-verd v' + v.tone + '">' + esc(v.n) + '</div><b>' + Math.round(s.pHit * 100) + '% chance of ' + esc(inr(d.i.target)) + ' profit' + (d.i.afterTax ? ' after tax' : '') + ' by ' + esc(monthDate(RES.start, d.n.n)) + '</b>' +
                '<div class="muted">' + esc(inr(d.n.invested)) + ' has to become ' + esc(inr(d.gv)) + ' in ' + esc(P.months(d.n.n)) + ' — ' + pct(d.needG, 1) + ' a year. This plan typically grows ' + pct(d.g50, 1) + '.</div></div></div>' +
                '<h4>The gap</h4>' + whyScale(d) +
                '<div class="pl-wy2"><div><h4>Where the plan\'s growth comes from <small class="muted">a year</small></h4>' + whyBridge(d) + '</div>' +
                '<div><h4>Why</h4><ul class="pl-wyrs">' + R.map(function (r) { return '<li class="t' + r.tone + '"><i class="fas ' + r.ic + '"></i><span>' + esc(r.t) + '</span></li>'; }).join('') + '</ul></div></div>' +
                '<h4>The chance by date <small class="muted">same goal, same plan — when it gets more likely</small></h4>' + whyLadder(d) +
                '<h4>What would make it reachable</h4><div class="pl-wylev"><div class="pl-wait"><i class="fas fa-circle-notch fa-spin"></i> Working out the levers on the same futures…</div></div>' +
                '<p class="muted pl-wyfoot">The same simulated futures as the plan; the levers change one thing at a time. Information, not investment advice.</p></div>',
            buttons: [{ label: 'Close' }]
        });
        setTimeout(function () {
            var box = m.el.querySelector('.pl-wylev'); if (!box) return;
            var L = [];
            try { L = whyLevers(d); } catch (e) { box.innerHTML = '<p class="pl-bad">' + esc(e.message) + '</p>'; return; }
            box.innerHTML = L.map(function (l, ix) {
                return '<div class="pl-wylv"><div class="pl-wylvh"><i class="fas ' + l.ic + '"></i><b>' + esc(l.n) + '</b>' + (l.p != null ? '<span class="sp"></span><span class="pl-wyp ' + (l.p >= 0.5 ? 'ok' : 'mid') + '">' + Math.round(l.p * 100) + '%</span>' : '') + '</div>' +
                    '<p>' + esc(l.t) + '</p><div class="pl-wyuse">' + (l.uses || []).map(function (u, j) { return '<button class="btn sm' + (j === 0 ? ' btn-primary' : '') + '" data-lv="' + ix + '" data-u="' + j + '">' + esc(u.l) + '</button>'; }).join('') + '</div></div>';
            }).join('') || '<p class="muted">Nothing to change — the goal is already within reach.</p>';
            each(box, '[data-lv]', function (b) {
                b.onclick = function () {
                    var u = L[+b.getAttribute('data-lv')].uses[+b.getAttribute('data-u')];
                    m.close(); applyLever(u);
                };
            });
        }, 40);
    }
    function applyLever(u) {
        if (u.boost) {
            var top = topBoosters(RES.boost, 3), inp = boostInp(RES.inp, top, u.boost);
            S.add = inp.add; S.boost = inp.boost; S.locks = inp.locks;
        }
        var f = u.f || {};
        if (f.years != null) S.years = f.years;
        if (f.target != null) S.target = P.inr(f.target, true).replace('₹', '');
        if (f.amount != null) S.amount = P.inr(f.amount, true).replace('₹', '');
        if (f.monthly != null) S.monthly = P.inr(f.monthly, true).replace('₹', '');
        if (f.risk) S.risk = f.risk;
        save(); syncForm(); run();
        C.toast('Planned again with the change');
    }

    // ─────────────── charts ───────────────
    /** The fan: 5–95 % and 25–75 % of the futures, the typical path, what you put in, the goal; `actual` [{m, v}] for a saved plan. */
    function drawFan(box, sim, o) {
        if (!box) return;
        var W = Math.max(420, box.clientWidth || 760), Hh = 300, pl = 74, pr = 96, pt = 16, pb = 30, M = sim.M, b = sim.bands;
        var goal = function (m) { return o.amount + (o.monthly || 0) * m + o.target; };
        var hi = Math.max(b.p95[M], goal(M)) * 1.04, lo = Math.min(b.p5.reduce(function (a, v) { return Math.min(a, v); }, Infinity), o.amount) * 0.92;
        (o.actual || []).concat(o.bench || []).forEach(function (a) { hi = Math.max(hi, a.v * 1.04); lo = Math.min(lo, a.v * 0.96); });
        var x = function (m) { return pl + (W - pl - pr) * m / M; }, y = function (v) { return pt + (Hh - pt - pb) * (1 - (v - lo) / (hi - lo)); };
        function area(a, z) { var s = 'M' + x(0) + ',' + y(a[0]); for (var m = 1; m <= M; m++) s += 'L' + x(m) + ',' + y(a[m]); for (var k = M; k >= 0; k--) s += 'L' + x(k) + ',' + y(z[k]); return s + 'Z'; }
        function line(f) { var s = ''; for (var m = 0; m <= M; m++) s += (m ? 'L' : 'M') + x(m).toFixed(1) + ',' + y(f(m)).toFixed(1); return s; }
        var ticks = [], step = (hi - lo) / 5;
        var mag = Math.pow(10, Math.floor(Math.log10(step))), nice = [1, 2, 2.5, 5, 10].map(function (k) { return k * mag; }).filter(function (k) { return k >= step; })[0];
        for (var v = Math.ceil(lo / nice) * nice; v <= hi; v += nice) ticks.push(v);
        var mstep = M <= 24 ? 6 : M <= 60 ? 12 : M <= 120 ? 24 : 36, xt = [];
        for (var mm = 0; mm <= M; mm += mstep) xt.push(mm);
        var hf = o.holdFor, H = sim.H;
        // the "typical" label keeps 14 px from the goal's, on its own side of it
        function labelY(yt, yg) { if (Math.abs(yt - yg) < 14) yt = yt <= yg ? yg - 14 : yg + 14; return Math.min(Hh - pb - 6, Math.max(pt + 8, yt)); }
        var svg = '<svg class="pl-fsvg" width="' + W + '" height="' + Hh + '" role="img" aria-label="Simulated value of the plan month by month">' +
            ticks.map(function (t) { return '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(t) + '" y2="' + y(t) + '" class="gr"/><text x="' + (pl - 6) + '" y="' + y(t) + '" class="ax" text-anchor="end" dominant-baseline="central">' + esc(inr(t)) + '</text>'; }).join('') +
            xt.map(function (m) { return '<text x="' + x(m) + '" y="' + (Hh - 10) + '" class="ax" text-anchor="middle">' + esc(m ? monthDate(o.start, m) : o.label0 || 'Now') + '</text>'; }).join('') +
            '<path d="' + area(b.p95, b.p5) + '" fill="' + BAND + '" fill-opacity=".13"/>' +
            '<path d="' + area(b.p75, b.p25) + '" fill="' + BAND + '" fill-opacity=".24"/>' +
            '<path d="' + line(function (m) { return m < sim.invested.length ? sim.invested[m] : o.amount + (o.monthly || 0) * m; }) + '" class="inv"/>' +
            '<path d="' + line(goal) + '" class="goal" stroke="' + GOAL + '"/>' +
            '<path d="' + line(function (m) { return b.p50[m]; }) + '" class="med" stroke="' + MED + '"/>' +
            '<line x1="' + x(H) + '" x2="' + x(H) + '" y1="' + pt + '" y2="' + (Hh - pb) + '" class="hz"/><text x="' + (x(H) + 4) + '" y="' + (pt + 10) + '" class="lb">your date</text>' +
            (hf && hf !== H && hf <= M ? '<line x1="' + x(hf) + '" x2="' + x(hf) + '" y1="' + pt + '" y2="' + (Hh - pb) + '" class="hf"/><text x="' + (x(hf) + 4) + '" y="' + (pt + 24) + '" class="lb hfl">stay invested</text>' : '') +
            (o.bench && o.bench.length > 1 ? '<path d="' + o.bench.map(function (a, k) { return (k ? 'L' : 'M') + x(a.m).toFixed(1) + ',' + y(a.v).toFixed(1); }).join('') + '" class="nif"/>' : '') +
            (o.actual && o.actual.length ? '<path d="' + o.actual.map(function (a, k) { return (k ? 'L' : 'M') + x(a.m).toFixed(1) + ',' + y(a.v).toFixed(1); }).join('') + '" class="act" stroke="' + ACT + '"/>' +
                '<circle cx="' + x(o.actual[o.actual.length - 1].m) + '" cy="' + y(o.actual[o.actual.length - 1].v) + '" r="4.5" fill="' + ACT + '" stroke="#fff" stroke-width="2"/>' : '') +
            '<text x="' + (W - pr + 6) + '" y="' + y(goal(M)) + '" class="lb" fill="' + GOAL + '" dominant-baseline="central">goal ' + esc(inr(goal(M))) + '</text>' +
            '<text x="' + (W - pr + 6) + '" y="' + labelY(y(b.p50[M]), y(goal(M))) + '" class="lb" fill="' + MED + '" dominant-baseline="central">typical ' + esc(inr(b.p50[M])) + '</text>' +
            '<line class="cx" x1="0" x2="0" y1="' + pt + '" y2="' + (Hh - pb) + '" hidden/><rect class="hit" x="' + pl + '" y="' + pt + '" width="' + (W - pl - pr) + '" height="' + (Hh - pt - pb) + '" fill="transparent"/></svg><div class="pl-tip" hidden></div>';
        box.innerHTML = svg;
        var rect = box.querySelector('.hit'), cx = box.querySelector('.cx'), tip = box.querySelector('.pl-tip');
        rect.addEventListener('mousemove', function (e) {
            var bb = rect.getBoundingClientRect(), m = Math.max(0, Math.min(M, Math.round((e.clientX - bb.left) / bb.width * M)));
            cx.setAttribute('x1', x(m)); cx.setAttribute('x2', x(m)); cx.hidden = false;
            var act = (o.actual || []).filter(function (a) { return Math.abs(a.m - m) < 0.6; }).pop(), nf = (o.bench || []).filter(function (a) { return Math.abs(a.m - m) < 0.6; }).pop();
            tip.hidden = false;
            tip.innerHTML = '<b>' + esc(m ? monthDate(o.start, m) + ' · month ' + m : o.label0 || 'Now') + '</b>' +
                '<div><i style="background:' + MED + '"></i>typical ' + esc(inr(b.p50[m])) + '</div>' +
                '<div><i style="background:' + BAND + ';opacity:.5"></i>half between ' + esc(inr(b.p25[m])) + ' and ' + esc(inr(b.p75[m])) + '</div>' +
                '<div><i style="background:' + BAND + ';opacity:.25"></i>1 in 20 below ' + esc(inr(b.p5[m])) + ', above ' + esc(inr(b.p95[m])) + '</div>' +
                '<div><i class="dash" style="border-color:' + GOAL + '"></i>goal ' + esc(inr(goal(m))) + ' · ' + Math.round((sim.hit[m] || 0) * 100) + '% reached it by now</div>' +
                (act ? '<div><i style="background:' + ACT + '"></i>yours ' + esc(inr(act.v)) + '</div>' : '') +
                (nf ? '<div><i class="dash" style="border-color:#64748b"></i>the same money in Nifty ' + esc(inr(nf.v)) + '</div>' : '');
            var left = x(m) + 14; if (left > W - 250) left = x(m) - 254;
            tip.style.left = left + 'px'; tip.style.top = '18px';
        });
        rect.addEventListener('mouseleave', function () { cx.hidden = true; tip.hidden = true; });
    }
    function legendHtml(actual, bench) {
        return '<span><i style="background:' + MED + '"></i>typical future</span><span><i style="background:' + BAND + ';opacity:.45"></i>half of the futures</span><span><i style="background:' + BAND + ';opacity:.2"></i>9 in 10</span>' +
            '<span><i class="dash" style="border-color:' + GOAL + '"></i>your goal</span><span><i class="dash" style="border-color:#94a3b8"></i>what you put in</span>' + (actual ? '<span><i style="background:' + ACT + '"></i>your plan so far</span>' : '') +
            (bench ? '<span><i class="dash" style="border-color:#64748b"></i>the same money in Nifty</span>' : '');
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
    function lockedIdx() { return (RES && RES.mix && RES.mix.locked) || {}; }
    function defShare() { var R0 = P.RISK[RES.inp.risk] || P.RISK.balanced; return Math.round(R0.cap * 2 / 3 * 200) / 200; }
    /** You set a stock's share (in %): it stays, the rest of the portfolio follows. */
    function setLock(sym, v) {
        if (!(v >= 0)) return;
        S.locks[sym] = Math.min(100, v) / 100; save(); run(true);
    }
    function unlock(sym) { delete S.locks[sym]; save(); run(true); }
    var NEXTF = null;
    function focusKey() {
        if (NEXTF) { var f = NEXTF; NEXTF = null; return f; }
        var ae = document.activeElement;
        if (!el || !ae || !el.contains(ae)) return null;
        if (ae.getAttribute('data-wsym')) return '[data-wsym="' + ae.getAttribute('data-wsym') + '"]';
        if (ae.getAttribute('data-ssec')) return '[data-ssec="' + ae.getAttribute('data-ssec') + '"]';
        if (ae.classList.contains('pl-wcash')) return '.pl-wcash';
        return null;
    }
    function refocus(sel) { var x = sel && el.querySelector(sel); if (x) { x.focus(); if (x.select) x.select(); } }
    function wInput(cls, attr, v, title) { return '<input class="pl-in xs ' + cls + '" ' + attr + ' type="number" min="0" max="100" step="0.5" value="' + (v * 100).toFixed(1) + '" title="' + esc(title) + '">'; }
    /** Is every rupee placed? stocks + cash = 100 %. */
    function allocSum(w, cashW) { var t = cashW; w.forEach(function (x) { t += x; }); return t; }
    function allocChip(w, cashW) {
        var t = allocSum(w, cashW), ok = Math.abs(t - 1) < 0.0005;
        return '<span class="pl-a100 ' + (ok ? 'ok' : 'bad') + '" title="Stocks ' + pct(t - cashW, 1) + ' + cash ' + pct(cashW, 1) + '"><i class="fas ' + (ok ? 'fa-circle-check' : 'fa-triangle-exclamation') + '"></i> ' + pct(t, 1) + ' allocated</span>';
    }
    function totalRow(w, cashW, ord, i) {
        var t = allocSum(w, cashW), ok = Math.abs(t - 1) < 0.0005, st = t - cashW, inv = ord.invested / i.amount, left = ord.cash / i.amount;
        return '<tr class="pl-total"><td colspan="3"><b>Total</b> <span class="muted">stocks ' + pct(st, 1) + ' + cash ' + pct(cashW, 1) + '</span></td>' +
            '<td class="r"><span class="pl-a100 ' + (ok ? 'ok' : 'bad') + '"><i class="fas ' + (ok ? 'fa-circle-check' : 'fa-triangle-exclamation') + '"></i> ' + pct(t, 1) + '</span></td>' +
            '<td class="r"><b>' + esc(inr(i.amount, true)) + '</b></td>' +
            '<td colspan="6"><div class="pl-tmeter" role="img" aria-label="Stocks and cash"><i style="width:' + (inv * 100).toFixed(2) + '%" class="st"></i><i style="width:' + (Math.max(0, left - cashW) * 100).toFixed(2) + '%" class="lo"></i><i style="width:' + (cashW * 100).toFixed(2) + '%" class="ca"></i></div>' +
            '<small class="muted">In whole shares at today\'s prices: <b>' + esc(inr(ord.invested)) + '</b> in shares (' + pct(inv, 1) + ') + <b>' + esc(inr(ord.cash)) + '</b> in cash (' + pct(left, 1) + ')' +
            (left - cashW > 0.0005 ? ' — ' + pct(left - cashW, 1) + ' of it is what whole shares leave over' : '') +
            (i.monthly ? ' · each month put ' + esc(inr(i.monthly)) + ' in the same shares' : '') + (ok ? '' : ' · <b class="pl-bad">' + pct(1 - t, 1) + ' is not placed</b>') + '</small></td></tr>';
    }
    function paintAlloc() {
        var box = el.querySelector('.pl-alloc');
        if (!box) return;
        var cols = secColors(), w = RES.alloc.w, base = RES.wBase || w, by = {}, ord = RES.orders, i = RES.inp, lk = lockedIdx(), nL = Object.keys(lk).length;
        RES.picks.forEach(function (p, k) { by[p.k] = (by[p.k] || 0) + w[k]; });
        var segs = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; });
        var cashW = Math.max(0, RES.alloc.cash);
        var noF = RES.picks.filter(function (p) { return !p.hasF; });
        var cmp = '';
        if (RES.baseSim) {
            var d = RES.sim.pHit - RES.baseSim.pHit, c = +S.conf || 0.6, h1 = RES.sim.holdFor(c), h0 = RES.baseSim.holdFor(c);
            cmp = '<div class="pl-mixcmp"><i class="fas fa-scale-balanced"></i><span><b>Your mix</b>: ' + Math.round(RES.sim.pHit * 100) + '% chance, stay ' + mShort(h1) + ', worst 1 in 20 ' + esc(inr(RES.sim.atH.p5)) +
                ' · <b>the planner\'s mix</b>: ' + Math.round(RES.baseSim.pHit * 100) + '%, stay ' + mShort(h0) + ', worst 1 in 20 ' + esc(inr(RES.baseSim.atH.p5)) + '</span>' +
                '<b class="' + (d > 0.005 ? 'up' : d < -0.005 ? 'down' : 'muted') + '">' + (Math.abs(d) < 0.005 ? 'same chance' : (d > 0 ? '+' : '−') + Math.round(Math.abs(d) * 100) + ' points') + '</b></div>';
        }
        var warn = (RES.mix ? RES.mix.notes.concat(RES.mix.warn || []) : []);
        box.innerHTML = '<div class="sx-h"><b>Where the money goes</b><span class="muted">' + RES.picks.length + ' stocks in ' + segs.length + ' sector' + (segs.length === 1 ? '' : 's') + ' · ' + esc((P.RISK[i.risk] || P.RISK.balanced).n) + ' risk</span>' +
            (nL ? '<span class="pl-yours"><i class="fas fa-lock"></i> your mix · ' + nL + ' share' + (nL === 1 ? '' : 's') + ' set by you</span>' : '<span class="pl-edithint"><i class="fas fa-pen"></i> type a share to change it — the rest follows</span>') + allocChip(w, cashW) + '<span class="sp"></span>' +
            (nL ? '<button class="btn sm pl-resetmix" title="Forget the shares you set"><i class="fas fa-rotate-left"></i> The planner\'s mix</button>' : '') +
            (noF.length ? '<button class="btn sm pl-readf" title="Read their results (Screener.in) so the calls use earnings too"><i class="fas fa-file-invoice"></i> Read earnings of ' + noF.length + '</button>' : '') + '</div>' + cmp +
            '<div class="pl-bar" role="img" aria-label="Share of the money per sector">' + segs.map(function (k) { var s = secInfo(k); return '<i style="width:' + (by[k] * 100).toFixed(2) + '%;background:' + cols[k] + '" title="' + esc((s ? s.n : k) + ' ' + pct(by[k], 0)) + '"></i>'; }).join('') +
            (cashW > 0.001 ? '<i style="width:' + (cashW * 100).toFixed(2) + '%;background:' + CASH + '" title="Cash ' + pct(cashW, 0) + '"></i>' : '') + '</div>' +
            '<div class="pl-barleg">' + segs.map(function (k) { var s = secInfo(k); return '<span><i style="background:' + cols[k] + '"></i>' + esc(s ? s.n : k) + ' ' + wInput('pl-sw', 'data-ssec="' + esc(k) + '"', by[k], 'This sector\'s share — its stocks keep their proportions, the other sectors follow') + '% · ' + esc(inr(i.amount * by[k])) + '</span>'; }).join('') +
            '<span><i style="background:' + CASH + '"></i>Cash ' + wInput('pl-wcash', '', cashW, 'Keep this much in cash (0–50 %) — the stocks share the rest') + '%</span></div>' +
            '<div class="sx-scroll"><table class="sx-rt pl-tbl"><thead><tr><th>Stock</th><th>Sector</th><th>Call</th><th class="r" title="Type a share to set it — the other stocks follow in the planner\'s proportions; the lock frees it again">Share <i class="fas fa-pen muted"></i></th><th class="r">Amount</th><th class="r">Buy</th><th>How to buy</th><th class="r" title="Sell if it closes below the stop · book part of the profit at the target">Stop · target</th><th class="r" title="Expected growth a year (estimate) — hover a value for its parts">Growth / yr</th><th class="r" title="How much it swings in a year (two-year history) · beta: how much it moves with the market (Nifty = 1)">Swings · beta</th><th></th></tr></thead><tbody>' +
            RES.picks.map(function (p, k) {
                var o = ord.rows.filter(function (r) { return r.sym === p.sym; })[0], ex = RES.exits[k], isL = lk[k] != null, diff = Math.abs(w[k] - base[k]) > 0.0005;
                var tag = p.booster ? ' <span class="pl-tag bst" title="High-growth booster you added"><i class="fas fa-bolt"></i> booster</span>' : p.added ? ' <span class="pl-tag add">added</span>' : '';
                return '<tr data-sym="' + esc(p.sym) + '" data-k="' + esc(p.k) + '" class="' + (isL ? 'pl-locked' : '') + '"><td><span class="pl-dot" style="background:' + cols[p.k] + '"></span><a href="#" class="pl-stk"><b>' + esc(p.n) + '</b></a> <span class="muted">' + esc(code(p.sym)) + '</span>' + tag + (p.hasF ? '' : ' <i class="fas fa-chart-line muted" title="Price-based call — earnings not read yet"></i>') + '</td>' +
                    '<td>' + esc(p.sn) + '</td><td>' + callChip(p.call) + ' <small class="muted">' + p.score + '</small></td>' +
                    '<td class="r pl-wc"><span class="pl-wedit">' + wInput('pl-w', 'data-wsym="' + esc(p.sym) + '"', w[k], 'This stock\'s share of the money') + '<b>%</b>' +
                    (isL ? '<button class="pl-lk" data-unlock="' + esc(p.sym) + '" title="You set this share — click to let the planner decide again"><i class="fas fa-lock"></i></button>' : '<span class="pl-lk off" title="The planner sets this share"><i class="fas fa-lock-open"></i></span>') + '</span>' +
                    (diff ? '<small class="pl-wbase">planner ' + pct(base[k], 1) + '</small>' : '') + '</td><td class="r">' + esc(inr(i.amount * w[k], true)) + '</td>' +
                    '<td class="r">' + (o ? o.qty + ' × ' + X.num(o.price) : '—') + '</td><td class="pl-how">' + esc(howToBuy(p, k)) + '</td>' +
                    '<td class="r pl-st2">' + X.num(ex.stop) + ' <small class="muted">' + pct(ex.stop / p.price - 1, 0) + '</small><br><span class="muted">' + (ex.target ? '→ ' + X.num(ex.target) + ' <small>+' + pct(ex.target / p.price - 1, 0) + '</small>' : 'no target') + '</span></td>' +
                    '<td class="r" title="' + esc(p.muParts.map(function (x) { return x.t + ': ' + pct(x.v, 1); }).join('\n')) + '">' + pct(p.mu, 1) + '</td><td class="r">' + pct(p.vol, 0) + (p.beta != null ? ' <small class="muted">β' + p.beta.toFixed(2) + '</small>' : '') + '</td>' +
                    '<td><a href="#" class="pl-x" title="' + (p.added ? 'Take it out again' : 'Leave it out and plan again') + '">✕</a></td></tr>';
            }).join('') +
            '<tr class="pl-cashrow"><td><span class="pl-dot" style="background:' + CASH + '"></span><b>Cash</b> <span class="muted">kept aside</span></td><td class="muted">—</td><td class="muted"><small>earns ~' + pct(S.tax.cashRate / 100, 1) + ' a year</small></td>' +
            '<td class="r pl-wc"><span class="pl-wedit">' + wInput('pl-wcash', 'data-cashrow="1"', cashW, 'Keep this much in cash (0–50 %) — the stocks share the rest') + '<b>%</b><span class="pl-lk off"><i class="fas fa-wallet"></i></span></span></td>' +
            '<td class="r">' + esc(inr(i.amount * cashW, true)) + '</td><td class="r muted">—</td><td class="pl-how">For the top-ups, the next buys on pullbacks and a hedge when the market turns</td><td colspan="4"></td></tr>' +
            '</tbody><tfoot>' + totalRow(w, cashW, ord, i) + '</tfoot></table></div>' +
            (warn.length ? '<ul class="pl-notes pl-warn">' + warn.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' : '') +
            (RES.alloc.notes.length || RES.pk.notes.length ? '<ul class="pl-notes">' + RES.pk.notes.concat(RES.alloc.notes).map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' : '');
        each(box, '.pl-stk', function (a) { a.onclick = function (e) { e.preventDefault(); var tr = a.closest('tr'); ISXR.openStock(tr.getAttribute('data-sym'), tr.getAttribute('data-k')); }; });
        each(box, '.pl-x', function (a) { a.onclick = function (e) { e.preventDefault(); removeStock(a.closest('tr').getAttribute('data-sym')); }; });
        var ws = Array.prototype.slice.call(box.querySelectorAll('.pl-w'));
        ws.forEach(function (inp, k) {
            inp.onchange = function () { setLock(inp.getAttribute('data-wsym'), +inp.value); };
            inp.onkeydown = function (e) {
                if (e.key === 'Enter') { e.preventDefault(); inp.onchange(); inp.onchange = null; }
                else if (e.key === 'Tab') { var nx = ws[k + (e.shiftKey ? -1 : 1)]; if (nx) { e.preventDefault(); NEXTF = '[data-wsym="' + nx.getAttribute('data-wsym') + '"]'; if (+inp.value !== +(RES.alloc.w[k] * 100).toFixed(1)) inp.onchange(); else { NEXTF = null; nx.focus(); nx.select(); } } }
            };
        });
        each(box, '[data-unlock]', function (b) { b.onclick = function () { unlock(b.getAttribute('data-unlock')); }; });
        each(box, '.pl-sw', function (inp) {
            inp.onkeydown = function (e) { if (e.key === 'Enter') inp.blur(); };
            inp.onchange = function () {
                var v = +inp.value; if (!(v >= 0)) return;
                var k = inp.getAttribute('data-ssec'), ls = P.sectorLocks(RES.alloc.w, RES.picks.map(function (p) { return p.k; }), k, Math.min(100, v) / 100);
                Object.keys(ls).forEach(function (ix) { S.locks[RES.picks[+ix].sym] = Math.round(ls[ix] * 1e6) / 1e6; });
                save(); run(true);
            };
        });
        each(box, '.pl-wcash', function (wc) {
            wc.onkeydown = function (e) { if (e.key === 'Enter') wc.blur(); };
            wc.onchange = function () { var v = +wc.value; if (!(v >= 0 && v <= 50)) { C.toast('Cash: between 0 and 50 %', 'err'); wc.value = (cashW * 100).toFixed(1); return; } S.cash = String(v); save(); syncForm(); run(true); };
        });
        var rm = box.querySelector('.pl-resetmix'); if (rm) rm.onclick = function () { S.locks = {}; save(); run(); };
        var rf = box.querySelector('.pl-readf');
        if (rf) rf.onclick = function () {
            rf.disabled = true; rf.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Reading…';
            ISXR.readFunds(noF.map(function (p) { return p.sym; })).then(function () { DATA = null; run(); });
        };
    }
    /** ✕ on a stock: one you added goes away again; one the planner chose is left out. */
    function removeStock(s) {
        delete S.locks[s];
        if (S.add.indexOf(s) >= 0) { S.add = S.add.filter(function (x) { return x !== s; }); delete S.boost[s]; }
        else if (S.exclude.indexOf(s) < 0) S.exclude.push(s);
        if (S.mode === 'stocks') S.stocks = S.stocks.filter(function (x) { return x !== s; });
        save(); syncForm(); run();
    }

    // ─────────────── boosters: faster growth for the short term ───────────────
    function boostRow(label, sim, base, share) {
        var c = +S.conf || 0.6, d = sim.pHit - base.pHit, hf = sim.holdFor(c);
        return '<tr' + (share == null ? ' class="pl-base"' : '') + '><td>' + label + '</td><td class="r"><b>' + Math.round(sim.pHit * 100) + '%</b>' + (share != null ? ' <small class="' + (d > 0.005 ? 'up' : d < -0.005 ? 'down' : 'muted') + '">' + (Math.abs(d) < 0.005 ? '' : (d > 0 ? '+' : '−') + Math.round(Math.abs(d) * 100)) + '</small>' : '') + '</td>' +
            '<td class="r">' + (hf ? mShort(hf) : '> ' + mShort(sim.M)) + '</td><td class="r">' + esc(inr(sim.atH.profit.p50)) + '</td><td class="r">' + esc(inr(sim.atH.p5)) + '</td><td class="r">' + pct(sim.dd.med, 0) + '</td><td class="r">' + Math.round(sim.pLoss * 100) + '%</td>' +
            '<td>' + (share != null ? '<a href="#" data-bsl="' + share + '">Use</a>' : '') + '</td></tr>';
    }
    function paintBoost() {
        var box = el && el.querySelector('.pl-boost');
        if (!box || !RES || RES.empty) return;
        var B = RES.boost || [], s0 = RES.sim;
        if (!B.length) {
            box.innerHTML = '<div class="sx-h"><b><i class="fas fa-bolt"></i> Speed it up</b><span class="muted">high-growth, high-beta stocks</span></div><p class="muted">No stock outside the plan has a buy call and either moves more than the market (beta above 1.1) or is expected to grow faster than this plan (' + pct(RES.port.mu, 0) + ' a year) — nothing to add today.</p>';
            return;
        }
        var names = BP && BP.top ? BP.top.map(function (b) { return b.n; }).join(', ') : '';
        box.innerHTML = '<div class="sx-h"><b><i class="fas fa-bolt"></i> Speed it up — high-growth, high-beta stocks</b><span class="muted">a booster for the short term</span></div>' +
            '<p class="pl-bnote">Stocks with a buy call that move more than the market (beta above 1.1) or are expected to grow faster than your plan (<b>' + pct(RES.port.mu, 1) + '</b> a year). In a rising market they bring the goal closer; in a falling one they fall harder — the table shows both sides, simulated with the same futures as your plan.</p>' +
            (BP ? '<div class="pl-bsl"><i class="fas fa-bolt"></i> A booster share = <b>' + esc(names) + '</b> <span class="muted">(the strongest, from different sectors) — the rest of the plan shrinks to make room</span></div>' +
                '<div class="sx-scroll"><table class="sx-rt pl-btbl"><thead><tr><th>Booster share</th><th class="r">Chance by the date</th><th class="r">Stay invested</th><th class="r">Typical profit</th><th class="r">Worst 1 in 20</th><th class="r">Typical fall</th><th class="r">Chance of a loss</th><th></th></tr></thead><tbody>' +
                boostRow('<b>Your plan</b>', s0, s0, null) +
                BP.rows.map(function (r) {
                    var lb = '<b>' + pct(r.share, 0) + '</b> in the three boosters';
                    if (!r.res) return '<tr><td>' + lb + '</td><td colspan="7" class="muted">' + (r.err ? esc(r.err) : '<i class="fas fa-circle-notch fa-spin"></i> simulating…') + '</td></tr>';
                    if (r.res.empty) return '<tr><td>' + lb + '</td><td colspan="7" class="muted">no stocks pass the rules</td></tr>';
                    return boostRow(lb, r.res.sim, s0, r.share);
                }).join('') + '</tbody></table></div>' : '') +
            '<div class="sx-scroll"><table class="sx-rt pl-btbl2"><thead><tr><th>Stock</th><th>Kind</th><th>Sector</th><th>Call</th><th class="r" title="How much it moves with the market (Nifty = 1)">Beta</th><th class="r">Growth / yr</th><th class="r">3 months</th><th class="r">Swings / yr</th><th></th></tr></thead><tbody>' +
            B.map(function (b) {
                var x = b.swap >= 0 ? RES.picks[b.swap] : null;
                return '<tr data-sym="' + esc(b.sym) + '" data-k="' + esc(b.k) + '"><td><a href="#" class="pl-bstk"><b>' + esc(b.n) + '</b></a> <span class="muted">' + esc(code(b.sym)) + '</span></td>' +
                    '<td><span class="pl-kind k-' + b.kind + '" title="' + esc(b.why.map(function (q) { return q.t; }).join('\n')) + '">' + esc({ both: 'high beta + growth', beta: 'high beta', growth: 'high growth' }[b.kind] || b.kind) + '</span></td><td>' + esc(b.sn) + '</td><td>' + callChip(b.call) + ' <small class="muted">' + b.score + '</small></td>' +
                    '<td class="r"><b>' + b.beta.toFixed(2) + '</b></td><td class="r" title="' + esc(b.muParts.map(function (q) { return q.t + ': ' + pct(q.v, 1); }).join('\n')) + '">' + pct(b.mu, 1) + '</td>' +
                    '<td class="r ' + (b.ret3 > 0 ? 'up' : b.ret3 < 0 ? 'down' : '') + '">' + (b.ret3 != null ? pct(b.ret3, 0) : '—') + '</td><td class="r">' + pct(b.vol, 0) + '</td>' +
                    '<td class="pl-bact"><button class="btn sm" data-badd="' + esc(b.sym) + '" title="Add it with ' + pct(defShare(), 1) + ' of the money — the rest of the plan follows"><i class="fas fa-plus"></i> Add</button>' +
                    (x ? '<button class="btn sm" data-bswap="' + esc(b.sym) + '" title="Swap it in for ' + esc(x.n) + ' (' + pct(x.mu, 0) + ' a year expected), with the same share"><i class="fas fa-right-left"></i> for ' + esc(x.n) + '</button>' : '') + '</td></tr>';
            }).join('') + '</tbody></table></div>' +
            '<p class="muted pl-bfoot">Beta = how much a stock has moved with Nifty over two years (1.4 = about 1.4 % for every 1 % of the market). A booster is for the short term: review it at every rebalance, and keep its share small.</p>';
        each(box, '.pl-bstk', function (a) { a.onclick = function (e) { e.preventDefault(); var tr = a.closest('tr'); ISXR.openStock(tr.getAttribute('data-sym'), tr.getAttribute('data-k')); }; });
        each(box, '[data-bsl]', function (a) {
            a.onclick = function (e) {
                e.preventDefault();
                var ni = boostInp(RES.inp, BP.top, +a.getAttribute('data-bsl'));
                S.add = ni.add; S.boost = ni.boost; S.locks = ni.locks; save(); run();
                C.toast(pct(+a.getAttribute('data-bsl'), 0) + ' in ' + BP.top.map(function (b) { return b.n; }).join(', ') + ' — the rest of the plan follows', 'ok');
            };
        });
        each(box, '[data-badd]', function (b) {
            b.onclick = function () {
                var s = b.getAttribute('data-badd');
                if (S.add.indexOf(s) < 0) S.add.push(s);
                S.boost[s] = 1; S.locks[s] = defShare(); S.exclude = S.exclude.filter(function (x) { return x !== s; });
                save(); run(); C.toast('Added with ' + pct(defShare(), 1) + ' — change its share in the table', 'ok');
            };
        });
        each(box, '[data-bswap]', function (b) {
            b.onclick = function () {
                var s = b.getAttribute('data-bswap'), bb = RES.boost.filter(function (q) { return q.sym === s; })[0], x = bb && RES.picks[bb.swap];
                if (!x) return;
                var share = RES.alloc.w[bb.swap];
                delete S.locks[x.sym];
                if (S.add.indexOf(x.sym) >= 0) { S.add = S.add.filter(function (q) { return q !== x.sym; }); delete S.boost[x.sym]; }
                else if (S.exclude.indexOf(x.sym) < 0) S.exclude.push(x.sym);
                if (S.mode === 'stocks') S.stocks = S.stocks.filter(function (q) { return q !== x.sym; });
                if (S.add.indexOf(s) < 0) S.add.push(s);
                S.boost[s] = 1; S.locks[s] = Math.round(share * 1e6) / 1e6;
                save(); syncForm(); run(); C.toast(bb.n + ' in for ' + x.n + ' with the same share (' + pct(share, 1) + ')', 'ok');
            };
        });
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
        box.innerHTML = '<div class="sx-h"><b>' + ({ auto: 'Why these sectors', one: 'Your sector', sectors: 'Your sectors', all: 'Every sector with a buy call', stocks: 'The sectors of your stocks' }[RES.inp.mode] || 'The sectors') + '</b></div>' + ranked.filter(function (s) { return chosen.indexOf(s.k) >= 0; }).map(function (s) { return secRow(s, true); }).join('') +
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
    /** The backtest of the plan on the screen: its stocks in its mix, bought on a past day. */
    function paintBt() {
        var box = el && el.querySelector('.pl-bt');
        if (!box || !RES || RES.empty) return;
        if (!window.ISPB) { box.hidden = true; return; }
        var mix = {}, meta = {};
        RES.picks.forEach(function (p, k) { if (RES.alloc.w[k] > 0) { mix[p.sym] = RES.alloc.w[k]; meta[p.sym] = { n: p.n, k: p.k }; } });
        try { ISPB.paint(box, { key: 'res', D: data() || RES.D, mix: mix, meta: meta, amount: RES.inp.amount, monthly: RES.inp.monthly, t: taxSet(), what: 'this plan' }); } catch (e) { box.innerHTML = '<p class="pl-bad">' + esc(e.message) + '</p>'; }
    }
    function paintHedge() {
        var box = el && el.querySelector('.pl-hedge');
        if (!box || !RES || RES.empty) return;
        if (!window.ISPH || !window.ISHE) { box.hidden = true; return; }
        try { ISPH.paintCard(box, RES, { conf: +S.conf || 0.6 }); } catch (e) { box.innerHTML = '<p class="pl-bad">' + esc(e.message) + '</p>'; }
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
    function hedgeLine() {
        if (!window.ISPH || !window.ISHE) return '';
        var m = ISPH.market(); if (!m) return '';
        var g = ISHE.signal({ state: m.state, breadth: m.breadth });
        return '\n\nHedge signal: ' + g.level.n + ' (' + g.score + '/100) — ' + g.level.t + ' Insurance ' + g.price.n + '; reasons: ' + g.reasons.filter(function (r) { return r.pts > 0; }).map(function (r) { return r.t; }).join('; ') + '.';
    }
    function btLine() { var b = el && el.querySelector('.pl-bt'), t = window.ISPB && b ? ISPB.summaryLine(b) : ''; return t ? '\n\n' + t + ' (hindsight: the stocks were picked today)' : ''; }
    function planText() {
        if (!RES || RES.empty) return '';
        var i = RES.inp, s = RES.sim, hf = holdFor();
        return '# Investment plan — ' + inr(i.amount) + ' → +' + inr(i.target) + ' in ' + P.months(RES.need.n) + '\n\n' +
            '- Needs **' + pct(RES.need.rate, 1) + '** a year · ' + (P.RISK[i.risk] || {}).n + ' risk · market view ' + RES.mkt.n + ' (' + pct(RES.mkt.r, 0) + ')' + (i.monthly ? ' · ' + inr(i.monthly) + ' a month' : '') + '\n' +
            '- **' + RES.verdict.n + '**: ' + Math.round(s.pHit * 100) + '% chance by ' + monthDate(RES.start, RES.need.n) + '; stay invested about ' + (hf ? P.months(hf) : 'more than ' + P.months(s.M)) + '\n' +
            '- Typical growth ' + pct(rateTo(s.atH.p50), 1) + ' a year; typical value on the date ' + inr(s.atH.p50) + '; worst 1 in 20 ' + inr(s.atH.p5) + '; typical fall on the way ' + pct(s.dd.med, 0) + '\n\n' +
            '| Stock | Sector | Call | Share | Amount | Buy | Stop | Target |\n|---|---|---|---|---|---|---|---|\n' +
            RES.picks.map(function (p, k) { var o = RES.orders.rows.filter(function (r) { return r.sym === p.sym; })[0], ex = RES.exits[k]; return '| ' + p.n + ' (' + code(p.sym) + ') | ' + p.sn + ' | ' + p.call.n + ' ' + p.score + ' | ' + pct(RES.alloc.w[k], 1) + ' | ' + inr(i.amount * RES.alloc.w[k]) + ' | ' + (o ? o.qty + ' × ' + X.num(o.price) : '') + ' | ' + X.num(ex.stop) + ' | ' + (ex.target ? X.num(ex.target) : '—') + ' |'; }).join('\n') +
            '\n\nCash: ' + inr(RES.orders.cash) + '.' + hedgeLine() + btLine() + ' Information, not investment advice.';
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

    // ─────────────── saved plans: paper trading or real money, locked once the buy is confirmed ───────────────
    /*
     * A saved plan keeps the plan as it was made (inputs, futures, the stocks with their shares and exit levels). Until it is bought it is
     * PLANNED and shows what it would be worth. "Paper buy" (at the last close) or "I bought them" (at your prices) confirms the buy: the plan
     * is then LOCKED — its stocks, shares, prices and futures are fixed and nothing can be edited. From then on only trades change it, and
     * every trade is kept in its book (p.trades): sell a stock, add money, rebalance (back to the plan's mix, or to today's calls), sell all
     * and close. The book gives the value every day, the profit booked, the tax estimate, the drift from the mix and the same money in Nifty.
     */
    function loadSaved() {
        return DB.select('w2_sx_plans', {}, null, { col: 'created_at', desc: true }).then(function (rows) {
            SAVED = rows.map(function (x) { return { id: x.plan_id, name: x.name, created: +x.created_at || 0, status: x.status || 'PLANNED', p: json(x.plan_json, null) }; }).filter(function (x) { return x.p; });
            SAVED.forEach(migrate);
            savedLoaded = true;
        }, function () { savedLoaded = true; });
    }
    /** Plans saved before the trade book: a bought plan becomes a locked real-money plan whose buys (and sales) are its first trades. */
    function migrate(pl) {
        var p = pl.p;
        if (!p.mix) { p.mix = {}; (p.holdings || []).forEach(function (h) { if (h.w > 0) p.mix[h.sym] = h.w; }); }
        if (p.share == null) p.share = Object.keys(p.mix).reduce(function (a, k) { return a + p.mix[k]; }, 0);
        if (pl.status === 'PLANNED' || p.trades) return;
        var day = p.boughtDay != null ? p.boughtDay : p.start, tr = [{ day: day, side: 'DEPOSIT', amount: p.amount, why: 'Start' }];
        (p.holdings || []).forEach(function (h) { if (h.qty > 0) tr.push({ day: day, side: 'BUY', sym: h.sym, n: h.n, k: h.k, qty: h.qty, price: h.buy || h.price, cost: 0, why: 'Plan buy' }); });
        (p.holdings || []).forEach(function (h) { if (h.sold && h.qty > 0) tr.push({ day: h.soldDay != null ? h.soldDay : day, side: 'SELL', sym: h.sym, n: h.n, k: h.k, qty: h.qty, price: h.sold, cost: 0, why: 'Sold by you' }); });
        p.trades = tr; p.kind = 'real'; p.locked = { at: pl.created, day: day, migrated: true };
    }
    function persistPlan(pl) {
        return DB.put('w2_sx_plans', { plan_id: pl.id }, [{ plan_id: pl.id, name: pl.name, created_at: String(pl.created), start_day: String(pl.p.start), status: pl.status, plan_json: JSON.stringify(pl.p), saved_at: new Date().toISOString(), by_user: C.user() || '' }])
            .then(null, function (e) { C.toast('Not kept on this PC: ' + e.message, 'err'); });
    }
    function paintSavedN() { var n = el && el.querySelector('.pl-savedn'); if (n) n.textContent = SAVED.length ? '(' + SAVED.length + ')' : ''; }
    /** A saved plan made from the plan on screen (not stored yet). */
    function planFromRes(name, r0) {
        var RES = r0 || curRes(), i = RES.inp, s = RES.sim, hf = holdFor(RES), def = inr(i.amount) + ' → +' + inr(i.target) + ' in ' + P.months(RES.need.n) + ' · ' + (P.RISK[i.risk] || {}).n;
        var mix = {}; RES.picks.forEach(function (p, k) { if (RES.alloc.w[k] > 0) mix[p.sym] = RES.alloc.w[k]; });
        var src = !r0 && S.src && S.src.acct ? S.src : null;
        return { id: 'pl' + Date.now().toString(36), name: name || def, created: Date.now(), status: 'PLANNED',
            p: { acct: src ? src.acct : undefined, inp: RES.inp, start: RES.start, need: RES.need, verdict: RES.verdict.k, pHit: s.pHit, holdFor: hf, conf: +S.conf || 0.6, M: s.M, H: s.H,
                bands: s.bands, hit: s.hit, invested: s.invested, amount: i.amount, monthly: i.monthly, target: i.target, goalAdd: goalValue(RES) - RES.need.invested, mkt: RES.mkt.k, cash: RES.orders.cash,
                mix: mix, share: 1 - RES.alloc.cash, rev: 0,
                holdings: RES.picks.map(function (p, k) { var o = RES.orders.rows.filter(function (r) { return r.sym === p.sym; })[0]; return { sym: p.sym, n: p.n, k: p.k, sn: p.sn, w: RES.alloc.w[k], qty: o ? o.qty : 0, price: p.price, buy: p.price, exit: RES.exits[k], call0: p.call.k, booster: !!p.booster }; }).filter(function (h) { return h.w > 0; }) } };
    }
    function curRes() { return RES; }
    /** The plan's mix {sym: share} (p.target is the profit goal in rupees). */
    function mixOf(p) { return p.mix || {}; }
    function savePlanDialog() {
        if (!RES || RES.empty) return;
        var pl0 = planFromRes();
        C.modal({
            title: 'Save & track this plan', html: '<label class="pl-l">Name<input class="pl-in pl-nm" value="' + esc(pl0.name) + '"></label>' +
                '<label class="pl-chk"><input type="checkbox" class="pl-bought"' + (S.src ? ' checked' : '') + '> I have bought these shares for real — enter what I paid (the plan is then locked)' +
                (S.src ? ' <b>— filled in from your ' + esc(S.src.acct.label) + ' account</b>' : '') + '</label>' +
                (S.src ? '<p class="muted"><i class="fas fa-building-columns"></i> The plan is linked to your ' + esc(S.src.acct.label) + ' account: My plans compares the two every time it reads the account.</p>' : '') +
                '<p class="muted">Saved as a plan, it shows what it would be worth if you had bought it today. Buy it on paper or for real from My plans whenever you are ready.</p>',
            buttons: [{ label: 'Cancel' }, {
                label: 'Save', kind: 'primary', click: function (close, back) {
                    var pl = planFromRes(back.querySelector('.pl-nm').value.trim());
                    if (back.querySelector('.pl-bought').checked) { var pre = S.src ? S.src.pre : null; setTimeout(function () { confirmBuy(pl, 'real', true, pre); }, 0); return; }
                    if (S.src) { S.src = null; save(); }
                    addPlan(pl).then(function () { C.toast('Saved — open it from My plans', 'ok'); });
                }
            }]
        });
    }
    function addPlan(pl) { SAVED.unshift(pl); paintSavedN(); return persistPlan(pl); }
    /** Paper trade the plan on screen: the buy dialog straight away; the plan is saved, locked, when you confirm. */
    function paperFromPlan() {
        if (!RES || RES.empty) return;
        confirmBuy(planFromRes(), 'paper', true);
    }

    // ── prices for the book ──
    var PIDX = {}, PIDXK = '';
    function pxIndex(sym) {
        var D = data(); if (!D || !D.ready) return null;
        if (PIDXK !== D.key) { PIDX = {}; PIDXK = D.key; }
        if (PIDX[sym]) return PIDX[sym];
        var x = D.H[sym]; if (!x || !x.s) return null;
        var o = {}; x.s.d.forEach(function (d, k) { o[d] = x.s.c[k]; });
        return (PIDX[sym] = o);
    }
    /** The price now: the live price (is-live.js) when one was read today, else the last close of the Sectors tab. */
    function priceNow(sym) { var lv = window.ISLV ? ISLV.ltp(sym) : null; if (lv != null) return lv; var D = data(), h = D && D.H && D.H[sym]; return h && h.s && h.s.c.length ? h.s.c[h.s.c.length - 1] : null; }
    function liveOn() { return !!(window.ISLV && ISLV.has()); }
    /** Rupees in full (₹10,17,145) while prices are live, so every tick shows; compact (₹10.2 L) otherwise. */
    function inrL(v) { return liveOn() ? inr(v, true) : inr(v); }
    /** "the last close" or "the live price (14:32:05)" — what paper trades and rebalances are priced at. */
    function priceWord() { var st = window.ISLV && liveOn() ? ISLV.state() : null; return st && st.lastAt ? 'the live price (' + new Date(st.lastAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) + ')' : 'the last close'; }
    function highSince(sym, start) { var D = data(), x = D && D.H && D.H[sym], hi = 0; if (x && x.s) x.s.d.forEach(function (d, k) { if (d >= start) hi = Math.max(hi, x.s.c[k]); }); return hi; }
    var RPM = typeof WeakMap === 'function' ? new WeakMap() : null;
    /** The plan's book replayed every trading day (memo per plan, data and trades — the live ticks call trackOf every second). */
    function replayOf(p) {
        var D = data(); if (!D || !D.ready || !p.trades) return [];
        var lt = p.trades[p.trades.length - 1] || {}, mk = D.key + '|' + p.trades.length + '|' + (lt.day || '') + '|' + (lt.side || '') + '|' + (lt.qty || lt.amount || lt.value || '');
        var m = RPM && RPM.get(p); if (m && m.k === mk) return m.v;
        var v = replayRaw(p, D);
        if (RPM) RPM.set(p, { k: mk, v: v });
        return v;
    }
    function replayRaw(p, D) {
        var days = D.cal.days;
        return P.replay(p.trades, days, function (sym, i) { var o = pxIndex(sym); return o && o[days[i]] != null ? o[days[i]] : null; }, function (i) { return D.cal.bench[i]; }, window.ISPH ? ISPH.valueAt : null);
    }
    function metaOf(p, sym) {
        var h = (p.holdings || []).filter(function (x) { return x.sym === sym; })[0], c = candOf(sym), m = (p.meta || {})[sym];
        return { sym: sym, n: (h && h.n) || (m && m.n) || (c && c.n) || code(sym), k: (h && h.k) || (m && m.k) || (c && c.k), sn: (h && h.sn) || (m && m.sn) || (c && c.sn) || '', exit: (p.exits && p.exits[sym]) || (h && h.exit) || null };
    }
    function bookOf(p) { return P.book(p.trades || [], taxSet()); }
    function nowPrices(p, b) { var o = {}; Object.keys(b.pos).concat(Object.keys(mixOf(p))).forEach(function (s) { var v = priceNow(s); if (v != null) o[s] = v; }); return o; }
    /** The mix the plan rebalances to: the shares at the buy, scaled back up to the part in shares when a stock was taken out. */
    function targetOf(p) {
        var m = mixOf(p), t = {}, sm = 0;
        Object.keys(m).forEach(function (s) { if (m[s] > 0) sm += m[s]; });
        var share = p.share || sm;
        Object.keys(m).forEach(function (s) { if (m[s] > 0) t[s] = sm > 0 ? m[s] / sm * share : 0; });
        return t;
    }
    /** The value now, the profit, the plan's band, the signals — from the book when the plan was bought, else "if bought". */
    function trackOf(pl) {
        var p = pl.p, now = {}, high = {}, extra = {};
        if (!p.trades) {
            p.holdings.forEach(function (h) {
                now[h.sym] = priceNow(h.sym); high[h.sym] = highSince(h.sym, p.start);
                var c = candOf(h.sym), s = c && secInfo(c.k); extra[h.sym] = { tone: c ? c.tone : null, secDir: s ? s.dir : null };
            });
            var t0 = P.track(p, now, high, today(), extra);
            if (window.ISLV) t0.day = ISLV.day(p.holdings.map(function (h) { return { sym: h.sym, qty: h.qty }; }));
            return t0;
        }
        var b = bookOf(p), px = nowPrices(p, b), holdings = [];
        Object.keys(b.pos).forEach(function (sym) {
            var q = b.pos[sym]; if (!(q.qty > 0)) return;
            var m = metaOf(p, sym), c = candOf(sym), s = c && secInfo(c.k);
            now[sym] = px[sym]; high[sym] = highSince(sym, q.first);
            extra[sym] = { tone: c ? c.tone : null, secDir: s ? s.dir : null };
            holdings.push({ sym: sym, n: m.n, qty: q.qty, buy: q.avg, exit: m.exit });
        });
        var tg = targetOf(p), dr = P.drift(b, px, tg);
        var t = P.track(Object.assign({}, p, { holdings: holdings, cash: b.cash, deposits: b.deposits, realizedBook: b.realized, drift: pl.status === 'ACTIVE' ? dr.max : null,
            lastRebal: pl.status === 'ACTIVE' ? (b.lastRebal != null ? b.lastRebal : b.start) : null, topups: pl.status === 'ACTIVE' ? b.topups : null }), now, high, today(), extra);
        t.book = b; t.drift = dr; t.px = px; t.target = tg;
        if (window.ISPH && b.openHedges && b.openHedges.length) { var hv = ISPH.openValue(b); t.hedgeValue = hv; t.value += hv; t.gain += hv; }
        if (window.ISPH && pl.status === 'ACTIVE') t.signals = t.signals.concat(ISPH.trackerSignals(pl, t));
        var rp = replayOf(p), last = rp.length ? rp[rp.length - 1] : null;
        t.nifty = last && last.nifty != null ? last.nifty : null;
        if (window.ISLV && t.nifty != null && pl.status !== 'CLOSED') { var Dn = data(), bc = Dn && Dn.cal && Dn.cal.bench; if (bc && bc.length) t.nifty = ISLV.niftyNowOf(t.nifty, bc[bc.length - 1]); }
        if (window.ISLV && pl.status !== 'CLOSED') t.day = ISLV.day(Object.keys(b.pos).map(function (sym) { return { sym: sym, qty: b.pos[sym].qty }; }));
        if (pl.status === 'CLOSED') t.signals = [];
        return t;
    }
    /** The plan's value every trading day since it started (the book replayed, or the planned shares when not bought), and Nifty's. */
    function paths(p) {
        var D = data(); if (!D || !D.ready) return { actual: [], bench: [] };
        if (p.trades) {
            var rp = replayOf(p).filter(function (x) { return x.day >= p.start; });
            return { actual: rp.filter(function (x) { return x.v != null; }).map(function (x) { return { m: (x.day - p.start) / 30.4375, v: x.v }; }),
                bench: rp.filter(function (x) { return x.nifty != null; }).map(function (x) { return { m: (x.day - p.start) / 30.4375, v: x.nifty }; }) };
        }
        var out = [], days = D.cal.days, last = {};
        days.forEach(function (d) {
            if (d < p.start) return;
            var v = p.cash || 0, ok = true;
            p.holdings.forEach(function (h) {
                var o = pxIndex(h.sym), c = o && o[d];
                if (c != null) last[h.sym] = c;
                if (last[h.sym] == null) { ok = false; return; }
                v += h.qty * last[h.sym];
            });
            if (ok) out.push({ m: (d - p.start) / 30.4375, v: v });
        });
        return { actual: out, bench: [] };
    }

    // ── confirming the buy: paper (the last close) or real (your prices) — the plan is locked ──
    /** pre = {sym: {qty, price}} — what your trading account shows (the shares and the average cost), used instead of the planned ones; onDone(pl) after the confirm. */
    function confirmBuy(pl, kind, isNew, pre, onDone) {
        var p = pl.p, paper = kind === 'paper', day = today(), mix = mixOf(p);
        pre = !paper && pre ? pre : null;
        var rows = p.holdings.map(function (h) {
            var px = priceNow(h.sym) || h.price, w = mix[h.sym] != null ? mix[h.sym] : h.w, q = pre && pre[h.sym];
            return { sym: h.sym, n: h.n, k: h.k, w: w, price: q && q.price > 0 ? q.price : px, qty: q ? Math.floor(q.qty) : pre ? 0 : px > 0 ? Math.floor(p.amount * w / px) : 0 };
        });
        function tableHtml() {
            return '<table class="sx-rt pl-btab"><thead><tr><th>Stock</th><th class="r">Share</th><th class="r">Shares</th><th class="r">Price</th><th class="r">Value</th></tr></thead><tbody>' +
                rows.map(function (r, k) {
                    return '<tr><td><b>' + esc(r.n) + '</b> <span class="muted">' + esc(code(r.sym)) + '</span></td><td class="r">' + pct(r.w, 1) + '</td>' +
                        '<td class="r">' + (paper ? r.qty : '<input class="pl-in xs" data-bq="' + k + '" type="number" min="0" value="' + r.qty + '">') + '</td>' +
                        '<td class="r">' + (paper ? X.num(r.price) : '<input class="pl-in xs" data-bp="' + k + '" type="number" min="0" step="0.05" value="' + r.price.toFixed(2) + '">') + '</td>' +
                        '<td class="r" data-bv="' + k + '">' + esc(inr(r.qty * r.price, true)) + '</td></tr>';
                }).join('') + '</tbody><tfoot><tr><td colspan="4"><b>In shares</b> <span class="muted">+ costs ' + S.tax.cost + '%</span></td><td class="r pl-btot"></td></tr></tfoot></table>';
        }
        function totals(back) {
            // shares you already hold (from your account): the money in is what they cost you, so none is cut to fit the plan's amount
            var amt = p.amount;
            if (pre) { var paid = 0; rows.forEach(function (r) { paid += r.qty * r.price * (1 + taxSet().cost); }); amt = Math.max(p.amount, Math.ceil(paid)); }
            var tr = P.buyTrades(amt, rows, day, taxSet(), 'Plan buy'), b = P.book(tr, taxSet()), inv = 0, cost = 0;
            tr.forEach(function (x) { if (x.side === 'BUY') { inv += x.qty * x.price; cost += x.cost; } });
            back.querySelector('.pl-btot').innerHTML = '<b>' + esc(inr(inv, true)) + '</b>';
            back.querySelector('.pl-bsum').innerHTML = 'Money in <b>' + esc(inr(amt, true)) + '</b> · shares <b>' + esc(inr(inv, true)) + '</b> · costs ' + esc(inr(cost, true)) + ' · cash left <b>' + esc(inr(b.cash, true)) + '</b>' +
                (tr.some(function (x, i) { return x.side === 'BUY' && x.qty < (rows.filter(function (r) { return r.sym === x.sym; })[0] || {}).qty; }) ? ' <span class="pl-bad">— a share or two less so the costs fit</span>' : '');
            return tr;
        }
        C.modal({
            title: paper ? 'Paper trade — buy at ' + priceWord() : 'I bought them — enter what you paid', wide: true,
            html: (isNew ? '<label class="pl-l">Name<input class="pl-in pl-nm" value="' + esc(pl.name) + '"></label>' : '') +
                '<p class="pl-lockinfo"><i class="fas fa-lock"></i> ' + (paper ? 'Paper money: every stock is bought at ' + (liveOn() ? '<b>' + esc(priceWord()) + '</b>' : 'its close of <b>' + esc(dayDate(day)) + '</b>') + ', costs included.' : pre ? 'Filled in from your trading account: its shares and average cost. Correct anything that differs.' : 'Enter the shares and prices you really paid.') +
                ' Confirming <b>locks the plan</b>: its stocks, shares and prices are fixed, nothing can be edited. From then on only trades change it — sell, add money, rebalance, close — and each one is recorded.</p>' +
                '<div class="sx-scroll">' + tableHtml() + '</div><div class="pl-bsum"></div>' +
                (p.monthly ? '<p class="muted">Your plan adds ' + esc(inr(p.monthly)) + ' a month — My plans reminds you each month (Add money).</p>' : ''),
            onOpen: function (back) {
                totals(back);
                each(back, '[data-bq],[data-bp]', function (inp) {
                    inp.oninput = function () {
                        var k = +(inp.getAttribute('data-bq') || inp.getAttribute('data-bp')), v = +inp.value;
                        if (!(v >= 0)) return;
                        if (inp.hasAttribute('data-bq')) rows[k].qty = Math.floor(v); else rows[k].price = v;
                        back.querySelector('[data-bv="' + k + '"]').textContent = inr(rows[k].qty * rows[k].price, true);
                        totals(back);
                    };
                });
            },
            buttons: [{ label: 'Cancel' }, {
                label: '<i class="fas fa-lock"></i> ' + (paper ? 'Confirm paper buy &amp; lock' : 'Confirm &amp; lock'), kind: 'primary', click: function (close, back) {
                    var tr = totals(back);
                    if (!tr.some(function (x) { return x.side === 'BUY'; })) { C.toast('Nothing to buy — check the shares', 'err'); return false; }
                    var nm = back.querySelector('.pl-nm'); if (nm && nm.value.trim()) pl.name = nm.value.trim();
                                p.trades = tr; p.kind = kind; p.start = day; p.boughtDay = day;
                    p.locked = { at: Date.now(), day: day, by: C.user() || '' };
                    p.meta = {}; rows.forEach(function (r) { p.meta[r.sym] = { n: r.n, k: r.k }; });
                    pl.status = 'ACTIVE';
                    if (isNew && S.src) { S.src = null; save(); }
                    (isNew ? addPlan(pl) : persistPlan(pl)).then(function () { C.toast((paper ? 'Paper trade started' : 'Bought') + ' — the plan is locked', 'ok'); });
                    OPEN = pl.id; setView('saved');
                    if (onDone) onDone(pl);
                }
            }]
        });
    }

    // ── trades on a locked plan ──
    function addTrades(pl, tr, msg) {
        pl.p.trades = (pl.p.trades || []).concat(tr);
        persistPlan(pl).then(function () { if (msg) C.toast(msg, 'ok'); });
        paintSaved();
    }
    function sellDialog(pl, sym, why) {
        var p = pl.p, b = bookOf(p), q = b.pos[sym], paper = p.kind !== 'real', m = metaOf(p, sym), px = priceNow(sym);
        if (!q || !(q.qty > 0)) return;
        if (px == null) { C.toast('No price for ' + m.n + ' today', 'err'); return; }
        C.modal({
            title: (paper ? 'Paper sale — ' : 'Sold — ') + m.n,
            html: '<div class="pl-setg"><label>Shares to sell (of ' + q.qty + ')<input class="pl-in pl-sq2" type="number" min="1" max="' + q.qty + '" value="' + q.qty + '"></label>' +
                '<label>Price' + (paper ? ' (the close of ' + esc(dayDate(today())) + ')' : ' you sold at') + '<input class="pl-in pl-sp" type="number" step="0.05" value="' + px.toFixed(2) + '"' + (paper ? ' disabled' : '') + '></label></div>' +
                '<label class="pl-chk"><input type="checkbox" class="pl-out" checked> Take it out of the plan\'s mix — its money waits in cash for the next rebalance</label>' +
                '<p class="muted">Bought at ' + X.num(q.avg) + ' on average · ' + (why ? esc(why) : 'sold by you') + '. Costs ' + S.tax.cost + '% are taken from the sale.</p>',
            buttons: [{ label: 'Cancel' }, {
                label: paper ? 'Sell on paper' : 'Record the sale', kind: 'primary', click: function (close, back) {
                    var n = Math.floor(+back.querySelector('.pl-sq2').value), pr = +back.querySelector('.pl-sp').value;
                    if (!(n >= 1 && n <= q.qty) || !(pr > 0)) { C.toast('Check the shares and the price', 'err'); return false; }
                    if (back.querySelector('.pl-out').checked && n === q.qty && p.mix) delete p.mix[sym];
                    addTrades(pl, [{ day: today(), side: 'SELL', sym: sym, n: m.n, k: m.k, qty: n, price: pr, cost: Math.round(n * pr * S.tax.cost) / 100, why: why || 'Sold by you' }], 'Sold ' + n + ' ' + m.n);
                }
            }]
        });
    }
    function topupDialog(pl) {
        var p = pl.p, tg = targetOf(p), def = p.monthly || 10000;
        C.modal({
            title: 'Add money' + (p.kind !== 'real' ? ' (paper)' : ''),
            html: '<div class="pl-setg"><label>Amount ₹<input class="pl-in pl-ta" value="' + esc(P.inr(def, true).replace('₹', '')) + '"></label></div>' +
                '<label class="pl-chk"><input type="checkbox" class="pl-tinv" checked> Invest it now in the plan\'s mix (whole shares at the last close; the rest waits in cash)</label>' +
                (p.monthly ? '<p class="muted">The plan adds ' + esc(inr(p.monthly)) + ' a month.</p>' : ''),
            buttons: [{ label: 'Cancel' }, {
                label: 'Add', kind: 'primary', click: function (close, back) {
                    var a = P.parseAmount(back.querySelector('.pl-ta').value);
                    if (!(a > 0)) { C.toast('Enter an amount — e.g. 10k', 'err'); return false; }
                    var rows = back.querySelector('.pl-tinv').checked ? Object.keys(tg).map(function (s) { var m = metaOf(p, s), px = priceNow(s); return { sym: s, n: m.n, k: m.k, price: px || 0, qty: px ? Math.floor(a * tg[s] / px) : 0 }; }) : [];
                    var tr = P.buyTrades(a, rows, today(), taxSet(), 'Top-up');
                    addTrades(pl, tr, 'Added ' + inr(a) + (tr.length > 1 ? ' — ' + (tr.length - 1) + ' buys' : ' — kept in cash'));
                }
            }]
        });
    }
    /** Rebalance: back to the plan's mix, or to the planner's picks of today for the same goal and choices. A preview, then the trades. */
    function rebalanceDialog(pl) {
        var p = pl.p, paper = p.kind !== 'real', st = { mode: 'plan', th: 0.02 }, fresh = null, prev = null;
        function freshTarget() {
            if (fresh) return fresh;
            var t = trackOf(pl), left = Math.max(0.5, (p.need.n - t.months) / 12);
            var inp = Object.assign({}, p.inp, { amount: Math.max(10000, t.value), target: Math.max(10000, (p.target || 0) - t.gain), years: Math.round(left * 2) / 2 });
            var r = build(inp);
            if (r.empty) throw new Error('No stock passes the rules today for this plan\'s choices');
            var tg = {}, ex = {}, meta = {};
            r.picks.forEach(function (q, k) { if (r.alloc.w[k] > 0) { tg[q.sym] = r.alloc.w[k]; ex[q.sym] = r.exits[k]; meta[q.sym] = { n: q.n, k: q.k, sn: q.sn }; } });
            fresh = { target: tg, exits: ex, meta: meta, share: 1 - r.alloc.cash };
            return fresh;
        }
        function compute() {
            var b = bookOf(p), px = nowPrices(p, b), tg, meta = {};
            if (st.mode === 'fresh') {
                var f = freshTarget(); tg = f.target; Object.keys(f.meta).forEach(function (s) { px[s] = px[s] != null ? px[s] : priceNow(s); meta[s] = f.meta[s]; });
                Object.keys(tg).forEach(function (s) { if (px[s] == null) px[s] = priceNow(s); });
            } else tg = targetOf(p);
            Object.keys(b.pos).forEach(function (s) { if (!meta[s]) meta[s] = metaOf(p, s); });
            Object.keys(tg).forEach(function (s) { if (!meta[s]) meta[s] = metaOf(p, s); });
            prev = P.rebalance(p.trades, px, tg, { threshold: st.th, day: today(), t: taxSet(), meta: meta, why: st.mode === 'fresh' ? 'Rebalance — today\'s calls' : 'Rebalance' });
            return prev;
        }
        function body(back) {
            var r;
            try { r = compute(); } catch (e) { back.querySelector('.pl-rbody').innerHTML = '<p class="pl-bad">' + esc(e.message) + '</p>'; prev = null; return; }
            var sells = 0, buys = 0; r.trades.forEach(function (x) { if (x.side === 'SELL') sells += x.qty * x.price; else buys += x.qty * x.price; });
            back.querySelector('.pl-rbody').innerHTML = '<div class="pl-rsum">Worth <b>' + esc(inr(r.value)) + '</b> · largest gap from the mix <b>' + (r.driftMax * 100).toFixed(1) + ' points</b>' +
                (r.trades.length ? ' · sell <b>' + esc(inr(sells)) + '</b>, buy <b>' + esc(inr(buys)) + '</b> · costs ' + esc(inr(r.costs, true)) + (r.taxEst > 0 ? ' · tax on the sales about <b>' + esc(inr(r.taxEst, true)) + '</b>' : '') + ' · cash after ' + esc(inr(r.cashAfter)) : ' · <b>nothing to trade</b> — every stock is within ' + Math.round(st.th * 100) + ' points of its share') + '</div>' +
                '<div class="sx-scroll"><table class="sx-rt pl-rtab"><thead><tr><th>Stock</th><th class="r">Now</th><th class="r">Target</th><th class="r">After</th><th>Trade</th><th class="r">Price</th><th class="r">Value</th><th></th></tr></thead><tbody>' +
                r.rows.map(function (x, k) {
                    return '<tr class="' + (x.side ? '' : 'pl-rno') + '"><td><b>' + esc(x.n) + '</b></td><td class="r">' + pct(x.now, 1) + '</td><td class="r">' + pct(x.target, 1) + '</td><td class="r">' + pct(x.after, 1) + '</td>' +
                        '<td>' + (x.side ? '<span class="pl-side ' + x.side.toLowerCase() + '">' + (x.side === 'SELL' ? 'Sell ' : 'Buy ') + x.tq + '</span>' : '<span class="muted">—</span>') + '</td>' +
                        '<td class="r">' + (x.side && !paper ? '<input class="pl-in xs" data-rp="' + esc(x.sym) + '" type="number" step="0.05" value="' + x.price.toFixed(2) + '">' : x.price != null ? X.num(x.price) : '—') + '</td>' +
                        '<td class="r">' + (x.side ? esc(inr(x.value, true)) : '') + '</td><td class="muted">' + esc(x.note || '') + '</td></tr>';
                }).join('') + '</tbody></table></div>';
            var ok = back.querySelector('.is-modal-f .btn-primary'); if (ok) ok.disabled = !r.trades.length;
        }
        C.modal({
            title: 'Rebalance' + (paper ? ' (paper)' : ''), wide: true,
            html: '<div class="pl-rtop"><div class="seg pl-rmode"><button data-rm="plan" class="on">Back to the plan\'s mix</button><button data-rm="fresh">Today\'s calls for the same goal</button></div>' +
                '<label class="pl-rth">Trade a stock when it is more than <select class="pl-in sm pl-rthv">' + [0, 0.01, 0.02, 0.03, 0.05].map(function (v) { return '<option value="' + v + '"' + (v === 0.02 ? ' selected' : '') + '>' + (v * 100) + ' points</option>'; }).join('') + '</select> off its share</label></div>' +
                '<p class="muted pl-rwhy">Sells what grew above its share, buys what fell below — sales first, whole shares, ' + (paper ? 'at the last close (' + esc(dayDate(today())) + ')' : 'at the prices you enter') + '. "Today\'s calls" lets the planner choose again for what is left of the goal: stocks whose call turned are sold, new picks bought.</p>' +
                '<div class="pl-rbody"></div>',
            onOpen: function (back) {
                body(back);
                each(back, '[data-rm]', function (b) { b.onclick = function () { st.mode = b.getAttribute('data-rm'); each(back, '[data-rm]', function (x) { x.classList.toggle('on', x === b); }); body(back); }; });
                back.querySelector('.pl-rthv').onchange = function () { st.th = +this.value; body(back); };
            },
            buttons: [{ label: 'Cancel' }].concat(!paper && window.ISBK && ISBK.canSend(pl) ? [{
                label: '<i class="fas fa-paper-plane"></i> ' + esc(ISBK.sendLabel(pl)), click: function (close, back) {
                    if (!prev || !prev.trades.length) return false;
                    ISBK.sendOrders(pl, prev.trades.map(function (x) { var inp = back.querySelector('[data-rp="' + x.sym + '"]'), pr = inp ? +inp.value : x.price; return { sym: x.sym, n: x.n, side: x.side, qty: x.qty, price: pr > 0 ? pr : x.price }; }), 'The rebalance');
                    return false;
                }
            }] : []).concat([{
                label: '<i class="fas fa-scale-balanced"></i> ' + (paper ? 'Rebalance on paper' : 'Record these trades'), kind: 'primary', click: function (close, back) {
                    if (!prev || !prev.trades.length) return false;
                    var tr = prev.trades.map(function (x) {
                        var inp = back.querySelector('[data-rp="' + x.sym + '"]'), pr = inp ? +inp.value : x.price;
                        return Object.assign({}, x, { price: pr > 0 ? pr : x.price, cost: Math.round(x.qty * (pr > 0 ? pr : x.price) * S.tax.cost) / 100 });
                    });
                    if (st.mode === 'fresh' && fresh) {
                        p.mix = fresh.target; p.share = fresh.share; p.exits = Object.assign({}, p.exits || {}, fresh.exits); p.meta = Object.assign({}, p.meta || {}, fresh.meta); p.rev = (p.rev || 0) + 1;
                    }
                    addTrades(pl, tr, 'Rebalanced — ' + tr.length + ' trade' + (tr.length === 1 ? '' : 's'));
                }
            }])
        });
    }
    function closeDialog(pl) {
        var p = pl.p, paper = p.kind !== 'real', b = bookOf(p), px = nowPrices(p, b);
        var syms = Object.keys(b.pos).filter(function (s) { return b.pos[s].qty > 0; });
        C.modal({
            title: 'Sell all & close' + (paper ? ' (paper)' : ''),
            html: '<p>' + (paper ? 'Every stock is sold at its close of <b>' + esc(dayDate(today())) + '</b>.' : 'Enter the prices you sold at.') + ' The plan is closed and kept with its result; nothing can be traded after that.</p>' +
                '<div class="sx-scroll"><table class="sx-rt pl-btab"><thead><tr><th>Stock</th><th class="r">Shares</th><th class="r">Price</th></tr></thead><tbody>' +
                syms.map(function (s) { var m = metaOf(p, s); return '<tr><td><b>' + esc(m.n) + '</b></td><td class="r">' + b.pos[s].qty + '</td><td class="r">' + (paper ? X.num(px[s]) : '<input class="pl-in xs" data-cp="' + esc(s) + '" type="number" step="0.05" value="' + (px[s] != null ? px[s].toFixed(2) : '') + '">') + '</td></tr>'; }).join('') + '</tbody></table></div>',
            buttons: [{ label: 'Cancel' }, {
                label: paper ? 'Sell all on paper' : 'Record & close', kind: 'danger', click: function (close, back) {
                    var tr = [];
                    for (var i = 0; i < syms.length; i++) {
                        var s = syms[i], inp = back.querySelector('[data-cp="' + s + '"]'), pr = inp ? +inp.value : px[s], m = metaOf(p, s);
                        if (!(pr > 0)) { C.toast('No price for ' + m.n, 'err'); return false; }
                        tr.push({ day: today(), side: 'SELL', sym: s, n: m.n, k: m.k, qty: b.pos[s].qty, price: pr, cost: Math.round(b.pos[s].qty * pr * S.tax.cost) / 100, why: 'Close' });
                    }
                    if (window.ISPH) tr = ISPH.closeAll(b).concat(tr);
                    var after = P.book(p.trades.concat(tr), taxSet()), rp = replayOf(p), last = rp.length ? rp[rp.length - 1] : null;
                    pl.status = 'CLOSED';
                    p.closed = { day: today(), at: Date.now(), value: after.cash, gain: after.cash - after.deposits, tax: after.tax, nifty: last ? last.nifty : null };
                    addTrades(pl, tr, 'Closed — ' + inr(p.closed.gain) + ' profit before tax');
                }
            }]
        });
    }
    function planAgain(pl) {
        var i = pl.p.inp;
        if (i.wiz && window.ISPW) { ISPW.load(i, pl.name); setView('new'); return; }
        S.amount = P.inr(i.amount, true).replace('₹', ''); S.target = P.inr(i.target, true).replace('₹', ''); S.years = i.years; S.monthly = i.monthly ? P.inr(i.monthly, true).replace('₹', '') : '';
        S.risk = i.risk; S.market = i.market; S.mode = i.mode || 'auto'; S.sectors = i.mode === 'one' ? [] : (i.sectors || []).slice(); S.sector1 = i.mode === 'one' ? (i.sectors || [])[0] || '' : S.sector1;
        S.stocks = (i.stocks || []).slice(); S.exclude = (i.exclude || []).slice(); S.add = (i.add || []).slice(); S.boost = Object.assign({}, i.boost); S.locks = Object.assign({}, i.locks); S.afterTax = !!i.afterTax;
        save(); syncForm(); setView('plan'); run();
    }

    // ── My plans: the list and one plan ──
    function kindBadge(pl) {
        var p = pl.p;
        if (pl.status === 'CLOSED') return '<span class="pl-st s-closed">Closed</span>' + (p.trades ? '<span class="pl-kb ' + (p.kind === 'real' ? 'real' : 'paper') + '">' + (p.kind === 'real' ? 'Real money' : 'Paper') + '</span>' : '');
        if (!p.trades) return '<span class="pl-st">Planned</span>';
        return '<span class="pl-kb ' + (p.kind === 'real' ? 'real' : 'paper') + '"><i class="fas ' + (p.kind === 'real' ? 'fa-indian-rupee-sign' : 'fa-flask') + '"></i> ' + (p.kind === 'real' ? 'Real money' : 'Paper trading') + '</span>' +
            '<span class="pl-lockb" title="Locked when the buy was confirmed — changed only by trades"><i class="fas fa-lock"></i></span>';
    }
    function vsNifty(t) { return t.nifty != null ? t.value - t.nifty : null; }
    function kindOf(pl) { return pl.status === 'CLOSED' ? 'closed' : !pl.p.trades ? 'planned' : pl.p.kind === 'real' ? 'real' : 'paper'; }
    var KINDS = [{ k: 'all', n: 'All' }, { k: 'planned', n: 'Planned' }, { k: 'paper', n: 'Paper' }, { k: 'real', n: 'Real money' }, { k: 'closed', n: 'Closed' }];
    var SORTS = [{ k: 'new', n: 'Newest first', d: -1 }, { k: 'name', n: 'Name', d: 1 }, { k: 'worth', n: 'Worth', d: -1 }, { k: 'profit', n: 'Profit %', d: -1 }, { k: 'nifty', n: 'Against Nifty', d: -1 },
        { k: 'sig', n: 'Sell signals', d: -1 }, { k: 'gap', n: 'Mix gap', d: -1 }, { k: 'acct', n: 'Trading account', d: 1 }];
    function acctChip(pl, sm) { return window.ISBK ? ISBK.chip(pl, sm) : ''; }
    function acctName(pl) { return window.ISBK ? ISBK.nameOf(pl) : ''; }
    /** Every saved plan with its tracking numbers, the ones the filters keep, sorted. */
    function mpRows() {
        var all = SAVED.map(function (pl) { var t = trackOf(pl); return { pl: pl, t: t, kind: kindOf(pl), vn: vsNifty(t), acct: acctName(pl) }; });
        var q = String(S.mp.q || '').trim().toLowerCase(), words = q ? q.split(/\s+/) : [];
        var shown = all.filter(function (r) {
            if (S.mp.kind !== 'all' && r.kind !== S.mp.kind) return false;
            if (S.mp.acct === '-' && r.pl.p.acct) return false;
            if (S.mp.acct && S.mp.acct !== '-' && (!r.pl.p.acct || r.pl.p.acct.id !== S.mp.acct)) return false;
            if (!words.length) return true;
            var hay = (r.pl.name + ' ' + r.acct + ' ' + (r.pl.p.holdings || []).map(function (h) { return h.n + ' ' + code(h.sym); }).join(' ') + ' ' + Object.keys(mixOf(r.pl.p)).map(code).join(' ')).toLowerCase();
            return words.every(function (w) { return hay.indexOf(w) >= 0; });
        });
        var key = {
            new: function (r) { return r.pl.created; }, name: function (r) { return r.pl.name.toLowerCase(); }, worth: function (r) { return r.t.value; },
            profit: function (r) { return r.t.invested ? r.t.gain / r.t.invested : 0; }, nifty: function (r) { return r.vn == null ? -Infinity : r.vn / (r.t.invested || 1); },
            sig: function (r) { return r.t.signals.length; }, gap: function (r) { return r.t.drift && r.t.drift.max != null ? r.t.drift.max : -1; }, acct: function (r) { return r.acct || '~'; }
        }[S.mp.sort] || function (r) { return r.pl.created; };
        var dir = S.mp.dir || -1;
        shown.sort(function (a, b) { var x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * dir || b.pl.created - a.pl.created; });
        return { all: all, shown: shown };
    }
    function tone(v, base) { return Math.abs(v) < base * 0.005 ? '' : v >= 0 ? 'up' : 'down'; }
    function paintSaved() {
        var box = el && el.querySelector('.pl-savedview');
        if (!box) return;
        if (OPEN) { paintTracker(box); return; }
        if (!savedLoaded) { box.innerHTML = '<div class="sx-card"><i class="fas fa-circle-notch fa-spin"></i> Loading your plans…</div>'; return; }
        if (!SAVED.length) {
            box.innerHTML = '<div class="sx-card pl-intro"><h3><i class="fas fa-folder-open"></i> No saved plans yet</h3>' + (window.ISPW ? '<p><button class="btn btn-primary pl-mpnew"><i class="fas fa-plus"></i> New plan</button> <span class="muted">three steps: sectors &amp; stocks, your goal, preview &amp; save</span></p>' : '') + '<p>Make a plan, then <b>Paper trade this plan</b> to test it with paper money day by day, or <b>Save &amp; track</b> it. A bought plan is locked: only trades change it — sell, add money, rebalance — and My plans shows whether you are ahead of the plan, the same money in Nifty, and which stocks to sell.</p>' +
                (window.ISBK ? '<p>Already hold shares with a broker? <a href="#" class="pl-goacct">Connect your trading account</a> and make a plan from your holdings.</p>' : '') + '<p class="muted">' + esc(DB.note || '') + '</p></div>';
            var ga = box.querySelector('.pl-goacct'); if (ga) ga.onclick = function (e) { e.preventDefault(); setView('accts'); };
            var nb0 = box.querySelector('.pl-mpnew'); if (nb0) nb0.onclick = function () { newPlan(); };
            return;
        }
        var R0 = mpRows(), cnt = { all: R0.all.length };
        R0.all.forEach(function (r) { cnt[r.kind] = (cnt[r.kind] || 0) + 1; });
        var accts = window.ISBK ? ISBK.list() : [];
        box.innerHTML = '<div class="pl-mpbar">' + (window.ISPW ? '<button class="btn sm btn-primary pl-mpnew" title="A new plan in three steps: sectors &amp; stocks, your goal, preview &amp; save"><i class="fas fa-plus"></i> New plan</button>' : '') +
            '<div class="pl-mpk">' + KINDS.filter(function (k) { return k.k === 'all' || cnt[k.k]; }).map(function (k) { return '<button class="pl-chip' + (S.mp.kind === k.k ? ' on' : '') + '" data-mk="' + k.k + '">' + esc(k.n) + ' <b>' + (cnt[k.k] || 0) + '</b></button>'; }).join('') + '</div>' +
            '<label class="pl-mpq"><i class="fas fa-magnifying-glass"></i><input class="pl-in" placeholder="Find a plan or a stock" value="' + esc(S.mp.q || '') + '"></label>' +
            (accts.length ? '<select class="pl-in pl-mpa" title="Trading account"><option value="">Every account</option>' + accts.map(function (a) { return '<option value="' + esc(a.id) + '"' + (S.mp.acct === a.id ? ' selected' : '') + '>' + esc(a.label) + '</option>'; }).join('') + '<option value="-"' + (S.mp.acct === '-' ? ' selected' : '') + '>No account linked</option></select>' : '') +
            '<select class="pl-in pl-mps" title="Sort">' + SORTS.map(function (o) { return '<option value="' + o.k + '"' + (S.mp.sort === o.k ? ' selected' : '') + '>' + esc(o.n) + '</option>'; }).join('') + '</select>' +
            '<button class="btn sm pl-mpd" title="Reverse the order"><i class="fas ' + (S.mp.dir > 0 ? 'fa-arrow-up-short-wide' : 'fa-arrow-down-wide-short') + '"></i></button>' +
            (window.ISLV ? ISLV.controls('plans') : '') +
            '<span class="sp"></span>' +
            '<div class="seg pl-mpv" role="tablist" aria-label="View"><button data-mv="cards" class="' + (S.mp.view !== 'list' ? 'on' : '') + '" title="Card view"><i class="fas fa-grip"></i> Cards</button><button data-mv="list" class="' + (S.mp.view === 'list' ? 'on' : '') + '" title="List view"><i class="fas fa-list"></i> List</button></div>' +
            '</div><div class="pl-mpres"></div>';
        function repaint() { save(); paintMpRes(box.querySelector('.pl-mpres')); }
        var nb = box.querySelector('.pl-mpnew'); if (nb) nb.onclick = function () { newPlan(); };
        each(box, '[data-mk]', function (b) { b.onclick = function () { S.mp.kind = b.getAttribute('data-mk'); each(box, '[data-mk]', function (x) { x.classList.toggle('on', x === b); }); repaint(); }; });
        each(box, '[data-mv]', function (b) { b.onclick = function () { S.mp.view = b.getAttribute('data-mv'); each(box, '[data-mv]', function (x) { x.classList.toggle('on', x === b); }); repaint(); }; });
        var qi = box.querySelector('.pl-mpq input'), qt = null;
        qi.oninput = function () { clearTimeout(qt); qt = setTimeout(function () { S.mp.q = qi.value; repaint(); }, 150); };
        qi.onkeydown = function (e) { if (e.key === 'Escape' && qi.value) { e.stopPropagation(); qi.value = ''; S.mp.q = ''; repaint(); } };
        box.querySelector('.pl-mps').onchange = function () { S.mp.sort = this.value; S.mp.dir = (SORTS.filter(function (o) { return o.k === S.mp.sort; })[0] || { d: -1 }).d; paintSaved(); save(); };
        box.querySelector('.pl-mpd').onclick = function () { S.mp.dir = -(S.mp.dir || -1); paintSaved(); save(); };
        var sa = box.querySelector('.pl-mpa'); if (sa) sa.onchange = function () { S.mp.acct = sa.value; repaint(); };
        if (window.ISLV) ISLV.wire(box);
        paintMpRes(box.querySelector('.pl-mpres'), R0);
    }
    function totalsOf(rows) {
        var g = {};
        rows.forEach(function (r) {
            var k = r.kind === 'closed' ? null : r.kind; if (!k) return;
            var o = g[k] || (g[k] = { n: 0, put: 0, worth: 0, gain: 0, nifty: 0, nN: 0, day: 0, dayBase: 0, dN: 0 });
            o.n++; o.put += r.t.invested || 0; o.worth += r.t.value || 0; o.gain += r.t.gain || 0;
            if (r.t.day) { o.day += r.t.day.amt; o.dayBase += r.t.day.base; o.dN++; }
            if (r.vn != null) { o.nifty += r.vn; o.nN++; }
        });
        return g;
    }
    function lvA(key, n) { return window.ISLV ? ISLV.attr(key, n) : ''; }
    /** Today's change in words: "today +₹1,234 · +0.42%" (empty without live prices). */
    function dayTxt(d) { return d ? 'today ' + (d.amt >= 0 ? '+' : '') + inr(d.amt, true) + ' · ' + (d.pct >= 0 ? '+' : '') + (d.pct * 100).toFixed(2) + '%' : ''; }
    function dayCls(d, base) { return d ? tone(d.amt, base || d.base || 1) : ''; }
    /** The results under the My plans toolbar: totals per kind, then the cards or the list. Values carry data-lv keys (live ticks). */
    function mpResHtml(R) {
        var rows = R.shown, list = S.mp.view === 'list';
        var tot = totalsOf(rows), TN = { real: 'Real money', paper: 'Paper trading', planned: 'Planned — if bought on the day it was made' };
        var sum = ['real', 'paper', 'planned'].filter(function (k) { return tot[k]; }).map(function (k) {
            var o = tot[k];
            return '<div class="pl-mpt ' + k + '"><span>' + esc(TN[k]) + ' <small>' + o.n + ' plan' + (o.n === 1 ? '' : 's') + '</small></span><b' + lvA('t:' + k + ':w', o.worth) + '>' + esc(inrL(o.worth)) + '</b><small>put in ' + esc(inr(o.put)) + ' · <span class="' + tone(o.gain, o.put) + '"' + lvA('t:' + k + ':g', o.gain) + '>' + esc(inrL(o.gain)) + ' ' + pct(o.put ? o.gain / o.put : 0, 1) + '</span>' +
                (o.nN ? ' · vs Nifty <span class="' + tone(o.nifty, o.put) + '"' + lvA('t:' + k + ':n', o.nifty) + '>' + (o.nifty >= 0 ? '+' : '') + esc(inrL(o.nifty)) + '</span>' : '') +
                ' <span class="pl-dayt ' + (o.dN ? tone(o.day, o.dayBase) : '') + '"' + lvA('t:' + k + ':d', o.dN ? o.day : null) + '>' + (o.dN ? ' · ' + esc(dayTxt({ amt: o.day, pct: o.dayBase ? o.day / o.dayBase : 0 })) : '') + '</span></small></div>';
        }).join('');
        var head = '<div class="pl-mpsum">' + sum + '<span class="pl-mpn muted">' + (rows.length === R.all.length ? rows.length + ' plans' : rows.length + ' of ' + R.all.length + ' plans') + '</span></div>';
        if (!rows.length) return head + '<div class="sx-card muted pl-mpnone"><i class="fas fa-filter-circle-xmark"></i> No plan matches — <a href="#" class="pl-mpclr">clear the filters</a></div>';
        return head + (list ? listHtml(rows) : '<div class="pl-cards">' + rows.map(cardHtml).join('') + '</div>');
    }
    function paintMpRes(box, R0) {
        if (!box) return;
        box.innerHTML = mpResHtml(R0 || mpRows());
        wireRes();
        function wireRes() {
            var clr = box.querySelector('.pl-mpclr');
            if (clr) clr.onclick = function (e) { e.preventDefault(); S.mp.kind = 'all'; S.mp.q = ''; S.mp.acct = ''; save(); paintSaved(); };
            wireCards(box);
            each(box, '[data-ls]', function (th) {
                th.onclick = function () { var k = th.getAttribute('data-ls'); if (S.mp.sort === k) S.mp.dir = -(S.mp.dir || -1); else { S.mp.sort = k; S.mp.dir = (SORTS.filter(function (o) { return o.k === k; })[0] || { d: -1 }).d; } save(); paintSaved(); };
            });
            each(box, 'tr[data-row]', function (tr) { tr.onclick = function (e) { if (e.target.closest('button,a,select,input')) return; OPEN = tr.getAttribute('data-row'); paintSaved(); }; });
        }
    }
    function cardHtml(r) {
        var pl = r.pl, t = r.t, p = pl.p, vn = r.vn, bought = !!p.trades;
        return '<div class="sx-card pl-pc" data-id="' + esc(pl.id) + '"><div class="pl-pch"><b>' + esc(pl.name) + '</b><span class="pl-badges">' + kindBadge(pl) + '</span></div>' +
            '<div class="muted">' + (bought ? (pl.status === 'CLOSED' ? 'Closed ' + esc(dayDate(p.closed.day)) : 'Bought ' + esc(dayDate(p.start))) : 'Made ' + esc(dayDate(p.start))) + ' · ' + nStocks(r) + ' stocks · ' + Math.round(p.pHit * 100) + '% chance when made · stay ' + (p.holdFor ? P.months(p.holdFor) : '—') + '</div>' +
            acctChip(pl) +
            '<div class="pl-pcv"><div><span>' + (bought ? 'Worth now' : 'If bought then') + '</span><b' + lvA(pl.id + ':v', t.value) + '>' + esc(inrL(t.value)) + '</b><small class="pl-day ' + dayCls(t.day) + '"' + lvA(pl.id + ':d', t.day ? t.day.amt : null) + '>' + esc(dayTxt(t.day)) + '</small></div>' +
            '<div><span>Profit</span><b class="' + tone(t.gain, t.invested) + '"' + lvA(pl.id + ':g', t.gain) + '>' + esc(inrL(t.gain)) + '</b><small' + lvA(pl.id + ':gp') + '>' + pct(t.gain / t.invested, 1) + '</small></div>' +
            (vn != null ? '<div><span>vs Nifty</span><b class="' + tone(vn, t.invested) + '"' + lvA(pl.id + ':n', vn) + '>' + (vn >= 0 ? '+' : '') + esc(inrL(vn)) + '</b><small>same money in Nifty</small></div>'
                : '<div><span>Against the plan</span><span' + lvA(pl.id + ':pos') + '>' + (t.pos ? '<b class="pl-pos p' + t.pos.tone + '">' + esc(t.pos.n) + '</b>' : '<b>—</b>') + '</span></div>') + '</div>' +
            (bought && pl.status === 'ACTIVE' ? '<div class="pl-pcx"><span>Against the plan: <span' + lvA(pl.id + ':pos2') + '>' + (t.pos ? '<b class="pl-pos p' + t.pos.tone + '">' + esc(t.pos.n) + '</b>' : '—') + '</span></span><span>Mix gap: <b class="' + (t.drift.max >= 0.05 ? 'down' : '') + '"' + lvA(pl.id + ':gap', -t.drift.max) + '>' + (t.drift.max * 100).toFixed(1) + ' pts</b></span><span>' + (p.trades.length - 1) + ' trades</span></div>' : '') +
            '<div class="pl-sigw"' + lvA(pl.id + ':sig') + '>' + (t.signals.length ? '<div class="pl-sigs">' + t.signals.slice(0, 3).map(function (s) { return '<span class="pl-sig t' + s.tone + '">' + esc((s.n ? s.n + ': ' : '') + s.t) + '</span>'; }).join('') + (t.signals.length > 3 ? '<span class="muted">+' + (t.signals.length - 3) + ' more</span>' : '') + '</div>' : '<div class="muted">' + (pl.status === 'CLOSED' ? 'Closed with ' + esc(inr(p.closed.gain)) + ' profit before tax' : 'No sell signals') + '</div>') + '</div>' +
            '<div class="pl-pca">' + actionBtns(pl, false) + '</div></div>';
    }
    function nStocks(r) { var p = r.pl.p; return p.trades ? Object.keys(r.t.book.pos).filter(function (s) { return r.t.book.pos[s].qty > 0; }).length : p.holdings.length; }
    function actionBtns(pl, slim) {
        var bought = !!pl.p.trades;
        return (bought && pl.status === 'ACTIVE' ? '<button class="btn sm" data-rebal="' + esc(pl.id) + '" title="Rebalance"><i class="fas fa-scale-balanced"></i>' + (slim ? '' : ' Rebalance') + '</button>' : '') +
            (!bought ? '<button class="btn sm" data-pbuy="' + esc(pl.id) + '" title="Paper buy"><i class="fas fa-flask"></i>' + (slim ? '' : ' Paper buy') + '</button>' : '') +
            '<button class="btn sm btn-primary" data-open="' + esc(pl.id) + '">Open</button><button class="btn sm" data-del="' + esc(pl.id) + '" title="Delete"><i class="fas fa-trash"></i></button>';
    }
    function listHtml(rows) {
        function th(k, n, cls) { var on = S.mp.sort === k; return '<th class="' + (cls || '') + (on ? ' on' : '') + '" data-ls="' + k + '">' + n + (on ? ' <i class="fas fa-caret-' + (S.mp.dir > 0 ? 'up' : 'down') + '"></i>' : '') + '</th>'; }
        var tot = totalsOf(rows);
        return '<div class="sx-card pl-lcard"><div class="sx-scroll"><table class="sx-rt pl-ltbl"><thead><tr>' + th('name', 'Plan') + th('new', 'Made / bought') + th('acct', 'Trading account') + th('worth', 'Put in → worth', 'r') + th('profit', 'Profit', 'r') +
            th('nifty', 'vs Nifty', 'r') + '<th>Against the plan</th>' + th('gap', 'Mix gap', 'r') + th('sig', 'Signals') + '<th></th></tr></thead><tbody>' +
            rows.map(function (r) {
                var pl = r.pl, t = r.t, p = pl.p, bought = !!p.trades;
                var sig = t.signals.length ? t.signals.slice(0, 2).map(function (s) { return '<span class="pl-sig t' + s.tone + '" title="' + esc((s.n ? s.n + ': ' : '') + s.t) + '">' + esc(s.n || s.t) + '</span>'; }).join('') + (t.signals.length > 2 ? ' <span class="muted">+' + (t.signals.length - 2) + '</span>' : '') : '<span class="muted">—</span>';
                return '<tr data-row="' + esc(pl.id) + '" class="pl-lr k-' + r.kind + '"><td><b>' + esc(pl.name) + '</b><div class="pl-lsub">' + kindBadge(pl) + ' <span class="muted">' + nStocks(r) + ' stocks · ' + Math.round(p.pHit * 100) + '% chance when made</span></div></td>' +
                    '<td class="pl-nw">' + esc(dayDate(bought && pl.status !== 'CLOSED' ? p.start : pl.status === 'CLOSED' ? p.closed.day : p.start)) + '<div class="muted pl-sm">' + (pl.status === 'CLOSED' ? 'closed' : bought ? 'bought' : 'made') + ' · stay ' + (p.holdFor ? P.months(p.holdFor) : '—') + '</div></td>' +
                    '<td>' + (acctChip(pl, true) || '<span class="muted">—</span>') + '</td>' +
                    '<td class="r pl-nw">' + esc(inr(t.invested)) + ' → <b' + lvA(pl.id + ':v', t.value) + '>' + esc(inrL(t.value)) + '</b><div class="muted pl-sm">' + (bought ? 'worth now' : 'if bought then') + ' <span class="pl-day ' + dayCls(t.day) + '"' + lvA(pl.id + ':d', t.day ? t.day.amt : null) + '>' + esc(dayTxt(t.day)) + '</span></div></td>' +
                    '<td class="r pl-nw"><b class="' + tone(t.gain, t.invested) + '"' + lvA(pl.id + ':g', t.gain) + '>' + esc(inrL(t.gain)) + '</b><div class="pl-sm ' + tone(t.gain, t.invested) + '"' + lvA(pl.id + ':gp') + '>' + pct(t.invested ? t.gain / t.invested : 0, 1) + '</div></td>' +
                    '<td class="r pl-nw"' + lvA(pl.id + ':n', r.vn) + '>' + (r.vn != null ? '<b class="' + tone(r.vn, t.invested) + '">' + (r.vn >= 0 ? '+' : '') + esc(inrL(r.vn)) + '</b>' : '<span class="muted">—</span>') + '</td>' +
                    '<td' + lvA(pl.id + ':pos') + '>' + (t.pos ? '<b class="pl-pos p' + t.pos.tone + '">' + esc(t.pos.n) + '</b>' : '<span class="muted">—</span>') + '</td>' +
                    '<td class="r"' + lvA(pl.id + ':gap', t.drift ? -t.drift.max : null) + '>' + (bought && pl.status === 'ACTIVE' && t.drift ? '<span class="' + (t.drift.max >= 0.05 ? 'down' : '') + '">' + (t.drift.max * 100).toFixed(1) + ' pts</span>' : '<span class="muted">—</span>') + '</td>' +
                    '<td class="pl-lsig"' + lvA(pl.id + ':sig') + '>' + sig + '</td><td class="pl-nw r pl-lact">' + actionBtns(pl, true) + '</td></tr>';
            }).join('') + '</tbody><tfoot>' +
            ['real', 'paper', 'planned'].filter(function (k) { return tot[k]; }).map(function (k) {
                var o = tot[k];
                return '<tr class="pl-lt"><td colspan="3"><b>' + esc({ real: 'Real money', paper: 'Paper trading', planned: 'Planned (if bought)' }[k]) + '</b> <span class="muted">' + o.n + ' plan' + (o.n === 1 ? '' : 's') + '</span></td>' +
                    '<td class="r pl-nw">' + esc(inr(o.put)) + ' → <b' + lvA('f:' + k + ':w', o.worth) + '>' + esc(inrL(o.worth)) + '</b></td><td class="r pl-nw"' + lvA('f:' + k + ':g', o.gain) + '><b class="' + tone(o.gain, o.put) + '">' + esc(inrL(o.gain)) + '</b> <small>' + pct(o.put ? o.gain / o.put : 0, 1) + '</small></td>' +
                    '<td class="r pl-nw"' + lvA('f:' + k + ':n', o.nN ? o.nifty : null) + '>' + (o.nN ? '<b class="' + tone(o.nifty, o.put) + '">' + (o.nifty >= 0 ? '+' : '') + esc(inrL(o.nifty)) + '</b>' : '') + '</td><td colspan="4"></td></tr>';
            }).join('') + '</tfoot></table></div></div>';
    }
    function wireCards(box) {
        function byId(id) { return SAVED.filter(function (x) { return x.id === id; })[0]; }
        each(box, '[data-open]', function (b) { b.onclick = function () { OPEN = b.getAttribute('data-open'); paintSaved(); }; });
        each(box, '[data-rebal]', function (b) { b.onclick = function () { rebalanceDialog(byId(b.getAttribute('data-rebal'))); }; });
        each(box, '[data-pbuy]', function (b) { b.onclick = function () { confirmBuy(byId(b.getAttribute('data-pbuy')), 'paper', false); }; });
        each(box, '[data-del]', function (b) {
            b.onclick = function () {
                var id = b.getAttribute('data-del'), pl = byId(id);
                C.modal({ title: 'Delete this plan?', html: '<p>' + esc(pl.name) + (pl.p.trades ? ' — with its ' + pl.p.trades.length + ' trades' : '') + '</p>', buttons: [{ label: 'Cancel' }, { label: 'Delete', kind: 'danger', click: function () { SAVED = SAVED.filter(function (x) { return x.id !== id; }); DB.put('w2_sx_plans', { plan_id: id }, []); paintSavedN(); paintSaved(); } }] });
            };
        });
        if (window.ISBK) ISBK.wireChips(box, function (id) { return byId(id); });
    }
    var SIG_IC = { goal: 'fa-flag-checkered', stop: 'fa-hand', trail: 'fa-arrow-trend-down', target: 'fa-bullseye', call: 'fa-thumbs-down', sector: 'fa-layer-group', time: 'fa-hourglass-end', rebalance: 'fa-scale-balanced', topup: 'fa-piggy-bank', hedge: 'fa-shield-halved', hedgeexit: 'fa-shield' };
    function sigAction(pl, s) {
        if (pl.status !== 'ACTIVE' || !pl.p.trades) return '';
        if (s.sym && (s.k === 'stop' || s.k === 'trail' || s.k === 'target' || s.k === 'call')) return '<button class="btn sm" data-ssell="' + esc(s.sym) + '" data-why="' + esc({ stop: 'Stop', trail: 'Trailing stop', target: 'Target', call: 'Call turned' }[s.k]) + '">' + (s.k === 'target' ? 'Sell some' : 'Sell') + '</button>';
        if (s.k === 'rebalance') return '<button class="btn sm" data-sact="rebal">Rebalance</button>';
        if (s.k === 'topup') return '<button class="btn sm" data-sact="topup">Add money</button>';
        if (s.k === 'goal') return '<button class="btn sm" data-sact="close">Sell all &amp; close</button>';
        if (s.k === 'hedge') return '<button class="btn sm" data-sact="hedge">Hedge</button>';
        if (s.k === 'hedgeexit') return '<button class="btn sm" data-hclose2="' + esc(s.hid) + '">Close the hedge</button>';
        return '';
    }
    function paintTracker(box) {
        var pl = SAVED.filter(function (x) { return x.id === OPEN; })[0];
        if (!pl) { OPEN = null; paintSaved(); return; }
        var p = pl.p, t = trackOf(pl), pa = paths(p), bought = !!p.trades, active = pl.status === 'ACTIVE', paper = p.kind !== 'real';
        var sim = { M: p.M, H: p.H, bands: p.bands, hit: p.hit, invested: p.invested };
        var vn = vsNifty(t);
        var acts = bought ? (active ? '<button class="btn sm btn-primary pl-rb"><i class="fas fa-scale-balanced"></i> Rebalance</button><button class="btn sm pl-tu"><i class="fas fa-piggy-bank"></i> Add money</button><button class="btn sm pl-cl"><i class="fas fa-door-closed"></i> Sell all &amp; close</button>' : '')
            : '<button class="btn sm btn-primary pl-pb"><i class="fas fa-flask"></i> Paper buy now</button><button class="btn sm pl-rbuy"><i class="fas fa-indian-rupee-sign"></i> I bought them</button>';
        var parts = trkParts(pl, t), tiles = parts.tiles;
        var trades = bought ? p.trades.slice().reverse() : [];
        box.innerHTML = '<div class="sx-card pl-trk"><div class="sx-h"><a href="#" class="pl-back"><i class="fas fa-arrow-left"></i> My plans</a><b>' + esc(pl.name) + '</b><span class="pl-badges">' + kindBadge(pl) + '</span>' +
            (window.ISLV && pl.status !== 'CLOSED' ? ISLV.controls('plan') : '') + '<span class="sp"></span>' + acts +
            '<button class="btn sm pl-again" title="Open the planner with this plan\'s goal and choices"><i class="fas fa-rotate-right"></i> Plan it again</button></div>' +
            (bought ? '<div class="pl-lockbar"><i class="fas fa-lock"></i><span>' + (pl.status === 'CLOSED' ? 'Closed on ' + esc(dayDate(p.closed.day)) + ' with <b>' + esc(inr(p.closed.gain)) + '</b> profit before tax' + (p.closed.nifty != null ? ' (the same money in Nifty: ' + esc(inr(p.closed.nifty)) + ')' : '') + '.' :
                'Locked on ' + esc(dayDate(p.locked.day)) + (p.locked.migrated ? ' (saved before paper trading — its buys became the first trades)' : '') + ': its stocks, shares and prices are fixed. Only trades change it, and each is recorded below' + (paper ? ' — paper trades use ' + priceWord() + '.' : '.')) +
                (p.rev ? ' The mix was refreshed with new calls ' + p.rev + ' time' + (p.rev === 1 ? '' : 's') + '.' : '') + '</span></div>'
                : '<div class="pl-lockbar open"><i class="fas fa-lock-open"></i><span>Not bought yet — this shows what the plan would be worth had you bought it on ' + esc(dayDate(p.start)) + '. <b>Paper buy now</b> tests it with paper money from today; <b>I bought them</b> records your real buy. Either one locks the plan.</span></div>') +
            '<div class="pl-tiles">' + tiles + '</div>' +
            '<div class="pl-hold">' + holdHtml(pl, t, parts) + '</div>' +
            '<div class="pl-sigbox">' + (t.signals.length ? t.signals.map(function (s) { return '<div class="pl-sig t' + s.tone + '"><i class="fas ' + (SIG_IC[s.k] || 'fa-bell') + '"></i><span>' + esc((s.n ? s.n + ': ' : '') + s.t) + '</span>' + sigAction(pl, s) + '</div>'; }).join('') : '<div class="muted"><i class="fas fa-circle-check"></i> ' + (pl.status === 'CLOSED' ? 'Closed.' : 'No sell signals today.') + '</div>') + '</div>' +
            (window.ISBK && pl.status !== 'CLOSED' ? '<div class="pl-tacct"></div>' : '') +
            (bought && window.ISPH ? '<div class="pl-thedge"></div>' : '') +
            '<div class="pl-fanbox pl-tfan"></div><div class="pl-leg">' + legendHtml(true, pa.bench.length > 1) + '</div>' +
            (window.ISPB ? '<div class="pl-tbt"></div>' : '') +
            (bought ? '<details class="pl-trades" open><summary><b>Trades</b> <span class="muted">' + p.trades.length + ' · costs ' + esc(inr(t.book.costs, true)) + ' · booked ' + esc(inr(t.book.realized)) + '</span></summary><div class="sx-scroll"><table class="sx-rt pl-ttbl"><thead><tr><th>Date</th><th>Action</th><th>Stock</th><th class="r">Shares</th><th class="r">Price</th><th class="r">Value</th><th class="r">Costs</th><th>Why</th></tr></thead><tbody>' +
                trades.slice(0, 60).map(function (x) {
                    var dep = x.side === 'DEPOSIT' || x.side === 'WITHDRAW', hg = x.side === 'HEDGE_OPEN' || x.side === 'HEDGE_CLOSE';
                    if (hg) {
                        var ho = x.side === 'HEDGE_OPEN' ? x : (p.trades.filter(function (y) { return y.side === 'HEDGE_OPEN' && y.hid === x.hid; })[0] || {});
                        return '<tr><td>' + esc(dayDate(x.day)) + '</td><td><span class="pl-side hedge">' + (x.side === 'HEDGE_OPEN' ? 'Hedge' : 'Hedge closed') + '</span></td><td>' + esc(ho.n || 'Nifty hedge') + '</td>' +
                            '<td class="r">' + (ho.units || '') + '</td><td class="r muted">Nifty ' + (ho.spot ? X.num(ho.spot) : '') + '</td><td class="r">' + esc(inr(x.side === 'HEDGE_OPEN' ? -(x.paid || 0) : x.value || 0, true)) + '</td><td class="r">' + esc(inr(x.cost || 0, true)) + '</td><td class="muted">' + esc(x.why || '') + '</td></tr>';
                    }
                    return '<tr><td>' + esc(dayDate(x.day)) + '</td><td><span class="pl-side ' + x.side.toLowerCase() + '">' + esc({ DEPOSIT: 'Money in', WITHDRAW: 'Money out', BUY: 'Buy', SELL: 'Sell' }[x.side]) + '</span></td><td>' + (dep ? '' : esc(x.n || code(x.sym))) + '</td>' +
                        '<td class="r">' + (dep ? '' : x.qty) + '</td><td class="r">' + (dep ? '' : X.num(x.price)) + '</td><td class="r">' + esc(inr(dep ? x.amount : x.qty * x.price, true)) + '</td><td class="r">' + (dep ? '' : esc(inr(x.cost || 0, true))) + '</td><td class="muted">' + esc(x.why || '') + '</td></tr>';
                }).join('') + '</tbody></table></div>' + (trades.length > 60 ? '<small class="muted">' + (trades.length - 60) + ' older trades not shown</small>' : '') + '</details>' : '') +
            '</div>';
        drawFan(box.querySelector('.pl-tfan'), sim, { amount: p.amount, monthly: p.monthly, target: p.goalAdd || p.target, start: p.start, holdFor: p.holdFor, actual: pa.actual, bench: pa.bench, label0: monthDate(p.start, 0) });
        box.querySelector('.pl-back').onclick = function (e) { e.preventDefault(); OPEN = null; paintSaved(); };
        if (window.ISLV) ISLV.wire(box);
        if (window.ISPB) {
            var bmix = bought ? targetOf(p) : {}, bmeta = {};
            if (!bought) p.holdings.forEach(function (h) { var w = mixOf(p)[h.sym] != null ? mixOf(p)[h.sym] : h.w; if (w > 0) bmix[h.sym] = w; });
            Object.keys(bmix).forEach(function (s) { var m = metaOf(p, s); bmeta[s] = { n: m.n, k: m.k }; });
            try { ISPB.paint(box.querySelector('.pl-tbt'), { key: 'plan:' + pl.id, D: data(), mix: bmix, meta: bmeta, amount: p.amount, monthly: p.monthly, t: taxSet(), what: 'this plan' + (bought ? '\'s mix' : '') }); } catch (e) { /* the backtest is optional */ }
        }
        box.querySelector('.pl-again').onclick = function () { planAgain(pl); };
        if (window.ISBK && box.querySelector('.pl-tacct')) { try { ISBK.trackerPanel(box.querySelector('.pl-tacct'), pl, t); } catch (e) { /* the account panel is optional */ } }
        function on(sel, fn) { var x = box.querySelector(sel); if (x) x.onclick = fn; }
        on('.pl-href', function () { refreshPrices(this); });
        on('.pl-pb', function () { confirmBuy(pl, 'paper', false); });
        on('.pl-rbuy', function () { confirmBuy(pl, 'real', false); });
        on('.pl-rb', function () { rebalanceDialog(pl); });
        on('.pl-tu', function () { topupDialog(pl); });
        on('.pl-cl', function () { closeDialog(pl); });
        each(box, '[data-sell]', function (a) { a.onclick = function (e) { e.preventDefault(); sellDialog(pl, a.getAttribute('data-sell')); }; });
        each(box, '[data-ssell]', function (b) { b.onclick = function () { sellDialog(pl, b.getAttribute('data-ssell'), b.getAttribute('data-why')); }; });
        var hapi = hedgeApi();
        each(box, '[data-sact]', function (b) { b.onclick = function () { var k = b.getAttribute('data-sact'); if (k === 'hedge') { ISPH.openDialog(pl, trackOf(pl), hapi); return; } ({ rebal: rebalanceDialog, topup: topupDialog, close: closeDialog })[k](pl); }; });
        if (window.ISPH && bought) {
            try { ISPH.trackerPanel(box.querySelector('.pl-thedge'), pl, t, hapi); } catch (e) { /* the hedge panel is optional */ }
            each(box, '[data-hclose2]', function (b) { b.onclick = function () { var x = box.querySelector('[data-hclose="' + b.getAttribute('data-hclose2') + '"]'); if (x) x.click(); }; });
        }
    }
    /** The tiles and the holdings rows of an opened plan (values with data-lv keys, so live ticks change them in place). */
    function trkParts(pl, t) {
        var p = pl.p, bought = !!p.trades, active = pl.status === 'ACTIVE', paper = p.kind !== 'real', vn = vsNifty(t);
        var tiles = tile(bought ? 'Worth now' : 'If bought on ' + dayDate(p.start), inrL(t.value), 'put in ' + inr(t.invested), '', 'tk:v', t.value) +
            (t.day ? tile('Today', (t.day.amt >= 0 ? '+' : '') + inr(t.day.amt, true), (t.day.pct >= 0 ? '+' : '') + (t.day.pct * 100).toFixed(2) + '% since yesterday\'s close · ' + t.day.n + ' stock' + (t.day.n === 1 ? '' : 's') + ' priced live', Math.abs(t.day.amt) < t.day.base * 0.0005 ? '' : t.day.amt >= 0 ? 'ok' : 'bad', 'tk:d', t.day.amt) : '') +
            tile('Profit', inrL(t.gain), pct(t.gain / t.invested, 1) + (t.realized ? ' · booked ' + inr(t.realized) : ''), Math.abs(t.gain) < t.invested * 0.005 ? '' : t.gain >= 0 ? 'ok' : 'bad', 'tk:g', t.gain) +
            (vn != null ? tile('Against Nifty', (vn >= 0 ? '+' : '') + inrL(vn), 'the same money in Nifty: ' + inrL(t.nifty), Math.abs(vn) < t.invested * 0.005 ? '' : vn >= 0 ? 'ok' : 'bad', 'tk:n', vn) : '') +
            tile('Against the plan', t.pos ? t.pos.n : '—', t.band ? (t.band.p95 - t.band.p5 < t.value * 0.01 ? 'just started — the futures spread out from here' : 'half of the futures between ' + inr(t.band.p25) + ' and ' + inr(t.band.p75) + ' now') : '', t.pos ? (t.pos.tone > 0 ? 'ok' : t.pos.tone === -1 ? 'mid' : 'bad') : '', 'tk:pos') +
            tile('Time', P.months(Math.round(t.months)), 'of ' + (p.holdFor ? P.months(p.holdFor) : '—') + ' planned', '') +
            tile('Goal', inr(p.target) + ' profit', inr(Math.max(0, p.target - t.gain)) + ' to go', '', 'tk:goal', t.gain) +
            (bought ? tile('Mix gap', (t.drift.max * 100).toFixed(1) + ' points', 'largest gap from the plan\'s mix · rebalance at 5', t.drift.max >= 0.05 ? 'mid' : 'ok', 'tk:gap', -t.drift.max) +
                tile('Tax on booked gains', inr(t.book.tax), 'estimate · ' + t.book.nSell + ' sale' + (t.book.nSell === 1 ? '' : 's') + ' so far', '') : '');
        var hrows = '', tot = { val: 0, g: 0, n: 0, live: 0, cost: 0 };
        function count(sym, val, g, cost) { tot.val += val || 0; if (g != null) { tot.g += g; tot.cost += cost || 0; } tot.n++; if (window.ISLV && ISLV.ltp(sym) != null) tot.live++; }
        if (bought) {
            var syms = Object.keys(t.book.pos).filter(function (s) { return t.book.pos[s].qty > 0; });
            Object.keys(t.target).forEach(function (s) { if (syms.indexOf(s) < 0) syms.push(s); });
            hrows = syms.map(function (s) {
                var q = t.book.pos[s] || { qty: 0, avg: 0 }, m = metaOf(p, s), now = t.px[s], c = candOf(s), val = q.qty * (now != null ? now : q.avg), dr = t.drift.rows.filter(function (r) { return r.sym === s; })[0];
                var g = q.qty && now != null ? q.qty * (now - q.avg) : null;
                if (q.qty) count(s, val, g, q.qty * q.avg);
                return '<tr class="' + (q.qty ? '' : 'pl-rno') + '"><td><b>' + esc(m.n) + '</b> <span class="muted">' + esc(code(s)) + '</span></td><td class="r">' + q.qty + '</td><td class="r">' + (q.qty ? X.num(q.avg) : '—') + '</td><td class="r"' + lvA('h:' + s + ':px', now) + '>' + (now != null ? X.num(now) + dayChip(s) : '—') + '</td>' +
                    '<td class="r"' + lvA('h:' + s + ':v', val) + '>' + esc(inr(val)) + '</td><td class="r"' + lvA('h:' + s + ':dr') + '>' + (dr ? pct(dr.now, 1) + ' <small class="muted">/ ' + pct(dr.target, 1) + '</small>' : '—') + '</td>' +
                    '<td class="r ' + (g == null ? '' : g >= 0 ? 'up' : 'down') + '"' + lvA('h:' + s + ':g', g) + '>' + (g != null ? esc(inr(g)) + ' <small>' + pct(now / q.avg - 1, 1) + '</small>' : q.qty ? '—' : '<span class="muted">not held</span>') + '</td>' +
                    '<td class="r">' + (m.exit ? X.num(m.exit.stop) : '—') + '</td><td class="r">' + (m.exit && m.exit.target ? X.num(m.exit.target) : '—') + '</td><td>' + (c ? callChip(c.call) : '<span class="muted">—</span>') + '</td>' +
                    '<td>' + (active && q.qty ? '<a href="#" data-sell="' + esc(s) + '">' + (paper ? 'Sell' : 'Sold') + '</a>' : '') + '</td></tr>';
            }).join('');
        } else {
            hrows = p.holdings.map(function (h) {
                var now = priceNow(h.sym), c = candOf(h.sym), g = now != null ? h.qty * (now - h.price) : null;
                count(h.sym, now != null ? h.qty * now : 0, g, h.qty * h.price);
                return '<tr><td><b>' + esc(h.n) + '</b> <span class="muted">' + esc(code(h.sym)) + '</span></td><td class="r">' + h.qty + '</td><td class="r">' + X.num(h.price) + '</td><td class="r"' + lvA('h:' + h.sym + ':px', now) + '>' + (now != null ? X.num(now) + dayChip(h.sym) : '—') + '</td>' +
                    '<td class="r"' + lvA('h:' + h.sym + ':v', now != null ? h.qty * now : null) + '>' + (now != null ? esc(inr(h.qty * now)) : '—') + '</td><td class="r">' + pct(h.w, 1) + '</td><td class="r ' + (g >= 0 ? 'up' : 'down') + '"' + lvA('h:' + h.sym + ':g', g) + '>' + (g != null ? esc(inr(g)) + ' <small>' + pct(now / h.price - 1, 1) + '</small>' : '—') + '</td>' +
                    '<td class="r">' + (h.exit ? X.num(h.exit.stop) : '—') + '</td><td class="r">' + (h.exit && h.exit.target ? X.num(h.exit.target) : '—') + '</td><td>' + (c ? callChip(c.call) : '<span class="muted">—</span>') + '</td><td></td></tr>';
            }).join('');
        }
        return { tiles: tiles, hrows: hrows, tot: tot };
    }
    /**
     * The holdings of an opened plan: a header (what is held, where the prices come from, Refresh prices) and the table.
     * Values carry h: keys, so a live tick or Refresh changes them in place.
     */
    function holdHtml(pl, t, parts) {
        var p = pl.p, bought = !!p.trades, tot = parts.tot, cash = bought ? t.book.cash : p.cash || 0, all = tot.val + cash;
        var asof = holdAsOf(tot);
        return '<div class="sx-h pl-hhead"><b>' + (bought ? 'Holdings' : 'The planned shares') + '</b>' +
            '<span class="pl-hsum muted"' + lvA('h:sum', all) + '>' + tot.n + ' stock' + (tot.n === 1 ? '' : 's') + ' · ' + esc(inrL(tot.val)) + ' in shares + ' + esc(inr(cash, true)) + ' cash = <b>' + esc(inrL(all)) + '</b></span>' +
            '<span class="sp"></span>' +
            '<span class="pl-hasof ' + asof.k + '"' + lvA('h:asof') + ' title="' + esc(asof.tip) + '"><i class="lv-dot"></i>' + esc(asof.text) + '</span>' +
            (window.ISLV && pl.status !== 'CLOSED' ? '<button class="btn sm pl-href" title="Read today\'s prices of these stocks now — from your trading account when one gives prices, else Yahoo Finance"><i class="fas fa-rotate"></i> Refresh prices</button>' : '') + '</div>' +
            '<div class="sx-scroll"><table class="sx-rt pl-htbl"><thead><tr><th>Stock</th><th class="r">Shares</th><th class="r">' + (bought ? 'Avg cost' : 'Planned at') + '</th><th class="r">Now</th><th class="r">Value</th><th class="r">' + (bought ? 'Share now / plan' : 'Share') + '</th><th class="r">Profit</th><th class="r">Stop</th><th class="r">Target</th><th>Call now</th><th></th></tr></thead><tbody>' + parts.hrows + '</tbody>' +
            '<tfoot><tr><td colspan="4"><b>Cash</b></td><td class="r">' + esc(inr(cash, true)) + '</td><td class="r">' + (all > 0 ? pct(cash / all, 1) : '') + '</td><td colspan="5"></td></tr>' +
            '<tr class="pl-htot"><td colspan="4"><b>Total</b> <span class="muted">shares + cash</span></td><td class="r"' + lvA('h:tot', all) + '><b>' + esc(inrL(all)) + '</b></td><td class="r">100%</td>' +
            '<td class="r ' + (tot.g >= 0 ? 'up' : 'down') + '"' + lvA('h:totg', tot.g) + '>' + (tot.cost > 0 ? esc(inr(tot.g, true)) + ' <small>' + pct(tot.g / tot.cost, 1) + '</small>' : '—') + '</td><td colspan="4"></td></tr></tfoot></table></div>';
    }
    /** Where the prices in the holdings come from: live (source, time, how many) or the last close. */
    function holdAsOf(tot) {
        var st = window.ISLV ? ISLV.state() : null, t = st && st.lastAt ? new Date(st.lastAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : '';
        if (tot.live && st) {
            var src = st.kind === 'stream' ? (st.src || '') + ' stream' : st.src || '';
            return { k: 'live', text: (tot.live < tot.n ? tot.live + ' of ' + tot.n + ' priced live' : 'Live prices') + (src ? ' · ' + src : '') + (t ? ' · ' + t : ''),
                tip: (st.status && st.status.tip ? st.status.tip + '\n' : '') + (tot.live < tot.n ? 'The others show the last close.' : '') };
        }
        return { k: 'close', text: 'Last close · ' + dayDate(today()), tip: window.ISLV ? 'Press Refresh prices to read today\'s prices.' + (st && st.note ? '\n' + st.note : '') : '' };
    }
    /** Refresh prices (the holdings header): one read of every stock on screen, then the numbers change in place. */
    function refreshPrices(btn) {
        if (!window.ISLV || !btn || btn.disabled) return;
        var ic = btn.querySelector('i');
        btn.disabled = true; if (ic) ic.className = 'fas fa-rotate fa-spin';
        var as = btn.parentNode && btn.parentNode.querySelector('.pl-hasof');
        if (as) as.classList.add('busy');
        function done() {
            btn.disabled = false; if (ic) ic.className = 'fas fa-rotate';
            if (as) as.classList.remove('busy');
            var pl = SAVED.filter(function (x) { return x.id === OPEN; })[0];
            if (!pl) return;
            liveTick();
            var st = ISLV.state(), tot = trkParts(pl, trackOf(pl)).tot;
            if (!tot.live && !st.err && C.toast) C.toast('No live prices came back' + (st.note ? ' — ' + st.note : '') + '. The holdings show the last close.', 'warn');
            else if (tot.live && C.toast) C.toast('Prices refreshed — ' + tot.live + ' of ' + tot.n + ' stock' + (tot.n === 1 ? '' : 's') + (st.src ? ' from ' + st.src : ''), 'ok');
        }
        ISLV.refresh().then(done, done);
    }
    /** A stock's change today under its price: ▲ 0.42% (live prices only). */
    function dayChip(sym) {
        var q = window.ISLV && ISLV.quote(sym);
        if (!q || !(q.prev > 0)) return '';
        var c = q.ltp / q.prev - 1;
        return ' <small class="pl-dc ' + (c >= 0 ? 'up' : 'down') + '">' + (c >= 0 ? '▲' : '▼') + Math.abs(c * 100).toFixed(2) + '%</small>';
    }
    /** What the hedge panel needs from the planner. */
    function hedgeApi() {
        return { addTrades: addTrades, book: bookOf, track: trackOf, fo: taxSet().fo,
            beta: function (p) {
                var b = bookOf(p), px = nowPrices(p, b), w = [], be = [];
                Object.keys(b.pos).forEach(function (s) { var q = b.pos[s]; if (q.qty > 0) { var c = candOf(s); w.push(q.qty * (px[s] != null ? px[s] : q.avg)); be.push(c && c.beta != null ? c.beta : 1); } });
                return ISHE.portBeta(w, be);
            } };
    }

    // ── live prices (is-live.js): which stocks are on screen, and the numbers changed in place on every tick ──
    function liveSyms() {
        if (!el || el.offsetParent === null || view !== 'saved' || !savedLoaded) return [];
        var s = {}, list = OPEN ? SAVED.filter(function (x) { return x.id === OPEN; }) : SAVED;
        list.forEach(function (pl) {
            if (pl.status === 'CLOSED') return;
            var p = pl.p;
            if (p.trades) { var b = bookOf(p); Object.keys(b.pos).forEach(function (k) { if (b.pos[k].qty > 0) s[k] = 1; }); Object.keys(mixOf(p)).forEach(function (k) { s[k] = 1; }); }
            else (p.holdings || []).forEach(function (h) { s[h.sym] = 1; });
        });
        var out = Object.keys(s);
        if (out.length) out.push('^NSEI');
        return out;
    }
    function liveTick() {
        if (!el || el.offsetParent === null || view !== 'saved') return;
        var box = el.querySelector('.pl-savedview'); if (!box || !savedLoaded) return;
        if (OPEN) {
            var pl = SAVED.filter(function (x) { return x.id === OPEN; })[0], trk = box.querySelector('.pl-trk');
            if (!pl || !trk) return;
            var t = trackOf(pl), parts = trkParts(pl, t), hold = trk.querySelector('.pl-hold');
            var okT = ISLV.morph(trk.querySelector('.pl-tiles'), parts.tiles, 'tk:');
            var okH = !hold || ISLV.morph(hold, holdHtml(pl, t, parts), 'h:');
            if (!okT || !okH) paintSaved();
            return;
        }
        var res = box.querySelector('.pl-mpres');
        if (res && !ISLV.morph(res, mpResHtml(mpRows()))) paintMpRes(res);
    }

    // ── trading accounts (is-broker.js): what the accounts page needs from the planner ──
    function brokerApi() {
        return {
            saved: function () { return SAVED; }, loaded: function () { return savedLoaded; }, persist: persistPlan, addTrades: addTrades,
            repaint: function () { paintAcctN(); if (view === 'saved') paintSaved(); }, setView: setView,
            open: function (id) { OPEN = id; setView('saved'); },
            data: data, priceNow: priceNow, candOf: candOf, metaOf: metaOf, bookOf: bookOf, mixOf: mixOf, targetOf: targetOf, today: today, dayDate: dayDate, taxSet: taxSet,
            costPct: function () { return S.tax.cost; },
            buyFrom: function (pl, pre) { confirmBuy(pl, 'real', false, pre); },
            fromHoldings: fromHoldings
        };
    }
    /** New plan (is-plan-wizard.js): the wizard on screen, with a draft when one is open (Start over in the wizard). */
    function newPlan() { setView('new'); }
    /** How often Nifty itself grew `rate` a year over `years` (its long history) → {share, p50, p90, from, years} or null; cb when it is read. */
    function realityOf(rate, years, cb) {
        var yr = Math.max(1, Math.round(years));
        if (REAL.years === yr && REAL.rc && REAL.rc.n) return { share: REAL.rc.share(rate), p50: REAL.rc.p50, p90: REAL.rc.p90, from: REAL.from, years: yr };
        if (REAL.loading || !window.ISXS || !ISXS.benchLong || !(window.ISX && ISX.mounted && ISX.mounted())) return null;
        REAL.loading = ISXS.benchLong(Math.max(10, yr + 6)).then(function (sr) {
            REAL.loading = null;
            if (!sr || !sr.d || sr.d.length < 300) return;
            REAL.rc = P.rollingCagr(sr.d, sr.c, yr); REAL.years = yr; REAL.from = new Date(sr.d[0] * DAYMS).getUTCFullYear();
            if (cb) cb();
        }, function () { REAL.loading = null; });
        return null;
    }
    /** What the New plan wizard (is-plan-wizard.js) uses of the planner: the same data, plan builder, charts, saving and buying. */
    function wizApi() {
        return {
            data: data, build: build, candOf: candOf, secInfo: secInfo, today: today, monthDate: monthDate, dayDate: dayDate, code: code, callChip: callChip, inr: inr, pct: pct,
            settings: function () { return S; }, taxSet: taxSet, conf: function () { return +S.conf || 0.6; }, cashRate: function () { return S.tax.cashRate / 100; },
            searchBox: searchBox, followStock: followStock, followNote: followNote, newTag: newTag, exOf: exOf, realityOf: realityOf, goalValue: goalValue, rateTo: rateTo, holdFor: holdFor,
            drawFan: drawFan, legendHtml: legendHtml, ringSvg: ringSvg, tile: tile, mShort: mShort,
            planFromRes: planFromRes, addPlan: addPlan, confirmBuy: confirmBuy,
            open: function (id) { OPEN = id; setView('saved'); }, setView: setView, view: function () { return view; },
            /** The plan in the one-page planner (what-ifs, boosters, hedges, backtest): the wizard's choices copied there. */
            toPlanner: function (inp) {
                S.amount = P.inr(inp.amount, true).replace('₹', ''); S.target = P.inr(inp.target, true).replace('₹', ''); S.years = inp.years; S.monthly = inp.monthly ? P.inr(inp.monthly, true).replace('₹', '') : '';
                S.risk = inp.risk; S.market = inp.market; S.mode = 'stocks'; S.stocks = inp.stocks.slice(); S.exclude = []; S.add = []; S.boost = {}; S.locks = Object.assign({}, inp.locks || {});
                S.afterTax = !!inp.afterTax; S.cash = inp.cash != null ? String(Math.round(inp.cash * 1000) / 10) : ''; S.maxStocks = ''; S.src = null;
                save(); syncForm(); setView('plan'); run();
                var f = el && el.querySelector('.pl-out'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        };
    }
    function paintAcctN() {
        var n = el && el.querySelector('.pl-acctn');
        if (n && window.ISBK) { var a = ISBK.list(); n.textContent = a.length ? '(' + a.length + ')' : ''; n.className = 'pl-acctn' + (ISBK.needsSignIn() ? ' warn' : ''); }
    }
    /**
     * A plan from what you hold: Stocks I pick = your stocks, their shares of the money fixed to your account's mix (you can change
     * them), the money = what they are worth. Save & track then records them as bought at your average cost, linked to the account.
     * o = {acct {id, broker, label}, syms, weights {sym: share}, amount, target, years, risk, pre {sym: {qty, price}}}
     */
    function fromHoldings(o) {
        S.mode = 'stocks'; S.stocks = o.syms.slice(); S.exclude = []; S.add = []; S.boost = {}; S.sectors = [];
        S.locks = {}; Object.keys(o.weights || {}).forEach(function (k) { S.locks[k] = o.weights[k]; });
        S.amount = P.inr(o.amount, true).replace('₹', ''); S.target = P.inr(o.target, true).replace('₹', ''); S.years = o.years || S.years; S.risk = o.risk || S.risk;
        S.monthly = ''; S.cash = '0'; S.maxStocks = String(Math.min(30, Math.max(o.syms.length, 1)));
        S.src = { acct: o.acct, pre: o.pre || {} };
        save(); syncForm(); setView('plan'); run();
        var f = el && el.querySelector('.pl-out'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    return {
        mountLauncher: mountLauncher, onShow: onShow, onData: onData, run: run, applyVariant: applyVariant, paintAcctN: paintAcctN,
        state: function () { return { S: S, RES: RES, VAR: VAR, SAVED: SAVED, OPEN: OPEN, view: view, DATA: DATA, REAL: REAL }; },
        setView: function (v) { if (el) setView(v); }, newPlan: function () { if (el) newPlan(); },
        _build: build, _inputs: inputs, _persist: function (pl) { return persistPlan(pl); }
    };
})();
