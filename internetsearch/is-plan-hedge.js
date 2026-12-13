/*
 * Internet Search — Buy & sell › Protect (window.ISPH): when to hedge the plan, how, and when to take the hedge off.
 *   - the hedge signal now (0–100, Calm / Watch / Hedge part / Protect) with its reasons, the levels to watch, when the hedge may come off,
 *     and the last year of the signal under Nifty;
 *   - six ways to protect (protective put, crash put, put spread, zero-cost collar, short Nifty futures, raise cash) sized to the plan's
 *     beta, with their cost, what they protect, what they give up and the payoff at Nifty −30 % … +20 %;
 *   - the plan simulated with a hedge (always, or only while Nifty falls): the chance of the goal, the worst 1 in 20, the falls;
 *   - a backtest of the signal on Nifty's long history;
 *   - paper hedges on a tracked plan: open, value every day (Black–Scholes on India VIX), the exit advice, close / roll — in the trade book.
 * Option prices here are a model (Black–Scholes on India VIX with a simple skew): real premiums differ — check the option chain.
 * Information, not investment advice.
 */
var ISPH = (function () {
    'use strict';
    var E = window.ISE, C = window.ISC, P = window.ISPE, HE = window.ISHE, X = window.ISXE, esc = E.esc;
    var KEY = 'is.hedge.v1', DAYMS = 86400000;
    var S = load(), BT = { years: null, res: null, loading: false, err: '' }, HIST = { key: null, rows: null }, SIMS = { key: null, rows: null, busy: false }, OPENBOX = null;
    var LCOL = { calm: '#16a34a', watch: '#94a3b8', part: '#d97706', protect: '#b91c1c' };

    function load() {
        var d = { lot: 65, months: 1, otm: 0.05, cover: 'auto', pick: '', fo: 30 };
        try { var o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o) Object.assign(d, o); } catch (e) { /* defaults */ }
        return d;
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* full */ } }
    function each(box, sel, fn) { if (box) Array.prototype.forEach.call(box.querySelectorAll(sel), fn); }
    function inr(v, full) { return P.inr(v, full); }
    function pct(v, d) { return P.pct(v, d); }
    function num(v) { return v == null || !isFinite(v) ? '—' : Math.round(v).toLocaleString('en-IN'); }
    function dayDate(day) { return new Date(day * DAYMS).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); }

    // ─────────────── the market now: Nifty, India VIX, the sectors ───────────────
    var MK = null;
    function market() {
        if (!window.ISX || !ISX.state) return null;
        var st = ISX.state(), cal = st.CAL;
        if (!cal || !cal.bench || cal.bench.length < 210) return null;
        var vix = st.DRV && st.DRV['^INDIAVIX'] ? st.DRV['^INDIAVIX'] : null;
        var key = st.lastAt + '|' + cal.days.length + '|' + (vix ? 1 : 0);
        if (MK && MK.key === key && MK.c === cal.bench) return MK;
        var t = cal.bench.length - 1; while (t > 0 && cal.bench[t] == null) t--;
        var mst = HE.state(cal.bench, t, vix), vf = HE.volFrom({ vix: mst.vix, realized: mst.vol20 });
        var breadth = null, n = 0, up = 0;
        Object.keys(st.RES || {}).forEach(function (k) { var r = st.RES[k], cur = r && r.mv && r.mv['abs:normal'] && r.mv['abs:normal'].cur; if (cur) { n++; if (cur.dir > 0) up++; } });
        if (n >= 4) breadth = up / n;
        MK = { key: key, days: cal.days, c: cal.bench, vix: vix, t: t, spot: cal.bench[t], day: cal.days[t], state: mst, sig: vf.sig, volSrc: vf.src, breadth: breadth, st: st };
        return MK;
    }
    /** The share of the plan in sectors that turned down, or are Weakening / Lagging on the rotation graph. */
    function weakShare(picks, w) {
        if (!window.ISX) return null;
        var st = ISX.state(), tot = 0, weak = 0;
        picks.forEach(function (p, i) {
            var r = st.RES && st.RES[p.k], A = r && r.A, cur = r && r.mv && r.mv['abs:normal'] && r.mv['abs:normal'].cur;
            tot += w[i] || 0;
            if ((cur && cur.dir < 0) || (A && A.rot && (A.rot.q === 'Weakening' || A.rot.q === 'Lagging'))) weak += w[i] || 0;
        });
        return tot ? weak / tot : null;
    }
    function signalFor(m, picks, w) {
        return HE.signal({ state: m.state, breadth: m.breadth, weakShare: picks ? weakShare(picks, w) : null });
    }
    /** The last year of the signal (every 5th day, from the prices up to that day only). */
    function history(m) {
        if (HIST.key === m.key) return HIST.rows;
        var rows = [];
        for (var t = Math.max(200, m.t - 250); t <= m.t; t += 5) {
            if (m.c[t] == null) continue;
            var g = HE.signal({ state: HE.state(m.c, t, m.vix) });
            rows.push({ t: t, day: m.days[t], px: m.c[t], score: g.score, k: g.level.k });
        }
        HIST = { key: m.key, rows: rows };
        return rows;
    }
    function planBeta(R) { return HE.portBeta(R.alloc.w, R.picks.map(function (p) { return p.betaUsed != null ? p.betaUsed : p.beta; })); }
    function coverOf(g) { return S.cover === 'auto' ? (g.cover || 1) : +S.cover; }

    // ─────────────── small pictures ───────────────
    function gauge(score, lv) {
        var W = 300, x = function (v) { return 10 + (W - 20) * v / 100; }, zones = [[0, 30, 'calm'], [30, 50, 'watch'], [50, 70, 'part'], [70, 100, 'protect']];
        return '<svg class="ph-gauge" viewBox="0 0 ' + W + ' 54" role="img" aria-label="Hedge signal ' + score + ' of 100">' +
            zones.map(function (z) { return '<rect x="' + x(z[0]) + '" y="16" width="' + (x(z[1]) - x(z[0]) - 2) + '" height="12" rx="3" fill="' + LCOL[z[2]] + '" opacity="' + (lv.k === z[2] ? 0.95 : 0.28) + '"/>'; }).join('') +
            '<path d="M' + x(score) + ' 12 l-6 -9 h12 z" fill="#0f172a"/>' +
            [['Calm', 15], ['Watch', 40], ['Hedge part', 60], ['Protect', 85]].map(function (l) { return '<text x="' + x(l[1]) + '" y="44" text-anchor="middle" font-size="10.5" fill="#64748b">' + l[0] + '</text>'; }).join('') + '</svg>';
    }
    /** Nifty with its 50- / 200-day averages over the last year, and the signal underneath as a strip coloured by level. */
    function histChart(m, rows) {
        if (!rows || rows.length < 5) return '<p class="muted">Not enough history yet.</p>';
        var W = 560, Hh = 150, pl = 6, pr = 6, t0 = rows[0].t, t1 = m.t;
        var x = function (t) { return pl + (W - pl - pr) * (t - t0) / Math.max(1, t1 - t0); };
        var pts = [], lo = Infinity, hi = -Infinity, s50 = [], s200 = [];
        for (var t = t0; t <= t1; t++) {
            var v = m.c[t]; if (v == null) continue;
            pts.push([t, v]); lo = Math.min(lo, v); hi = Math.max(hi, v);
            var a = avg(m.c, t, 50), b = avg(m.c, t, 200);
            if (a != null) { s50.push([t, a]); lo = Math.min(lo, a); hi = Math.max(hi, a); }
            if (b != null) { s200.push([t, b]); lo = Math.min(lo, b); hi = Math.max(hi, b); }
        }
        var y = function (v) { return 8 + (Hh - 40) * (1 - (v - lo) / (hi - lo || 1)); };
        var line = function (arr) { return arr.map(function (p, i) { return (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1); }).join(''); };
        var strip = rows.map(function (r, i) { var nx = i + 1 < rows.length ? rows[i + 1].t : t1 + 1; return '<rect x="' + x(r.t).toFixed(1) + '" y="' + (Hh - 24) + '" width="' + Math.max(1, x(nx) - x(r.t)).toFixed(1) + '" height="14" fill="' + LCOL[r.k] + '"><title>' + esc(dayDate(r.day)) + ' · signal ' + r.score + '</title></rect>'; }).join('');
        return '<svg class="ph-hist" viewBox="0 0 ' + W + ' ' + Hh + '" role="img" aria-label="Nifty and the hedge signal over the last year">' +
            '<path d="' + line(s200) + '" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="4 3"/>' +
            '<path d="' + line(s50) + '" fill="none" stroke="#f2a600" stroke-width="1.5"/>' +
            '<path d="' + line(pts) + '" fill="none" stroke="#1d4ed8" stroke-width="2"/>' + strip +
            '<text x="' + pl + '" y="' + (Hh - 2) + '" font-size="10" fill="#64748b">' + esc(dayDate(m.days[t0])) + '</text><text x="' + (W - pr) + '" y="' + (Hh - 2) + '" font-size="10" fill="#64748b" text-anchor="end">' + esc(dayDate(m.day)) + '</text></svg>' +
            '<div class="ph-leg"><span><i style="background:#1d4ed8"></i>Nifty</span><span><i style="background:#f2a600"></i>50-day</span><span><i class="dash"></i>200-day</span>' +
            ['calm', 'watch', 'part', 'protect'].map(function (k) { return '<span><i style="background:' + LCOL[k] + '"></i>' + { calm: 'Calm', watch: 'Watch', part: 'Hedge part', protect: 'Protect' }[k] + '</span>'; }).join('') + '</div>';
    }
    function avg(c, t, n) { if (t + 1 < n) return null; var s = 0; for (var i = t - n + 1; i <= t; i++) { if (c[i] == null) return null; s += c[i]; } return s / n; }
    /** The plan's change at each Nifty move, without and with the chosen hedge. */
    function payoffChart(st, base) {
        var W = 520, Hh = 210, pl = 44, pr = 10, pt = 10, pb = 30, rows = st.rows;
        var lo = Math.min.apply(null, rows.map(function (r) { return Math.min(r.totalPct, r.unhedgedPct); })), hi = Math.max.apply(null, rows.map(function (r) { return Math.max(r.totalPct, r.unhedgedPct); }));
        lo = Math.min(lo, 0) - 0.02; hi = Math.max(hi, 0) + 0.02;
        var m0 = rows[0].m, m1 = rows[rows.length - 1].m;
        var x = function (m) { return pl + (W - pl - pr) * (m - m0) / (m1 - m0); }, y = function (v) { return pt + (Hh - pt - pb) * (1 - (v - lo) / (hi - lo)); };
        var ln = function (k) { return rows.map(function (r, i) { return (i ? 'L' : 'M') + x(r.m).toFixed(1) + ' ' + y(r[k]).toFixed(1); }).join(''); };
        var yt = []; for (var v = Math.ceil(lo * 10) / 10; v <= hi + 1e-9; v += 0.1) yt.push(v);
        var xt = [-0.3, -0.2, -0.1, 0, 0.1, 0.2].filter(function (m) { return m >= m0 - 1e-9 && m <= m1 + 1e-9; });
        return '<svg class="ph-pay" viewBox="0 0 ' + W + ' ' + Hh + '" role="img" aria-label="The plan\'s change at each Nifty move, without and with the hedge">' +
            yt.map(function (v) { return '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + (Math.abs(v) < 1e-9 ? '#94a3b8' : '#eef2f7') + '"/><text x="' + (pl - 6) + '" y="' + (y(v) + 3) + '" font-size="10" text-anchor="end" fill="#64748b">' + Math.round(v * 100) + '%</text>'; }).join('') +
            xt.map(function (m) { return '<text x="' + x(m) + '" y="' + (Hh - 12) + '" font-size="10" text-anchor="middle" fill="#64748b">' + (m > 0 ? '+' : '') + Math.round(m * 100) + '%</text>'; }).join('') +
            '<text x="' + ((pl + W - pr) / 2) + '" y="' + (Hh - 1) + '" font-size="10" text-anchor="middle" fill="#94a3b8">Nifty move by expiry</text>' +
            (st.protectBelow ? '<line x1="' + x(st.protectBelow / base - 1) + '" x2="' + x(st.protectBelow / base - 1) + '" y1="' + pt + '" y2="' + (Hh - pb) + '" stroke="#16a34a" stroke-dasharray="3 3"/>' : '') +
            '<path d="' + ln('unhedgedPct') + '" fill="none" stroke="#94a3b8" stroke-width="2"/>' +
            '<path d="' + ln('totalPct') + '" fill="none" stroke="#0f766e" stroke-width="2.5"/></svg>' +
            '<div class="ph-leg"><span><i style="background:#94a3b8"></i>No hedge</span><span><i style="background:#0f766e"></i>With ' + esc(st.n.toLowerCase()) + '</span>' + (st.protectBelow ? '<span><i class="dash g"></i>protected below ' + num(st.protectBelow) + '</span>' : '') + '</div>';
    }
    function legsText(st) {
        if (st.k === 'cash') return 'Sell ' + inr(st.sellValue) + ' of the plan (the weakest stocks first)';
        return st.legs.map(function (l) {
            var what = l.type === 'fut' ? 'NIFTY futures at ' + num(l.F) : 'NIFTY ' + num(l.K) + ' ' + (l.type === 'put' ? 'PE' : 'CE');
            return (l.side === 'buy' ? 'Buy ' : 'Sell ') + st.lots + ' lot' + (st.lots === 1 ? '' : 's') + ' ' + what + (l.type === 'fut' ? '' : ' · ~₹' + l.prem.toFixed(1) + ' a unit');
        }).join(' + ') + ' · ' + (st.months === 3 ? '3 months' : st.months + ' month' + (st.months === 1 ? '' : 's'));
    }

    // ─────────────── the card on the plan ───────────────
    function paintCard(box, R, ctx) {
        if (!box || !R || R.empty) return;
        var m = market();
        if (!m) { box.innerHTML = '<div class="sx-h"><b><i class="fas fa-shield-halved"></i> Protect the plan</b></div><p class="muted">Nifty\'s prices are still being read — the hedge signal comes as soon as they are in.</p>'; return; }
        OPENBOX = { box: box, R: R, ctx: ctx };
        var g = signalFor(m, R.picks, R.alloc.w), lv = g.level, beta = planBeta(R), cover = coverOf(g), value = R.inp.amount;
        var st = HE.strategies({ spot: m.spot, value: value, beta: beta, sig: m.sig, cover: cover, months: +S.months, otm: +S.otm, lot: +S.lot });
        var pickK = S.pick || g.pick || 'put', sel = st.filter(function (x) { return x.k === pickK; })[0] || st[0];
        var fine = HE.strategies({ spot: m.spot, value: value, beta: beta, sig: m.sig, cover: cover, months: +S.months, otm: +S.otm, lot: +S.lot, moves: range(-0.3, 0.2, 0.01) }).filter(function (x) { return x.k === sel.k; })[0];
        var hist = history(m), vix = m.state.vix != null ? 'India VIX ' + m.state.vix.toFixed(1) + (m.state.vixMed ? ' (median this year ' + m.state.vixMed.toFixed(1) + ')' : '') : m.volSrc;
        box.innerHTML = '<div class="sx-h"><b><i class="fas fa-shield-halved"></i> Protect the plan</b><span class="muted">when to hedge, how, and when to take it off · Nifty ' + num(m.spot) + ' on ' + esc(dayDate(m.day)) + '</span><span class="sp"></span>' +
            '<button class="btn sm ph-set" title="Lot size, tax on hedge profits"><i class="fas fa-gear"></i></button></div>' +
            '<div class="ph-top"><div class="ph-sig"><div class="ph-score t' + lv.tone + '"><b>' + g.score + '</b><span>' + esc(lv.n) + '</span></div><div class="ph-sigtx">' + gauge(g.score, lv) +
            '<p class="ph-lvt">' + esc(lv.t) + '</p><div class="ph-chips"><span class="ph-price ' + g.price.k + '" title="' + esc(g.price.t) + '"><i class="fas fa-tag"></i> Insurance ' + esc(g.price.n) + ' · ' + esc(vix) + '</span>' +
            '<span class="ph-beta" title="How much the plan moves with Nifty"><i class="fas fa-wave-square"></i> Plan beta ' + beta.toFixed(2) + '</span></div>' +
            '<p class="ph-exit t' + g.exitPlan.tone + '"><i class="fas fa-person-walking-arrow-right"></i> ' + esc(g.exitPlan.t) + '</p></div></div>' +
            '<div class="ph-hbox"><div class="ph-sub">The signal over the last year</div>' + histChart(m, hist) + '</div></div>' +
            '<div class="ph-two"><div><div class="ph-sub">Why the signal is ' + g.score + '</div><ul class="ph-rs">' + g.reasons.map(function (r) { return '<li class="t' + (r.pts > 0 ? '-1' : '1') + '"><b>' + (r.pts > 0 ? '+' + r.pts : r.pts < 0 ? r.pts : '·') + '</b><span>' + esc(r.t) + '</span></li>'; }).join('') + '</ul></div>' +
            '<div><div class="ph-sub">When to hedge — the levels to watch</div>' + (g.watch.length ? '<table class="sx-rt ph-wt"><tbody>' + g.watch.map(function (w) { return '<tr><td>' + esc(w.t) + '</td><td class="r"><b>' + (w.vix ? w.level.toFixed(1) : num(w.level)) + '</b></td><td class="r muted">' + (w.gap != null ? pct(w.gap, 1) + ' away' : '') + '</td><td class="r"><span class="ph-pts">+' + w.pts + '</span></td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">Nifty is already below its averages — the signal is driven by the fall itself.</p>') +
            '<div class="ph-sub">When to take the hedge off</div><ul class="ph-off">' + g.off.map(function (t) { return '<li><i class="fas fa-check"></i> ' + esc(t) + '</li>'; }).join('') +
            '<li><i class="fas fa-sack-dollar"></i> or when it has doubled — sell half, keep the rest while the signal stays high</li><li><i class="fas fa-rotate"></i> roll it a week before expiry if the signal is still 50 or more</li></ul></div></div>' +
            '<div class="ph-ctl"><span class="ph-sub">How to hedge</span>' +
            '<label>Cover <span class="seg ph-cover">' + ['auto', 0.5, 1, 1.5].map(function (c) { return '<button data-cv="' + c + '" class="' + (String(S.cover) === String(c) ? 'on' : '') + '">' + (c === 'auto' ? 'Signal (' + Math.round((g.cover || 1) * 100) + '%)' : Math.round(c * 100) + '%') + '</button>'; }).join('') + '</span></label>' +
            '<label>Expiry <span class="seg ph-mo">' + [1, 3].map(function (mo) { return '<button data-mo="' + mo + '" class="' + (+S.months === mo ? 'on' : '') + '">' + mo + ' month' + (mo > 1 ? 's' : '') + '</button>'; }).join('') + '</span></label>' +
            '<label>Put strike <span class="seg ph-otm">' + [0.03, 0.05, 0.08, 0.1].map(function (o) { return '<button data-otm="' + o + '" class="' + (Math.abs(+S.otm - o) < 1e-9 ? 'on' : '') + '">' + Math.round(o * 100) + '% below</button>'; }).join('') + '</span></label></div>' +
            (st[0].size.note ? '<div class="ph-note"><i class="fas fa-circle-info"></i> ' + esc(st[0].size.note) + ' (' + st[0].size.lotsExact.toFixed(2) + ' lots would match exactly; NSE lot ' + st[0].size.lot + ' — check the current lot size.)</div>' : '') +
            '<div class="ph-cards">' + st.map(function (x) {
                var rec = x.k === g.pick, on = x.k === sel.k, w30 = x.rows[0];
                return '<button class="ph-card' + (on ? ' on' : '') + (rec ? ' rec' : '') + '" data-pk="' + x.k + '"><div class="ph-ch"><i class="fas ' + x.ic + '"></i><b>' + esc(x.n) + '</b>' + (rec ? '<span class="ph-rec">Fits now</span>' : '') + '</div>' +
                    '<small class="ph-legs">' + esc(legsText(x)) + '</small>' +
                    '<div class="ph-kv"><span>Cost</span><b>' + (x.k === 'fut' ? 'no premium' : esc(inr(x.cost))) + '</b><span>' + (x.k === 'fut' ? 'margin ' + inr(x.margin) : pct(x.costPct, 2) + ' of the plan' + (x.k !== 'cash' ? ' · ' + pct(x.annualPct, 1) + ' a year if kept' : '')) + '</span></div>' +
                    '<div class="ph-kv"><span>Protects</span><b>' + (x.k === 'cash' ? pct(x.share, 0) + ' of it' : 'below ' + num(x.protectBelow)) + '</b><span>' + (x.protectTo ? 'down to ' + num(x.protectTo) : x.capAbove ? 'gives up the gain above ' + num(x.capAbove) : 'keeps all the upside') + '</span></div>' +
                    '<div class="ph-kv"><span>Nifty −30 %</span><b class="' + (w30.totalPct >= 0 ? 'up' : 'down') + '">' + (w30.totalPct >= 0 ? '+' : '') + pct(w30.totalPct, 1) + '</b><span>no hedge ' + pct(w30.unhedgedPct, 1) + '</span></div></button>';
            }).join('') + '</div>' +
            '<p class="ph-cardt"><i class="fas ' + sel.ic + '"></i> <b>' + esc(sel.n) + ':</b> ' + esc(sel.t) + '</p>' +
            '<div class="ph-two"><div>' + payoffChart(fine, m.spot) + '</div><div><table class="sx-rt ph-pt"><thead><tr><th>Nifty</th><th class="r">Level</th><th class="r">No hedge</th><th class="r">The hedge</th><th class="r">With it</th></tr></thead><tbody>' +
            sel.rows.map(function (r) { return '<tr class="' + (Math.abs(r.m) < 1e-9 ? 'z' : '') + '"><td>' + (r.m > 0 ? '+' : '') + Math.round(r.m * 100) + '%</td><td class="r">' + num(r.nifty) + '</td><td class="r ' + (r.port >= 0 ? 'up' : 'down') + '">' + esc(inr(r.port)) + '</td><td class="r ' + (r.hedge >= 0 ? 'up' : 'down') + '">' + esc(inr(r.hedge)) + '</td><td class="r ' + (r.total >= 0 ? 'up' : 'down') + '"><b>' + pct(r.totalPct, 1) + '</b></td></tr>'; }).join('') +
            '</tbody></table><small class="muted">At expiry, the plan moving ' + beta.toFixed(2) + '× Nifty. Premiums from Black–Scholes on ' + esc(m.volSrc) + ' — a model: check the option chain before you trade.</small></div></div>' +
            '<div class="ph-sub ph-simh">With a hedge, your plan <small class="muted">the same simulated futures as the plan, a hedge each month</small></div><div class="ph-sims"><div class="pl-wait"><i class="fas fa-circle-notch fa-spin"></i> Simulating the plan with each hedge…</div></div>' +
            '<div class="ph-sub ph-bth">Has the signal worked? <small class="muted">a 1-month put 5 % below on Nifty, decided each month from the prices before it</small></div><div class="ph-bt"><div class="pl-wait"><i class="fas fa-circle-notch fa-spin"></i> Reading Nifty\'s long history…</div></div>' +
            '<div class="ph-paper"><i class="fas fa-flask"></i> To <b>paper-hedge</b>: paper trade the plan, open it in <b>My plans</b> and use <b>Protect</b> there — the hedge is bought at the model price, valued every day and its exit advice shown; closing it books the profit or loss in the trade book.</div>';
        // wiring
        each(box, '.ph-cover [data-cv]', function (b) { b.onclick = function () { var v = b.getAttribute('data-cv'); S.cover = v === 'auto' ? 'auto' : +v; save(); SIMS.key = null; paintCard(box, R, ctx); }; });
        each(box, '.ph-mo [data-mo]', function (b) { b.onclick = function () { S.months = +b.getAttribute('data-mo'); save(); paintCard(box, R, ctx); }; });
        each(box, '.ph-otm [data-otm]', function (b) { b.onclick = function () { S.otm = +b.getAttribute('data-otm'); save(); SIMS.key = null; paintCard(box, R, ctx); }; });
        each(box, '[data-pk]', function (b) { b.onclick = function () { S.pick = b.getAttribute('data-pk'); save(); paintCard(box, R, ctx); }; });
        box.querySelector('.ph-set').onclick = settingsDialog;
        setTimeout(function () { paintSims(box, R, m, g, beta, cover, ctx); }, 30);
        paintBacktest(box);
    }
    function range(a, b, s) { var out = []; for (var v = a; v <= b + 1e-9; v += s) out.push(Math.round(v * 1000) / 1000); return out; }

    // ── the plan's simulation with a hedge ──
    function paintSims(box, R, m, g, beta, cover, ctx) {
        var el = box.querySelector('.ph-sims'); if (!el || !R.simArgs || !R.al) return;
        var key = R.at + '|' + cover + '|' + S.otm + '|' + m.key;
        if (SIMS.key !== key) {
            var bR = P.blocks([R.al.rb], [R.mkt.r]).R, base = Object.assign({}, R.simArgs, { w: R.alloc.w, cash: R.alloc.cash, paths: 1500 });
            var defs = [{ k: 'none', n: 'No hedge' },
                { k: 'put-always', n: 'Puts every month', h: { kind: 'put', policy: 'always' } },
                { k: 'put-trend', n: 'Puts only while Nifty falls', h: { kind: 'put', policy: 'trend' } },
                { k: 'spread-trend', n: 'Put spread while Nifty falls', h: { kind: 'spread', policy: 'trend' } },
                { k: 'collar-trend', n: 'Collar while Nifty falls', h: { kind: 'collar', policy: 'trend' } }];
            // a typical month's price, not today's: India VIX's median this year (Nifty's own swings × 1.15 without it), × 1.3 in the months Nifty falls
            var sig0 = m.state.vixMed != null ? m.state.vixMed / 100 : m.sig;
            var rows = defs.map(function (d) {
                var hg = d.h ? HE.simHedge({ bR: bR, beta: beta, cover: cover, otm: +S.otm, sig: d.h.policy === 'trend' ? sig0 * 1.3 : sig0, kind: d.h.kind, policy: d.h.policy }) : null;
                return { d: d, sim: P.simulate(Object.assign({}, base, hg ? { hedge: hg } : {})) };
            });
            SIMS = { key: key, rows: rows };
        }
        var r0 = SIMS.rows[0].sim, c = ctx.conf || 0.6;
        el.innerHTML = '<div class="sx-scroll"><table class="sx-rt ph-st"><thead><tr><th>Hedge</th><th class="r">Chance by your date</th><th class="r">Stay invested</th><th class="r">Typical profit</th><th class="r">Worst 1 in 20</th><th class="r">Typical fall</th><th class="r">Chance of a loss</th><th class="r">Months hedged</th><th class="r">Premiums (typical run)</th></tr></thead><tbody>' +
            SIMS.rows.map(function (x, i) {
                var s = x.sim, hf = s.holdFor(c), dp = s.pHit - r0.pHit, d5 = s.atH.p5 - r0.atH.p5;
                return '<tr class="' + (i ? '' : 'pl-base') + '"><td>' + esc(x.d.n) + '</td><td class="r"><b>' + Math.round(s.pHit * 100) + '%</b>' + (i ? ' <small class="' + (dp > 0.005 ? 'up' : dp < -0.005 ? 'down' : 'muted') + '">' + (Math.abs(dp) < 0.005 ? '' : (dp > 0 ? '+' : '−') + Math.round(Math.abs(dp) * 100)) + '</small>' : '') + '</td>' +
                    '<td class="r">' + (hf ? P.months(hf) : 'over ' + P.months(s.M)) + '</td><td class="r">' + esc(inr(s.atH.profit.p50)) + '</td><td class="r">' + esc(inr(s.atH.p5)) + (i ? ' <small class="' + (d5 > 0 ? 'up' : 'down') + '">' + (d5 >= 0 ? '+' : '−') + esc(inr(Math.abs(d5))) + '</small>' : '') + '</td>' +
                    '<td class="r">' + pct(s.dd.med, 0) + '</td><td class="r">' + Math.round(s.pLoss * 100) + '%</td><td class="r">' + (s.hedge ? Math.round(s.hedge.share * 100) + '%' : '—') + '</td><td class="r">' + (s.hedge ? esc(inr(s.hedge.paid)) : '—') + '</td></tr>';
            }).join('') + '</tbody></table></div><small class="muted">A hedge rarely raises the chance of a big goal — it buys smaller falls and a better worst case when markets crash, at the cost of the premiums. "While Nifty falls" = only in months when the simulated Nifty is under its 10-month average or 8 % below its high. Premiums at ' + (m.state.vixMed != null ? 'India VIX\'s median this year (' + m.state.vixMed.toFixed(1) + ')' : esc(m.volSrc)) + ', × 1.3 in the falling months.</small>';
    }

    // ── the backtest on Nifty's long history ──
    function paintBacktest(box) {
        var el = box.querySelector('.ph-bt'); if (!el) return;
        if (BT.res) { el.innerHTML = btHtml(BT.res); return; }
        if (BT.err) { el.innerHTML = '<p class="muted">' + esc(BT.err) + '</p>'; return; }
        if (BT.loading || !window.ISXS || !ISXS.benchLong) { if (!window.ISXS) el.innerHTML = '<p class="muted">The long history is read in the Sectors tab.</p>'; return; }
        BT.loading = true;
        ISXS.benchLong(16).then(function (s) {
            BT.loading = false;
            if (!s || !s.d || s.d.length < 600) { BT.err = 'Nifty\'s long history could not be read yet.'; }
            else { try { BT.res = HE.backtest(s.c, s.d, {}); } catch (e) { BT.err = e.message; } }
            if (OPENBOX && OPENBOX.box.isConnected) { var b2 = OPENBOX.box.querySelector('.ph-bt'); if (b2) b2.innerHTML = BT.res ? btHtml(BT.res) : '<p class="muted">' + esc(BT.err) + '</p>'; }
        }, function (e) { BT.loading = false; BT.err = 'Nifty\'s long history could not be read: ' + (e && e.message || e); paintBacktest(box); });
    }
    function btHtml(b) {
        var S3 = b.stats, k3 = [['none', 'No hedge'], ['always', 'Always hedged'], ['signal', 'Hedged on the signal']];
        var W = 520, Hh = 170, pl = 40, pr = 8, pt = 8, pb = 22, rows = b.rows, lo = Infinity, hi = -Infinity;
        rows.forEach(function (r) { ['none', 'always', 'signal'].forEach(function (k) { lo = Math.min(lo, Math.log(r[k])); hi = Math.max(hi, Math.log(r[k])); }); });
        var x = function (i) { return pl + (W - pl - pr) * i / Math.max(1, rows.length - 1); }, y = function (v) { return pt + (Hh - pt - pb) * (1 - (Math.log(v) - lo) / (hi - lo || 1)); };
        var col = { none: '#94a3b8', always: '#f47230', signal: '#0f766e' };
        var ln = function (k) { return rows.map(function (r, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(r[k]).toFixed(1); }).join(''); };
        var hedged = rows.map(function (r, i) { return r.cover > 0 ? '<rect x="' + x(i - 1 < 0 ? 0 : i - 1).toFixed(1) + '" y="' + pt + '" width="' + Math.max(1, x(i) - x(Math.max(0, i - 1))).toFixed(1) + '" height="' + (Hh - pt - pb) + '" fill="#0f766e" opacity="' + (r.cover >= 1 ? 0.1 : 0.05) + '"/>' : ''; }).join('');
        var yt = [1, 2, 4, 8, 16].filter(function (v) { return Math.log(v) >= lo - 1e-9 && Math.log(v) <= hi + 1e-9; });
        var y0 = new Date(b.from * DAYMS).getUTCFullYear(), y1 = new Date(b.to * DAYMS).getUTCFullYear();
        return '<div class="ph-two"><div><svg class="ph-btc" viewBox="0 0 ' + W + ' ' + Hh + '" role="img" aria-label="₹1 in Nifty: no hedge, always hedged, hedged on the signal">' + hedged +
            yt.map(function (v) { return '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#eef2f7"/><text x="' + (pl - 5) + '" y="' + (y(v) + 3) + '" font-size="10" text-anchor="end" fill="#64748b">₹' + v + '</text>'; }).join('') +
            ['none', 'always', 'signal'].map(function (k) { return '<path d="' + ln(k) + '" fill="none" stroke="' + col[k] + '" stroke-width="' + (k === 'signal' ? 2.4 : 1.6) + '"/>'; }).join('') +
            '<text x="' + pl + '" y="' + (Hh - 6) + '" font-size="10" fill="#64748b">' + y0 + '</text><text x="' + (W - pr) + '" y="' + (Hh - 6) + '" font-size="10" text-anchor="end" fill="#64748b">' + y1 + '</text></svg>' +
            '<div class="ph-leg">' + k3.map(function (k) { return '<span><i style="background:' + col[k[0]] + '"></i>' + k[1] + '</span>'; }).join('') + '<span><i style="background:#0f766e;opacity:.25"></i>months the signal hedged</span></div></div>' +
            '<div><div class="sx-scroll"><table class="sx-rt ph-btt"><thead><tr><th></th><th class="r">Growth a year</th><th class="r">Worst fall</th><th class="r">Worst month</th><th class="r">Insurance a year</th></tr></thead><tbody>' +
            k3.map(function (k) { var s = S3[k[0]]; return '<tr><td><i class="ph-dot" style="background:' + col[k[0]] + '"></i>' + k[1] + '</td><td class="r"><b>' + pct(s.cagr, 1) + '</b></td><td class="r down">' + pct(s.maxDD, 0) + '</td><td class="r down">' + pct(s.worst, 1) + '</td><td class="r">' + (k[0] === 'none' ? '—' : pct(s.costYr, 1)) + '</td></tr>'; }).join('') +
            '</tbody></table></div><ul class="ph-off"><li><i class="fas fa-calendar"></i> ' + b.n + ' months, ' + y0 + '–' + y1 + ' · the signal hedged ' + Math.round(b.hedgedShare * 100) + ' % of them</li>' +
            '<li><i class="fas fa-bolt"></i> Months Nifty fell 7 %+: ' + b.crashes.n + ' — the signal was hedged in ' + b.crashes.caught + '</li>' +
            '<li><i class="fas fa-arrow-trend-up"></i> Rallies of 5 %+ while hedged (the price of being careful): ' + b.upMiss + '</li></ul>' +
            '<small class="muted">Premiums from Nifty\'s own 20-day swings × 1.2 with the skew (no India VIX that far back); no brokerage. Past behaviour, not a promise.</small></div></div>';
    }
    function settingsDialog() {
        C.modal({
            title: 'Hedge settings', html: '<div class="pl-setg"><label>Nifty lot size (units)<input class="pl-in" data-h="lot" type="number" min="1" step="1" value="' + S.lot + '"></label>' +
                '<label>Tax on hedge profits (futures &amp; options = business income, your slab) %<input class="pl-in" data-h="fo" type="number" min="0" max="45" step="1" value="' + S.fo + '"></label></div>' +
                '<p class="muted">NSE revises the Nifty lot size from time to time — check the current one. Option prices on this page are a model (Black–Scholes on India VIX with a simple skew), not quotes.</p>',
            buttons: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', click: function (close, back) {
                each(back, '[data-h]', function (i) { var v = +i.value; if (isFinite(v) && v >= 0) S[i.getAttribute('data-h')] = v; });
                if (!(S.lot >= 1)) S.lot = 65;
                save(); if (OPENBOX && OPENBOX.box.isConnected) paintCard(OPENBOX.box, OPENBOX.R, OPENBOX.ctx);
            } }]
        });
    }
    /** A chip for the plan's headline: the hedge signal now. */
    function chip() {
        var m = market(); if (!m) return '';
        var g = HE.signal({ state: m.state, breadth: m.breadth });
        return '<a href="#" class="ph-chip t' + g.level.tone + '" title="' + esc(g.level.t) + '"><i class="fas fa-shield-halved"></i> Hedge signal: <b>' + esc(g.level.n) + '</b> ' + g.score + '</a>';
    }

    // ─────────────── paper hedges on a tracked plan ───────────────
    function nowCtx() {
        var m = market(); if (!m) return null;
        return { day: m.day, spot: m.spot, sig: m.sig, r: HE.DEF.r, q: HE.DEF.q, m: m };
    }
    /** What the open hedges of a book are worth now (₹). */
    function openValue(b) {
        var n = nowCtx(); if (!n || !b || !b.openHedges) return 0;
        return b.openHedges.reduce(function (a, h) { return a + HE.valueNow(legsOf(h.open), n); }, 0);
    }
    function legsOf(o) { return { k: o.k, legs: o.legs, units: o.units, expiry: o.expiry, paid: o.paid }; }
    /** The value of an open hedge on day i of the Sectors calendar (for the plan's daily value). */
    function valueAt(open, i) {
        var m = market(); if (!m || m.c[i] == null) return null;
        var v = m.vix && m.vix[i] != null ? m.vix[i] / 100 : m.sig;
        return HE.valueNow(legsOf(open), { day: m.days[i], spot: m.c[i], sig: v });
    }
    function trackerPanel(box, pl, t, api) {
        if (!box) return;
        var n = nowCtx(), p = pl.p, active = pl.status === 'ACTIVE';
        if (!n) { box.innerHTML = ''; return; }
        var b = t.book, beta = api.beta(p), g = HE.signal({ state: n.m.state, breadth: n.m.breadth }), lv = g.level;
        var open = b.openHedges || [], closed = (b.hedges || []).filter(function (h) { return h.close; });
        var rowsO = open.map(function (h) {
            var o = h.open, ex = HE.hedgeExit(legsOf(o), { day: n.day, spot: n.spot, sig: n.sig, score: g.score, s50: n.m.state.s50 });
            return '<tr><td><b>' + esc(o.n) + '</b><br><small class="muted">' + esc(o.desc || '') + '</small></td><td>' + esc(dayDate(o.day)) + '<br><small class="muted">Nifty ' + num(o.spot) + '</small></td><td>' + esc(dayDate(o.expiry)) + '<br><small class="muted">' + Math.max(0, ex.daysLeft) + ' days left</small></td>' +
                '<td class="r">' + esc(inr(o.paid)) + '</td><td class="r">' + esc(inr(ex.value)) + '</td><td class="r ' + (ex.pnl >= 0 ? 'up' : 'down') + '"><b>' + esc(inr(ex.pnl)) + '</b>' + (ex.pnlPct != null ? '<br><small>' + pct(ex.pnlPct, 0) + '</small>' : '') + '</td>' +
                '<td class="ph-adv"><span class="ph-act t' + ex.action.tone + '">' + esc(ex.action.n) + '</span> ' + esc(ex.advice[0].t) + '</td>' +
                '<td>' + (active ? '<button class="btn sm" data-hclose="' + esc(o.hid) + '">Close</button>' + (ex.daysLeft > 0 ? ' <button class="btn sm" data-hroll="' + esc(o.hid) + '">Roll</button>' : '') : '') + '</td></tr>';
        }).join('');
        box.innerHTML = '<div class="sx-h pl-sub2"><b><i class="fas fa-shield-halved"></i> Protect</b><span class="ph-chip t' + lv.tone + '">Hedge signal: <b>' + esc(lv.n) + '</b> ' + g.score + '</span><span class="muted">' + esc(lv.t) + '</span><span class="sp"></span>' +
            (active ? '<button class="btn sm btn-primary ph-open"><i class="fas fa-shield-halved"></i> ' + (p.kind === 'real' ? 'Record a hedge' : 'Paper-hedge') + '</button>' : '') + '</div>' +
            (open.length ? '<div class="sx-scroll"><table class="sx-rt ph-ht"><thead><tr><th>Hedge</th><th>Opened</th><th>Expiry</th><th class="r">Paid</th><th class="r">Worth now</th><th class="r">Profit</th><th>What to do</th><th></th></tr></thead><tbody>' + rowsO + '</tbody></table></div>'
                : '<p class="muted">No hedge open. ' + (g.score >= 50 ? 'The signal says ' + esc(lv.n.toLowerCase()) + ' — protect ' + Math.round(g.cover * 100) + ' % of the plan.' : 'None needed while the signal is under 50.') + '</p>') +
            (closed.length ? '<small class="muted">Closed hedges: ' + closed.length + ' · profit ' + esc(inr(b.hedgePL)) + ' · tax estimate ' + esc(inr(b.hedgeTax)) + ' (at ' + Math.round((api.fo || 0.3) * 100) + ' %)</small>' : '');
        var ob = box.querySelector('.ph-open'); if (ob) ob.onclick = function () { openDialog(pl, t, api); };
        each(box, '[data-hclose]', function (x) { x.onclick = function () { closeDialog(pl, x.getAttribute('data-hclose'), api, false); }; });
        each(box, '[data-hroll]', function (x) { x.onclick = function () { closeDialog(pl, x.getAttribute('data-hroll'), api, true); }; });
    }
    /** Signals the tracker adds: a hedge that is due, an open hedge whose exit advice is not "hold". */
    function trackerSignals(pl, t) {
        var n = nowCtx(); if (!n || pl.status !== 'ACTIVE' || !t.book) return [];
        var g = HE.signal({ state: n.m.state, breadth: n.m.breadth }), out = [], open = t.book.openHedges || [];
        if (g.score >= 50 && !open.length) out.push({ k: 'hedge', tone: -1, t: 'Hedge signal ' + g.score + ' (' + g.level.n + ') — protect ' + Math.round(g.cover * 100) + ' % of the plan' });
        open.forEach(function (h) {
            var ex = HE.hedgeExit(legsOf(h.open), { day: n.day, spot: n.spot, sig: n.sig, score: g.score, s50: n.m.state.s50 });
            if (ex.action.k !== 'hold') out.push({ k: 'hedgeexit', hid: h.open.hid, tone: ex.action.tone, t: h.open.n + ': ' + ex.advice[0].t });
        });
        return out;
    }
    function openDialog(pl, t, api, pre) {
        var n = nowCtx(); if (!n) return;
        var p = pl.p, paper = p.kind !== 'real', beta = api.beta(p), g = HE.signal({ state: n.m.state, breadth: n.m.breadth });
        var cover = pre && pre.cover != null ? pre.cover : g.cover || 1, months = pre && pre.months || +S.months, otm = pre && pre.otm != null ? pre.otm : +S.otm;
        var all = HE.strategies({ spot: n.spot, value: t.value, beta: beta, sig: n.sig, cover: cover, months: months, otm: otm, lot: +S.lot }).filter(function (x) { return x.k !== 'cash'; });
        var k0 = pre && pre.k || g.pick || 'put';
        if (k0 === 'cash') k0 = 'put';
        var dlg = C.modal({
            title: (paper ? 'Paper-hedge — ' : 'Record a hedge — ') + pl.name, wide: true,
            html: '<p class="muted">Nifty ' + num(n.spot) + ' · ' + esc(n.m.volSrc) + ' · the plan is worth ' + esc(inr(t.value)) + ' with beta ' + beta.toFixed(2) + '. ' + (paper ? 'Bought at the model price (Black–Scholes); real premiums differ.' : 'Enter the premiums you actually paid / received a unit.') + '</p>' +
                '<div class="ph-cards ph-dlgc">' + all.map(function (x) { return '<button class="ph-card' + (x.k === k0 ? ' on' : '') + '" data-dk="' + x.k + '"><div class="ph-ch"><i class="fas ' + x.ic + '"></i><b>' + esc(x.n) + '</b>' + (x.k === g.pick ? '<span class="ph-rec">Fits now</span>' : '') + '</div><small class="ph-legs">' + esc(legsText(x)) + '</small><div class="ph-kv"><span>Cost</span><b>' + (x.k === 'fut' ? 'no premium' : esc(inr(x.cost))) + '</b><span>' + (x.k === 'fut' ? 'margin ' + inr(x.margin) : pct(x.costPct, 2) + ' of the plan') + '</span></div></button>'; }).join('') + '</div>' +
                '<div class="ph-dlegs"></div>',
            buttons: [{ label: 'Cancel' }, { label: paper ? 'Buy on paper' : 'Record the hedge', kind: 'primary', click: function (close, back) {
                var x = all.filter(function (s) { return s.k === cur; })[0]; if (!x) return false;
                var legs = x.legs.map(function (l, j) { var inp = back.querySelector('[data-lp="' + j + '"]'); return Object.assign({}, l, { prem: inp ? +inp.value : l.prem }); });
                if (legs.some(function (l) { return !(l.prem >= 0); })) { C.toast('Check the premiums', 'err'); return false; }
                var paid = legs.reduce(function (a, l) { return a + (l.side === 'buy' ? 1 : -1) * (l.prem || 0); }, 0) * x.units;
                var hid = 'h' + Date.now().toString(36), exp = n.day + Math.round(x.months * 30.4);
                var tr = { day: n.day, side: 'HEDGE_OPEN', hid: hid, k: x.k, n: x.n, desc: legsText(Object.assign({}, x, { legs: legs })), legs: legs, lots: x.lots, units: x.units, paid: Math.round(paid * 100) / 100, cost: 40 * Math.max(1, legs.length), expiry: exp, spot: n.spot, sig: n.sig, why: pre && pre.why || 'Hedge signal ' + g.score };
                api.addTrades(pl, (pre && pre.close ? [pre.close] : []).concat([tr]), (pre && pre.close ? 'Rolled — ' : 'Hedge opened — ') + x.n);
            } }]
        });
        var cur = k0;
        function legsBox() {
            var x = all.filter(function (s) { return s.k === cur; })[0], el = dlg.el.querySelector('.ph-dlegs');
            el.innerHTML = '<p><b>' + esc(x.n) + '</b> — ' + esc(x.t) + '</p><table class="sx-rt"><thead><tr><th>Leg</th><th class="r">Units</th><th class="r">Premium a unit</th></tr></thead><tbody>' +
                x.legs.map(function (l, j) { return '<tr><td>' + (l.side === 'buy' ? 'Buy ' : 'Sell ') + (l.type === 'fut' ? 'NIFTY futures at ' + num(l.F) : 'NIFTY ' + num(l.K) + ' ' + (l.type === 'put' ? 'PE' : 'CE')) + '</td><td class="r">' + x.units + '</td><td class="r">' + (l.type === 'fut' ? '—' : '<input class="pl-in xs" data-lp="' + j + '" type="number" step="0.05" value="' + l.prem.toFixed(2) + '"' + (paper ? ' disabled' : '') + '>') + '</td></tr>'; }).join('') +
                '</tbody></table>' + (x.size.note ? '<p class="ph-note"><i class="fas fa-circle-info"></i> ' + esc(x.size.note) + '</p>' : '');
        }
        each(dlg.el, '[data-dk]', function (b) { b.onclick = function () { cur = b.getAttribute('data-dk'); each(dlg.el, '[data-dk]', function (y) { y.classList.toggle('on', y === b); }); legsBox(); }; });
        legsBox();
    }
    function closeDialog(pl, hid, api, roll) {
        var n = nowCtx(), b = api.book(pl.p), h = (b.hedges || []).filter(function (x) { return x.open.hid === hid && !x.close; })[0];
        if (!n || !h) return;
        var paper = pl.p.kind !== 'real', o = h.open, v = HE.valueNow(legsOf(o), n);
        C.modal({
            title: (roll ? 'Roll — ' : 'Close — ') + o.n,
            html: '<p>' + esc(o.desc || '') + '</p><div class="pl-setg"><label>' + (paper ? 'Worth now (the model price at Nifty ' + num(n.spot) + ')' : 'What you sold it for (₹, all units; negative if you paid to close)') +
                '<input class="pl-in ph-cv" type="number" step="1" value="' + Math.round(v) + '"' + (paper ? ' disabled' : '') + '></label></div>' +
                '<p class="muted">Paid ' + esc(inr(o.paid)) + ' when opened. Profit or loss goes to the trade book; tax on hedge profits is estimated at ' + S.fo + ' %.' + (roll ? ' Then the same hedge for the next ' + (o.legs[0] && o.legs[0].T > 0.2 ? '3 months' : 'month') + ' at today\'s strikes.' : '') + '</p>',
            buttons: [{ label: 'Cancel' }, { label: roll ? 'Close & roll' : (paper ? 'Close on paper' : 'Record the close'), kind: 'primary', click: function (close, back) {
                var val = +back.querySelector('.ph-cv').value; if (!isFinite(val)) { C.toast('Check the value', 'err'); return false; }
                var ct = { day: n.day, side: 'HEDGE_CLOSE', hid: hid, value: Math.round(val * 100) / 100, cost: 40 * Math.max(1, (o.legs || []).length), why: roll ? 'Roll' : 'Closed by you' };
                if (!roll) { api.addTrades(pl, [ct], 'Hedge closed — ' + inr(val - o.paid)); return; }
                setTimeout(function () { openDialog(pl, api.track(pl), api, { k: o.k, months: o.legs[0] && o.legs[0].T > 0.2 ? 3 : 1, otm: o.legs[0] && o.legs[0].K ? Math.max(0.01, 1 - Math.round(o.legs[0].K / o.spot * 100) / 100) : +S.otm, close: ct, why: 'Rolled' }); }, 0);
            } }]
        });
    }
    /** Closing a plan: every open hedge is closed at its value now. */
    function closeAll(b) {
        var n = nowCtx(); if (!n || !b || !b.openHedges) return [];
        return b.openHedges.map(function (h) { return { day: n.day, side: 'HEDGE_CLOSE', hid: h.open.hid, value: Math.round(HE.valueNow(legsOf(h.open), n) * 100) / 100, cost: 40 * Math.max(1, (h.open.legs || []).length), why: 'Close' }; });
    }

    return { paintCard: paintCard, chip: chip, market: market, trackerPanel: trackerPanel, trackerSignals: trackerSignals, openValue: openValue, valueAt: valueAt, closeAll: closeAll, openDialog: openDialog,
        settings: function () { return S; }, state: function () { return { S: S, BT: BT, HIST: HIST, SIMS: SIMS }; } };
})();
