/*
 * Internet Search — Sectors · movements and saved results (window.ISXM), used by is-sectors.js.
 *   - every sector's swings (price, or against Nifty 50; fine / normal / broad turn size) from is-sector-engine.js;
 *   - the movement map: one row per sector, up-moves green and down-moves red over time, the share of sectors in an
 *     up-move on top, days when many sectors turned together, and the latest turns with what caused them;
 *   - on a sector page: the movement chart with every turn, the move under way (how long moves like it lasted, a
 *     health check, the turn level), why the chosen turn happened (market vs sector, stocks, drivers, events, peers,
 *     the headlines of those days, an AI explanation), every movement, and the growth score over time;
 *   - "since your last look": turns, buy signals, quadrant and score changes since the last day this page was opened.
 * Kept on this PC (WMS 2.0 DuckDB through ISC.DB, else this page's storage): w2_sx_turns (turns with the day they were
 * first seen and their cause), w2_sx_snap (one snapshot per trading day), w2_sx_ai (AI outlooks, briefs and turn
 * explanations) and w2_sx_news (news read for a sector or a turn) — so the page shows them as soon as it opens.
 * Associations in price data, not proof of cause; information, not investment advice.
 */
var ISXM = (function () {
    'use strict';
    var E = window.ISE, C = window.ISC, X = window.ISXE, esc = E.esc, DB = C.DB;
    var UP = '#0aac23', DN = '#dc3c3d', DAYMS = 86400000;
    var MODES = ['abs', 'rel'], SENSES = ['fine', 'normal', 'broad'], RANGES = [[63, '3M'], [126, '6M'], [250, '1Y'], [500, '2Y']];
    var ctx = null, LIFE = {}, CAUSE = {}, SSER = {}, TURNS = {}, turnsLoading = {}, SNAP = { loaded: false, days: {} }, VISIT = { prev: 0 };
    var turnsSig = {}, snapSig = '', snapCleaned = false, saveT = null, SHIFTNEWS = {}, SHIFTAI = {};

    // ─────────────── helpers ───────────────
    function cal() { return ctx && ctx.cal(); }
    function dayAt(i) { var c = cal(); return c && c.days[i] != null ? c.days[i] : null; }
    function dlabel(i, long) { var d = dayAt(i); return d == null ? '' : new Date(d * DAYMS).toLocaleDateString([], long ? { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' } : { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }); }
    function lastDay() { var c = cal(); return c ? c.days[c.days.length - 1] : 0; }
    function nowIso() { return new Date().toISOString(); }
    function pc(v, d) { return X.pc(v, d); }
    function cls(v) { return v > 0 ? 'up' : v < 0 ? 'down' : 'flat'; }
    function arrow(dir) { return '<i class="fas fa-arrow-' + (dir > 0 ? 'up' : 'down') + '"></i>'; }
    function word(dir) { return dir > 0 ? 'up' : 'down'; }
    function nm(r) { return r.sec.short || r.sec.n; }
    function json(s, d) { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }
    function each(box, sel, fn) { if (box) Array.prototype.forEach.call(box.querySelectorAll(sel), fn); }

    function mv() {
        var S = ctx.S;
        if (!S.mv || typeof S.mv !== 'object') S.mv = {};
        var o = S.mv;
        if (MODES.indexOf(o.mode) < 0) o.mode = 'abs';
        if (SENSES.indexOf(o.sens) < 0) o.sens = 'normal';
        if (!o.range) o.range = 250;
        if (!o.dRange) o.dRange = 250;
        if (!o.sort) o.sort = 'turn';
        if (['tl', 'month', 'all'].indexOf(o.view) < 0) o.view = 'tl';
        if (!o.pick || typeof o.pick !== 'object') o.pick = {};
        return o;
    }
    function key() { return mv().mode + ':' + mv().sens; }

    // ─────────────── swings of one sector (every mode × size — cheap) ───────────────
    function movesOf(c, bench) {
        var out = {};
        if (!c || !bench) return out;
        var rel = c.map(function (v, i) { return v != null && bench[i] ? 100 * v / bench[i] : null; });
        MODES.forEach(function (m) {
            var s = m === 'abs' ? c : rel;
            SENSES.forEach(function (z) { var sw = X.swings(s, X.turnThreshold(s, z, m === 'rel' ? 0.02 : 0.03)); sw.series = s; out[m + ':' + z] = sw; });
        });
        return out;
    }
    function swOf(r, k) { return r && r.mv ? r.mv[k || key()] : null; }
    function allRes() { var R = ctx.res(); return Object.keys(R).map(function (k) { return R[k]; }).filter(function (r) { return r && r.A && r.mv; }); }
    function poolOf(k) { var out = []; allRes().forEach(function (r) { var sw = swOf(r, k); if (sw) { out = out.concat(sw.legs); if (sw.cur) out.push(sw.cur); } }); return out; }
    function lifeOf(r) {
        var id = r.sec.k + '|' + key();
        if (!(id in LIFE)) { var sw = swOf(r); LIFE[id] = sw && sw.cur ? X.trendLife(sw.cur, poolOf(key()), sw.legs) : null; }
        return LIFE[id];
    }
    function healthOf(r) {
        var sw = swOf(r);
        if (!sw || !sw.cur) return null;
        try { return X.legHealth(sw.cur, r.A, lifeOf(r), mv().mode === 'rel' ? { c: sw.series } : null); } catch (e) { return null; }
    }
    function driversOf(sec) {
        var D = ctx.drv();
        return (sec.drivers || []).map(function (d) {
            var meta = X.DRIVERS.filter(function (x) { return x.s === d.s; })[0] || { n: d.s };
            return D[d.s] ? { s: d.s, n: meta.n, rel: d.rel, why: d.why, c: D[d.s] } : null;
        }).filter(Boolean);
    }
    function causeOf(r, p, k) {
        if (!p || !r || !r.A) return null;
        k = k || key();
        var id = r.sec.k + '|' + k + '|' + p.i + p.kind;
        if (id in CAUSE) return CAUSE[id];
        var c = cal(), cs = null;
        var peers = allRes().filter(function (o) { return o !== r; }).map(function (o) { var sw = swOf(o, k); return { k: o.sec.k, n: nm(o), pivots: sw ? sw.pivots : [] }; });
        try { cs = X.shiftCause({ days: c.days, c: r.c, bench: c.bench, members: r.A.M || [], M: r.A.M || [], P: r.A.P, drivers: driversOf(r.sec), peers: peers }, p); } catch (e) { cs = null; }
        CAUSE[id] = cs;
        return cs;
    }
    function legFrom(sw, p) { if (!sw || !p) return null; if (sw.cur && sw.cur.i0 === p.i) return sw.cur; return sw.legs.filter(function (l) { return l.i0 === p.i && !l.partial; })[0] || null; }
    function pivotOf(sw, l) { return sw && l ? sw.pivots.filter(function (p) { return p.i === l.i0; })[0] || null : null; }
    function pickedPivot(r) {
        var sw = swOf(r); if (!sw || !sw.pivots.length) return null;
        var d = mv().pick[r.sec.k];
        if (d != null) { var hit = sw.pivots.filter(function (p) { return dayAt(p.i) === d; })[0]; if (hit) return hit; }
        return sw.pivots[sw.pivots.length - 1];
    }
    function pick(k, i) { mv().pick[k] = dayAt(i); ctx.save(); }
    function isNew(secK, p) {
        var m = TURNS[key()];
        if (!m || !m._n || !VISIT.prev) return false;
        var x = m[secK + '|' + X.dayStr(dayAt(p.i)) + '|' + p.kind];
        if (!x) return true;
        var t = Date.parse(x.first_seen || '');
        return isFinite(t) && t > VISIT.prev;
    }

    // ─────────────── shared controls (map and sector page) ───────────────
    function ctlHtml() {
        return '<div class="seg sx-mvmode" title="Moves of the price, or moves against Nifty 50 (the sector beating / trailing the market)"><button data-mode="abs">Price</button><button data-mode="rel">vs Nifty</button></div>' +
            '<div class="seg sx-mvsens" title="How big a move against the last high or low counts as a turn — scaled to each sector\'s volatility">' + SENSES.map(function (s) { return '<button data-sens="' + s + '">' + X.SENS_NAMES[s] + '</button>'; }).join('') + '</div>';
    }
    function paintCtl(box) {
        var o = mv();
        each(box, '[data-mode]', function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === o.mode); });
        each(box, '[data-sens]', function (b) { b.classList.toggle('on', b.getAttribute('data-sens') === o.sens); });
    }
    function wireCtl(box) {
        each(box, '[data-mode]', function (b) { b.onclick = function () { mv().mode = b.getAttribute('data-mode'); changed(); }; });
        each(box, '[data-sens]', function (b) { b.onclick = function () { mv().sens = b.getAttribute('data-sens'); changed(); }; });
        paintCtl(box);
    }
    function changed() { ctx.save(); paintCtl(ctx.el()); loadTurns().then(function () { paintMap(); ctx.paintTable(); ctx.paintDetail(); scheduleSave(); }); }

    // ─────────────── the movement map ───────────────
    function cardHtml() {
        return '<div class="sx-card sx-mv-card"><div class="sx-h"><b>Sector movements</b><span class="muted sx-mvsub"></span><span class="sp"></span>' +
            '<div class="seg sx-mvview" title="Over time, or the same month compared across the years"><button data-v="tl"><i class="fas fa-timeline"></i> Timeline</button><button data-v="month"><i class="fas fa-calendar-week"></i> Month by year</button><button data-v="all"><i class="fas fa-table-cells"></i> All months</button></div>' + ctlHtml() +
            '<span class="sx-tlctl"><div class="seg sx-mvrng">' + RANGES.map(function (x) { return '<button data-r="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
            '<select class="sx-mvsort" title="Order of the sectors"><option value="turn">Latest turn first</option><option value="move">Strongest move now</option><option value="score">Growth score</option><option value="name">Name</option></select></span>' +
            '<span class="sx-ssctl">' + ISXS.ctlHtml() + '</span></div>' +
            '<div class="sx-mvgrid"><div class="sx-mvmap"></div><div class="sx-mvside"><div class="sx-mvsh"><b>Latest turns</b><span class="muted"> · last 45 sessions · what caused them</span></div><div class="sx-mvturns"></div></div></div>' +
            '<div class="sx-mvnote muted"></div><div class="sx-ssn" hidden></div></div>';
    }
    function wireCard(card) {
        wireCtl(card);
        each(card, '.sx-mvrng [data-r]', function (b) { b.onclick = function () { mv().range = +b.getAttribute('data-r'); ctx.save(); paintMap(); }; });
        var so = card.querySelector('.sx-mvsort');
        so.value = mv().sort;
        so.onchange = function () { mv().sort = so.value; ctx.save(); paintMap(); };
        each(card, '.sx-mvview [data-v]', function (b) { b.onclick = function () { mv().view = b.getAttribute('data-v'); ctx.save(); paintMap(); }; });
        ISXS.wireCtl(card);
    }
    var SUBS = { tl: 'when each sector turned up or down — green up-moves, red down-moves', month: 'one month across the years — how each sector usually does in it', all: 'every month over the years — the consolidated seasonal pattern' };
    function sortList(list) {
        var s = mv().sort;
        return list.sort(function (a, b) {
            var ca = swOf(a).cur, cb = swOf(b).cur;
            if (s === 'name') return a.sec.n.localeCompare(b.sec.n);
            if (s === 'score') return (b.A.score || 0) - (a.A.score || 0);
            if (s === 'move') return (cb ? cb.ret : -9) - (ca ? ca.ret : -9);
            return (cb ? cb.at0 : -1) - (ca ? ca.at0 : -1) || (cb ? cb.i0 : -1) - (ca ? ca.i0 : -1);
        });
    }
    function paintMap() {
        var root = ctx.el(), card = root && root.querySelector('.sx-mv-card');
        if (!card) return;
        paintCtl(card);
        var o = mv(), tl = o.view === 'tl';
        each(card, '.sx-mvview [data-v]', function (b) { b.classList.toggle('on', b.getAttribute('data-v') === o.view); });
        card.querySelector('.sx-mvsub').textContent = SUBS[o.view];
        card.querySelector('.sx-tlctl').hidden = !tl; card.querySelector('.sx-ssctl').hidden = tl; card.querySelector('.sx-mvsens').hidden = !tl;
        card.querySelector('.sx-mvgrid').hidden = !tl; card.querySelector('.sx-mvnote').hidden = !tl; card.querySelector('.sx-ssn').hidden = tl;
        if (!tl) { ISXS.paint(card); return; }
        each(card, '.sx-mvrng [data-r]', function (b) { b.classList.toggle('on', +b.getAttribute('data-r') === o.range); });
        var box = card.querySelector('.sx-mvmap'), side = card.querySelector('.sx-mvturns'), note = card.querySelector('.sx-mvnote');
        var c = cal(), list = ctx.rows().filter(function (r) { return r.A && r.mv && swOf(r); });
        if (!c || !list.length) {
            box.innerHTML = ctx.busy() || !ctx.lastAt() ? '<div class="skel"><i style="height:260px"></i></div>' : '<div class="muted sx-pad">No movements yet.</div>';
            side.innerHTML = ''; note.textContent = '';
            return;
        }
        var n = c.days.length, i0 = Math.max(0, n - o.range), sel = ctx.S.sel;
        list = sortList(list);
        var data = list.map(function (r) { var sw = swOf(r); return { r: r, sw: sw, legs: sw.legs.concat(sw.cur ? [sw.cur] : []), dir: X.dirAt(sw, n) }; });
        var Wd = Math.max(560, box.clientWidth || 900), labW = 104, endW = 98, bandT = 4, bandH = 42, rowsT = bandT + bandH + 24, rowH = 19, barH = 13, Ht = rowsT + data.length * rowH + 22;
        var x = function (i) { return labW + (i - i0) / Math.max(1, n - 1 - i0) * (Wd - labW - endW); };
        var g = '';
        // months
        var lastLbl = -1e9, prevM = null;
        for (var i = i0; i < n; i++) {
            var dt = new Date(c.days[i] * DAYMS), m = dt.getUTCFullYear() * 12 + dt.getUTCMonth();
            if (prevM != null && m !== prevM) {
                g += '<line x1="' + x(i).toFixed(1) + '" x2="' + x(i).toFixed(1) + '" y1="' + (rowsT - 6) + '" y2="' + (Ht - 18) + '" stroke="#f1f5f9"/>';
                if (x(i) - lastLbl >= 54) { g += '<text class="ax" x="' + x(i).toFixed(1) + '" y="' + (Ht - 5) + '" text-anchor="middle">' + dt.toLocaleDateString([], { month: 'short', year: '2-digit', timeZone: 'UTC' }) + '</text>'; lastLbl = x(i); }
            }
            prevM = m;
        }
        // trend breadth: the share of sectors in an up-move each day
        var share = [], pts = [];
        for (var t = i0; t < n; t++) {
            var up = 0, tot = 0;
            data.forEach(function (d) { if (d.dir[t]) { tot++; if (d.dir[t] > 0) up++; } });
            share[t] = tot ? up / tot : null;
            if (share[t] != null) pts.push([x(t), bandT + (1 - share[t]) * bandH]);
        }
        if (pts.length > 1) {
            var line = pts.map(function (p, k) { return (k ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
            g += '<rect x="' + labW + '" y="' + bandT + '" width="' + (Wd - labW - endW) + '" height="' + bandH + '" fill="#fef2f2"/>';
            g += '<path d="' + line + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + (bandT + bandH) + ' L' + pts[0][0].toFixed(1) + ' ' + (bandT + bandH) + ' Z" fill="#dcfce7"/>';
            g += '<path d="' + line + '" fill="none" stroke="' + UP + '" stroke-width="1.4"/>';
            g += '<line x1="' + labW + '" x2="' + (Wd - endW) + '" y1="' + (bandT + bandH / 2) + '" y2="' + (bandT + bandH / 2) + '" stroke="#94a3b8" stroke-dasharray="3 3"/>';
        }
        var nowShare = share[n - 1];
        g += '<text class="mlb" x="' + (labW - 8) + '" y="' + (bandT + 16) + '" text-anchor="end">Trend breadth</text><text class="ax" x="' + (labW - 8) + '" y="' + (bandT + 29) + '" text-anchor="end">% in up-moves</text>';
        if (nowShare != null) g += '<text class="mend" x="' + (Wd - endW + 8) + '" y="' + (bandT + 18) + '" fill="' + (nowShare >= 0.5 ? '#166534' : '#991b1b') + '">' + Math.round(nowShare * 100) + '% up</text><text class="ax" x="' + (Wd - endW + 8) + '" y="' + (bandT + 31) + '">50% line dashed</text>';
        // days when many sectors turned together
        var mts = X.marketTurns(data.map(function (d) { return { k: d.r.sec.k, pivots: d.sw.pivots }; }), n, 5, 0.35).filter(function (q) { return q.i >= i0; });
        mts.forEach(function (q) {
            var xq = x(q.i).toFixed(1), col = q.dir > 0 ? UP : DN, ty = rowsT - 10;
            g += '<g class="mt"><title>' + esc(q.n + ' of ' + data.length + ' sectors turned ' + word(q.dir) + ' within a week of ' + dlabel(q.i, true)) + '</title>' +
                '<line x1="' + xq + '" x2="' + xq + '" y1="' + (bandT + bandH + 2) + '" y2="' + (Ht - 18) + '" stroke="' + col + '" stroke-opacity=".45" stroke-dasharray="4 3"/>' +
                '<path d="' + (q.dir > 0 ? 'M' + (+xq - 5) + ' ' + (ty + 5) + ' L' + (+xq + 5) + ' ' + (ty + 5) + ' L' + xq + ' ' + (ty - 4) : 'M' + (+xq - 5) + ' ' + (ty - 4) + ' L' + (+xq + 5) + ' ' + (ty - 4) + ' L' + xq + ' ' + (ty + 5)) + ' Z" fill="' + col + '"/>' +
                '<rect x="' + (+xq - 8) + '" y="' + (ty - 8) + '" width="16" height="16" fill="transparent"/></g>';
        });
        // one row per sector
        data.forEach(function (d, j) {
            var y = rowsT + j * rowH, r = d.r, cur = d.sw.cur, on = r.sec.k === sel;
            if (on) g += '<rect x="0" y="' + (y - 2) + '" width="' + Wd + '" height="' + rowH + '" fill="#eff6ff" rx="4"/>';
            g += '<text class="mlb' + (on ? ' on' : '') + '" x="' + (labW - 8) + '" y="' + (y + 11) + '" text-anchor="end">' + esc(nm(r)) + '</text>';
            d.legs.forEach(function (l) {
                if (l.i1 < i0) return;
                var xa = x(Math.max(l.i0, i0)), xb = x(l.i1), w = Math.max(1.2, xb - xa - 1.5);
                var op = l.partial ? 0.22 : 0.3 + 0.62 * Math.min(1, Math.abs(l.ret) / (l.thr || 0.05) / 4);
                g += '<rect x="' + (xa + 0.75).toFixed(1) + '" y="' + (y + (rowH - 4 - barH) / 2 + 1) + '" width="' + w.toFixed(1) + '" height="' + barH + '" rx="2" fill="' + (l.dir > 0 ? UP : DN) + '" fill-opacity="' + op.toFixed(2) + '"' + (l === cur ? ' stroke="' + (l.dir > 0 ? UP : DN) + '" stroke-width="1"' : '') + '/>';
            });
            if (cur) g += '<text class="mend" x="' + (Wd - endW + 8) + '" y="' + (y + 11) + '" fill="' + (cur.dir > 0 ? '#166534' : '#991b1b') + '">' + (cur.dir > 0 ? '▲' : '▼') + ' ' + cur.len + 'd ' + esc(pc(cur.ret)) + '</text>';
            else g += '<text class="ax" x="' + (Wd - endW + 8) + '" y="' + (y + 11) + '">no clear move</text>';
        });
        g += '<line class="hov" x1="0" x2="0" y1="' + (bandT) + '" y2="' + (Ht - 18) + '" stroke="#64748b" stroke-dasharray="2 3" visibility="hidden"/>';
        box.innerHTML = '<svg class="sx-mvsvg" viewBox="0 0 ' + Wd + ' ' + Ht + '" width="100%" role="img" aria-label="Sector movements over time: up-moves and down-moves per sector">' + g + '</svg><div class="tip" hidden></div>';
        var svg = box.querySelector('svg'), tip = box.querySelector('.tip'), hov = svg.querySelector('.hov');
        function at(ev) {
            var rc = svg.getBoundingClientRect(), sc = Wd / rc.width, mx = (ev.clientX - rc.left) * sc, my = (ev.clientY - rc.top) * sc;
            var ii = Math.round(i0 + (mx - labW) / (Wd - labW - endW) * (n - 1 - i0));
            return { rc: rc, sc: sc, mx: mx, my: my, i: Math.max(i0, Math.min(n - 1, ii)), j: Math.floor((my - rowsT + 2) / rowH), inPlot: mx >= labW && mx <= Wd - endW };
        }
        function legAt(d, i) { return d.legs.filter(function (l) { return i > l.i0 && i <= l.i1; })[0] || d.legs.filter(function (l) { return i === l.i0; })[0] || null; }
        svg.addEventListener('mousemove', function (ev) {
            var a = at(ev);
            if (!a.inPlot) { tip.hidden = true; hov.setAttribute('visibility', 'hidden'); return; }
            hov.setAttribute('x1', x(a.i)); hov.setAttribute('x2', x(a.i)); hov.setAttribute('visibility', 'visible');
            var html;
            if (a.my < rowsT - 4) html = '<small>' + esc(dlabel(a.i, true)) + '</small><div><b>' + (share[a.i] == null ? '—' : Math.round(share[a.i] * 100) + '%') + '</b> of sectors in an up-move</div>';
            else if (a.j >= 0 && a.j < data.length) {
                var d = data[a.j], l = legAt(d, a.i), cs = l && !l.partial ? causeOf(d.r, pivotOf(d.sw, l)) : null;
                html = '<b>' + esc(d.r.sec.n) + '</b> · ' + esc(dlabel(a.i, true)) + (l ? '<div>' + arrow(l.dir) + ' ' + (l.dir > 0 ? 'Up' : 'Down') + '-move ' + esc(dlabel(l.i0)) + ' → ' + (l === d.sw.cur ? 'now' : esc(dlabel(l.i1))) + '</div><div>' + l.len + ' sessions · <b>' + esc(pc(l.ret)) + '</b>' + (l.partial ? ' · started before the chart' : '') + '</div>' +
                    (l.at0 != null ? '<div><small>turn called ' + esc(dlabel(l.at0)) + '</small></div>' : '') + (cs ? '<div class="tw">Why: ' + esc(cs.headline) + '</div>' : '') : '<div class="muted">no clear move</div>') + '<div><small>click for its page</small></div>';
            } else { tip.hidden = true; return; }
            tip.innerHTML = html; tip.hidden = false;
            var tx = x(a.i) / a.sc, ty = a.my / a.sc;
            tip.style.left = (tx > a.rc.width * 0.6 ? tx - 260 : tx + 14) + 'px'; tip.style.top = Math.max(0, ty - 20) + 'px';
        });
        svg.addEventListener('mouseleave', function () { tip.hidden = true; hov.setAttribute('visibility', 'hidden'); });
        svg.addEventListener('click', function (ev) {
            var a = at(ev);
            if (a.j < 0 || a.j >= data.length || a.my < rowsT - 4) return;
            var d = data[a.j], l = a.inPlot ? legAt(d, a.i) : null, p = l ? pivotOf(d.sw, l) : null;
            if (p) pick(d.r.sec.k, p.i);
            ctx.select(d.r.sec.k);
        });
        paintTurns(side, data, n);
        var thr = data.map(function (d) { return d.sw.thr; }).sort(function (a, b) { return a - b; }), med = thr[Math.floor(thr.length / 2)];
        var sizeTxt = thr[0] === thr[thr.length - 1] ? esc(pc(med).replace('+', '')) + ' for every sector now (the minimum; it grows with a sector\'s volatility)' : esc(pc(thr[0]).replace('+', '')) + ' to ' + esc(pc(thr[thr.length - 1]).replace('+', '')) + ' (median ' + esc(pc(med).replace('+', '')) + '), scaled to each sector\'s volatility';
        note.innerHTML = '<i class="fas fa-circle-info"></i> A turn is called only after the ' + (o.mode === 'rel' ? 'line against Nifty' : 'price') + ' moves ' + X.SENS_NAMES[o.sens].toLowerCase() + '-size against its last high or low — ' + sizeTxt + ' — on the day it happens, never with later prices. ' +
            'Darker bars = bigger moves. Dashed lines: days when 35%+ of the sectors turned the same way within a week.' + (mts.length ? ' ' + mts.length + ' in view.' : '');
    }
    function paintTurns(side, data, n) {
        var list = [];
        data.forEach(function (d) { d.sw.pivots.forEach(function (p) { if (p.at >= n - 45) list.push({ d: d, p: p }); }); });
        list.sort(function (a, b) { return b.p.at - a.p.at || b.p.i - a.p.i; });
        side.innerHTML = list.length ? list.slice(0, 40).map(function (t) {
            var up = t.p.kind === 'L', dir = up ? 1 : -1, cs = causeOf(t.d.r, t.p), l = legFrom(t.d.sw, t.p), running = l && l === t.d.sw.cur;
            return '<a href="#" class="sx-tn ' + (up ? 'up' : 'dn') + '" data-k="' + t.d.r.sec.k + '" data-i="' + t.p.i + '">' + arrow(dir) + '<div><div><b>' + esc(t.d.r.sec.n) + '</b> turned ' + word(dir) + (isNew(t.d.r.sec.k, t.p) ? ' <span class="sx-new">NEW</span>' : '') + '</div>' +
                '<div class="muted">' + esc(dlabel(t.p.i)) + ' · called ' + esc(dlabel(t.p.at)) + (l ? ' · ' + (running ? esc(pc(l.ret)) + ' since, running' : 'then ' + esc(pc(l.ret)) + ' in ' + l.len + 'd') : '') + '</div>' +
                (cs ? '<div class="sx-tnw">' + esc(cs.headline) + '</div>' : '') + '</div></a>';
        }).join('') : '<div class="muted sx-pad">No sector turned in the last 45 sessions at this size.</div>';
        each(side, '.sx-tn', function (a) { a.onclick = function (e) { e.preventDefault(); pick(a.getAttribute('data-k'), +a.getAttribute('data-i')); ctx.select(a.getAttribute('data-k')); }; });
    }

    // ─────────────── table cell, alert words ───────────────
    function moveCell(r) {
        var sw = swOf(r), cur = sw && sw.cur;
        if (!cur) return '<span class="muted">—</span>';
        var h = r.A ? healthOf(r) : null;
        return '<span class="sx-mvp ' + (cur.dir > 0 ? 'up' : 'dn') + '" title="' + esc((cur.dir > 0 ? 'Up' : 'Down') + '-move since ' + dlabel(cur.i0, true) + ' (' + cur.len + ' sessions, ' + pc(cur.ret) + ')' + (h ? ' · health ' + h.score + '/100 — ' + h.verdict.n : '')) + '">' + (cur.dir > 0 ? '▲' : '▼') + ' ' + cur.len + 'd ' + esc(pc(cur.ret)) + '</span>';
    }
    function moveSort(r) { var sw = swOf(r); return sw && sw.cur ? sw.cur.ret : null; }
    function turnNow(r, k) { var sw = swOf(r, k); return sw && sw.cur ? sw.cur : null; }
    function alertDetail(a, r) {
        var sw = r.mv && r.mv[(a.mode || 'abs') + ':' + (a.sens || 'normal')], cur = sw && sw.cur;
        if (!cur) return '';
        var p = sw.pivots[sw.pivots.length - 1], cs = causeOf(r, p, (a.mode || 'abs') + ':' + (a.sens || 'normal'));
        return 'turned ' + word(cur.dir) + ' from ' + X.num(cur.v0) + ' on ' + dlabel(cur.i0, true) + ' (' + pc(cur.ret) + ' since)' + (cs ? '. ' + cs.headline : '') + '.';
    }

    // ─────────────── the sector page ───────────────
    function detailHtml(r) {
        var o = mv();
        return '<div class="sx-mvd"><div class="sx-sub"><b><i class="fas fa-wave-square"></i> Movement</b><span class="muted"> — when it turned up or down, why, and how long moves like this one last</span><span class="sp"></span>' + ctlHtml() +
            '<div class="sd-r sx-rng sx-mvdr">' + RANGES.map(function (x) { return '<button data-r="' + x[0] + '" class="' + (o.dRange === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div></div>' +
            '<div class="sx-mv2"><div><div class="sx-chart sx-mvc"></div><div class="sx-mvleg"><span><i style="background:' + UP + '"></i>up-move</span><span><i style="background:' + DN + '"></i>down-move</span><span>● a turn (click it) · ○ the day it was called</span><span><b class="dash dn"></b>turn level</span><span><b class="dash up"></b>typical end</span></div>' +
            '<div class="sx-sub"><b>Growth score over time</b><span class="muted"> — from the prices known each day; ▲▼ = turns</span></div><div class="sx-chart sx-scc"><div class="muted">working…</div></div></div>' +
            '<div class="sx-mvr">' + curHtml(r) + '</div></div>' +
            '<div class="sx-why"></div>' +
            '<div class="sx-sub"><b>Every movement</b><span class="muted"> — newest first; click one for what turned it</span></div><div class="sx-legs">' + legsHtml(r) + '</div></div>';
    }
    function curHtml(r) {
        var sw = swOf(r), cur = sw && sw.cur, o = mv();
        if (!cur) return '<div class="sx-mvcur"><div class="muted">No clear move yet — it has not moved ' + esc(pc(sw ? sw.thr : 0.05).replace('+', '')) + ' either way from a high or low.</div></div>';
        var up = cur.dir > 0, life = lifeOf(r), h = healthOf(r), unit = o.mode === 'rel' ? ' vs Nifty' : '';
        var disp = function (v) { return o.mode === 'rel' ? (100 * v / cur.v0).toFixed(1) : X.num(v); };
        var html = '<div class="sx-mvcur ' + (up ? 'up' : 'dn') + '"><div class="sx-mvh">' + '<span class="sx-mvbig">' + arrow(cur.dir) + '</span><div><b>' + (up ? 'Up' : 'Down') + '-move' + esc(unit) + ' since ' + esc(dlabel(cur.i0, true)) + '</b>' +
            '<div class="muted">turn called ' + esc(dlabel(cur.at0, true)) + ', after ' + esc(pc(cur.dir * cur.thr)) + ' from the ' + (up ? 'low' : 'high') + '</div></div></div>' +
            '<div class="sx-mvk"><div><span>Sessions</span><b>' + cur.len + '</b></div><div><span>Move</span><b class="' + cls(cur.ret) + '">' + esc(pc(cur.ret)) + '</b></div><div><span>From the ' + (up ? 'high' : 'low') + '</span><b class="' + cls(cur.fromExt) + '">' + esc(pc(cur.fromExt)) + '</b></div></div>' +
            '<div class="sx-turnlv"><i class="fas fa-flag"></i> It turns ' + (up ? 'down' : 'up') + ' if it ' + (up ? 'falls below' : 'rises above') + ' <b>' + (o.mode === 'rel' ? 'its line against Nifty ' + disp(cur.turnLevel) : X.num(cur.turnLevel)) + '</b> <span class="muted">(' + esc(pc(cur.turnDist)) + ' from here)</span></div>';
        html += '<div class="sx-mvsec"><b>How long can it continue?</b></div>';
        if (!life || life.few) html += '<div class="muted">Not enough earlier ' + word(cur.dir) + '-moves at this size to compare with yet.</div>';
        else {
            if (life.stretched) html += '<div class="sx-life warn"><i class="fas fa-hourglass-end"></i> Older than almost every ' + word(cur.dir) + '-move of the last two years (' + life.n + ' moves, every sector) — on borrowed time.</div>';
            else html += '<div class="sx-lifek"><div><span>Lasts 10 more sessions</span><b>' + Math.round(life.p10 * 100) + '%</b></div><div><span>21 more (a month)</span><b>' + Math.round(life.p21 * 100) + '%</b></div><div><span>Median left</span><b>' + (life.med == null ? '60+' : life.med) + ' <small>sessions</small></b><small>' + (life.q25 != null ? 'half end between ' + life.q25 + ' and ' + (life.q75 == null ? '60+' : life.q75) : '') + '</small></div></div>' +
                '<div class="sx-lifec"></div>';
            html += '<div class="sx-lifet">' + life.n + ' earlier ' + word(cur.dir) + '-moves (all sectors, same size) lasted a median <b>' + Math.round(life.medLen) + '</b> sessions (half between ' + Math.round(life.q25Len) + ' and ' + Math.round(life.q75Len) + ') and ran a median <b>' + life.medMag.toFixed(1) + '×</b> the turn size. ' +
                'This one is ' + cur.len + ' sessions old; ' + Math.round(life.longer * 100) + '% of them ran longer. ' + (life.reached ? 'It has already gone further than a typical move.' : 'A typical end would be around <b>' + disp(life.target) + '</b> (' + esc(pc(life.targetDist)) + ' from here) — ' + Math.round(Math.min(1, life.used) * 100) + '% of a typical move is done.') +
                (life.ownN ? ' Its own past ' + word(cur.dir) + '-moves: ' + life.ownN + ', median ' + Math.round(life.ownMedLen) + ' sessions, ' + esc(pc(life.ownMedRet)) + '.' : '') + '</div>';
        }
        if (h) {
            html += '<div class="sx-mvsec"><b>Health of the move</b> <span class="sx-hs h-' + h.verdict.k + '">' + h.score + '/100 · ' + esc(h.verdict.n) + '</span></div><ul class="sx-sigs">' + h.signals.map(function (s) {
                return '<li class="' + (s.s > 0 ? 'p' : s.s < 0 ? 'n' : 'z') + '"><i class="fas ' + (s.s > 0 ? 'fa-circle-check' : s.s < 0 ? 'fa-circle-xmark' : 'fa-circle-minus') + '"></i>' + esc(s.text) + '</li>';
            }).join('') + '</ul>';
        }
        html += '<div class="muted sx-mvfoot">From past price behaviour of every sector at this scale — a guide, not a forecast.</div></div>';
        return html;
    }
    function legsHtml(r) {
        var sw = swOf(r);
        if (!sw || !sw.pivots.length) return '<div class="muted">No turns yet at this size.</div>';
        var sel = pickedPivot(r), list = sw.legs.filter(function (l) { return !l.partial; }).concat(sw.cur ? [sw.cur] : []).reverse();
        return '<div class="sx-scroll sx-legsb"><table class="sx-t sx-lt"><thead><tr><th class="l">Move</th><th>From</th><th>To</th><th>Sessions</th><th>Change</th><th title="Sessions from the turning point to the day the turn was called">Called after</th><th class="l">What turned it</th></tr></thead><tbody>' + list.map(function (l) {
            var p = pivotOf(sw, l), cs = causeOf(r, p), on = p && sel && p.i === sel.i;
            return '<tr data-i="' + (p ? p.i : '') + '" class="' + (on ? 'sel' : '') + '"><td class="l"><span class="sx-mvp ' + (l.dir > 0 ? 'up' : 'dn') + '">' + (l.dir > 0 ? '▲ Up' : '▼ Down') + '</span>' + (l === sw.cur ? ' <span class="sx-tag">running</span>' : '') + '</td>' +
                '<td>' + esc(dlabel(l.i0)) + '</td><td>' + (l === sw.cur ? 'now' : esc(dlabel(l.i1))) + '</td><td class="n">' + l.len + '</td><td class="n ' + cls(l.ret) + '"><b>' + esc(pc(l.ret)) + '</b></td>' +
                '<td class="n">' + (p ? (p.at - p.i) + 'd' : '—') + '</td><td class="l sx-ltw">' + (cs ? esc(cs.headline) : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    function wireDetail(box, r) {
        var d = box.querySelector('.sx-mvd');
        if (!d) return;
        wireCtl(d);
        each(d, '.sx-mvdr [data-r]', function (b) { b.onclick = function () { mv().dRange = +b.getAttribute('data-r'); ctx.save(); ctx.paintDetail(); }; });
        each(d, '.sx-lt tbody tr[data-i]', function (tr) { tr.onclick = function () { var i = tr.getAttribute('data-i'); if (i === '') return; pick(r.sec.k, +i); paintWhy(box, r, true); each(d, '.sx-lt tbody tr', function (x) { x.classList.toggle('sel', x === tr); }); drawMove(d.querySelector('.sx-mvc'), r); }; });
        drawMove(d.querySelector('.sx-mvc'), r);
        var life = lifeOf(r), lc = d.querySelector('.sx-lifec');
        if (lc && life && !life.few && !life.stretched) drawLife(lc, r);
        paintWhy(box, r, false);
        drawScore(d.querySelector('.sx-scc'), r);
    }
    /** The price (or the line against Nifty, 100 = the start of the chart) with leg bands, turns, the turn level and the typical end. */
    function drawMove(box, r) {
        var sw = swOf(r), c = cal();
        if (!box || !sw || !c) return;
        var o = mv(), n = c.days.length, i0 = Math.max(0, n - o.dRange), s = sw.series, rel = o.mode === 'rel';
        var base = null; for (var b = i0; b < n; b++) if (s[b] != null) { base = s[b]; break; }
        if (base == null) { box.innerHTML = '<div class="muted">No data.</div>'; return; }
        var f = rel ? 100 / base : 1, v = function (i) { return s[i] == null ? null : s[i] * f; };
        var cur = sw.cur, life = lifeOf(r), sel = pickedPivot(r);
        var Wd = Math.max(320, box.clientWidth || 620), Ht = 260, pad = { l: 8, r: 92, t: 18, b: 24 };
        var mn = Infinity, mx = -Infinity;
        for (var i = i0; i < n; i++) { var q = v(i); if (q != null) { mn = Math.min(mn, q); mx = Math.max(mx, q); } }
        var extra = [];
        if (cur) extra.push(cur.turnLevel * f);
        if (cur && life && !life.few && !life.reached) extra.push(life.target * f);
        extra.forEach(function (e) { if (e > mn - (mx - mn) * 0.6 && e < mx + (mx - mn) * 0.6) { mn = Math.min(mn, e); mx = Math.max(mx, e); } });
        var pv = (mx - mn) * 0.08 || 1; mn -= pv; mx += pv;
        var x = function (k) { return pad.l + (k - i0) / Math.max(1, n - 1 - i0) * (Wd - pad.l - pad.r); };
        var y = function (val) { return pad.t + (1 - (val - mn) / (mx - mn)) * (Ht - pad.t - pad.b); };
        var g = '';
        sw.legs.concat(cur ? [cur] : []).forEach(function (l) {
            if (l.i1 < i0) return;
            var xa = x(Math.max(l.i0, i0)), xb = x(l.i1);
            g += '<rect x="' + xa.toFixed(1) + '" y="' + pad.t + '" width="' + Math.max(1, xb - xa).toFixed(1) + '" height="' + (Ht - pad.t - pad.b) + '" fill="' + (l.dir > 0 ? UP : DN) + '" fill-opacity="' + (l === cur ? 0.12 : 0.07) + '"/>';
        });
        for (var k = 0; k <= 4; k++) { var ty = y(mn + (mx - mn) * k / 4); g += '<line x1="' + pad.l + '" x2="' + (Wd - pad.r) + '" y1="' + ty.toFixed(1) + '" y2="' + ty.toFixed(1) + '" stroke="#eef2f7"/>'; }
        for (var qd = 0; qd < 5; qd++) { var ii = Math.round(i0 + (n - 1 - i0) * qd / 4); g += '<text class="ax" x="' + x(ii).toFixed(1) + '" y="' + (Ht - 6) + '" text-anchor="' + (qd === 0 ? 'start' : qd === 4 ? 'end' : 'middle') + '">' + esc(dlabel(ii)) + '</text>'; }
        var d = '', st = false;
        for (var j = i0; j < n; j++) { var val = v(j); if (val == null) { st = false; continue; } d += (st ? 'L' : 'M') + x(j).toFixed(1) + ' ' + y(val).toFixed(1); st = true; }
        g += '<path d="' + d + '" fill="none" stroke="#1e293b" stroke-width="1.8" stroke-linejoin="round"/>';
        var ends = [];
        if (cur) {
            var yl = y(cur.turnLevel * f);
            if (yl > pad.t && yl < Ht - pad.b) { g += '<line x1="' + x(Math.max(cur.ext, i0)).toFixed(1) + '" x2="' + (Wd - pad.r) + '" y1="' + yl.toFixed(1) + '" y2="' + yl.toFixed(1) + '" stroke="' + (cur.dir > 0 ? DN : UP) + '" stroke-width="1.3" stroke-dasharray="5 3"/>'; ends.push({ y: yl, t: 'turn ' + (rel ? (cur.turnLevel * f).toFixed(1) : X.num(cur.turnLevel, 0)), col: cur.dir > 0 ? DN : UP }); }
            if (life && !life.few && !life.reached) {
                var yt = y(life.target * f);
                if (yt > pad.t && yt < Ht - pad.b) { g += '<line x1="' + x(Math.max(cur.i0, i0)).toFixed(1) + '" x2="' + (Wd - pad.r) + '" y1="' + yt.toFixed(1) + '" y2="' + yt.toFixed(1) + '" stroke="' + (cur.dir > 0 ? UP : DN) + '" stroke-width="1.3" stroke-dasharray="2 3"/>'; ends.push({ y: yt, t: 'typical end ' + (rel ? (life.target * f).toFixed(1) : X.num(life.target, 0)), col: cur.dir > 0 ? UP : DN }); }
            }
        }
        var lv = v(n - 1); if (lv != null) ends.push({ y: y(lv), t: rel ? lv.toFixed(1) : X.num(lv, 0), col: '#1e293b', b: true });
        ends.sort(function (a, z) { return a.y - z.y; });
        for (var e = 1; e < ends.length; e++) if (ends[e].y - ends[e - 1].y < 13) ends[e].y = ends[e - 1].y + 13;
        ends.forEach(function (o2) { g += '<text class="el" x="' + (Wd - pad.r + 6) + '" y="' + (o2.y + 4).toFixed(1) + '" fill="' + o2.col + '"' + (o2.b ? ' font-weight="800"' : '') + '>' + esc(o2.t) + '</text>'; });
        sw.pivots.forEach(function (p) {
            if (p.i < i0) return;
            var px = x(p.i), py = y(v(p.i)), up = p.kind === 'L', col = up ? UP : DN, on = sel && sel.i === p.i;
            if (p.at < n && v(p.at) != null) g += '<circle cx="' + x(p.at).toFixed(1) + '" cy="' + y(v(p.at)).toFixed(1) + '" r="3" fill="#fff" stroke="' + col + '" stroke-width="1.4"><title>Turn called ' + esc(dlabel(p.at, true)) + '</title></circle>';
            if (on) g += '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="9" fill="none" stroke="' + col + '" stroke-width="2"/>';
            g += '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="4.5" fill="' + col + '" stroke="#fff" stroke-width="1.5"/>';
            g += '<text class="pv" x="' + px.toFixed(1) + '" y="' + (up ? py + 16 : py - 9).toFixed(1) + '" text-anchor="middle" fill="' + col + '">' + (up ? '▲' : '▼') + ' ' + esc(dlabel(p.i)) + '</text>';
            g += '<circle class="pvhit" data-i="' + p.i + '" cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="11" fill="transparent" style="cursor:pointer"><title>' + esc((up ? 'Turned up ' : 'Turned down ') + dlabel(p.i, true) + ' — click for why') + '</title></circle>';
        });
        g += '<line class="hov" x1="0" x2="0" y1="' + pad.t + '" y2="' + (Ht - pad.b) + '" stroke="#94a3b8" stroke-dasharray="2 3" visibility="hidden"/>';
        box.innerHTML = '<svg class="chart" viewBox="0 0 ' + Wd + ' ' + Ht + '" width="100%">' + g + '</svg><div class="tip" hidden></div>';
        var svg = box.querySelector('svg'), hov = svg.querySelector('.hov'), tip = box.querySelector('.tip');
        var legs = sw.legs.concat(cur ? [cur] : []);
        svg.addEventListener('mousemove', function (ev) {
            var rc = svg.getBoundingClientRect(), mxp = (ev.clientX - rc.left) * (Wd / rc.width);
            var i = Math.round(i0 + (mxp - pad.l) / (Wd - pad.l - pad.r) * (n - 1 - i0)); i = Math.max(i0, Math.min(n - 1, i));
            var l = legs.filter(function (q) { return i > q.i0 && i <= q.i1; })[0];
            hov.setAttribute('x1', x(i)); hov.setAttribute('x2', x(i)); hov.setAttribute('visibility', 'visible');
            tip.innerHTML = '<small>' + esc(dlabel(i, true)) + '</small><div><b>' + (v(i) == null ? '—' : rel ? v(i).toFixed(1) : X.num(v(i))) + '</b>' + (rel ? ' vs Nifty' : '') + '</div>' +
                (l ? '<div>' + arrow(l.dir) + ' ' + (l.dir > 0 ? 'up' : 'down') + '-move, day ' + (i - l.i0) + ' of ' + l.len + (l === cur ? ' (running)' : '') + '</div>' : '');
            tip.hidden = false;
            var tx = x(i) * (rc.width / Wd);
            tip.style.left = (tx > rc.width / 2 ? tx - 190 : tx + 12) + 'px'; tip.style.top = '8px';
        });
        svg.addEventListener('mouseleave', function () { hov.setAttribute('visibility', 'hidden'); tip.hidden = true; });
        each(svg, '.pvhit', function (cnode) {
            cnode.addEventListener('click', function () {
                pick(r.sec.k, +cnode.getAttribute('data-i'));
                var root = box.closest('.sx-detail');
                drawMove(box, r); paintWhy(root, r, true);
                each(root, '.sx-lt tbody tr', function (tr) { tr.classList.toggle('sel', tr.getAttribute('data-i') === cnode.getAttribute('data-i')); });
            });
        });
    }
    /** The chance the move is still running n sessions from now, given its age (Kaplan–Meier over earlier moves). */
    function drawLife(box, r) {
        var sw = swOf(r), cur = sw.cur, same = poolOf(key()).filter(function (l) { return l.dir === cur.dir && !l.partial && l !== cur; });
        var sv = X.survival(same.map(function (l) { return { len: l.len, done: l.done !== false }; })), Sa = X.survAt(sv, cur.len);
        if (!(Sa > 0.02)) { box.innerHTML = ''; return; }
        var H = 63, Wd = Math.max(240, box.clientWidth || 320), Ht = 96, pad = { l: 30, r: 8, t: 8, b: 18 };
        var x = function (h) { return pad.l + h / H * (Wd - pad.l - pad.r); }, y = function (p) { return pad.t + (1 - p) * (Ht - pad.t - pad.b); };
        var d = '', prev = 1;
        for (var h = 0; h <= H; h++) { var p = Math.min(1, X.survAt(sv, cur.len + h) / Sa); d += (h ? 'L' + x(h).toFixed(1) + ' ' + y(prev).toFixed(1) + ' ' : 'M' + x(0) + ' ' + y(1) + ' ') + 'L' + x(h).toFixed(1) + ' ' + y(p).toFixed(1) + ' '; prev = p; }
        var col = cur.dir > 0 ? UP : DN, g = '';
        [0, 0.5, 1].forEach(function (q) { g += '<line x1="' + pad.l + '" x2="' + (Wd - pad.r) + '" y1="' + y(q) + '" y2="' + y(q) + '" stroke="#eef2f7"/><text class="ax" x="' + (pad.l - 4) + '" y="' + (y(q) + 3) + '" text-anchor="end">' + Math.round(q * 100) + '%</text>'; });
        [0, 10, 21, 42, 63].forEach(function (q) { g += '<text class="ax" x="' + x(q).toFixed(1) + '" y="' + (Ht - 5) + '" text-anchor="' + (q === 0 ? 'start' : q === 63 ? 'end' : 'middle') + '">' + (q ? '+' + q : 'now') + '</text>'; });
        g += '<path d="' + d + ' L' + x(H) + ' ' + y(0) + ' L' + x(0) + ' ' + y(0) + ' Z" fill="' + col + '" fill-opacity=".1"/><path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="1.8"/>';
        box.innerHTML = '<div class="sx-lifecap">Chance it is still running … sessions from now</div><svg class="chart" viewBox="0 0 ' + Wd + ' ' + Ht + '" width="100%" role="img" aria-label="Chance the move is still running">' + g + '</svg>';
    }
    function drawScore(box, r) {
        var c = cal(); if (!box || !c) return;
        var o = mv(), n = c.days.length, i0 = Math.max(200, n - o.dRange), id = r.sec.k + '|' + n + '|' + lastDay() + '|' + o.dRange + '|' + (r.A.M || []).length;
        function draw(pts) {
            if (!box.isConnected) return;
            if (!pts || pts.length < 3) { box.innerHTML = '<div class="muted">Needs 200+ sessions of history.</div>'; return; }
            var Wd = Math.max(320, box.clientWidth || 620), Ht = 130, pad = { l: 26, r: 92, t: 6, b: 20 }, a = pts[0].i;
            var x = function (i) { return pad.l + (i - a) / Math.max(1, n - 1 - a) * (Wd - pad.l - pad.r); }, y = function (s) { return pad.t + (1 - s / 100) * (Ht - pad.t - pad.b); };
            var g = '<rect x="' + pad.l + '" y="' + y(100) + '" width="' + (Wd - pad.l - pad.r) + '" height="' + (y(65) - y(100)) + '" fill="#f0fdf4"/><rect x="' + pad.l + '" y="' + y(45) + '" width="' + (Wd - pad.l - pad.r) + '" height="' + (y(0) - y(45)) + '" fill="#fef2f2"/>';
            [0, 45, 65, 100].forEach(function (q) { g += '<text class="ax" x="' + (pad.l - 4) + '" y="' + (y(q) + 3) + '" text-anchor="end">' + q + '</text>'; });
            var d = pts.map(function (p, k) { return (k ? 'L' : 'M') + x(p.i).toFixed(1) + ' ' + y(p.s).toFixed(1); }).join(' ');
            g += '<path d="' + d + '" fill="none" stroke="#0f766e" stroke-width="1.8" stroke-linejoin="round"/>';
            var sw = swOf(r);
            (sw ? sw.pivots : []).forEach(function (p) { if (p.i < a) return; var px = x(p.i), up = p.kind === 'L'; g += '<text class="pv" x="' + px.toFixed(1) + '" y="' + (Ht - pad.b - 3) + '" text-anchor="middle" fill="' + (up ? UP : DN) + '">' + (up ? '▲' : '▼') + '</text>'; });
            var last = pts[pts.length - 1];
            g += '<text class="el" x="' + (Wd - pad.r + 6) + '" y="' + (y(last.s) + 4) + '" fill="#0f766e" font-weight="800">' + last.s + ' now</text><text class="ax" x="' + (Wd - pad.r + 6) + '" y="' + (y(65) + 3) + '">65 strong</text><text class="ax" x="' + (Wd - pad.r + 6) + '" y="' + (y(45) + 3) + '">45 weak</text>';
            for (var q = 0; q < 5; q++) { var ii = Math.round(a + (n - 1 - a) * q / 4); g += '<text class="ax" x="' + x(ii).toFixed(1) + '" y="' + (Ht - 5) + '" text-anchor="' + (q === 0 ? 'start' : q === 4 ? 'end' : 'middle') + '">' + esc(dlabel(ii)) + '</text>'; }
            g += '<line class="hov" x1="0" x2="0" y1="' + pad.t + '" y2="' + (Ht - pad.b) + '" stroke="#94a3b8" stroke-dasharray="2 3" visibility="hidden"/>';
            box.innerHTML = '<svg class="chart" viewBox="0 0 ' + Wd + ' ' + Ht + '" width="100%" role="img" aria-label="Growth score over time">' + g + '</svg><div class="tip" hidden></div>';
            var svg = box.querySelector('svg'), hov = svg.querySelector('.hov'), tip = box.querySelector('.tip');
            svg.addEventListener('mousemove', function (ev) {
                var rc = svg.getBoundingClientRect(), mxp = (ev.clientX - rc.left) * (Wd / rc.width), best = pts[0];
                pts.forEach(function (p) { if (Math.abs(x(p.i) - mxp) < Math.abs(x(best.i) - mxp)) best = p; });
                hov.setAttribute('x1', x(best.i)); hov.setAttribute('x2', x(best.i)); hov.setAttribute('visibility', 'visible');
                tip.innerHTML = '<small>' + esc(dlabel(best.i, true)) + '</small><div>Growth score <b>' + best.s + '</b></div>' + (best.q ? '<div>' + esc(best.q) + '</div>' : '');
                tip.hidden = false;
                var tx = x(best.i) * (rc.width / Wd); tip.style.left = (tx > rc.width / 2 ? tx - 170 : tx + 12) + 'px'; tip.style.top = '4px';
            });
            svg.addEventListener('mouseleave', function () { hov.setAttribute('visibility', 'hidden'); tip.hidden = true; });
        }
        if (SSER[id]) { draw(SSER[id]); return; }
        setTimeout(function () {
            var pts = null;
            try { pts = X.scoreSeries({ days: c.days, c: r.c, bench: c.bench, P: r.A.P, B: r.A.B, M: r.A.M || [] }, i0, o.dRange > 260 ? 3 : o.dRange > 130 ? 2 : 1); } catch (e) { pts = null; }
            SSER[id] = pts; draw(pts);
        }, 40);
    }

    // ─────────────── why a turn happened ───────────────
    var RICON = { market: 'fa-globe', sector: 'fa-bullseye', mixed: 'fa-scale-balanced', broad: 'fa-people-group', narrow: 'fa-user-tie', members: 'fa-users', driver: 'fa-gauge-high', rsi: 'fa-temperature-half', hi52: 'fa-mountain', lo52: 'fa-arrow-down-short-wide', cross50: 'fa-right-left', cross200: 'fa-right-left', bigday: 'fa-bolt', rsline: 'fa-chart-line', peers: 'fa-layer-group' };
    function whyHtml(r, p) {
        var cs = causeOf(r, p), sw = swOf(r), up = p.kind === 'L', dir = up ? 1 : -1, idx = sw.pivots.indexOf(p);
        if (!cs) return '';
        var o = mv(), l = legFrom(sw, p);
        var html = '<div class="sx-whyc"><div class="sx-whyh"><span class="sx-whyi ' + (up ? 'up' : 'dn') + '"><i class="fas fa-arrow-trend-' + (up ? 'up' : 'down') + '"></i></span><div><b>Why ' + esc(r.sec.n) + ' turned ' + word(dir) + ' — ' + esc(dlabel(p.i, true)) + '</b>' +
            '<div class="muted">' + (up ? 'Low' : 'High') + ' of ' + (o.mode === 'rel' ? 'the line against Nifty' : X.num(r.c[p.i])) + '; the turn was called ' + esc(dlabel(p.at, true)) + ' (' + (p.at - p.i) + ' sessions later)' + (l ? '; the move that followed: ' + esc(pc(l.ret)) + ' in ' + l.len + ' sessions' + (l === sw.cur ? ' so far' : '') : '') + '. Measured over the ' + cs.span + ' sessions after the turn.</div></div><span class="sp"></span>' +
            '<button class="btn sm sx-whynav" data-step="-1"' + (idx <= 0 ? ' disabled' : '') + ' title="The turn before"><i class="fas fa-chevron-left"></i></button><button class="btn sm sx-whynav" data-step="1"' + (idx >= sw.pivots.length - 1 ? ' disabled' : '') + ' title="The turn after"><i class="fas fa-chevron-right"></i></button></div>';
        html += '<div class="sx-chips">' + cs.headline.split(' · ').map(function (t) { return '<span class="sx-chip">' + esc(t) + '</span>'; }).join('') + '</div>';
        if (cs.share != null) {
            var ms = Math.round(cs.share * 100);
            html += '<div class="sx-split"><div class="sx-splitb"><i class="m" style="width:' + ms + '%"></i><i class="s" style="width:' + (100 - ms) + '%"></i></div><div class="sx-splitl"><span><i class="dot m"></i><b>Market ' + ms + '%</b> — Nifty ' + esc(pc(cs.nifty)) + ' × beta ' + cs.beta.toFixed(2) + ' = ' + esc(pc(cs.market)) + '</span>' +
                '<span><i class="dot s"></i><b>The sector itself ' + (100 - ms) + '%</b> — ' + esc(pc(cs.specific)) + ' beyond the market (total ' + esc(pc(cs.ret)) + ')</span></div></div>';
        }
        html += '<ul class="sx-rsn">' + cs.reasons.slice(0, 7).map(function (x) { return '<li><i class="fas ' + (RICON[x.k] || 'fa-circle-info') + '"></i><span>' + esc(x.text) + '</span></li>'; }).join('') + '</ul>';
        var cols = [];
        if (cs.members.list.length) {
            var mx = Math.max.apply(null, cs.members.list.map(function (m) { return Math.abs(m.ret); })) || 1;
            cols.push('<div><h4>Its stocks over those sessions <small>' + cs.members.with + ' of ' + cs.members.n + ' with the turn</small></h4><table class="sx-mini">' + cs.members.list.slice(0, 9).map(function (m) {
                var w = m.ret * dir > 0;
                return '<tr><td>' + (w ? '<i class="fas fa-check up"></i>' : '<i class="fas fa-xmark down"></i>') + ' ' + esc(m.n) + '</td><td class="n ' + cls(m.ret) + '">' + esc(pc(m.ret)) + '</td><td class="b"><i style="width:' + Math.round(Math.abs(m.ret) / mx * 100) + '%;background:' + (m.ret >= 0 ? UP : DN) + '"></i></td></tr>';
            }).join('') + '</table>' + (cs.breadth.before != null && cs.breadth.after != null ? '<div class="muted sx-sm">Stocks above their 50-day average: ' + cs.breadth.before.toFixed(0) + '% → ' + cs.breadth.after.toFixed(0) + '%</div>' : '') + '</div>');
        }
        if (cs.drivers.length) {
            cols.push('<div><h4>Macro drivers <small>move over the same sessions</small></h4><table class="sx-mini">' + cs.drivers.map(function (d) {
                return '<tr><td>' + esc(d.n) + '</td><td class="n ' + cls(d.move) + '">' + esc(pc(d.move)) + '</td><td class="n">' + (d.z != null ? Math.abs(d.z).toFixed(1) + '×' : '') + '</td><td>' + (d.fits === true ? '<span class="sx-pill p-met sm">fits the turn</span>' : d.fits === false ? '<span class="sx-pill p-far sm">against it</span>' : '<span class="sx-pill p-na sm">mixed rule</span>') + '</td></tr>';
            }).join('') + '</table><div class="muted sx-sm">× = how unusual the move was against its normal size for that many sessions.</div></div>');
        }
        if (cs.events.length || cs.peers.length) {
            cols.push('<div><h4>Around the turn</h4><ul class="sx-evl">' + cs.events.slice().sort(function (a, z) { return a.i - z.i; }).map(function (e) { return '<li><span class="d">' + esc(dlabel(e.i)) + '</span>' + esc(e.text) + '</li>'; }).join('') + '</ul>' +
                (cs.peers.length ? '<div class="sx-sm"><b>Turned ' + word(dir) + ' within a week (' + cs.peers.length + '):</b> ' + cs.peers.slice(0, 10).map(function (q) { return '<span class="sx-tag">' + esc(q) + '</span>'; }).join(' ') + (cs.peers.length > 10 ? ' <span class="muted">and ' + (cs.peers.length - 10) + ' more</span>' : '') + '</div>' : '') + '</div>');
        }
        if (cols.length) html += '<div class="sx-whyg">' + cols.join('') + '</div>';
        html += '<div class="sx-sub"><b>Headlines around ' + esc(dlabel(p.i, true)) + '</b><span class="muted"> — Google News, a few days either side</span><span class="sp"></span><span class="muted sx-whyns"></span></div><div class="sx-whyn"><div class="skel"><i></i></div></div>' +
            '<div class="sx-whyact"><button class="btn sm btn-primary sx-whyai-go"><i class="fas fa-wand-magic-sparkles"></i> Explain this turn with AI</button><span class="muted">reads the numbers above, the headlines of those days and the web</span></div><div class="sx-whyai"></div>' +
            '<div class="muted sx-sm">What moved together with the turn in the data — associations, not proof of cause.</div></div>';
        return html;
    }
    function paintWhy(root, r, scroll) {
        var box = root && root.querySelector('.sx-why'), p = pickedPivot(r);
        if (!box) return;
        if (!p) { box.innerHTML = ''; return; }
        box.innerHTML = whyHtml(r, p);
        var sw = swOf(r);
        each(box, '.sx-whynav', function (b) {
            b.onclick = function () {
                var j = sw.pivots.indexOf(p) + +b.getAttribute('data-step'), q = sw.pivots[j];
                if (!q) return;
                pick(r.sec.k, q.i);
                drawMove(root.querySelector('.sx-mvc'), r); paintWhy(root, r, false);
                each(root, '.sx-lt tbody tr', function (tr) { tr.classList.toggle('sel', tr.getAttribute('data-i') === String(q.i)); });
            };
        });
        box.querySelector('.sx-whyai-go').onclick = function () { explainTurn(root, r, p); };
        loadShiftNews(r, p).then(function (res) { if (box.isConnected && pickedPivot(r) === p) paintShiftNews(box, res); });
        loadShiftAi(r, p).then(function (row) { if (row && box.isConnected && pickedPivot(r) === p) showShiftAi(box, r, p, row); });
        if (scroll) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    function shiftId(r, p) { return r.sec.k + '|' + X.dayStr(dayAt(p.i)); }
    function loadShiftNews(r, p) {
        var id = shiftId(r, p), pd = dayAt(p.i), k = 'shift|' + id;
        if (SHIFTNEWS[id]) return Promise.resolve(SHIFTNEWS[id]);
        var fresh = pd != null && lastDay() - pd <= 10;
        return NEWS.get(k).then(function (row) {
            if (row && (!fresh || Date.now() - row.at < 6 * 3600000)) { SHIFTNEWS[id] = row; return row; }
            var from = X.dayStr(pd - 5), to = X.dayStr(pd + 9), q = r.sec.q + ' after:' + from + ' before:' + to;
            var url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=en-IN&gl=IN&ceid=IN:en';
            return C.get(url, { timeoutS: 20 }).then(function (res) {
                if (!res.ok) throw new Error(res.error || 'Google News did not answer');
                var items = E.parseRss(res.body).map(function (x) { return { title: x.title, url: x.url, date: x.date, source: x.source }; })
                    .filter(function (x) { var t = Date.parse(x.date); return !isFinite(t) || (t / DAYMS >= pd - 6 && t / DAYMS <= pd + 10); })
                    .sort(function (a, b) { return (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0); }).slice(0, 12);
                var saved = { k: k, sec: r.sec.k, from: from, to: to, items: items, at: Date.now() };
                SHIFTNEWS[id] = saved;
                NEWS.put(saved);
                return saved;
            }).then(null, function (e) { return row || { error: e.message, items: [] }; });
        });
    }
    function paintShiftNews(box, res) {
        var nb = box.querySelector('.sx-whyn'), ns = box.querySelector('.sx-whyns');
        if (!nb) return;
        if (res.error && !res.items.length) { nb.innerHTML = '<div class="muted"><i class="fas fa-triangle-exclamation"></i> ' + esc(res.error) + '</div>'; return; }
        if (ns && res.at) ns.textContent = 'kept on this PC · read ' + new Date(res.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        nb.innerHTML = res.items.length ? '<div class="sx-whyl">' + res.items.map(function (x) {
            var t = Date.parse(x.date);
            return '<div class="nw">' + C.favicon(E.domainOf(x.url)) + '<div class="nw-m"><a href="#" class="nw-t" data-href="' + esc(x.url) + '">' + esc(x.title) + '</a><div class="nw-s">' + esc(x.source || E.domainOf(x.url)) + (isFinite(t) ? ' · ' + new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' }) : '') + '</div></div></div>';
        }).join('') + '</div>' : '<div class="muted">No headlines found for those days.</div>';
        C.wireLinks(nb);
    }
    function causeText(r, p, cs) {
        var sw = swOf(r), l = legFrom(sw, p), up = p.kind === 'L';
        return r.sec.n + ' turned ' + (up ? 'UP' : 'DOWN') + ' on ' + X.dayStr(dayAt(p.i)) + ' at ' + X.num(r.c[p.i]) + ' (' + (mv().mode === 'rel' ? 'measured against Nifty 50' : 'price') + '); the turn was called on ' + X.dayStr(dayAt(p.at)) + '.' +
            (l ? ' The move that followed: ' + X.pc(l.ret) + ' in ' + l.len + ' sessions' + (l === sw.cur ? ' (still running)' : '') + '.' : '') +
            '\nOver the ' + cs.span + ' sessions after the turn: sector ' + X.pc(cs.ret) + ', Nifty ' + X.pc(cs.nifty) + (cs.beta != null ? ', beta ' + cs.beta.toFixed(2) + ' → market part ' + X.pc(cs.market) + ', sector-specific part ' + X.pc(cs.specific) + ' (' + cs.kind + ')' : '') + '.' +
            '\nStocks: ' + cs.members.list.map(function (m) { return m.n + ' ' + X.pc(m.ret); }).join(', ') +
            '\nDrivers: ' + cs.drivers.map(function (d) { return d.n + ' ' + X.pc(d.move) + (d.z != null ? ' (' + Math.abs(d.z).toFixed(1) + '× normal)' : '') + (d.fits === true ? ' fits the turn' : d.fits === false ? ' against the turn' : ''); }).join('; ') +
            '\nEvents: ' + cs.events.map(function (e) { return e.text; }).join('; ') +
            '\nOther sectors turning the same way within a week: ' + (cs.peers.join(', ') || 'none');
    }
    function explainTurn(root, r, p) {
        var box = root.querySelector('.sx-why .sx-whyai'), cs = causeOf(r, p);
        if (!box || !cs) return;
        box.innerHTML = ctx.running('Claude is reading what happened around ' + dlabel(p.i, true) + '…');
        var tm = ctx.ticking(box);
        loadShiftNews(r, p).then(function (news) {
            return C.aiStatus().then(function (st) {
                if (!st.ok) throw new Error(st.why);
                var when = dlabel(p.i, true);
                return C.ask({
                    web: true, maxUses: 4, purpose: 'sector_shift', country: 'IN', maxTokens: 3000,
                    context: [
                        { n: 'S1', title: r.sec.n + ' — the turn in the price data', url: 'https://finance.yahoo.com', text: causeText(r, p, cs) },
                        { n: 'S2', title: 'Headlines around ' + when + ' (Google News)', url: 'https://news.google.com', text: (news.items || []).map(function (x) { return (x.date || '') + ' — ' + x.title + ' (' + (x.source || '') + ') ' + x.url; }).join('\n') || 'none found' }
                    ],
                    query: 'Explain why the ' + r.sec.n + ' sector of the Indian stock market turned ' + (p.kind === 'L' ? 'up' : 'down') + ' around ' + when + '.\n' +
                        '1. **What happened** — the move in numbers from [S1].\n2. **The likely causes**, most likely first — the market as a whole, sector news (results, policy, prices, orders), the stocks that led, macro drivers; cite the headlines [S2] and what you find on the web for those dates.\n' +
                        '3. **What followed** — did the move hold (from [S1])?\n4. **Signals to watch next time** — what showed this turn early.\nUnder 300 words. Stay with news from around ' + when + '; say when a cause is uncertain. Information, not investment advice.'
                });
            });
        }).then(function (d) {
            clearInterval(tm);
            var row = { k: 'shift|' + shiftId(r, p) + '|' + mv().mode, kind: 'shift', sec: r.sec.k, title: r.sec.n + ' turned ' + (p.kind === 'L' ? 'up' : 'down') + ' — ' + dlabel(p.i, true), d: d, at: Date.now() };
            SHIFTAI[row.k] = row;
            AI.save(row);
            showShiftAi(root.querySelector('.sx-why'), r, p, row);
        }).catch(function (e) { clearInterval(tm); box.innerHTML = '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + '</div>'; });
    }
    function loadShiftAi(r, p) {
        var k = 'shift|' + shiftId(r, p) + '|' + mv().mode;
        if (k in SHIFTAI) return Promise.resolve(SHIFTAI[k]);
        return AI.list({ k: k }).then(function (rows) { SHIFTAI[k] = rows[0] || null; return SHIFTAI[k]; }, function () { return null; });
    }
    function showShiftAi(box, r, p, row) {
        var b = box && box.querySelector('.sx-whyai');
        if (!b) return;
        var card = ctx.aiCard(row.title, row.d, 'sector-turn-' + r.sec.k, row.at);
        b.innerHTML = card.html; card.wire(b, function () { /* closing hides it; it stays saved */ });
        var btn = box.querySelector('.sx-whyai-go');
        if (btn) btn.innerHTML = '<i class="fas fa-rotate"></i> Explain again';
    }

    // ─────────────── kept on this PC ───────────────
    var AI = {
        /** row {k, kind, sec, title, d: {text, sources, searches, model, cost}, at} */
        save: function (row) {
            var d = row.d || {};
            var rec = { k: row.k, kind: row.kind, sec: row.sec || '', trade_day: lastDay() ? X.dayStr(lastDay()) : '', title: row.title || '', text: d.text || '',
                sources_json: JSON.stringify((d.sources || []).slice(0, 40).map(function (s) { return { url: s.url, title: s.title }; })),
                meta_json: JSON.stringify({ searches: d.searches || 0, model: d.model || '', cost: d.cost == null ? null : d.cost }), saved_at: new Date(row.at || Date.now()).toISOString(), by_user: C.user() || '' };
            return DB.put('w2_sx_ai', { k: row.k }, [rec]).then(function () { return row.kind === 'shift' ? null : AI.prune(row.kind, row.sec || '', 6); }).then(null, function (e) { C.toast('Not kept on this PC: ' + e.message, 'err'); });
        },
        list: function (where) {
            return DB.select('w2_sx_ai', where, null, { col: 'saved_at', desc: true }).then(function (rows) {
                return rows.map(function (x) { var m = json(x.meta_json, {}); return { k: x.k, kind: x.kind, sec: x.sec, title: x.title, at: Date.parse(x.saved_at) || 0, d: { text: x.text || '', sources: json(x.sources_json, []), searches: m.searches, model: m.model, cost: m.cost } }; });
            });
        },
        prune: function (kind, sec, keep) {
            return DB.select('w2_sx_ai', { kind: kind, sec: sec }, ['k', 'saved_at'], { col: 'saved_at', desc: true }).then(function (rows) {
                var old = rows.slice(keep).map(function (x) { return x.k; });
                return old.length ? DB.put('w2_sx_ai', { k: old }, []) : null;
            });
        }
    };
    var NEWS = {
        get: function (k) {
            return DB.select('w2_sx_news', { k: k }).then(function (rows) {
                var x = rows[0]; if (!x) return null;
                return { k: x.k, sec: x.sec, from: x.from_day, to: x.to_day, items: json(x.items_json, []), at: Date.parse(x.saved_at) || 0 };
            }, function () { return null; });
        },
        put: function (o) {
            return DB.put('w2_sx_news', { k: o.k }, [{ k: o.k, sec: o.sec || '', from_day: o.from || '', to_day: o.to || '', items_json: JSON.stringify(o.items || []), saved_at: new Date(o.at || Date.now()).toISOString() }]).then(null, function () { /* the page still shows it */ });
        }
    };
    function loadTurns(k) {
        k = k || key();
        if (TURNS[k]) return Promise.resolve(TURNS[k]);
        if (turnsLoading[k]) return turnsLoading[k];
        var p = k.split(':');
        turnsLoading[k] = DB.select('w2_sx_turns', { mv_mode: p[0], mv_sens: p[1] }, ['sec', 'pivot_day', 'pkind', 'first_seen']).then(function (rows) {
            var m = { _n: rows.length };
            rows.forEach(function (x) { m[x.sec + '|' + x.pivot_day + '|' + x.pkind] = x; });
            TURNS[k] = m; delete turnsLoading[k];
            return m;
        }, function () { TURNS[k] = { _n: 0 }; delete turnsLoading[k]; return TURNS[k]; });
        return turnsLoading[k];
    }
    /** The turns of the current size (last year) with the day each was first seen on this PC and the cause of the recent ones. */
    function saveTurns() {
        var c = cal(), k = key(), m = TURNS[k];
        if (!c || !m) return Promise.resolve();
        var n = c.days.length, rows = [], now = nowIso(), p2 = k.split(':');
        allRes().forEach(function (r) {
            var sw = swOf(r, k); if (!sw) return;
            sw.pivots.forEach(function (p) {
                if (p.at < n - 250) return;
                var id = r.sec.k + '|' + X.dayStr(dayAt(p.i)) + '|' + p.kind, old = m[id], cs = p.at >= n - 45 ? causeOf(r, p, k) : null;
                rows.push({ sec: r.sec.k, mv_mode: p2[0], mv_sens: p2[1], pivot_day: X.dayStr(dayAt(p.i)), pkind: p.kind, lvl: r.c[p.i] != null ? r.c[p.i].toFixed(2) : '', confirmed_day: X.dayStr(dayAt(p.at)),
                    first_seen: old ? old.first_seen || '' : m._n ? now : '', cause_json: cs ? JSON.stringify({ h: cs.headline, k: cs.kind, r: cs.reasons.slice(0, 4).map(function (x) { return x.text; }) }) : '', saved_at: now });
            });
        });
        var sig = rows.map(function (x) { return x.sec + x.pivot_day + x.pkind + (x.cause_json ? 1 : 0); }).join(',');
        if (!rows.length || turnsSig[k] === sig) return Promise.resolve();
        turnsSig[k] = sig;
        return DB.put('w2_sx_turns', { mv_mode: p2[0], mv_sens: p2[1] }, rows).then(function () {
            var nm2 = { _n: rows.length };
            rows.forEach(function (x) { nm2[x.sec + '|' + x.pivot_day + '|' + x.pkind] = x; });
            TURNS[k] = nm2;
        }, function () { turnsSig[k] = ''; });
    }
    function loadSnaps() {
        if (SNAP.loading) return SNAP.loading;
        SNAP.loading = DB.select('w2_sx_snap', {}, null).then(function (rows) {
            rows.forEach(function (x) { (SNAP.days[x.trade_day] = SNAP.days[x.trade_day] || {})[x.sec] = x; });
            SNAP.loaded = true;
        }, function () { SNAP.loaded = true; });
        return SNAP.loading;
    }
    function prevSnap() {
        var today = lastDay() ? X.dayStr(lastDay()) : '';
        var days = Object.keys(SNAP.days).filter(function (d) { return d < today; }).sort();
        return days.length ? { day: days[days.length - 1], rows: SNAP.days[days[days.length - 1]] } : null;
    }
    /** One snapshot per trading day (score, quadrant, movement, buy signals) — what "since your last look" compares with. */
    function saveSnap() {
        var c = cal(); if (!c || !SNAP.loaded || ctx.busy()) return Promise.resolve();
        var today = X.dayStr(lastDay()), now = nowIso(), rows = [];
        allRes().forEach(function (r) {
            var A = r.A, cur = turnNow(r, 'abs:normal');
            rows.push({ trade_day: today, sec: r.sec.k, score: A.score == null ? '' : A.score, quad: A.rot ? A.rot.q : '', stg: A.stage ? A.stage.k : '', outlook: A.outlook ? A.outlook.k : '', dir: cur ? cur.dir : '', age: cur ? cur.len : '',
                price: A.m.price.toFixed(2), rs3m: A.m.rs3m == null ? '' : A.m.rs3m.toFixed(4), met: (A.triggers || []).filter(function (t) { return t.status === 'met'; }).map(function (t) { return t.id; }).join(','), saved_at: now });
        });
        if (!rows.length) return Promise.resolve();
        var sig = today + rows.map(function (x) { return x.sec + x.score + x.quad + x.dir + x.met; }).join('|');
        if (sig === snapSig) return Promise.resolve();
        snapSig = sig;
        var keep = {}; rows.forEach(function (x) { keep[x.sec] = x; }); SNAP.days[today] = keep;
        var p = DB.put('w2_sx_snap', { trade_day: today }, rows).then(null, function () { snapSig = ''; });
        if (!snapCleaned) {
            snapCleaned = true;
            var old = Object.keys(SNAP.days).filter(function (d) { return d < X.dayStr(lastDay() - 150); });
            if (old.length) p = p.then(function () { old.forEach(function (d) { delete SNAP.days[d]; }); return DB.put('w2_sx_snap', { trade_day: old }, []); });
        }
        return p;
    }
    function scheduleSave() {
        clearTimeout(saveT);
        saveT = setTimeout(function () {
            if (ctx.busy()) return;
            loadTurns().then(saveTurns).then(saveSnap).then(function () { paintMap(); paintSince(); });
        }, 1500);
    }

    // ─────────────── since your last look ───────────────
    function paintSince() {
        var root = ctx.el(), box = root && root.querySelector('.sx-since');
        if (!box) return;
        var prev = SNAP.loaded && cal() ? prevSnap() : null;
        if (!prev) { box.hidden = true; box.innerHTML = ''; return; }
        var items = [];
        ctx.rows().forEach(function (r) {
            var A = r.A, o = prev.rows[r.sec.k];
            if (!A || !o) return;
            var n2 = nm(r), cur = turnNow(r, 'abs:normal'), dir = cur ? cur.dir : 0;
            if (dir && o.dir !== '' && +o.dir !== dir) items.push({ w: 5, k: r.sec.k, c: dir > 0 ? 'up' : 'dn', h: arrow(dir) + ' <b>' + esc(n2) + '</b> turned ' + word(dir) });
            var was = String(o.met || '').split(',');
            (A.triggers || []).filter(function (t) { return t.status === 'met' && was.indexOf(t.id) < 0; }).forEach(function (t) { items.push({ w: 4, k: r.sec.k, c: 'sig', h: '<i class="fas fa-bolt"></i> <b>' + esc(n2) + ':</b> ' + esc(t.title.toLowerCase()) }); });
            if (A.rot && o.quad && o.quad !== A.rot.q) items.push({ w: 3, k: r.sec.k, c: 'q-' + A.rot.q.toLowerCase(), h: '<b>' + esc(n2) + '</b> ' + esc(o.quad) + ' → ' + esc(A.rot.q) });
            var ds = A.score != null && o.score !== '' ? A.score - +o.score : 0;
            if (Math.abs(ds) >= 8) items.push({ w: 2 + Math.abs(ds) / 20, k: r.sec.k, c: ds > 0 ? 'up' : 'dn', h: '<b>' + esc(n2) + '</b> score ' + o.score + ' → ' + A.score + ' (' + (ds > 0 ? '+' : '−') + Math.abs(ds) + ')' });
        });
        items.sort(function (a, b) { return b.w - a.w; });
        var dt = new Date(prev.day + 'T00:00:00Z').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
        box.hidden = false;
        box.innerHTML = '<div class="sx-since-h"><i class="fas fa-clock-rotate-left"></i><b>Since ' + esc(dt) + '</b><span class="muted">the last day this page was opened</span></div>' +
            (items.length ? '<div class="sx-since-l">' + items.slice(0, 14).map(function (x) { return '<a href="#" class="sx-ch ' + x.c + '" data-k="' + x.k + '">' + x.h + '</a>'; }).join('') + (items.length > 14 ? '<span class="muted">and ' + (items.length - 14) + ' more</span>' : '') + '</div>' :
                '<span class="muted">No turns, new buy signals, quadrant changes or big score moves.</span>');
        each(box, '[data-k]', function (a) { a.onclick = function (e) { e.preventDefault(); ctx.select(a.getAttribute('data-k')); }; });
    }

    // ─────────────── text for the AI ───────────────
    function movementText(list) {
        var k = key();
        return (list || ctx.rows()).filter(function (r) { return r.A && r.mv; }).map(function (r) {
            var sw = swOf(r, k), life = lifeOf(r), h = healthOf(r), p = sw && sw.pivots.length ? sw.pivots[sw.pivots.length - 1] : null, cs = p ? causeOf(r, p, k) : null;
            return X.movementLine(r.sec, sw, life, h, cal().days, mv().mode) + (cs ? '; what turned it: ' + cs.headline : '');
        }).join('\n');
    }

    // ─────────────── start ───────────────
    function init(c) {
        ctx = c;
        var S = ctx.S, v = S.visit || {};
        if (!v.last || Date.now() - v.last > 30 * 60000) v.prev = v.last || 0;
        v.last = Date.now(); S.visit = v; VISIT.prev = v.prev || 0; ctx.save();
        mv();
        return Promise.all([loadTurns(), loadSnaps()]).then(function () { paintMap(); paintSince(); });
    }
    /** After every analysis: caches out, swings on the analyses (alerts read them), saving scheduled. */
    function afterCompute() { LIFE = {}; CAUSE = {}; scheduleSave(); }

    return {
        init: init, movesOf: movesOf, afterCompute: afterCompute, cardHtml: cardHtml, wireCard: wireCard, paintMap: paintMap, paintSince: paintSince,
        detailHtml: detailHtml, wireDetail: wireDetail, moveCell: moveCell, moveSort: moveSort, alertDetail: alertDetail, movementText: movementText,
        turnNow: turnNow, mode: function () { return mv(); }, AI: AI, NEWS: NEWS,
        state: function () { return { TURNS: TURNS, SNAP: SNAP, VISIT: VISIT, key: key(), mv: mv() }; },
        cause: function (k, i) { var r = ctx.res()[k], sw = swOf(r); var p = sw ? sw.pivots.filter(function (q) { return q.i === i; })[0] : null; return causeOf(r, p); },
        life: function (k) { return lifeOf(ctx.res()[k]); }, health: function (k) { return healthOf(ctx.res()[k]); }
    };
})();
