/*
 * Internet Search — hedging engine (window.ISHE). Pure: no DOM, no network — node tests in tests/is-hedge-engine.test.js.
 *   - option prices: Black–Scholes on Nifty (European index options, like NSE's), the volatility from India VIX (else Nifty's own
 *     swings × 1.15), with a simple skew (puts below the market cost a little more, calls above a little less);
 *   - how big a hedge: the plan's beta × its value × the cover you want → Nifty units and lots (the NSE lot size is a setting);
 *     a portfolio smaller than one lot is over-hedged by one lot — then a fall below the strike MAKES money, and it says so;
 *   - six ways to protect: a protective put, a cheap crash put, a put spread, a zero-cost collar, a short Nifty future, raising cash —
 *     each with its cost, what it protects below, the gain it gives up and its payoff at Nifty −30 % … +20 %;
 *   - when to hedge: a 0–100 risk signal from Nifty's trend (50- / 200-day), its fall from the high, momentum, the last turn, how
 *     nervous the market is (India VIX and its percentile), how many sectors are still rising and how much of the plan sits in
 *     sectors that turned down — Calm / Watch / Hedge part / Protect, with the hedge that fits (insurance cheap or dear) and the
 *     levels that would raise or lower the signal;
 *   - when to take it off: take profit, roll, let it expire, close when calm — and when to sell part of the portfolio;
 *   - a backtest on Nifty's own history: no hedge, always hedged, hedged when the signal says so (each month decided only from
 *     the prices before it — no look-ahead).
 * Information, not investment advice.
 */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ISHE = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var DEF = { lot: 65, step: 50, r: 0.065, q: 0.012, margin: 0.12, cost: 0.0015, foTax: 0.3 };
    var LEVELS = [
        { min: 70, k: 'protect', n: 'Protect', tone: -2, cover: 1, t: 'The market is falling and nervous — protect the whole plan (cover 100 %) and think about raising cash.' },
        { min: 50, k: 'part', n: 'Hedge part', tone: -1, cover: 0.5, t: 'The risk is up — hedge about half of the plan (cover 50 %).' },
        { min: 30, k: 'watch', n: 'Watch', tone: 0, cover: 0, t: 'Not yet — but know your strike, and hedge if Nifty breaks the levels below.' },
        { min: 0, k: 'calm', n: 'Calm', tone: 2, cover: 0, t: 'No hedge: the trend is up and insurance costs money every month. Keep your stops.' }
    ];

    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function isNum(v) { return typeof v === 'number' && isFinite(v); }
    function round(v, d) { var f = Math.pow(10, d == null ? 2 : d); return Math.round(v * f) / f; }
    function pct(v, d) { return isNum(v) ? (v * 100).toFixed(d == null ? 1 : d) + '%' : '—'; }
    function quant(sorted, q) {
        if (!sorted.length) return null;
        var p = (sorted.length - 1) * q, i = Math.floor(p), f = p - i;
        return i + 1 < sorted.length ? sorted[i] + f * (sorted[i + 1] - sorted[i]) : sorted[i];
    }

    // ─────────────── option prices ───────────────
    /** Standard normal CDF (Abramowitz–Stegun 26.2.17, error < 1e-7). */
    function ncdf(x) {
        var t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804014327 * Math.exp(-x * x / 2);
        var p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
        return x > 0 ? 1 - p : p;
    }
    /** Black–Scholes (Merton, dividend yield q): type 'put' | 'call', spot, strike, T years, r, sigma → {price, delta}. */
    function bs(type, S, K, T, r, sig, q) {
        q = q || 0; r = r || 0;
        if (!(S > 0) || !(K > 0)) return { price: 0, delta: 0 };
        if (!(T > 0) || !(sig > 0)) {
            var iv = type === 'put' ? Math.max(0, K - S) : Math.max(0, S - K);
            return { price: iv, delta: type === 'put' ? (S < K ? -1 : 0) : (S > K ? 1 : 0) };
        }
        var st = sig * Math.sqrt(T), d1 = (Math.log(S / K) + (r - q + sig * sig / 2) * T) / st, d2 = d1 - st;
        var dq = Math.exp(-q * T), dr = Math.exp(-r * T);
        if (type === 'put') return { price: K * dr * ncdf(-d2) - S * dq * ncdf(-d1), delta: -dq * ncdf(-d1) };
        return { price: S * dq * ncdf(d1) - K * dr * ncdf(d2), delta: dq * ncdf(d1) };
    }
    /** The volatility for a strike: puts below the market a little dearer, calls above a little cheaper (Nifty's usual skew). */
    function volAt(atm, S, K, type) {
        var m = K / S;
        if (type === 'put' && m < 1) return atm * (1 + 2 * (1 - m));
        if (type === 'call' && m > 1) return atm * Math.max(0.75, 1 - 0.5 * (m - 1));
        return atm;
    }
    /** The at-the-money volatility a year: India VIX (in %) when known, else the realized swings × 1.15, else 15 %. */
    function volFrom(o) {
        o = o || {};
        if (isNum(o.vix) && o.vix > 3) return { sig: o.vix / 100, src: 'India VIX ' + round(o.vix, 1) };
        if (isNum(o.realized) && o.realized > 0.02) return { sig: o.realized * 1.15, src: 'Nifty\'s own swings (' + pct(o.realized, 0) + ') × 1.15' };
        return { sig: 0.15, src: 'a typical 15 %' };
    }
    function strike(x, step) { step = step || DEF.step; return Math.round(x / step) * step; }
    function price(type, S, K, T, o) { o = o || {}; return bs(type, S, K, T, o.r != null ? o.r : DEF.r, volAt(o.sig || 0.15, S, K, type), o.q != null ? o.q : DEF.q).price; }

    // ─────────────── how big a hedge ───────────────
    /** {value, beta, cover (0–1.5), spot, lot} → {notional, units, lotsExact, lots, coverActual, note}. */
    function sizing(o) {
        var lot = o.lot || DEF.lot, beta = isNum(o.beta) ? clamp(o.beta, 0.3, 2) : 1, cover = o.cover != null ? o.cover : 1;
        var notional = o.value * beta * cover, lotsExact = o.spot > 0 ? notional / o.spot / lot : 0;
        var lots = o.lots != null ? Math.max(0, Math.round(o.lots)) : lotsExact > 0 ? Math.max(1, Math.round(lotsExact)) : 0;
        var units = lots * lot, coverActual = o.value > 0 && o.spot > 0 ? units * o.spot / (o.value * beta) : 0, note = '';
        if (lots && coverActual > cover * 1.25) note = 'One lot of Nifty is ' + round(units * o.spot / 1e5, 1) + ' lakh — more than this plan needs, so it covers ' + Math.round(coverActual * 100) + ' %: below the strike a fall makes money.';
        else if (lots && coverActual < cover * 0.8) note = Math.round(coverActual * 100) + ' % covered with whole lots — a little less than asked.';
        return { notional: notional, units: units, lotsExact: lotsExact, lots: lots, lot: lot, coverActual: coverActual, beta: beta, note: note };
    }
    /** The plan's beta: Σ w β / Σ w (the cash left out). */
    function portBeta(w, betas) {
        var s = 0, b = 0;
        w.forEach(function (x, i) { if (x > 0) { s += x; b += x * (isNum(betas[i]) ? betas[i] : 1); } });
        return s ? b / s : 1;
    }

    // ─────────────── the ways to protect ───────────────
    var KINDS = {
        put: { n: 'Protective put', ic: 'fa-shield-halved', t: 'Buy Nifty puts a little below the market: below the strike every further fall is paid back. You keep all the upside; the price is the premium.' },
        crash: { n: 'Cheap crash put', ic: 'fa-umbrella', t: 'Puts further below for three months: cheap, and they only pay in a real crash — insurance against the big fall, not the small dips.' },
        spread: { n: 'Put spread', ic: 'fa-layer-group', t: 'Buy a put below the market and sell one much lower: about half the cost; it pays between the two strikes (a 5 % – 15 % fall), not beyond.' },
        collar: { n: 'Zero-cost collar', ic: 'fa-arrows-left-right-to-line', t: 'Buy a put and sell a call above the market that pays for it: protection for (almost) nothing, but the gain above the call\'s strike is given up.' },
        fut: { n: 'Sell Nifty futures', ic: 'fa-arrow-trend-down', t: 'Sell Nifty futures against the plan: every fall is matched one for one, and so is every rise — no premium, but margin, and no upside on the hedged part.' },
        cash: { n: 'Raise cash', ic: 'fa-sack-dollar', t: 'No futures and options account? Sell part of the plan (the weakest stocks first) and buy back when the signal is calm. Simple; costs tax and brokerage, and the timing matters.' }
    };
    /**
     * o {spot, value, beta, sig (at-the-money vol), r, q, lot, cover, months (1 / 3), otm (0.05), lots (override), moves []} →
     * [{k, n, ic, t, legs [{side, type, K, prem}], units, lots, cost (₹, + paid / − received), costPct, annualPct, protectBelow,
     *   capAbove, breakeven, margin, rows [{m, nifty, port, hedge, total, totalPct, unhedgedPct}], worst, worstNo, size}]
     */
    function strategies(o) {
        var S = o.spot, T = (o.months || 1) / 12, otm = o.otm != null ? o.otm : 0.05, mv = o.moves || [-0.3, -0.2, -0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.2];
        var sz = sizing({ value: o.value, beta: o.beta, cover: o.cover != null ? o.cover : 1, spot: S, lot: o.lot, lots: o.lots });
        var po = { sig: o.sig, r: o.r, q: o.q }, step = o.step || DEF.step, beta = sz.beta;
        var out = [];
        function add(k, legs, extra) {
            var units = extra && extra.units != null ? extra.units : sz.units;
            var net = 0; legs.forEach(function (l) { net += (l.side === 'buy' ? 1 : -1) * (l.prem || 0); });
            var cost = net * units, months = extra && extra.months || o.months || 1;
            function hedgeAt(N) {   // the hedge's value at expiry for Nifty at N, minus what it cost
                if (k === 'cash') return 0;
                var v = 0;
                legs.forEach(function (l) {
                    var pay = l.type === 'put' ? Math.max(0, l.K - N) : l.type === 'call' ? Math.max(0, N - l.K) : N - l.F;   // a future bought pays N − F
                    v += (l.side === 'buy' ? 1 : -1) * pay;
                });
                return v * units - cost;
            }
            var share = extra && extra.share || 0;
            var rows = mv.map(function (m) {
                var N = S * (1 + m), port = o.value * beta * m, h;
                if (k === 'cash') { h = -port * share - o.value * share * DEF.cost * 2; }
                else h = hedgeAt(N);
                return { m: m, nifty: N, port: port, hedge: h, total: port + h, totalPct: (port + h) / o.value, unhedgedPct: port / o.value };
            });
            var w = rows.reduce(function (a, r) { return Math.min(a, r.totalPct); }, Infinity), w0 = rows.reduce(function (a, r) { return Math.min(a, r.unhedgedPct); }, Infinity);
            out.push(Object.assign({ k: k, n: KINDS[k].n, ic: KINDS[k].ic, t: KINDS[k].t, legs: legs, units: units, lots: units ? Math.round(units / sz.lot) : 0, cost: cost,
                costPct: o.value ? cost / o.value : 0, annualPct: o.value ? cost / o.value * 12 / months : 0, months: months, rows: rows, worst: w, worstNo: w0, size: sz }, extra || {}));
        }
        // 1. protective put
        var K1 = strike(S * (1 - otm), step), p1 = price('put', S, K1, T, po);
        add('put', [{ side: 'buy', type: 'put', K: K1, prem: p1, T: T }], { protectBelow: K1, breakeven: K1 - p1 });
        // 2. a cheap crash put: 10 % below, three months
        var Kc3 = strike(S * 0.9, step), T3 = 0.25, pc3 = price('put', S, Kc3, T3, po);
        add('crash', [{ side: 'buy', type: 'put', K: Kc3, prem: pc3, T: T3 }], { months: 3, protectBelow: Kc3, breakeven: Kc3 - pc3 });
        // 3. put spread: the same put, minus one 10 % lower
        var K2 = strike(S * (1 - otm - 0.1), step), p2 = price('put', S, K2, T, po);
        add('spread', [{ side: 'buy', type: 'put', K: K1, prem: p1, T: T }, { side: 'sell', type: 'put', K: K2, prem: p2, T: T }], { protectBelow: K1, protectTo: K2, breakeven: K1 - (p1 - p2) });
        // 4. collar: the lowest call strike above the market whose premium pays for the put
        var Kc = null, pc = 0;
        for (var x = strike(S * 1.01, step); x <= S * 1.3; x += step) { var c = price('call', S, x, T, po); if (c <= p1) { Kc = x; pc = c; break; } }
        if (Kc == null) { Kc = strike(S * 1.3, step); pc = price('call', S, Kc, T, po); }
        add('collar', [{ side: 'buy', type: 'put', K: K1, prem: p1, T: T }, { side: 'sell', type: 'call', K: Kc, prem: pc, T: T }], { protectBelow: K1, capAbove: Kc, breakeven: K1 - (p1 - pc), margin: sz.units * S * DEF.margin });
        // 5. short futures: sold at the fair price S e^{(r−q)T}; the basis is a small gain
        var F = S * Math.exp(((o.r != null ? o.r : DEF.r) - (o.q != null ? o.q : DEF.q)) * T);
        add('fut', [{ side: 'sell', type: 'fut', F: F, K: F, prem: 0, T: T }], { protectBelow: F, capAbove: F, margin: sz.units * S * DEF.margin, fair: F });
        // 6. raise cash: sell the cover's share of the plan
        var share = clamp((o.cover != null ? o.cover : 1) * 0.5, 0.1, 0.6);
        add('cash', [], { units: 0, share: share, cost: o.value * share * DEF.cost * 2, costPct: share * DEF.cost * 2, annualPct: 0, sellValue: o.value * share });
        return out;
    }

    // ─────────────── the market's state on day t (only prices up to t) ───────────────
    function sma(c, t, n) { if (t + 1 < n) return null; var s = 0; for (var i = t - n + 1; i <= t; i++) { if (c[i] == null) return null; s += c[i]; } return s / n; }
    function ffill(c) { var out = new Array(c.length), last = null; for (var i = 0; i < c.length; i++) { if (c[i] != null && c[i] > 0) last = c[i]; out[i] = last; } return out; }
    function volAtT(c, t, n) {
        if (t < n) return null;
        var m = 0, k = 0, i, r = []; for (i = t - n + 1; i <= t; i++) { if (c[i] > 0 && c[i - 1] > 0) { r.push(Math.log(c[i] / c[i - 1])); } }
        if (r.length < n / 2) return null;
        r.forEach(function (x) { m += x; }); m /= r.length;
        r.forEach(function (x) { k += (x - m) * (x - m); });
        return Math.sqrt(k / (r.length - 1) * 252);
    }
    function pctRank(arr, v) { var n = 0, b = 0; arr.forEach(function (x) { if (x != null) { n++; if (x <= v) b++; } }); return n ? b / n : null; }
    /** The last confirmed turn of a zigzag (threshold thr) up to t → {dir +1 / −1, from (index of the turn), ext (extreme since), turnLevel}. */
    function lastTurn(c, t, thr, look) {
        var s = Math.max(0, t - (look || 252)), dir = 0, ext = c[s], extI = s, pivotI = s;
        for (var i = s + 1; i <= t; i++) {
            var v = c[i]; if (v == null) continue;
            if (dir >= 0) {
                if (v > ext || dir === 0 && v > ext) { ext = v; extI = i; }
                if (v <= ext * (1 - thr)) { dir = -1; pivotI = extI; ext = v; extI = i; continue; }
                if (dir === 0 && v >= c[s] * (1 + thr)) dir = 1;
            }
            if (dir < 0) {
                if (v < ext) { ext = v; extI = i; }
                if (v >= ext * (1 + thr)) { dir = 1; pivotI = extI; ext = v; extI = i; }
            }
        }
        if (dir === 0) dir = c[t] >= c[s] ? 1 : -1;
        return { dir: dir, from: pivotI, ext: ext, extI: extI, turnLevel: dir > 0 ? ext * (1 - thr) : ext * (1 + thr), since: c[pivotI] ? c[t] / c[pivotI] - 1 : null };
    }
    /** c (Nifty closes, oldest first), t, vix (aligned, optional) → the facts the signal reads. */
    function state(c, t, vix) {
        c = ffill(c); if (t == null) t = c.length - 1;
        var px = c[t], s50 = sma(c, t, 50), s200 = sma(c, t, 200), s200p = sma(c, t - 20, 200);
        var hi = 0, from = Math.max(0, t - 251); for (var i = from; i <= t; i++) if (c[i] > hi) hi = c[i];
        var v20 = volAtT(c, t, 20), vh = [];
        for (var j = Math.max(21, t - 251); j <= t; j += 5) vh.push(volAtT(c, j, 20));
        var thr = clamp((v20 || 0.15) * Math.sqrt(21 / 252) * 1.8, 0.035, 0.1);
        var st = { t: t, px: px, s50: s50, s200: s200, s200Slope: s200 && s200p ? s200 / s200p - 1 : null, hi: hi, dd: hi ? px / hi - 1 : 0,
            r1m: t >= 21 && c[t - 21] ? px / c[t - 21] - 1 : null, r3m: t >= 63 && c[t - 63] ? px / c[t - 63] - 1 : null,
            vol20: v20, volPct: v20 != null ? pctRank(vh, v20) : null, turn: lastTurn(c, t, thr), thr: thr };
        if (vix) {
            var V = ffill(vix), vn = V[t];
            if (vn != null) {
                var vs = []; for (var k = Math.max(0, t - 251); k <= t; k++) if (V[k] != null) vs.push(V[k]);
                var srt = vs.slice().sort(function (a, b) { return a - b; });
                st.vix = vn; st.vixPct = pctRank(vs, vn); st.vixMed = quant(srt, 0.5); st.vix80 = quant(srt, 0.8);
                st.vixJump = t >= 5 && V[t - 5] ? vn / V[t - 5] - 1 : null;
            }
        }
        return st;
    }

    // ─────────────── when to hedge ───────────────
    /**
     * o {state (from state()), breadth (share of sectors in an up-move 0–1), breadthPrev, weakShare (share of the plan in sectors that turned
     *   down or are Weakening / Lagging), dayOf (index → label, optional)} →
     * {score 0–100, level {k, n, tone, cover, t}, reasons [{t, pts, tone}], price {k cheap|fair|dear, t}, pick (strategy key), cover,
     *  watch [{t, level, pts}] (what would raise it), off (what would let the hedge come off), exitPlan (sell part of the plan?)}
     */
    function signal(o) {
        var st = o.state, R = [], sc = 0;
        function add(pts, t, tone) { sc += pts; R.push({ pts: pts, t: t, tone: tone != null ? tone : pts > 0 ? -1 : 1 }); }
        if (st.s200 != null) {
            if (st.px < st.s200 * 0.97) add(25, 'Nifty is ' + pct(1 - st.px / st.s200, 1) + ' below its 200-day average — a falling long-term trend');
            else if (st.px < st.s200) add(18, 'Nifty slipped under its 200-day average (' + round(st.s200, 0) + ')');
            else add(0, 'Nifty is above its 200-day average (' + round(st.s200, 0) + ')', 1);
        }
        if (st.s50 != null) {
            if (st.px < st.s50) add(10, 'Below its 50-day average (' + round(st.s50, 0) + ') — the short-term trend turned down');
            if (st.s200 != null && st.s50 < st.s200) add(8, 'The 50-day average is under the 200-day (a "death cross")');
        }
        if (st.s200Slope != null && st.s200Slope < 0) add(5, 'The 200-day average itself is falling');
        if (st.dd <= -0.15) add(18, 'Nifty is ' + pct(-st.dd, 0) + ' below its 1-year high — a bear-market fall');
        else if (st.dd <= -0.1) add(12, 'Nifty is ' + pct(-st.dd, 0) + ' below its 1-year high — a correction');
        else if (st.dd <= -0.05) add(6, 'Nifty is ' + pct(-st.dd, 0) + ' below its 1-year high');
        if (st.r1m != null) {
            if (st.r1m <= -0.06) add(10, 'Down ' + pct(-st.r1m, 1) + ' in the last month');
            else if (st.r1m <= -0.03) add(5, 'Down ' + pct(-st.r1m, 1) + ' in the last month');
        }
        if (st.turn && st.turn.dir < 0) add(8, 'The last turn was a top — Nifty is ' + pct(-(st.turn.since || 0), 1) + ' below it and still in a down-move');
        var fearPct = st.vixPct != null ? st.vixPct : st.volPct, fearSrc = st.vixPct != null ? 'India VIX (' + round(st.vix, 1) + ')' : 'Nifty\'s swings';
        if (fearPct != null) {
            if (fearPct >= 0.85) add(12, fearSrc + ' is higher than on ' + Math.round(fearPct * 100) + ' % of the days this year — the market is nervous');
            else if (fearPct >= 0.65) add(6, fearSrc + ' is above most of this year (' + Math.round(fearPct * 100) + 'th percentile)');
        }
        if (st.vixJump != null && st.vixJump >= 0.25) add(6, 'VIX jumped ' + pct(st.vixJump, 0) + ' in a week');
        if (isNum(o.breadth)) {
            if (o.breadth < 0.3) add(10, 'Only ' + Math.round(o.breadth * 100) + ' % of the sectors are still in an up-move');
            else if (o.breadth < 0.45) add(5, Math.round(o.breadth * 100) + ' % of the sectors are in an up-move — fewer than half');
            if (isNum(o.breadthPrev) && o.breadthPrev - o.breadth >= 0.15) add(4, 'Breadth fell from ' + Math.round(o.breadthPrev * 100) + ' % to ' + Math.round(o.breadth * 100) + ' % in two weeks');
        }
        if (isNum(o.weakShare)) {
            if (o.weakShare >= 0.5) add(6, Math.round(o.weakShare * 100) + ' % of this plan sits in sectors that turned down or are losing strength');
            else if (o.weakShare >= 0.3) add(3, Math.round(o.weakShare * 100) + ' % of this plan sits in sectors that turned down or are losing strength');
        }
        if (st.s50 != null && st.s200 != null && st.px > st.s50 && st.s50 > st.s200 && (st.s200Slope == null || st.s200Slope > 0) && st.dd > -0.05)
            add(-10, 'An up-trend in good order: Nifty above its 50-day, the 50-day above the 200-day, near its high', 2);
        var score = Math.round(clamp(sc, 0, 100)), level = LEVELS.filter(function (l) { return score >= l.min; })[0];
        // insurance: cheap or dear against its own year
        var rel = st.vix != null && st.vixMed ? st.vix / st.vixMed : st.volPct != null ? 0.75 + st.volPct * 0.6 : 1;
        var pr = rel < 0.9 ? { k: 'cheap', n: 'cheap', t: 'Insurance is cheap — volatility is below its usual level this year' }
            : rel > 1.25 ? { k: 'dear', n: 'expensive', t: 'Insurance is expensive — volatility is well above its usual level, so sell some to pay for it (spread / collar)' }
                : { k: 'fair', n: 'fair', t: 'Insurance is priced about as usual for this year' };
        var pick = null, cover = level.cover, why = '';
        if (level.k === 'protect') { pick = pr.k === 'dear' ? 'collar' : 'put'; why = pr.k === 'dear' ? 'Puts are expensive now — a collar pays for the put with a call above.' : 'Puts on the whole plan.'; }
        else if (level.k === 'part') { pick = pr.k === 'dear' ? 'spread' : 'put'; why = pr.k === 'dear' ? 'A put spread costs about half when puts are expensive.' : 'Puts on half the plan.'; }
        else if (level.k === 'watch' && pr.k === 'cheap') { pick = 'crash'; cover = 0.5; why = 'Optional: insurance is cheap — a 3-month crash put on half costs little.'; }
        else if (level.k === 'calm' && pr.k === 'cheap' && score >= 20) { pick = 'crash'; cover = 0.5; why = 'Optional: cheap crash insurance while it is cheap.'; }
        // the levels to watch: what would raise the signal, and when the hedge may come off
        var watch = [];
        if (st.s50 != null && st.px >= st.s50) watch.push({ t: 'Nifty closes below its 50-day average', level: round(st.s50, 0), pts: 10, gap: st.s50 / st.px - 1 });
        if (st.s200 != null && st.px >= st.s200) watch.push({ t: 'Nifty closes below its 200-day average', level: round(st.s200, 0), pts: 18, gap: st.s200 / st.px - 1 });
        if (st.turn && st.turn.dir > 0) watch.push({ t: 'Nifty falls to the level that ends the up-move', level: round(st.turn.turnLevel, 0), pts: 8, gap: st.turn.turnLevel / st.px - 1 });
        if (st.vix != null && st.vix80 != null && st.vix < st.vix80) watch.push({ t: 'India VIX rises above ' + round(st.vix80, 1) + ' (its 80th percentile this year)', level: round(st.vix80, 1), pts: 6, gap: null, vix: true });
        watch.sort(function (a, b) { return (b.gap == null ? -1 : b.gap) - (a.gap == null ? -1 : a.gap); });
        var off = [];
        if (st.s50 != null) off.push('Nifty back above its 50-day average (' + round(st.s50, 0) + ')');
        if (st.vix != null && st.vixMed != null) off.push('India VIX back under its median (' + round(st.vixMed, 1) + ')');
        off.push('the signal below 30');
        var exitPlan = level.k === 'protect' && st.s200 != null && st.px < st.s200
            ? { tone: -2, t: 'Nifty is under its 200-day average and the signal says Protect: think about selling part of the plan (the stocks whose calls turned Reduce / Sell first) and buying back when Nifty is above its 50-day again.' }
            : level.k === 'part' ? { tone: -1, t: 'Hold the plan, hedge part, and tighten the stops (the trailing stop of each stock).' }
                : { tone: 1, t: 'Hold the plan — the stops and the targets of each stock decide.' };
        return { score: score, level: level, reasons: R.filter(function (r) { return r.pts !== 0 || r.tone > 0; }), price: pr, rel: rel, pick: pick, pickWhy: why, cover: cover, watch: watch, off: off, exitPlan: exitPlan };
    }

    // ─────────────── when to take the hedge off ───────────────
    /** The hedge's value now: h {k, legs [{side, type, K, F}], units, expiry (day), paid}, now {day, spot, sig, r, q}. */
    function valueNow(h, now) {
        var T = Math.max(0, (h.expiry - now.day) / 365), v = 0, po = { sig: now.sig, r: now.r, q: now.q };
        (h.legs || []).forEach(function (l) {
            var x;
            if (l.type === 'fut') { var F = now.spot * Math.exp(((now.r != null ? now.r : DEF.r) - (now.q != null ? now.q : DEF.q)) * T); x = l.F - F; v += x; return; }
            x = T > 0 ? price(l.type, now.spot, l.K, T, po) : (l.type === 'put' ? Math.max(0, l.K - now.spot) : Math.max(0, now.spot - l.K));
            v += (l.side === 'buy' ? 1 : -1) * x;
        });
        return v * (h.units || 0);
    }
    /**
     * h {k, legs, units, expiry (day), paid (₹ net premium: + paid, − received), openDay}, now {day, spot, sig, r, q, score, s50, levelK} →
     * {value, pnl, pnlPct, daysLeft, itm, action {k hold|take|close|roll|expired, n, tone}, advice [{k, t, tone}]}
     */
    function hedgeExit(h, now) {
        var value = valueNow(h, now), paid = h.paid || 0, pnl = value - paid, days = Math.round(h.expiry - now.day);
        var put = (h.legs || []).filter(function (l) { return l.side === 'buy' && l.type === 'put'; })[0], itm = put ? now.spot <= put.K : h.k === 'fut' ? true : false;
        var adv = [], act = null, sc = now.score;
        function say(k, t, tone) { adv.push({ k: k, t: t, tone: tone }); if (!act) act = { k: k, tone: tone }; }
        if (days <= 0) say('expired', 'Expired — it settles at ' + Math.round(Math.max(0, value)).toLocaleString('en-IN') + ' (what it is worth at expiry). Close it in the book.', 0);
        else {
            if (paid > 0 && value >= paid * 2) say('take', 'Worth ' + round(value / paid, 1) + '× what it cost — sell half to lock in the gain; keep the rest while the signal stays high (or roll down to a lower strike).', 2);
            else if (put && itm && sc >= 50) say('hold', 'Nifty is below the strike — the hedge is paying for the fall. Keep it while the signal is ' + sc + '; take part of the gain on a bounce.', 1);
            if (sc != null && sc < 30 && (now.s50 == null || now.spot > now.s50)) say('close', 'The market is calm again (signal ' + sc + ', Nifty above its 50-day) — sell what is left of the hedge.', 1);
            if (days <= 7 && sc != null && sc >= 50) say('roll', 'Expires in ' + days + ' day' + (days === 1 ? '' : 's') + ' and the risk is still high — roll it: sell this one, buy next month\'s.', -1);
            else if (days <= 7) say('close', 'Expires in ' + days + ' day' + (days === 1 ? '' : 's') + ' — sell what value is left (' + Math.round(Math.max(0, value)).toLocaleString('en-IN') + ') or let it expire.', 0);
            if (paid > 0 && value < paid * 0.2 && days <= 21 && (sc == null || sc < 50)) say('close', 'Most of its value is gone and the risk eased — sell what is left or let it expire.', 0);
            if (h.k === 'fut' && sc != null && sc < 30) say('close', 'Buy back the futures — the signal is calm and the short gives up every rise.', 1);
            if (!adv.length) say('hold', 'Keep it — the signal is ' + (sc == null ? '—' : sc) + ' and ' + days + ' days are left.', 0);
        }
        var names = { hold: 'Hold the hedge', take: 'Take profit', close: 'Close it', roll: 'Roll it', expired: 'Expired' };
        act.n = names[act.k];
        return { value: value, pnl: pnl, pnlPct: paid > 0 ? pnl / paid : null, daysLeft: days, itm: itm, action: act, advice: adv };
    }

    // ─────────────── a backtest on Nifty's own history ───────────────
    /**
     * c (Nifty closes, oldest first), days (day numbers), o {step 21, otm 0.05, volMult 1.2, r, q, part 50, full 70, from (first index), vix} →
     * {rows [{day, ret, score, cover, none, always, signal}], stats {none, always, signal: {cagr, maxDD, worst, costYr, hedged, upMiss}},
     *  crashes {n, caught, list [{day, ret, cover}]}, years, from, to}
     * Each month the signal is read from the prices up to that day only; the put (σ = Nifty's own 20-day swings × volMult, with the skew)
     * is bought at that day's close and settles a month later.
     */
    function backtest(c, days, o) {
        o = o || {};
        c = ffill(c);
        var step = o.step || 21, otm = o.otm != null ? o.otm : 0.05, vm = o.volMult || 1.2, part = o.part || 50, full = o.full || 70;
        var start = Math.max(o.from || 0, 260), rows = [], eq = { none: 1, always: 1, signal: 1 }, pk = { none: 1, always: 1, signal: 1 }, dd = { none: 0, always: 0, signal: 0 };
        var worst = { none: 0, always: 0, signal: 0 }, paid = { always: 0, signal: 0 }, hedged = 0, upMiss = 0, crashes = [];
        for (var i = start; i + step < c.length; i += step) {
            if (c[i] == null || c[i + step] == null) continue;
            var st = state(c, i, o.vix || null), sg = signal({ state: st });
            var ret = c[i + step] / c[i] - 1, sig = Math.max(0.08, (st.vol20 || 0.15) * vm);
            var K = 1 - otm, prem = bs('put', 1, K, step / 252, o.r != null ? o.r : DEF.r, volAt(sig, 1, K, 'put'), o.q != null ? o.q : DEF.q).price;
            var pay = Math.max(0, K - (1 + ret)), cover = sg.score >= full ? 1 : sg.score >= part ? 0.5 : 0;
            var r = { none: ret, always: ret + pay - prem, signal: ret + cover * (pay - prem) };
            paid.always += prem; paid.signal += cover * prem; if (cover > 0) hedged++;
            if (cover > 0 && ret >= 0.05) upMiss++;
            if (ret <= -0.07) crashes.push({ day: days ? days[i] : i, ret: ret, cover: cover, score: sg.score });
            ['none', 'always', 'signal'].forEach(function (k) {
                eq[k] *= 1 + r[k]; if (eq[k] > pk[k]) pk[k] = eq[k];
                dd[k] = Math.min(dd[k], eq[k] / pk[k] - 1); worst[k] = Math.min(worst[k], r[k]);
            });
            rows.push({ day: days ? days[i + step] : i + step, ret: ret, score: sg.score, cover: cover, none: eq.none, always: eq.always, signal: eq.signal });
        }
        var n = rows.length, yrs = n * step / 252;
        function stat(k) {
            return { cagr: n ? Math.pow(eq[k], 1 / yrs) - 1 : null, maxDD: dd[k], worst: worst[k], end: eq[k],
                costYr: k === 'none' ? 0 : n ? paid[k] / yrs : 0 };
        }
        return { rows: rows, n: n, years: yrs, from: rows.length ? rows[0].day : null, to: rows.length ? rows[n - 1].day : null,
            stats: { none: stat('none'), always: stat('always'), signal: stat('signal') }, hedgedShare: n ? hedged / n : 0, upMiss: upMiss,
            crashes: { n: crashes.length, caught: crashes.filter(function (x) { return x.cover > 0; }).length, list: crashes } };
    }

    // ─────────────── the hedge in the plan's simulation ───────────────
    /**
     * Arguments for ISPE.simulate's `hedge`: bR (Nifty's monthly moves from ISPE.blocks of the bench), the plan's beta, the cover, the
     * put `otm`, sigma → {bR, ratio (hedged amount ÷ the plan's value), k, k2, kc, prem (a month, per rupee hedged), policy}.
     */
    function simHedge(o) {
        var kind = o.kind || 'put', otm = o.otm != null ? o.otm : 0.05, sig = o.sig || 0.15, T = 1 / 12, ratio = clamp((o.beta || 1) * (o.cover != null ? o.cover : 1), 0, 2);
        var po = { sig: sig, r: o.r, q: o.q }, K = 1 - otm, p = price('put', 1, K, T, po), out = { bR: o.bR, ratio: ratio, k: otm, policy: o.policy || 'always', kind: kind };
        if (kind === 'spread') { var K2 = K - 0.1; out.k2 = otm + 0.1; out.prem = p - price('put', 1, K2, T, po); }
        else if (kind === 'collar') {
            var kc = 0.01, pc = 0;
            for (var x = 1.01; x <= 1.3; x += 0.005) { pc = price('call', 1, x, T, po); if (pc <= p) { kc = x - 1; break; } }
            out.kc = kc; out.prem = p - pc;
        } else out.prem = p;
        return out;
    }

    return {
        DEF: DEF, LEVELS: LEVELS, KINDS: KINDS,
        ncdf: ncdf, bs: bs, volAt: volAt, volFrom: volFrom, strike: strike, price: price, sizing: sizing, portBeta: portBeta,
        strategies: strategies, state: state, lastTurn: lastTurn, signal: signal, valueNow: valueNow, hedgeExit: hedgeExit,
        backtest: backtest, simHedge: simHedge, quant: quant
    };
});
