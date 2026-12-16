/*
 * Internet Search — Markets (window.ISM): an index strip, your watchlist with live prices (Yahoo Finance chart API
 * through the host's webFetch), 1-day sparklines, a heat map, price alerts, a stock page with a chart (1D … 5Y),
 * its news (Google News + Yahoo Finance) and an AI brief with sources, a market news feed and an AI market brief
 * that quotes the live prices exactly; the Sectors button opens the sector rotation tab (is-sectors.js). Everything is kept on this PC (localStorage is.mkt.v1); prices refresh every
 * minute while the tab is on screen.
 */
var ISM = (function () {
    'use strict';
    var E = window.ISE, C = window.ISC, esc = E.esc;
    var KEY = 'is.mkt.v1';
    var DEF_IDX = [{ s: '^BSESN', n: 'Sensex' }, { s: '^NSEI', n: 'Nifty 50' }, { s: '^NSEBANK', n: 'Bank Nifty' }, { s: '^CNXIT', n: 'Nifty IT' }, { s: 'INR=X', n: 'USD/INR' },
        { s: 'GC=F', n: 'Gold' }, { s: 'BZ=F', n: 'Brent crude' }, { s: '^DJI', n: 'Dow Jones' }, { s: '^IXIC', n: 'Nasdaq' }, { s: 'BTC-USD', n: 'Bitcoin' }];
    var DEF_WATCH = [{ s: 'RELIANCE.NS', n: 'Reliance Industries' }, { s: 'TCS.NS', n: 'TCS' }, { s: 'HDFCBANK.NS', n: 'HDFC Bank' }, { s: 'INFY.NS', n: 'Infosys' }, { s: 'ICICIBANK.NS', n: 'ICICI Bank' },
        { s: 'SBIN.NS', n: 'State Bank of India' }, { s: 'BHARTIARTL.NS', n: 'Bharti Airtel' }, { s: 'ITC.NS', n: 'ITC' }, { s: 'BSE.NS', n: 'BSE Ltd' }];
    var RANGES = [{ k: '1d', label: '1D', iv: '5m' }, { k: '5d', label: '5D', iv: '15m' }, { k: '1mo', label: '1M', iv: '60m' }, { k: '6mo', label: '6M', iv: '1d' }, { k: '1y', label: '1Y', iv: '1d' }, { k: '5y', label: '5Y', iv: '1wk' }];
    var FEEDS = [
        { k: 'top', label: 'Market news', q: 'Sensex Nifty stock market' },
        { k: 'watch', label: 'My watchlist', q: '' },
        { k: 'economy', label: 'Economy & RBI', q: 'RBI inflation GDP rupee India economy' },
        { k: 'results', label: 'Results', q: 'quarterly results profit India company Q3' },
        { k: 'ipo', label: 'IPOs', q: 'IPO subscription listing India' },
        { k: 'global', label: 'Global', q: 'global stock markets Wall Street Fed' },
        { k: 'comm', label: 'Commodities', q: 'gold price crude oil price today' },
        { k: 'sectors', label: 'Sectors', q: 'sector stocks rally fall Nifty Bank IT Auto Pharma Metal FMCG Realty India' }
    ];
    var UP = '#047857', DOWN = '#b91c1c';

    var S = load(), Q = {}, R = {}, BR = {}, el = null, timer = null, newsTimer = null, refreshing = false, lastAt = 0, fired = [], acSeq = 0, newsCache = {};
    function load() {
        var d = { idx: DEF_IDX.slice(), watch: DEF_WATCH.slice(), alerts: {}, sel: '^BSESN', range: '1d', view: 'list', sort: 'own', feed: 'top', region: 'IN' };
        try { var o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o) Object.assign(d, o); } catch (e) { /* defaults */ }
        return d;
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* full */ } }
    function nameOf(sym) { var all = S.idx.concat(S.watch); for (var i = 0; i < all.length; i++) if (all[i].s === sym) return all[i].n; var q = Q[sym]; return q ? q.short || q.name : sym; }
    function inWatch(sym) { return S.watch.some(function (w) { return w.s === sym; }); }
    function cls(v) { return v > 0 ? 'up' : v < 0 ? 'down' : 'flat'; }
    function arrow(v) { return v > 0 ? '▲' : v < 0 ? '▼' : '■'; }

    // ─────────────── data ───────────────
    function chartUrl(host, sym, range, iv) { return 'https://' + host + '.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(sym) + '?range=' + range + '&interval=' + iv + '&includePrePost=false'; }
    function quote(sym, range) {
        range = range || '1d';
        var r = RANGES.filter(function (x) { return x.k === range; })[0] || RANGES[0];
        return C.getJson(chartUrl('query1', sym, r.k, r.iv), { timeoutS: 15 }).catch(function () { return C.getJson(chartUrl('query2', sym, r.k, r.iv), { timeoutS: 15 }); })
            .then(function (j) { var q = E.parseChart(j); q.symbol = q.symbol || sym; q.at = Date.now(); return q; });
    }
    function pool(list, n, fn) {
        var i = 0, out = [];
        function next() { if (i >= list.length) return Promise.resolve(); var k = i++; return Promise.resolve(fn(list[k])).then(function (v) { out[k] = v; }, function (e) { out[k] = { error: e }; }).then(next); }
        var runs = []; for (var j = 0; j < Math.min(n, list.length); j++) runs.push(next());
        return Promise.all(runs).then(function () { return out; });
    }
    /** All strip + watchlist prices again (4 at a time), alerts checked, the screen repainted. */
    function refresh(manual) {
        if (refreshing) return Promise.resolve();
        refreshing = true; paintStatus();
        var syms = E.uniq(S.idx.map(function (x) { return x.s; }).concat(S.watch.map(function (x) { return x.s; })));
        var errs = 0, lastErr = '';
        return pool(syms, 4, function (s) {
            return quote(s, '1d').then(function (q) { Q[s] = q; checkAlert(s, q); }, function (e) { errs++; lastErr = e.message; if (Q[s]) Q[s].stale = true; else Q[s] = { symbol: s, error: e.message, points: [] }; });
        }).then(function () {
            refreshing = false; lastAt = Date.now();
            S.lastErr = errs === syms.length ? lastErr : '';
            paintStrip(); paintWatch(); paintStatus();
            if (S.range === '1d' && Q[S.sel] && !Q[S.sel].error) { R[S.sel + '|1d'] = Q[S.sel]; paintDetail(true); }
            if (manual && errs) C.toast(errs + ' price' + (errs > 1 ? 's' : '') + ' could not be read' + (lastErr ? ' — ' + lastErr : ''), 'err');
        });
    }
    function checkAlert(sym, q) {
        var a = S.alerts[sym]; if (!a) return;
        var r = E.alertCheck(a, q.price);
        S.alerts[sym] = r.alert; save();
        if (r.hit) {
            var msg = nameOf(sym) + ' is ' + (r.hit === 'above' ? 'above ' + E.fmtNum(+a.above, q.hint) : 'below ' + E.fmtNum(+a.below, q.hint)) + ' — now ' + E.fmtNum(q.price, q.hint) + ' (' + E.fmtSigned(q.pct, 2, '%') + ')';
            fired.unshift({ sym: sym, msg: msg, at: Date.now() }); fired = fired.slice(0, 30);
            C.toast('🔔 ' + msg, 'ok');
            try { if (window.Notification && Notification.permission === 'granted') new Notification('Price alert', { body: msg }); } catch (e) { /* not allowed */ }
            if (window.IS && IS.setBadge) IS.setBadge('launch-markets', fired.length);
            paintAlerts();
        }
    }

    // ─────────────── layout ───────────────
    function mountLauncher(host) {
        el = host;
        el.innerHTML =
            '<div class="mk">' +
            '<div class="mk-top"><div class="mk-title"><i class="fas fa-chart-line"></i> Markets</div><span class="mk-status"></span><span class="sp"></span>' +
            '<div class="dd"><button class="btn mk-bell" title="Price alerts that fired"><i class="fas fa-bell"></i> <span class="mk-bell-n"></span></button><div class="dd-m mk-fired" hidden></div></div>' +
            '<button class="btn mk-sectors" title="Sector rotation: which sectors are gaining, buy triggers and alerts"><i class="fas fa-layer-group"></i> Sectors</button><button class="btn mk-refresh"><i class="fas fa-rotate"></i> Refresh</button><button class="btn btn-primary mk-brief"><i class="fas fa-wand-magic-sparkles"></i> Market brief</button></div>' +
            '<div class="mk-briefbox"></div>' +
            '<div class="mk-strip"></div>' +
            '<div class="mk-body"><div class="mk-left"><div class="mk-wl-h"><b>Watchlist</b><span class="sp"></span>' +
            '<div class="seg"><button data-v="list" title="List"><i class="fas fa-list"></i></button><button data-v="heat" title="Heat map"><i class="fas fa-table-cells"></i></button></div>' +
            '<select class="mk-sort" title="Order"><option value="own">My order</option><option value="pct">Best % first</option><option value="pctd">Worst % first</option><option value="name">Name</option></select></div>' +
            '<div class="mk-add"><div class="sa-box sm"><i class="fas fa-plus"></i><input type="text" class="mk-addq" placeholder="Add a stock, index, fund, currency…  e.g. Tata Motors, ADANIENT.NS, gold"></div><div class="sa-ac mk-ac" hidden></div></div>' +
            '<div class="mk-wl"></div><div class="mk-movers"></div></div>' +
            '<div class="mk-right"><div class="mk-detail"></div></div></div>' +
            '<div class="mk-news"><div class="mk-news-h"><b><i class="fas fa-newspaper"></i> News</b><div class="mk-feeds"></div><span class="sp"></span><select class="mk-ntime"><option value="d">Past 24 hours</option><option value="h">Past hour</option><option value="w">Past week</option></select></div><div class="mk-news-list"></div></div>' +
            '</div>';
        el.querySelector('.mk-refresh').onclick = function () { refresh(true); loadNews(true); };
        el.querySelector('.mk-brief').onclick = marketBrief;
        el.querySelector('.mk-sectors').onclick = function () { if (window.IS) IS.activate('launch-sectors'); };
        var bell = el.querySelector('.mk-fired');
        el.querySelector('.mk-bell').onclick = function (e) { e.stopPropagation(); bell.hidden = !bell.hidden; if (!bell.hidden && window.IS && IS.setBadge) IS.setBadge('launch-markets', 0); };
        document.addEventListener('click', function () { bell.hidden = true; });
        Array.prototype.forEach.call(el.querySelectorAll('.seg [data-v]'), function (b) { b.onclick = function () { S.view = b.getAttribute('data-v'); save(); paintWatch(); }; });
        var so = el.querySelector('.mk-sort'); so.value = S.sort; so.onchange = function () { S.sort = so.value; save(); paintWatch(); };
        el.querySelector('.mk-ntime').onchange = function () { loadNews(true); };
        wireAdd();
        C.wireLinks(el);
        paintStrip(); paintWatch(); paintDetail(); paintFeeds(); paintAlerts(); paintStatus();
        refresh(); loadNews();
        start();
        if (window.Notification && Notification.permission === 'default') { try { Notification.requestPermission(); } catch (e) { /* not offered */ } }
    }
    function visible() { return el && !el.hidden && document.visibilityState !== 'hidden' && el.offsetParent !== null; }
    function start() {
        if (timer) return;
        timer = setInterval(function () { if (visible() && Date.now() - lastAt > 55000) refresh(); }, 15000);
        newsTimer = setInterval(function () { if (visible()) loadNews(); }, 300000);
    }
    function onShow() { if (el && Date.now() - lastAt > 60000) refresh(); }
    function paintStatus() {
        var s = el && el.querySelector('.mk-status'); if (!s) return;
        var open = S.idx.map(function (x) { return Q[x.s]; }).filter(function (q) { return q && q.state; })[0];
        s.innerHTML = (refreshing ? '<i class="fas fa-circle-notch fa-spin"></i> updating…' : lastAt ? '<i class="fas fa-clock"></i> ' + new Date(lastAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '') +
            (open ? ' <span class="mstate ' + open.state + '">' + (open.state === 'open' ? 'Market open' : open.state === 'pre' ? 'Pre-open' : open.state === 'post' ? 'After hours' : 'Market closed') + '</span>' : '') +
            (S.lastErr ? ' <span class="warn" title="' + esc(S.lastErr) + '"><i class="fas fa-triangle-exclamation"></i> prices could not be read' + (C.hosted() ? '' : ' (open inside the WMS app)') + '</span>' : '');
    }

    // ─────────────── strip ───────────────
    function spark(q, w, h) {
        if (!q || !q.points || q.points.length < 2) return '<svg class="spark" width="' + w + '" height="' + h + '"></svg>';
        var p = E.sparkPath(q.points, w, h, 2, q.prev), col = (q.change || 0) >= 0 ? UP : DOWN;
        return '<svg class="spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' + (p.refY != null ? '<line x1="0" x2="' + w + '" y1="' + p.refY.toFixed(1) + '" y2="' + p.refY.toFixed(1) + '" stroke="#cbd5e1" stroke-dasharray="2 3" stroke-width="1"/>' : '') +
            '<path d="' + p.d + '" fill="none" stroke="' + col + '" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>';
    }
    function paintStrip() {
        var box = el && el.querySelector('.mk-strip'); if (!box) return;
        box.innerHTML = S.idx.map(function (x) {
            var q = Q[x.s] || {};
            return '<div class="ix' + (x.s === S.sel ? ' on' : '') + '" data-s="' + esc(x.s) + '" title="' + esc((q.name || x.n) + ' · ' + x.s + (q.error ? ' — ' + q.error : '')) + '"><span class="ix-x" title="Remove from the strip">✕</span><div class="ix-n">' + esc(x.n) + '</div>' +
                (q.price != null ? '<div class="ix-p">' + E.fmtNum(q.price, q.hint) + '</div><div class="ix-c ' + cls(q.change) + '">' + arrow(q.change) + ' ' + E.fmtSigned(q.change, q.hint) + ' (' + E.fmtSigned(q.pct, 2, '%') + ')</div>' : '<div class="ix-p muted">' + (q.error ? '—' : '<i class="fas fa-circle-notch fa-spin"></i>') + '</div><div class="ix-c">&nbsp;</div>') +
                spark(q, 118, 26) + '</div>';
        }).join('') + '<div class="ix add" title="Add an index, currency or commodity to the strip"><i class="fas fa-plus"></i></div>';
        Array.prototype.forEach.call(box.querySelectorAll('.ix[data-s]'), function (c) {
            c.onclick = function (e) {
                var s = c.getAttribute('data-s');
                if (e.target.classList.contains('ix-x')) { S.idx = S.idx.filter(function (x) { return x.s !== s; }); save(); paintStrip(); return; }
                select(s);
            };
        });
        box.querySelector('.ix.add').onclick = function () { var i = el.querySelector('.mk-addq'); i.dataset.target = 'idx'; i.placeholder = 'Add to the strip: an index, currency or commodity…  e.g. Nifty Midcap, EUR/INR, silver'; i.focus(); };
    }

    // ─────────────── watchlist ───────────────
    function sorted() {
        var list = S.watch.slice();
        if (S.sort === 'pct' || S.sort === 'pctd') list.sort(function (a, b) { var x = (Q[a.s] || {}).pct, y = (Q[b.s] || {}).pct; x = x == null ? -1e9 : x; y = y == null ? -1e9 : y; return S.sort === 'pct' ? y - x : x - y; });
        else if (S.sort === 'name') list.sort(function (a, b) { return a.n.localeCompare(b.n); });
        return list;
    }
    function rangeBar(q) {
        if (q.dayLow == null || q.dayHigh == null || q.dayHigh <= q.dayLow || q.price == null) return '';
        var pos = Math.max(0, Math.min(100, (q.price - q.dayLow) / (q.dayHigh - q.dayLow) * 100));
        return '<div class="rbar" title="Day range ' + E.fmtNum(q.dayLow, q.hint) + ' – ' + E.fmtNum(q.dayHigh, q.hint) + '"><i style="left:' + pos.toFixed(1) + '%"></i></div>';
    }
    function heatColor(p) {
        if (p == null || !isFinite(p)) return { bg: '#f1f5f9', fg: '#64748b' };
        var a = Math.min(1, Math.abs(p) / 3);
        if (Math.abs(p) < 0.05) return { bg: '#e2e8f0', fg: '#334155' };
        var light = p > 0 ? [220, 252, 231] : [254, 226, 226], dark = p > 0 ? [4, 120, 87] : [185, 28, 28];
        var c = light.map(function (l, i) { return Math.round(l + (dark[i] - l) * a); });
        return { bg: 'rgb(' + c.join(',') + ')', fg: a > 0.55 ? '#fff' : '#0f172a' };
    }
    function paintWatch() {
        var box = el && el.querySelector('.mk-wl'); if (!box) return;
        Array.prototype.forEach.call(el.querySelectorAll('.seg [data-v]'), function (b) { b.classList.toggle('on', b.getAttribute('data-v') === S.view); });
        var list = sorted();
        if (!list.length) { box.innerHTML = '<div class="empty"><i class="fas fa-star"></i><b>Your watchlist is empty.</b><div>Add a stock above — type a company name or a symbol.</div></div>'; el.querySelector('.mk-movers').innerHTML = ''; return; }
        if (S.view === 'heat') {
            box.innerHTML = '<div class="heat">' + list.map(function (w) {
                var q = Q[w.s] || {}, c = heatColor(q.pct);
                return '<div class="ht' + (w.s === S.sel ? ' on' : '') + '" data-s="' + esc(w.s) + '" style="background:' + c.bg + ';color:' + c.fg + '" title="' + esc((q.name || w.n) + ' · ' + E.fmtNum(q.price, q.hint) + ' ' + (q.currency || '')) + '"><b>' + esc(w.n) + '</b><span>' + (q.pct != null ? E.fmtSigned(q.pct, 2, '%') : '—') + '</span><small>' + esc(w.s) + '</small></div>';
            }).join('') + '</div><div class="heat-key"><span style="background:' + heatColor(-3).bg + '"></span>−3%<span style="background:' + heatColor(-1).bg + '"></span><span style="background:#e2e8f0"></span>0<span style="background:' + heatColor(1).bg + '"></span><span style="background:' + heatColor(3).bg + '"></span>+3%</div>';
        } else {
            box.innerHTML = '<table class="wl"><thead><tr><th>Name</th><th class="r">Price</th><th class="r">Change</th><th>Day range</th><th>Today</th><th></th></tr></thead><tbody>' + list.map(function (w) {
                var q = Q[w.s] || {}, al = S.alerts[w.s];
                return '<tr class="' + (w.s === S.sel ? 'on' : '') + '" data-s="' + esc(w.s) + '"><td><div class="wl-n">' + esc(w.n) + '</div><div class="wl-s">' + esc(w.s) + (q.exchange ? ' · ' + esc(q.exchange) : '') + '</div></td>' +
                    '<td class="r"><b>' + (q.price != null ? E.fmtNum(q.price, q.hint) : q.error ? '<span class="muted" title="' + esc(q.error) + '">—</span>' : '<i class="fas fa-circle-notch fa-spin muted"></i>') + '</b><div class="wl-s">' + esc(q.currency || '') + '</div></td>' +
                    '<td class="r ' + cls(q.change) + '">' + (q.change != null ? arrow(q.change) + ' ' + E.fmtSigned(q.pct, 2, '%') + '<div class="wl-s ' + cls(q.change) + '">' + E.fmtSigned(q.change, q.hint) + '</div>' : '') + '</td>' +
                    '<td>' + rangeBar(q) + '</td><td>' + spark(q, 92, 28) + '</td>' +
                    '<td class="acts"><a href="#" data-a="alert" class="' + (al && (al.above || al.below) ? 'on' : '') + '" title="' + (al && (al.above || al.below) ? 'Alert: ' + (al.above ? '≥ ' + al.above : '') + (al.below ? ' ≤ ' + al.below : '') : 'Set a price alert') + '"><i class="fas fa-bell"></i></a><a href="#" data-a="del" title="Remove"><i class="fas fa-xmark"></i></a></td></tr>';
            }).join('') + '</tbody></table>';
        }
        Array.prototype.forEach.call(box.querySelectorAll('[data-s]'), function (row) {
            row.onclick = function (e) {
                var s = row.getAttribute('data-s'), a = e.target.closest('[data-a]');
                if (a) { e.preventDefault(); e.stopPropagation(); if (a.getAttribute('data-a') === 'del') { S.watch = S.watch.filter(function (w) { return w.s !== s; }); save(); paintWatch(); } else alertDialog(s); return; }
                select(s);
            };
        });
        function mover(label, x) {
            var cls = x.q.pct > 0 ? 'up' : x.q.pct < 0 ? 'down' : '';
            return '<span class="lbl">' + label + '</span><a href="#" data-s="' + esc(x.w.s) + '" class="' + cls + '">' + esc(x.w.n) + ' ' + E.fmtSigned(x.q.pct, 2, '%') + '</a>';
        }
        var withPct = list.filter(function (w) { return Q[w.s] && Q[w.s].pct != null; }).map(function (w) { return { w: w, q: Q[w.s] }; });
        withPct.sort(function (a, b) { return b.q.pct - a.q.pct; });
        var adv = withPct.filter(function (x) { return x.q.pct > 0; }).length, dec = withPct.filter(function (x) { return x.q.pct < 0; }).length;
        el.querySelector('.mk-movers').innerHTML = withPct.length ? '<div class="mv"><span class="lbl">Breadth</span><span class="up">▲ ' + adv + ' up</span><span class="down">▼ ' + dec + ' down</span>' +
            '<span class="sp"></span>' + mover('Strongest', withPct[0]) + (withPct.length > 1 ? mover('Weakest', withPct[withPct.length - 1]) : '') + '</div>' : '';
        Array.prototype.forEach.call(el.querySelectorAll('.mk-movers [data-s]'), function (a) { a.onclick = function (e) { e.preventDefault(); select(a.getAttribute('data-s')); }; });
    }
    function wireAdd() {
        var inp = el.querySelector('.mk-addq'), ac = el.querySelector('.mk-ac'), t = null;
        function add(sym, name) {
            sym = String(sym || '').trim().toUpperCase(); if (!sym) return;
            var target = inp.dataset.target === 'idx' ? 'idx' : 'watch';
            if (S[target].some(function (x) { return x.s === sym; })) { C.toast(sym + ' is already there'); select(sym); }
            else { S[target].push({ s: sym, n: String(name || sym).slice(0, 40) }); save(); C.toast('Added ' + (name || sym), 'ok'); }
            inp.value = ''; ac.hidden = true; delete inp.dataset.target; inp.placeholder = 'Add a stock, index, fund, currency…  e.g. Tata Motors, ADANIENT.NS, gold';
            quote(sym, '1d').then(function (q) { Q[sym] = q; var it = S[target].filter(function (x) { return x.s === sym; })[0]; if (it && it.n === sym && q.short) { it.n = q.short.slice(0, 40); save(); } paintStrip(); paintWatch(); select(sym); },
                function (e) { C.toast(sym + ': ' + e.message, 'err'); Q[sym] = { symbol: sym, error: e.message, points: [] }; paintWatch(); paintStrip(); });
        }
        inp.addEventListener('input', function () {
            clearTimeout(t); var v = inp.value.trim(), my = ++acSeq;
            if (v.length < 2) { ac.hidden = true; return; }
            t = setTimeout(function () {
                C.getJson('https://query2.finance.yahoo.com/v1/finance/search?quotesCount=8&newsCount=0&listsCount=0&enableFuzzyQuery=true&q=' + encodeURIComponent(v), { timeoutS: 8 }).then(function (j) {
                    if (my !== acSeq) return;
                    var qs = (j.quotes || []).filter(function (x) { return x.symbol; });
                    if (!qs.length) { ac.innerHTML = '<div class="ac-i" data-sym="' + esc(v.toUpperCase()) + '"><i class="fas fa-plus"></i> Add “' + esc(v.toUpperCase()) + '” as a symbol</div>'; }
                    else ac.innerHTML = qs.map(function (x) { return '<div class="ac-i" data-sym="' + esc(x.symbol) + '" data-n="' + esc(x.shortname || x.longname || x.symbol) + '"><b>' + esc(x.symbol) + '</b> <span>' + esc(x.shortname || x.longname || '') + '</span><small>' + esc([x.exchDisp, x.typeDisp || x.quoteType].filter(Boolean).join(' · ')) + '</small></div>'; }).join('');
                    ac.hidden = false;
                    Array.prototype.forEach.call(ac.querySelectorAll('.ac-i'), function (d) { d.onmousedown = function (e) { e.preventDefault(); add(d.getAttribute('data-sym'), d.getAttribute('data-n')); }; });
                }).catch(function () { if (my === acSeq) { ac.innerHTML = '<div class="ac-i" data-sym="' + esc(v.toUpperCase()) + '"><i class="fas fa-plus"></i> Add “' + esc(v.toUpperCase()) + '” as a symbol</div>'; ac.hidden = false; ac.querySelector('.ac-i').onmousedown = function (e) { e.preventDefault(); add(v); }; } });
            }, 250);
        });
        inp.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); var f = ac.querySelector('.ac-i'); if (!ac.hidden && f) add(f.getAttribute('data-sym'), f.getAttribute('data-n')); else add(inp.value); }
            else if (e.key === 'Escape') { ac.hidden = true; }
        });
        inp.addEventListener('blur', function () { setTimeout(function () { ac.hidden = true; }, 180); });
    }
    function alertDialog(sym) {
        var a = S.alerts[sym] || {}, q = Q[sym] || {};
        C.modal({
            title: 'Price alert · ' + nameOf(sym),
            html: '<p class="muted">Now ' + E.fmtNum(q.price, q.hint) + ' ' + esc(q.currency || '') + '. You get a message (and a Windows notification when allowed) the first time the price crosses a level, while Internet Search is open.</p>' +
                '<div class="grid2"><label class="fl">Tell me when it rises to<input type="text" class="al-up" value="' + esc(a.above || '') + '" placeholder="e.g. ' + (q.price ? E.fmtNum(q.price * 1.03, q.hint).replace(/,/g, '') : '') + '"></label>' +
                '<label class="fl">… or falls to<input type="text" class="al-dn" value="' + esc(a.below || '') + '" placeholder="e.g. ' + (q.price ? E.fmtNum(q.price * 0.97, q.hint).replace(/,/g, '') : '') + '"></label></div>',
            buttons: [{ label: 'Remove alert', click: function () { delete S.alerts[sym]; save(); paintWatch(); } }, { label: 'Cancel' }, {
                label: '<i class="fas fa-bell"></i> Save', kind: 'primary', click: function (close, m) {
                    var up = parseFloat(m.querySelector('.al-up').value.replace(/,/g, '')), dn = parseFloat(m.querySelector('.al-dn').value.replace(/,/g, ''));
                    if (!isFinite(up) && !isFinite(dn)) { C.toast('Type a price', 'err'); return false; }
                    S.alerts[sym] = { above: isFinite(up) ? up : '', below: isFinite(dn) ? dn : '' };
                    if (q.price != null) S.alerts[sym] = E.alertCheck(S.alerts[sym], q.price).alert;   // already past the level: no message now
                    save(); paintWatch(); C.toast('Alert saved', 'ok');
                }
            }]
        });
    }
    function paintAlerts() {
        var n = el && el.querySelector('.mk-bell-n'), box = el && el.querySelector('.mk-fired'); if (!n) return;
        n.textContent = fired.length || '';
        var set = Object.keys(S.alerts).filter(function (k) { return S.alerts[k].above || S.alerts[k].below; });
        box.innerHTML = (fired.length ? fired.map(function (f) { return '<a data-s="' + esc(f.sym) + '"><i class="fas fa-bell"></i> <span>' + esc(f.msg) + '<small> · ' + esc(E.relTime(f.at)) + '</small></span></a>'; }).join('') : '<div class="muted" style="padding:8px">No alert has fired yet.</div>') +
            (set.length ? '<div class="lbl" style="padding:6px 10px 2px">Watching</div>' + set.map(function (k) { var a = S.alerts[k]; return '<a data-s="' + esc(k) + '"><i class="far fa-bell"></i> ' + esc(nameOf(k)) + ' ' + (a.above ? '≥ ' + a.above : '') + (a.above && a.below ? ' · ' : '') + (a.below ? '≤ ' + a.below : '') + '</a>'; }).join('') : '');
        Array.prototype.forEach.call(box.querySelectorAll('[data-s]'), function (x) { x.onclick = function () { select(x.getAttribute('data-s')); }; });
    }

    // ─────────────── stock page ───────────────
    function select(sym) {
        S.sel = sym; save();
        Array.prototype.forEach.call(el.querySelectorAll('[data-s]'), function (x) { if (x.classList.contains('ix') || x.tagName === 'TR' || x.classList.contains('ht')) x.classList.toggle('on', x.getAttribute('data-s') === sym); });
        paintDetail();
        var d = el.querySelector('.mk-right'); if (d && d.getBoundingClientRect().top < 0) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    function paintDetail(keepExtras) {
        var box = el && el.querySelector('.mk-detail'); if (!box) return;
        var sym = S.sel, q = Q[sym] || {}, key = sym + '|' + S.range, rq = R[key] || (S.range === '1d' && q.points && q.points.length ? q : null);
        var rng = rq && S.range !== '1d' ? { c: rq.rangeChange, p: rq.rangePct } : { c: q.change, p: q.pct };
        box.innerHTML = '<div class="sd-h"><div><div class="sd-n">' + esc(q.name || nameOf(sym)) + '</div><div class="sd-s">' + esc(sym) + (q.exchange ? ' · ' + esc(q.exchange) : '') + (q.currency ? ' · ' + esc(q.currency) : '') +
            (q.state ? ' · <span class="mstate ' + q.state + '">' + (q.state === 'open' ? 'open' : q.state) + '</span>' : '') + '</div></div><span class="sp"></span>' +
            '<button class="btn sm sd-star" title="' + (inWatch(sym) ? 'Remove from the watchlist' : 'Add to the watchlist') + '"><i class="' + (inWatch(sym) ? 'fas' : 'far') + ' fa-star"></i></button></div>' +
            '<div class="sd-p"><b>' + (q.price != null ? E.fmtNum(q.price, q.hint) : '—') + '</b><span class="' + cls(rng.c) + '">' + (rng.c != null ? arrow(rng.c) + ' ' + E.fmtSigned(rng.c, q.hint) + ' (' + E.fmtSigned(rng.p, 2, '%') + ')' : '') + '</span>' +
            '<small>' + (S.range === '1d' ? 'today' : 'over ' + (RANGES.filter(function (r) { return r.k === S.range; })[0] || {}).label) + (q.time ? ' · as of ' + new Date(q.time).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '') + (q.stale ? ' · not refreshed' : '') + '</small></div>' +
            '<div class="sd-r">' + RANGES.map(function (r) { return '<button class="' + (r.k === S.range ? 'on' : '') + '" data-r="' + r.k + '">' + r.label + '</button>'; }).join('') + '</div>' +
            '<div class="sd-chart">' + (rq ? '' : q.error ? '<div class="empty"><i class="fas fa-triangle-exclamation"></i><b>No prices for ' + esc(sym) + '.</b><div>' + esc(q.error) + '</div></div>' : '<div class="skel"><i></i></div>') + '</div>' +
            '<div class="sd-stats">' + stat('Previous close', E.fmtNum(q.prev, q.hint)) + stat('Day range', q.dayLow != null ? E.fmtNum(q.dayLow, q.hint) + ' – ' + E.fmtNum(q.dayHigh, q.hint) : '—') +
            stat('52-week range', q.w52l != null ? E.fmtNum(q.w52l, q.hint) + ' – ' + E.fmtNum(q.w52h, q.hint) + w52bar(q) : '—') + stat('Volume', q.volume ? E.fmtBig(q.volume) : '—') + '</div>' +
            '<div class="sd-acts"><button class="btn btn-primary sm sd-ai"><i class="fas fa-wand-magic-sparkles"></i> AI brief</button><button class="btn sm sd-alert"><i class="fas fa-bell"></i> Alert</button>' +
            '<button class="btn sm sd-watch" title="An agent that collects news about this stock on a schedule"><i class="fas fa-satellite-dish"></i> Watch with an agent</button><button class="btn sm sd-search"><i class="fas fa-magnifying-glass"></i> Search the web</button>' +
            '<button class="btn sm sd-kb" title="Keep the news below in a knowledge base"><i class="fas fa-book-bookmark"></i> Keep the news</button></div>' +
            '<div class="sd-brief"></div><div class="sd-news"></div>';
        Array.prototype.forEach.call(box.querySelectorAll('[data-r]'), function (b) { b.onclick = function () { S.range = b.getAttribute('data-r'); save(); paintDetail(true); }; });
        box.querySelector('.sd-star').onclick = function () {
            if (inWatch(sym)) S.watch = S.watch.filter(function (w) { return w.s !== sym; }); else S.watch.push({ s: sym, n: (q.short || nameOf(sym)).slice(0, 40) });
            save(); paintWatch(); paintDetail(true);
        };
        box.querySelector('.sd-ai').onclick = function () { stockBrief(sym); };
        box.querySelector('.sd-alert').onclick = function () { alertDialog(sym); };
        box.querySelector('.sd-watch').onclick = function () {
            var nm = q.short || nameOf(sym);
            if (window.ISA) ISA.edit({ name: nm + ' watch', icon: 'fa-chart-line', color: '#c2410c', watch_q: nm + ' share price news', watch_every: 360, watch_digest: 'Y', country: S.region, web: 'Y', role: 'Follow ' + nm + ' (' + sym + '): price moves, results, orders, management changes, analyst ratings and regulatory news. Give exact numbers and dates and say why each item matters for the share price.' });
        };
        box.querySelector('.sd-search').onclick = function () { if (window.ISS) { IS.activate('launch-search'); ISS.go((q.short || nameOf(sym)) + ' share price news', { time: 'w' }); } };
        box.querySelector('.sd-kb').onclick = function () {
            var items = ((newsCache[sym] && newsCache[sym].items) || []).slice(0, 15).map(function (n) { return { url: n.url, title: n.title, snippet: n.snippet, kind: 'news', published: n.date, source: 'Markets · ' + sym, query: nameOf(sym) + ' news', site: n.domain }; });
            if (!items.length) { C.toast('No news loaded yet', 'err'); return; }
            if (window.ISK) ISK.pickAndAdd(items);
        };
        if (rq) drawChart(box.querySelector('.sd-chart'), rq, S.range);
        else if (!q.error) quote(sym, S.range).then(function (d) { R[key] = d; if (S.sel === sym && S.range === d.range || S.sel === sym) { if (S.range === '1d') { Q[sym] = Object.assign(Q[sym] || {}, d); } paintDetail(true); } }, function (e) { var c = box.querySelector('.sd-chart'); if (c && S.sel === sym) c.innerHTML = '<div class="empty"><i class="fas fa-triangle-exclamation"></i><b>No chart.</b><div>' + esc(e.message) + '</div></div>'; });
        paintBrief(sym);
        if (newsCache[sym] && Date.now() - newsCache[sym].at < 300000) paintNews(sym); else if (!keepExtras || !newsCache[sym]) stockNews(sym); else paintNews(sym);
        C.wireLinks(box);
    }
    function stat(label, val) { return '<div class="st"><span>' + label + '</span><b>' + val + '</b></div>'; }
    function w52bar(q) {
        if (q.w52h == null || q.w52l == null || q.w52h <= q.w52l || q.price == null) return '';
        var pos = Math.max(0, Math.min(100, (q.price - q.w52l) / (q.w52h - q.w52l) * 100));
        return '<div class="rbar sm" title="' + pos.toFixed(0) + '% of the way from the 52-week low to the high"><i style="left:' + pos.toFixed(1) + '%"></i></div>';
    }
    /** The price line with a dashed previous close (1D), y labels on the right, time labels, a hover crosshair + tooltip. */
    function drawChart(box, q, range) {
        var pts = q.points || [];
        if (pts.length < 2) { box.innerHTML = '<div class="empty"><i class="fas fa-chart-line"></i><b>Not enough prices for this period.</b></div>'; return; }
        var W = Math.max(320, box.clientWidth || 560), H = 240, padL = 8, padR = 62, padT = 12, padB = 26;
        var ref = range === '1d' ? q.prev : q.rangeFirst;
        var min = Infinity, max = -Infinity;
        pts.forEach(function (p) { if (p.v < min) min = p.v; if (p.v > max) max = p.v; });
        if (ref != null) { min = Math.min(min, ref); max = Math.max(max, ref); }
        var padV = (max - min) * 0.08 || Math.abs(max) * 0.01 || 1; min -= padV; max += padV;
        var t0 = pts[0].t, t1 = pts[pts.length - 1].t;
        if (range === '1d' && q.points.length) { var d0 = new Date(t0); var endGuess = t0 + 6.25 * 3600e3; if (t1 < endGuess && q.state === 'open') t1 = endGuess; void d0; }
        var x = function (t) { return padL + (t - t0) / (t1 - t0 || 1) * (W - padL - padR); };
        var y = function (v) { return padT + (1 - (v - min) / (max - min)) * (H - padT - padB); };
        var up = (q.price != null && ref != null ? q.price - ref : pts[pts.length - 1].v - pts[0].v) >= 0, col = up ? UP : DOWN;
        var line = pts.map(function (p, i) { return (i ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p.v).toFixed(1); }).join(' ');
        var area = line + ' L' + x(pts[pts.length - 1].t).toFixed(1) + ' ' + (H - padB) + ' L' + x(pts[0].t).toFixed(1) + ' ' + (H - padB) + ' Z';
        var ticks = [], step = (max - min) / 4;
        for (var i = 0; i <= 4; i++) ticks.push(min + step * i);
        var dec = q.hint == null ? 2 : q.hint;
        var xl = [], n = 5;
        for (var k = 0; k < n; k++) {
            var tt = t0 + (t1 - t0) * k / (n - 1), dd = new Date(tt);
            xl.push({ x: x(tt), s: range === '1d' ? dd.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : range === '5d' ? dd.toLocaleDateString([], { weekday: 'short', day: 'numeric' }) : range === '5y' ? String(dd.getFullYear()) : dd.toLocaleDateString([], { day: 'numeric', month: 'short' }) + (range === '1y' || range === '6mo' ? '' : '') });
        }
        var gid = 'g' + Math.random().toString(36).slice(2, 8);
        box.innerHTML = '<svg class="chart" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(q.name + ' price, ' + range) + '">' +
            '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + col + '" stop-opacity=".16"/><stop offset="1" stop-color="' + col + '" stop-opacity="0"/></linearGradient></defs>' +
            ticks.map(function (v) { var yy = y(v).toFixed(1); return '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + yy + '" y2="' + yy + '" stroke="#eef2f7"/><text x="' + (W - padR + 6) + '" y="' + (+yy + 4) + '" class="ax">' + E.fmtNum(v, dec) + '</text>'; }).join('') +
            xl.map(function (l, i) { return '<text x="' + l.x.toFixed(1) + '" y="' + (H - 7) + '" class="ax" text-anchor="' + (i === 0 ? 'start' : i === xl.length - 1 ? 'end' : 'middle') + '">' + esc(l.s) + '</text>'; }).join('') +
            (ref != null ? '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y(ref).toFixed(1) + '" y2="' + y(ref).toFixed(1) + '" stroke="#94a3b8" stroke-dasharray="3 4"/><text x="' + (W - padR + 6) + '" y="' + (y(ref) - 4).toFixed(1) + '" class="ax ref">' + (range === '1d' ? 'prev' : 'start') + '</text>' : '') +
            '<path d="' + area + '" fill="url(#' + gid + ')"/><path d="' + line + '" fill="none" stroke="' + col + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
            '<g class="hov" style="display:none"><line class="hx" y1="' + padT + '" y2="' + (H - padB) + '" stroke="#475569" stroke-width="1"/><circle class="hd" r="4.5" fill="' + col + '" stroke="#fff" stroke-width="2"/></g>' +
            '<rect x="' + padL + '" y="0" width="' + (W - padL - padR) + '" height="' + H + '" fill="transparent" class="hit"/></svg><div class="tip" hidden></div>';
        var svg = box.querySelector('svg'), hov = svg.querySelector('.hov'), tip = box.querySelector('.tip');
        svg.querySelector('.hit').addEventListener('mousemove', function (e) {
            var r = svg.getBoundingClientRect(), mx = (e.clientX - r.left) * (W / r.width);
            var t = t0 + (mx - padL) / (W - padL - padR) * (t1 - t0), best = pts[0];
            for (var i = 1; i < pts.length; i++) if (Math.abs(pts[i].t - t) < Math.abs(best.t - t)) best = pts[i];
            var px = x(best.t), py = y(best.v);
            hov.style.display = ''; hov.querySelector('.hx').setAttribute('x1', px); hov.querySelector('.hx').setAttribute('x2', px);
            hov.querySelector('.hd').setAttribute('cx', px); hov.querySelector('.hd').setAttribute('cy', py);
            var chg = ref != null ? best.v - ref : null, dt = new Date(best.t);
            tip.innerHTML = '<b>' + E.fmtNum(best.v, dec) + '</b>' + (chg != null ? ' <span class="' + cls(chg) + '">' + E.fmtSigned(chg, dec) + ' (' + E.fmtSigned(chg / ref * 100, 2, '%') + ')</span>' : '') + '<br><small>' + (range === '1d' || range === '5d' ? dt.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : dt.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })) + '</small>';
            tip.hidden = false;
            var tx = px * (r.width / W);
            tip.style.left = Math.min(Math.max(tx - 70, 0), r.width - 150) + 'px'; tip.style.top = Math.max(py * (r.height / H) - 58, 0) + 'px';
        });
        svg.querySelector('.hit').addEventListener('mouseleave', function () { hov.style.display = 'none'; tip.hidden = true; });
    }
    function stockNews(sym) {
        var q = Q[sym] || {}, name = (q.short || nameOf(sym)).replace(/\b(Ltd|Limited|Inc|Corp|Corporation|Plc)\.?$/i, '').trim();
        var isIdx = /^\^|=X$|=F$|-USD$/.test(sym);
        newsCache[sym] = { at: Date.now(), items: null, name: name };
        paintNews(sym);
        var gq = isIdx ? name + ' today' : '"' + name + '" share OR stock';
        var news = ISS.sourceByKey('news'), yf = ISS.sourceByKey('yahoo');
        Promise.all([news.run(E.parseQuery(gq), { region: S.region, time: 'w' }).catch(function () { return []; }), yf ? yf.run(E.parseQuery(isIdx ? name : sym), {}).catch(function () { return []; }) : Promise.resolve([])]).then(function (r) {
            var items = E.sortItems(E.merge([{ source: 'Google News', items: r[0] }, { source: 'Yahoo Finance', items: r[1] }], E.parseQuery('')), 'new').slice(0, 14);
            newsCache[sym] = { at: Date.now(), items: items, name: name };
            paintNews(sym);
        });
    }
    /** The stock's news (loading / list / none) into the stock page on screen, when it shows that stock. */
    function paintNews(sym) {
        var box = el && el.querySelector('.sd-news'), c = newsCache[sym];
        if (!box || S.sel !== sym || !c) return;
        box.innerHTML = '<div class="lbl" style="margin:12px 0 6px">News · ' + esc(c.name || nameOf(sym)) + '</div>' + (!c.items ? '<div class="skel"><i></i><i></i></div>' : c.items.length ? newsList(c.items, false) : '<div class="muted">No recent news found.</div>');
        if (c.items) wireNews(box, c.items);
    }
    /** The stock's AI brief (running / done / failed) into the stock page on screen. */
    function paintBrief(sym) {
        var box = el && el.querySelector('.sd-brief'), b = BR[sym];
        if (!box || S.sel !== sym) return;
        box.innerHTML = b ? b.html : '';
        if (b && b.wire) b.wire(box);
    }
    function newsList(items, withTicker) {
        return '<div class="nl">' + items.map(function (n, i) {
            var tick = withTicker ? tickerOf(n.title) : null;
            return '<div class="nw" data-i="' + i + '">' + C.favicon(n.domain) + '<div class="nw-m"><a href="#" class="nw-t" data-href="' + esc(n.url) + '">' + esc(n.title) + '</a>' +
                '<div class="nw-s">' + esc((n.meta && n.meta.publisher) || n.domain) + (n.time ? ' · ' + esc(E.relTime(n.time)) : '') + (tick ? ' · <a href="#" class="tk" data-s="' + esc(tick.s) + '">' + esc(tick.n) + '</a>' : '') + '</div></div>' +
                '<div class="nw-a"><a href="#" data-n="sum" title="Summarise with AI"><i class="fas fa-wand-magic-sparkles"></i></a><a href="#" data-n="kb" title="Add to a knowledge base"><i class="fas fa-book-bookmark"></i></a></div></div>';
        }).join('') + '</div>';
    }
    function tickerOf(title) {
        var t = E.fold(title);
        var all = S.watch.concat(S.idx);
        for (var i = 0; i < all.length; i++) { var nm = E.fold(all[i].n).replace(/\b(ltd|limited|industries|bank of india)\b/g, '').trim(); if (nm.length > 2 && t.indexOf(nm) >= 0) return all[i]; }
        return null;
    }
    function wireNews(box, items) {
        if (!box) return;
        C.wireLinks(box);
        Array.prototype.forEach.call(box.querySelectorAll('.nw'), function (row) {
            var n = items[+row.getAttribute('data-i')]; if (!n) return;
            Array.prototype.forEach.call(row.querySelectorAll('[data-n]'), function (a) {
                a.onclick = function (e) {
                    e.preventDefault();
                    if (a.getAttribute('data-n') === 'kb') { if (window.ISK) ISK.pickAndAdd([{ url: n.url, title: n.title, snippet: n.snippet, kind: 'news', published: n.date, source: 'Markets', site: n.domain }]); }
                    else summariseNews(row, n);
                };
            });
            var tk = row.querySelector('.tk'); if (tk) tk.onclick = function (e) { e.preventDefault(); select(tk.getAttribute('data-s')); };
        });
    }
    function summariseNews(row, n) {
        var out = row.querySelector('.nw-sum') || row.appendChild(Object.assign(document.createElement('div'), { className: 'nw-sum' }));
        out.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Reading the article…';
        C.readUrl(n.url).catch(function () { return { title: n.title, text: n.title + '\n' + (n.snippet || ''), url: n.url }; }).then(function (page) {
            return C.aiStatus().then(function (st) { if (!st.ok) throw new Error(st.why); return C.ask({ web: E.wordCount(page.text) < 80, model: 'fast', purpose: 'news_summary', maxUses: 2, query: 'Summarise this market news in 3 bullet points with the exact numbers, then one line: what it means for the share price / the market. Cite as [S1].', context: [{ n: 'S1', title: page.title || n.title, url: page.url || n.url, text: String(page.text || '').slice(0, 30000) }] }); });
        }).then(function (d) { out.innerHTML = '<div class="md">' + E.md(d.text) + '</div>'; C.wireLinks(out); }, function (e) { out.innerHTML = '<span class="warn"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + '</span>'; });
    }
    function stockBrief(sym) {
        var q = Q[sym] || {}, name = q.name || nameOf(sym);
        BR[sym] = { html: '<div class="ai-card"><div class="ai-run"><i class="fas fa-circle-notch fa-spin"></i> Claude is reading the latest on ' + esc(name) + '… <span class="ai-secs"></span></div><div class="ai-skel"><i></i><i></i><i></i></div></div>' };
        paintBrief(sym);
        var t0 = Date.now(), tm = setInterval(function () { var sp = S.sel === sym && el.querySelector('.sd-brief .ai-secs'); if (sp) sp.textContent = Math.round((Date.now() - t0) / 1000) + ' s'; if (!BR[sym] || BR[sym].wire) clearInterval(tm); }, 1000);
        var quotes = E.quotesText([q]);
        C.aiStatus().then(function (st) {
            if (!st.ok) throw new Error(st.why);
            return C.ask({
                web: true, maxUses: 6, purpose: 'stock_brief', country: S.region,
                context: quotes ? [{ n: 'S1', title: 'Live quote (Yahoo Finance)', url: 'https://finance.yahoo.com/quote/' + encodeURIComponent(sym), text: quotes }] : [],
                query: 'Brief on ' + name + ' (' + sym + ') for an investor, today ' + new Date().toDateString() + ':\n1. The move — price and change exactly as in [S1].\n2. Why it moved — the latest news, with sources.\n3. Recent results, guidance and big announcements.\n4. What analysts and brokers say (targets, ratings) if reported.\n5. Upcoming events (results date, dividends, AGM, policy).\nEnd with "What to watch" in 2-3 bullets. Keep it under 300 words. This is information, not investment advice.'
            });
        }).then(function (d) {
            clearInterval(tm);
            BR[sym] = { html: '<div class="ai-card"><div class="ai-h"><i class="fas fa-wand-magic-sparkles"></i> <b>AI brief · ' + esc(name) + '</b><span class="sp"></span><small class="muted">' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '</small></div><div class="ai-md md">' + E.md(d.text) + '</div>' +
                ISK.citesHtml({}, d.sources || []) + '<div class="ai-meta"><span>' + (d.searches || 0) + ' searches</span><span>' + esc(d.model || '') + '</span>' + (d.cost != null ? '<span>$' + Number(d.cost).toFixed(3) + '</span>' : '') +
                '<span class="sp"></span><a href="#" class="cp"><i class="fas fa-copy"></i> Copy</a><a href="#" class="kb"><i class="fas fa-book-bookmark"></i> Keep</a></div></div>',
                wire: function (box) {
                    ISK.wireCites(box, null, {}, '');
                    box.querySelector('.cp').onclick = function (e) { e.preventDefault(); C.copy(d.text, E.md(d.text)); };
                    box.querySelector('.kb').onclick = function (e) { e.preventDefault(); ISK.pickAndAdd([{ text: '## ' + name + ' — AI brief ' + new Date().toLocaleString() + '\n\n' + d.text, title: name + ' brief ' + new Date().toLocaleDateString(), kind: 'answer', source: 'Markets AI brief' }]); };
                }
            };
            paintBrief(sym);
        }).catch(function (e) { clearInterval(tm); BR[sym] = { html: '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + '</div>', wire: function () { } }; paintBrief(sym); });
    }
    function marketBrief() {
        var box = el.querySelector('.mk-briefbox');
        box.innerHTML = '<div class="ai-card"><div class="ai-run"><i class="fas fa-circle-notch fa-spin"></i> Writing today\'s market brief from the live prices and the news… <span class="ai-secs"></span></div><div class="ai-skel"><i></i><i></i><i></i></div></div>';
        var t0 = Date.now(), tm = setInterval(function () { var s = box.querySelector('.ai-secs'); if (s) s.textContent = Math.round((Date.now() - t0) / 1000) + ' s'; else clearInterval(tm); }, 1000);
        (lastAt && Date.now() - lastAt < 120000 ? Promise.resolve() : refresh()).then(function () { return C.aiStatus(); }).then(function (st) {
            if (!st.ok) throw new Error(st.why);
            var idx = E.quotesText(S.idx.map(function (x) { return Q[x.s]; })), wl = E.quotesText(S.watch.map(function (x) { return Q[x.s]; }));
            return C.ask({
                web: true, maxUses: 8, purpose: 'market_brief', country: S.region, maxTokens: 6000,
                context: [{ n: 'S1', title: 'Live prices — indices, currency, commodities (Yahoo Finance)', url: 'https://finance.yahoo.com', text: idx || 'not available' }, { n: 'S2', title: 'Live prices — my watchlist (Yahoo Finance)', url: 'https://finance.yahoo.com', text: wl || 'not available' }],
                query: 'Write today\'s market brief (' + new Date().toDateString() + ') for an investor focused on India:\n1. **The market** — one paragraph with the index levels and moves exactly as in [S1].\n2. **What drove it** — the news behind the move, with sources.\n3. **My watchlist** — a table of the biggest movers from [S2] (name, price, % change, why), most important first.\n4. **Rupee, oil, gold and global cues** in 2-3 bullets.\n5. **What to watch** — results, data releases, policy meetings and events in the coming days.\nUse the prices from [S1] / [S2]; do not invent numbers. This is information, not investment advice.'
            });
        }).then(function (d) {
            clearInterval(tm);
            box.innerHTML = '<div class="ai-card brief"><div class="ai-h"><i class="fas fa-newspaper"></i> <b>Market brief · ' + esc(new Date().toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + '</b><span class="sp"></span><a href="#" class="x" title="Close">✕</a></div><div class="ai-md md">' + E.md(d.text) + '</div>' +
                ISK.citesHtml({}, d.sources || []) + '<div class="ai-meta"><span>' + (d.searches || 0) + ' searches</span><span>' + esc(d.model || '') + '</span>' + (d.cost != null ? '<span>$' + Number(d.cost).toFixed(3) + '</span>' : '') +
                '<span class="sp"></span><a href="#" class="cp"><i class="fas fa-copy"></i> Copy</a><a href="#" class="sv"><i class="fas fa-file-arrow-down"></i> Save</a><a href="#" class="kb"><i class="fas fa-book-bookmark"></i> Keep</a></div></div>';
            C.wireLinks(box); ISK.wireCites(box, null, {}, '');
            var mdText = '# Market brief — ' + new Date().toLocaleString() + '\n\n' + d.text + '\n\n## Sources\n' + (d.sources || []).map(function (s, k) { return (k + 1) + '. [' + (s.title || s.url).replace(/[[\]]/g, '') + '](' + s.url + ')'; }).join('\n');
            box.querySelector('.x').onclick = function (e) { e.preventDefault(); box.innerHTML = ''; };
            box.querySelector('.cp').onclick = function (e) { e.preventDefault(); C.copy(mdText, E.md(mdText)); };
            box.querySelector('.sv').onclick = function (e) { e.preventDefault(); C.saveText('market-brief-' + new Date().toISOString().slice(0, 10) + '.md', mdText, 'Markdown (*.md)|*.md'); };
            box.querySelector('.kb').onclick = function (e) { e.preventDefault(); ISK.pickAndAdd([{ text: mdText, title: 'Market brief ' + new Date().toLocaleDateString(), kind: 'answer', source: 'Markets' }]); };
        }).catch(function (e) { clearInterval(tm); box.innerHTML = '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + ' <a href="#" class="x">close</a></div>'; box.querySelector('.x').onclick = function (ev) { ev.preventDefault(); box.innerHTML = ''; }; });
    }

    // ─────────────── news feed ───────────────
    function paintFeeds() {
        var box = el.querySelector('.mk-feeds');
        box.innerHTML = FEEDS.map(function (f) { return '<button class="chip sm' + (f.k === S.feed ? ' on' : '') + '" data-f="' + f.k + '">' + esc(f.label) + '</button>'; }).join('');
        Array.prototype.forEach.call(box.querySelectorAll('[data-f]'), function (b) { b.onclick = function () { S.feed = b.getAttribute('data-f'); save(); paintFeeds(); loadNews(); }; });
    }
    function loadNews(force) {
        var list = el && el.querySelector('.mk-news-list'); if (!list) return;
        var f = FEEDS.filter(function (x) { return x.k === S.feed; })[0] || FEEDS[0], time = el.querySelector('.mk-ntime').value;
        var q = f.k === 'watch' ? S.watch.slice(0, 8).map(function (w) { return '"' + w.n.replace(/\b(Ltd|Limited)\.?$/i, '').trim() + '"'; }).join(' OR ') + ' shares' : f.q;
        if (!q.trim() || q === ' shares') { list.innerHTML = '<div class="muted">Add stocks to your watchlist to see their news here.</div>'; return; }
        var key = f.k + '|' + time + '|' + q, c = newsCache[key];
        if (c && !force && Date.now() - c.at < 240000) { render(c.items); return; }
        if (!c) list.innerHTML = '<div class="skel"><i></i><i></i><i></i></div>';
        var news = ISS.sourceByKey('news');
        news.run(E.parseQuery(q), { region: S.region, time: time }).then(function (items) {
            var merged = E.sortItems(E.merge([{ source: 'Google News', items: items }], E.parseQuery('')), 'new').slice(0, 40);
            newsCache[key] = { at: Date.now(), items: merged };
            if (S.feed === f.k) render(merged);
        }, function (e) { list.innerHTML = '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + '</div>'; });
        function render(items) {
            list.innerHTML = items.length ? newsList(items, true) : '<div class="muted">No news in this period.</div>';
            wireNews(list, items);
        }
    }

    return { mountLauncher: mountLauncher, onShow: onShow, refresh: refresh, select: select, quote: quote, state: function () { return { S: S, Q: Q, fired: fired, lastAt: lastAt }; } };
})();
