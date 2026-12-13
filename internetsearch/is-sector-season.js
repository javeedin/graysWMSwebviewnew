/*
 * Internet Search — Sectors · the same month in every year (window.ISXS). Loaded after is-sector-moves.js.
 *   - "Month by year": pick a month (e.g. May) and see it in each of the last 3 / 5 / 10 years for every sector — the
 *     path through the month, its turns, the result — with a consolidated column (years up, average, median, best /
 *     worst, beat Nifty, tailwind / headwind) and this year's month against its usual path;
 *   - "All months": the consolidated seasonal pattern — every sector × the twelve months, with the best and worst months;
 *   - a drill panel per sector (each year's path through the month on one chart with the usual path, the twelve months);
 *   - long daily history read once from Yahoo Finance (6–11 years), kept on this PC in DuckDB (w2_sx_lh) and joined to
 *     the fresh two-year prices, so the page shows it at once the next time.
 * Information, not investment advice: past seasonal patterns do not have to repeat.
 */
(function () {
    'use strict';
    var E = window.ISE, C = window.ISC, X = window.ISXE, esc = E.esc, DB = C.DB;
    var DAYMS = 86400000, IST = 19800000, LKEY = 'is.sec.lh.v1', UP = '#0aac23', DN = '#dc3c3d';
    var YEARS = [3, 5, 10];
    var ctx = null, LH = {}, L = { loaded: false, loading: null, busy: null, done: 0, total: 0, fails: 0, err: '', ver: 0, mode: '' }, DIRTY = {}, BUILT = null, TIPS = [];

    function st() {
        var S = ctx.S;
        if (!S.ss || typeof S.ss !== 'object') S.ss = {};
        var o = S.ss;
        if (!(o.month >= 0 && o.month < 12)) o.month = curMonth();
        if (YEARS.indexOf(o.years) < 0) o.years = 5;
        if (!o.sort) o.sort = 'avg';
        if (!o.asort) o.asort = 'month';
        return o;
    }
    function mode() { return ctx.S.mv && ctx.S.mv.mode === 'rel' ? 'rel' : 'abs'; }
    function sens() { return ctx.S.mv && ctx.S.mv.sens || 'normal'; }
    function today() { return X.dayOf(Date.now()); }
    function curMonth() { return X.ymOf(today()) % 12; }
    function curYear() { return Math.floor(X.ymOf(today()) / 12); }
    function pc(v, d) { return X.pc(v, d); }
    function cls(v) { return v > 0 ? 'up' : v < 0 ? 'down' : 'flat'; }
    function each(box, sel, fn) { if (box) Array.prototype.forEach.call(box.querySelectorAll(sel), fn); }
    function nm(sec) { return sec.short || sec.n; }
    function heat(v, k) {
        if (v == null || !isFinite(v)) return '';
        var a = Math.min(0.5, 0.06 + Math.abs(v) / (k || 0.08) * 0.44);
        return 'background:' + (v >= 0 ? 'rgba(10,172,35,' : 'rgba(220,60,61,') + a.toFixed(2) + ')';
    }

    // ─────────────── long history: read once, kept on this PC ───────────────
    function needFrom(years) { return X.dayOf(Date.UTC(curYear() - years - 1, 10, 1, 4)); }
    function chartUrl(host, sym, from) {
        return 'https://' + host + '.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(sym) + '?period1=' + Math.floor((from * DAYMS - IST) / 1000) + '&period2=' + Math.floor(Date.now() / 1000) + '&interval=1d&includePrePost=false';
    }
    function fetchLong(sym, from) {
        return C.getJson(chartUrl('query1', sym, from), { timeoutS: 25 }).catch(function () { return C.getJson(chartUrl('query2', sym, from), { timeoutS: 25 }); })
            .then(function (j) {
                var s = X.fromPoints(E.parseChart(j).points);
                if (!s.d.length) throw new Error('No prices');
                LH[sym] = { at: Date.now(), from: from, first: s.d[0], s: s };
                DIRTY[sym] = 1;
            }).then(null, function (e) {
                var o = LH[sym] || {};
                LH[sym] = { at: o.at || 0, from: o.from || 0, first: o.first || 0, s: o.s || null, bad: Date.now(), err: e.message };
                DIRTY[sym] = 1;
                throw e;
            });
    }
    function idxSyms() { var out = [X.BENCH.s]; ctx.sectors().forEach(function (s) { (s.idx || []).forEach(function (i) { out.push(i); }); }); return E.uniq(out); }
    /** Sectors whose index does not reach back far enough (or that have none) are read as a basket of their stocks. */
    function memberSyms(from) {
        var out = [];
        ctx.sectors().forEach(function (sec) {
            var cover = (sec.idx || []).some(function (i) { var x = LH[i]; return x && x.s && x.first <= from + 45; });
            if (!cover) sec.basket.forEach(function (m) { out.push(m.s); });
        });
        return E.uniq(out);
    }
    function needs(sym, from, member) {
        var x = LH[sym];
        if (!x) return true;
        if (x.bad && (!x.s || x.from > from)) return Date.now() - x.bad > 12 * 3600000;
        if (!x.s || x.from > from + 3) return true;
        return member && Date.now() - (x.at || 0) > 120 * DAYMS;   // stocks can split — read them again now and then
    }
    function pool(list, n, fn) {
        var i = 0;
        function next() { if (i >= list.length) return Promise.resolve(); var k = i++; return Promise.resolve().then(function () { return fn(list[k]); }).then(null, function () { /* counted */ }).then(next); }
        var runs = []; for (var j = 0; j < Math.min(n, list.length); j++) runs.push(next());
        return Promise.all(runs);
    }
    function load() {
        if (L.loading) return L.loading;
        L.loading = DB.ready().then(function (m) {
            L.mode = m;
            if (m !== 'duck') {
                try {
                    var o = JSON.parse(localStorage.getItem(LKEY) || '{}') || {};
                    Object.keys(o).forEach(function (k) { var x = o[k]; LH[k] = { at: x.at, from: x.from, first: x.first, s: ctx.dec(x.v) }; });
                } catch (e) { /* none */ }
                return;
            }
            return DB.select('w2_sx_lh', {}).then(function (rows) {
                rows.forEach(function (x) {
                    var s = null; try { s = x.v ? ctx.dec(JSON.parse(x.v)) : null; } catch (e) { s = null; }
                    LH[x.sym] = { at: +x.read_at || 0, from: +x.from_day || 0, first: +x.first_day || 0, bad: +x.bad || 0, err: x.err || '', s: s };
                });
            });
        }).then(function () { L.loaded = true; L.ver++; }, function () { L.loaded = true; });
        return L.loading;
    }
    function row(k) { var x = LH[k]; return { sym: k, read_at: String(x.at || ''), from_day: String(x.from || ''), first_day: String(x.first || ''), bad: x.bad ? String(x.bad) : '', err: x.err || '', v: x.s ? JSON.stringify(ctx.enc(x.s)) : '' }; }
    function persist() {
        var syms = Object.keys(DIRTY).filter(function (k) { return LH[k]; });
        if (!syms.length) return;
        DIRTY = {};
        if (L.mode === 'duck') { DB.put('w2_sx_lh', { sym: syms }, syms.map(row)).then(null, function () { syms.forEach(function (k) { DIRTY[k] = 1; }); }); return; }
        try {
            var o = {};
            idxSyms().forEach(function (k) { var x = LH[k]; if (x && x.s) o[k] = { at: x.at, from: x.from, first: x.first, v: ctx.enc(x.s) }; });
            localStorage.setItem(LKEY, JSON.stringify(o));
        } catch (e) { /* storage full — kept for this session */ }
    }
    /** Read what the chosen years need: Nifty and the sector indices first, then the stocks of sectors without a long index. */
    function ensure(years) {
        if (L.busy) return L.busy;
        var from = needFrom(years);
        var idx = idxSyms().filter(function (s) { return needs(s, from, false); });
        if (!idx.length && !memberSyms(from).filter(function (s) { return needs(s, from, true); }).length) return Promise.resolve();
        L.done = 0; L.total = idx.length; L.fails = 0; L.err = ''; L.years = years;
        function step(s) { return fetchLong(s, from).then(null, function (e) { L.fails++; L.err = e.message; }).then(function () { L.done++; if (L.done % 6 === 0) { persist(); L.ver++; repaint(); } }); }
        L.busy = pool(idx, 4, step).then(function () {
            persist(); L.ver++;
            var mem = memberSyms(from).filter(function (s) { return needs(s, from, true); });
            L.total += mem.length; repaint();
            return pool(mem, 4, step);
        }).then(function () { persist(); L.ver++; L.busy = null; repaint(); }, function (e) { L.busy = null; L.err = e.message; repaint(); });
        repaint();
        return L.busy;
    }

    // ─────────────── the long series of every sector ───────────────
    function firstIdx(a) { for (var i = 0; i < a.length; i++) if (a[i] != null) return i; return -1; }
    function build() {
        var key = L.ver + '|' + ctx.lastAt() + '|' + mode() + '|' + sens() + '|' + (ctx.S.custom || []).length;
        if (BUILT && BUILT.key === key) return BUILT;
        var n = X.BENCH.s, lb = LH[n], rb = ctx.H(n);
        if (!(lb && lb.s) && !(rb && rb.s)) return null;
        var days = X.mergeSeries(lb && lb.s, rb && rb.s).d, t = today();
        function arr(sym) {
            var l = LH[sym], r = ctx.H(sym);
            var a = l && l.s ? X.alignTo(days, l.s) : null, b = r && r.s ? X.alignTo(days, r.s) : null;
            return a || b ? X.spliceArr(a, b) : null;
        }
        var bench = arr(n), out = { key: key, days: days, bench: bench, rows: [] };
        out.nifty = { sec: { k: '__nifty', n: 'Nifty 50', short: 'Nifty 50' }, c: bench, s: bench, tab: X.monthTable(days, bench, t), src: X.BENCH.s, nifty: true };
        ctx.sectors().forEach(function (sec) {
            var ix = null, ixSym = '';
            (sec.idx || []).some(function (s) { var a = arr(s); if (a && firstIdx(a) >= 0) { ix = a; ixSym = s; return true; } return false; });
            var bk = null, nb = 0;
            if (!ix || firstIdx(ix) > 30) {
                var cols = sec.basket.map(function (m) { return arr(m.s); }).filter(Boolean);
                nb = cols.length;
                if (cols.length >= 3) bk = X.chainIndex(cols, 0.4);
            }
            var c = ix && bk ? X.spliceArr(bk, ix) : ix || bk;
            if (!c || firstIdx(c) < 0) { out.rows.push({ sec: sec, c: null }); return; }
            var s = mode() === 'rel' ? X.relOf(c, bench) : c, f = firstIdx(s);
            var src = ix && bk && firstIdx(ix) > firstIdx(bk) ? 'basket of ' + nb + ' stocks before ' + X.dShort(days[firstIdx(ix)]) + ', ' + ixSym + ' after' : ix ? ixSym : 'basket of ' + nb + ' stocks';
            out.rows.push({ sec: sec, c: c, s: s, tab: X.monthTable(days, s, t), src: src, from: f >= 0 ? days[f] : null });
        });
        BUILT = out;
        return out;
    }
    /** Up / down direction of each day and the turns, on the long series at the size chosen for the movements. */
    function swOf(r) {
        if (r.sw) return r.sw;
        var thr = X.turnThreshold(r.s, sens(), mode() === 'rel' ? 0.02 : 0.03), sw = X.swings(r.s, thr);
        r.sw = sw; r.dir = X.dirAt(sw, r.s.length);
        return sw;
    }
    function niftyBy(sm) { var o = {}; (sm ? sm.cells : []).forEach(function (x) { o[x.y] = x.ret; }); return o; }

    // ─────────────── controls (in the movements card header) ───────────────
    function ctlHtml() {
        return '<select class="sx-ssm" title="The month to compare across the years">' + X.MONTHS_LONG.map(function (m, i) { return '<option value="' + i + '">' + m + '</option>'; }).join('') + '</select>' +
            '<div class="seg sx-ssy" title="How many years">' + YEARS.map(function (y) { return '<button data-y="' + y + '">' + y + ' yrs</button>'; }).join('') + '</div>' +
            '<select class="sx-sss" title="Order of the sectors"><option value="avg">Average (best first)</option><option value="hits">Years up</option><option value="last">Latest year</option><option value="now">This year vs usual</option><option value="name">Name</option></select>' +
            '<button class="btn sm sx-ssx" title="Export this comparison"><i class="fas fa-file-excel"></i> Excel</button>';
    }
    function wireCtl(card) {
        var o = st(), sm = card.querySelector('.sx-ssm'), so = card.querySelector('.sx-sss');
        sm.value = String(o.month); so.value = o.sort;
        sm.onchange = function () { o.month = +sm.value; ctx.save(); repaint(); };
        so.onchange = function () { if (ctx.S.mv.view === 'all') o.asort = so.value; else o.sort = so.value; ctx.save(); repaint(); };
        each(card, '.sx-ssy [data-y]', function (b) { b.onclick = function () { o.years = +b.getAttribute('data-y'); ctx.save(); BUILT = null; repaint(); }; });
        card.querySelector('.sx-ssx').onclick = exportExcel;
    }
    function paintCtl(card) {
        var o = st(), all = ctx.S.mv.view === 'all', so = card.querySelector('.sx-sss');
        card.querySelector('.sx-ssm').value = String(o.month);
        each(card, '.sx-ssy [data-y]', function (b) { b.classList.toggle('on', +b.getAttribute('data-y') === o.years); });
        var opts = all ? [['month', 'Average in ' + X.MONTHS_LONG[o.month]], ['next', 'Next month (' + X.MONTHS_LONG[(curMonth() + 1) % 12] + ')'], ['year', 'Whole year'], ['name', 'Name']]
            : [['avg', 'Average (best first)'], ['hits', 'Years up'], ['last', 'Latest year'], ['now', 'This year vs usual'], ['name', 'Name']];
        so.innerHTML = opts.map(function (x) { return '<option value="' + x[0] + '">' + esc(x[1]) + '</option>'; }).join('');
        so.value = all ? o.asort : o.sort;
        if (!so.value) so.value = opts[0][0];
    }

    // ─────────────── paint ───────────────
    var lastCard = null;
    function repaint() { if (lastCard && ctx.S.mv.view !== 'tl') paint(lastCard); }
    function paint(card) {
        lastCard = card;
        var box = card.querySelector('.sx-ssn'), o = st();
        paintCtl(card);
        load().then(function () {
            if (!L.busy && (needsAny(o.years))) ensure(o.years);
            draw(box);
        });
        if (!L.loaded) box.innerHTML = '<div class="skel"><i style="height:220px"></i></div>';
    }
    function needsAny(years) {
        var from = needFrom(years);
        return idxSyms().some(function (s) { return needs(s, from, false); }) || memberSyms(from).some(function (s) { return needs(s, from, true); });
    }
    function progHtml() {
        if (!L.busy) return L.fails && L.err ? '<div class="sx-ssprog err"><i class="fas fa-triangle-exclamation"></i> ' + L.fails + ' symbol(s) could not be read (' + esc(L.err) + ') — the rest is shown. <a href="#" class="sx-ssretry">Try again</a></div>' : '';
        var p = L.total ? Math.round(L.done / L.total * 100) : 0;
        return '<div class="sx-ssprog"><i class="fas fa-circle-notch fa-spin"></i> Reading ' + (L.years || st().years) + ' years of daily prices — ' + L.done + ' of ' + L.total + ' · once, then kept on this PC<div class="bar"><i style="width:' + p + '%"></i></div></div>';
    }
    function draw(box) {
        var B = build(), o = st(), all = ctx.S.mv.view === 'all';
        TIPS = [];
        if (!B) { box.innerHTML = progHtml() + (L.busy ? '<div class="skel"><i style="height:220px"></i></div>' : '<div class="muted sx-pad">No prices yet.</div>'); wireBox(box); return; }
        var list = ctx.visible ? B.rows.filter(function (r) { return ctx.visible(r.sec); }) : B.rows.slice();
        box.innerHTML = progHtml() + edgeHtml(B, list) + (all ? allHtml(B, list) : monthHtml(B, list)) + '<div class="sx-ssp"></div>' +
            '<div class="sx-mvnote muted"><i class="fas fa-circle-info"></i> ' + noteText(B, list) + '</div><div class="tip sx-sstip" hidden></div>';
        wireBox(box);
        paintPanel(box, B);
    }
    function noteText(B, list) {
        var o = st(), yrs = X.seasonYears(o.month, o.years, today());
        var srcs = list.filter(function (r) { return r.c && /basket/.test(r.src); }).length;
        return 'Each month runs from the close before it to its last close' + (mode() === 'rel' ? ', measured on the line against Nifty 50 (the sector\'s lead over the market)' : '') + '. ' +
            (ctx.S.mv.view === 'all' ? 'Each month is averaged over its last ' + o.years + ' complete years. ' : X.MONTHS_LONG[o.month] + ' ' + yrs[0] + '–' + yrs[yrs.length - 1] + '; the month running now is shown on its own, not in the averages. ') +
            'The thin strip under each path is the movement in force each day (green up-move, red down-move, ' + X.SENS_NAMES[sens()].toLowerCase() + ' swings), the triangles the turns inside the month. ' +
            (srcs ? srcs + ' sector(s) without a long index use an equal-weight basket of their stocks for the early years. ' : '') +
            'Past seasonal patterns do not have to repeat — information, not investment advice.';
    }

    // the seasonal edge: this month so far against its usual path, and what next month has usually brought
    function edgeHtml(B, list) {
        var o = st(), cm = curMonth(), nmx = (cm + 1) % 12, rows = list.filter(function (r) { return r.tab; });
        var cur = rows.map(function (r) { var sm = X.seasonMonth(r.tab, cm, o.years); return { r: r, sm: sm }; }).filter(function (x) { return x.sm.cur && x.sm.cur.gap != null; });
        var nxt = rows.map(function (r) { return { r: r, sm: X.seasonMonth(r.tab, nmx, o.years) }; }).filter(function (x) { return x.sm.st.n >= 3; });
        if (!cur.length && !nxt.length) return '';
        cur.sort(function (a, b) { return b.sm.cur.gap - a.sm.cur.gap; });
        nxt.sort(function (a, b) { return (b.sm.st.hits / b.sm.st.n - a.sm.st.hits / a.sm.st.n) || b.sm.st.avg - a.sm.st.avg; });
        var link = function (x, txt) { return '<a href="#" class="sx-ch ' + txt[0] + '" data-k="' + x.r.sec.k + '" data-m="' + txt[2] + '"><b>' + esc(nm(x.r.sec)) + '</b> ' + txt[1] + '</a>'; };
        var ahead = cur.filter(function (x) { return x.sm.cur.gap > 0.005; }).slice(0, 3), behind = cur.filter(function (x) { return x.sm.cur.gap < -0.005; }).slice(-3).reverse();
        var best = nxt.filter(function (x) { return x.sm.st.label.tone > 0; }).slice(0, 4), worst = nxt.filter(function (x) { return x.sm.st.label.tone < 0; }).slice(-3).reverse();
        return '<div class="sx-edge">' +
            (cur.length ? '<div><div class="sx-edh"><i class="fas fa-calendar-day"></i> <b>' + X.MONTHS_LONG[cm] + ' so far</b> <span class="muted">against its usual path by this day</span></div><div class="sx-since-l">' +
                (ahead.length ? ahead.map(function (x) { return link(x, ['up', 'ahead ' + pc(x.sm.cur.gap) + ' <small>(' + pc(x.sm.cur.ret) + ' vs usual ' + pc(x.sm.cur.usual) + ')</small>', cm]); }).join('') : '') +
                (behind.length ? behind.map(function (x) { return link(x, ['dn', 'behind ' + pc(x.sm.cur.gap) + ' <small>(' + pc(x.sm.cur.ret) + ' vs usual ' + pc(x.sm.cur.usual) + ')</small>', cm]); }).join('') : '') +
                (!ahead.length && !behind.length ? '<span class="muted">every sector is close to its usual path</span>' : '') + '</div></div>' : '') +
            (nxt.length ? '<div><div class="sx-edh"><i class="fas fa-forward"></i> <b>Next month: ' + X.MONTHS_LONG[nmx] + '</b> <span class="muted">last ' + o.years + ' years</span></div><div class="sx-since-l">' +
                (best.length ? best.map(function (x) { return link(x, ['up', 'up ' + x.sm.st.hits + '/' + x.sm.st.n + ', avg ' + pc(x.sm.st.avg), nmx]); }).join('') : '<span class="muted">no sector with a reliable tailwind</span>') +
                worst.map(function (x) { return link(x, ['dn', 'up ' + x.sm.st.hits + '/' + x.sm.st.n + ', avg ' + pc(x.sm.st.avg), nmx]); }).join('') + '</div></div>' : '') +
            '</div>';
    }

    // ── Month by year ──
    function sortRows(items) {
        var s = st().sort;
        return items.sort(function (a, b) {
            if (s === 'name') return a.r.sec.n.localeCompare(b.r.sec.n);
            var A = a.sm.st, Bb = b.sm.st;
            if (!A.n || !Bb.n) return (Bb.n ? 1 : 0) - (A.n ? 1 : 0);
            if (s === 'hits') return Bb.hits / Bb.n - A.hits / A.n || Bb.avg - A.avg;
            if (s === 'last') return b.sm.cells[b.sm.cells.length - 1].ret - a.sm.cells[a.sm.cells.length - 1].ret;
            if (s === 'now') return (b.sm.cur && b.sm.cur.gap != null ? b.sm.cur.gap : -9) - (a.sm.cur && a.sm.cur.gap != null ? a.sm.cur.gap : -9);
            return Bb.avg - A.avg;
        });
    }
    function monthHtml(B, list) {
        var o = st(), m = o.month, yrs = X.seasonYears(m, o.years, today()), rel = mode() === 'rel';
        var nsm = X.seasonMonth(B.nifty.tab, m, o.years), nby = niftyBy(nsm);
        var items = list.filter(function (r) { return r.tab; }).map(function (r) { return { r: r, sm: X.seasonMonth(r.tab, m, o.years) }; });
        sortRows(items);
        var hasCur = items.some(function (x) { return x.sm.cur; }) || nsm.cur;
        // one scale for every path in the table, so moves compare across cells — set by the typical move, a rare big month is clipped
        var all = [];
        items.concat([{ sm: nsm }]).forEach(function (x) { x.sm.cells.concat(x.sm.cur ? [x.sm.cur] : []).forEach(function (c) { c.path.forEach(function (v) { if (v != null) all.push(Math.abs(v)); }); }); });
        var mx = Math.max(0.012, Math.min(0.12, (X.quant(all, 0.9) || 0.02) * 1.3));
        var head = '<tr><th class="nm">Sector</th>' + yrs.map(function (y) { return '<th>' + X.MONTHS[m] + ' ' + y + '</th>'; }).join('') +
            (hasCur ? '<th class="cur">' + X.MONTHS[m] + ' ' + curYear() + ' <small>so far</small></th>' : '') + '<th class="cons">Last ' + o.years + ' years</th></tr>';
        var body = '';
        if (!rel) body += rowHtml({ r: B.nifty, sm: nsm }, yrs, nby, mx, hasCur, true);
        items.forEach(function (x) { body += rowHtml(x, yrs, nby, mx, hasCur, false); });
        body += breadthRow(items, yrs, hasCur);
        list.filter(function (r) { return !r.tab; }).forEach(function (r) { body += '<tr><td class="nm">' + esc(nm(r.sec)) + '</td><td colspan="' + (yrs.length + (hasCur ? 2 : 1)) + '" class="muted">' + (L.busy ? 'reading…' : 'no prices') + '</td></tr>'; });
        return '<div class="sx-sswrap"><table class="sx-sst"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
    }
    function cellSvg(r, cell, mx) {
        var W = 92, H = 30, n = cell.path.length, sw = r.s ? swOf(r) : null, g = '';
        var x = function (k) { return 2 + (n > 1 ? k / (n - 1) : 0.5) * (W - 4); }, y = function (v) { return 2 + (1 - (v + mx) / (2 * mx)) * (H - 9); };
        if (r.dir) for (var k = 0; k < n; k++) {
            var d = r.dir[cell.a + k];
            if (!d) continue;
            g += '<rect x="' + (x(k) - (W - 4) / Math.max(1, n - 1) / 2).toFixed(1) + '" y="' + (H - 4) + '" width="' + ((W - 4) / Math.max(1, n - 1) + 0.4).toFixed(1) + '" height="3" fill="' + (d > 0 ? UP : DN) + '" fill-opacity=".75"/>';
        }
        g += '<line x1="0" x2="' + W + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" stroke="#94a3b8" stroke-dasharray="2 2" stroke-width=".7"/>';
        var pts = [[x(0), y(0)]];
        cell.path.forEach(function (v, k) { if (v != null) pts.push([x(k), y(Math.max(-mx, Math.min(mx, v)))]); });
        g += '<polyline points="' + pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '" fill="none" stroke="' + (cell.ret >= 0 ? '#15803d' : '#b91c1c') + '" stroke-width="1.5"/>';
        if (sw) sw.pivots.forEach(function (p) {
            if (p.i < cell.a || p.i > cell.b) return;
            var px = x(p.i - cell.a), py = y(Math.max(-mx, Math.min(mx, cell.path[p.i - cell.a] || 0)));
            g += p.kind === 'L' ? '<path d="M' + (px - 3.5) + ' ' + (py + 7) + ' L' + (px + 3.5) + ' ' + (py + 7) + ' L' + px + ' ' + (py + 1.5) + ' Z" fill="' + UP + '"/>' : '<path d="M' + (px - 3.5) + ' ' + (py - 7) + ' L' + (px + 3.5) + ' ' + (py - 7) + ' L' + px + ' ' + (py - 1.5) + ' Z" fill="' + DN + '"/>';
        });
        return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" aria-hidden="true">' + g + '</svg>';
    }
    function turnsIn(r, cell) {
        if (!r.s) return [];
        var sw = swOf(r), B = BUILT;
        return sw.pivots.filter(function (p) { return p.i >= cell.a && p.i <= cell.b; }).map(function (p) { return (p.kind === 'L' ? 'turned up ' : 'turned down ') + X.dShort(B.days[p.i]); });
    }
    function tip(html) { TIPS.push(html); return ' data-tip="' + (TIPS.length - 1) + '"'; }
    function rowHtml(x, yrs, nby, mx, hasCur, isNifty) {
        var r = x.r, sm = x.sm, by = {}, sel = selKey() === r.sec.k, rel = mode() === 'rel';
        sm.cells.forEach(function (c) { by[c.y] = c; });
        var tds = yrs.map(function (y) {
            var c = by[y];
            if (!c) return '<td class="cell na"><span class="muted">' + (r.from && r.from > X.dayOf(Date.UTC(y, sm.month, 28)) ? 'before its data' : '—') + '</span></td>';
            var ex = !rel && !isNifty && nby[y] != null ? c.ret - nby[y] : null, tn = turnsIn(r, c);
            var t = '<b>' + esc(r.sec.n) + ' · ' + X.MONTHS_LONG[sm.month] + ' ' + y + '</b><div>' + (rel ? 'vs Nifty ' : '') + '<b class="' + cls(c.ret) + '">' + pc(c.ret) + '</b> over ' + c.days + ' sessions</div>' +
                (ex != null ? '<div>Nifty ' + pc(nby[y]) + ' · ' + (ex >= 0 ? 'beat it by ' : 'trailed it by ') + pc(Math.abs(ex)).replace('+', '') + '</div>' : '') +
                (tn.length ? '<div>' + esc(tn.join(' · ')) + '</div>' : '<div class="muted">no turn inside the month</div>') + '<div><small>click for the paths</small></div>';
            return '<td class="cell" style="' + heat(c.ret) + '"' + tip(t) + ' data-k="' + r.sec.k + '">' + cellSvg(r, c, mx) + '<span class="v ' + cls(c.ret) + '">' + pc(c.ret) + '</span>' +
                (ex != null ? '<small class="' + cls(ex) + '">' + (ex >= 0 ? '▲' : '▼') + ' ' + pc(Math.abs(ex)).replace('+', '') + ' vs Nifty</small>' : '') + '</td>';
        }).join('');
        var cu = sm.cur, curTd = '';
        if (hasCur) curTd = cu ? '<td class="cell cur" style="' + heat(cu.ret) + '"' + tip('<b>' + esc(r.sec.n) + ' · ' + X.MONTHS_LONG[sm.month] + ' ' + cu.y + ' so far</b><div>' + pc(cu.ret) + ' after ' + cu.day + ' sessions</div>' + (cu.usual != null ? '<div>usual by this day ' + pc(cu.usual) + ' → ' + (cu.gap >= 0 ? 'ahead' : 'behind') + ' by ' + pc(Math.abs(cu.gap)).replace('+', '') + '</div>' : '')) + ' data-k="' + r.sec.k + '">' +
            cellSvg(r, cu, mx) + '<span class="v ' + cls(cu.ret) + '">' + pc(cu.ret) + '</span>' + (cu.gap != null ? '<small class="' + cls(cu.gap) + '">' + (cu.gap >= 0 ? 'ahead ' : 'behind ') + pc(Math.abs(cu.gap)).replace('+', '') + '</small>' : '<small class="muted">day ' + cu.day + '</small>') + '</td>' : '<td class="muted">—</td>';
        var s = sm.st, cons;
        if (!s.n) cons = '<td class="cons muted">no complete year yet</td>';
        else {
            var beat = !rel && !isNifty ? sm.cells.filter(function (c) { return nby[c.y] != null && c.ret > nby[c.y]; }).length : null;
            var dots = sm.cells.map(function (c) { return '<i class="' + (c.ret > 0 ? 'u' : 'd') + '" title="' + c.y + ' ' + pc(c.ret) + '"></i>'; }).join('');
            cons = '<td class="cons"' + tip('<b>' + esc(r.sec.n) + ' in ' + X.MONTHS_LONG[sm.month] + ', last ' + s.n + ' years</b><div>up in ' + s.hits + ' of ' + s.n + ' · average ' + pc(s.avg) + ' · median ' + pc(s.med) + '</div><div>best ' + s.best.y + ' ' + pc(s.best.ret) + ' · worst ' + s.worst.y + ' ' + pc(s.worst.ret) + '</div>' +
                (beat != null ? '<div>beat Nifty in ' + beat + ' of ' + s.n + '</div>' : '') + '<div>' + esc(s.label.n) + ' — ' + esc(s.label.why) + '</div>') + ' data-k="' + r.sec.k + '">' +
                '<div class="c1"><span class="sx-dots">' + dots + '</span><b>' + s.hits + '/' + s.n + '</b> up<span class="v ' + cls(s.avg) + '">' + pc(s.avg) + '</span><small class="muted">avg</small></div>' +
                '<div class="c2"><span class="sx-sea t' + s.label.tone + '">' + esc(s.label.n) + '</span>' + (beat != null ? '<small>beat Nifty ' + beat + '/' + s.n + '</small>' : '') + '<small class="muted">med ' + pc(s.med) + '</small></div></td>';
        }
        return '<tr class="' + (isNifty ? 'nifty' : '') + (sel ? ' on' : '') + '"><td class="nm"><a href="#" data-k="' + r.sec.k + '">' + esc(nm(r.sec)) + '</a>' + (isNifty ? '<small>the market</small>' : '') + '</td>' + tds + curTd + cons + '</tr>';
    }
    function breadthRow(items, yrs, hasCur) {
        var tds = yrs.map(function (y) {
            var v = items.map(function (x) { var c = x.sm.cells.filter(function (q) { return q.y === y; })[0]; return c ? c.ret : null; }).filter(function (q) { return q != null; });
            if (!v.length) return '<td></td>';
            var up = v.filter(function (q) { return q > 0; }).length;
            return '<td class="br"><b>' + up + '/' + v.length + '</b> up<small>median ' + pc(X.median(v)) + '</small></td>';
        }).join('');
        var cu = items.filter(function (x) { return x.sm.cur; }), cuUp = cu.filter(function (x) { return x.sm.cur.ret > 0; }).length;
        var shares = items.filter(function (x) { return x.sm.st.n; }).map(function (x) { return x.sm.st.hits / x.sm.st.n; });
        return '<tr class="brow"><td class="nm">All sectors<small>how many were up</small></td>' + tds + (hasCur ? '<td class="br">' + (cu.length ? '<b>' + cuUp + '/' + cu.length + '</b> up so far' : '') + '</td>' : '') +
            '<td class="br">' + (shares.length ? 'a sector was up in <b>' + Math.round(X.median(shares) * 100) + '%</b> of these years (median)' : '') + '</td></tr>';
    }

    // ── All months (the consolidated pattern) ──
    function allHtml(B, list) {
        var o = st(), cm = curMonth(), nx = (cm + 1) % 12, rel = mode() === 'rel';
        var items = list.filter(function (r) { return r.tab; }).map(function (r) { return { r: r, yr: X.seasonYear(r.tab, o.years) }; });
        var s = o.asort, key = s === 'next' ? nx : o.month;
        items.sort(function (a, b) {
            if (s === 'name') return a.r.sec.n.localeCompare(b.r.sec.n);
            if (s === 'year') return sumAvg(b.yr) - sumAvg(a.yr);
            return (b.yr[key].st.n ? b.yr[key].st.avg : -9) - (a.yr[key].st.n ? a.yr[key].st.avg : -9);
        });
        var head = '<tr><th class="nm">Sector</th>' + X.MONTHS.map(function (m, i) { return '<th class="mh' + (i === o.month ? ' sel' : '') + '" data-m="' + i + '">' + m + (i === cm ? '<small>now</small>' : i === nx ? '<small>next</small>' : '') + '</th>'; }).join('') + '<th class="cons">Best · worst months</th></tr>';
        var body = '';
        if (!rel) body += allRow({ r: B.nifty, yr: X.seasonYear(B.nifty.tab, o.years) }, true);
        items.forEach(function (x) { body += allRow(x, false); });
        // how the sectors did together in each month
        body += '<tr class="brow"><td class="nm">All sectors<small>up on average</small></td>' + X.MONTHS.map(function (m, i) {
            var v = items.filter(function (x) { return x.yr[i].st.n; }), up = v.filter(function (x) { return x.yr[i].st.avg > 0; }).length;
            return '<td class="br"' + (v.length ? ' style="' + heat((up / v.length - 0.5) / 4, 0.125) + '"' : '') + '>' + (v.length ? '<b>' + up + '/' + v.length + '</b>' : '') + '</td>';
        }).join('') + '<td></td></tr>';
        return '<div class="sx-sswrap"><table class="sx-sst all"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
    }
    function sumAvg(yr) { return yr.reduce(function (s, x) { return s + (x.st.n ? x.st.avg : 0); }, 0); }
    function allRow(x, isNifty) {
        var r = x.r, o = st(), sel = selKey() === r.sec.k;
        var tds = x.yr.map(function (sm, i) {
            var s = sm.st;
            if (!s.n) return '<td class="muted">—</td>';
            return '<td class="sx-mc' + (i === o.month ? ' sel' : '') + '" style="' + heat(s.avg, 0.06) + '" data-k="' + r.sec.k + '" data-m="' + i + '"' +
                tip('<b>' + esc(r.sec.n) + ' · ' + X.MONTHS_LONG[i] + '</b><div>up in ' + s.hits + ' of ' + s.n + ' years · average ' + pc(s.avg) + ' · median ' + pc(s.med) + '</div><div>' + sm.cells.map(function (c) { return c.y + ' ' + pc(c.ret); }).join(' · ') + '</div><div>' + esc(s.label.n) + '</div><div><small>click to compare the years</small></div>') + '>' +
                '<span class="v ' + cls(s.avg) + '">' + pc(s.avg) + '</span><small>' + s.hits + '/' + s.n + (s.label.tone === 2 ? ' ★' : s.label.tone === -2 ? ' ⚑' : '') + '</small></td>';
        }).join('');
        var ranked = x.yr.filter(function (sm) { return sm.st.n >= 3; }).slice().sort(function (a, b) { return b.st.avg - a.st.avg; });
        var bw = ranked.length ? '<span class="up">' + ranked.slice(0, 2).map(function (sm) { return X.MONTHS[sm.month] + ' ' + pc(sm.st.avg, 1); }).join(', ') + '</span> · <span class="down">' + ranked.slice(-1).map(function (sm) { return X.MONTHS[sm.month] + ' ' + pc(sm.st.avg, 1); }).join('') + '</span>' : '';
        return '<tr class="' + (isNifty ? 'nifty' : '') + (sel ? ' on' : '') + '"><td class="nm"><a href="#" data-k="' + r.sec.k + '">' + esc(nm(r.sec)) + '</a>' + (isNifty ? '<small>the market</small>' : '') + '</td>' + tds + '<td class="cons small">' + bw + '</td></tr>';
    }

    // ─────────────── the drill panel: one sector, every year's path through the month ───────────────
    function selKey() { var o = st(); return o.sel || ctx.S.sel; }
    function rowOf(B, k) { if (k === '__nifty') return B.nifty; return B.rows.filter(function (r) { return r.sec.k === k && r.tab; })[0] || null; }
    function paintPanel(box, B) {
        var p = box.querySelector('.sx-ssp'), o = st(), r = rowOf(B, selKey()) || B.rows.filter(function (x) { return x.tab; })[0];
        if (!p || !r) return;
        var sm = X.seasonMonth(r.tab, o.month, o.years), yr = X.seasonYear(r.tab, o.years), s = sm.st, rel = mode() === 'rel';
        var nsm = X.seasonMonth(BUILT.nifty.tab, o.month, o.years), nby = niftyBy(nsm);
        var beat = !rel && !r.nifty ? sm.cells.filter(function (c) { return nby[c.y] != null && c.ret > nby[c.y]; }).length : null;
        var txt = !s.n ? 'No complete ' + X.MONTHS_LONG[o.month] + ' in its prices yet.' :
            'In ' + X.MONTHS_LONG[o.month] + ' ' + esc(r.sec.n) + (rel ? ' beat Nifty' : ' rose') + ' in <b>' + s.hits + ' of the last ' + s.n + '</b> years, by <b class="' + cls(s.avg) + '">' + pc(s.avg) + '</b> on average (median ' + pc(s.med) + ')' +
            (!rel && !r.nifty && nsm.st.n ? ' — Nifty ' + pc(nsm.st.avg) + ' on average; it beat Nifty in ' + beat + ' of ' + s.n : '') + '. Best ' + s.best.y + ' ' + pc(s.best.ret) + ', worst ' + s.worst.y + ' ' + pc(s.worst.ret) + '. ' +
            '<span class="sx-sea t' + s.label.tone + '">' + esc(s.label.n) + '</span>' +
            (sm.cur ? ' This ' + X.MONTHS_LONG[o.month] + ': ' + pc(sm.cur.ret) + ' after ' + sm.cur.day + ' sessions' + (sm.cur.usual != null ? ', ' + (sm.cur.gap >= 0 ? 'ahead of' : 'behind') + ' its usual ' + pc(sm.cur.usual) + ' by this day' : '') + '.' : '');
        var ranked = yr.filter(function (x) { return x.st.n >= 3; }).slice().sort(function (a, b) { return b.st.avg - a.st.avg; });
        p.innerHTML = '<div class="sx-ssph"><b>' + esc(r.sec.n) + ' in ' + X.MONTHS_LONG[o.month] + '</b><span class="muted"> · each year\'s path through the month' + (rel ? ' against Nifty' : '') + ' · ' + esc(r.src || '') + '</span><span class="sp"></span>' +
            (r.nifty ? '' : '<a href="#" class="sx-ssopen" data-k="' + r.sec.k + '">Open the sector page <i class="fas fa-arrow-right"></i></a>') + '</div>' +
            '<div class="sx-sspt">' + txt + '</div>' +
            '<div class="sx-ssp2"><div><div class="sx-chart sx-ssc1"></div></div><div><div class="sx-sub"><b>Every month</b><span class="muted"> · average of the last ' + o.years + ' years, years up under each bar — click a month</span></div><div class="sx-chart sx-ssc2"></div>' +
            (ranked.length >= 3 ? '<div class="sx-sspt small">Strongest: ' + ranked.slice(0, 3).map(function (x) { return '<b>' + X.MONTHS_LONG[x.month] + '</b> ' + pc(x.st.avg) + ' (' + x.st.hits + '/' + x.st.n + ')'; }).join(', ') + '. Weakest: ' + ranked.slice(-2).reverse().map(function (x) { return '<b>' + X.MONTHS_LONG[x.month] + '</b> ' + pc(x.st.avg) + ' (' + x.st.hits + '/' + x.st.n + ')'; }).join(', ') + '.</div>' : '') + '</div></div>';
        drawPaths(p.querySelector('.sx-ssc1'), r, sm);
        drawMonths(p.querySelector('.sx-ssc2'), yr, rel || r.nifty ? null : X.seasonYear(BUILT.nifty.tab, o.years), o.month, function (m) { o.month = m; ctx.save(); repaint(); });
        var op = p.querySelector('.sx-ssopen');
        if (op) op.onclick = function (e) { e.preventDefault(); ctx.select(op.getAttribute('data-k')); };
    }
    function niceStep(span) { var s = [0.005, 0.01, 0.02, 0.025, 0.05, 0.1, 0.2]; for (var i = 0; i < s.length; i++) if (span / s[i] <= 6) return s[i]; return 0.5; }
    function ramp(k, n) {   // older years light, the latest dark (one hue: the years are in order)
        var a = [[191, 219, 254], [30, 58, 138]], t = n > 1 ? k / (n - 1) : 1;
        return 'rgb(' + a[0].map(function (v, i) { return Math.round(v + (a[1][i] - v) * (0.25 + 0.75 * t)); }).join(',') + ')';
    }
    function drawPaths(box, r, sm) {
        if (!box) return;
        var s = sm.st, lines = sm.cells.map(function (c, k) { return { y: c.y, path: c.path, ret: c.ret, col: ramp(k, sm.cells.length) }; });
        var maxLen = 2;
        lines.forEach(function (l) { maxLen = Math.max(maxLen, l.path.length); });
        if (sm.cur) maxLen = Math.max(maxLen, sm.cur.path.length);
        var W = Math.max(420, box.clientWidth || 640), Ht = 270, pl = 46, pr = 104, pt = 12, pb = 26;
        var vals = [0];
        lines.forEach(function (l) { l.path.forEach(function (v) { if (v != null) vals.push(v); }); });
        if (sm.cur) sm.cur.path.forEach(function (v) { if (v != null) vals.push(v); });
        var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), sp = Math.max(0.01, hi - lo);
        lo -= sp * 0.08; hi += sp * 0.08;
        var x = function (k) { return pl + k / Math.max(1, maxLen - 1) * (W - pl - pr); }, y = function (v) { return pt + (hi - v) / (hi - lo) * (Ht - pt - pb); };
        var g = '', step = niceStep(hi - lo);
        for (var t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) g += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '" stroke="' + (Math.abs(t) < 1e-9 ? '#94a3b8' : '#f1f5f9') + '"' + (Math.abs(t) < 1e-9 ? ' stroke-dasharray="3 3"' : '') + '/><text class="ax" x="' + (pl - 6) + '" y="' + (y(t) + 3).toFixed(1) + '" text-anchor="end">' + (t > 1e-9 ? '+' : '') + (t * 100).toFixed(step < 0.01 ? 1 : 0) + '%</text>';
        for (var d = 0; d < maxLen; d += 5) g += '<text class="ax" x="' + x(d).toFixed(1) + '" y="' + (Ht - 8) + '" text-anchor="middle">' + (d === 0 ? 'day 1' : 'day ' + (d + 1)) + '</text>';
        if (s.loPath && s.loPath.length > 1) {
            var up = s.hiPath.map(function (v, k) { return x(k).toFixed(1) + ' ' + y(v).toFixed(1); }), dn = s.loPath.map(function (v, k) { return x(k).toFixed(1) + ' ' + y(v).toFixed(1); }).reverse();
            g += '<path d="M' + up.join(' L') + ' L' + dn.join(' L') + ' Z" fill="#e2e8f0" fill-opacity=".55"/>';
        }
        var ends = [];
        function poly(path, col, w, dash) {
            var pts = [];
            path.forEach(function (v, k) { if (v != null) pts.push(x(k).toFixed(1) + ',' + y(v).toFixed(1)); });
            return pts.length ? '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + col + '" stroke-width="' + w + '"' + (dash ? ' stroke-dasharray="' + dash + '"' : '') + ' stroke-linejoin="round"/>' : '';
        }
        function lastOf(path) { for (var k = path.length - 1; k >= 0; k--) if (path[k] != null) return { k: k, v: path[k] }; return null; }
        lines.forEach(function (l) { g += poly(l.path, l.col, 1.6); var e = lastOf(l.path); if (e) ends.push({ y: y(e.v), x: x(e.k), t: l.y + ' ' + pc(l.ret), col: l.col }); });
        if (s.avgPath && s.avgPath.length > 1) { g += poly(s.avgPath, '#0f172a', 3); ends.push({ y: y(s.avgPath[s.avgPath.length - 1]), x: x(s.avgPath.length - 1), t: 'usual ' + pc(s.avgPath[s.avgPath.length - 1]), col: '#0f172a', b: true }); }
        if (sm.cur) { g += poly(sm.cur.path, '#ea580c', 2.6, '5 3'); var ec = lastOf(sm.cur.path); if (ec) { g += '<circle cx="' + x(ec.k).toFixed(1) + '" cy="' + y(ec.v).toFixed(1) + '" r="4" fill="#ea580c" stroke="#fff" stroke-width="1.5"/>'; ends.push({ y: y(ec.v), x: x(ec.k), t: sm.cur.y + ' so far ' + pc(sm.cur.ret), col: '#c2410c', b: true }); } }
        // end labels, pushed apart so they do not overlap
        ends.sort(function (a, b) { return a.y - b.y; });
        for (var i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 12) ends[i].y = ends[i - 1].y + 12;
        var over = ends.length ? ends[ends.length - 1].y - (Ht - pb) : 0;
        if (over > 0) ends.forEach(function (e) { e.y -= over; });
        ends.forEach(function (e) { g += '<text x="' + (W - pr + 6) + '" y="' + (e.y + 3.5).toFixed(1) + '" class="sx-pl' + (e.b ? ' b' : '') + '" fill="' + e.col + '">' + esc(e.t) + '</text>'; });
        g += '<line class="hov" x1="0" x2="0" y1="' + pt + '" y2="' + (Ht - pb) + '" stroke="#64748b" stroke-dasharray="2 3" visibility="hidden"/>';
        box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + Ht + '" width="100%" role="img" aria-label="' + esc(r.sec.n + ' in ' + X.MONTHS_LONG[sm.month] + ', each year') + '">' + g + '</svg><div class="tip" hidden></div>';
        var svg = box.querySelector('svg'), tp = box.querySelector('.tip'), hov = svg.querySelector('.hov');
        svg.addEventListener('mousemove', function (ev) {
            var rc = svg.getBoundingClientRect(), sc = W / rc.width, mxp = (ev.clientX - rc.left) * sc, k = Math.round((mxp - pl) / (W - pl - pr) * (maxLen - 1));
            if (k < 0 || k >= maxLen) { tp.hidden = true; hov.setAttribute('visibility', 'hidden'); return; }
            hov.setAttribute('x1', x(k)); hov.setAttribute('x2', x(k)); hov.setAttribute('visibility', 'visible');
            var rows = lines.slice().reverse().map(function (l) { return l.path[k] != null ? '<div><i style="background:' + l.col + '"></i>' + l.y + ' <b>' + pc(l.path[k]) + '</b></div>' : ''; }).join('');
            tp.innerHTML = '<small>day ' + (k + 1) + ' of ' + X.MONTHS_LONG[sm.month] + '</small>' + (sm.cur && sm.cur.path[k] != null ? '<div><i style="background:#ea580c"></i>' + sm.cur.y + ' <b>' + pc(sm.cur.path[k]) + '</b></div>' : '') + (s.avgPath && s.avgPath[k] != null ? '<div><i style="background:#0f172a"></i>usual <b>' + pc(s.avgPath[k]) + '</b></div>' : '') + rows;
            tp.hidden = false;
            var tx = x(k) / sc;
            tp.style.left = (tx > rc.width * 0.6 ? tx - 170 : tx + 14) + 'px'; tp.style.top = '8px';
        });
        svg.addEventListener('mouseleave', function () { tp.hidden = true; hov.setAttribute('visibility', 'hidden'); });
    }
    function drawMonths(box, yr, nyr, sel, onPick) {
        if (!box) return;
        var W = Math.max(320, box.clientWidth || 420), Ht = 210, pl = 40, pr = 8, pt = 16, pb = 40, cm = curMonth(), nx = (cm + 1) % 12;
        var mx = 0.01;
        yr.forEach(function (sm) { if (sm.st.n) mx = Math.max(mx, Math.abs(sm.st.avg)); });
        if (nyr) nyr.forEach(function (sm) { if (sm.st.n) mx = Math.max(mx, Math.abs(sm.st.avg)); });
        mx *= 1.15;
        var bw = (W - pl - pr) / 12, y = function (v) { return pt + (mx - v) / (2 * mx) * (Ht - pt - pb); }, g = '', step = niceStep(2 * mx);
        for (var t = -Math.floor(mx / step) * step; t <= mx + 1e-9; t += step) g += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '" stroke="' + (Math.abs(t) < 1e-9 ? '#94a3b8' : '#f1f5f9') + '"/><text class="ax" x="' + (pl - 5) + '" y="' + (y(t) + 3).toFixed(1) + '" text-anchor="end">' + (t > 1e-9 ? '+' : '') + (t * 100).toFixed(step < 0.01 ? 1 : 0) + '%</text>';
        yr.forEach(function (sm, i) {
            var s = sm.st, x0 = pl + i * bw, cx = x0 + bw / 2;
            if (i === sel) g += '<rect x="' + (x0 + 1).toFixed(1) + '" y="' + (pt - 12) + '" width="' + (bw - 2).toFixed(1) + '" height="' + (Ht - pt - pb + 26) + '" rx="4" fill="#eff6ff" stroke="#93c5fd"/>';
            if (s.n) {
                var yv = y(s.avg), y0 = y(0), op = 0.35 + 0.6 * (s.hits / s.n > 0.5 ? s.hits / s.n : 1 - s.hits / s.n);
                g += '<rect x="' + (cx - bw * 0.3).toFixed(1) + '" y="' + Math.min(yv, y0).toFixed(1) + '" width="' + (bw * 0.6).toFixed(1) + '" height="' + Math.max(1, Math.abs(yv - y0)).toFixed(1) + '" rx="3" fill="' + (s.avg >= 0 ? UP : DN) + '" fill-opacity="' + op.toFixed(2) + '"/>';
                g += '<text class="ax" x="' + cx.toFixed(1) + '" y="' + (Ht - pb + 26) + '" text-anchor="middle">' + s.hits + '/' + s.n + '</text>';
            }
            if (nyr && nyr[i].st.n) g += '<line x1="' + (cx - bw * 0.38).toFixed(1) + '" x2="' + (cx + bw * 0.38).toFixed(1) + '" y1="' + y(nyr[i].st.avg).toFixed(1) + '" y2="' + y(nyr[i].st.avg).toFixed(1) + '" stroke="#475569" stroke-width="2"/>';
            g += '<text class="ax' + (i === sel ? ' on' : '') + '" x="' + cx.toFixed(1) + '" y="' + (Ht - pb + 13) + '" text-anchor="middle">' + X.MONTHS[i] + '</text>';
            if (i === cm || i === nx) g += '<text class="ax tag" x="' + cx.toFixed(1) + '" y="' + (pt - 3) + '" text-anchor="middle">' + (i === cm ? 'now' : 'next') + '</text>';
            g += '<rect class="hit" data-m="' + i + '" x="' + x0.toFixed(1) + '" y="0" width="' + bw.toFixed(1) + '" height="' + Ht + '" fill="transparent"><title>' + esc(X.MONTHS_LONG[i] + ': ' + (s.n ? 'up in ' + s.hits + ' of ' + s.n + ' years, average ' + pc(s.avg) + (nyr && nyr[i].st.n ? ' (Nifty ' + pc(nyr[i].st.avg) + ')' : '') : 'no years')) + '</title></rect>';
        });
        box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + Ht + '" width="100%" role="img" aria-label="Average return in each month">' + g + '</svg>' + (nyr ? '<div class="sx-lg"><i class="bar"></i> this sector <i class="ln"></i> Nifty 50</div>' : '');
        each(box, '.hit', function (h) { h.onclick = function () { onPick(+h.getAttribute('data-m')); }; });
    }

    // ─────────────── events ───────────────
    function wireBox(box) {
        var tp = box.querySelector('.sx-sstip'), o = st();
        each(box, '.sx-ssretry', function (a) { a.onclick = function (e) { e.preventDefault(); Object.keys(LH).forEach(function (k) { if (LH[k].bad) LH[k].bad = 1; }); ensure(o.years); }; });
        each(box, '[data-k]', function (a) {
            a.addEventListener('click', function (e) {
                e.preventDefault();
                var k = a.getAttribute('data-k'), m = a.getAttribute('data-m');
                o.sel = k;
                if (m != null && m !== '') { o.month = +m; if (ctx.S.mv.view === 'all' && a.tagName === 'TD') { ctx.S.mv.view = 'month'; ctx.repaintCard(); } }
                ctx.save(); repaint();
                var p = lastCard && lastCard.querySelector('.sx-ssp');
                if (p && p.getBoundingClientRect().top > window.innerHeight * 0.75) p.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });
        });
        each(box, 'th.mh[data-m]', function (h) { h.onclick = function () { o.month = +h.getAttribute('data-m'); ctx.S.mv.view = 'month'; ctx.save(); ctx.repaintCard(); }; });
        each(box, '[data-tip]', function (c) {
            c.addEventListener('mouseenter', function () {
                var html = TIPS[+c.getAttribute('data-tip')];
                if (!html || !tp) return;
                tp.innerHTML = html; tp.hidden = false;
                var rb = box.getBoundingClientRect(), rc = c.getBoundingClientRect();
                var left = rc.left - rb.left + rc.width + 8;
                if (left + 270 > rb.width) left = rc.left - rb.left - 276;
                tp.style.left = Math.max(0, left) + 'px'; tp.style.top = (rc.top - rb.top) + 'px';
            });
            c.addEventListener('mouseleave', function () { if (tp) tp.hidden = true; });
        });
    }

    // ─────────────── Excel, AI text, the sector page ───────────────
    function exportExcel() {
        var B = build(), o = st();
        if (!B) { C.toast('No prices yet', 'err'); return; }
        var rows = B.rows.filter(function (r) { return r.tab; }), p = function (v) { return v == null ? '' : (v * 100).toFixed(2); }, cols, data;
        if (ctx.S.mv.view === 'all') {
            cols = ['Sector'].concat(X.MONTHS_LONG.map(function (m) { return m + ' avg %'; }), X.MONTHS_LONG.map(function (m) { return m + ' years up'; }), ['Years', 'Mode']);
            data = [B.nifty].concat(rows).map(function (r) { var yr = X.seasonYear(r.tab, o.years); return [r.sec.n].concat(yr.map(function (sm) { return sm.st.n ? p(sm.st.avg) : ''; }), yr.map(function (sm) { return sm.st.n ? sm.st.hits + '/' + sm.st.n : ''; }), [o.years, mode() === 'rel' ? 'vs Nifty' : 'price']); });
        } else {
            var yrs = X.seasonYears(o.month, o.years, today());
            cols = ['Sector'].concat(yrs.map(function (y) { return X.MONTHS[o.month] + ' ' + y + ' %'; }), [X.MONTHS[o.month] + ' ' + curYear() + ' so far %', 'Usual by this day %', 'Years up', 'Average %', 'Median %', 'Best', 'Worst', 'Pattern', 'Source']);
            data = [B.nifty].concat(rows).map(function (r) {
                var sm = X.seasonMonth(r.tab, o.month, o.years), by = {}; sm.cells.forEach(function (c) { by[c.y] = c.ret; });
                var s = sm.st;
                return [r.sec.n].concat(yrs.map(function (y) { return p(by[y]); }), [sm.cur ? p(sm.cur.ret) : '', sm.cur ? p(sm.cur.usual) : '', s.n ? s.hits + '/' + s.n : '', s.n ? p(s.avg) : '', s.n ? p(s.med) : '', s.n ? s.best.y + ' ' + p(s.best.ret) : '', s.n ? s.worst.y + ' ' + p(s.worst.ret) : '', s.label.n, r.src]);
            });
        }
        IS.exportExcel('sector-seasonality-' + (ctx.S.mv.view === 'all' ? 'all-months' : X.MONTHS[o.month].toLowerCase()) + '-' + new Date().toISOString().slice(0, 10) + '.xls', cols, data);
    }
    /** For the AI: each sector in this month and next month over the chosen years. */
    function seasonText(list) {
        var B = build(), o = ctx ? st() : null;
        if (!B || !o) return '';
        var cm = curMonth(), nx = (cm + 1) % 12, keys = list ? list.map(function (r) { return r.sec.k; }) : null;
        return B.rows.filter(function (r) { return r.tab && (!keys || keys.indexOf(r.sec.k) >= 0); }).map(function (r) {
            return X.seasonLine(r.sec, X.seasonMonth(r.tab, cm, o.years), mode()) + '\n' + X.seasonLine(r.sec, X.seasonMonth(r.tab, nx, o.years), mode());
        }).join('\n');
    }
    /** The sector page: its twelve months at a glance (from the long prices when this PC has them). */
    function detailHtml() { return '<div class="sx-sub"><b>Seasonality</b><span class="muted sx-sdsub"></span><span class="sp"></span><a href="#" class="sx-sdgo">Compare the years <i class="fas fa-arrow-right"></i></a></div><div class="sx-chart sx-sdm"></div><div class="sx-sspt small sx-sdt"></div>'; }
    function wireDetail(box, r) {
        var c = box.querySelector('.sx-sdm');
        if (!c) return;
        load().then(function () {
            var B = build(), o = st(), row = B ? rowOf(B, r.sec.k) : null;
            if (!row) { c.innerHTML = '<div class="muted sx-pad">Not enough prices yet.</div>'; return; }
            var yr = X.seasonYear(row.tab, o.years), n = Math.max.apply(null, yr.map(function (sm) { return sm.st.n; }));
            box.querySelector('.sx-sdsub').textContent = ' · average return in each month, last ' + (n || o.years) + ' years' + (n < o.years ? ' (open the comparison to read ' + o.years + ' years)' : '');
            drawMonths(c, yr, mode() === 'rel' ? null : X.seasonYear(B.nifty.tab, o.years), curMonth(), function (m) { o.month = m; o.sel = r.sec.k; ctx.S.mv.view = 'month'; ctx.save(); ctx.repaintCard(true); });
            var cm = X.seasonMonth(row.tab, curMonth(), o.years), nm2 = X.seasonMonth(row.tab, (curMonth() + 1) % 12, o.years);
            box.querySelector('.sx-sdt').innerHTML = [cm, nm2].filter(function (sm) { return sm.st.n; }).map(function (sm) { return '<b>' + X.MONTHS_LONG[sm.month] + '</b>: up ' + sm.st.hits + '/' + sm.st.n + ', avg ' + pc(sm.st.avg) + ' <span class="sx-sea t' + sm.st.label.tone + '">' + esc(sm.st.label.n) + '</span>'; }).join(' · ');
        });
        var go = box.querySelector('.sx-sdgo');
        if (go) go.onclick = function (e) { e.preventDefault(); var o = st(); o.sel = r.sec.k; ctx.S.mv.view = 'month'; ctx.save(); ctx.repaintCard(true); };
    }

    /** For the stock calls: this month's seasonal pattern of a sector ({tone, text}), when there are 3+ years. */
    function seasonNow(k) {
        var B = ctx ? build() : null, row = B ? rowOf(B, k) : null;
        if (!row) return null;
        var sm = X.seasonMonth(row.tab, curMonth(), st().years), s = sm.st;
        if (s.n < 3) return null;
        return { tone: s.label.tone > 0 ? 1 : s.label.tone < 0 ? -1 : 0, text: X.MONTHS_LONG[sm.month] + ' was up in ' + s.hits + ' of the last ' + s.n + ' years (average ' + pc(s.avg) + ', ' + s.label.n.toLowerCase() + ')' };
    }
    function init(c) { ctx = c; st(); return load(); }
    /** Nifty's long daily history ({d, c}) back `years` years: the copy kept on this PC, read once when it does not reach back. */
    function benchLong(years) {
        var from = needFrom(years), sym = X.BENCH.s;
        return (L.loading || load()).then(function () {
            if (!needs(sym, from, false)) return LH[sym] && LH[sym].s;
            return fetchLong(sym, from).then(function () { persist(); L.ver++; return LH[sym].s; }, function () { return LH[sym] && LH[sym].s; });
        });
    }
    /**
     * Any stocks (and Nifty) back `years` years on one calendar — the long copy kept on this PC joined to the fresh two-year prices, read once
     * when it does not reach back (4 at a time) → {days, bench, px {sym: [] aligned}, sec {key: [] the sector series}, fails [syms not read]}.
     */
    function longFor(syms, years) {
        var from = needFrom(years), n = X.BENCH.s, list = E.uniq([n].concat(syms || []));
        return (L.loading || load()).then(function () {
            var miss = list.filter(function (s) { return needs(s, from, s !== n); }), fails = [];
            return pool(miss, 4, function (s) { return fetchLong(s, from).then(null, function () { fails.push(s); }); }).then(function () {
                if (miss.length) { persist(); L.ver++; }
                var lb = LH[n], rb = ctx.H(n), days = X.mergeSeries(lb && lb.s, rb && rb.s).d;
                function arr(sym) {
                    var l = LH[sym], r = ctx.H(sym);
                    var a = l && l.s ? X.alignTo(days, l.s) : null, b = r && r.s ? X.alignTo(days, r.s) : null;
                    return a || b ? X.spliceArr(a, b) : null;
                }
                var px = {}, sec = {}, B = build();
                (syms || []).forEach(function (s) { px[s] = arr(s); });
                if (B && B.days.length === days.length) B.rows.forEach(function (r) { if (r.c) sec[r.sec.k] = r.c; });
                return { days: days, bench: arr(n), px: px, sec: sec, fails: fails };
            });
        });
    }
    window.ISXS = {
        benchLong: benchLong, longFor: longFor,
        init: init, seasonNow: seasonNow, ctlHtml: ctlHtml, wireCtl: wireCtl, paint: paint, exportExcel: exportExcel, seasonText: seasonText, detailHtml: detailHtml, wireDetail: wireDetail,
        state: function () { return { loaded: L.loaded, busy: !!L.busy, done: L.done, total: L.total, fails: L.fails, err: L.err, syms: Object.keys(LH).length, ver: L.ver, ss: ctx ? st() : null }; },
        _build: function () { return build(); }
    };
})();
