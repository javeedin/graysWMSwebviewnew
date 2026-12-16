/*
 * Internet Search — Buy & sell planner engine (window.ISPE). Pure: no DOM, no network — node tests in tests/is-plan-engine.test.js.
 *   - amounts the Indian way: "10 lakh", "1.5 cr", "50k" → rupees; ₹10.5 L / ₹1.25 Cr / ₹85,000 back;
 *   - what a goal needs: ₹10 L + ₹5 L profit in 2 years = 22.5 % a year (with a monthly top-up too, solved exactly);
 *   - the growing sectors ranked (growth score, the sector's call, its movement, the season) and the stocks picked in them
 *     (buy calls first, the risk level decides how many, how steady, how concentrated);
 *   - each stock's expected yearly growth: the market's (your market view, scaled by the stock's beta) + its call + its
 *     sector, with a small weight on its own last two years — every part shown;
 *   - weights: score-tilted risk parity tuned by a mean–variance step for the risk level, capped per stock and per sector;
 *   - the future simulated a few thousand times from the stocks' OWN monthly moves (runs of a few months kept together, so
 *     crashes and rallies keep their shape), centred on the expected growth: the chance of the goal by the date, when it is
 *     usually reached (how long to stay invested), the worst 1 in 20, the falls on the way, tax and costs (India: STCG /
 *     LTCG with the exemption, editable);
 *   - what-if variants, a reality check against Nifty's own N-year record, exit levels per stock, tracking of a saved plan;
 *   - your own mix: set any stock's (or sector's) share and the rest of the portfolio follows in the planner's proportions;
 *   - boosters: stocks expected to grow faster than the plan that move more than the market (beta above 1) — the short-term accelerator;
 *   - a trade book for paper trading (and real trades): deposits, buys and sales with costs, FIFO lots, realized gains and the tax estimate per
 *     financial year, drift from the plan's mix, rebalancing trades, the value every day against the same money in Nifty.
 * Information, not investment advice.
 */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ISPE = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var RISK = {
        careful: { k: 'careful', n: 'Careful', nSec: 6, perSec: 2, maxStocks: 12, cap: 0.12, capS: 0.25, gamma: 1, delta: 2, lambda: 8, minConf: 'medium', maxVol: 0.45, holdOk: false, cash: 0.08, why: 'more sectors and stocks, steadier ones, smaller positions' },
        balanced: { k: 'balanced', n: 'Balanced', nSec: 5, perSec: 2, maxStocks: 10, cap: 0.15, capS: 0.3, gamma: 1.2, delta: 1, lambda: 4, minConf: 'low', maxVol: 0.7, holdOk: false, cash: 0.05, why: 'the strongest sectors, two or so stocks in each' },
        bold: { k: 'bold', n: 'Bold', nSec: 3, perSec: 3, maxStocks: 7, cap: 0.25, capS: 0.45, gamma: 1.6, delta: 0.5, lambda: 2, minConf: 'low', maxVol: 1.2, holdOk: true, cash: 0.02, why: 'fewer, stronger bets — bigger swings both ways' }
    };
    var MARKET = { cautious: { k: 'cautious', n: 'Cautious', r: 0.09 }, normal: { k: 'normal', n: 'Normal', r: 0.12 }, strong: { k: 'strong', n: 'Strong', r: 0.15 } };
    var TAX = { stcg: 0.2, ltcg: 0.125, exempt: 125000, cost: 0.0015, cashRate: 0.065, rf: 0.065, fo: 0.3 };
    var CONFW = { high: 1, medium: 0.7, low: 0.45 };
    var CONFN = { low: 0, medium: 1, high: 2 };

    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function isNum(v) { return typeof v === 'number' && isFinite(v); }
    function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }
    function mean(a) { return a.length ? sum(a) / a.length : null; }
    function quant(sorted, q) {
        if (!sorted.length) return null;
        var p = (sorted.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo);
    }
    function round(v, d) { var f = Math.pow(10, d || 0); return Math.round(v * f) / f; }

    // ─────────────── money, the Indian way ───────────────
    /** "10 lakh", "10L", "10,00,000", "₹1.5 cr", "50k", "2.5 million" → rupees; null when it is not an amount. */
    function parseAmount(s) {
        if (typeof s === 'number') return isFinite(s) ? s : null;
        var t = String(s == null ? '' : s).toLowerCase().replace(/₹|\brs\.?|\binr\b/g, '').replace(/,/g, '').replace(/\s+/g, ' ').trim();
        if (!t) return null;
        var m = t.match(/^(\d+(?:\.\d+)?|\.\d+)\s*(crores?|crs?|cr|c|lakhs?|lacs?|lac|l|lk|k|thousands?|m|mn|millions?)?$/);
        if (!m) return null;
        var v = +m[1], u = m[2] || '';
        if (/^(crores?|crs?|cr|c)$/.test(u)) v *= 1e7;
        else if (/^(lakhs?|lacs?|lac|l|lk)$/.test(u)) v *= 1e5;
        else if (/^(k|thousands?)$/.test(u)) v *= 1e3;
        else if (/^(m|mn|millions?)$/.test(u)) v *= 1e6;
        return v;
    }
    /** A profit target: an amount, or "50%" of the amount invested. */
    function parseTarget(s, amount) {
        var t = String(s == null ? '' : s).trim();
        var m = t.match(/^(\d+(?:\.\d+)?)\s*%$/);
        if (m) return amount ? amount * (+m[1]) / 100 : null;
        return parseAmount(t);
    }
    /** 1234567 → "12,34,567" (Indian grouping). */
    function group(n) {
        var s = String(Math.round(Math.abs(n)));
        if (s.length > 3) s = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + s.slice(-3);
        return (n < 0 && Math.round(Math.abs(n)) ? '−' : '') + s;
    }
    function trimNum(x, d) { return String(+x.toFixed(d)); }
    /** ₹ in lakh / crore ("₹10.5 L", "₹1.25 Cr"), or in full with `full`. */
    function inr(v, full) {
        if (v == null || !isFinite(v)) return '—';
        var a = Math.abs(v), sg = v <= -0.5 ? '−' : '';
        if (!full) {
            if (a >= 1e7) return sg + '₹' + trimNum(a / 1e7, a >= 1e9 ? 0 : 2) + ' Cr';
            if (a >= 1e5) return sg + '₹' + trimNum(a / 1e5, a >= 1e6 ? 1 : 2) + ' L';
        }
        return sg + '₹' + group(a);
    }
    function pct(v, d) { if (v == null || !isFinite(v)) return '—'; var t = Math.abs(v * 100).toFixed(d == null ? 1 : d); return (+t === 0 ? '' : v < 0 ? '−' : '') + t + '%'; }
    function months(m) {
        if (m == null) return '—';
        var y = Math.floor(m / 12), r = Math.round(m - y * 12);
        if (r === 12) { y++; r = 0; }
        return (y ? y + (y === 1 ? ' year' : ' years') : '') + (y && r ? ' ' : '') + (r || !y ? r + (r === 1 ? ' month' : ' months') : '');
    }

    // ─────────────── what the goal needs ───────────────
    /** Value after `n` months: `amount` now, `monthly` at the end of every month, growing `rate` a year. */
    function fv(amount, monthly, rate, n) {
        var g = Math.pow(1 + rate, 1 / 12) - 1, v = amount;
        for (var m = 0; m < n; m++) v = v * (1 + g) + monthly;
        return v;
    }
    /** {amount, target (profit), years, monthly} → {rate a year, invested, goal (value), n months, multiple}. */
    function needed(o) {
        var n = Math.max(1, Math.round((o.years || 1) * 12)), monthly = o.monthly || 0;
        var invested = o.amount + monthly * n, goal = invested + o.target;
        if (!(o.amount > 0) || !(o.target > 0)) return { rate: null, invested: invested, goal: goal, n: n };
        var lo = -0.95, hi = 20;
        for (var i = 0; i < 200; i++) { var mid = (lo + hi) / 2; if (fv(o.amount, monthly, mid, n) < goal) lo = mid; else hi = mid; }
        return { rate: (lo + hi) / 2, invested: invested, goal: goal, n: n, multiple: goal / invested };
    }
    /** Tax + selling costs on a sale of `value` with `gain`, held `m` months (India: STCG under 12 months, LTCG above with the exemption). */
    function taxOn(gain, value, m, t) {
        t = t || TAX;
        var tax = gain <= 0 ? 0 : m >= 12 ? Math.max(0, gain - t.exempt) * t.ltcg : gain * t.stcg;
        return { tax: tax, cost: value * t.cost, net: gain - tax - value * t.cost };
    }

    // ─────────────── returns from prices ───────────────
    /**
     * closes [[...]] aligned to one calendar (nulls allowed), bench [...] → daily log returns over a common window:
     * {L, lr: [Float64Array], rb: Float64Array, proxied: [n days filled with the bench], start}. Gaps are carried
     * forward; days before a stock listed (or with no price) take the market's move so the window stays long.
     * A new listing (fewer than a year of its own days, at least 15) takes the market's move scaled to its own swings —
     * own / market volatility on the days it traded, 0.6–3 — so a lively new stock is not simulated as calm as Nifty
     * (`scale` [], 1 = plain market move; `own` [] = days of its own).
     */
    /** Standard deviation of x over the days where mask[t] === want. */
    function sdOf(x, mask, want) {
        var n = 0, m = 0, v = 0, t;
        for (t = 0; t < x.length; t++) if (mask[t] === want) { m += x[t]; n++; }
        if (n < 2) return 0;
        m /= n;
        for (t = 0; t < x.length; t++) if (mask[t] === want) v += (x[t] - m) * (x[t] - m);
        return Math.sqrt(v / (n - 1));
    }
    function alignReturns(closes, bench, maxDays) {
        var n = bench.length, cap = maxDays || 500;
        function ffill(c) { var out = new Array(n), last = null; for (var i = 0; i < n; i++) { var v = c && c[i] != null && c[i] > 0 ? c[i] : null; if (v != null) last = v; out[i] = v != null ? v : last; } return out; }
        var B = ffill(bench), first = 1;
        while (first < n && (B[first] == null || B[first - 1] == null)) first++;
        var start = Math.max(first, n - cap), L = n - start;
        var rb = new Float64Array(L);
        for (var t = 0; t < L; t++) { var i = start + t; rb[t] = B[i] != null && B[i - 1] != null ? Math.log(B[i] / B[i - 1]) : 0; }
        var lr = [], proxied = [], scale = [], own = [];
        closes.forEach(function (c) {
            var F = ffill(c), a = new Float64Array(L), px = 0, has = new Uint8Array(L);
            for (var t2 = 0; t2 < L; t2++) {
                var j = start + t2;
                if (F[j] != null && F[j - 1] != null) { a[t2] = Math.log(F[j] / F[j - 1]); has[t2] = 1; }
                else { a[t2] = rb[t2]; px++; }
            }
            var k = 1, nOwn = L - px;
            if (px > 0 && nOwn >= 15 && nOwn < 250) {
                var so = sdOf(a, has, 1), sb = sdOf(rb, has, 1);
                if (so > 0 && sb > 0) k = clamp(so / sb, 0.6, 3);
                if (k !== 1) for (var t3 = 0; t3 < L; t3++) if (!has[t3]) a[t3] = rb[t3] * k;
            }
            lr.push(a); proxied.push(px); scale.push(k); own.push(nOwn);
        });
        return { L: L, lr: lr, rb: rb, proxied: proxied, scale: scale, own: own, start: start };
    }
    /** One asset's daily log returns (+ the bench's) → {vol a year, cagr over the window, beta, maxDD}. */
    function stats(lr, rb) {
        var L = lr.length; if (L < 20) return null;
        var m = 0, mb = 0, i; for (i = 0; i < L; i++) { m += lr[i]; mb += rb ? rb[i] : 0; }
        m /= L; mb /= L;
        var v = 0, cv = 0, vb = 0, peak = 0, cum = 0, dd = 0;
        for (i = 0; i < L; i++) {
            v += (lr[i] - m) * (lr[i] - m);
            if (rb) { cv += (lr[i] - m) * (rb[i] - mb); vb += (rb[i] - mb) * (rb[i] - mb); }
            cum += lr[i]; peak = Math.max(peak, cum); dd = Math.min(dd, cum - peak);
        }
        return { vol: Math.sqrt(v / (L - 1) * 250), cagr: Math.exp(m * 250) - 1, beta: rb && vb > 0 ? cv / vb : null, maxDD: Math.exp(dd) - 1, days: L };
    }
    /** Covariance a year of the assets' daily log returns, shrunk 30 % towards one average correlation (steadier with two years of data). */
    function covariance(lr, shrink) {
        var n = lr.length, L = lr[0] ? lr[0].length : 0, mu = [], S = [], i, j, t;
        for (i = 0; i < n; i++) { var s = 0; for (t = 0; t < L; t++) s += lr[i][t]; mu.push(s / L); }
        for (i = 0; i < n; i++) { S.push(new Array(n)); }
        for (i = 0; i < n; i++) for (j = i; j < n; j++) {
            var c = 0; for (t = 0; t < L; t++) c += (lr[i][t] - mu[i]) * (lr[j][t] - mu[j]);
            S[i][j] = S[j][i] = c / Math.max(1, L - 1) * 250;
        }
        var d = shrink == null ? 0.3 : shrink, rs = 0, cnt = 0;
        for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) { var den = Math.sqrt(S[i][i] * S[j][j]); if (den > 0) { rs += S[i][j] / den; cnt++; } }
        var rbar = cnt ? rs / cnt : 0, out = [];
        for (i = 0; i < n; i++) { out.push(new Array(n)); for (j = 0; j < n; j++) out[i][j] = i === j ? S[i][i] : (1 - d) * S[i][j] + d * rbar * Math.sqrt(S[i][i] * S[j][j]); }
        return { cov: out, rbar: rbar };
    }

    // ─────────────── the expected growth of one stock ───────────────
    /**
     * a {score 0–100, conf 'high'|'medium'|'low', secScore, beta, cagrHist} · o {market, rf} → {mu (typical growth a year), parts [{t, v}]}.
     * Market return scaled by beta (CAPM), plus up to ±6 % for the call (less when the call has little data), ±3 % for the
     * sector, then 20 % weight on the stock's own last two years. Kept between −15 % and +35 %.
     */
    function expReturn(a, o) {
        o = o || {};
        var mkt = o.market != null ? o.market : MARKET.normal.r, rf = o.rf != null ? o.rf : TAX.rf;
        var beta = clamp(isNum(a.beta) ? a.beta : 1, 0.5, 1.6), capm = rf + beta * (mkt - rf);
        var cw = CONFW[a.conf] || CONFW.low;
        var call = isNum(a.score) ? clamp((a.score - 50) / 50, -1, 1) * 0.06 * cw : 0;
        var sec = isNum(a.secScore) ? clamp((a.secScore - 50) / 50, -1, 1) * 0.03 : 0;
        var hist = isNum(a.cagrHist) ? clamp(a.cagrHist, -0.3, 0.6) : null, model = capm + call + sec;
        var raw = hist == null ? model : 0.8 * model + 0.2 * hist, mu = clamp(raw, -0.15, 0.35);
        var parts = [{ t: 'Market ' + pct(mkt, 0) + ' a year × beta ' + beta.toFixed(2), v: capm },
            { t: 'Its call (score ' + (isNum(a.score) ? a.score : '—') + ', ' + (a.conf || 'low') + ' confidence)', v: call },
            { t: 'Its sector (growth score ' + (isNum(a.secScore) ? a.secScore : '—') + ')', v: sec }];
        if (hist != null) parts.push({ t: 'Its own last two years (' + pct(a.cagrHist, 0) + ' a year, 20 % weight)', v: 0.2 * (hist - model) });
        if (raw !== mu) parts.push({ t: 'Kept within −15 % … +35 %', v: mu - raw });
        // the same growth split by where it comes from (they add up to mu): the market itself, the beta tilt, the call, the sector, its history, the limits
        var split = { mkt: mkt, tilt: (beta - 1) * (mkt - rf), call: call, sec: sec, hist: hist != null ? 0.2 * (hist - model) : 0, clamp: mu - raw };
        return { mu: mu, beta: beta, parts: parts, split: split };
    }

    // ─────────────── which sectors are growing ───────────────
    /**
     * secs [{k, n, score (growth 0–100), call (sector call score), dir (+1 / −1 movement), quad, season (−1 / 0 / 1), buys}], risk →
     * [{k, n, strength, eligible, why []}] strongest first. Eligible = growing (score ≥ 50, ≥ 55 when careful), not lagging for a
     * careful plan, and at least one stock with a buy call.
     */
    function rankSectors(secs, risk) {
        var R = RISK[risk] || RISK.balanced;
        return secs.map(function (s) {
            var parts = [[s.score, 45], [s.call, 30], [s.dir > 0 ? 72 : s.dir < 0 ? 32 : null, 15], [s.season > 0 ? 70 : s.season < 0 ? 30 : s.season === 0 ? 50 : null, 10]];
            var w = 0, t = 0; parts.forEach(function (p) { if (isNum(p[0])) { w += p[1]; t += p[0] * p[1]; } });
            var strength = w ? Math.round(t / w) : null, why = [];
            if (isNum(s.score)) why.push({ t: 'Growth score ' + s.score + '/100', g: s.score >= 60 ? 1 : s.score < 45 ? -1 : 0 });
            if (isNum(s.call)) why.push({ t: 'Sector call score ' + s.call + ' (earnings, stock calls)', g: s.call >= 62 ? 1 : s.call < 45 ? -1 : 0 });
            if (s.dir) why.push({ t: s.dir > 0 ? 'Moving up now' : 'Moving down now', g: s.dir > 0 ? 1 : -1 });
            if (s.quad) why.push({ t: s.quad + ' on the rotation graph', g: s.quad === 'Leading' || s.quad === 'Improving' ? 1 : s.quad === 'Lagging' ? -1 : 0 });
            if (s.season) why.push({ t: s.season > 0 ? 'Seasonal tailwind this month' : 'Seasonal headwind this month', g: s.season });
            why.push({ t: (s.buys || 0) + ' stock' + (s.buys === 1 ? '' : 's') + ' with a buy call', g: s.buys ? 1 : -1 });
            var minS = risk === 'careful' ? 55 : 50;
            var eligible = strength != null && isNum(s.score) && s.score >= minS && (s.buys || 0) > 0 && !(R.k === 'careful' && s.quad === 'Lagging');
            return { k: s.k, n: s.n, strength: strength, eligible: eligible, score: s.score, why: why };
        }).sort(function (a, b) { return (b.strength == null ? -1 : b.strength) - (a.strength == null ? -1 : a.strength); });
    }

    // ─────────────── which stocks ───────────────
    /**
     * cands [{sym, n, k, score, tone (call), conf, vol}], ranked sectors, o {risk, mode auto|one|sectors|all|stocks, sectors [], stocks [], exclude [],
     * maxStocks, add [] (stocks you added on top), boost {sym: 1} (added as high-growth boosters)} → {picks [cand + {pickWhy}], sectors [k], notes [], skipped [{sym, n, why}]}.
     *   auto    — the growing sectors (as many as the risk level takes), the stocks with buy calls in them;
     *   one     — one sector you choose: its recommended stocks, up to the most stocks;
     *   sectors — the sectors you tick: their recommended stocks, the stocks shared out between them;
     *   all     — every sector that has a buy call: the best stock in each (a spread over the whole market);
     *   stocks  — exactly the stocks you pick.
     */
    function pickStocks(cands, ranked, o) {
        var R = RISK[o.risk] || RISK.balanced, ex = {}, notes = [], skipped = [], picks = [];
        (o.exclude || []).forEach(function (s) { ex[s] = 1; });
        var maxN = o.maxStocks || R.maxStocks, bySec = {};
        cands.forEach(function (c) { if (!ex[c.sym]) (bySec[c.k] = bySec[c.k] || []).push(c); });
        Object.keys(bySec).forEach(function (k) { bySec[k].sort(function (a, b) { return (b.score || 0) - (a.score || 0); }); });
        function extras() {
            (o.add || []).forEach(function (sym) {
                if (ex[sym] || picks.some(function (p) { return p.sym === sym; })) return;
                var c = cands.filter(function (x) { return x.sym === sym; })[0];
                if (!c) { notes.push(sym.replace(/\.(NS|BO)$/, '') + ' (added by you) has no prices yet'); return; }
                if (c.tone < 0) notes.push(c.n + ' has a ' + (c.tone < -1 ? 'Sell' : 'Reduce') + ' call today — kept because you added it');
                picks.push(Object.assign({}, c, { pickWhy: o.boost && o.boost[sym] ? 'High-growth booster you added' : 'You added it', added: true, booster: !!(o.boost && o.boost[sym]) }));
            });
        }
        function done() {
            extras();
            skipped = skipped.filter(function (x) { return !picks.some(function (p) { return p.sym === x.sym; }); });
            return { picks: picks, sectors: uniq(picks.map(function (c) { return c.k; })), notes: notes, skipped: skipped };
        }
        if (o.mode === 'stocks') {
            var want = {}; (o.stocks || []).forEach(function (s) { want[s] = 1; });
            cands.forEach(function (c) { if (want[c.sym] && !ex[c.sym] && !picks.some(function (p) { return p.sym === c.sym; })) picks.push(Object.assign({ pickWhy: 'You picked it' }, c)); });
            picks.forEach(function (c) { if (c.tone < 0) notes.push(c.n + ' has a ' + (c.tone < -1 ? 'Sell' : 'Reduce') + ' call today — kept because you picked it'); });
            if (picks.length < (o.stocks || []).length) notes.push((o.stocks.length - picks.length) + ' of the stocks you picked have no prices yet');
            return done();
        }
        var secs, per = R.perSec;
        if (o.mode === 'sectors' || o.mode === 'one') {
            var chosen = {}; (o.sectors || []).slice(0, o.mode === 'one' ? 1 : 99).forEach(function (k) { chosen[k] = 1; });
            secs = ranked.filter(function (s) { return chosen[s.k]; });
            secs.forEach(function (s) { if (!s.eligible) notes.push(s.n + ' is not a growing sector today (strength ' + (s.strength == null ? '—' : s.strength) + ') — kept because you picked it'); });
            if (secs.length) per = Math.max(R.perSec, Math.ceil(maxN / secs.length));
            if (secs.length === 1) notes.push('All in one sector — the plan rises and falls with ' + secs[0].n);
        } else if (o.mode === 'all') {
            maxN = o.maxStocks || 25; per = 1;
            secs = ranked.filter(function (s) { return (bySec[s.k] || []).some(function (c) { return c.tone > 0; }); });
        } else {
            secs = ranked.filter(function (s) { return s.eligible; }).slice(0, R.nSec);
            if (secs.length < 2) {
                var more = ranked.filter(function (s) { return !s.eligible && s.strength != null && (bySec[s.k] || []).length; }).slice(0, Math.max(0, 3 - secs.length));
                if (more.length) notes.push('Few sectors are growing today — ' + more.map(function (s) { return s.n; }).join(', ') + ' added to spread the risk');
                secs = secs.concat(more);
            }
        }
        var minConf = CONFN[R.minConf] || 0;
        function ok(c, allowHold) {
            if (c.tone == null) return 'no call yet';
            if (c.tone <= 0 && !(allowHold && c.tone === 0 && c.score >= 55)) return c.tone < 0 ? 'its call is ' + (c.tone < -1 ? 'Sell' : 'Reduce') : 'its call is Hold';
            if ((CONFN[c.conf] || 0) < minConf) return 'too little data for a ' + R.n.toLowerCase() + ' plan (' + c.conf + ' confidence — earnings not read)';
            if (isNum(c.vol) && c.vol > R.maxVol) return 'swings too much for this risk level (' + pct(c.vol, 0) + ' a year)';
            return '';
        }
        function pass(per, allowHold) {
            secs.forEach(function (s) {
                var have = picks.filter(function (p) { return p.k === s.k; }).length;
                (bySec[s.k] || []).forEach(function (c) {
                    if (picks.length >= maxN || have >= per || picks.some(function (p) { return p.sym === c.sym; })) return;
                    var why = ok(c, allowHold);
                    if (why) { if (!skipped.some(function (x) { return x.sym === c.sym; })) skipped.push({ sym: c.sym, n: c.n, k: c.k, why: why }); return; }
                    picks.push(Object.assign({ pickWhy: (c.tone > 0 ? 'Buy call, score ' + c.score : 'Hold call with score ' + c.score + ' (few buy calls today)') + ' in ' + s.n }, c)); have++;
                });
            });
        }
        var per2 = o.mode === 'all' ? per : per + 1;
        pass(per, false);
        if (picks.length < maxN && per2 > per) pass(per2, false);
        if (picks.length < 3 && minConf > 0) {
            // most calls are price-only today (earnings not read): a careful plan takes them, and says so
            var before0 = picks.length; minConf = 0; pass(per, false);
            if (picks.length > before0) notes.push('Most calls are price-only today (earnings not read), so their confidence is low — read the earnings of these stocks for a firmer ' + R.n.toLowerCase() + ' plan');
        }
        if (picks.length < 3) { var before = picks.length; pass(per2, true); if (picks.length > before) notes.push('Few buy calls today — Hold-rated stocks with a score of 55 or more were added'); }
        // sectors left without a stock: tried and nothing passed the rules, or not reached (the most stocks was reached first)
        var empty = secs.filter(function (s) { return !picks.some(function (p) { return p.k === s.k; }) && skipped.some(function (x) { return x.k === s.k; }); });
        var unreached = secs.filter(function (s) { return !picks.some(function (p) { return p.k === s.k; }) && empty.indexOf(s) < 0; }).length;
        if (o.mode === 'all') {
            var got = uniq(picks.map(function (p) { return p.k; })).length, none = ranked.length - secs.length, bits = [];
            if (none > 0) bits.push(none + ' sector' + (none === 1 ? ' has' : 's have') + ' no buy call today');
            if (empty.length) bits.push(empty.map(function (s) { return s.n; }).join(', ') + ': no stock passed the rules for ' + R.n.toLowerCase() + ' risk');
            if (unreached) bits.push(unreached + ' more beyond the ' + maxN + ' stocks you set');
            notes.push('Every sector with a buy call: the best stock in each of ' + got + ' sector' + (got === 1 ? '' : 's') + (bits.length ? ' (' + bits.join('; ') + ')' : ''));
        } else empty.forEach(function (s) { notes.push(s.n + ': no stock passed the rules for a ' + R.n.toLowerCase() + ' plan'); });
        return done();
    }
    /** The recommended stocks of one sector in the order the planner takes them, with why a stock is left out (for the sector preview). */
    function sectorStocks(cands, k, o) {
        var R = RISK[(o || {}).risk] || RISK.balanced, ex = {}, minConf = CONFN[R.minConf] || 0;
        ((o || {}).exclude || []).forEach(function (s) { ex[s] = 1; });
        return cands.filter(function (c) { return c.k === k; }).sort(function (a, b) { return (b.score || 0) - (a.score || 0); }).map(function (c) {
            var why = ex[c.sym] ? 'left out by you' : c.tone == null ? 'no call yet' : c.tone < 0 ? 'its call is ' + (c.tone < -1 ? 'Sell' : 'Reduce') : c.tone === 0 ? (c.score >= 55 ? 'Hold — used only when buy calls are few' : 'its call is Hold')
                : isNum(c.vol) && c.vol > R.maxVol ? 'swings too much for ' + R.n.toLowerCase() + ' risk' : (CONFN[c.conf] || 0) < minConf ? 'low confidence (earnings not read)' : '';
            return { sym: c.sym, n: c.n, score: c.score, tone: c.tone, conf: c.conf, ok: !why, why: why };
        });
    }
    function uniq(a) { var o = {}, out = []; a.forEach(function (x) { if (!o[x]) { o[x] = 1; out.push(x); } }); return out; }

    // ─────────────── how much in each ───────────────
    /** Weights onto: 0 ≤ w ≤ cap, each sector ≤ capS, total = `total` as far as the caps allow (the rest stays cash). */
    function project(w, cap, sec, capS, total) {
        var n = w.length, x = w.map(function (v) { return Math.max(0, isNum(v) ? v : 0); });
        for (var it = 0; it < 200; it++) {
            var i, s, sums = {};
            for (i = 0; i < n; i++) x[i] = Math.min(cap[i], x[i]);
            for (i = 0; i < n; i++) sums[sec[i]] = (sums[sec[i]] || 0) + x[i];
            for (i = 0; i < n; i++) if (sums[sec[i]] > capS + 1e-12) x[i] *= capS / sums[sec[i]];
            var tot = sum(x), d = total - tot;
            if (Math.abs(d) < 1e-10) break;
            if (d < 0) { for (i = 0; i < n; i++) x[i] *= total / tot; continue; }
            sums = {}; for (i = 0; i < n; i++) sums[sec[i]] = (sums[sec[i]] || 0) + x[i];
            var room = [], rs = 0;
            for (i = 0; i < n; i++) { var r = Math.min(cap[i] - x[i], capS - sums[sec[i]]); r = r > 1e-12 ? r : 0; room.push(r); rs += r; }
            if (rs < 1e-12) break;
            for (s = 0; s < n; s++) x[s] += Math.min(room[s], d * room[s] / rs);
        }
        return x;
    }
    /**
     * picks [{score, vol, mu, k}], cov [[...]], o {risk, cap, capS, cash} → {w [], cash, capped (bool), notes []}.
     * Score-tilted risk parity (score above 35 to the power gamma ÷ volatility to the power delta), then 250 projected
     * gradient steps of mean − λ/2 · variance, blended half-and-half, positions under 2 % dropped.
     */
    function allocate(picks, cov, o) {
        var R = RISK[o.risk] || RISK.balanced, n = picks.length, notes = [];
        if (!n) return { w: [], cash: 1, capped: false, notes: ['Nothing to invest in'] };
        var cashW = o.cash != null ? o.cash : R.cash, total = 1 - cashW;
        var secN = uniq(picks.map(function (p) { return p.k; })).length;
        var capV = o.cap || R.cap, capS = o.capS || R.capS;
        var sec = picks.map(function (p) { return p.k; }), cnt = {};
        sec.forEach(function (k) { cnt[k] = (cnt[k] || 0) + 1; });
        // too few stocks or sectors for the limits: raise them until everything but the cash can be invested
        function room() { var r = 0; Object.keys(cnt).forEach(function (k) { r += Math.min(capS, cnt[k] * capV); }); return r; }
        var c0 = capV, s0 = capS;
        for (var g0 = 0; g0 < 60 && room() < total - 1e-9; g0++) { capV = Math.min(1, capV * 1.08); capS = Math.min(1, Math.max(capS * 1.08, capV)); }
        if (capV > c0 + 1e-9) notes.push('With ' + n + ' stock' + (n === 1 ? '' : 's') + ' in ' + secN + ' sector' + (secN === 1 ? '' : 's') + ' one stock may hold up to ' + pct(capV, 0) + (capS > s0 + 1e-9 ? ' and one sector up to ' + pct(capS, 0) : '') + ' (raised from the limits)');
        else if (capS > s0 + 1e-9) notes.push('With ' + secN + ' sector' + (secN === 1 ? '' : 's') + ' one sector may hold up to ' + pct(capS, 0));
        var cap = picks.map(function () { return capV; });
        var base = picks.map(function (p) {
            var s = Math.max(5, (isNum(p.score) ? p.score : 50) - 35), v = Math.max(0.12, isNum(p.vol) ? p.vol : 0.3);
            return Math.pow(s, R.gamma) / Math.pow(v, R.delta);
        });
        var bs = sum(base); base = base.map(function (v) { return v / bs * total; });
        var h = project(base, cap, sec, capS, total);
        // mean–variance step: grad = mu − λ Σ w; step 1 / (λ · max row sum of |Σ|)
        var mu = picks.map(function (p) { return isNum(p.mu) ? p.mu : 0.1; }), lam = o.lambda || R.lambda, Lp = 0, i, j;
        for (i = 0; i < n; i++) { var rsum = 0; for (j = 0; j < n; j++) rsum += Math.abs(cov[i][j]); Lp = Math.max(Lp, rsum); }
        var eta = 1 / Math.max(1e-6, lam * Lp), x = h.slice();
        for (var it = 0; it < 250; it++) {
            var g = [];
            for (i = 0; i < n; i++) { var sw = 0; for (j = 0; j < n; j++) sw += cov[i][j] * x[j]; g.push(mu[i] - lam * sw); }
            for (i = 0; i < n; i++) x[i] += eta * g[i];
            x = project(x, cap, sec, capS, total);
        }
        var w = project(h.map(function (v, k) { return 0.5 * v + 0.5 * x[k]; }), cap, sec, capS, total);
        var small = w.map(function (v) { return v < 0.02; });
        if (small.some(Boolean) && small.filter(function (s) { return !s; }).length >= 2) {
            w = project(w.map(function (v, k) { return small[k] ? 0 : v; }), cap.map(function (c, k) { return small[k] ? 0 : c; }), sec, capS, total);
        }
        var inv = sum(w);
        if (inv < total - 0.005) notes.push(pct(total - inv, 0) + ' more stays in cash — the limits per stock and per sector do not allow more with these stocks');
        return { w: w.map(function (v) { return round(v, 6); }), cash: round(1 - inv, 6), capped: inv < total - 0.005, notes: notes, cap: capV, capS: capS };
    }
    // ─────────────── your own mix: set a share, the rest follows ───────────────
    /**
     * base [] (the planner's weights), locks {i: share} (the shares you set), total (the part in shares = 1 − cash) →
     * {w [], cash, notes [], scaled (your shares did not fit and were scaled down)}. The shares you set stay as they are;
     * every other stock shares what is left in the planner's proportions (equally when the planner gave them nothing).
     */
    function adjust(base, locks, total) {
        var n = base.length, w = new Array(n), L = 0, free = [], notes = [], i, scale = 1;
        locks = locks || {};
        for (i = 0; i < n; i++) { if (locks[i] != null && isNum(+locks[i])) L += Math.max(0, +locks[i]); else free.push(i); }
        if (L > total + 1e-9) { scale = total / L; notes.push('The shares you set add up to ' + pct(L, 1) + ' — more than the ' + pct(total, 0) + ' in shares, so they were scaled down to fit'); }
        for (i = 0; i < n; i++) if (locks[i] != null && isNum(+locks[i])) w[i] = Math.max(0, +locks[i]) * scale;
        var left = Math.max(0, total - L * scale), B = 0;
        free.forEach(function (k) { B += Math.max(0, base[k] || 0); });
        free.forEach(function (k) { w[k] = B > 1e-12 ? Math.max(0, base[k] || 0) / B * left : left / free.length; });
        if (!free.length && left > 0.0005) notes.push(pct(left, 1) + ' more stays in cash — every stock has a share you set');
        var inv = sum(w);
        return { w: w.map(function (v) { return round(v, 6); }), cash: round(1 - inv, 6), notes: notes, scaled: scale < 1 };
    }
    /** Set a whole sector's share: its stocks keep their proportions → locks {i: share} for adjust(). */
    function sectorLocks(w, sec, k, share) {
        var idx = [], S = 0, out = {};
        sec.forEach(function (s, i) { if (s === k) { idx.push(i); S += w[i] || 0; } });
        idx.forEach(function (i) { out[i] = S > 1e-12 ? (w[i] || 0) / S * share : share / idx.length; });
        return out;
    }
    /** Warnings for a mix you set: a stock or a sector above the risk level's limits, a lot in cash. */
    function mixNotes(w, sec, names, cap, capS, cash) {
        var out = [], by = {};
        w.forEach(function (v, i) { by[sec[i]] = (by[sec[i]] || 0) + v; if (v > cap + 0.0005) out.push(names[i] + ' holds ' + pct(v, 1) + ' — above the ' + pct(cap, 0) + ' a stock usually gets at this risk level'); });
        Object.keys(by).forEach(function (k) { if (by[k] > capS + 0.0005) out.push(k + ' holds ' + pct(by[k], 1) + ' — above the ' + pct(capS, 0) + ' a sector usually gets'); });
        if (cash > 0.3) out.push(pct(cash, 0) + ' in cash grows only at the cash rate — the goal needs the money in shares');
        return out;
    }

    // ─────────────── boosters: faster growth for the short term, bigger swings ───────────────
    /**
     * cands [{sym, n, k, sn, score, tone, conf, beta, vol, cagrHist, secScore, ret3 (move over 3 months)}], have {sym: 1} (already in the plan),
     * o {market, rf, portMu (the plan's expected growth), exclude [], n, minBeta (1.1)} → the accelerators, best first, at most 2 per sector:
     *   kind 'both'   — moves more than the market (beta ≥ minBeta) AND expected to grow faster than the plan;
     *   kind 'beta'   — high beta, expected growth close to the plan's (within 3 points): rises faster when the market rises;
     *   kind 'growth' — expected to grow faster than the plan, moving about with the market (beta ≥ 0.9).
     * Only buy calls (or a Hold with a score of 58+). [{…cand, mu, betaUsed, muParts, boost, kind, why []}]
     */
    function boosters(cands, have, o) {
        o = o || {};
        var ex = {}, out = [], per = {}, minB = o.minBeta || 1.1, pm = o.portMu;
        (o.exclude || []).forEach(function (s) { ex[s] = 1; });
        cands.forEach(function (c) {
            if (have[c.sym] || ex[c.sym] || c.tone == null || c.tone < 0 || (c.tone === 0 && !(c.score >= 58))) return;
            var e = expReturn(c, { market: o.market, rf: o.rf }), b = isNum(c.beta) ? c.beta : null;
            if (b == null) return;
            var hiB = b >= minB, fast = pm == null || e.mu >= pm + 0.005;
            var kind = hiB && fast ? 'both' : hiB && (pm == null || e.mu >= pm - 0.03) ? 'beta' : fast && b >= 0.9 ? 'growth' : null;
            if (!kind) return;
            var r3 = isNum(c.ret3) ? c.ret3 : null;
            var boost = e.mu * 100 + 10 * (b - 1) + 12 * clamp(r3 || 0, -0.3, 0.6) + ((c.score || 50) - 60) / 4 + (kind === 'both' ? 3 : 0);
            var why = [{ t: 'Beta ' + b.toFixed(2) + (b >= 1.05 ? ' — moves about ' + b.toFixed(1) + '× Nifty' : ' — moves with the market'), g: hiB ? 1 : 0 },
                { t: 'Expected about ' + pct(e.mu, 0) + ' a year' + (pm != null ? ' (the plan: ' + pct(pm, 0) + ')' : ''), g: fast ? 1 : 0 }];
            if (r3 != null) why.push({ t: (r3 >= 0 ? 'Up ' : 'Down ') + pct(Math.abs(r3), 0) + ' in 3 months', g: r3 > 0.05 ? 1 : r3 < -0.05 ? -1 : 0 });
            why.push({ t: (c.tone > 0 ? 'Buy' : 'Hold') + ' call, score ' + c.score + (c.conf ? ' (' + c.conf + ' confidence)' : ''), g: c.tone > 0 ? 1 : 0 });
            if (isNum(c.vol)) why.push({ t: 'Swings ' + pct(c.vol, 0) + ' a year', g: c.vol > 0.45 ? -1 : 0 });
            out.push(Object.assign({}, c, { mu: e.mu, betaUsed: e.beta, muParts: e.parts, boost: round(boost, 1), kind: kind, why: why }));
        });
        out.sort(function (a, b) { return b.boost - a.boost; });
        return out.filter(function (c) { per[c.k] = (per[c.k] || 0) + 1; return per[c.k] <= 2; }).slice(0, o.n || 8);
    }
    /** Which stock of the plan a booster could replace: the slowest expected grower in its sector, else in the whole plan. picks [{sym, k, mu}] → index or −1. */
    function swapFor(b, picks) {
        var best = -1, same = false;
        picks.forEach(function (p, i) {
            if (p.booster || p.sym === b.sym) return;
            var s = p.k === b.k;
            if (best < 0 || (s && !same) || (s === same && (p.mu || 0) < (picks[best].mu || 0))) { best = i; same = s; }
        });
        return best;
    }

    function portfolio(w, mu, cov, cash, cashRate) {
        var n = w.length, m = (cash || 0) * (cashRate != null ? cashRate : TAX.cashRate), v = 0, i, j;
        for (i = 0; i < n; i++) { m += w[i] * mu[i]; for (j = 0; j < n; j++) v += w[i] * w[j] * cov[i][j]; }
        return { mu: m, vol: Math.sqrt(Math.max(0, v)) };
    }

    // ─────────────── the simulation ───────────────
    function rng(seed) {
        var a = seed >>> 0;
        return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    }
    function hash(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
    /**
     * Monthly moves of every asset from its own history: every run of 21 trading days (overlapping starts), the log move
     * re-centred on the asset's expected growth (its history keeps the shape and the co-movement, not its trend).
     * lr [Float64Array] (equal length), mu [] → {S (starts), n, R Float64Array(S × n) simple monthly returns}.
     */
    function blocks(lr, mu, B) {
        B = B || 21;
        var n = lr.length, L = lr[0].length, S = L - B + 1;
        if (S < 12) throw new Error('Too little price history to simulate (' + L + ' days)');
        var R = new Float64Array(S * n);
        for (var i = 0; i < n; i++) {
            var pre = new Float64Array(L + 1); for (var t = 0; t < L; t++) pre[t + 1] = pre[t] + lr[i][t];
            var mb = 0, s; for (s = 0; s < S; s++) mb += pre[s + B] - pre[s];
            mb /= S;
            var target = Math.log(1 + mu[i]) / 12;
            for (s = 0; s < S; s++) R[s * n + i] = Math.exp(pre[s + B] - pre[s] - mb + target) - 1;
        }
        return { S: S, n: n, R: R, B: B };
    }
    /**
     * m {bl (blocks), w [], cash, cashRate, amount, monthly, target, months (your horizon), maxMonths, paths, seed, stay (0.75),
     *    shock {size −0.2, months 3, beta []}, tax {…}, afterTax (bool), hedge (ISHE.simHedge: Nifty puts / a spread / a collar each month)} →
     * {bands {p5,p25,p50,p75,p95} per month, invested [], hit [] (share of runs that reached the goal by month m), pHit (by the
     *  date), pAt (goal held at the date), medHit, holdFor(conf), pLoss, dd {med, p90}, atH {p5,p25,p50,p75,p95 value; profit…},
     *  cagr {p25, p50, p75}, mean, hedge {share of the months hedged, paid, got (₹ a run)} | null}.
     * A run "reaches the goal" in the first month its profit after selling costs (and tax when afterTax) is the target or more.
     */
    function simulate(m) {
        var bl = m.bl, n = bl.n, S = bl.S, R = bl.R, w = m.w, P = m.paths || 3000, H = Math.max(1, Math.round(m.months));
        var M = Math.min(240, Math.max(m.maxMonths || 0, H));
        var rand = rng(m.seed != null ? m.seed : 12345), stay = m.stay != null ? m.stay : 0.75;
        var cm = Math.pow(1 + (m.cashRate != null ? m.cashRate : TAX.cashRate), 1 / 12) - 1, cashW = m.cash || 0;
        var tax = m.tax || TAX, cost = tax.cost, monthly = m.monthly || 0;
        var vals = new Float64Array(P * (M + 1)), hitAt = new Int32Array(P), dd = new Float64Array(P);
        var shock = m.shock && m.shock.size ? m.shock : null, shk = [];
        if (shock) for (var a = 0; a < n; a++) shk.push(Math.exp(clamp(shock.beta && isNum(shock.beta[a]) ? shock.beta[a] : 1, 0.5, 1.6) * Math.log(1 + shock.size) / Math.max(1, shock.months || 3)));
        // a Nifty hedge (optional): each month, `ratio` of the value in 1-month Nifty puts `k` below (a spread to `k2`, a collar capping
        // the gain above `kc`), paying `prem` of the hedged amount; policy 'always', or 'trend' = only while the simulated Nifty is below its
        // 10-month average or 8 % under its high. The random draws are the same as without it, so the two runs are the same futures.
        var hg = m.hedge && m.hedge.bR && m.hedge.ratio > 0 ? m.hedge : null, hgOn = 0, hgAll = 0, hgPaid = 0, hgGot = 0;
        for (var p = 0; p < P; p++) {
            var V = m.amount * (1 - cost), inv = m.amount, s = Math.floor(rand() * S), peak = V, mdd = 0;
            var nI = 1, nPk = 1, ring = [], trendOn = false;
            vals[p * (M + 1)] = V; hitAt[p] = -1;
            for (var t = 1; t <= M; t++) {
                if (t > 1) s = rand() < stay ? (s + bl.B) % S : Math.floor(rand() * S);   // runs continue around the history (every start equally likely)
                var r = cashW * cm, base = s * n;
                if (shock && t <= (shock.months || 3)) { for (var i = 0; i < n; i++) r += w[i] * ((1 + R[base + i]) * shk[i] - 1); }
                else for (var k = 0; k < n; k++) r += w[k] * R[base + k];
                if (hg) {
                    var bm = hg.bR[s] * 1;
                    if (shock && t <= (shock.months || 3)) bm = (1 + bm) * Math.exp(Math.log(1 + shock.size) / Math.max(1, shock.months || 3)) - 1;
                    var on = hg.policy !== 'trend' || trendOn;
                    if (t <= H) hgAll++;
                    if (on) {
                        var pay = Math.max(0, -hg.k - bm) - (hg.k2 != null ? Math.max(0, -hg.k2 - bm) : 0) - (hg.kc != null ? Math.max(0, bm - hg.kc) : 0);
                        r += hg.ratio * (pay - hg.prem);
                        if (t <= H) { hgOn++; hgPaid += hg.ratio * hg.prem * V; hgGot += hg.ratio * pay * V; }
                    }
                    nI *= 1 + bm; if (nI > nPk) nPk = nI;
                    ring.push(nI); if (ring.length > 10) ring.shift();
                    var avg = 0; for (var g = 0; g < ring.length; g++) avg += ring[g];
                    trendOn = ring.length >= 3 && (nI < avg / ring.length || nI / nPk - 1 <= -0.08);
                }
                V = V * (1 + r) + monthly * (1 - cost); inv += monthly;
                vals[p * (M + 1) + t] = V;
                if (t <= H) { if (V > peak) peak = V; var d = V / peak - 1; if (d < mdd) mdd = d; }
                if (hitAt[p] < 0) {
                    var gain = V - inv, net = gain - V * cost - (m.afterTax ? taxOn(gain, V, t, tax).tax : 0);
                    if (net >= m.target) hitAt[p] = t;
                }
            }
            dd[p] = mdd;
        }
        var bands = { p5: [], p25: [], p50: [], p75: [], p95: [] }, invested = [], col = new Float64Array(P);
        for (var t2 = 0; t2 <= M; t2++) {
            for (var q = 0; q < P; q++) col[q] = vals[q * (M + 1) + t2];
            var srt = Array.prototype.slice.call(col).sort(function (x, y) { return x - y; });
            bands.p5.push(round(quant(srt, 0.05))); bands.p25.push(round(quant(srt, 0.25))); bands.p50.push(round(quant(srt, 0.5))); bands.p75.push(round(quant(srt, 0.75))); bands.p95.push(round(quant(srt, 0.95)));
            invested.push(m.amount + monthly * t2);
        }
        var hit = [], cnt = 0, hitList = [];
        for (var h = 0; h <= M; h++) hit.push(0);
        for (var p2 = 0; p2 < P; p2++) if (hitAt[p2] >= 0) { hit[hitAt[p2]]++; hitList.push(hitAt[p2]); }
        for (var h2 = 0; h2 <= M; h2++) { cnt += hit[h2]; hit[h2] = round(cnt / P, 4); }
        // at your date
        var vH = [], profit = [], held = 0, loss = 0, invH = m.amount + monthly * H;
        for (var p3 = 0; p3 < P; p3++) {
            var v3 = vals[p3 * (M + 1) + H], g3 = v3 - invH, net3 = g3 - v3 * cost - (m.afterTax ? taxOn(g3, v3, H, tax).tax : 0);
            vH.push(v3); profit.push(net3); if (net3 >= m.target) held++; if (v3 < invH) loss++;
        }
        vH.sort(function (x, y) { return x - y; }); profit.sort(function (x, y) { return x - y; });
        var dds = Array.prototype.slice.call(dd).sort(function (x, y) { return x - y; });
        var yrs = H / 12, cagr = function (v) { return monthly ? null : Math.pow(v / m.amount, 1 / yrs) - 1; };
        var meanV = 0; vH.forEach(function (v) { meanV += v; }); meanV /= P;
        function holdFor(conf) { for (var i = 1; i < hit.length; i++) if (hit[i] >= conf) return i; return null; }
        hitList.sort(function (x, y) { return x - y; });
        return {
            M: M, H: H, P: P, bands: bands, invested: invested, hit: hit, pHit: hit[H], pAt: held / P, pLoss: loss / P,
            medHit: holdFor(0.5), holdFor: holdFor, hitQ: hitList.length ? { p25: quant(hitList, 0.25), p50: quant(hitList, 0.5), p75: quant(hitList, 0.75), share: hitList.length / P } : null,
            dd: { med: quant(dds, 0.5), p10: quant(dds, 0.1) },
            atH: { p5: quant(vH, 0.05), p25: quant(vH, 0.25), p50: quant(vH, 0.5), p75: quant(vH, 0.75), p95: quant(vH, 0.95), invested: invH,
                profit: { p5: quant(profit, 0.05), p25: quant(profit, 0.25), p30: quant(profit, 0.3), p50: quant(profit, 0.5), p75: quant(profit, 0.75) } },
            cagr: { p25: cagr(quant(vH, 0.25)), p50: cagr(quant(vH, 0.5)), p75: cagr(quant(vH, 0.75)) }, mean: meanV,
            hedge: hg ? { share: hgAll ? hgOn / hgAll : 0, paid: hgPaid / P, got: hgGot / P } : null
        };
    }
    /**
     * Why the plan grows what it grows, a year: the stocks' expected growth split by where it comes from (expReturn's split) and
     * weighted by their shares, the cash, then what turns the average into the typical future — the swings (a volatile plan's typical
     * result lies below its average), the costs of buying and selling, and the rest (the order of the months, the top-ups) — up to the
     * simulated typical growth.
     * picks [{split}], w [], o {cash, cashRate, vol (a year), typical (the simulated typical growth a year), years, cost} →
     * {rows [{k, t, v}], mean, drag, costs, other, typical, shares}
     */
    function growthBridge(picks, w, o) {
        o = o || {};
        var add = { mkt: 0, tilt: 0, call: 0, sec: 0, hist: 0, clamp: 0 }, wS = 0, keys = Object.keys(add);
        picks.forEach(function (p, i) { var sp = p.split || {}, x = w[i] || 0; wS += x; keys.forEach(function (k) { add[k] += x * (isNum(sp[k]) ? sp[k] : 0); }); });
        var cr = o.cashRate != null ? o.cashRate : TAX.cashRate, cash = (o.cash || 0) * cr;
        var mean = add.mkt + add.tilt + add.call + add.sec + add.hist + add.clamp + cash;
        var vol = o.vol || 0, drag = (1 + mean) * Math.exp(-vol * vol / 2) - 1 - mean;
        var mktR = wS ? add.mkt / wS : 0;
        var rows = [{ k: 'mkt', t: 'The market view (' + pct(mktR, 0) + ' a year) on the ' + pct(wS, 0) + ' in shares', v: add.mkt },
            { k: 'tilt', t: add.tilt >= 0 ? 'Beta: these stocks move more than the market' : 'Beta: these stocks move less than the market', v: add.tilt },
            { k: 'call', t: 'Their buy / sell calls', v: add.call },
            { k: 'sec', t: 'Their sectors\' growth scores', v: add.sec }];
        if (Math.abs(add.hist) > 1e-6) rows.push({ k: 'hist', t: 'Their own last two years (20 % weight)', v: add.hist });
        if (Math.abs(add.clamp) > 1e-6) rows.push({ k: 'clamp', t: 'Each stock kept within −15 % … +35 %', v: add.clamp });
        rows.push({ k: 'cash', t: 'Cash at ' + pct(cr, 1) + ' on the ' + pct(o.cash || 0, 0) + ' kept aside', v: cash });
        var out = { rows: rows, mean: mean, drag: drag, shares: wS };
        if (isNum(o.typical)) {
            var costs = o.years ? -2 * (o.cost != null ? o.cost : TAX.cost) / o.years : 0;
            out.costs = costs; out.typical = o.typical; out.other = o.typical - mean - drag - costs;
        }
        return out;
    }
    var VERDICTS = [
        { min: 0.75, k: 'likely', n: 'Likely', tone: 2, t: 'most of the simulated futures reach your goal in time' },
        { min: 0.5, k: 'possible', n: 'Possible', tone: 1, t: 'more often than not the goal is reached in time' },
        { min: 0.25, k: 'stretch', n: 'A stretch', tone: -1, t: 'it needs better than typical markets' },
        { min: 0, k: 'unlikely', n: 'Unlikely', tone: -2, t: 'only the luckiest futures get there in time' }
    ];
    function verdict(p) { for (var i = 0; i < VERDICTS.length; i++) if (p >= VERDICTS[i].min) return VERDICTS[i]; return VERDICTS[VERDICTS.length - 1]; }

    // ─────────────── reality check: how often has Nifty done it? ───────────────
    /** Daily closes (days in days since 1970) → N-year growth a year for every start (5-day steps): {n, from, to, p10, p50, p90, share(rate)}. */
    function rollingCagr(days, c, years) {
        var out = [], span = Math.round(years * 365.25), j = 0;
        for (var i = 0; i < days.length; i += 5) {
            if (c[i] == null) continue;
            var want = days[i] + span;
            if (j < i) j = i;
            while (j < days.length && days[j] < want) j++;
            if (j >= days.length) break;
            if (c[j] != null) out.push(Math.pow(c[j] / c[i], 365.25 / (days[j] - days[i])) - 1);
        }
        var s = out.slice().sort(function (a, b) { return a - b; });
        return { n: s.length, p10: quant(s, 0.1), p50: quant(s, 0.5), p90: quant(s, 0.9), share: function (r) { if (!s.length) return null; var k = 0; s.forEach(function (v) { if (v >= r) k++; }); return k / s.length; } };
    }

    // ─────────────── what if … ───────────────
    /**
     * The variants worth trying around a plan: inp {amount, target, years, monthly, risk, market} + base result → [{k, label, inp}].
     * The page simulates each with fewer runs and shows the chance and how long.
     */
    function variants(inp, base) {
        var out = [], y = inp.years;
        function v(k, label, ch) { out.push({ k: k, label: label, inp: Object.assign({}, inp, ch) }); }
        v('y+1', 'Stay one year longer (' + months((y + 1) * 12) + ')', { years: y + 1 });
        if (y >= 2) v('y-1', 'One year less (' + months((y - 1) * 12) + ')', { years: y - 1 });
        var top = Math.max(1000, Math.round(inp.amount * 0.01 / 1000) * 1000);
        v('sip', 'Add ' + inr(top + (inp.monthly || 0)) + ' every month', { monthly: (inp.monthly || 0) + top });
        Object.keys(RISK).forEach(function (r) { if (r !== inp.risk) v('risk-' + r, RISK[r].n + ' risk', { risk: r }); });
        if (inp.market !== 'cautious') v('mkt-c', 'A weaker market (' + pct(MARKET.cautious.r, 0) + ' a year)', { market: 'cautious' });
        if (inp.market !== 'strong') v('mkt-s', 'A stronger market (' + pct(MARKET.strong.r, 0) + ' a year)', { market: 'strong' });
        v('shock', 'The market falls 20 % in the first 3 months', { shock: true });
        if (base && base.atH && base.atH.profit && base.atH.profit.p30 > 0 && base.pAt < 0.7) {
            var t70 = Math.floor(base.atH.profit.p30 / 10000) * 10000;
            if (t70 > 0 && t70 < inp.target) v('t70', 'Aim for ' + inr(t70) + ' profit instead (about 70 % likely by then)', { target: t70 });
        }
        if (base && base.atH && !inp.monthly) {
            var g = base.atH.p30 != null ? base.atH.p30 : base.atH.p25;
            var growth = g / inp.amount - 1;
            if (growth > 0.02 && base.pAt < 0.7) {
                var need = Math.ceil(inp.target / growth / 10000) * 10000;
                if (need > inp.amount) v('amt', 'Invest ' + inr(need) + ' instead (the same profit is then more likely)', { amount: need });
            }
        }
        return out;
    }

    // ─────────────── buying and selling ───────────────
    /** Orders: weights × amount at today's prices; whole shares; what is left stays in cash. */
    function orders(amount, picks, w) {
        var used = 0, rows = picks.map(function (p, i) {
            var amt = amount * w[i], px = p.price || 0, qty = px > 0 ? Math.floor(amt / px) : 0;
            used += qty * px;
            return { sym: p.sym, n: p.n, k: p.k, w: w[i], amt: amt, price: px, qty: qty, value: qty * px };
        }).filter(function (r) { return r.w > 0; });
        return { rows: rows, invested: used, cash: amount - used };
    }
    /** When to buy: all now, in 3 steps (40 / 30 / 30 % over six weeks), or on pullbacks (stretched stocks wait for their entry). */
    function buySchedule(mode, startDay) {
        if (mode === 'steps') return [{ d: startDay, share: 0.4, t: 'Now' }, { d: startDay + 21, share: 0.3, t: 'In 3 weeks' }, { d: startDay + 42, share: 0.3, t: 'In 6 weeks' }];
        return [{ d: startDay, share: 1, t: 'Now' }];
    }
    /**
     * Exit levels of one holding: h {price, plan {entry, stop, target}, vol}, rate (what the goal needs a year), years →
     * {stop, target, goalPrice (the price that meets the goal on its own), trail (trailing-stop %)}.
     */
    function exitFor(h, rate, years, risk) {
        var R = RISK[risk] || RISK.balanced, p = h.price, pl = h.plan || {};
        var trail = clamp((isNum(h.vol) ? h.vol : 0.3) * (R.k === 'careful' ? 0.45 : R.k === 'bold' ? 0.75 : 0.6), 0.08, 0.3);
        var stop = isNum(pl.stop) && pl.stop < p ? pl.stop : p * (1 - Math.max(0.08, trail));
        return { stop: stop, target: isNum(pl.target) && pl.target > p ? pl.target : null, goalPrice: rate != null ? p * Math.pow(1 + rate, years) : null, trail: trail, entry: isNum(pl.entry) && pl.entry < p ? pl.entry : null };
    }

    // ─────────────── the trade book: paper trading and real trades ───────────────
    /** India's financial year (April–March) of a day number: the calendar year it starts in. */
    function fyOf(day) { var d = new Date(day * 86400000), y = d.getUTCFullYear(); return d.getUTCMonth() >= 3 ? y : y - 1; }
    /**
     * trades [{day, side DEPOSIT|WITHDRAW|BUY|SELL, sym, n, k, qty, price, cost, amount, why}] (in the order they were made) →
     * {pos {sym: {qty, cost (what the shares held cost), avg, lots [{qty, price, day}], first}}, cash, deposits, realized, costs, tax (estimated),
     *  fy {year: {st, lt}}, nBuy, nSell, start, lastRebal, topups}. A sale uses the oldest shares first (FIFO); held 365 days or more = long-term.
     * Tax per financial year: short-term losses offset long-term gains, the long-term exemption once a year (an estimate, not a tax return).
     */
    function book(trades, t) {
        t = t || TAX;
        var pos = {}, cash = 0, deposits = 0, realized = 0, costs = 0, fy = {}, nBuy = 0, nSell = 0, start = null, lastRebal = null, topups = 0;
        var hedges = {}, hOrder = [], hedgePL = 0, fyH = {};
        (trades || []).forEach(function (x) {
            if (start == null || x.day < start) start = x.day;
            if (x.side === 'DEPOSIT' || x.side === 'WITHDRAW') {
                var a = x.side === 'DEPOSIT' ? x.amount : -x.amount;
                cash += a; deposits += a; if (x.why === 'Top-up') topups++;
                return;
            }
            // a Nifty hedge: its premium (+ paid, − received) leaves the cash when it is opened, what it is worth comes back when it is closed
            if (x.side === 'HEDGE_OPEN') {
                var hc = x.cost || 0; cash -= (x.paid || 0) + hc; costs += hc;
                hedges[x.hid] = { hid: x.hid, open: x, close: null }; hOrder.push(x.hid);
                return;
            }
            if (x.side === 'HEDGE_CLOSE') {
                var h = hedges[x.hid]; if (!h || h.close) return;
                var cc = x.cost || 0; cash += (x.value || 0) - cc; costs += cc;
                var pl = (x.value || 0) - (h.open.paid || 0) - (h.open.cost || 0) - cc;
                h.close = x; h.pl = pl; hedgePL += pl; fyH[fyOf(x.day)] = (fyH[fyOf(x.day)] || 0) + pl;
                return;
            }
            if (x.why === 'Rebalance' && (lastRebal == null || x.day > lastRebal)) lastRebal = x.day;
            var p = pos[x.sym] || (pos[x.sym] = { sym: x.sym, n: x.n || x.sym, k: x.k, qty: 0, cost: 0, lots: [], first: x.day });
            var c = isNum(x.cost) ? x.cost : x.qty * x.price * t.cost;
            costs += c;
            if (x.side === 'BUY') { cash -= x.qty * x.price + c; p.qty += x.qty; p.cost += x.qty * x.price; p.lots.push({ qty: x.qty, price: x.price, day: x.day }); nBuy++; }
            else if (x.side === 'SELL') {
                var q = Math.min(x.qty, p.qty), left = q;
                cash += q * x.price - c; p.qty -= q; nSell++;
                while (left > 0 && p.lots.length) {
                    var lot = p.lots[0], take = Math.min(lot.qty, left), gain = take * (x.price - lot.price), f = fy[fyOf(x.day)] || (fy[fyOf(x.day)] = { st: 0, lt: 0 });
                    f[x.day - lot.day >= 365 ? 'lt' : 'st'] += gain; realized += gain; p.cost -= take * lot.price; lot.qty -= take; left -= take;
                    if (lot.qty <= 0) p.lots.shift();
                }
            }
        });
        var tax = 0, hedgeTax = 0, fo = t.fo != null ? t.fo : TAX.fo;
        Object.keys(fy).forEach(function (y) { var st = fy[y].st, lt = fy[y].lt; if (st < 0) { lt += st; st = 0; } tax += st * t.stcg + Math.max(0, lt - t.exempt) * t.ltcg; });
        // a hedge's profit is futures & options income: taxed at your slab rate (`fo`), a year's losses only against that year's hedge profits here
        Object.keys(fyH).forEach(function (y) { hedgeTax += Math.max(0, fyH[y]) * fo; });
        Object.keys(pos).forEach(function (s) { var p = pos[s]; p.avg = p.qty > 0 ? p.cost / p.qty : 0; });
        var hl = hOrder.map(function (id) { return hedges[id]; });
        return { pos: pos, cash: cash, deposits: deposits, realized: realized, costs: costs, tax: tax + hedgeTax, stockTax: tax, fy: fy, nBuy: nBuy, nSell: nSell, start: start, lastRebal: lastRebal, topups: topups,
            hedges: hl, openHedges: hl.filter(function (h) { return !h.close; }), hedgePL: hedgePL, hedgeTax: hedgeTax, fyHedge: fyH };
    }
    /** What the book is worth at `prices` {sym: price} (a stock without a price counts at what it cost) + `hedges` (what the open hedges are worth now). */
    function bookValue(b, prices, hedges) {
        var v = b.cash + (isNum(hedges) ? hedges : 0);
        Object.keys(b.pos).forEach(function (s) { var p = b.pos[s]; if (p.qty > 0) v += p.qty * (isNum(prices[s]) ? prices[s] : p.avg); });
        return v;
    }
    /**
     * The money in and the buys of a plan (or a top-up): amount, rows [{sym, n, k, qty, price}], day → trades [DEPOSIT, BUY …]. Costs are paid
     * from the cash; when the whole shares and their costs would need more than the money, the largest position gives up a share at a time.
     */
    function buyTrades(amount, rows, day, t, why) {
        t = t || TAX;
        var r = rows.filter(function (x) { return x.qty > 0 && x.price > 0; }).map(function (x) { return Object.assign({}, x); });
        function need() { var s = 0; r.forEach(function (x) { s += x.qty * x.price * (1 + t.cost); }); return s; }
        for (var g = 0; g < 20000 && amount > 0 && need() > amount + 1e-6; g++) {
            var big = r.slice().sort(function (a, b) { return b.qty * b.price - a.qty * a.price; })[0];
            if (!big || big.qty <= 0) break;
            big.qty--;
        }
        var out = amount > 0 ? [{ day: day, side: 'DEPOSIT', amount: amount, why: why === 'Top-up' ? 'Top-up' : 'Start' }] : [];
        r.forEach(function (x) { if (x.qty > 0) out.push({ day: day, side: 'BUY', sym: x.sym, n: x.n, k: x.k, qty: x.qty, price: x.price, cost: round(x.qty * x.price * t.cost, 2), why: why || 'Plan buy' }); });
        return out;
    }
    /** How far the holdings are from `target` {sym: share} (the rest is meant to be cash): {value, max (largest gap, cash included), rows [{sym, now, target, drift}], cash {now, target}}. */
    function drift(b, prices, target) {
        var V = bookValue(b, prices), rows = [], seen = {}, mx = 0, st = 0;
        Object.keys(target || {}).forEach(function (s) { st += target[s] || 0; });
        Object.keys(b.pos).concat(Object.keys(target || {})).forEach(function (s) {
            if (seen[s]) return; seen[s] = 1;
            var p = b.pos[s], q = p ? p.qty : 0, px = isNum(prices[s]) ? prices[s] : p ? p.avg : 0, tg = (target || {})[s] || 0;
            if (!q && !tg) return;
            var now = V > 0 ? q * px / V : 0;
            rows.push({ sym: s, now: now, target: tg, drift: now - tg });
            mx = Math.max(mx, Math.abs(now - tg));
        });
        var cash = { now: V > 0 ? b.cash / V : 0, target: Math.max(0, 1 - st) };
        mx = Math.max(mx, Math.abs(cash.now - cash.target));
        return { value: V, max: mx, rows: rows, cash: cash };
    }
    /**
     * Trades that bring the holdings back to `target` {sym: share} (the rest is cash) at `prices` {sym: price}. o {threshold (only stocks more than
     * this far off — 0.02 = 2 points; a stock leaving or joining always trades), day, t, meta {sym: {n, k}}, why} →
     * {rows [{sym, n, k, qty, price, now, target, drift, side, tq (shares), value, after, note}], trades [], value, driftMax, turnover, costs, taxEst, cashAfter}.
     * Sales first (they pay for the buys), the most under-weight stock is bought first, whole shares, the cash never below zero.
     */
    function rebalance(trades, prices, target, o) {
        o = o || {};
        var t = o.t || TAX, th = o.threshold != null ? o.threshold : 0.02, meta = o.meta || {}, why = o.why || 'Rebalance';
        var b = book(trades, t), dr = drift(b, prices, target), V = dr.value;
        var rows = dr.rows.map(function (d) {
            var s = d.sym, p = b.pos[s] || { qty: 0 }, px = prices[s], m = meta[s] || {};
            var r = { sym: s, n: m.n || p.n || s, k: m.k || p.k, qty: p.qty || 0, price: px, now: d.now, target: d.target, drift: d.drift, side: '', tq: 0, value: 0 };
            if (!isNum(px) || px <= 0) { r.note = 'no price today — left as it is'; return r; }
            if (!(Math.abs(d.drift) > th || (d.target === 0 && r.qty > 0) || (r.qty === 0 && d.target > 0))) return r;
            var want = d.target > 0 ? Math.floor(d.target * V / px) : 0;
            if (want < r.qty) { r.side = 'SELL'; r.tq = r.qty - want; } else if (want > r.qty) { r.side = 'BUY'; r.tq = want - r.qty; }
            return r;
        });
        var out = [], cash = b.cash, costs = 0, turnover = 0;
        rows.filter(function (r) { return r.side === 'SELL'; }).forEach(function (r) {
            var c = round(r.tq * r.price * t.cost, 2); cash += r.tq * r.price - c; costs += c; r.value = r.tq * r.price; turnover += r.value;
            out.push({ day: o.day, side: 'SELL', sym: r.sym, n: r.n, k: r.k, qty: r.tq, price: r.price, cost: c, why: why });
        });
        // more cash than the mix wants (sales, top-ups, a stock taken out): it goes to the stocks below their share, even within the threshold
        if (cash - dr.cash.target * V > th * V) rows.forEach(function (r) {
            if (r.side || !isNum(r.price) || !(r.price > 0) || !(r.target > 0)) return;
            var want = Math.floor(r.target * V / r.price);
            if (want > r.qty) { r.side = 'BUY'; r.tq = want - r.qty; r.note = 'from the extra cash'; }
        });
        rows.filter(function (r) { return r.side === 'BUY'; }).sort(function (a, b) { return a.drift - b.drift; }).forEach(function (r) {
            var max = Math.floor(Math.max(0, cash) / (r.price * (1 + t.cost)));
            if (r.tq > max) { r.tq = max; r.note = 'fewer — the cash ran out'; }
            if (r.tq <= 0) { r.side = ''; r.tq = 0; return; }
            cash -= r.tq * r.price * (1 + t.cost);
        });
        // whole shares leave cash over: when trading anyway, spend it a share at a time on the stock furthest below its share
        var cashT = dr.cash.target * V;
        if (rows.some(function (r) { return r.side; })) {
            for (var g = 0; g < 2000; g++) {
                var best = null, bg = 0;
                rows.forEach(function (r) {
                    if (r.side === 'SELL' || !isNum(r.price) || !(r.price > 0) || !(r.target > 0)) return;
                    var held = r.qty + (r.side === 'BUY' ? r.tq : 0), gap = r.target * V - held * r.price, need = r.price * (1 + t.cost);
                    if (gap > r.price / 2 && cash - need >= Math.max(0, cashT - need / 2) && gap > bg) { best = r; bg = gap; }
                });
                if (!best) break;
                if (!best.side) { best.side = 'BUY'; best.note = 'from the cash left over'; }
                best.tq++; cash -= best.price * (1 + t.cost);
            }
        }
        rows.filter(function (r) { return r.side === 'BUY'; }).sort(function (a, b) { return a.drift - b.drift; }).forEach(function (r) {
            var c = round(r.tq * r.price * t.cost, 2); costs += c; r.value = r.tq * r.price; turnover += r.value;
            out.push({ day: o.day, side: 'BUY', sym: r.sym, n: r.n, k: r.k, qty: r.tq, price: r.price, cost: c, why: why });
        });
        cash = b.cash; out.forEach(function (x) { cash += x.side === 'SELL' ? x.qty * x.price - x.cost : -(x.qty * x.price + x.cost); });
        var after = book(trades.concat(out), t), V2 = bookValue(after, prices);
        rows.forEach(function (r) { var p = after.pos[r.sym]; r.after = V2 > 0 && isNum(r.price) ? (p ? p.qty : 0) * r.price / V2 : r.now; });
        rows.sort(function (a, b) { return (b.side ? 1 : 0) - (a.side ? 1 : 0) || Math.abs(b.drift) - Math.abs(a.drift); });
        return { rows: rows, trades: out, value: V, driftMax: dr.max, turnover: turnover, costs: costs, taxEst: Math.max(0, after.tax - b.tax), cashAfter: cash };
    }
    /**
     * The book's value on every day from its first trade, against the same money put in Nifty on the same days: trades on their day, closes carried
     * forward. days [], priceAt(sym, i) → close or null, benchAt(i) → Nifty or null, hedgeAt(open hedge trade, i) → what an open hedge is worth that day
     * (else what it cost) → [{i, day, v (null until every stock has a price), nifty, dep}].
     */
    function replay(trades, days, priceAt, benchAt, hedgeAt) {
        var tr = (trades || []).map(function (x, k) { return { x: x, k: k }; }).sort(function (a, b) { return a.x.day - b.x.day || a.k - b.k; }).map(function (y) { return y.x; });
        var k = 0, qty = {}, cash = 0, dep = 0, units = 0, last = {}, lastB = null, out = [], started = false, openH = {};
        for (var i = 0; i < days.length; i++) {
            var d = days[i], bp = benchAt ? benchAt(i) : null;
            if (bp != null) lastB = bp;
            while (k < tr.length && tr[k].day <= d) {
                var x = tr[k++]; started = true;
                if (x.side === 'DEPOSIT') { cash += x.amount; dep += x.amount; if (lastB) units += x.amount / lastB; }
                else if (x.side === 'WITHDRAW') { cash -= x.amount; dep -= x.amount; if (lastB) units = Math.max(0, units - x.amount / lastB); }
                else if (x.side === 'BUY') { cash -= x.qty * x.price + (x.cost || 0); qty[x.sym] = (qty[x.sym] || 0) + x.qty; }
                else if (x.side === 'SELL') { cash += x.qty * x.price - (x.cost || 0); qty[x.sym] = (qty[x.sym] || 0) - x.qty; }
                else if (x.side === 'HEDGE_OPEN') { cash -= (x.paid || 0) + (x.cost || 0); openH[x.hid] = x; }
                else if (x.side === 'HEDGE_CLOSE' && openH[x.hid]) { cash += (x.value || 0) - (x.cost || 0); delete openH[x.hid]; }
            }
            if (!started) continue;
            var v = cash, ok = true;
            Object.keys(openH).forEach(function (id) { var hv = hedgeAt ? hedgeAt(openH[id], i) : null; v += isNum(hv) ? hv : (openH[id].paid || 0); });
            Object.keys(qty).forEach(function (s) {
                if (!(qty[s] > 0)) return;
                var c = priceAt(s, i);
                if (c != null) last[s] = c;
                if (last[s] == null) { ok = false; return; }
                v += qty[s] * last[s];
            });
            out.push({ i: i, day: d, v: ok ? v : null, nifty: lastB != null ? units * lastB : null, dep: dep });
        }
        return out;
    }

    // ─────────────── backtest: had you bought the plan on a past day ───────────────
    var DAYMS_ = 86400000;
    function dayText(d) { return new Date(d * DAYMS_).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); }
    /** A day number + m calendar months (the last day of a shorter month when the day does not exist in it). */
    function addMonths(day, m) {
        var d = new Date(day * DAYMS_), y = d.getUTCFullYear(), mo = d.getUTCMonth() + m, dom = d.getUTCDate();
        y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12;
        var last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
        return Math.floor(Date.UTC(y, mo, Math.min(dom, last)) / DAYMS_) + (day - Math.floor(day));
    }
    /** The first index from `from` whose day is on or after `day` (−1 when none up to `end`). */
    function idxOnOrAfter(days, day, from, end) { for (var i = from; i <= end; i++) if (days[i] >= day) return i; return -1; }
    /** The money-weighted return a year (XIRR) of flows [{day, amount}] — money in < 0, the value at the end > 0; null when it cannot be solved. */
    function xirr(flows) {
        var f = (flows || []).filter(function (x) { return isNum(x.amount) && x.amount !== 0 && isNum(x.day); });
        if (f.length < 2 || !f.some(function (x) { return x.amount > 0; }) || !f.some(function (x) { return x.amount < 0; })) return null;
        var d0 = Math.min.apply(null, f.map(function (x) { return x.day; }));
        if (Math.max.apply(null, f.map(function (x) { return x.day; })) - d0 < 1) return null;
        function npv(r) { var s = 0; f.forEach(function (x) { s += x.amount / Math.pow(1 + r, (x.day - d0) / 365); }); return s; }
        var lo = -0.9999, hi = 1, flo = npv(lo), fhi = npv(hi);
        for (var g = 0; g < 40 && flo * fhi > 0; g++) { hi *= 2; fhi = npv(hi); }
        if (!(flo * fhi <= 0)) return null;
        for (var k = 0; k < 200 && hi - lo > 1e-10; k++) {
            var mid = (lo + hi) / 2, fm = npv(mid);
            if (flo * fm <= 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
        }
        return (lo + hi) / 2;
    }
    /** Closes carried forward over the days a stock did not trade (none before its first close). */
    function ffill(a) { var out = new Array(a.length), last = null; for (var i = 0; i < a.length; i++) { if (isNum(a[i]) && a[i] > 0) last = a[i]; out[i] = last; } return out; }
    /** Growth index of a value path with money added on the way (time-weighted): its deepest fall from a high. */
    function twrDD(path) {
        var idx = 1, peak = 1, dd = 0, prev = null;
        path.forEach(function (x) {
            if (prev && prev.v > 0) { var base = prev.v + (x.dep - prev.dep); if (base > 0) idx *= x.v / base; }
            prev = x; if (idx > peak) peak = idx; dd = Math.min(dd, idx / peak - 1);
        });
        return dd;
    }
    var BT_WHY = { once: 'Bought once', monthly: 'Monthly buy', dips: 'Bought more on a dip', first: 'First buy', rest: 'The rest put in', topup: 'Top-up', listed: 'Bought when it listed' };
    /**
     * Had you bought the plan's mix on a past day — and what it is worth at the end. o {days [], px {sym: [] closes aligned to days, null before it
     * trades}, bench [] (Nifty, aligned), w {sym: share} (the rest stays cash), amount, monthly (a top-up each month, bought in the mix), start
     * (index), end (index, the last by default), how once | monthly | dips, n (monthly: how many monthly buys, 0 = every month to the end),
     * dip (dips: buy more when a stock closes this far below the price of its last buy, 0.1), first (dips: the share bought at the start, 0.5), more
     * (dips: at most this many more buys a stock, 3), rest (dips: after this many months the money not used is put in, 0 = never),
     * t {cost, cashRate, stcg, ltcg, exempt}, meta {sym: {n, k}}} →
     * {how, trades, path [{i, day, v, dep, nifty, once}], value, deposits, gain, ret, xirr, maxDD, worst {day, gain}, best {day, gain},
     *  nifty {value, gain, ret, xirr, maxDD} (each buy's money put in Nifty the same day), niftyOnce {value, gain, ret, xirr} (all the money in
     *  Nifty the day it came in), costs, cash, unused (money never put in), afterTax {tax, sellCosts, value}, buys, stocks [{sym, n, k, buys, qty,
     *  avg, cost, first {day, price}, last {day, price}, now, value, gain, ret, firstRet, avgCut}], done {k, of} (monthly), dipBuys, restAt (the day the
     *  rest went in), waiting (dips: the rest not in yet), leftover (cash whole shares left over), notes []}.
     * Whole shares bought at the day's close, costs on every buy, the money still waiting earns the cash rate.
     */
    function backtest(o) {
        var t = o.t || TAX, days = o.days, N = days.length, s0 = Math.max(0, o.start | 0), e = o.end == null ? N - 1 : Math.min(N - 1, o.end), how = o.how || 'once';
        var meta = o.meta || {}, syms = Object.keys(o.w || {}).filter(function (s) { return o.w[s] > 0 && o.px[s]; });
        var px = {}; syms.forEach(function (s) { px[s] = o.px[s]; });
        var B = ffill(o.bench || []), cashRate = isNum(t.cashRate) ? t.cashRate : TAX.cashRate, cr = isNum(t.cost) ? t.cost : TAX.cost;
        var trades = [], flows = [], cash = 0, dep = 0, units = 0, unitsOnce = 0, qty = {}, paid = {}, nb = {}, first = {}, lastBuy = {}, last = {}, pend = {}, due = {}, costs = 0, path = [];
        var reserve = {}, tranche = {}, left = {}, notes = [], restDone = false, waited = {};
        syms.forEach(function (s) { qty[s] = 0; paid[s] = 0; nb[s] = 0; pend[s] = 0; });
        if (!(s0 <= e) || !syms.length && !(o.amount > 0)) return null;
        // the days money comes in and the monthly buys
        var nMon = 0; while (addMonths(days[s0], nMon + 1) <= days[e]) nMon++;
        var topIdx = {}; if (o.monthly > 0) for (var m = 1; m <= nMon; m++) { var ti = idxOnOrAfter(days, addMonths(days[s0], m), s0, e); if (ti >= 0) topIdx[ti] = (topIdx[ti] || 0) + 1; }
        var nInst = how === 'monthly' ? (o.n > 0 ? o.n : nMon + 1) : 0, inst = nInst ? o.amount / nInst : 0, instIdx = {}, instDone = 0;
        for (var k = 0; k < nInst; k++) { var ii = idxOnOrAfter(days, addMonths(days[s0], k), s0, e); if (ii >= 0) instIdx[ii] = (instIdx[ii] || 0) + 1; }
        var dip = isNum(o.dip) ? o.dip : 0.1, firstShare = isNum(o.first) ? clamp(o.first, 0.05, 1) : 0.5, more = o.more > 0 ? o.more | 0 : 3, restDay = o.rest > 0 ? addMonths(days[s0], o.rest) : null;
        function deposit(i, a, why) {
            cash += a; dep += a; flows.push({ day: days[i], amount: -a });
            if (B[i] > 0) unitsOnce += a / B[i];
            trades.push({ day: days[i], side: 'DEPOSIT', amount: a, why: why });
        }
        // money set aside for a stock is bought on the day it is set aside (or its first day with a price); what whole shares leave over waits for the next buy
        function inMix(a) { syms.forEach(function (s) { pend[s] += a * o.w[s]; due[s] = true; }); }
        function buy(i, s, why) {
            var p = px[s][i];
            if (!due[s] || !(isNum(p) && p > 0)) return;
            due[s] = false;
            if (pend[s] <= 0) return;
            var q = Math.floor(pend[s] / (p * (1 + cr)));
            if (q < 1) return;
            var c = round(q * p * cr, 2), out = q * p + c;
            cash -= out; pend[s] -= out; costs += c; qty[s] += q; paid[s] += q * p; nb[s]++;
            if (!first[s]) { first[s] = { day: days[i], price: p }; if (i > s0 && why !== BT_WHY.dips) waited[s] = days[i]; }
            lastBuy[s] = { day: days[i], price: p };
            if (B[i] > 0) units += out / B[i];
            trades.push({ day: days[i], side: 'BUY', sym: s, n: (meta[s] || {}).n || s, k: (meta[s] || {}).k, qty: q, price: p, cost: c, why: why });
        }
        for (var i = s0; i <= e; i++) {
            if (i > s0 && cash > 0) cash *= Math.pow(1 + cashRate, (days[i] - days[i - 1]) / 365);
            syms.forEach(function (s) { var p = px[s][i]; if (isNum(p) && p > 0) last[s] = p; });
            var why = BT_WHY.once;
            if (i === s0) {
                deposit(i, o.amount, 'Start');
                if (how === 'once') inMix(o.amount);
                else if (how === 'dips') syms.forEach(function (s) {
                    var a = o.amount * o.w[s]; pend[s] += a * firstShare; due[s] = true; reserve[s] = a * (1 - firstShare); tranche[s] = reserve[s] / more; left[s] = more;
                });
                why = how === 'dips' ? BT_WHY.first : how === 'monthly' ? BT_WHY.monthly : BT_WHY.once;
            }
            if (topIdx[i]) { var ta = o.monthly * topIdx[i]; deposit(i, ta, 'Top-up'); inMix(ta); if (i !== s0) why = BT_WHY.topup; }
            if (instIdx[i]) { inMix(inst * instIdx[i]); instDone += instIdx[i]; why = BT_WHY.monthly; }
            if (how === 'dips' && i > s0) {
                if (restDay != null && !restDone && days[i] >= restDay) {
                    restDone = true; var any = false;
                    syms.forEach(function (s) { if (reserve[s] > 0) { pend[s] += reserve[s]; reserve[s] = 0; due[s] = true; any = true; } });
                    if (any) why = BT_WHY.rest;
                }
                syms.forEach(function (s) {
                    if (!(reserve[s] > 0) || !(left[s] > 0) || !(qty[s] > 0) || !isNum(px[s][i])) return;
                    if (px[s][i] <= lastBuy[s].price * (1 - dip)) {   // another `dip` below the last buy — not again at the same level
                        var a = Math.min(reserve[s], tranche[s]); pend[s] += a; reserve[s] -= a; left[s]--; due[s] = true;
                        var before = nb[s]; buy(i, s, BT_WHY.dips);
                        if (nb[s] === before) { pend[s] -= a; reserve[s] += a; left[s]++; }   // not even one share — keep the money for the next dip
                    }
                });
            }
            syms.forEach(function (s) { buy(i, s, !first[s] && i !== s0 && how !== 'monthly' ? BT_WHY.listed : why); });
            var v = cash; syms.forEach(function (s) { if (qty[s] > 0) v += qty[s] * last[s]; });
            path.push({ i: i, day: days[i], v: v, dep: dep, nifty: cash + units * (B[i] || 0), once: unitsOnce * (B[i] || 0) });
        }
        var end = path[path.length - 1], value = end.v, gain = value - dep, endDay = days[e];
        var worst = null, best = null;
        path.forEach(function (x) { var g = x.v - x.dep; if (!worst || g < worst.gain) worst = { day: x.day, gain: g }; if (!best || g > best.gain) best = { day: x.day, gain: g }; });
        function irr(v) { return xirr(flows.concat([{ day: endDay, amount: v }])); }
        var sells = [], sellCosts = 0;
        syms.forEach(function (s) { if (qty[s] > 0) { var c = round(qty[s] * last[s] * cr, 2); sellCosts += c; sells.push({ day: endDay, side: 'SELL', sym: s, qty: qty[s], price: last[s], cost: c }); } });
        var tb = book(trades.concat(sells), t), unused = 0;
        syms.forEach(function (s) { unused += (reserve[s] || 0); });
        var stocks = syms.map(function (s) {
            var q = qty[s], avg = q > 0 ? paid[s] / q : null, now = last[s] != null ? last[s] : null, m = meta[s] || {};
            return { sym: s, n: m.n || s, k: m.k, w: o.w[s], buys: nb[s], qty: q, avg: avg, cost: paid[s], first: first[s] || null, last: lastBuy[s] || null, now: now,
                value: q > 0 && now != null ? q * now : 0, gain: q > 0 && now != null ? q * (now - avg) : 0, ret: q > 0 && now != null ? now / avg - 1 : null,
                firstRet: first[s] && now != null ? now / first[s].price - 1 : null, avgCut: first[s] && avg ? avg / first[s].price - 1 : null, waited: waited[s] || null };
        });
        syms.forEach(function (s) { if (!first[s]) notes.push(((meta[s] || {}).n || s) + ' had no price in this window — its money stayed in cash'); else if (waited[s] && how === 'once') notes.push(((meta[s] || {}).n || s) + ' first traded on ' + dayText(waited[s]) + ' — its money waited in cash until then'); });
        if (how === 'monthly' && instDone < nInst) notes.push(instDone + ' of the ' + nInst + ' monthly buys fall in this window — the rest of the money is still in cash');
        var waiting = how === 'dips' && unused > 1 && restDay != null && restDay > endDay, restAt = null, leftover = 0;
        trades.forEach(function (x) { if (x.why === BT_WHY.rest && restAt == null) restAt = x.day; });
        syms.forEach(function (s) { if (pend[s] > 0) leftover += pend[s]; });
        if (how === 'dips' && unused > 1) notes.push(waiting ? inr(unused) + ' is still waiting in cash for a ' + pct(dip, 0) + ' fall below the last buy — what is left goes in on ' + dayText(restDay)
            : inr(unused) + ' was never used — no stock fell ' + pct(dip, 0) + ' below its last buy often enough');
        if (leftover > dep * 0.02) notes.push(inr(leftover) + ' waited in cash because whole shares did not fit the smaller buys — fewer stocks or bigger buys would use it');
        return {
            how: how, start: days[s0], end: endDay, trades: trades, path: path, value: value, deposits: dep, gain: gain, ret: dep > 0 ? gain / dep : null, xirr: irr(value),
            maxDD: twrDD(path), worst: worst, best: best, costs: costs, cash: cash, unused: unused, buys: trades.filter(function (x) { return x.side === 'BUY'; }).length,
            nifty: { value: end.nifty, gain: end.nifty - dep, ret: dep > 0 ? end.nifty / dep - 1 : null, xirr: irr(end.nifty), maxDD: twrDD(path.map(function (x) { return { v: x.nifty, dep: x.dep }; })) },
            niftyOnce: { value: end.once, gain: end.once - dep, ret: dep > 0 ? end.once / dep - 1 : null, xirr: irr(end.once) },
            afterTax: { tax: tb.stockTax, sellCosts: sellCosts, value: value - sellCosts - tb.stockTax },
            stocks: stocks, done: how === 'monthly' ? { k: instDone, of: nInst } : null, notes: notes, waiting: waiting, restAt: restAt, leftover: leftover,
            dipBuys: trades.filter(function (x) { return x.why === BT_WHY.dips; }).length
        };
    }
    /**
     * Had you started on any day: the return to `end` of the mix bought once and of the same money averaged over `n` monthly buys (every 21
     * trading days), and Nifty's, for start days every `step` days — fractional shares, no costs, money not yet in stays cash at no return.
     * o {days, px, bench, w, end, n (12), step (auto ~300 points)} → {rows [{i, day, once, avg, nifty, niftyAvg}], stats {n, onceBeat (share
     * of starts where buying once did better), onceUp, avgUp, med {once, avg, nifty}, best, worst}}.
     */
    function startCurve(o) {
        var days = o.days, e = o.end == null ? days.length - 1 : o.end, n = o.n > 0 ? o.n : 12, w = o.w || {};
        var syms = Object.keys(w).filter(function (s) { return w[s] > 0 && o.px[s]; }), ff = {}, B = ffill(o.bench || []);
        syms.forEach(function (s) { ff[s] = ffill(o.px[s]); });
        var cashW = 1; syms.forEach(function (s) { cashW -= w[s]; }); cashW = Math.max(0, cashW);
        var i0 = 0; while (i0 < e && !(B[i0] > 0)) i0++;
        var step = o.step > 0 ? o.step : Math.max(1, Math.round((e - i0) / 300));
        function grow(i) {   // what ₹1 put in the mix on day i is worth at the end
            var v = cashW;
            syms.forEach(function (s) { var a = ff[s][i], z = ff[s][e]; v += a > 0 && z > 0 ? w[s] * z / a : w[s]; });
            return v;
        }
        var rows = [];
        for (var i = i0; i <= e - 5; i += step) {
            if (!(B[i] > 0)) continue;
            var priced = cashW; syms.forEach(function (s) { if (ff[s][i] > 0) priced += w[s]; });
            if (priced < 0.5) continue;
            var a = 0, na = 0;
            for (var m = 0; m < n; m++) { var j = i + m * 21; if (j > e) { a += 1 / n; na += 1 / n; continue; } a += grow(j) / n; na += (B[j] > 0 ? B[e] / B[j] : 1) / n; }
            rows.push({ i: i, day: days[i], once: grow(i) - 1, avg: a - 1, nifty: B[e] / B[i] - 1, niftyAvg: na - 1 });
        }
        if (!rows.length) return { rows: rows, stats: null };
        function med(k) { return quant(rows.map(function (r) { return r[k]; }).sort(function (x, y) { return x - y; }), 0.5); }
        var beat = 0, up1 = 0, up2 = 0, best = rows[0], worst = rows[0];
        rows.forEach(function (r) { if (r.once > r.avg) beat++; if (r.once > 0) up1++; if (r.avg > 0) up2++; if (r.once > best.once) best = r; if (r.once < worst.once) worst = r; });
        return { rows: rows, stats: { n: rows.length, onceBeat: beat / rows.length, onceUp: up1 / rows.length, avgUp: up2 / rows.length, med: { once: med('once'), avg: med('avg'), nifty: med('nifty') }, best: best, worst: worst } };
    }

    // ─────────────── tracking a saved plan ───────────────
    /** The band at a fractional month (linear between months). */
    function bandAt(bands, m) {
        var i = Math.floor(m), f = m - i, out = {};
        Object.keys(bands).forEach(function (k) {
            var a = bands[k], x = a[Math.min(i, a.length - 1)], y = a[Math.min(i + 1, a.length - 1)];
            out[k] = x + (y - x) * f;
        });
        return out;
    }
    /**
     * plan {amount, monthly, target, start (day), bands, holdFor, holdings [{sym, n, qty, buy, sold, soldAt}], cash}, now {sym: price},
     * high {sym: highest close since bought}, today (day), extra {sym: {tone, secDir}} → {value, invested, gain, months, pos, band, signals []}.
     */
    function track(plan, now, high, today, extra) {
        var elapsed = Math.max(0, (today - plan.start) / 30.4375), value = plan.cash || 0, cost = 0, realized = 0, sig = [];
        extra = extra || {};
        (plan.holdings || []).forEach(function (h) {
            var px = now[h.sym], buy = h.buy || h.price;
            if (h.sold) { value += h.qty * h.sold; realized += h.qty * (h.sold - buy); return; }
            cost += h.qty * buy;
            if (!isNum(px)) return;
            value += h.qty * px;
            var hi = Math.max(high[h.sym] || 0, px, buy), ex = h.exit || {};
            if (isNum(ex.stop) && px <= ex.stop) sig.push({ sym: h.sym, n: h.n, k: 'stop', tone: -2, t: 'Closed at or below its stop ' + round(ex.stop, 2) + ' — sell' });
            else if (isNum(ex.trail) && hi > buy * 1.05 && px <= hi * (1 - ex.trail)) sig.push({ sym: h.sym, n: h.n, k: 'trail', tone: -1, t: 'Fell ' + pct(1 - px / hi, 0) + ' from its high since you bought — the trailing stop (' + pct(ex.trail, 0) + ') says sell' });
            if (isNum(ex.target) && px >= ex.target) sig.push({ sym: h.sym, n: h.n, k: 'target', tone: 1, t: 'Reached its target ' + round(ex.target, 2) + ' — book part of the profit or raise the stop' });
            var x = extra[h.sym] || {};
            if (x.tone != null && x.tone < 0) sig.push({ sym: h.sym, n: h.n, k: 'call', tone: -1, t: 'Its call is now ' + (x.tone < -1 ? 'Sell' : 'Reduce') + ' — review' });
            if (x.secDir != null && x.secDir < 0) sig.push({ sym: h.sym, n: h.n, k: 'sector', tone: 0, t: 'Its sector has turned down' });
        });
        realized += plan.realizedBook || 0;
        var invested = isNum(plan.deposits) ? plan.deposits : plan.amount + (plan.monthly || 0) * Math.floor(elapsed), gain = value - invested;
        var b = plan.bands ? bandAt(plan.bands, Math.min(elapsed, plan.bands.p50.length - 1)) : null, pos = null;
        // the trade book's own checks: the mix drifted, three months since the last rebalance, a monthly top-up due
        if (isNum(plan.drift) && plan.drift >= (plan.driftLimit || 0.05)) sig.push({ k: 'rebalance', tone: -1, t: 'The mix has drifted ' + round(plan.drift * 100, 1) + ' points from the plan — rebalance' });
        else if (isNum(plan.lastRebal) && today - plan.lastRebal >= 91) sig.push({ k: 'rebalance', tone: 0, t: 'Three months since the mix was last set — check it and rebalance' });
        if (plan.monthly > 0 && isNum(plan.topups)) {
            var due = Math.floor(elapsed) - plan.topups;
            if (due >= 1) sig.push({ k: 'topup', tone: 0, t: 'A monthly top-up of ' + inr(plan.monthly) + ' is due' + (due > 1 ? ' (' + due + ' months not added yet)' : '') });
        }
        if (b && b.p95 - b.p5 < Math.max(1, value) * 0.01) pos = { k: 'on', n: 'On track', tone: 1 };   // the first days: every future is still at the start
        else if (b) pos = value >= b.p75 ? { k: 'ahead', n: 'Ahead of plan', tone: 2 } : value >= b.p25 ? { k: 'on', n: 'On track', tone: 1 } : value >= b.p5 ? { k: 'behind', n: 'Behind plan', tone: -1 } : { k: 'far', n: 'Well behind plan', tone: -2 };
        if (gain >= plan.target) sig.unshift({ k: 'goal', tone: 2, t: 'The goal is reached (' + inr(gain) + ' profit) — sell, or move it to something safer' });
        else if (plan.holdFor && elapsed > plan.holdFor) sig.push({ k: 'time', tone: -1, t: 'Past the planned ' + months(plan.holdFor) + ' and the goal is not reached — review the plan' });
        return { value: value, invested: invested, gain: gain, realized: realized, cost: cost, months: elapsed, band: b, pos: pos, signals: sig };
    }

    return {
        RISK: RISK, MARKET: MARKET, TAX: TAX, VERDICTS: VERDICTS,
        parseAmount: parseAmount, parseTarget: parseTarget, group: group, inr: inr, pct: pct, months: months,
        fv: fv, needed: needed, taxOn: taxOn, alignReturns: alignReturns, stats: stats, covariance: covariance, expReturn: expReturn,
        rankSectors: rankSectors, pickStocks: pickStocks, project: project, allocate: allocate, portfolio: portfolio,
        rng: rng, hash: hash, blocks: blocks, simulate: simulate, verdict: verdict, growthBridge: growthBridge, rollingCagr: rollingCagr, variants: variants,
        orders: orders, buySchedule: buySchedule, exitFor: exitFor, bandAt: bandAt, track: track, quant: quant, clamp: clamp,
        adjust: adjust, sectorLocks: sectorLocks, mixNotes: mixNotes, boosters: boosters, swapFor: swapFor, sectorStocks: sectorStocks,
        fyOf: fyOf, book: book, bookValue: bookValue, buyTrades: buyTrades, drift: drift, rebalance: rebalance, replay: replay,
        addMonths: addMonths, xirr: xirr, ffill: ffill, backtest: backtest, startCurve: startCurve
    };
});
