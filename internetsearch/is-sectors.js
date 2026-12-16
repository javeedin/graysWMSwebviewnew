/*
 * Internet Search — Sectors (window.ISX): sector rotation for the Indian market.
 * Daily prices of the NSE sector indices, thematic baskets of leading stocks, Nifty 50 and macro drivers come from the
 * Yahoo Finance chart API through the host's webFetch (2 years once, then a few days at a time) and are kept on this
 * PC (localStorage is.sec.h.v1). The maths is in is-sector-engine.js (ISXE): returns, strength vs Nifty, a relative
 * rotation graph, trend stage, breadth, a 0–100 growth score with its reasons, buy triggers with their levels,
 * alerts and a walk-forward check. This page draws it: hero cards, the rotation graph, the sector table, a sector page
 * (charts, score, what has to happen, drivers, leaders, evidence, news, AI brief), sector alerts (this PC + optional
 * Teams / e-mail through fusionSqlWatchAlert) and an AI sector outlook with sources. Settings and alerts in is.sec.v1.
 * Movements (turns up / down, their causes, how long moves last, the movement map, "since your last look") are drawn by
 * is-sector-moves.js (ISXM). Kept on this PC as well (WMS 2.0 DuckDB through ISC.DB): the prices (w2_sx_px, so a cleared
 * page storage does not read two years again), the AI outlooks and briefs (w2_sx_ai) and the sector news (w2_sx_news).
 * Information, not investment advice.
 */
