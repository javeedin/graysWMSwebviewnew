/*
 * Internet Search — Buy & sell planner · backtest (window.ISPB). Loaded after is-plan-hedge.js, before is-plan.js.
 *   Had you bought this plan's stocks on a past day (1 month … 10 years ago, or any date), what would they be worth today:
 *   - three ways side by side — buy once on that day, average every month (the same money in monthly buys), average down
 *     (half on that day, more of a stock each time it falls another n % below your last buy) — each against the same buys in
 *     Nifty and in the plan's own sectors (their index), with the return a year, the deepest fall, and after tax if sold today;
 *   - every stock: how many buys, the first price, the average cost it came to, the value today — and its chart with the buys
 *     and the average cost;
 *   - had you started on any day: the return to today of buying once and of averaging, for every start day — click one.
 *   Prices: the Sectors tab's two years; older days from the long history kept on this PC (read once, w2_sx_lh).
 * Hindsight: these stocks were picked with today's data, so the past flatters them — the page says so. Information, not advice.
 */
window.ISPB = (function () {
    'use strict';
    var E = window.ISE, X = window.ISXE, P = window.ISPE, esc = E.esc;
    var KEY = 'is.bt.v1', DAYMS = 86400000;
    var FROMS = [['1m', '1 month', 1], ['3m', '3 months', 3], ['6m', '6 months', 6], ['1y', '1 year', 12], ['2y', '2 years', 24], ['3y', '3 years', 36], ['5y', '5 years', 60], ['10y', '10 years', 120]];
    var WAYS = [
        { k: 'once', n: 'Buy once', ic: 'fa-bullseye', t: 'All the money on that day, in the plan\'s mix' },
        { k: 'monthly', n: 'Average every month', ic: 'fa-calendar-days', t: 'The same money spread over monthly buys (like a SIP)' },
        { k: 'dips', n: 'Average down on dips', ic: 'fa-arrow-trend-down', t: 'Part on that day, more of a stock each time it falls further below your last buy' }
    ];
    var COL = { once: '#257de0', monthly: '#6a4ce2', dips: '#f47230', nifty: '#475569', sect: '#b7791f', dep: '#94a3b8', price: '#0f172a', avg: '#00a37a' };
    var S = load(), CACHE = {};

    function load() {
        var d = { from: '1y', date: '', way: 'once', n: 12, dip: 10, first: 50, more: 3, rest: 12, topups: true, hide: {}, open: '' };
        try { var o = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; Object.keys(o).forEach(function (k) { d[k] = o[k]; }); } catch (e) { /* defaults */ }
        if (!d.hide || typeof d.hide !== 'object') d.hide = {};
        return d;
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* full */ } }
    function inr(v, full) { return P.inr(v, full); }
    function pct(v, d) { return P.pct(v, d); }
    function sp(v, d) { return v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : '') + pct(v, d == null ? 1 : d); }
    function sm(v) { return v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : '') + inr(v); }
    function cls(v) { return v == null ? '' : v > 0.0005 ? 'up' : v < -0.0005 ? 'down' : ''; }
    function code(sym) { return String(sym).replace(/\.(NS|BO)$/, ''); }
    function each(box, sel, fn) { if (box) Array.prototype.forEach.call(box.querySelectorAll(sel), fn); }
    function dayDate(day) { return new Date(day * DAYMS).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); }
    function monShort(day) { return new Date(day * DAYMS).toLocaleDateString([], { month: 'short', year: 'numeric', timeZone: 'UTC' }); }
    function iso(day) { return new Date(day * DAYMS).toISOString().slice(0, 10); }
    function fromIso(s) { var t = Date.parse(String(s || '') + 'T12:00:00Z'); return isFinite(t) ? Math.floor(t / DAYMS) : null; }
    function wayOf(k) { return WAYS.filter(function (w) { return w.k === k; })[0] || WAYS[0]; }
    function today(D) { return D.cal.days[D.cal.days.length - 1]; }
    function span(a, b) { var m = Math.round((b - a) / 30.4375); return m < 1 ? Math.max(1, b - a) + ' days' : P.months(m); }
    /** The day the backtest starts: the chosen date, else today − the chosen months. */
    function startDay(D) {
        var t = today(D);
        if (S.from === 'date') { var d = fromIso(S.date); if (d != null) return Math.min(d, t - 7); }
        var f = FROMS.filter(function (x) { return x[0] === S.from; })[0] || FROMS[3];
        return P.addMonths(t, -f[2]);
    }

    // ─────────────── prices on one calendar ───────────────
    function series(ctx, sd) {
        var D = ctx.D, cal = D.cal, syms = Object.keys(ctx.mix).filter(function (s) { return ctx.mix[s] > 0; }).sort();
        if (sd >= cal.days[0] + 3) {
            var key = 'S|' + D.key + '|' + syms.join(',');
            if (CACHE[key]) return Promise.resolve(CACHE[key]);
            var px = {}, sec = {}, st = window.ISX && ISX.state ? ISX.state() : null;
            syms.forEach(function (s) { var h = D.H[s]; px[s] = h && h.s ? X.alignTo(cal.days, h.s) : null; });
            if (st && st.RES) Object.keys(st.RES).forEach(function (k) { var r = st.RES[k]; if (r && r.c && r.c.length === cal.days.length) sec[k] = r.c; });
            return Promise.resolve(CACHE[key] = { days: cal.days, bench: cal.bench, px: px, sec: sec, long: false, fails: [] });
        }
        if (!window.ISXS || !ISXS.longFor) return Promise.reject(new Error('The long price history is not available on this page.'));
        var years = Math.max(3, Math.ceil((today(D) - sd) / 365.25) + 1), key2 = 'L|' + years + '|' + D.key + '|' + syms.join(',');
        if (CACHE[key2]) return Promise.resolve(CACHE[key2]);
        return ISXS.longFor(syms, years).then(function (r) { r.long = true; CACHE[key2] = r; return r; });
    }
    /** The plan's sectors as "stocks": each sector series rebased to 100 at the start, its share = the plan's stocks in it. */
    function sectorMix(ctx, ser, s0) {
        var w = {}, px = {}, tot = 0, cov = 0;
        Object.keys(ctx.mix).forEach(function (s) {
            var x = ctx.mix[s]; if (!(x > 0)) return; tot += x;
            var k = (ctx.meta[s] || {}).k, c = k && ser.sec[k];
            if (!c) return;
            var b = null; for (var i = s0; i < Math.min(c.length, s0 + 6); i++) if (c[i] > 0) { b = c[i]; break; }
            if (!b) return;
            if (!px[k]) px[k] = c.map(function (v) { return v > 0 ? v / b * 100 : null; });
            w[k] = (w[k] || 0) + x; cov += x;
        });
        if (!tot || cov < tot * 0.85) return null;
        Object.keys(w).forEach(function (k) { w[k] *= tot / cov; });
        return { w: w, px: px };
    }
    function compute(ctx, ser, s0) {
        var key = [ctx.key, ser.days.length, ser.days[ser.days.length - 1], s0, S.n, S.dip, S.first, S.more, S.rest, S.topups ? 1 : 0, ctx.amount, ctx.monthly || 0, JSON.stringify(ctx.mix)].join('|');
        if (CACHE.res && CACHE.res.key === key) return CACHE.res;
        var o = { days: ser.days, px: ser.px, bench: ser.bench, w: ctx.mix, amount: ctx.amount, monthly: S.topups ? ctx.monthly || 0 : 0, start: s0, t: ctx.t, meta: ctx.meta,
            n: +S.n || 0, dip: S.dip / 100, first: S.first / 100, more: +S.more, rest: +S.rest };
        var res = { key: key, ways: {}, sect: {} }, sx = sectorMix(ctx, ser, s0);
        WAYS.forEach(function (w) {
            res.ways[w.k] = P.backtest(Object.assign({}, o, { how: w.k }));
            if (sx) res.sect[w.k] = P.backtest(Object.assign({}, o, { how: w.k, px: sx.px, w: sx.w, meta: {} }));
        });
        res.curve = P.startCurve({ days: ser.days, px: ser.px, bench: ser.bench, w: ctx.mix, n: +S.n > 0 ? +S.n : 12 });
        CACHE.res = res;
        return res;
    }

    // ─────────────── a line chart: crosshair, tooltip, marks, click ───────────────
    function chart(box, o) {
        var W = Math.max(360, box.clientWidth || 760), H = o.h || 260, pl = o.pl || 74, pr = o.pr || 18, pt = 14, pb = 28, n = o.x.length;
        var lo = Infinity, hi = -Infinity;
        o.series.forEach(function (s) { if (s.off) return; s.v.forEach(function (v) { if (v != null && isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }); });
        (o.marks || []).forEach(function (m) { if (m.v < lo) lo = m.v; if (m.v > hi) hi = m.v; });
        if (o.zero != null) { lo = Math.min(lo, o.zero); hi = Math.max(hi, o.zero); }
        if (!(hi > lo)) { hi = (isFinite(hi) ? hi : 1) * 1.05 + 1; lo = (isFinite(lo) ? lo : 0) * 0.95 - 1; }
        var padv = (hi - lo) * 0.07; hi += padv; lo -= padv;
        var x = function (i) { return pl + (W - pl - pr) * (n > 1 ? i / (n - 1) : 0.5); }, y = function (v) { return pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo)); };
        var step = (hi - lo) / 5, mag = Math.pow(10, Math.floor(Math.log10(step))), nice = [1, 2, 2.5, 5, 10].map(function (k) { return k * mag; }).filter(function (k) { return k >= step; })[0], ticks = [];
        for (var tv = Math.ceil(lo / nice) * nice; tv <= hi; tv += nice) ticks.push(tv);
        var xt = [], nx = Math.max(2, Math.min(7, Math.floor((W - pl - pr) / 110)));
        for (var q = 0; q < nx; q++) xt.push(Math.round((n - 1) * q / (nx - 1)));
        function path(v) {
            var s = '', pen = false;
            for (var i = 0; i < v.length; i++) { if (v[i] == null || !isFinite(v[i])) { pen = false; continue; } s += (pen ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v[i]).toFixed(1); pen = true; }
            return s;
        }
        var svg = '<svg class="pl-fsvg bt-svg" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(o.label || 'chart') + '">' +
            ticks.map(function (t) { return '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(t) + '" y2="' + y(t) + '" class="gr"/><text x="' + (pl - 6) + '" y="' + y(t) + '" class="ax" text-anchor="end" dominant-baseline="central">' + esc(o.fy(t)) + '</text>'; }).join('') +
            (o.zero != null ? '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(o.zero) + '" y2="' + y(o.zero) + '" class="bt-zero"/>' : '') +
            xt.map(function (i) { return '<text x="' + x(i) + '" y="' + (H - 9) + '" class="ax" text-anchor="' + (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle') + '">' + esc(o.fx(i)) + '</text>'; }).join('') +
            (o.vline != null ? '<line x1="' + x(o.vline) + '" x2="' + x(o.vline) + '" y1="' + pt + '" y2="' + (H - pb) + '" class="bt-vl"/>' : '') +
            o.series.filter(function (s) { return !s.off; }).map(function (s) { return '<path d="' + path(s.v) + '" fill="none" stroke="' + s.col + '" stroke-width="' + (s.w || 2) + '"' + (s.dash ? ' stroke-dasharray="' + s.dash + '"' : '') + ' stroke-linejoin="round"/>'; }).join('') +
            (o.marks || []).map(function (m) { return '<circle cx="' + x(m.i).toFixed(1) + '" cy="' + y(m.v).toFixed(1) + '" r="' + (m.r || 4) + '" fill="' + m.col + '" stroke="#fff" stroke-width="2"><title>' + esc(m.title || '') + '</title></circle>'; }).join('') +
            '<line class="cx" x1="0" x2="0" y1="' + pt + '" y2="' + (H - pb) + '" hidden/><rect class="hit" x="' + pl + '" y="' + pt + '" width="' + (W - pl - pr) + '" height="' + (H - pt - pb) + '" fill="transparent"' + (o.onClick ? ' style="cursor:pointer"' : '') + '/></svg><div class="pl-tip bt-tip" hidden></div>';
        box.innerHTML = svg;
        var rect = box.querySelector('.hit'), cx = box.querySelector('.cx'), tip = box.querySelector('.pl-tip');
        function at(e) { var bb = rect.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.round((e.clientX - bb.left) / bb.width * (n - 1)))); }
        rect.addEventListener('mousemove', function (e) {
            var i = at(e);
            cx.setAttribute('x1', x(i)); cx.setAttribute('x2', x(i)); cx.hidden = false;
            tip.hidden = false; tip.innerHTML = o.tip(i);
            var tw = tip.offsetWidth || 260, left = x(i) + 14; if (left + tw > W) left = x(i) - tw - 14;
            tip.style.left = Math.max(0, left) + 'px'; tip.style.top = '14px';
        });
        rect.addEventListener('mouseleave', function () { cx.hidden = true; tip.hidden = true; });
        if (o.onClick) rect.addEventListener('click', function (e) { o.onClick(at(e)); });
    }

    // ─────────────── the card ───────────────
    function head(ctx) {
        return '<div class="sx-h bt-h"><b><i class="fas fa-clock-rotate-left"></i> Backtest — had you bought ' + esc(ctx.what || 'this plan') + ' before</b><span class="muted">' + esc(ctx.sub || 'its stocks in the plan\'s mix, on a day you choose, to today') + '</span></div>';
    }
    function controls(ctx, D, sd) {
        var t = today(D), ways = '<div class="bt-ways">' + WAYS.map(function (w) { return '<button class="bt-way' + (S.way === w.k ? ' on' : '') + '" data-way="' + w.k + '" title="' + esc(w.t) + '"><i class="fas ' + w.ic + '" style="color:' + COL[w.k] + '"></i> ' + esc(w.n) + '</button>'; }).join('') + '</div>';
        function opt(list, v) { return list.map(function (x) { return '<option value="' + x[0] + '"' + (String(x[0]) === String(v) ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join(''); }
        return '<div class="bt-ctl"><span class="bt-lbl">Bought on</span><div class="seg bt-from">' + FROMS.map(function (f) { return '<button data-from="' + f[0] + '" class="' + (S.from === f[0] ? 'on' : '') + '">' + esc(f[1]) + ' ago</button>'; }).join('') + '</div>' +
            '<label class="bt-date' + (S.from === 'date' ? ' on' : '') + '">or the date <input type="date" class="pl-in bt-din" value="' + iso(sd) + '" max="' + iso(t - 7) + '" min="' + iso(P.addMonths(t, -180)) + '"></label></div>' +
            '<div class="bt-ctl b"><span class="bt-lbl">Show</span>' + ways +
            '<details class="bt-set"' + (S.way !== 'once' ? ' open' : '') + '><summary><i class="fas fa-sliders"></i> Averaging settings</summary><div class="bt-setg">' +
            '<label><i class="fas fa-calendar-days" style="color:' + COL.monthly + '"></i> Average every month: spread over <select class="pl-in bt-n">' + opt([[3, '3 monthly buys'], [6, '6 monthly buys'], [12, '12 monthly buys'], [24, '24 monthly buys'], [0, 'a buy every month to today']], S.n) + '</select></label>' +
            '<label><i class="fas fa-arrow-trend-down" style="color:' + COL.dips + '"></i> Average down: first buy <select class="pl-in bt-first">' + opt([[25, '25 %'], [33, '33 %'], [50, '50 %'], [75, '75 %']], S.first) + '</select> of the money, then buy more after another <select class="pl-in bt-dip">' + opt([[5, '5 %'], [8, '8 %'], [10, '10 %'], [15, '15 %'], [20, '20 %']], S.dip) + '</select> fall, up to <select class="pl-in bt-more">' + opt([[1, '1 more buy'], [2, '2 more buys'], [3, '3 more buys'], [4, '4 more buys'], [6, '6 more buys']], S.more) + '</select> a stock; the money not used goes in after <select class="pl-in bt-rest">' + opt([[0, 'never (kept as cash)'], [6, '6 months'], [12, '12 months'], [24, '24 months']], S.rest) + '</select></label>' +
            (ctx.monthly > 0 ? '<label class="bt-chk"><input type="checkbox" class="bt-top"' + (S.topups ? ' checked' : '') + '> Add the plan\'s monthly top-up of ' + esc(inr(ctx.monthly)) + ' (bought in the mix each month)</label>' : '') +
            '</div></details></div>';
    }
    function paint(box, ctx) {
        if (!box) return;
        box._bt = ctx;
        var D = ctx.D;
        if (!D || !D.ready || !D.cal) { box.innerHTML = head(ctx) + '<p class="muted bt-wait">The backtest appears when the sector prices are in.</p>'; return; }
        var syms = Object.keys(ctx.mix).filter(function (s) { return ctx.mix[s] > 0; });
        if (!syms.length) { box.innerHTML = head(ctx) + '<p class="muted">No stocks to backtest.</p>'; return; }
        var sd = startDay(D);
        box.innerHTML = head(ctx) + controls(ctx, D, sd) + '<div class="bt-out"><div class="pl-wait bt-wait"><i class="fas fa-circle-notch fa-spin"></i> ' +
            (sd < D.cal.days[0] + 3 ? 'Reading the long price history of the plan\'s ' + syms.length + ' stocks and Nifty — once, then it is kept on this PC …' : 'Working it out …') + '</div></div>';
        wire(box);
        var run = box._btRun = (box._btRun || 0) + 1;
        series(ctx, sd).then(function (ser) {
            if (box._btRun !== run) return;
            var s0 = -1; for (var i = 0; i < ser.days.length; i++) if (ser.days[i] >= sd) { s0 = i; break; }
            var out = box.querySelector('.bt-out');
            if (s0 < 0 || s0 > ser.days.length - 3 || !(ser.bench && ser.bench[s0] != null || ser.bench.slice(s0, s0 + 5).some(function (v) { return v != null; }))) {
                out.innerHTML = '<p class="pl-bad"><i class="fas fa-triangle-exclamation"></i> No prices for ' + esc(dayDate(sd)) + (ser.days.length ? ' — the history on this PC starts ' + esc(dayDate(ser.days[0])) : '') + '. Choose a later date.</p>';
                return;
            }
            var res = compute(ctx, ser, s0);
            box._btData = { ser: ser, s0: s0, res: res, sd: sd };
            draw(box);
        }, function (e) {
            if (box._btRun !== run) return;
            box.querySelector('.bt-out').innerHTML = '<p class="pl-bad"><i class="fas fa-triangle-exclamation"></i> ' + esc(e && e.message || 'The prices could not be read') + ' <button class="btn sm bt-retry">Try again</button></p>';
            var b = box.querySelector('.bt-retry'); if (b) b.onclick = function () { paint(box, ctx); };
        });
    }
    function repaint(box) { CACHE.res = null; paint(box, box._bt); }
    function wire(box) {
        each(box, '[data-from]', function (b) { b.onclick = function () { S.from = b.getAttribute('data-from'); S.open = ''; save(); repaint(box); }; });
        var din = box.querySelector('.bt-din');
        if (din) din.onchange = function () { if (fromIso(din.value) == null) return; S.from = 'date'; S.date = din.value; S.open = ''; save(); repaint(box); };
        each(box, '[data-way]', function (b) {
            b.onclick = function () {
                setWay(box, b.getAttribute('data-way'));
            };
        });
        function sel(c, k) { var s = box.querySelector(c); if (s) s.onchange = function () { S[k] = +s.value; save(); repaint(box); }; }
        sel('.bt-n', 'n'); sel('.bt-dip', 'dip'); sel('.bt-first', 'first'); sel('.bt-more', 'more'); sel('.bt-rest', 'rest');
        var tp = box.querySelector('.bt-top'); if (tp) tp.onchange = function () { S.topups = tp.checked; save(); repaint(box); };
    }
    /** Show one way: its button and card lit, its settings open when it has some. */
    function setWay(box, k) {
        S.way = k; S.open = ''; save();
        each(box, '.bt-ways [data-way]', function (x) { x.classList.toggle('on', x.getAttribute('data-way') === k); });
        var set = box.querySelector('.bt-set'); if (set && k !== 'once') set.open = true;
        if (box._btData) draw(box);
    }
    function ann(r) { var yrs = (r.end - r.start) / 365.25; return yrs >= 0.95 && r.xirr != null ? pct(r.xirr, 1) + ' a year' : 'in ' + span(r.start, r.end); }
    function wayCard(w, r, sx, best) {
        if (!r) return '';
        var nv = r.nifty, beat = r.value - nv.value;
        var extra = w.k === 'monthly' ? r.done.k + ' of ' + r.done.of + ' monthly buys' + (r.done.k < r.done.of ? ' — the rest still in cash' : '')
            : w.k === 'dips' ? (r.dipBuys ? r.dipBuys + ' more buy' + (r.dipBuys === 1 ? '' : 's') + ' on dips' : 'no ' + S.dip + ' % fall after a buy') +
                (r.restAt ? ' · the rest put in ' + monShort(r.restAt) : r.unused > 1 ? ' · ' + inr(r.unused) + (r.waiting ? ' still waiting in cash' : ' never used') : '')
                : r.buys + ' buys on ' + dayDate(r.start);
        return '<button class="bt-card' + (S.way === w.k ? ' on' : '') + '" data-way="' + w.k + '" style="--c:' + COL[w.k] + '">' + (best ? '<span class="bt-best">Best</span>' : '') +
            '<span class="bt-cn"><i class="fas ' + w.ic + '"></i> ' + esc(w.n) + '</span><b class="bt-cv">' + esc(inr(r.value)) + '</b>' +
            '<span class="bt-cg ' + cls(r.gain) + '">' + esc(sm(r.gain)) + ' · ' + sp(r.ret) + '</span>' +
            '<small>' + esc(ann(r)) + ' · deepest fall ' + pct(r.maxDD, 0) + '</small>' +
            '<small>after tax if sold today ' + esc(inr(r.afterTax.value)) + '</small>' +
            '<small class="' + cls(beat) + '">vs Nifty (same buys) ' + esc(sm(beat)) + '</small>' +
            (sx ? '<small class="' + cls(r.value - sx.value) + '">vs its sectors ' + esc(sm(r.value - sx.value)) + '</small>' : '') +
            '<small class="muted">' + esc(extra) + '</small></button>';
    }
    function draw(box) {
        var ctx = box._bt, dd = box._btData, res = dd.res, ser = dd.ser, s0 = dd.s0, out = box.querySelector('.bt-out');
        var r = res.ways[S.way] || res.ways.once, w = wayOf(r.how), sx = res.sect[r.how];
        var bestK = WAYS.map(function (x) { return res.ways[x.k]; }).filter(Boolean).sort(function (a, b) { return b.value - a.value; })[0].how;
        var o1 = res.ways.once, nOnce = o1.niftyOnce, dep = r.deposits;
        var lead = 'Put <b>' + esc(inr(ctx.amount)) + '</b> in on <b>' + esc(dayDate(o1.start)) + '</b>' + (S.topups && ctx.monthly > 0 ? ' (+ ' + esc(inr(ctx.monthly)) + ' a month)' : '') +
            ' and it would be worth <b class="' + cls(o1.gain) + '">' + esc(inr(o1.value)) + '</b> today bought once (' + sp(o1.ret) + '), <b class="' + cls(res.ways.monthly.gain) + '">' + esc(inr(res.ways.monthly.value)) + '</b> averaged every month and <b class="' + cls(res.ways.dips.gain) + '">' + esc(inr(res.ways.dips.value)) + '</b> averaging down on dips' +
            ' — against <b>' + esc(inr(nOnce.value)) + '</b> in Nifty (' + sp(nOnce.ret) + '). ' + esc(span(o1.start, o1.end)) + ' to ' + esc(dayDate(o1.end)) + '.';
        var cards = '<div class="bt-cards">' + WAYS.map(function (x) { return wayCard(x, res.ways[x.k], res.sect[x.k], x.k === bestK); }).join('') +
            '<div class="bt-card ref" style="--c:' + COL.nifty + '"><span class="bt-cn"><i class="fas fa-chart-line"></i> Nifty 50</span><b class="bt-cv">' + esc(inr(nOnce.value)) + '</b><span class="bt-cg ' + cls(nOnce.gain) + '">' + esc(sm(nOnce.gain)) + ' · ' + sp(nOnce.ret) + '</span>' +
            '<small>' + esc(ann({ start: o1.start, end: o1.end, xirr: nOnce.xirr })) + '</small><small class="muted">all the money in Nifty the day it came in</small></div>' +
            (res.sect.once ? '<div class="bt-card ref" style="--c:' + COL.sect + '"><span class="bt-cn"><i class="fas fa-layer-group"></i> The same sectors</span><b class="bt-cv">' + esc(inr(res.sect.once.value)) + '</b><span class="bt-cg ' + cls(res.sect.once.gain) + '">' + esc(sm(res.sect.once.gain)) + ' · ' + sp(res.sect.once.ret) + '</span>' +
                '<small>' + esc(ann(res.sect.once)) + '</small><small class="muted">the plan\'s sectors (their index) in the same shares, bought once — the fair test of the stock picks</small></div>' : '') + '</div>';
        var hind = '<div class="bt-hind"><i class="fas fa-eye"></i><span><b>Hindsight:</b> these stocks were picked today, partly because they have done well — so the past flatters them. A plan made on ' + esc(dayDate(o1.start)) + ' would have picked other stocks. ' +
            (res.sect.once ? 'The fairer test is against <b>the same sectors</b>: the picks beat them by ' + esc(sm(o1.value - res.sect.once.value)) + ' bought once.' : 'Compare with Nifty, and read it as how the stocks behaved, not as proof the plan works.') + '</span></div>';
        out.innerHTML = '<p class="bt-lead">' + lead + '</p>' + cards + hind +
            '<div class="sx-h bt-sub"><b><i class="fas ' + w.ic + '" style="color:' + COL[w.k] + '"></i> ' + esc(w.n) + ' — the value every day</b><span class="muted">hover for any day · click a name in the legend to hide it</span></div>' +
            '<div class="pl-fanbox bt-main"></div><div class="pl-leg bt-leg"></div>' +
            '<div class="sx-h bt-sub"><b>Every stock — ' + esc(w.n.toLowerCase()) + '</b><span class="muted">click a stock for its buys and average cost</span></div>' +
            '<div class="sx-scroll"><table class="sx-rt bt-tbl"><thead><tr><th>Stock</th><th class="r">Share</th><th class="r">Buys</th><th class="r">First buy</th><th class="r">Average cost</th><th class="r">Now</th><th class="r">Shares</th><th class="r">Value today</th><th class="r">Profit</th><th class="r">Return</th><th></th></tr></thead><tbody>' +
            r.stocks.map(function (s) { return stockRow(s, r) + (S.open === s.sym ? '<tr class="bt-xrow"><td colspan="11"><div class="bt-stock"></div></td></tr>' : ''); }).join('') +
            '</tbody><tfoot><tr><td colspan="7"><b>Cash</b> <span class="muted">' + (r.unused > 1 ? 'incl. ' + esc(inr(r.unused)) + (r.waiting ? ' not in yet' : ' never used') + ' · ' : '') + 'earning ' + pct((ctx.t || {}).cashRate, 1) + ' a year</span></td><td class="r">' + esc(inr(r.cash)) + '</td><td colspan="3"></td></tr>' +
            '<tr><td colspan="7"><b>Total</b> <span class="muted">put in ' + esc(inr(dep)) + ' · costs ' + esc(inr(r.costs, true)) + ' · tax if sold today ' + esc(inr(r.afterTax.tax)) + '</span></td><td class="r"><b>' + esc(inr(r.value)) + '</b></td><td class="r ' + cls(r.gain) + '"><b>' + esc(sm(r.gain)) + '</b></td><td class="r ' + cls(r.ret) + '">' + sp(r.ret) + '</td><td></td></tr></tfoot></table></div>' +
            (r.notes.length ? '<ul class="pl-notes bt-notes">' + r.notes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
            '<div class="sx-h bt-sub"><b><i class="fas fa-calendar-check"></i> Had you started on any day</b><span class="muted">the return to today for each start day · click to start there</span></div>' +
            '<div class="pl-fanbox bt-curve"></div><div class="pl-leg bt-cleg"></div><p class="bt-cstat"></p>' +
            '<p class="bt-foot muted"><i class="fas fa-circle-info"></i> Daily closes from Yahoo Finance (adjusted for splits, dividends not included), whole shares at the day\'s close, ' + pct((ctx.t || {}).cost, 2) + ' costs on every buy, the money waiting earns ' + pct((ctx.t || {}).cashRate, 1) + ' a year; tax if sold today is an estimate (12 months or more = long-term). ' +
            (ser.long ? 'Prices before the last two years come from the long history kept on this PC.' : '') + ' Information, not investment advice.</p>';
        drawMain(box, r, sx, ser, s0);
        drawCurve(box, res.curve, ser, s0);
        if (S.open) { var st = r.stocks.filter(function (s) { return s.sym === S.open; })[0]; if (st) drawStock(box.querySelector('.bt-stock'), st, r, ser, s0); }
        each(out, '[data-way]', function (b) { b.onclick = function () { setWay(box, b.getAttribute('data-way')); }; });
        each(out, '[data-bts]', function (tr) { tr.onclick = function () { var s = tr.getAttribute('data-bts'); S.open = S.open === s ? '' : s; save(); draw(box); }; });
    }
    function stockRow(s, r) {
        var bought = s.qty > 0;
        return '<tr class="bt-srow' + (S.open === s.sym ? ' on' : '') + (bought ? '' : ' pl-rno') + '" data-bts="' + esc(s.sym) + '"><td><b>' + esc(s.n) + '</b> <span class="muted">' + esc(code(s.sym)) + '</span></td><td class="r">' + pct(s.w, 1) + '</td><td class="r">' + s.buys + '</td>' +
            '<td class="r">' + (s.first ? X.num(s.first.price) + ' <small class="muted">' + esc(monShort(s.first.day)) + '</small>' : '—') + '</td>' +
            '<td class="r">' + (s.avg ? X.num(s.avg) + (s.buys > 1 && s.avgCut != null ? ' <small class="' + (s.avgCut < 0 ? 'up' : 'down') + '">' + sp(s.avgCut) + '</small>' : '') : '—') + '</td>' +
            '<td class="r">' + (s.now != null ? X.num(s.now) : '—') + '</td><td class="r">' + (bought ? s.qty : '<span class="muted">not bought</span>') + '</td><td class="r">' + esc(inr(s.value)) + '</td>' +
            '<td class="r ' + cls(s.gain) + '">' + (bought ? esc(sm(s.gain)) : '—') + '</td><td class="r ' + cls(s.ret) + '">' + sp(s.ret) + '</td><td class="r"><i class="fas fa-chevron-' + (S.open === s.sym ? 'up' : 'down') + ' muted"></i></td></tr>';
    }
    function drawMain(box, r, sx, ser, s0) {
        var el = box.querySelector('.bt-main'), dd = box._btData, res = dd.res, n = r.path.length, k = r.how;
        var ser2 = WAYS.map(function (w) { var x = res.ways[w.k]; return { k: w.k, n: w.n, col: COL[w.k], w: w.k === k ? 2.6 : 1.6, v: x.path.map(function (p) { return p.v; }), off: !!S.hide[w.k] }; });
        ser2.push({ k: 'nifty', n: 'Nifty — the same buys', col: COL.nifty, dash: '6 4', w: 1.6, v: r.path.map(function (p) { return p.nifty; }), off: !!S.hide.nifty });
        if (sx) ser2.push({ k: 'sect', n: 'The same sectors', col: COL.sect, dash: '2 3', w: 1.8, v: sx.path.map(function (p) { return p.v; }), off: !!S.hide.sect });
        ser2.push({ k: 'dep', n: 'What you put in', col: COL.dep, dash: '3 3', w: 1.2, v: r.path.map(function (p) { return p.dep; }), off: !!S.hide.dep });
        var byDay = {}; r.trades.forEach(function (t) { if (t.side === 'BUY') (byDay[t.day] = byDay[t.day] || []).push(t); });
        var marks = [], dmax = 0;
        r.path.forEach(function (p, i) { var b = byDay[p.day]; if (b) { var a = b.reduce(function (s, t) { return s + t.qty * t.price; }, 0); dmax = Math.max(dmax, a); marks.push({ i: i, v: p.v, a: a, b: b }); } });
        marks = S.hide[k] ? [] : marks.map(function (m) { return { i: m.i, v: m.v, r: 3 + 4 * Math.sqrt(m.a / (dmax || 1)), col: COL[k], title: dayDate(r.path[m.i].day) + ': ' + m.b.length + ' buy' + (m.b.length === 1 ? '' : 's') + ' · ' + inr(m.a) + ' — ' + m.b.slice(0, 4).map(function (t) { return t.n + ' ' + t.qty + ' @ ' + X.num(t.price); }).join(', ') + (m.b.length > 4 ? ' …' : '') }; });
        chart(el, {
            x: r.path, h: 290, series: ser2, marks: marks, label: 'Value of the plan every day since ' + dayDate(r.start),
            fy: function (v) { return inr(v); }, fx: function (i) { return monShort(r.path[i].day); },
            tip: function (i) {
                var p = r.path[i], b = byDay[p.day];
                return '<b>' + esc(dayDate(p.day)) + '</b>' + ser2.filter(function (s) { return !s.off && s.v[i] != null; }).map(function (s) {
                    var g = s.k !== 'dep' ? s.v[i] - (s.k === 'sect' ? sx.path[i].dep : res.ways[s.k] ? res.ways[s.k].path[i].dep : p.dep) : null;
                    return '<div><i' + (s.dash ? ' class="dash" style="border-color:' + s.col + '"' : ' style="background:' + s.col + '"') + '></i>' + esc(s.n) + ' ' + esc(inr(s.v[i])) + (g != null ? ' <small>(' + esc(sm(g)) + ')</small>' : '') + '</div>';
                }).join('') + (b ? '<div class="bt-tipb">' + esc(b.length + ' buy' + (b.length === 1 ? '' : 's') + ': ' + b.slice(0, 3).map(function (t) { return t.n + ' ' + t.qty; }).join(', ') + (b.length > 3 ? ' …' : '')) + '</div>' : '');
            }
        });
        var leg = box.querySelector('.bt-leg');
        leg.innerHTML = ser2.map(function (s) { return '<span class="bt-lg' + (s.off ? ' off' : '') + '" data-lg="' + s.k + '"><i' + (s.dash ? ' class="dash" style="border-color:' + s.col + '"' : ' style="background:' + s.col + '"') + '></i>' + esc(s.n) + '</span>'; }).join('') +
            '<span class="muted"><i class="bt-dot" style="background:' + COL[k] + '"></i>a buy (bigger = more money)</span>';
        each(leg, '[data-lg]', function (x) { x.onclick = function () { var kk = x.getAttribute('data-lg'); S.hide[kk] = !S.hide[kk]; save(); drawMain(box, r, sx, ser, s0); }; });
    }
    function drawStock(el, s, r, ser, s0) {
        if (!el) return;
        var e = s0 + r.path.length - 1, px = ser.px[s.sym] || [], buys = r.trades.filter(function (t) { return t.side === 'BUY' && t.sym === s.sym; }), price = [], avg = [], cum = 0, q = 0, bi = 0, marks = [];
        for (var i = s0; i <= e; i++) {
            var d = ser.days[i];
            while (bi < buys.length && buys[bi].day <= d) { var t = buys[bi++]; cum += t.qty * t.price; q += t.qty; marks.push({ i: i - s0, v: t.price, r: 5, col: COL[r.how], title: dayDate(t.day) + ': ' + t.qty + ' shares @ ' + X.num(t.price) + ' (' + t.why + ')' }); }
            price.push(px[i] != null ? px[i] : null); avg.push(q > 0 ? cum / q : null);
        }
        var text = !s.first ? s.n + ' was not bought in this window.' :
            s.buys > 1 ? s.buys + ' buys: the first at ' + X.num(s.first.price) + ' on ' + dayDate(s.first.day) + ', the last at ' + X.num(s.last.price) + ' on ' + dayDate(s.last.day) + '. Averaging brought the cost to ' + X.num(s.avg) + ' (' + sp(s.avgCut) + ' against the first buy). Today ' + X.num(s.now) + ': ' + sp(s.ret) + ' on the average cost' + (s.firstRet != null ? ', ' + sp(s.firstRet) + ' on the first buy' : '') + '.'
                : 'Bought once at ' + X.num(s.first.price) + ' on ' + dayDate(s.first.day) + '. Today ' + X.num(s.now) + ': ' + sp(s.ret) + '.';
        el.innerHTML = '<p class="bt-stext"><b>' + esc(s.n) + '</b> — ' + esc(text) + '</p><div class="pl-fanbox bt-sch"></div><div class="pl-leg"><span><i style="background:' + COL.price + '"></i>price</span><span><i class="dash" style="border-color:' + COL.avg + '"></i>your average cost</span><span><i class="bt-dot" style="background:' + COL[r.how] + '"></i>a buy</span></div>';
        chart(el.querySelector('.bt-sch'), {
            x: avg, h: 220, series: [{ k: 'p', n: 'Price', col: COL.price, w: 1.6, v: price }, { k: 'a', n: 'Average cost', col: COL.avg, dash: '6 3', w: 2, v: avg }], marks: marks, label: s.n + ' price, buys and average cost',
            fy: function (v) { return X.num(v, v >= 1000 ? 0 : 1); }, fx: function (i) { return monShort(ser.days[s0 + i]); },
            tip: function (i) {
                var g = price[i] != null && avg[i] != null ? price[i] / avg[i] - 1 : null, b = marks.filter(function (m) { return m.i === i; });
                return '<b>' + esc(dayDate(ser.days[s0 + i])) + '</b><div><i style="background:' + COL.price + '"></i>price ' + (price[i] != null ? X.num(price[i]) : '—') + '</div>' +
                    (avg[i] != null ? '<div><i class="dash" style="border-color:' + COL.avg + '"></i>average cost ' + X.num(avg[i]) + ' <small>(' + sp(g) + ')</small></div>' : '') + b.map(function (m) { return '<div class="bt-tipb">' + esc(m.title) + '</div>'; }).join('');
            }
        });
    }
    function drawCurve(box, cv, ser, s0) {
        var el = box.querySelector('.bt-curve'), leg = box.querySelector('.bt-cleg'), stat = box.querySelector('.bt-cstat');
        if (!cv || !cv.rows.length) { el.innerHTML = '<p class="muted">Not enough history for this.</p>'; return; }
        var rows = cv.rows, sel = 0, best = Infinity;
        rows.forEach(function (x, i) { var d = Math.abs(x.day - ser.days[s0]); if (d < best) { best = d; sel = i; } });
        var nb = +S.n > 0 ? +S.n : 12;
        var series = [{ k: 'once', n: 'Bought once', col: COL.once, w: 2, v: rows.map(function (x) { return x.once; }) },
            { k: 'avg', n: 'Averaged over ' + nb + ' months', col: COL.monthly, w: 2, v: rows.map(function (x) { return x.avg; }) },
            { k: 'nif', n: 'Nifty bought once', col: COL.nifty, dash: '6 4', w: 1.5, v: rows.map(function (x) { return x.nifty; }) }];
        chart(el, {
            x: rows, h: 230, series: series, zero: 0, vline: sel, label: 'Return to today for every start day',
            fy: function (v) { return sp(v, 0); }, fx: function (i) { return monShort(rows[i].day); },
            tip: function (i) { var x = rows[i]; return '<b>Started ' + esc(dayDate(x.day)) + '</b>' + series.map(function (s) { return '<div><i' + (s.dash ? ' class="dash" style="border-color:' + s.col + '"' : ' style="background:' + s.col + '"') + '></i>' + esc(s.n) + ' ' + sp(s.v[i]) + '</div>'; }).join('') + '<div class="bt-tipb">click to backtest from this day</div>'; },
            onClick: function (i) { S.from = 'date'; S.date = iso(rows[i].day); S.open = ''; save(); repaint(box); }
        });
        leg.innerHTML = series.map(function (s) { return '<span><i' + (s.dash ? ' class="dash" style="border-color:' + s.col + '"' : ' style="background:' + s.col + '"') + '></i>' + esc(s.n) + '</span>'; }).join('') + '<span><i class="dash" style="border-color:#334155"></i>your start day</span>';
        var st = cv.stats;
        stat.innerHTML = 'Over ' + st.n + ' start days since ' + esc(dayDate(rows[0].day)) + ': buying once beat averaging from <b>' + Math.round(st.onceBeat * 100) + '%</b> of them' + (st.onceBeat >= 0.6 ? ' (a market that mostly rose rewards buying at once)' : st.onceBeat <= 0.4 ? ' (falls on the way made averaging pay)' : '') +
            '; bought once it was up from <b>' + Math.round(st.onceUp * 100) + '%</b> of the start days, averaged from ' + Math.round(st.avgUp * 100) + '%. Typical return to today: ' + sp(st.med.once) + ' once, ' + sp(st.med.avg) + ' averaged, ' + sp(st.med.nifty) + ' Nifty. ' +
            'Best start ' + esc(dayDate(st.best.day)) + ' (' + sp(st.best.once) + '), worst ' + esc(dayDate(st.worst.day)) + ' (' + sp(st.worst.once) + ').';
    }
    /** A line for the plan's text / the AI review: bought once a year ago, and averaged. */
    function summaryLine(box) {
        var dd = box && box._btData; if (!dd) return '';
        var o = dd.res.ways.once, m = dd.res.ways.monthly;
        return 'Backtest from ' + dayDate(o.start) + ': bought once ' + inr(o.value) + ' (' + sp(o.ret) + '), averaged monthly ' + inr(m.value) + ' (' + sp(m.ret) + '), Nifty ' + inr(o.niftyOnce.value) + ' (' + sp(o.niftyOnce.ret) + ').';
    }
    return { paint: paint, summaryLine: summaryLine, state: function () { return { S: S, CACHE: CACHE }; }, WAYS: WAYS, FROMS: FROMS };
})();
