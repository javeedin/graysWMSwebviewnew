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
 *   - what-if variants, a reality check against Nifty's own N-year record, exit levels per stock, tracking of a saved plan.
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
    var TAX = { stcg: 0.2, ltcg: 0.125, exempt: 125000, cost: 0.0015, cashRate: 0.065, rf: 0.065 };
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
     */
    function alignReturns(closes, bench, maxDays) {
        var n = bench.length, cap = maxDays || 500;
        function ffill(c) { var out = new Array(n), last = null; for (var i = 0; i < n; i++) { var v = c && c[i] != null && c[i] > 0 ? c[i] : null; if (v != null) last = v; out[i] = v != null ? v : last; } return out; }
        var B = ffill(bench), first = 1;
        while (first < n && (B[first] == null || B[first - 1] == null)) first++;
        var start = Math.max(first, n - cap), L = n - start;
        var rb = new Float64Array(L);
        for (var t = 0; t < L; t++) { var i = start + t; rb[t] = B[i] != null && B[i - 1] != null ? Math.log(B[i] / B[i - 1]) : 0; }
        var lr = [], proxied = [];
        closes.forEach(function (c) {
            var F = ffill(c), a = new Float64Array(L), px = 0;
            for (var t2 = 0; t2 < L; t2++) {
                var j = start + t2;
                if (F[j] != null && F[j - 1] != null) a[t2] = Math.log(F[j] / F[j - 1]);
                else { a[t2] = rb[t2]; px++; }
            }
            lr.push(a); proxied.push(px);
        });
        return { L: L, lr: lr, rb: rb, proxied: proxied, start: start };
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
        return { mu: mu, beta: beta, parts: parts };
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
     * cands [{sym, n, k, score, tone (call), conf, vol}], ranked sectors, o {risk, mode auto|sectors|stocks, sectors [], stocks [], exclude [], maxStocks}
     * → {picks [cand + {why}], sectors [k], notes [], skipped [{sym, n, why}]}.
     */
    function pickStocks(cands, ranked, o) {
        var R = RISK[o.risk] || RISK.balanced, ex = {}, notes = [], skipped = [], picks = [];
        (o.exclude || []).forEach(function (s) { ex[s] = 1; });
        var maxN = o.maxStocks || R.maxStocks, bySec = {};
        cands.forEach(function (c) { if (!ex[c.sym]) (bySec[c.k] = bySec[c.k] || []).push(c); });
        Object.keys(bySec).forEach(function (k) { bySec[k].sort(function (a, b) { return (b.score || 0) - (a.score || 0); }); });
        if (o.mode === 'stocks') {
            var want = {}; (o.stocks || []).forEach(function (s) { want[s] = 1; });
            cands.forEach(function (c) { if (want[c.sym] && !ex[c.sym] && !picks.some(function (p) { return p.sym === c.sym; })) picks.push(c); });
            picks.forEach(function (c) { if (c.tone < 0) notes.push(c.n + ' has a ' + (c.tone < -1 ? 'Sell' : 'Reduce') + ' call today — kept because you picked it'); });
            if (picks.length < (o.stocks || []).length) notes.push((o.stocks.length - picks.length) + ' of the stocks you picked have no prices yet');
            return { picks: picks.map(function (c) { return Object.assign({ pickWhy: 'You picked it' }, c); }), sectors: uniq(picks.map(function (c) { return c.k; })), notes: notes, skipped: skipped };
        }
        var secs;
        if (o.mode === 'sectors') {
            var chosen = {}; (o.sectors || []).forEach(function (k) { chosen[k] = 1; });
            secs = ranked.filter(function (s) { return chosen[s.k]; });
            secs.forEach(function (s) { if (!s.eligible) notes.push(s.n + ' is not a growing sector today (strength ' + (s.strength == null ? '—' : s.strength) + ') — kept because you picked it'); });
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
        pass(R.perSec, false);
        if (picks.length < maxN) pass(R.perSec + 1, false);
        if (picks.length < 3 && minConf > 0) {
            // most calls are price-only today (earnings not read): a careful plan takes them, and says so
            var before0 = picks.length; minConf = 0; pass(R.perSec, false);
            if (picks.length > before0) notes.push('Most calls are price-only today (earnings not read), so their confidence is low — read the earnings of these stocks for a firmer ' + R.n.toLowerCase() + ' plan');
        }
        if (picks.length < 3) { var before = picks.length; pass(R.perSec + 1, true); if (picks.length > before) notes.push('Few buy calls today — Hold-rated stocks with a score of 55 or more were added'); }
        skipped = skipped.filter(function (x) { return !picks.some(function (p) { return p.sym === x.sym; }); });
        secs.forEach(function (s) { if (!picks.some(function (p) { return p.k === s.k; })) notes.push(s.n + ': no stock passed the rules for a ' + R.n.toLowerCase() + ' plan'); });
        return { picks: picks, sectors: uniq(picks.map(function (c) { return c.k; })), notes: notes, skipped: skipped };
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
     *    shock {size −0.2, months 3, beta []}, tax {…}, afterTax (bool)} →
     * {bands {p5,p25,p50,p75,p95} per month, invested [], hit [] (share of runs that reached the goal by month m), pHit (by the
     *  date), pAt (goal held at the date), medHit, holdFor(conf), pLoss, dd {med, p90}, atH {p5,p25,p50,p75,p95 value; profit…},
     *  cagr {p25, p50, p75}, mean}.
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
        for (var p = 0; p < P; p++) {
            var V = m.amount * (1 - cost), inv = m.amount, s = Math.floor(rand() * S), peak = V, mdd = 0;
            vals[p * (M + 1)] = V; hitAt[p] = -1;
            for (var t = 1; t <= M; t++) {
                if (t > 1) s = rand() < stay ? (s + bl.B) % S : Math.floor(rand() * S);   // runs continue around the history (every start equally likely)
                var r = cashW * cm, base = s * n;
                if (shock && t <= (shock.months || 3)) { for (var i = 0; i < n; i++) r += w[i] * ((1 + R[base + i]) * shk[i] - 1); }
                else for (var k = 0; k < n; k++) r += w[k] * R[base + k];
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
            cagr: { p25: cagr(quant(vH, 0.25)), p50: cagr(quant(vH, 0.5)), p75: cagr(quant(vH, 0.75)) }, mean: meanV
        };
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
        var invested = plan.amount + (plan.monthly || 0) * Math.floor(elapsed), gain = value - invested;
        var b = plan.bands ? bandAt(plan.bands, Math.min(elapsed, plan.bands.p50.length - 1)) : null, pos = null;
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
        rng: rng, hash: hash, blocks: blocks, simulate: simulate, verdict: verdict, rollingCagr: rollingCagr, variants: variants,
        orders: orders, buySchedule: buySchedule, exitFor: exitFor, bandAt: bandAt, track: track, quant: quant, clamp: clamp
    };
});