var ISX = (function () {
    'use strict';
    var E = window.ISE, C = window.ISC, X = window.ISXE, esc = E.esc;
    var KEY = 'is.sec.v1', HKEY = 'is.sec.h.v1', IST = 19800000, DAYMS = 86400000;
    var SCOL = { strong: '#047857', positive: '#0f766e', neutral: '#64748b', weak: '#b45309', avoid: '#b91c1c', na: '#94a3b8' };
    var QTINT = { Leading: '#effaf1', Weakening: '#fdf8ea', Lagging: '#fdf0f0', Improving: '#eef5fd' };
    var QORDER = { Leading: 0, Improving: 1, Weakening: 2, Lagging: 3 };
    var COLS = [
        { k: 'name', l: 'Sector' }, { k: 'score', l: 'Growth score' }, { k: 'rot', l: 'Rotation' }, { k: 'stage', l: 'Trend' }, { k: 'move', l: 'Movement' },
        { k: 'chg1d', l: '1D' }, { k: 'r1w', l: '1W' }, { k: 'r1m', l: '1M' }, { k: 'r3m', l: '3M' }, { k: 'r6m', l: '6M' }, { k: 'r1y', l: '1Y' },
        { k: 'rs3m', l: 'vs Nifty 3M' }, { k: 'breadth', l: 'Breadth' }, { k: 'setups', l: 'Buy setups' }
    ];

    var S = load(), H = loadH(), RES = {}, CAL = null, DRV = {}, NIFTY = null, EVI = {}, NEWS = {}, BRIEF = {};
    var el = null, busy = false, prog = { done: 0, total: 0, phase: '' }, lastAt = 0, lastErr = '', timer = null, bgTimer = null, chartRange = 250;
    var DIRTY = {}, pxMode = '', OUTLOOKS = [];

    function load() {
        var d = { sel: 'it', sort: 'score', dir: -1, rrg: 'weekly', tail: 8, show: 'all', alerts: [], fired: [], custom: [], deliver: { on: false, hook: '', email: '' } };
        try { var o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o) Object.assign(d, o); } catch (e) { /* defaults */ }
        return d;
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* full */ } }

    // ─────────────── price cache (compact: first day + day steps, closes to 2 decimals) ───────────────
    function enc(s) {
        if (!s || !s.d.length) return null;
        var steps = '', ok = true;
        for (var i = 1; i < s.d.length; i++) { var g = s.d[i] - s.d[i - 1]; if (g < 1 || g > 9) { ok = false; break; } steps += g; }
        return { f: s.d[0], g: ok ? steps : null, d: ok ? null : s.d, c: s.c.map(function (v) { return Math.round(v * 100) / 100; }) };
    }
    function dec(o) {
        if (!o || !o.c) return null;
        var d = o.d ? o.d.slice() : [o.f];
        if (!o.d) for (var i = 0; i < (o.g || '').length; i++) d.push(d[d.length - 1] + +o.g.charAt(i));
        return { d: d, c: o.c.slice(0, d.length) };
    }
    function loadH() {
        var out = {};
        try {
            var o = JSON.parse(localStorage.getItem(HKEY) || 'null');
            if (o && o.s) Object.keys(o.s).forEach(function (k) { var x = o.s[k]; out[k] = { at: x.at, bad: x.bad, err: x.err, nm: x.nm, src: x.src || '', sc: x.sc || '', yAt: x.yAt || 0, s: dec(x.v) }; });
        } catch (e) { /* none */ }
        return out;
    }
    var saveT = null;
    function saveH() {
        clearTimeout(saveT);
        saveT = setTimeout(function () {
            function payload(skipMembers) {
                var o = { v: 1, s: {} }, keep = skipMembers ? indexSyms() : null;
                Object.keys(H).forEach(function (k) { if (keep && keep.indexOf(k) < 0) return; var x = H[k]; o.s[k] = { at: x.at, bad: x.bad, err: x.err, nm: x.nm, src: x.src || undefined, sc: x.sc || undefined, yAt: x.yAt || undefined, v: enc(x.s) }; });
                return JSON.stringify(o);
            }
            try { localStorage.setItem(HKEY, payload(false)); }
            catch (e) { try { localStorage.setItem(HKEY, payload(true)); } catch (e2) { /* storage full — kept in DuckDB / memory only */ } }
            savePx();
        }, 400);
    }
    /** The prices are kept in DuckDB too (only when the app has it — the page storage is the copy otherwise). */
    function pxRow(k) { var x = H[k]; return { sym: k, read_at: String(x.at || ''), nm: x.nm || '', bad: x.bad ? String(x.bad) : '', err: x.err || '', src: x.src || '', sc: x.sc || '', y_at: x.yAt ? String(x.yAt) : '', v: x.s ? JSON.stringify(enc(x.s)) : '' }; }
    function savePx() {
        if (pxMode !== 'duck') return;
        var syms = Object.keys(DIRTY).filter(function (k) { return H[k]; });
        if (!syms.length) return;
        DIRTY = {};
        C.DB.put('w2_sx_px', { sym: syms }, syms.map(pxRow)).then(null, function () { syms.forEach(function (k) { DIRTY[k] = 1; }); });
    }
    function loadPx() {
        return C.DB.ready().then(function (mode) {
            pxMode = mode;
            if (mode !== 'duck') return 0;
            return C.DB.select('w2_sx_px', {}).then(function (rows) {
                var got = 0, have = {};
                rows.forEach(function (x) {
                    have[x.sym] = 1;
                    var at = +x.read_at || 0, h = H[x.sym];
                    if (h && (h.at || 0) >= at && h.s) return;
                    var s = null; try { s = x.v ? dec(JSON.parse(x.v)) : null; } catch (e) { s = null; }
                    H[x.sym] = { at: at, nm: x.nm || '', bad: x.bad ? +x.bad : 0, err: x.err || '', src: x.src || '', sc: x.sc || '', yAt: +x.y_at || 0, s: s }; got++;
                });
                // prices this page has and DuckDB has not (or older) go there once
                Object.keys(H).forEach(function (k) { if (!have[k] && H[k].s) DIRTY[k] = 1; });
                savePx();
                return got;
            }, function () { return 0; });
        });
    }

    // ─────────────── the clock (India) ───────────────
    function ist() { var d = new Date(Date.now() + IST); return { dow: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes(), day: X.dayOf(Date.now()) }; }
    function marketOpen() { var t = ist(); return t.dow >= 1 && t.dow <= 5 && t.min >= 555 && t.min <= 935; }
    /** The last 15:35 IST of a weekday, in ms — prices read before it are not the closing ones. */
    function lastCloseMs() {
        var now = Date.now(), d = new Date(now + IST);
        for (var k = 0; k < 8; k++) {
            var day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - k, 15, 35) - IST);
            var dow = new Date(day.getTime() + IST).getUTCDay();
            if (dow >= 1 && dow <= 5 && day.getTime() <= now) return day.getTime();
        }
        return now - DAYMS;
    }

    // ─────────────── sectors and symbols ───────────────
    function sectors() { return X.SECTORS.concat(S.custom || []); }
    function secOf(k) { return sectors().filter(function (s) { return s.k === k; })[0]; }
    function visibleSectors() { return sectors().filter(function (s) { return S.show === 'all' || (S.show === 'theme' ? s.g !== 'sector' : s.g === 'sector'); }); }
    function indexSyms() { var out = [X.BENCH.s]; sectors().forEach(function (s) { (s.idx || []).forEach(function (i) { out.push(i); }); }); X.DRIVERS.forEach(function (d) { out.push(d.s); }); return E.uniq(out); }
    function memberSyms(only) { var out = []; (only || sectors()).forEach(function (s) { s.basket.forEach(function (m) { out.push(m.s); }); }); return E.uniq(out); }

    /** The basket entry of a stock in any sector or theme of yours ({s, n, sc}) — null for indices and drivers. */
    function memberOf(sym) {
        var hit = null;
        sectors().some(function (sec) { return (sec.basket || []).some(function (b) { if (b.s === sym) { hit = b; return true; } return false; }); });
        return hit;
    }
    /** Is the share in one of your own themes (My picks, My holdings …)? */
    function ownSym(sym) { return (S.custom || []).some(function (sec) { return (sec.basket || []).some(function (b) { return b.s === sym; }); }); }
    function exErr(r, what) { return r.refused || r.old ? r.error : r.error || what; }
    /**
     * Daily closes of a share from the NSE / BSE websites (Yahoo has none): .NS → NSE first, .BO → BSE first, then the other.
     * NSE: the quote (series, listing day, name), then the history about a year at a time (the newer historicalOR form when
     * the first is empty). BSE: the scrip code (kept, or found by its search), then a year of closes. `since` (ms) = only from then.
     * → {pts [{t, v}], nm, src 'NSE website' | 'BSE website', sc}.
     */
    function exHistory(sym, since) {
        var code = sym.replace(/\.(NS|BO)$/, ''), m = memberOf(sym) || {}, h = H[sym] || {};
        var sc = m.sc || h.sc || (/^\d{5,6}$/.test(code) ? code : '');
        function nse() {
            return C.exchange('NSE', 'quote', { sym: code }).then(function (qr) {
                if (qr.refused || qr.old) throw new Error('NSE website: ' + qr.error);
                var info = qr.ok ? E.nseQuote(qr.body) : null, to = Date.now(), from = since || to - 730 * DAYMS, pts = [];
                if (info && info.listed) from = Math.max(from, info.listed - 5 * DAYMS);
                var series = info && info.series ? info.series : 'EQ';
                return E.exChunks(from, to, 360).reduce(function (p, ch) {
                    return p.then(function () {
                        return C.exchange('NSE', 'history', { sym: code, series: series, from: ch.from, to: ch.to }).then(function (r) {
                            if (r.refused) throw new Error('NSE website: ' + r.error);
                            var got = r.ok ? E.nseHistory(r.body) : [];
                            if (got.length) { pts = pts.concat(got); return null; }
                            return C.exchange('NSE', 'history2', { sym: code, from: ch.from, to: ch.to }).then(function (r2) {
                                if (r2.refused) throw new Error('NSE website: ' + r2.error);
                                pts = pts.concat(r2.ok ? E.nseHistory(r2.body) : []);
                            });
                        });
                    });
                }, Promise.resolve()).then(function () {
                    if (!pts.length) throw new Error('NSE website: no prices for ' + code + (qr.ok ? '' : ' (' + exErr(qr, 'not found') + ')'));
                    return { pts: pts, nm: info && info.name || '', src: 'NSE website', sc: sc };
                });
            });
        }
        function bse() {
            var scP = sc ? Promise.resolve(sc) : C.exchange('BSE', 'search', { q: code }).then(function (r) {
                if (!r.ok) throw new Error('BSE website: ' + exErr(r, 'search failed'));
                var hits = E.bseHits(r.body), hit = hits.filter(function (x) { return x.code === code; })[0] || (hits.length === 1 ? hits[0] : null);
                if (!hit) throw new Error('BSE website: no share with the code ' + code);
                return hit.sc;
            });
            return scP.then(function (sc2) {
                return C.exchange('BSE', 'history', { sc: sc2, flag: since && Date.now() - since < 80 * DAYMS ? '3M' : '12M' }).then(function (r) {
                    if (!r.ok) throw new Error('BSE website: ' + exErr(r, 'no prices'));
                    var pts = E.bseHistory(r.body);
                    if (!pts.length) throw new Error('BSE website: no prices for ' + code);
                    return { pts: pts, nm: m.n && m.n !== code ? m.n : '', src: 'BSE website', sc: sc2 };
                });
            });
        }
        var order = /\.BO$/.test(sym) ? [bse, nse] : [nse, bse];
        return order[0]().then(null, function (e1) {
            return order[1]().then(null, function (e2) { throw new Error(e1.message + ' · ' + e2.message); });
        });
    }
    /** A share Yahoo has no prices for: the NSE / BSE websites (only the newer days when this PC has them from there). */
    function exFetch(sym, h, yErr) {
        var fromEx = h && h.s && h.s.d.length && /website/.test(h.src || '') && Date.now() - (h.at || 0) < 20 * DAYMS;
        var since = fromEx ? (h.s.d[h.s.d.length - 1] - 10) * DAYMS : null;
        return exHistory(sym, since).then(function (r) {
            var s = X.fromPoints(r.pts);
            H[sym] = { at: Date.now(), nm: r.nm || (h && h.nm) || sym.replace(/\.(NS|BO)$/, ''), s: X.mergeSeries(fromEx ? h.s : null, s, 520), src: r.src, sc: r.sc || (h && h.sc) || '', yAt: (h && h.yAt) || Date.now() };
            if (yErr) H[sym].yAt = Date.now();
            DIRTY[sym] = 1;
            return true;
        }, function (e) { throw new Error((yErr ? 'Yahoo: ' + yErr.message + ' · ' : '') + e.message); });
    }
    function chartUrl(host, sym, range) { return 'https://' + host + '.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(sym) + '?range=' + range + '&interval=1d&includePrePost=false'; }
    /** One symbol: 2 years when this PC has nothing (or it is old), else the last month merged into the kept history. */
    function fetchSym(sym, quick) {
        var h = H[sym], member = !!memberOf(sym);
        // prices from the NSE / BSE website: Yahoo is asked again only every 3 days (it may list the share by then)
        if (member && h && h.s && /website/.test(h.src || '') && Date.now() - (h.yAt || 0) < 3 * DAYMS) return exFetch(sym, h, null);
        var full = !h || !h.s || !h.s.d.length || /website/.test(h.src || '') || Date.now() - (h.at || 0) > 20 * DAYMS;
        var range = full ? '2y' : quick ? '5d' : '1mo';
        return C.getJson(chartUrl('query1', sym, range), { timeoutS: 15 }).catch(function () { return C.getJson(chartUrl('query2', sym, range), { timeoutS: 15 }); })
            .then(function (j) {
                var q = E.parseChart(j), s = X.fromPoints(q.points);
                if (!s.d.length) throw new Error('No prices');
                H[sym] = { at: Date.now(), nm: q.short || q.name || sym, s: X.mergeSeries(full ? null : h && h.s, s, 520) };
                DIRTY[sym] = 1;
                return true;
            }).then(null, function (e) {
                // a share Yahoo has no prices for (its answer "No data found" is thrown by the step above, so caught here): the NSE / BSE websites — for your own themes always, for a sector basket only when
                // Yahoo says it has no data (not when Yahoo is just slow or down: 140 shares would all go to the exchanges)
                if (!member || (!ownSym(sym) && !/not found|no data|delisted|no prices/i.test(e.message))) throw e;
                return exFetch(sym, h, e);
            }).then(null, function (e) {
                // a read that failed, or an answer without prices ("symbol may be delisted"): remember it, try again later
                if (!h || !h.s) { H[sym] = { at: Date.now(), bad: Date.now(), err: e.message }; DIRTY[sym] = 1; }
                throw e;
            });
    }
    function needs(sym, isMember) {
        var h = H[sym];
        if (!h) return true;
        if (h.bad && !h.s) return Date.now() - h.bad > 12 * 3600000;   // a symbol Yahoo does not know — try again later
        if (marketOpen()) return Date.now() - h.at > (isMember ? 15 : 2) * 60000;
        return h.at < lastCloseMs();
    }
    function pool(list, n, fn) {
        var i = 0;
        function next() { if (i >= list.length) return Promise.resolve(); var k = i++; return Promise.resolve().then(function () { return fn(list[k]); }).then(null, function () { /* counted by the caller */ }).then(next); }
        var runs = []; for (var j = 0; j < Math.min(n, list.length); j++) runs.push(next());
        return Promise.all(runs);
    }

    /** Read what is missing or stale: indices + Nifty + drivers first (the page draws), then the stocks (breadth, baskets). */
    function refresh(force, quick) {
        if (busy) return Promise.resolve();
        busy = true; lastErr = '';
        var idx = indexSyms().filter(function (s) { return force || needs(s, false); });
        var mem = memberSyms().filter(function (s) { return force || needs(s, true); });
        prog = { done: 0, total: idx.length + mem.length, phase: 'indices', fails: 0 };
        paintStatus();
        function step(s) { return fetchSym(s, quick).then(null, function (e) { prog.fails++; lastErr = e.message; }).then(function () { prog.done++; if (prog.done % 6 === 0) paintStatus(); }); }
        return pool(idx, 6, step).then(function () {
            compute(); paintAll();
            prog.phase = 'stocks'; paintStatus();
            return pool(mem, 5, step);
        }).then(function () {
            busy = false; lastAt = Date.now(); saveH();
            compute(); paintAll();
            if (prog.fails && prog.fails === prog.total && prog.total) C.toast('Prices could not be read — ' + lastErr, 'err');
        }, function (e) { busy = false; lastErr = e.message; paintStatus(); });
    }

    // ─────────────── analysis ───────────────
    function compute() {
        var hb = H[X.BENCH.s];
        RES = {}; DRV = {}; CAL = null; NIFTY = null;
        if (!hb || !hb.s || hb.s.d.length < 210) return;
        var days = hb.s.d.slice(-500), bench = X.alignTo(days, hb.s);
        CAL = { days: days, bench: bench };
        var BP = X.prep(bench);
        NIFTY = X.metricsAt(BP, null, days.length - 1);
        sectors().forEach(function (sec) {
            // a stock in your own themes counts from 15 days of prices (a new listing — e.g. NSE on BSE since Sep 2026); sector baskets need 60
            var minDays = sec.g === 'custom' ? 15 : 60;
            var members = sec.basket.map(function (m) { var h = H[m.s]; return { s: m.s, n: m.n, c: h && h.s ? X.alignTo(days, h.s) : null }; })
                .filter(function (m) { return m.c && m.c.filter(function (v) { return v != null; }).length >= minDays; });
            var c = null, src = '', sym = '';
            for (var i = 0; i < (sec.idx || []).length; i++) {
                var hi = H[sec.idx[i]];
                if (hi && hi.s && hi.s.d.length > 210) { c = X.alignTo(days, hi.s); src = 'index'; sym = sec.idx[i]; break; }
            }
            // your own themes (My picks, My holdings) may hold one or two stocks: their basket is the stocks themselves
            if (!c && members.length >= (sec.g === 'custom' ? 1 : 3)) { c = X.basketIndex(members.map(function (m) { return m.c; })); src = 'basket'; }
            if (!c) { RES[sec.k] = { sec: sec, A: null, src: '', nMem: members.length }; return; }
            var A = null;
            try { A = X.analyse({ days: days, bench: bench, c: c, members: members, B: BP }, { live: true, rrg: S.rrg, tail: S.tail }); } catch (e) { A = null; }
            RES[sec.k] = { sec: sec, A: A, src: src, sym: sym, nMem: members.length, c: c, mv: ISXM.movesOf(c, bench) };
            if (A) A.mvs = RES[sec.k].mv;
        });
        X.DRIVERS.forEach(function (d) { var h = H[d.s]; if (h && h.s) DRV[d.s] = X.alignTo(days, h.s); });
        checkAlerts();
        ISXM.afterCompute();
        ISXR.afterCompute();
        if (window.ISPL && ISPL.onData) { try { ISPL.onData(); } catch (e) { /* the planner repaints on its own */ } }
    }
    function rows() {
        return visibleSectors().map(function (s) { return RES[s.k] || { sec: s, A: null }; });
    }
    function sortVal(r, k) {
        var A = r.A; if (!A) return null;
        switch (k) {
            case 'name': return r.sec.n.toLowerCase();
            case 'score': return A.score;
            case 'rot': return A.rot ? -QORDER[A.rot.q] : null;
            case 'stage': return A.stage ? { 2: 4, 1: 3, 3: 2, 4: 1 }[A.stage.k] : null;
            case 'breadth': return A.br ? A.br.above50 : null;
            case 'setups': return A.counts.met * 10 + A.counts.near;
            case 'move': return ISXM.moveSort(r);
            default: return A.m[k];
        }
    }
    function sorted() {
        var list = rows();
        return list.sort(function (a, b) {
            var va = sortVal(a, S.sort), vb = sortVal(b, S.sort);
            if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1;
            if (typeof va === 'string') return S.dir * va.localeCompare(vb);
            return S.dir * (va - vb);
        });
    }

    // ─────────────── formatting ───────────────
    function pcs(v, d) { return X.pc(v, d); }
    function cls(v) { return v > 0 ? 'up' : v < 0 ? 'down' : 'flat'; }
    function heat(v, max) {
        if (v == null || !isFinite(v)) return '';
        var a = Math.min(1, Math.abs(v) / (max || 0.05)), lo = [241, 245, 249], hi = v >= 0 ? [134, 239, 172] : [252, 165, 165];
        var c = lo.map(function (l, i) { return Math.round(l + (hi[i] - l) * a); });
        return 'background:rgb(' + c.join(',') + ')';
    }
    function ring(score, outlook, size) {
        size = size || 44;
        var r = size / 2 - 4, circ = 2 * Math.PI * r, v = score == null ? 0 : score, col = SCOL[outlook ? outlook.k : 'na'];
        return '<svg class="sx-ring" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="Growth score ' + (score == null ? 'not available' : score) + '">' +
            '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="#e2e8f0" stroke-width="4"/>' +
            '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + col + '" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + (circ * v / 100).toFixed(1) + ' ' + circ.toFixed(1) + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' +
            '<text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" font-size="' + Math.round(size * 0.32) + '" font-weight="800" fill="#0f172a">' + (score == null ? '—' : score) + '</text></svg>';
    }
    function qchip(q, small) { return q ? '<span class="sx-q ' + (small ? 'sm ' : '') + 'q-' + q.toLowerCase() + '" title="' + esc(q + ' — ' + X.QUAD[q].why) + '"><i class="fas ' + { Leading: 'fa-arrow-trend-up', Weakening: 'fa-arrow-turn-down', Lagging: 'fa-arrow-trend-down', Improving: 'fa-arrow-turn-up' }[q] + '"></i> ' + q + '</span>' : '<span class="muted">—</span>'; }
    function ochip(o) { return o ? '<span class="sx-o o-' + o.k + '">' + esc(o.n) + '</span>' : ''; }
    function stchip(st) { return st ? '<span class="sx-st s' + st.k + '" title="' + esc(st.why) + '">' + esc(st.n.replace('Stage ', 'S')) + '</span>' : '<span class="muted">—</span>'; }
    function statusPill(t) {
        var ic = { met: 'fa-circle-check', on: 'fa-check', near: 'fa-hourglass-half', far: 'fa-minus', na: 'fa-ban' }[t.status];
        var txt = X.STATUS[t.status] + (t.status === 'near' && t.dist != null ? ' · ' + pcs(Math.abs(t.dist)).replace('+', '') + ' away' : '');
        return '<span class="sx-pill p-' + t.status + '"><i class="fas ' + ic + '"></i> ' + esc(txt) + '</span>';
    }
    function dateOf(day) { return new Date(day * DAYMS).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); }
    function asOf() { return CAL ? dateOf(CAL.days[CAL.days.length - 1]) : ''; }
    function nearestTrigger(A) {
        if (!A || !A.triggers) return null;
        var met = A.triggers.filter(function (t) { return t.status === 'met'; })[0];
        if (met) return met;
        return A.triggers.filter(function (t) { return t.status === 'near'; }).sort(function (a, b) { return Math.abs(a.dist || 0) - Math.abs(b.dist || 0); })[0] || null;
    }

    // ─────────────── layout ───────────────
    function mountLauncher(host) {
        el = host;
        el.innerHTML =
            '<div class="sx">' +
            '<div class="mk-top"><div class="mk-title"><i class="fas fa-layer-group"></i> Sectors</div><span class="mk-status sx-status"></span><span class="sp"></span>' +
            '<div class="seg sx-rrgm" title="Rotation graph periods"><button data-m="weekly">Weekly</button><button data-m="daily">Daily</button></div>' +
            '<div class="seg sx-show" title="Which to show"><button data-s="all">All</button><button data-s="sector">NSE sectors</button><button data-s="theme">Themes</button></div>' +
            '<div class="dd"><button class="btn sx-bell" title="Sector alerts"><i class="fas fa-bell"></i> <span class="mk-bell-n sx-bell-n"></span></button><div class="dd-m sx-fired" hidden></div></div>' +
            '<button class="btn sx-refresh"><i class="fas fa-rotate"></i> Refresh</button>' +
            '<button class="btn btn-primary sx-outlook"><i class="fas fa-wand-magic-sparkles"></i> AI sector outlook</button></div>' +
            '<div class="sx-prog" hidden><i></i></div>' +
            '<div class="sx-aibox"></div>' +
            '<div class="sx-hero"></div>' +
            '<div class="sx-card sx-since" hidden></div>' +
            '<div class="sx-body"><div class="sx-card sx-rrg-card"><div class="sx-h"><b>Where the money is moving</b><span class="muted sx-rrg-sub"></span><span class="sp"></span>' +
            '<select class="sx-tail" title="Tail length"><option value="4">4-period tail</option><option value="8">8-period tail</option><option value="12">12-period tail</option></select></div>' +
            '<div class="sx-rrg"></div><div class="sx-legend"></div></div>' +
            '<div class="sx-card sx-setups-card"><div class="sx-h"><b>Buy setups</b><span class="muted">signals now and the ones close, with the level that has to be crossed</span></div><div class="sx-setups"></div></div></div>' +
            ISXM.cardHtml() + ISXR.cardHtml() +
            '<div class="sx-card sx-tbl-card"><div class="sx-h"><b>Sector scoreboard</b><span class="muted">click a sector for its page</span><span class="sp"></span>' +
            '<button class="btn sm sx-add" title="Your own basket of stocks, tracked like a sector"><i class="fas fa-plus"></i> Add a theme</button>' +
            '<button class="btn sm sx-xls" title="Export the scoreboard"><i class="fas fa-file-excel"></i> Excel</button></div><div class="sx-tbl"></div></div>' +
            '<div class="sx-card sx-detail"></div>' +
            '<div class="sx-foot muted"><i class="fas fa-circle-info"></i> Computed on this PC from daily NSE closes (Yahoo Finance). Sector indices where Yahoo has them; themes and any index it cannot read are equal-weight baskets of their leading stocks. ' +
            'The rotation graph is an open approximation of relative rotation (RS-Ratio / RS-Momentum vs Nifty 50). Turns, their causes and how long moves last come from the price history. Scores, triggers and movements are price rules — information, not investment advice. ' +
            '<span class="sx-keepnote"></span></div>' +
            '</div>';
        el.querySelector('.sx-refresh').onclick = function () { refresh(false); };
        el.querySelector('.sx-outlook').onclick = outlook;
        el.querySelector('.sx-add').onclick = function () { themeDialog(); };
        el.querySelector('.sx-xls').onclick = exportExcel;
        var fired = el.querySelector('.sx-fired');
        el.querySelector('.sx-bell').onclick = function (e) { e.stopPropagation(); paintFired(); fired.hidden = !fired.hidden; if (!fired.hidden && window.IS && IS.setBadge) IS.setBadge('launch-sectors', 0); };
        document.addEventListener('click', function (e) { if (!fired.contains(e.target)) fired.hidden = true; });
        Array.prototype.forEach.call(el.querySelectorAll('.sx-rrgm [data-m]'), function (b) { b.onclick = function () { S.rrg = b.getAttribute('data-m'); save(); compute(); paintAll(); }; });
        Array.prototype.forEach.call(el.querySelectorAll('.sx-show [data-s]'), function (b) { b.onclick = function () { S.show = b.getAttribute('data-s'); save(); paintAll(); }; });
        var tl = el.querySelector('.sx-tail'); tl.value = String(S.tail); tl.onchange = function () { S.tail = +tl.value; save(); compute(); paintAll(); };
        C.wireLinks(el);
        var mi = ISXM.init({ el: function () { return el; }, S: S, save: save, res: function () { return RES; }, cal: function () { return CAL; }, drv: function () { return DRV; },
            rows: rows, select: select, busy: function () { return busy; }, lastAt: function () { return lastAt; }, paintTable: function () { if (el) paintTable(); }, paintDetail: function () { if (el) paintDetail(); },
            aiCard: aiCard, running: running, ticking: ticking });
        var si = ISXS.init({ S: S, save: save, H: function (s) { return H[s]; }, sectors: sectors, lastAt: function () { return lastAt; }, select: select, enc: enc, dec: dec,
            visible: function (sec) { return S.show === 'all' || (S.show === 'theme' ? sec.g !== 'sector' : sec.g === 'sector'); },
            repaintCard: function (scroll) { ISXM.paintMap(); var c = scroll && el.querySelector('.sx-mv-card'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
        var ri = ISXR.init({ el: function () { return el; }, S: S, save: save, res: function () { return RES; }, cal: function () { return CAL; }, sectors: sectors, secOf: secOf, lastAt: function () { return lastAt; }, busy: function () { return busy; },
            visible: function (sec) { return S.show === 'all' || (S.show === 'theme' ? sec.g !== 'sector' : sec.g === 'sector'); }, aiCard: aiCard, running: running, ticking: ticking });
        ISXM.wireCard(el.querySelector('.sx-mv-card'));
        ISXR.wireCard(el.querySelector('.sx-ideas'));
        compute(); paintAll();
        // the copy kept in DuckDB first (prices, the last AI outlook), then only what is missing is read
        Promise.all([loadPx().then(null, function () { return 0; }), mi.then(null, function () { /* none */ }), si.then(null, function () { /* none */ }), ri.then(null, function () { /* none */ })]).then(function (r) {
            if (r[0]) { compute(); paintAll(); }
            paintKeepNote();
            showSavedOutlook();
            refresh(false);
        });
        start();
    }
    function paintKeepNote() {
        var n = el && el.querySelector('.sx-keepnote');
        if (n) n.textContent = pxMode === 'duck' ? 'Prices (two years, and the long history once read for the month-by-year comparison), turns, daily snapshots, AI answers and news are kept on this PC (encrypted DuckDB) and shown at once when the page opens.' : 'Kept in this page\'s storage — inside the WMS app they are kept in DuckDB on this PC.';
    }
    function visible() { return el && !el.hidden && document.visibilityState !== 'hidden' && el.offsetParent !== null; }
    function start() {
        if (timer) return;
        timer = setInterval(function () { if (visible() && !busy && marketOpen() && Date.now() - lastAt > 120000) refresh(false, true); }, 20000);
    }
    function onShow() { if (el && !busy && Date.now() - lastAt > 120000) refresh(false, true); }
    /** Alerts keep working while the page is open and the tab is not on screen: every 5 minutes in market hours. */
    function startBackground() {
        if (bgTimer) return;
        bgTimer = setInterval(function () {
            if (!S.alerts.length || busy || visible() || !marketOpen()) return;
            var keys = E.uniq(S.alerts.map(function (a) { return a.sec; }));
            var secs = keys.map(secOf).filter(Boolean), list = [X.BENCH.s];
            secs.forEach(function (s) { if (s.idx && s.idx.length && H[s.idx[0]] && H[s.idx[0]].s) list.push(s.idx[0]); else s.basket.forEach(function (m) { list.push(m.s); }); });
            if (S.alerts.some(function (a) { return a.type === 'trigger' && a.trig === 'breadth'; })) memberSyms(secs).forEach(function (m) { list.push(m); });
            busy = true;
            pool(E.uniq(list).filter(function (s) { return needs(s, false); }), 4, function (s) { return fetchSym(s, true); }).then(function () { busy = false; saveH(); compute(); if (el) paintAll(); }, function () { busy = false; });
        }, 300000);
    }

    function paintAll() { if (!el) return; paintStatus(); paintSeg(); paintHero(); ISXM.paintSince(); paintRrg(); paintSetups(); ISXM.paintMap(); ISXR.paintIdeas(); paintTable(); paintDetail(); paintBell(); }
    function paintSeg() {
        Array.prototype.forEach.call(el.querySelectorAll('.sx-rrgm [data-m]'), function (b) { b.classList.toggle('on', b.getAttribute('data-m') === S.rrg); });
        Array.prototype.forEach.call(el.querySelectorAll('.sx-show [data-s]'), function (b) { b.classList.toggle('on', b.getAttribute('data-s') === S.show); });
    }
    function paintStatus() {
        if (!el) return;
        var s = el.querySelector('.sx-status'), bar = el.querySelector('.sx-prog');
        var mo = marketOpen();
        s.innerHTML = (busy ? '<i class="fas fa-circle-notch fa-spin"></i> reading ' + (prog.phase === 'stocks' ? 'sector stocks' : 'sector indices') + ' ' + prog.done + ' / ' + prog.total : CAL ? '<i class="fas fa-calendar-day"></i> closes to ' + esc(asOf()) + (lastAt ? ' · read ' + new Date(lastAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '') : '') +
            ' <span class="mstate ' + (mo ? 'open' : 'closed') + '">' + (mo ? 'NSE open' : 'NSE closed') + '</span>' +
            (lastErr && !busy && !CAL ? ' <span class="warn" title="' + esc(lastErr) + '"><i class="fas fa-triangle-exclamation"></i> prices could not be read' + (C.hosted() ? '' : ' (open inside the WMS app)') + '</span>' : '');
        if (bar) { bar.hidden = !busy || !prog.total; bar.firstChild.style.width = (prog.total ? Math.round(prog.done / prog.total * 100) : 0) + '%'; }
    }

    // ─────────────── hero cards ───────────────
    function paintHero() {
        var box = el.querySelector('.sx-hero');
        var list = rows().filter(function (r) { return r.A && r.A.score != null; });
        if (!list.length) {
            box.innerHTML = '<div class="sx-card sx-empty">' + (busy || !lastAt ? '<div class="skel"><i></i></div><div class="muted">Reading two years of daily prices for ' + sectors().length + ' sectors and their stocks the first time — after that only the last days.</div>' :
                '<div class="empty"><i class="fas fa-triangle-exclamation"></i><b>No sector prices yet.</b><div>' + esc(lastErr || 'Nifty 50 prices could not be read.') + '</div></div>') + '</div>';
            return;
        }
        var top = list.slice().sort(function (a, b) { return b.A.score - a.A.score; }).slice(0, 3);
        var rotIn = list.filter(function (r) { var o = r.A.rot; return o && ((o.q === 'Improving' && o.dy > 0) || (o.q === 'Leading' && o.weeksIn <= 2)); }).sort(function (a, b) { return ((b.A.rot.dx || 0) + (b.A.rot.dy || 0)) - ((a.A.rot.dx || 0) + (a.A.rot.dy || 0)); }).slice(0, 5);
        var rotOut = list.filter(function (r) { var o = r.A.rot; return o && ((o.q === 'Weakening') || (o.q === 'Leading' && o.head === 'down-left')); }).sort(function (a, b) { return ((a.A.rot.dx || 0) + (a.A.rot.dy || 0)) - ((b.A.rot.dx || 0) + (b.A.rot.dy || 0)); }).slice(0, 5);
        var a200 = list.filter(function (r) { return r.A.m.above200; }).length, a50 = list.filter(function (r) { return r.A.m.above50; }).length;
        var setups = []; list.forEach(function (r) { (r.A.triggers || []).forEach(function (t) { if (t.status === 'met') setups.push({ r: r, t: t }); }); });
        function item(r, extra) { return '<a href="#" class="sx-hi" data-k="' + r.sec.k + '"><b>' + esc(r.sec.n) + '</b>' + extra + '</a>'; }
        box.innerHTML =
            '<div class="sx-card hc"><div class="hc-h"><i class="fas fa-seedling"></i> Growth potential</div>' + top.map(function (r) {
                var nt = nearestTrigger(r.A);
                return '<a href="#" class="sx-top" data-k="' + r.sec.k + '">' + ring(r.A.score, r.A.outlook, 40) + '<div><b>' + esc(r.sec.n) + '</b> ' + ochip(r.A.outlook) +
                    '<div class="muted">' + esc((r.A.plus[0] || {}).why || '') + '</div>' + (nt ? '<div class="sx-nt">' + statusPill(nt) + ' ' + esc(nt.title) + '</div>' : '') + '</div></a>';
            }).join('') + '</div>' +
            '<div class="sx-card hc"><div class="hc-h"><i class="fas fa-arrow-turn-up"></i> Rotating in</div>' + (rotIn.length ? rotIn.map(function (r) { return item(r, ' ' + qchip(r.A.rot.q, true) + '<small>' + esc(X.HEAD[r.A.rot.head] || '') + '</small>'); }).join('') : '<div class="muted">No sector is turning up against Nifty right now.</div>') + '</div>' +
            '<div class="sx-card hc"><div class="hc-h"><i class="fas fa-arrow-turn-down"></i> Losing steam</div>' + (rotOut.length ? rotOut.map(function (r) { return item(r, ' ' + qchip(r.A.rot.q, true) + '<small>' + esc(pcs(r.A.m.rs1m)) + ' vs Nifty in 1M</small>'); }).join('') : '<div class="muted">No leader is fading right now.</div>') + '</div>' +
            '<div class="sx-card hc"><div class="hc-h"><i class="fas fa-gauge-high"></i> Market backdrop</div>' +
            (NIFTY ? '<div class="sx-bk"><b>Nifty 50 ' + X.num(NIFTY.price) + '</b> <span class="' + cls(NIFTY.chg1d) + '">' + pcs(NIFTY.chg1d, 2) + '</span>' + (NIFTY.stage ? ' · ' + esc(X.STAGES[NIFTY.stage].n) : '') + '</div>' : '') +
            '<div class="sx-meter"><span>Above 200-day</span><i><b style="width:' + (a200 / list.length * 100).toFixed(0) + '%"></b></i><em>' + a200 + ' / ' + list.length + '</em></div>' +
            '<div class="sx-meter"><span>Above 50-day</span><i><b style="width:' + (a50 / list.length * 100).toFixed(0) + '%"></b></i><em>' + a50 + ' / ' + list.length + '</em></div>' +
            '<div class="sx-bk2"><i class="fas fa-bolt"></i> <b>' + setups.length + '</b> buy signal' + (setups.length === 1 ? '' : 's') + ' now' + (setups.length ? ': ' + setups.slice(0, 4).map(function (x) { return '<a href="#" data-k="' + x.r.sec.k + '" class="sx-hi in">' + esc(x.r.sec.short || x.r.sec.n) + '</a> <small>(' + esc(x.t.title.toLowerCase()) + ')</small>'; }).join(', ') + (setups.length > 4 ? ' …' : '') : '') + '</div></div>';
        Array.prototype.forEach.call(box.querySelectorAll('[data-k]'), function (a) { a.onclick = function (e) { e.preventDefault(); select(a.getAttribute('data-k')); }; });
    }

    // ─────────────── rotation graph ───────────────
    function paintRrg() {
        var box = el.querySelector('.sx-rrg'), sub = el.querySelector('.sx-rrg-sub'), lg = el.querySelector('.sx-legend');
        var list = rows().filter(function (r) { return r.A && r.A.rot && r.A.rot.tail.length; });
        sub.textContent = S.rrg === 'daily' ? 'daily · vs Nifty 50' : 'weekly · vs Nifty 50';
        lg.innerHTML = ['Leading', 'Weakening', 'Lagging', 'Improving'].map(function (q) { return '<span><i style="background:' + X.QUAD[q].col + '"></i>' + q + ' <small>' + esc(X.QUAD[q].why) + '</small></span>'; }).join('');
        if (!list.length) { box.innerHTML = busy || !lastAt ? '<div class="skel"><i style="height:300px"></i></div>' : '<div class="empty"><i class="fas fa-circle-nodes"></i><b>No rotation yet.</b></div>'; return; }
        var Wd = Math.max(340, box.clientWidth || 560), Ht = Math.round(Math.min(520, Math.max(330, Wd * 0.72))), pad = { l: 52, r: 16, t: 14, b: 34 };
        // each axis fitted to the data (100 always inside, at least ±1 around it) so outliers do not squeeze the rest
        var x0 = 99, x1 = 101, y0 = 99, y1 = 101;
        list.forEach(function (r) { r.A.rot.tail.forEach(function (p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }); });
        var px = (x1 - x0) * 0.07, py = (y1 - y0) * 0.07; x0 -= px; x1 += px; y0 -= py; y1 += py;
        var x = function (v) { return pad.l + (v - x0) / (x1 - x0) * (Wd - pad.l - pad.r); };
        var y = function (v) { return pad.t + (1 - (v - y0) / (y1 - y0)) * (Ht - pad.t - pad.b); };
        var cx = x(100), cy = y(100), sel = S.sel;
        var g = '';
        g += '<rect x="' + cx + '" y="' + pad.t + '" width="' + (Wd - pad.r - cx) + '" height="' + (cy - pad.t) + '" fill="' + QTINT.Leading + '"/>';
        g += '<rect x="' + cx + '" y="' + cy + '" width="' + (Wd - pad.r - cx) + '" height="' + (Ht - pad.b - cy) + '" fill="' + QTINT.Weakening + '"/>';
        g += '<rect x="' + pad.l + '" y="' + cy + '" width="' + (cx - pad.l) + '" height="' + (Ht - pad.b - cy) + '" fill="' + QTINT.Lagging + '"/>';
        g += '<rect x="' + pad.l + '" y="' + pad.t + '" width="' + (cx - pad.l) + '" height="' + (cy - pad.t) + '" fill="' + QTINT.Improving + '"/>';
        g += '<line x1="' + cx + '" x2="' + cx + '" y1="' + pad.t + '" y2="' + (Ht - pad.b) + '" stroke="#c2c2c2"/><line x1="' + pad.l + '" x2="' + (Wd - pad.r) + '" y1="' + cy + '" y2="' + cy + '" stroke="#c2c2c2"/>';
        g += '<text class="ql" x="' + (Wd - pad.r - 6) + '" y="' + (pad.t + 15) + '" text-anchor="end" fill="#15803d">LEADING</text><text class="ql" x="' + (Wd - pad.r - 6) + '" y="' + (Ht - pad.b - 8) + '" text-anchor="end" fill="#a16207">WEAKENING</text>';
        g += '<text class="ql" x="' + (pad.l + 6) + '" y="' + (Ht - pad.b - 8) + '" fill="#b91c1c">LAGGING</text><text class="ql" x="' + (pad.l + 6) + '" y="' + (pad.t + 15) + '" fill="#1d4ed8">IMPROVING</text>';
        function ticks(a, z) { var st = [0.5, 1, 2, 2.5, 5, 10].filter(function (q) { return (z - a) / q <= 7; })[0] || 10, out = []; for (var v = Math.ceil(a / st) * st; v <= z; v += st) out.push(+v.toFixed(2)); return out; }
        ticks(x0, x1).forEach(function (v) { g += '<text class="ax" x="' + x(v).toFixed(1) + '" y="' + (Ht - pad.b + 14) + '" text-anchor="middle"' + (v === 100 ? ' font-weight="800"' : '') + '>' + v + '</text>'; });
        ticks(y0, y1).forEach(function (v) { g += '<text class="ax" x="' + (pad.l - 6) + '" y="' + (y(v) + 3).toFixed(1) + '" text-anchor="end"' + (v === 100 ? ' font-weight="800"' : '') + '>' + v + '</text>'; });
        g += '<text class="ax t" x="' + ((pad.l + Wd - pad.r) / 2) + '" y="' + (Ht - 4) + '" text-anchor="middle">RS-Ratio → stronger than Nifty</text>';
        g += '<text class="ax t" transform="translate(12 ' + ((pad.t + Ht - pad.b) / 2) + ') rotate(-90)" text-anchor="middle">RS-Momentum → gaining</text>';
        var labels = [];
        // the selected sector is drawn last so it sits on top
        list.sort(function (a, b) { return (a.sec.k === sel) - (b.sec.k === sel); }).forEach(function (r) {
            var t = r.A.rot.tail, col = X.QUAD[r.A.rot.q].col, on = r.sec.k === sel;
            var d = t.map(function (p, i) { return (i ? 'L' : 'M') + x(p.x).toFixed(1) + ' ' + y(p.y).toFixed(1); }).join(' ');
            g += '<path d="' + d + '" fill="none" stroke="' + (on ? col : '#94a3b8') + '" stroke-width="' + (on ? 2.5 : 1.3) + '" stroke-opacity="' + (on ? 1 : 0.75) + '" stroke-linejoin="round"/>';
            t.slice(0, -1).forEach(function (p) { g += '<circle cx="' + x(p.x).toFixed(1) + '" cy="' + y(p.y).toFixed(1) + '" r="' + (on ? 2.6 : 1.8) + '" fill="' + (on ? col : '#94a3b8') + '"/>'; });
            var h = t[t.length - 1], hx = x(h.x), hy = y(h.y);
            g += '<circle class="hd" cx="' + hx.toFixed(1) + '" cy="' + hy.toFixed(1) + '" r="' + (on ? 7 : 5.5) + '" fill="' + col + '" stroke="#fff" stroke-width="2"/>';
            g += '<circle class="hit" data-k="' + r.sec.k + '" cx="' + hx.toFixed(1) + '" cy="' + hy.toFixed(1) + '" r="12" fill="transparent" style="cursor:pointer"/>';
            labels.push({ x: hx, y: hy, text: r.sec.short || r.sec.n, on: on, k: r.sec.k, i: labels.length });
        });
        labels.forEach(function (l) { g += '<text class="lb' + (l.on ? ' on' : '') + '" x="' + l.x.toFixed(1) + '" y="' + l.y.toFixed(1) + '" visibility="hidden">' + esc(l.text) + '</text>'; });
        box.innerHTML = '<svg class="sx-rrgsvg" viewBox="0 0 ' + Wd + ' ' + Ht + '" width="100%" role="img" aria-label="Relative rotation graph of the sectors against Nifty 50">' + g + '</svg><div class="tip" hidden></div>';
        var svg = box.querySelector('svg'), tip = box.querySelector('.tip');
        // labels: measured as drawn, then put where they overlap nothing; the ones that cannot fit are named under the graph
        var tEls = svg.querySelectorAll('.lb'), crowded = [];
        labels.forEach(function (l, i) { var bb = null; try { bb = tEls[i].getBBox(); } catch (e) { bb = null; } l.w = bb && bb.width ? bb.width + 3 : l.text.length * (l.on ? 8 : 7) + 3; l.h = bb && bb.height ? bb.height : (l.on ? 15 : 13); });
        placeLabels(labels, Wd, Ht, pad).forEach(function (p) {
            var t = tEls[p.i];
            if (p.hide) { crowded.push(p); return; }
            t.setAttribute('x', p.lx.toFixed(1)); t.setAttribute('y', p.ly.toFixed(1)); t.setAttribute('visibility', 'visible');
            if (p.lead) {
                var ln = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                ln.setAttribute('x1', p.lead.x1.toFixed(1)); ln.setAttribute('y1', p.lead.y1.toFixed(1)); ln.setAttribute('x2', p.lead.x2.toFixed(1)); ln.setAttribute('y2', p.lead.y2.toFixed(1));
                ln.setAttribute('class', 'lead'); svg.insertBefore(ln, svg.querySelector('.lb'));
            }
        });
        if (crowded.length) {
            lg.insertAdjacentHTML('beforeend', '<div class="sx-crowd">Crowded near the middle, not labelled: ' + crowded.map(function (p) { return '<a href="#" data-k="' + p.k + '">' + esc(p.text) + '</a>'; }).join(', ') + '</div>');
            Array.prototype.forEach.call(lg.querySelectorAll('.sx-crowd a'), function (a) { a.onclick = function (e) { e.preventDefault(); select(a.getAttribute('data-k')); }; });
        }
        Array.prototype.forEach.call(svg.querySelectorAll('.hit'), function (c) {
            var r = RES[c.getAttribute('data-k')], A = r.A;
            c.addEventListener('mouseenter', function () {
                var rc = svg.getBoundingClientRect(), sx = rc.width / Wd;
                tip.innerHTML = '<b>' + esc(r.sec.n) + '</b> ' + qchip(A.rot.q, true) + '<div>RS-Ratio <b>' + A.rot.x.toFixed(2) + '</b> · RS-Momentum <b>' + A.rot.y.toFixed(2) + '</b></div><div>' + esc(X.QUAD[A.rot.q].why) + ', ' + esc(X.HEAD[A.rot.head] || '') + '</div><div>vs Nifty: 1M <b>' + pcs(A.m.rs1m) + '</b> · 3M <b>' + pcs(A.m.rs3m) + '</b> · score <b>' + A.score + '</b></div>';
                tip.hidden = false;
                var px = +c.getAttribute('cx') * sx, py = +c.getAttribute('cy') * sx;
                tip.style.left = Math.min(rc.width - 250, Math.max(0, px + 14)) + 'px'; tip.style.top = Math.max(0, py - 10) + 'px';
            });
            c.addEventListener('mouseleave', function () { tip.hidden = true; });
            c.addEventListener('click', function () { select(c.getAttribute('data-k')); });
        });
    }
    /**
     * Put each label (measured w × h) near its dot where it overlaps no other label and no dot: 16 directions on four
     * rings, nearest first; labels on the outer rings get a thin leader line. The selected sector goes first and is
     * always shown; a label with no free spot is hidden (and named under the graph).
     */
    function placeLabels(items, W, Ht, pad) {
        var boxes = items.map(function (it) { return { x: it.x - 6, y: it.y - 6, w: 12, h: 12 }; }), out = [];
        function free(bx) { return !boxes.some(function (o) { return bx.x < o.x + o.w && bx.x + bx.w > o.x && bx.y < o.y + o.h && bx.y + bx.h > o.y; }); }
        items.slice().sort(function (a, b) { return (b.on - a.on) || (a.y - b.y); }).forEach(function (it) {
            var w = it.w, h = it.h, pick = null, far = false;
            [8, 18, 32, 48].some(function (d, ring) {
                for (var k = 0; k < 16; k++) {
                    var ang = [0, 180, 90, 270, 45, 135, 315, 225, 22.5, 157.5, 337.5, 202.5, 67.5, 112.5, 292.5, 247.5][k] * Math.PI / 180;
                    var cx = it.x + Math.cos(ang) * d, cy = it.y - Math.sin(ang) * d;
                    // anchor the box so its nearest side faces the dot
                    var bx = { x: Math.cos(ang) > 0.3 ? cx : Math.cos(ang) < -0.3 ? cx - w : cx - w / 2, y: Math.sin(ang) > 0.3 ? cy - h : Math.sin(ang) < -0.3 ? cy : cy - h / 2, w: w, h: h };
                    if (bx.x < pad.l || bx.x + w > W - pad.r || bx.y < pad.t || bx.y + h > Ht - pad.b) continue;
                    if (free(bx)) { pick = bx; far = ring >= 2; return true; }
                }
                return false;
            });
            if (!pick && it.on) pick = { x: Math.min(W - pad.r - w, Math.max(pad.l, it.x + 9)), y: it.y - h - 4, w: w, h: h };
            if (!pick) { out.push({ i: it.i, k: it.k, text: it.text, hide: true }); return; }
            boxes.push(pick);
            var lx = Math.max(pick.x, Math.min(pick.x + w, it.x)), ly = Math.max(pick.y, Math.min(pick.y + h, it.y));
            out.push({ i: it.i, k: it.k, text: it.text, lx: pick.x + 1, ly: pick.y + h - 3, lead: far ? { x1: it.x, y1: it.y, x2: lx, y2: ly } : null });
        });
        return out;
    }

    // ─────────────── buy setups across sectors ───────────────
    function paintSetups() {
        var box = el.querySelector('.sx-setups'), list = [];
        rows().forEach(function (r) { if (r.A && r.A.triggers) r.A.triggers.forEach(function (t) { if (t.status === 'met' || t.status === 'near') list.push({ r: r, t: t }); }); });
        if (!list.length) { box.innerHTML = busy || !lastAt ? '<div class="skel"><i></i><i></i></div>' : '<div class="muted">No sector has a buy signal or is close to one right now.</div>'; return; }
        // one card per sector: its buy signals first, then the ones close; sectors with signals (best score first), then by the nearest level
        var by = {};
        list.forEach(function (x) { (by[x.r.sec.k] = by[x.r.sec.k] || { r: x.r, ts: [] }).ts.push(x.t); });
        var groups = Object.keys(by).map(function (k) { var g = by[k]; g.ts.sort(function (a, b) { return (a.status === 'met' ? 0 : 1) - (b.status === 'met' ? 0 : 1) || Math.abs(a.dist || 0.5) - Math.abs(b.dist || 0.5); }); g.met = g.ts.filter(function (t) { return t.status === 'met'; }).length; g.near = Math.min.apply(null, g.ts.map(function (t) { return Math.abs(t.dist == null ? 0.5 : t.dist); })); return g; });
        groups.sort(function (a, b) { return (b.met ? 1 : 0) - (a.met ? 1 : 0) || (a.met ? b.r.A.score - a.r.A.score : a.near - b.near); });
        var met = list.filter(function (x) { return x.t.status === 'met'; }).length;
        box.innerHTML = '<div class="sx-sum"><span class="sx-pill p-met sm"><i class="fas fa-circle-check"></i> ' + met + ' now</span> <span class="sx-pill p-near sm"><i class="fas fa-hourglass-half"></i> ' + (list.length - met) + ' close</span> <span class="muted">in ' + groups.length + ' sectors</span></div>' +
            '<div class="sx-sl">' + groups.map(function (g) {
                return '<div class="sx-si" data-k="' + g.r.sec.k + '"><div class="sx-si1"><b>' + esc(g.r.sec.n) + '</b>' + qchip(g.r.A.rot && g.r.A.rot.q, true) + '<span class="sp"></span><span class="sx-sc2" title="Growth score">' + g.r.A.score + '</span></div>' +
                    g.ts.map(function (t) {
                        var on = hasAlert(g.r.sec.k, 'trigger', t.id);
                        return '<div class="sx-si2">' + statusPill(t) + ' <span>' + esc(t.title) + '</span>' + (t.level != null ? ' <span class="sx-lv">· level ' + X.num(t.level) + '</span>' : '') + '<span class="sp"></span>' +
                            '<a href="#" class="sx-tral" data-t="' + t.id + '" title="Alert me when this becomes a buy signal"><i class="' + (on ? 'fas' : 'far') + ' fa-bell"></i></a></div>';
                    }).join('') + '</div>';
            }).join('') + '</div>';
        Array.prototype.forEach.call(box.querySelectorAll('.sx-si'), function (row) {
            row.onclick = function (e) {
                var a = e.target.closest('.sx-tral');
                if (a) { e.preventDefault(); toggleTriggerAlert(row.getAttribute('data-k'), a.getAttribute('data-t')); paintSetups(); return; }
                select(row.getAttribute('data-k'));
            };
        });
    }

    // ─────────────── scoreboard ───────────────
    function paintTable() {
        var box = el.querySelector('.sx-tbl'), list = sorted();
        if (!list.some(function (r) { return r.A; })) { box.innerHTML = busy || !lastAt ? '<div class="skel"><i></i><i></i><i></i></div>' : '<div class="muted">No data.</div>'; return; }
        var maxOf = {};
        ['chg1d', 'r1w', 'r1m', 'r3m', 'r6m', 'r1y'].forEach(function (k) { var v = list.map(function (r) { return r.A ? Math.abs(r.A.m[k] || 0) : 0; }).sort(function (a, b) { return a - b; }); maxOf[k] = v[Math.floor(v.length * 0.9)] || 0.05; });
        var alertsBy = {}; S.alerts.forEach(function (a) { alertsBy[a.sec] = (alertsBy[a.sec] || 0) + 1; });
        var head = '<tr>' + COLS.map(function (c) { return '<th data-k="' + c.k + '" class="' + (c.k === S.sort ? 'on' : '') + (c.k === 'name' ? ' l' : '') + '">' + esc(c.l) + (c.k === S.sort ? (S.dir < 0 ? ' ▾' : ' ▴') : '') + '</th>'; }).join('') + '<th title="Alerts"><i class="fas fa-bell"></i></th></tr>';
        var body = list.map(function (r) {
            var A = r.A, k = r.sec.k;
            if (!A) return '<tr data-k="' + k + '" class="' + (k === S.sel ? 'sel' : '') + '"><td class="l"><b>' + esc(r.sec.n) + '</b></td><td colspan="' + COLS.length + '" class="muted">' + (busy ? 'reading…' : 'no prices yet') + '</td></tr>';
            var m = A.m;
            return '<tr data-k="' + k + '" class="' + (k === S.sel ? 'sel' : '') + '">' +
                '<td class="l"><b>' + esc(r.sec.n) + '</b>' + (r.src === 'basket' ? ' <span class="sx-tag" title="Equal-weight basket of ' + r.nMem + ' leading stocks">basket</span>' : '') + (r.sec.g === 'custom' ? ' <span class="sx-tag mine">mine</span>' : '') + '</td>' +
                '<td><span class="sx-sc"><i style="width:' + (A.score || 0) + '%;background:' + SCOL[A.outlook.k] + '"></i></span><b>' + (A.score == null ? '—' : A.score) + '</b> ' + ochip(A.outlook) + '</td>' +
                '<td>' + (A.rot ? qchip(A.rot.q, true) : '—') + '</td><td>' + stchip(A.stage) + '</td><td>' + ISXM.moveCell(r) + '</td>' +
                ['chg1d', 'r1w', 'r1m', 'r3m', 'r6m', 'r1y'].map(function (c) { return '<td class="n" style="' + heat(m[c], maxOf[c]) + '">' + pcs(m[c]) + '</td>'; }).join('') +
                '<td class="n ' + cls(m.rs3m) + '">' + pcs(m.rs3m) + '</td>' +
                '<td>' + (A.br ? '<span class="sx-br" title="' + A.br.a50 + ' of ' + A.br.n + ' stocks above their 50-day average"><i style="width:' + A.br.above50.toFixed(0) + '%"></i></span> ' + A.br.above50.toFixed(0) + '%' : '<span class="muted">—</span>') + '</td>' +
                '<td>' + (A.counts.met ? '<span class="sx-pill p-met sm"><i class="fas fa-circle-check"></i> ' + A.counts.met + '</span> ' : '') + (A.counts.near ? '<span class="sx-pill p-near sm"><i class="fas fa-hourglass-half"></i> ' + A.counts.near + '</span>' : '') + (!A.counts.met && !A.counts.near ? '<span class="muted">—</span>' : '') + '</td>' +
                '<td>' + (alertsBy[k] ? '<i class="fas fa-bell sx-has" title="' + alertsBy[k] + ' alert(s)"></i>' : '') + '</td></tr>';
        }).join('');
        box.innerHTML = '<div class="sx-scroll"><table class="sx-t"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
        Array.prototype.forEach.call(box.querySelectorAll('th[data-k]'), function (th) { th.onclick = function () { var k = th.getAttribute('data-k'); if (S.sort === k) S.dir = -S.dir; else { S.sort = k; S.dir = k === 'name' ? 1 : -1; } save(); paintTable(); }; });
        Array.prototype.forEach.call(box.querySelectorAll('tbody tr'), function (tr) { tr.onclick = function () { select(tr.getAttribute('data-k')); }; });
    }
    function exportExcel() {
        var cols = ['Sector', 'Type', 'Source', 'Level', 'Growth score', 'Outlook', 'Rotation', 'Trend', 'Movement', 'Move since', 'Move sessions', 'Move %', 'Turn level', '1D %', '1W %', '1M %', '3M %', '6M %', '1Y %', 'vs Nifty 1M %', 'vs Nifty 3M %', 'RSI', 'Above 200-day', 'Breadth % above 50-day', 'Buy signals now', 'Close to a signal', 'As of'];
        var p = function (v) { return v == null ? '' : (v * 100).toFixed(2); };
        var data = sorted().filter(function (r) { return r.A; }).map(function (r) {
            var A = r.A, m = A.m;
            var cur = ISXM.turnNow(r);
            return [r.sec.n, r.sec.g, r.src === 'basket' ? 'basket of ' + r.nMem : r.sym, m.price.toFixed(2), A.score, A.outlook.n, A.rot ? A.rot.q : '', A.stage ? A.stage.n : '',
                cur ? (cur.dir > 0 ? 'up' : 'down') : '', cur ? X.dayStr(CAL.days[cur.i0]) : '', cur ? cur.len : '', cur ? p(cur.ret) : '', cur ? cur.turnLevel.toFixed(2) : '', p(m.chg1d), p(m.r1w), p(m.r1m), p(m.r3m), p(m.r6m), p(m.r1y), p(m.rs1m), p(m.rs3m), m.rsi != null ? m.rsi.toFixed(0) : '', m.above200 ? 'yes' : 'no', A.br ? A.br.above50.toFixed(0) : '',
                A.triggers.filter(function (t) { return t.status === 'met'; }).map(function (t) { return t.title; }).join('; '), A.triggers.filter(function (t) { return t.status === 'near'; }).map(function (t) { return t.title; }).join('; '), asOf()];
        });
        if (!data.length) { C.toast('No sector data yet', 'err'); return; }
        IS.exportExcel('sector-scoreboard-' + new Date().toISOString().slice(0, 10) + '.xls', cols, data);
    }

    // ─────────────── sector page ───────────────
    function select(k) {
        if (!secOf(k)) return;
        S.sel = k; save();
        paintRrg(); ISXM.paintMap(); paintTable(); paintDetail();
        var d = el.querySelector('.sx-detail'); if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    function paintDetail() {
        var box = el.querySelector('.sx-detail'), r = RES[S.sel], sec = secOf(S.sel);
        if (!sec) { S.sel = 'it'; sec = secOf('it'); r = RES.it; }
        if (!r || !r.A) { box.innerHTML = '<div class="sx-dh"><div class="sd-n">' + esc(sec.n) + '</div></div>' + (busy || !lastAt ? '<div class="skel"><i></i><i></i></div>' : '<div class="empty"><i class="fas fa-triangle-exclamation"></i><b>No prices for ' + esc(sec.n) + ' yet.</b><div>' + esc(lastErr) + '</div></div>'); return; }
        var A = r.A, m = A.m;
        var nm = r.src === 'index' && H[r.sym] && H[r.sym].nm && H[r.sym].nm !== r.sym ? H[r.sym].nm + ' · ' : '';
        var srcTxt = r.src === 'index' ? nm + r.sym : 'Equal-weight basket of ' + r.nMem + ' leading stocks';
        box.innerHTML =
            '<div class="sx-dh">' + ring(A.score, A.outlook, 64) + '<div class="sx-dn"><div class="sd-n">' + esc(sec.n) + ' ' + ochip(A.outlook) + ' ' + qchip(A.rot && A.rot.q) + ' ' + stchip(A.stage) + '</div>' +
            '<div class="sd-s">' + esc(srcTxt) + ' · closes to ' + esc(asOf()) + '</div>' +
            '<div class="sd-p"><b>' + X.num(m.price) + '</b><span class="' + cls(m.chg1d) + '">' + pcs(m.chg1d, 2) + '</span><small>today</small> <span class="' + cls(m.rs3m) + '">' + pcs(m.rs3m) + '</span><small>vs Nifty in 3 months</small></div></div>' +
            '<div class="sx-dact"><button class="btn btn-primary sm sx-al"><i class="fas fa-bell"></i> Alerts</button><button class="btn sm sx-ai"><i class="fas fa-wand-magic-sparkles"></i> AI brief</button>' +
            '<button class="btn sm sx-watch" title="An agent that collects this sector\'s news on a schedule"><i class="fas fa-satellite-dish"></i> Watch with an agent</button><button class="btn sm sx-web"><i class="fas fa-magnifying-glass"></i> Search the web</button>' +
            '<button class="btn sm sx-keep" title="Keep this analysis in a knowledge base"><i class="fas fa-book-bookmark"></i> Keep</button>' + (sec.g === 'custom' ? '<button class="btn sm btn-danger sx-del"><i class="fas fa-trash"></i></button>' : '') + '</div></div>' +
            ISXR.detailHtml(r) + ISXM.detailHtml(r) + ISXS.detailHtml(r) +
            '<div class="sx-d2"><div>' +
            '<div class="sx-sub"><b>Price</b><span class="muted"> with the 50 and 200-day averages</span><span class="sp"></span><div class="sd-r sx-rng">' + [[63, '3M'], [126, '6M'], [250, '1Y'], [500, '2Y']].map(function (x) { return '<button data-r="' + x[0] + '" class="' + (chartRange === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div></div>' +
            '<div class="sx-chart sx-c1"></div>' +
            '<div class="sx-sub"><b>Relative strength vs Nifty 50</b><span class="muted"> — rising line = beating Nifty</span></div><div class="sx-chart sx-c2"></div>' +
            '<div class="sx-sub"><b>What has to happen</b><span class="muted"> — the business side</span></div><div class="sx-cat"><div><h4><i class="fas fa-circle-arrow-up"></i> Catalysts that open opportunities</h4><ul>' + (sec.catalysts || []).map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div>' +
            '<div><h4><i class="fas fa-triangle-exclamation"></i> Risks to watch</h4><ul>' + (sec.risks || []).map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div></div>' + driversHtml(sec, r) +
            '</div><div>' +
            '<div class="sx-sub"><b>Why this score</b><span class="muted"> · ' + esc(A.outlook.n) + ' outlook for the next 1–3 months</span></div>' + factorsHtml(A) +
            '<div class="sx-sub"><b>What would open a buying opportunity</b></div><div class="sx-trs">' + A.triggers.map(function (t) {
                return '<div class="sx-tr t-' + t.status + '"><div class="sx-trh">' + statusPill(t) + '<b>' + esc(t.title) + '</b>' + (t.level != null ? '<span class="sx-lv">level ' + X.num(t.level) + '</span>' : '') + '<span class="sp"></span>' +
                    '<a href="#" class="sx-tral" data-t="' + t.id + '" title="Alert me when this becomes a buy signal"><i class="' + (hasAlert(sec.k, 'trigger', t.id) ? 'fas' : 'far') + ' fa-bell"></i></a></div><div class="sx-trt">' + esc(t.text) + '</div></div>';
            }).join('') + '</div></div></div>' +
            '<div class="sx-d3">' +
            '<div><div class="sx-sub"><b>Leaders and laggards</b><span class="muted"> — its stocks against the sector over 3 months</span></div>' + leadersHtml(A) + '</div>' +
            '<div><div class="sx-sub"><b>Evidence</b><span class="muted"> — how often a score like today\'s beat Nifty over the next month (last 2 years)</span></div><div class="sx-ev"><div class="muted"><i class="fas fa-circle-notch fa-spin"></i> checking…</div></div></div></div>' +
            '<div class="sx-brief"></div>' +
            '<div class="sx-sub"><b>News</b><span class="muted"> — past week</span><span class="muted sx-nat"></span><span class="sp"></span><a href="#" class="sx-nkeep"><i class="fas fa-book-bookmark"></i> Keep the news</a></div><div class="sx-news"></div>';
        Array.prototype.forEach.call(box.querySelectorAll('.sx-rng [data-r]'), function (b) { b.onclick = function () { chartRange = +b.getAttribute('data-r'); paintDetail(); }; });
        box.querySelector('.sx-al').onclick = function () { alertDialog(sec.k); };
        box.querySelector('.sx-ai').onclick = function () { sectorBrief(sec.k); };
        box.querySelector('.sx-watch').onclick = function () {
            if (window.ISA) ISA.edit({ name: sec.n + ' sector watch', icon: 'fa-layer-group', color: '#0369a1', watch_q: sec.q + ' India', watch_every: 360, watch_digest: 'Y', country: 'IN', web: 'Y',
                role: 'Follow the ' + sec.n + ' sector of the Indian stock market. Catalysts to look for: ' + (sec.catalysts || []).join('; ') + '. Risks: ' + (sec.risks || []).join('; ') + '. Give exact numbers and dates and say what each item means for the sector.' });
        };
        box.querySelector('.sx-web').onclick = function () { if (window.ISS) { IS.activate('launch-search'); ISS.go(sec.q + ' sector outlook', { time: 'w' }); } };
        box.querySelector('.sx-keep').onclick = function () { if (window.ISK) ISK.pickAndAdd([{ text: sectorMarkdown(sec, r), title: sec.n + ' sector · ' + asOf(), kind: 'answer', source: 'Sectors' }]); };
        var del = box.querySelector('.sx-del'); if (del) del.onclick = function () { if (!confirm('Remove the theme "' + sec.n + '" and its alerts?')) return; S.custom = S.custom.filter(function (c) { return c.k !== sec.k; }); S.alerts = S.alerts.filter(function (a) { return a.sec !== sec.k; }); S.sel = 'it'; save(); compute(); paintAll(); };
        Array.prototype.forEach.call(box.querySelectorAll('.sx-tral'), function (a) { a.onclick = function (e) { e.preventDefault(); toggleTriggerAlert(sec.k, a.getAttribute('data-t')); }; });
        Array.prototype.forEach.call(box.querySelectorAll('.sx-ld [data-s]'), function (tr) { tr.onclick = function () { var s = tr.getAttribute('data-s'); if (window.IS && window.ISM) { IS.activate('launch-markets'); setTimeout(function () { ISM.select(s); }, 60); } }; });
        box.querySelector('.sx-nkeep').onclick = function (e) {
            e.preventDefault();
            var items = ((NEWS[sec.k] && NEWS[sec.k].items) || []).slice(0, 20).map(function (n) { return { url: n.url, title: n.title, snippet: n.snippet, kind: 'news', published: n.date, source: 'Sectors · ' + sec.n, site: n.domain }; });
            if (!items.length) { C.toast('No news loaded yet', 'err'); return; }
            if (window.ISK) ISK.pickAndAdd(items);
        };
        drawPrice(box.querySelector('.sx-c1'), r);
        drawRs(box.querySelector('.sx-c2'), r);
        ISXM.wireDetail(box, r);
        ISXS.wireDetail(box, r);
        ISXR.wireDetail(box, r);
        paintEvidence(sec.k);
        paintBrief(sec.k);
        loadNews(sec.k);
        C.wireLinks(box);
    }
    function factorsHtml(A) {
        return '<div class="sx-fs">' + Object.keys(X.WEIGHTS).map(function (k) {
            var f = A.factors[k];
            if (!f) return '<div class="sx-f na"><span>' + esc(X.FACTOR_NAMES[k]) + '</span><i><b></b></i><em>—</em><div class="muted">' + (k === 'breadth' ? 'waiting for the stocks' : 'not enough data') + '</div></div>';
            var col = f.v >= 60 ? '#047857' : f.v >= 45 ? '#64748b' : '#b91c1c';
            return '<div class="sx-f"><span>' + esc(X.FACTOR_NAMES[k]) + ' <small>' + f.w + '%</small></span><i><b style="width:' + f.v.toFixed(0) + '%;background:' + col + '"></b></i><em>' + f.v.toFixed(0) + '</em><div class="muted">' + esc(f.why) + '</div></div>';
        }).join('') + '</div>';
    }
    function driversHtml(sec, r) {
        var list = (sec.drivers || []).map(function (d) {
            var dc = DRV[d.s], meta = X.DRIVERS.filter(function (x) { return x.s === d.s; })[0] || { n: d.s };
            if (!dc || !r.c) return null;
            var v = X.driverView(d, r.c, dc);
            return '<div class="sx-dv"><div><b>' + esc(meta.n) + '</b> <span class="' + cls(v.r1m) + '">' + pcs(v.r1m) + '</span> <small class="muted">1M</small></div>' +
                '<div class="muted">' + esc((d.rel > 0 ? 'Rising helps' : d.rel < 0 ? 'Falling helps' : 'Mixed') + ' — ' + d.why) + '</div>' +
                '<div>' + (v.helps === true ? '<span class="sx-pill p-met sm"><i class="fas fa-thumbs-up"></i> helping now</span>' : v.helps === false ? '<span class="sx-pill p-bad sm"><i class="fas fa-thumbs-down"></i> hurting now</span>' : '<span class="sx-pill p-far sm">no clear verdict</span>') +
                (v.corr != null ? ' <small class="muted" title="Correlation of daily changes over the last 6 months">moves with it: ' + (v.corr >= 0 ? '+' : '−') + Math.abs(v.corr).toFixed(2) + '</small>' : '') + '</div></div>';
        }).filter(Boolean);
        return list.length ? '<div class="sx-dvs">' + list.join('') + '</div>' : '';
    }
    function leadersHtml(A) {
        var L = X.leaders(A);
        if (!L.length) return '<div class="muted">' + (busy ? 'Reading its stocks…' : 'No stock prices yet.') + '</div>';
        return '<div class="sx-scroll"><table class="sx-t sx-ld"><thead><tr><th class="l">Stock</th><th>Price</th><th>1D</th><th>1M</th><th>3M</th><th>vs sector 3M</th><th title="Above its 50-day average">50d</th><th title="Above its 200-day average">200d</th><th>RSI</th></tr></thead><tbody>' +
            L.map(function (x) {
                return '<tr data-s="' + esc(x.s) + '" title="Open ' + esc(x.n) + ' in Markets"><td class="l"><b>' + esc(x.n) + '</b> <small class="muted">' + esc(x.s.replace('.NS', '')) + '</small></td><td class="n">' + X.num(x.price) + '</td>' +
                    '<td class="n ' + cls(x.chg1d) + '">' + pcs(x.chg1d) + '</td><td class="n ' + cls(x.r1m) + '">' + pcs(x.r1m) + '</td><td class="n ' + cls(x.r3m) + '">' + pcs(x.r3m) + '</td><td class="n ' + cls(x.vsSector) + '"><b>' + pcs(x.vsSector) + '</b></td>' +
                    '<td>' + (x.above50 == null ? '—' : x.above50 ? '<i class="fas fa-check up"></i>' : '<i class="fas fa-xmark down"></i>') + '</td><td>' + (x.above200 == null ? '—' : x.above200 ? '<i class="fas fa-check up"></i>' : '<i class="fas fa-xmark down"></i>') + '</td><td class="n">' + (x.rsi != null ? x.rsi.toFixed(0) : '—') + '</td></tr>';
            }).join('') + '</tbody></table></div>';
    }
    function paintEvidence(k) {
        var box = el && el.querySelector('.sx-ev'), r = RES[k];
        if (!box || !r || !r.A || !CAL) return;
        var key = k + '|' + CAL.days[CAL.days.length - 1] + '|' + r.nMem;
        function show(ev) {
            if (S.sel !== k || !el.querySelector('.sx-ev')) return;
            if (!ev || !ev.samples) { box.innerHTML = '<div class="muted">Not enough history yet.</div>'; return; }
            var B = ev.buckets, nm = { high: 'Score 65+', mid: 'Score 45–64', low: 'Score below 45' };
            var now = ev.now ? B[ev.now] : null;
            box.innerHTML = (now && !now.n ? '<div class="sx-evh"><i class="fas fa-flask"></i> <b>' + esc(r.sec.n) + '</b> did not score ' + nm[ev.now].toLowerCase().replace('score ', '') + ' at any point in the last 2 years — there is no history like today\'s to compare with.</div>' : '') +
                (now && now.n ? '<div class="sx-evh"><i class="fas fa-flask"></i> When <b>' + esc(r.sec.n) + '</b> scored like now (' + nm[ev.now].toLowerCase() + '), it beat Nifty over the next month <b>' + Math.round(now.hitRate * 100) + '%</b> of the time, by <b class="' + cls(now.avg) + '">' + pcs(now.avg) + '</b> on average (' + now.n + ' days).</div>' : '') +
                '<table class="sx-t sx-evt"><thead><tr><th class="l">Score then</th><th>Days</th><th>Beat Nifty next month</th><th>Average vs Nifty</th></tr></thead><tbody>' + ['high', 'mid', 'low'].map(function (b) {
                    var x = B[b]; return '<tr class="' + (b === ev.now ? 'sel' : '') + '"><td class="l">' + nm[b] + (b === ev.now ? ' <span class="sx-tag">now</span>' : '') + '</td><td class="n">' + x.n + '</td><td class="n">' + (x.hitRate == null ? '—' : Math.round(x.hitRate * 100) + '%') + '</td><td class="n ' + cls(x.avg) + '">' + (x.avg == null ? '—' : pcs(x.avg)) + '</td></tr>';
                }).join('') + '</tbody></table><div class="muted sm">Walk-forward on this sector\'s own history: each day uses only the prices known then. Overlapping one-month windows, so read it as a rough guide — past behaviour does not promise the future.</div>';
        }
        if (EVI[key]) { show(EVI[key]); return; }
        setTimeout(function () {
            var ev = null;
            try { ev = X.evidence({ days: CAL.days, bench: CAL.bench, c: r.c, M: r.A.M || [], B: r.A.B, P: r.A.P }, 21, r.A.score); } catch (e) { ev = null; }
            EVI[key] = ev; show(ev);
        }, 30);
    }

    // ─────────────── charts ───────────────
    /** A line chart over trading days: series [{n, col, v (aligned), w, dash}] from index i0; crosshair + tooltip, end labels. */
    function lineChart(box, days, series, i0, opts) {
        opts = opts || {};
        var n = days.length; i0 = Math.max(0, i0);
        var Wd = Math.max(320, box.clientWidth || 560), Ht = opts.h || 220, pad = { l: 8, r: 74, t: 10, b: 24 };
        var mn = Infinity, mx = -Infinity;
        series.forEach(function (s) { for (var i = i0; i < n; i++) { var v = s.v[i]; if (v != null) { if (v < mn) mn = v; if (v > mx) mx = v; } } });
        if (opts.ref != null) { mn = Math.min(mn, opts.ref); mx = Math.max(mx, opts.ref); }
        if (!isFinite(mn)) { box.innerHTML = '<div class="muted">No data.</div>'; return; }
        var pv = (mx - mn) * 0.08 || Math.abs(mx) * 0.01 || 1; mn -= pv; mx += pv;
        var x = function (i) { return pad.l + (i - i0) / Math.max(1, n - 1 - i0) * (Wd - pad.l - pad.r); };
        var y = function (v) { return pad.t + (1 - (v - mn) / (mx - mn)) * (Ht - pad.t - pad.b); };
        var g = '';
        for (var k = 0; k <= 4; k++) { var tv = mn + (mx - mn) * k / 4, ty = y(tv); g += '<line x1="' + pad.l + '" x2="' + (Wd - pad.r) + '" y1="' + ty.toFixed(1) + '" y2="' + ty.toFixed(1) + '" stroke="#eef2f7"/>'; }
        if (opts.ref != null) g += '<line x1="' + pad.l + '" x2="' + (Wd - pad.r) + '" y1="' + y(opts.ref).toFixed(1) + '" y2="' + y(opts.ref).toFixed(1) + '" stroke="#c2c2c2" stroke-dasharray="3 3"/>';
        for (var q = 0; q < 5; q++) { var ii = Math.round(i0 + (n - 1 - i0) * q / 4); g += '<text class="ax" x="' + x(ii).toFixed(1) + '" y="' + (Ht - 6) + '" text-anchor="' + (q === 0 ? 'start' : q === 4 ? 'end' : 'middle') + '">' + new Date(days[ii] * DAYMS).toLocaleDateString([], { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }) + '</text>'; }
        var ends = [];
        series.forEach(function (s) {
            var d = '', started = false;
            for (var i = i0; i < n; i++) { var v = s.v[i]; if (v == null) { started = false; continue; } d += (started ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); started = true; }
            g += '<path d="' + d + '" fill="none" stroke="' + s.col + '" stroke-width="' + (s.w || 2) + '"' + (s.dash ? ' stroke-dasharray="' + s.dash + '"' : '') + ' stroke-linejoin="round"/>';
            var lv = s.v[n - 1]; if (lv != null) ends.push({ y: y(lv), s: s, v: lv });
        });
        ends.sort(function (a, b) { return a.y - b.y; });
        for (var e = 1; e < ends.length; e++) if (ends[e].y - ends[e - 1].y < 13) ends[e].y = ends[e - 1].y + 13;
        ends.forEach(function (o) { g += '<text class="el" x="' + (Wd - pad.r + 6) + '" y="' + (o.y + 4).toFixed(1) + '" fill="#334155"><tspan fill="' + o.s.col + '">■</tspan> ' + esc(o.s.n) + '</text>'; });
        g += '<line class="hov" x1="0" x2="0" y1="' + pad.t + '" y2="' + (Ht - pad.b) + '" stroke="#94a3b8" stroke-dasharray="2 3" visibility="hidden"/>';
        box.innerHTML = '<svg class="chart" viewBox="0 0 ' + Wd + ' ' + Ht + '" width="100%">' + g + '</svg><div class="tip" hidden></div>';
        var svg = box.querySelector('svg'), hov = svg.querySelector('.hov'), tip = box.querySelector('.tip');
        svg.addEventListener('mousemove', function (ev) {
            var rc = svg.getBoundingClientRect(), mxp = (ev.clientX - rc.left) * (Wd / rc.width);
            var i = Math.round(i0 + (mxp - pad.l) / (Wd - pad.l - pad.r) * (n - 1 - i0)); i = Math.max(i0, Math.min(n - 1, i));
            hov.setAttribute('x1', x(i)); hov.setAttribute('x2', x(i)); hov.setAttribute('visibility', 'visible');
            tip.innerHTML = '<small>' + new Date(days[i] * DAYMS).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) + '</small>' +
                series.map(function (s) { return '<div><span style="color:' + s.col + '">■</span> ' + esc(s.n) + ' <b>' + (s.v[i] == null ? '—' : (opts.fmt || X.num)(s.v[i])) + '</b></div>'; }).join('');
            tip.hidden = false;
            var tx = x(i) * (rc.width / Wd);
            tip.style.left = (tx > rc.width / 2 ? tx - 170 : tx + 12) + 'px'; tip.style.top = '8px';
        });
        svg.addEventListener('mouseleave', function () { hov.setAttribute('visibility', 'hidden'); tip.hidden = true; });
    }
    function drawPrice(box, r) {
        if (!box || !CAL) return;
        var P = r.A.P, n = CAL.days.length;
        lineChart(box, CAL.days, [
            { n: r.sec.short || r.sec.n, col: '#257de0', v: P.c, w: 2 },
            { n: '50-day', col: '#f47230', v: P.s50, w: 1.3, dash: '5 3' },
            { n: '200-day', col: '#6a4ce2', v: P.s200, w: 1.3, dash: '2 3' }
        ], n - chartRange, { h: 230 });
    }
    function drawRs(box, r) {
        if (!box || !CAL) return;
        var n = CAL.days.length, i0 = Math.max(0, n - chartRange), c = r.c, b = CAL.bench;
        var base = null; for (var i = i0; i < n; i++) if (c[i] != null && b[i]) { base = c[i] / b[i]; break; }
        if (!base) { box.innerHTML = ''; return; }
        var rs = c.map(function (v, k) { return v != null && b[k] ? 100 * (v / b[k]) / base : null; }), ma = X.smaArr(rs, 50);
        lineChart(box, CAL.days, [{ n: 'vs Nifty', col: '#257de0', v: rs, w: 2 }, { n: '50-day', col: '#94a3b8', v: ma, w: 1.3, dash: '4 3' }], i0, { h: 150, ref: 100, fmt: function (v) { return v.toFixed(1); } });
    }

    // ─────────────── news, AI ───────────────
    function loadNews(k) {
        var sec = secOf(k), box = el && el.querySelector('.sx-news');
        if (!box || !sec) return;
        var c = NEWS[k];
        if (c && Date.now() - c.at < 600000) { render(c.items, c.at); return; }
        if (c) render(c.items, c.at); else box.innerHTML = '<div class="skel"><i></i><i></i></div>';
        // the copy kept on this PC first (shown at once), then Google News when it is older than 30 minutes
        (c ? Promise.resolve(null) : ISXM.NEWS.get('week|' + k)).then(function (kept) {
            if (kept && kept.items) { NEWS[k] = { at: kept.at, items: kept.items }; if (S.sel === k) render(kept.items, kept.at); if (Date.now() - kept.at < 1800000) return; }
            var src = window.ISS && ISS.sourceByKey('news');
            if (!src) { if (!NEWS[k]) box.innerHTML = '<div class="muted">News is not available on this page.</div>'; return; }
            src.run(E.parseQuery(sec.q), { region: 'IN', time: 'w' }).then(function (items) {
                var merged = E.sortItems(E.merge([{ source: 'Google News', items: items }], E.parseQuery('')), 'new').slice(0, 18)
                    .map(function (n) { return { url: n.url, title: n.title, snippet: String(n.snippet || '').slice(0, 300), domain: n.domain, time: n.time, date: n.date, meta: { publisher: n.meta && n.meta.publisher } }; });
                NEWS[k] = { at: Date.now(), items: merged };
                ISXM.NEWS.put({ k: 'week|' + k, sec: k, items: merged, at: NEWS[k].at });
                if (S.sel === k) render(merged, NEWS[k].at);
            }, function (e) { if (S.sel === k && !NEWS[k]) el.querySelector('.sx-news').innerHTML = '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + '</div>'; });
        });
        function render(items, at) {
            var b = el.querySelector('.sx-news'), na = el.querySelector('.sx-nat'); if (!b) return;
            if (na) na.textContent = at ? 'read ' + new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
            b.innerHTML = items.length ? '<div class="nl sx-nl">' + items.map(function (n) {
                return '<div class="nw">' + C.favicon(n.domain) + '<div class="nw-m"><a href="#" class="nw-t" data-href="' + esc(n.url) + '">' + esc(n.title) + '</a><div class="nw-s">' + esc((n.meta && n.meta.publisher) || n.domain) + (n.time ? ' · ' + esc(E.relTime(n.time)) : '') + '</div></div></div>';
            }).join('') + '</div>' : '<div class="muted">No news this week.</div>';
        }
    }
    var BRIEF_ASKED = {};
    function briefCard(k, row) { var card = aiCard(row.title, row.d, 'sector-' + k, row.at); return { html: card.html, wire: function (b) { card.wire(b, function () { BRIEF[k] = { html: '' }; }); } }; }
    function paintBrief(k) {
        var box = el && el.querySelector('.sx-brief'), b = BRIEF[k]; if (!box) return;
        box.innerHTML = b ? b.html : ''; if (b && b.wire) b.wire(box);
        // the last brief kept on this PC
        if (!b && !BRIEF_ASKED[k]) {
            BRIEF_ASKED[k] = true;
            ISXM.AI.list({ kind: 'brief', sec: k }).then(function (rows) { if (rows[0] && !BRIEF[k]) { BRIEF[k] = briefCard(k, rows[0]); if (S.sel === k) paintBrief(k); } }, function () { /* none */ });
        }
    }
    function aiCard(title, d, mdName, at) {
        var when = at ? new Date(at) : new Date(), today = when.toDateString() === new Date().toDateString();
        var mdText = '# ' + title + ' — ' + when.toLocaleString() + '\n\n' + d.text + '\n\n## Sources\n' + (d.sources || []).map(function (s, k) { return (k + 1) + '. [' + (s.title || s.url).replace(/[[\]]/g, '') + '](' + s.url + ')'; }).join('\n');
        return {
            html: '<div class="ai-card brief"><div class="ai-h"><i class="fas fa-wand-magic-sparkles"></i> <b>' + esc(title) + '</b><span class="sp"></span><small class="muted">' + (at ? '<i class="fas fa-database" title="Kept on this PC"></i> ' : '') + (today ? '' : when.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ', ') + when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '</small> <a href="#" class="x" title="Close">✕</a></div><div class="ai-md md">' + E.md(d.text) + '</div>' +
                ISK.citesHtml({}, d.sources || []) + '<div class="ai-meta"><span>' + (d.searches || 0) + ' searches</span><span>' + esc(d.model || '') + '</span>' + (d.cost != null ? '<span>$' + Number(d.cost).toFixed(3) + '</span>' : '') +
                '<span class="sp"></span><a href="#" class="cp"><i class="fas fa-copy"></i> Copy</a><a href="#" class="sv"><i class="fas fa-file-arrow-down"></i> Save</a><a href="#" class="kb"><i class="fas fa-book-bookmark"></i> Keep</a></div></div>',
            wire: function (box, onClose) {
                C.wireLinks(box); ISK.wireCites(box, null, {}, '');
                box.querySelector('.x').onclick = function (e) { e.preventDefault(); box.innerHTML = ''; if (onClose) onClose(); };
                box.querySelector('.cp').onclick = function (e) { e.preventDefault(); C.copy(mdText, E.md(mdText)); };
                box.querySelector('.sv').onclick = function (e) { e.preventDefault(); C.saveText(mdName + '-' + new Date().toISOString().slice(0, 10) + '.md', mdText, 'Markdown (*.md)|*.md'); };
                box.querySelector('.kb').onclick = function (e) { e.preventDefault(); ISK.pickAndAdd([{ text: mdText, title: title + ' ' + new Date().toLocaleDateString(), kind: 'answer', source: 'Sectors' }]); };
            }
        };
    }
    function running(msg) { return '<div class="ai-card"><div class="ai-run"><i class="fas fa-circle-notch fa-spin"></i> ' + esc(msg) + ' <span class="ai-secs"></span></div><div class="ai-skel"><i></i><i></i><i></i></div></div>'; }
    function ticking(box) { var t0 = Date.now(), tm = setInterval(function () { var s = box.querySelector('.ai-secs'); if (s) s.textContent = Math.round((Date.now() - t0) / 1000) + ' s'; else clearInterval(tm); }, 1000); return tm; }
    function driversText() {
        return X.DRIVERS.map(function (d) { var c = DRV[d.s]; if (!c) return null; var t = c.length - 1; return d.n + ' (' + d.s + '): ' + X.num(c[t]) + ', 1M ' + X.pc(X.retAt(c, t, 21)) + ', 3M ' + X.pc(X.retAt(c, t, 63)); }).filter(Boolean).join('\n');
    }
    function backdropText() {
        var list = rows().filter(function (r) { return r.A; });
        return (NIFTY ? 'Nifty 50: ' + X.num(NIFTY.price) + ', 1D ' + X.pc(NIFTY.chg1d) + ', 1M ' + X.pc(NIFTY.r1m) + ', 3M ' + X.pc(NIFTY.r3m) + ', 1Y ' + X.pc(NIFTY.r1y) + ', ' + (NIFTY.stage ? X.STAGES[NIFTY.stage].n : '') + ', ' + (NIFTY.above200 ? 'above' : 'below') + ' its 200-day average\n' : '') +
            'Sectors above their 200-day average: ' + list.filter(function (r) { return r.A.m.above200; }).length + ' of ' + list.length + '; above the 50-day: ' + list.filter(function (r) { return r.A.m.above50; }).length + ' of ' + list.length + '\nPrices: daily closes to ' + asOf() + ' (Yahoo Finance)';
    }
    function outlook() {
        var box = el.querySelector('.sx-aibox');
        if (!CAL) { C.toast('Sector prices are still being read', 'err'); return; }
        box.innerHTML = running('Reading the sector data and the latest news…');
        var tm = ticking(box);
        var list = sorted().filter(function (r) { return r.A; });
        var trig = []; list.forEach(function (r) { trig = trig.concat(X.triggerLines(r.sec, r.A)); });
        C.aiStatus().then(function (st) {
            if (!st.ok) throw new Error(st.why);
            return C.ask({
                web: true, maxUses: 8, purpose: 'sector_outlook', country: 'IN', maxTokens: 7000,
                context: [
                    { n: 'S1', title: 'Sector scoreboard — computed today from NSE daily closes', url: 'https://finance.yahoo.com', text: list.map(function (r) { return X.sectorLine(r.sec, r.A); }).join('\n') },
                    { n: 'S2', title: 'Buy triggers met or close, with levels', url: 'https://finance.yahoo.com', text: trig.join('\n') || 'none' },
                    { n: 'S3', title: 'Macro drivers', url: 'https://finance.yahoo.com', text: driversText() || 'not available' },
                    { n: 'S4', title: 'Market backdrop', url: 'https://finance.yahoo.com', text: backdropText() },
                    { n: 'S5', title: 'Movements — when each sector turned, what turned it, how long moves like it lasted', url: 'https://finance.yahoo.com', text: ISXM.movementText(list) || 'not available' },
                    { n: 'S6', title: 'Seasonality — this month and next month in each of the last years', url: 'https://finance.yahoo.com', text: ISXS.seasonText(list) || 'not available' },
                    { n: 'S7', title: 'Stock calls — the strongest and weakest stocks by earnings, valuation, trend and sector', url: 'https://www.screener.in', text: ISXR.callsText(null, 8) || 'not available' }
                ],
                query: 'Write a sector rotation outlook for Indian equities for the next 1–3 months (' + new Date().toDateString() + ').\n' +
                    '1. **Where the money is moving** — a table: sector, growth score, rotation quadrant, 3-month return vs Nifty, the main driver (with a source).\n' +
                    '2. **Sectors with growth potential** — the 3–5 best set up: why (numbers from [S1]), the catalysts that would confirm it, what would prove it wrong, the stocks leading it.\n' +
                    '3. **What has to happen** for the laggards to turn into opportunities — the trigger levels from [S2] and the business catalysts from the news.\n' +
                    '4. **Sectors to avoid or take profits in**, and why.\n' +
                    '5. **Events that can move sectors** in the coming weeks (RBI policy, results season, Budget, monthly auto sales, US Fed, crude, rupee).\n' +
                    '6. **Recent turns** — the sectors that turned up or down lately [S5], what caused it and how long such moves usually last.\n' +
                    '7. **Seasonal pattern** — which sectors usually do well or badly this month and next month [S6] (years up, average), and whether this year is following it. Past patterns need not repeat.\n' +
                    '8. **Stocks to look at** — from the strongest and weakest calls in [S7]: what supports each call, and what to check in their results.\n' +
                    'Take every number from [S1]–[S7]; do not invent prices. Cite the news. This is information, not investment advice.'
            });
        }).then(function (d) {
            clearInterval(tm);
            var row = { k: 'outlook|' + Date.now(), kind: 'outlook', sec: '', title: 'Sector outlook', d: d, at: Date.now() };
            OUTLOOKS.unshift(row); S.olHide = false; save();
            ISXM.AI.save(row);
            paintOutlook(box, 0);
        }).catch(function (e) { clearInterval(tm); box.innerHTML = '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + ' <a href="#" class="x">close</a></div>'; box.querySelector('.x').onclick = function (ev) { ev.preventDefault(); box.innerHTML = ''; }; });
    }
    /** The AI outlooks kept on this PC: the latest one shown when the page opens, earlier ones in the list. */
    function showSavedOutlook() {
        return ISXM.AI.list({ kind: 'outlook' }).then(function (rows) {
            var box = el && el.querySelector('.sx-aibox');
            OUTLOOKS = rows;
            if (!box || box.querySelector('.ai-run')) return;
            paintOutlook(box, S.olHide ? -1 : 0);
        }, function () { /* none kept */ });
    }
    function paintOutlook(box, open) {
        if (!OUTLOOKS.length) { box.innerHTML = ''; return; }
        var at = Math.max(0, open), o = OUTLOOKS[at];
        var when = function (t) { return new Date(t).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
        box.innerHTML = '<div class="sx-savedbar"><i class="fas fa-wand-magic-sparkles"></i><b>AI sector outlook</b><span class="muted">kept on this PC</span>' +
            '<select class="sx-ol" title="Outlooks made earlier">' + OUTLOOKS.map(function (x, i) { return '<option value="' + i + '"' + (i === at ? ' selected' : '') + '>' + esc(when(x.at)) + (i === 0 ? ' · latest' : '') + '</option>'; }).join('') + '</select>' +
            (open < 0 ? '<button class="btn sm sx-olshow"><i class="fas fa-eye"></i> Show</button>' : '<button class="btn sm sx-olhide"><i class="fas fa-eye-slash"></i> Hide</button>') +
            '<span class="sp"></span><span class="muted">' + esc(E.relTime(new Date(o.at).toISOString())) + '</span></div>' + (open >= 0 ? '<div class="sx-olcard"></div>' : '');
        var sel = box.querySelector('.sx-ol');
        sel.onchange = function () { S.olHide = false; save(); paintOutlook(box, +sel.value); };
        var sh = box.querySelector('.sx-olshow'), hi = box.querySelector('.sx-olhide');
        if (sh) sh.onclick = function () { S.olHide = false; save(); paintOutlook(box, +sel.value); };
        if (hi) hi.onclick = function () { S.olHide = true; save(); paintOutlook(box, -1); };
        if (open >= 0) {
            var cb = box.querySelector('.sx-olcard'), card = aiCard(o.title || 'Sector outlook', o.d, 'sector-outlook', o.at);
            cb.innerHTML = card.html; card.wire(cb, function () { S.olHide = true; save(); paintOutlook(box, -1); });
        }
    }
    function sectorBrief(k) {
        var r = RES[k], sec = secOf(k);
        if (!r || !r.A) return;
        BRIEF[k] = { html: running('Claude is reading the latest on the ' + sec.n + ' sector…') };
        paintBrief(k);
        var box = el.querySelector('.sx-brief'), tm = ticking(box);
        var A = r.A;
        var s1 = X.sectorLine(sec, A) + '\nWhy the score: ' + Object.keys(A.factors).map(function (f) { return X.FACTOR_NAMES[f] + ' ' + A.factors[f].v.toFixed(0) + ' — ' + A.factors[f].why; }).join('; ') +
            '\nTriggers: ' + A.triggers.map(function (t) { return t.title + ' [' + X.STATUS[t.status] + ']: ' + t.text; }).join(' | ');
        var s2 = X.leaders(A).map(function (x) { return x.n + ' (' + x.s + '): ' + X.num(x.price) + ', 1M ' + X.pc(x.r1m) + ', 3M ' + X.pc(x.r3m) + ', vs sector 3M ' + X.pc(x.vsSector); }).join('\n');
        var s4 = ISXM.movementText([r]);
        var s3 = (sec.drivers || []).map(function (d) { var c = DRV[d.s]; if (!c || !r.c) return null; var v = X.driverView(d, r.c, c), meta = X.DRIVERS.filter(function (x) { return x.s === d.s; })[0] || { n: d.s }; return meta.n + ': 1M ' + X.pc(v.r1m) + ' (' + d.why + ')' + (v.corr != null ? ', correlation ' + v.corr.toFixed(2) : ''); }).filter(Boolean).join('\n');
        C.aiStatus().then(function (st) {
            if (!st.ok) throw new Error(st.why);
            return C.ask({
                web: true, maxUses: 6, purpose: 'sector_brief', country: 'IN',
                context: [{ n: 'S1', title: sec.n + ' sector — price analysis today', url: 'https://finance.yahoo.com', text: s1 }, { n: 'S2', title: sec.n + ' — its stocks', url: 'https://finance.yahoo.com', text: s2 || 'not available' }, { n: 'S3', title: 'Drivers', url: 'https://finance.yahoo.com', text: s3 || 'none' },
                    { n: 'S4', title: sec.n + ' — the move under way', url: 'https://finance.yahoo.com', text: s4 || 'no clear move' },
                    { n: 'S5', title: sec.n + ' — this month and next month in past years', url: 'https://finance.yahoo.com', text: ISXS.seasonText([r]) || 'not available' },
                    { n: 'S6', title: sec.n + ' — its stocks: calls, results, valuation', url: 'https://www.screener.in', text: ISXR.callsText(k) || 'not available' }],
                query: 'Brief on the ' + sec.n + ' sector of the Indian stock market (' + new Date().toDateString() + '):\n1. **What the prices say** — the trend, rotation and score from [S1], the move under way and how long such moves last from [S4].\n2. **Why it is moving** — the latest news, with sources.\n3. **What has to happen for a buying opportunity** — the trigger levels in [S1] plus the business catalysts ahead (results, policy, prices).\n4. **Risks**.\n5. **Stocks leading and lagging** from [S2].\nMention the seasonal pattern from [S5] in one line and the best / weakest stocks from [S6]. Under 400 words. Use the numbers from [S1]–[S6]. This is information, not investment advice.'
            });
        }).then(function (d) {
            clearInterval(tm);
            var row = { k: 'brief|' + k + '|' + Date.now(), kind: 'brief', sec: k, title: sec.n + ' sector brief', d: d, at: Date.now() };
            ISXM.AI.save(row);
            BRIEF[k] = briefCard(k, row);
            if (S.sel === k) paintBrief(k);
        }).catch(function (e) { clearInterval(tm); BRIEF[k] = { html: '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + '</div>' }; if (S.sel === k) paintBrief(k); });
    }
    function sectorMarkdown(sec, r) {
        var A = r.A, m = A.m;
        return '## ' + sec.n + ' sector — ' + asOf() + '\n\n' +
            '- Level ' + X.num(m.price) + ' (' + X.pc(m.chg1d, 2) + ' on the day); 1M ' + X.pc(m.r1m) + ', 3M ' + X.pc(m.r3m) + ', 1Y ' + X.pc(m.r1y) + '\n' +
            '- Against Nifty: 1M ' + X.pc(m.rs1m) + ', 3M ' + X.pc(m.rs3m) + '; rotation ' + (A.rot ? A.rot.q : '—') + '; ' + (A.stage ? A.stage.n : '') + '\n' +
            '- Growth score ' + A.score + '/100 — ' + A.outlook.n + '\n\n### Why\n' + Object.keys(A.factors).map(function (f) { return '- ' + X.FACTOR_NAMES[f] + ' (' + A.factors[f].v.toFixed(0) + '): ' + A.factors[f].why; }).join('\n') +
            '\n\n### What would open a buying opportunity\n' + A.triggers.map(function (t) { return '- **' + t.title + '** — ' + X.STATUS[t.status] + ': ' + t.text; }).join('\n') +
            '\n\n### Catalysts\n' + (sec.catalysts || []).map(function (c) { return '- ' + c; }).join('\n') + '\n\n### Risks\n' + (sec.risks || []).map(function (c) { return '- ' + c; }).join('\n') +
            '\n\n_Price rules computed from daily closes — information, not investment advice._';
    }

    // ─────────────── alerts ───────────────
    function aKey(a) { return [a.sec, a.type, a.trig || '', a.quadrant || '', a.mode || '', a.sens || ''].join('|'); }
    function hasAlert(sec, type, trig) { return S.alerts.some(function (a) { return a.sec === sec && a.type === type && (a.trig || '') === (trig || ''); }); }
    function arm(a) { var r = RES[a.sec]; if (r && r.A) { var ev = X.alertEval(a, r.A, ist().day); return { a: ev.alert, now: ev.on }; } return { a: a, now: null }; }
    function toggleTriggerAlert(k, trig) {
        if (hasAlert(k, 'trigger', trig)) { S.alerts = S.alerts.filter(function (a) { return !(a.sec === k && a.type === 'trigger' && a.trig === trig); }); save(); C.toast('Alert removed', 'ok'); }
        else {
            var t = (RES[k].A.triggers || []).filter(function (x) { return x.id === trig; })[0];
            var r = arm({ id: E.uid('sa'), sec: k, type: 'trigger', trig: trig, trigName: t ? t.title : trig, created: Date.now() });
            S.alerts.push(r.a); save();
            C.toast('You will be told when "' + (t ? t.title : trig) + '" becomes a buy signal for ' + secOf(k).n + (r.now ? ' (it is one right now)' : ''), 'ok');
            askNotify();
        }
        paintDetail(); paintTable(); paintBell(); paintSetups();
    }
    function askNotify() { if (window.Notification && Notification.permission === 'default') { try { Notification.requestPermission(); } catch (e) { /* not offered */ } } }
    function alertDialog(k) {
        var sec = secOf(k), r = RES[k], A = r && r.A;
        if (!A) return;
        var mine = S.alerts.filter(function (a) { return a.sec === k; }), get = function (type, extra) { return mine.filter(function (a) { return a.type === type && (!extra || a.trig === extra || a.quadrant === extra); })[0]; };
        var q = get('quadrant'), su = get('scoreUp'), sd = get('scoreDown'), mu = get('moveUp'), md = get('moveDown'), ab = get('above'), be = get('below'), rs = get('rsTurn'), tu = get('turnUp'), td = get('turnDown');
        var mo = ISXM.mode(), mk = mo.mode + ':' + mo.sens, curMv = ISXM.turnNow(r, mk);
        var chk = function (on) { return on ? ' checked' : ''; };
        var html = '<div class="sx-ad">' +
            '<p class="muted">You are told once each time the condition becomes true — here (a message and a Windows notification) and, if you tick it below, in Teams / e-mail. Checked after every price update while this page is open.</p>' +
            '<h4>Buy triggers</h4>' + A.triggers.map(function (t) { return '<label class="sx-alr"><input type="checkbox" data-trig="' + t.id + '"' + chk(get('trigger', t.id)) + '> When <b>' + esc(t.title.toLowerCase()) + '</b> ' + statusPill(t) + '</label>'; }).join('') +
            '<h4>Rotation and score</h4>' +
            '<label class="sx-alr"><input type="checkbox" class="a-q"' + chk(q) + '> When it enters <select class="a-qv">' + ['Leading', 'Improving', 'Weakening', 'Lagging'].map(function (x) { return '<option' + (q && q.quadrant === x || (!q && x === 'Leading') ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select> <small class="muted">now ' + esc(A.rot ? A.rot.q : '—') + '</small></label>' +
            '<label class="sx-alr"><input type="checkbox" class="a-su"' + chk(su) + '> When the growth score rises to <input type="number" class="a-suv" min="1" max="100" value="' + (su ? su.v : 70) + '"> <small class="muted">now ' + A.score + '</small></label>' +
            '<label class="sx-alr"><input type="checkbox" class="a-sd"' + chk(sd) + '> When the growth score falls to <input type="number" class="a-sdv" min="1" max="100" value="' + (sd ? sd.v : 40) + '"></label>' +
            '<label class="sx-alr"><input type="checkbox" class="a-rs"' + chk(rs) + '> When it starts beating Nifty over 1 month <small class="muted">now ' + pcs(A.m.rs1m) + '</small></label>' +
            '<h4>Movement</h4>' +
            '<label class="sx-alr"><input type="checkbox" class="a-tu"' + chk(tu) + '> When the movement turns <b>up</b> <small class="muted">now ' + (curMv ? (curMv.dir > 0 ? '▲ up' : '▼ down') + '-move since ' + esc(dateOf(CAL.days[curMv.i0])) : 'no clear move') + '</small></label>' +
            '<label class="sx-alr"><input type="checkbox" class="a-td"' + chk(td) + '> When the movement turns <b>down</b></label>' +
            '<div class="muted sx-sm">On the ' + (mo.mode === 'rel' ? 'line against Nifty' : 'price') + ' with ' + esc(X.SENS_NAMES[mo.sens].toLowerCase()) + ' swings — the setting of the movement map; change it there first for another.</div>' +
            '<h4>Price</h4>' +
            '<label class="sx-alr"><input type="checkbox" class="a-mu"' + chk(mu) + '> When it rises <input type="number" class="a-muv" step="0.5" min="0.5" value="' + (mu ? mu.v : 2) + '">% or more in a day</label>' +
            '<label class="sx-alr"><input type="checkbox" class="a-md"' + chk(md) + '> When it falls <input type="number" class="a-mdv" step="0.5" min="0.5" value="' + (md ? md.v : 2) + '">% or more in a day</label>' +
            '<label class="sx-alr"><input type="checkbox" class="a-ab"' + chk(ab) + '> When the ' + (r.src === 'basket' ? 'basket' : 'index') + ' goes above <input type="number" class="a-abv" step="any" value="' + (ab ? ab.v : (A.m.price * 1.03).toFixed(0)) + '"> <small class="muted">now ' + X.num(A.m.price) + '</small></label>' +
            '<label class="sx-alr"><input type="checkbox" class="a-be"' + chk(be) + '> When it goes below <input type="number" class="a-bev" step="any" value="' + (be ? be.v : (A.m.price * 0.97).toFixed(0)) + '"></label>' +
            '<h4>Also send</h4>' +
            '<label class="sx-alr"><input type="checkbox" class="a-out"' + chk(S.deliver.on) + '> To Teams / e-mail through the app\'s alert settings (AI Control) — for every sector alert</label>' +
            '<div class="sx-out"><label class="fl">Teams webhook (optional — else the AI Control one)<input type="text" class="a-hook" value="' + esc(S.deliver.hook || '') + '" placeholder="https://….webhook.office.com/…"></label>' +
            '<label class="fl">E-mail to (optional, comma separated)<input type="text" class="a-mail" value="' + esc(S.deliver.email || '') + '"></label></div></div>';
        C.modal({
            title: 'Alerts · ' + sec.n, wide: true, html: html,
            buttons: [{ label: 'Cancel' }, {
                label: '<i class="fas fa-bell"></i> Save alerts', kind: 'primary', click: function (close, m) {
                    var keep = S.alerts.filter(function (a) { return a.sec !== k; }), next = [], already = [];
                    function add(o) {
                        var old = mine.filter(function (a) { return aKey(a) === aKey(o) && String(a.v) === String(o.v); })[0];
                        if (old) { next.push(old); return; }
                        var r2 = arm(Object.assign({ id: E.uid('sa'), sec: k, created: Date.now() }, o));
                        if (r2.now) already.push(X.alertLabel(r2.a));
                        next.push(r2.a);
                    }
                    Array.prototype.forEach.call(m.querySelectorAll('[data-trig]'), function (c) { if (c.checked) { var t = A.triggers.filter(function (x) { return x.id === c.getAttribute('data-trig'); })[0]; add({ type: 'trigger', trig: c.getAttribute('data-trig'), trigName: t ? t.title : '' }); } });
                    var val = function (s) { return parseFloat(m.querySelector(s).value); };
                    if (m.querySelector('.a-q').checked) add({ type: 'quadrant', quadrant: m.querySelector('.a-qv').value });
                    if (m.querySelector('.a-su').checked && isFinite(val('.a-suv'))) add({ type: 'scoreUp', v: val('.a-suv') });
                    if (m.querySelector('.a-sd').checked && isFinite(val('.a-sdv'))) add({ type: 'scoreDown', v: val('.a-sdv') });
                    if (m.querySelector('.a-rs').checked) add({ type: 'rsTurn' });
                    if (m.querySelector('.a-tu').checked) add({ type: 'turnUp', mode: tu ? tu.mode : mo.mode, sens: tu ? tu.sens : mo.sens });
                    if (m.querySelector('.a-td').checked) add({ type: 'turnDown', mode: td ? td.mode : mo.mode, sens: td ? td.sens : mo.sens });
                    if (m.querySelector('.a-mu').checked && val('.a-muv') > 0) add({ type: 'moveUp', v: val('.a-muv') });
                    if (m.querySelector('.a-md').checked && val('.a-mdv') > 0) add({ type: 'moveDown', v: val('.a-mdv') });
                    if (m.querySelector('.a-ab').checked && val('.a-abv') > 0) add({ type: 'above', v: val('.a-abv') });
                    if (m.querySelector('.a-be').checked && val('.a-bev') > 0) add({ type: 'below', v: val('.a-bev') });
                    var hook = m.querySelector('.a-hook').value.trim();
                    if (hook && !/^https:\/\/([a-z0-9-]+\.)*(webhook\.office\.com|logic\.azure\.com|powerplatform\.com)(\/|$)/i.test(hook)) { C.toast('The Teams webhook must be an https address on webhook.office.com, logic.azure.com or powerplatform.com', 'err'); return false; }
                    S.deliver = { on: m.querySelector('.a-out').checked, hook: hook, email: m.querySelector('.a-mail').value.trim() };
                    S.alerts = keep.concat(next); save();
                    C.toast(next.length ? next.length + ' alert' + (next.length > 1 ? 's' : '') + ' set for ' + sec.n + (already.length ? ' — true right now: ' + already.join(', ') : '') : 'No alerts for ' + sec.n, 'ok');
                    if (next.length) askNotify();
                    paintDetail(); paintTable(); paintBell();
                }
            }]
        });
    }
    function detailOf(a, A) {
        var m = A.m;
        switch (a.type) {
            case 'trigger': { var t = A.triggers.filter(function (x) { return x.id === a.trig; })[0]; return t ? t.text : ''; }
            case 'quadrant': return 'now ' + A.rot.q + ' — ' + X.QUAD[A.rot.q].why + '.';
            case 'scoreUp': case 'scoreDown': return 'growth score ' + A.score + ' (' + A.outlook.n + ').';
            case 'moveUp': case 'moveDown': return X.pc(m.chg1d, 2) + ' today, at ' + X.num(m.price) + '.';
            case 'above': case 'below': return 'now ' + X.num(m.price) + '.';
            case 'rsTurn': return 'ahead of Nifty by ' + X.pc(m.rs1m) + ' over the last month.';
            case 'turnUp': case 'turnDown': return ISXM.alertDetail(a, RES[a.sec]);
        }
        return '';
    }
    function checkAlerts() {
        if (!S.alerts.length) return;
        var today = ist().day, changed = false, hits = [];
        S.alerts = S.alerts.map(function (a) {
            var r = RES[a.sec]; if (!r || !r.A) return a;
            var ev = X.alertEval(a, r.A, today);
            if (JSON.stringify(ev.alert) !== JSON.stringify(a)) changed = true;
            if (ev.hit) hits.push({ a: ev.alert, r: r });
            return ev.alert;
        });
        hits.forEach(function (h) {
            var sec = h.r.sec, msg = sec.n + ': ' + X.alertLabel(h.a) + ' — ' + detailOf(h.a, h.r.A);
            S.fired.unshift({ sec: sec.k, msg: msg, at: Date.now() }); S.fired = S.fired.slice(0, 50);
            C.toast('🔔 ' + msg, 'ok');
            try { if (window.Notification && Notification.permission === 'granted') new Notification('Sector alert · ' + sec.n, { body: msg }); } catch (e) { /* not allowed */ }
            if (S.deliver && S.deliver.on && C.hosted()) {
                var text = msg + '\n\nGrowth score ' + h.r.A.score + '/100 (' + h.r.A.outlook.n + '), rotation ' + (h.r.A.rot ? h.r.A.rot.q : '—') + ', 3M vs Nifty ' + X.pc(h.r.A.m.rs3m) + '. Closes to ' + asOf() + '.\nInternet Search › Sectors — information, not investment advice.';
                C.host({ action: 'fusionSqlWatchAlert', subject: 'Sector alert: ' + sec.n + ' — ' + X.alertLabel(h.a), text: text, teamsWebhook: S.deliver.hook || '', emailTo: S.deliver.email || '' }, 60000)
                    .then(function (d) { if (d && d.ok === false) C.toast('Alert not sent to Teams / e-mail: ' + (d.error || ''), 'err'); }, function (e) { C.toast('Alert not sent to Teams / e-mail: ' + e.message, 'err'); });
            }
            changed = true;
        });
        if (changed) save();
        if (hits.length) { if (window.IS && IS.setBadge) IS.setBadge('launch-sectors', S.fired.filter(function (f) { return Date.now() - f.at < 6 * 3600000; }).length); paintBell(); }
    }
    function paintBell() {
        var n = el && el.querySelector('.sx-bell-n'); if (!n) return;
        n.textContent = S.alerts.length ? String(S.alerts.length) : '';
        n.title = S.alerts.length + ' sector alert(s) set';
    }
    function paintFired() {
        var box = el.querySelector('.sx-fired');
        var bySec = {}; S.alerts.forEach(function (a) { (bySec[a.sec] = bySec[a.sec] || []).push(a); });
        box.innerHTML = '<div class="sx-fh"><b>Fired</b></div>' + (S.fired.length ? S.fired.slice(0, 15).map(function (f) { return '<a href="#" data-k="' + esc(f.sec) + '"><i class="fas fa-bell"></i><span>' + esc(f.msg) + '<br><small>' + new Date(f.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '</small></span></a>'; }).join('') : '<div class="muted sx-pad">Nothing has fired yet.</div>') +
            '<div class="sx-fh"><b>Set</b> <small class="muted">' + S.alerts.length + '</small></div>' + (Object.keys(bySec).length ? Object.keys(bySec).map(function (k) {
                var sec = secOf(k); if (!sec) return '';
                return '<div class="sx-fs-row"><a href="#" data-k="' + k + '" class="in"><b>' + esc(sec.n) + '</b></a> ' + bySec[k].map(function (a) { return '<span class="sx-tag" title="' + esc(a.lastFired ? 'last fired ' + new Date(a.lastFired).toLocaleString() : 'not fired yet') + '">' + esc(X.alertLabel(a)) + ' <a href="#" class="sx-rm" data-id="' + a.id + '" title="Remove">✕</a></span>'; }).join(' ') + '</div>';
            }).join('') : '<div class="muted sx-pad">No alerts — open a sector and press Alerts, or the bell beside a buy trigger.</div>') +
            (S.fired.length ? '<div class="sx-pad"><a href="#" class="sx-clr">Clear the fired list</a></div>' : '');
        Array.prototype.forEach.call(box.querySelectorAll('a[data-k]'), function (a) { a.onclick = function (e) { e.preventDefault(); box.hidden = true; select(a.getAttribute('data-k')); }; });
        Array.prototype.forEach.call(box.querySelectorAll('.sx-rm'), function (a) { a.onclick = function (e) { e.preventDefault(); e.stopPropagation(); var id = a.getAttribute('data-id'); S.alerts = S.alerts.filter(function (x) { return x.id !== id; }); save(); paintFired(); paintBell(); paintTable(); paintDetail(); }; });
        var clr = box.querySelector('.sx-clr'); if (clr) clr.onclick = function (e) { e.preventDefault(); e.stopPropagation(); S.fired = []; save(); paintFired(); };
    }

    // ─────────────── your own themes ───────────────
    function themeDialog() {
        C.modal({
            title: 'Add a theme', html: '<p class="muted">A basket of stocks you want to follow like a sector — it gets the same rotation, score, triggers and alerts. Use NSE symbols (".NS" is added for you).</p>' +
                '<label class="fl">Name<input type="text" class="t-n" placeholder="e.g. Renewable energy"></label>' +
                '<label class="fl">Stocks (4 or more, comma separated)<input type="text" class="t-s" placeholder="e.g. TATAPOWER, ADANIGREEN, SUZLON, INOXWIND, WAAREEENER"></label>' +
                '<label class="fl">News search (optional)<input type="text" class="t-q" placeholder="e.g. renewable energy stocks India solar wind"></label>',
            buttons: [{ label: 'Cancel' }, {
                label: '<i class="fas fa-plus"></i> Add', kind: 'primary', click: function (close, m) {
                    var name = m.querySelector('.t-n').value.trim();
                    var syms = E.uniq(m.querySelector('.t-s').value.split(/[,\s]+/).map(function (s) { s = s.trim().toUpperCase(); return !s ? '' : /\.(NS|BO)$/.test(s) || s.charAt(0) === '^' ? s : s + '.NS'; }).filter(Boolean));
                    if (!name) { C.toast('Give it a name', 'err'); return false; }
                    if (syms.length < 4) { C.toast('Add at least 4 stocks', 'err'); return false; }
                    var k = 'c_' + E.uid('');
                    S.custom.push({ k: k, n: name.slice(0, 40), short: name.replace(/\s+/g, '').slice(0, 8), g: 'custom', idx: [], q: m.querySelector('.t-q').value.trim() || name + ' stocks India', basket: syms.slice(0, 15).map(function (s) { return { s: s, n: s.replace(/\.(NS|BO)$/, '') }; }), drivers: [], catalysts: ['Your own theme — add what you are watching for in the agent or the knowledge base'], risks: ['Small baskets swing more than the market'] });
                    S.sel = k; save();
                    refresh(false).then(function () { select(k); });
                }
            }]
        });
    }

    /**
     * A theme of your own from code (the planner's "follow my holdings"): baskets of at most 15, so the Sectors tab reads their
     * prices and gives each stock a call. → the new theme keys, once the prices are read.
     */
    function addTheme(name, syms, q) {
        var list = E.uniq((syms || []).map(function (s) { s = String(s || '').trim().toUpperCase(); return !s ? '' : /\.(NS|BO)$/.test(s) ? s : s + '.NS'; }).filter(Boolean));
        var have = {}; sectors().forEach(function (sec) { (sec.basket || []).forEach(function (b) { have[b.s] = 1; }); });
        list = list.filter(function (s) { return !have[s]; });
        if (!list.length) return Promise.resolve([]);
        var keys = [];
        for (var i = 0; i < list.length; i += 15) {
            var part = list.slice(i, i + 15), k = 'c_' + E.uid(''), nm = (name + (list.length > 15 ? ' ' + (i / 15 + 1) : '')).slice(0, 40);
            S.custom.push({ k: k, n: nm, short: nm.replace(/\s+/g, '').slice(0, 8), g: 'custom', idx: [], q: q || nm + ' stocks India', basket: part.map(function (s) { return { s: s, n: s.replace(/\.(NS|BO)$/, '') }; }),
                drivers: [], catalysts: ['Stocks you hold — followed so the planner can plan with them'], risks: ['Small baskets swing more than the market'] });
            keys.push(k);
        }
        save();
        return refresh(false).then(function () { return keys; });
    }

    /**
     * Follow single stocks (the planner's search for any NSE stock): they join the theme `name` (default "My picks") while it has
     * room (15), else a new one; their prices are read at once — after the read in progress, when there is one. → {added, keys}.
     */
    function follow(syms, name) {
        name = (name || 'My picks').slice(0, 40);
        // a symbol ('LT', 'NSE.BO') or {s, n, sc} (a share found on the BSE website keeps its scrip code)
        var seenS = {}, list = (syms || []).map(function (x) {
            var o = typeof x === 'object' && x ? x : { s: x }, s = String(o.s || '').trim().toUpperCase();
            if (!s) return null;
            if (!/\.(NS|BO)$/.test(s)) s += '.NS';
            var e = { s: s, n: s.replace(/\.(NS|BO)$/, '') };
            if (o.n) e.n = String(o.n).slice(0, 60);
            if (/^\d{5,6}$/.test(String(o.sc || ''))) e.sc = String(o.sc);
            return e;
        }).filter(function (e) { if (!e || seenS[e.s]) return false; seenS[e.s] = 1; return true; });
        var have = {}; sectors().forEach(function (sec) { (sec.basket || []).forEach(function (b) { have[b.s] = 1; }); });
        list = list.filter(function (e) { return !have[e.s]; });
        if (!list.length) return Promise.resolve({ added: [], keys: [] });
        var keys = [], rest = list.slice();
        (S.custom || []).forEach(function (sec) {
            if (sec.n !== name || !rest.length) return;
            while (rest.length && sec.basket.length < 15) sec.basket.push(rest.shift());
            keys.push(sec.k);
        });
        for (var i = 0; i < rest.length; i += 15) {
            var k = 'c_' + E.uid('');
            S.custom.push({ k: k, n: name, short: name.replace(/\s+/g, '').slice(0, 8), g: 'custom', idx: [], q: name + ' stocks India', basket: rest.slice(i, i + 15),
                drivers: [], catalysts: ['Stocks you picked in the Buy & sell planner — followed so they have prices and a call'], risks: ['Small baskets swing more than the market'] });
            keys.push(k);
        }
        save();
        function idle() { return busy ? new Promise(function (r) { setTimeout(r, 700); }).then(idle) : Promise.resolve(); }
        return idle().then(function () { return refresh(false); }).then(function () { return { added: list.map(function (e) { return e.s; }), keys: E.uniq(keys) }; });
    }
    /** What this PC has for a symbol: days of prices, where they came from (Yahoo, the NSE or BSE website), the last error. */
    function priceInfo(sym) { var h = H[sym]; return h ? { days: h.s ? h.s.d.length : 0, src: h.src || (h.s ? 'Yahoo' : ''), err: h.err || '', at: h.at || 0 } : null; }
    /** Is this symbol in any sector basket or theme of yours? */
    function follows(sym) { return sectors().some(function (sec) { return (sec.basket || []).some(function (b) { return b.s === sym; }); }); }

    return {
        mountLauncher: mountLauncher, onShow: onShow, refresh: refresh, select: select, startBackground: startBackground, addTheme: addTheme, follow: follow, follows: follows, priceInfo: priceInfo,
        aiCard: aiCard, running: running, ticking: ticking, sectors: sectors, secOf: secOf, mounted: function () { return !!el; },
        state: function () { return { S: S, RES: RES, CAL: CAL, H: H, busy: busy, lastAt: lastAt, NIFTY: NIFTY, DRV: DRV, pxMode: pxMode, OUTLOOKS: OUTLOOKS, BRIEF: BRIEF }; }
    };
})();
