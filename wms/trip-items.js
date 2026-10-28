// ============================================================================
// TRIP ITEMS — Trip Management › "Trip Items" tab: every line of every trip that Fetch Trips loaded (the From / To dates on
// the instance), without opening the trips one by one:
//   Order lines     TRIPMANAGEMENT/trip/orders/getsalesorderlinesbytrip/{trip} for every trip (3 at a time) — the lines the
//                   order dialog shows, with the trip, lorry, order and customer beside each line
//   By item         the same lines added up per item over every trip: quantity, lines, orders, trips, statuses — the day's
//                   pick list; once the shipment lines are read, the staged / shipped quantities beside it
//   Shipment lines  Fusion shipmentLines?q=Order=<order> for every sales order of those trips (6 at a time, Stop) — what the
//                   trip page's "All Shipment Lines" shows, for every trip of the date at once; with ONE trip ticked its
//                   own All Shipment Lines dialog opens for the actions (cancel lines, update the actual ship date)
// Trip chips narrow every view to some trips, status chips to one status; the grids are DevExtreme (filter row, header filter,
// search, group by dragging a column, column chooser with every column the API sends, totals, Excel). What was read is kept
// for the session per instance × trips, so switching tabs never reads again; Refresh and a new Fetch Trips read afresh.
// The order lines also go to the MRA Interface's DuckDB copy (MraInterface.keepLines) so the toolbar search finds the items.
// window.WmsTripItems = {show, refresh, view, stop, trip, order, item, shipActions, state}.
// ============================================================================
(function () {
    'use strict';
    var ORDS = 'https://g09254cbbf8e7af-graysprod.adb.eu-frankfurt-1.oraclecloudapps.com/ords/WKSP_GRAYSAPP';
    var TM = ORDS + '/TRIPMANAGEMENT';
    var FUSION = { PROD: 'https://efmh.fa.em3.oraclecloud.com', TEST: 'https://efmh-test.fa.em3.oraclecloud.com' };
    var TAB = 'trip-items', PANE = 'trip-trip-items-tab', ROOT = 'trip-items-root', VIEW_KEY = 'wms.ti.view';
    var VIEWS = [
        { id: 'lines', label: 'Order lines', icon: 'fa-list-ul' },
        { id: 'items', label: 'By item', icon: 'fa-boxes' },
        { id: 'ship', label: 'Shipment lines', icon: 'fa-truck' }
    ];

    // ─── helpers ───────────────────────────────────────────────────────────────
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var enc = encodeURIComponent;
    var pad2 = function (n) { return ('0' + n).slice(-2); };
    function now() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); }
    function ago(t) { if (!t) return ''; var s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; }
    function lower(r) { var m = {}; if (r && typeof r === 'object') Object.keys(r).forEach(function (k) { m[k.toLowerCase()] = r[k]; }); return m; }
    function first(m, keys) { for (var i = 0; i < keys.length; i++) { var v = m[keys[i]]; if (v != null && v !== '') return v; } return ''; }
    function num(v) { if (v == null || v === '') return null; var n = Number(String(v).replace(/,/g, '')); return isFinite(n) ? n : null; }
    function fmt(n) { return n == null ? '' : (Math.round(n * 1000) / 1000).toLocaleString(); }
    function items(r) { if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { return []; } } return Array.isArray(r) ? r : (r && Array.isArray(r.items)) ? r.items : []; }
    function ls(k, v) { try { if (v === undefined) { var s = localStorage.getItem(k); return s == null ? null : JSON.parse(s); } localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } return v; }
    function note(m, t) { if (typeof showNotification === 'function') showNotification(m, t || 'info'); else console.log('[Trip items]', m); }
    function pool(list, n, fn) {
        var i = 0;
        var next = function () { if (i >= list.length) return Promise.resolve(); var idx = i++; return Promise.resolve().then(function () { return fn(list[idx], idx); }).catch(function (e) { console.warn('[Trip items]', e && e.message || e); }).then(next); };
        var w = []; for (var k = 0; k < Math.min(n, list.length); k++) w.push(next());
        return Promise.all(w);
    }
    function hosted() { return !!(window.chrome && window.chrome.webview && typeof sendMessageToCSharp === 'function'); }
    function host(msg, ms) {
        return new Promise(function (resolve, reject) {
            if (!hosted()) { reject(new Error('Open this inside the Gray\'s WMS app.')); return; }
            sendMessageToCSharp(msg, function (err, data) {
                if (err) { reject(new Error(typeof err === 'string' ? err : (err.message || JSON.stringify(err)))); return; }
                var r = data; if (typeof data === 'string') { try { r = JSON.parse(data); } catch (e) { r = data; } }
                resolve(r);
            }, ms || 120000, false);
        });
    }
    var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    /** A trip date as the APIs send it (2026-10-30…, 30-10-2026, 30-Oct-2026, 30/10/2026) → 2026-10-30, else ''. */
    function isoOf(s) {
        s = String(s || '').trim(); var m;
        if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return m[1] + '-' + m[2] + '-' + m[3];
        if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s))) return m[3] + '-' + pad2(m[2]) + '-' + pad2(m[1]);
        if ((m = /^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s](\d{4})/.exec(s)) && MON[m[2].toLowerCase()]) return m[3] + '-' + pad2(MON[m[2].toLowerCase()]) + '-' + pad2(m[1]);
        return '';
    }
    function dayText(iso) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); if (!m) return iso || '';
        var d = new Date(+m[1], +m[2] - 1, +m[3]), t = new Date(); t.setHours(0, 0, 0, 0);
        var diff = Math.round((d - t) / 86400000), w = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
        return (diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : w) + ' ' + m[3] + '-' + m[2] + '-' + m[1];
    }
    function isStore(order, type) { return /^(S2V|V2S)-/i.test(String(order || '')) || /store\s*to\s*van|van\s*to\s*store/i.test(String(type || '')); }
    function cancelled(s) { return /cancel/i.test(String(s || '')); }

    // ─── state ─────────────────────────────────────────────────────────────────
    var st = {
        key: '', pod: 'PROD', trips: [], from: '', to: '',
        lines: null, linesErr: [], linesAt: '', linesBusy: false, linesDone: 0,
        shipBy: {}, shipErr: {}, shipAt: '', shipBusy: false, shipDone: 0, shipOf: 0,
        stop: false, view: ls(VIEW_KEY) || 'lines', sel: {}, status: '', itemFilter: '',
        grid: null, gridView: '', fetchRef: null
    };
    if (!VIEWS.some(function (v) { return v.id === st.view; })) st.view = 'lines';

    /** The trips Fetch Trips loaded (app.js: window.currentFullData, the instance in currentParams). */
    function context() {
        var cp = null; try { cp = currentParams; } catch (e) { cp = null; }   // app.js' own `let`, readable by name
        var sel = document.getElementById('trip-instance-name');
        var pod = String((cp && cp.instance) || (sel && sel.value) || 'PROD').toUpperCase();
        var rows = Array.isArray(window.currentFullData) ? window.currentFullData : [];
        var seen = {}, trips = [];
        rows.forEach(function (r) {
            var m = lower(r), inst = String(m.instance_name || '').toUpperCase();
            if (inst && inst !== pod) return;
            var id = String(first(m, ['trip_id', 'tripid']) || '').trim(); if (!id || seen[id]) return; seen[id] = 1;
            var d = first(m, ['trip_date', 'tripdate', 'date']);
            trips.push({ id: id, date: String(d || ''), iso: isoOf(d), lorry: String(first(m, ['trip_lorry', 'lorry_number', 'lorry', 'vehicle']) || ''),
                bay: String(first(m, ['trip_loading_bay', 'loading_bay', 'bay']) || ''), priority: String(first(m, ['trip_priority', 'priority']) || '') });
        });
        trips.sort(function (a, b) { return (parseFloat(a.id) || 0) - (parseFloat(b.id) || 0); });
        return { pod: pod, trips: trips, key: pod + '|' + trips.map(function (t) { return t.id; }).join(','), from: cp ? cp.fromDate : '', to: cp ? cp.toDate : '' };
    }
    /** The orders of All Trip Details (GETTRIPDETAILS/ALL) by order number: the row the order dialog opens on, customer, type. */
    var oiSrc = null, oi = {};
    function orderInfo() {
        var src = window.tripDetailsAllData;
        if (src === oiSrc) return oi;
        oiSrc = src; oi = {};
        (Array.isArray(src) ? src : []).forEach(function (r) {
            var m = lower(r), inst = String(m.instance_name || '').toUpperCase();
            if (inst && inst !== st.pod) return;
            var o = String(first(m, ['order_number', 'source_order_number']) || '').trim(); if (!o || oi[o]) return;
            oi[o] = { row: r, trip: String(first(m, ['trip_id']) || ''), customer: String(first(m, ['account_name', 'customer_name', 'party_name', 'ship_to_customer']) || ''),
                account: String(first(m, ['account_number', 'customer_number']) || ''), type: String(first(m, ['order_type', 'transaction_type']) || '') };
        });
        return oi;
    }
    function tripOf(id) { for (var i = 0; i < st.trips.length; i++) if (st.trips[i].id === String(id)) return st.trips[i]; return null; }
    function reset(c) {
        st.key = c.key; st.pod = c.pod; st.trips = c.trips; st.from = c.from; st.to = c.to;
        st.linesBusy = false; st.shipBusy = false;     // a read still going for the old trips drops its answers (it checks the key)
        st.lines = null; st.linesErr = []; st.linesAt = ''; st.linesDone = 0;
        st.shipBy = {}; st.shipErr = {}; st.shipAt = ''; st.shipDone = 0; st.shipOf = 0;
        st.sel = {}; st.status = ''; st.itemFilter = ''; oiSrc = null;
    }

    // ─── order lines (every trip) ──────────────────────────────────────────────
    function lineOf(t, l) {
        var m = lower(l);
        return {
            trip_id: t.id, trip_date: t.iso || t.date, lorry: t.lorry,
            order: String(first(m, ['source_order_number', 'order_number']) || '').trim(),
            line: String(first(m, ['line_number', 'display_line_number']) || ''),
            item: String(first(m, ['product_number', 'item_number', 'inventory_item_number', 'item']) || ''),
            description: String(first(m, ['product_description', 'item_description', 'description']) || ''),
            qty: num(first(m, ['ordered_quantity', 'ordered_qty', 'quantity', 'requested_quantity', 'qty'])),
            uom: String(first(m, ['order_uom', 'ordered_uom', 'uom_code', 'uom', 'unit_of_measure']) || ''),
            status: String(first(m, ['line_status', 'status', 'fulfill_line_status']) || ''),
            fid: String(first(m, ['fulfill_line_id', 'fulfillment_line_id']) || ''),
            ship_date: String(first(m, ['schedule_ship_date', 'scheduled_ship_date', 'request_ship_date']) || ''),
            warehouse: String(first(m, ['organization_code', 'warehouse', 'ship_from_org', 'inventory_org']) || ''),
            customer: String(first(m, ['customer_name', 'account_name', 'party_name']) || ''),
            raw: l
        };
    }
    function lineOfLive(t, l) { var r = lineOf(t, l); r.qty_live = cancelled(r.status) ? 0 : (r.qty || 0); return r; }
    function lineSort(a, b) {
        var ta = parseFloat(a.trip_id) || 0, tb = parseFloat(b.trip_id) || 0; if (ta !== tb) return ta - tb;
        if (a.order !== b.order) return a.order < b.order ? -1 : 1;
        var pa = a.line.split('.').map(Number), pb = b.line.split('.').map(Number);
        return ((pa[0] || 0) - (pb[0] || 0)) || ((pa[1] || 0) - (pb[1] || 0));
    }
    var linesP = null;
    function loadLines(force) {
        if (st.linesBusy) return linesP;
        if (st.lines && !force) return Promise.resolve();
        if (!st.trips.length) return Promise.resolve();
        if (!hosted()) { st.linesErr = ['Open this inside the Gray\'s WMS app.']; st.lines = []; paint(true); return Promise.resolve(); }
        var key = st.key, trips = st.trips.slice(), got = [];
        st.linesBusy = true; st.stop = false; st.linesErr = []; st.linesDone = 0; if (force || !st.lines) st.lines = [];
        trips.forEach(function (t) { delete t.n; delete t.err; });
        paint(true);
        linesP = pool(trips, 3, function (t) {
            if (st.stop || st.key !== key) return;
            return host({ action: 'executeGet', fullUrl: TM + '/trip/orders/getsalesorderlinesbytrip/' + enc(t.id) + '?P_INSTANCE_NAME=' + enc(st.pod) }, 120000).then(function (r) {
                var rows = items(r); t.n = rows.length; t.rawLines = rows;
                rows.forEach(function (l) { got.push(lineOfLive(t, l)); });
            }, function (e) { t.err = String(e && e.message || e); st.linesErr.push('trip ' + t.id + ': ' + t.err); }).then(function () {
                st.linesDone++;
                if (st.key === key) { st.lines = got.slice().sort(lineSort); paintSoon(); }
            });
        }).then(function () {
            if (st.key !== key) return;
            st.lines = got.sort(lineSort); st.linesAt = now(); st.linesBusy = false;
            if (st.stop) st.linesErr.push('stopped — ' + (trips.length - st.linesDone) + ' trip(s) not read');
            st.stop = false;
            keep(trips);
            paint(true); paintBadge();
        }, function (e) { st.linesBusy = false; st.linesErr.push(String(e && e.message || e)); paint(true); });
        return linesP;
    }
    /** The lines also go to the MRA Interface's DuckDB copy (w2_mri_lines), per trip date, so the toolbar search finds the items. */
    function keep(trips) {
        var mi = window.MraInterface; if (!mi || typeof mi.keepLines !== 'function') return;
        var byDate = {};
        trips.forEach(function (t) { if (t.iso && Array.isArray(t.rawLines)) (byDate[t.iso] = byDate[t.iso] || []).push({ trip_id: t.id, lines: t.rawLines }); });
        Object.keys(byDate).forEach(function (d) { try { Promise.resolve(mi.keepLines(st.pod, d, byDate[d])).catch(function () {}); } catch (e) { /* best effort */ } });
    }

    // ─── shipment lines (Fusion, every sales order of the trips) ───────────────
    /** The sales orders of the trips (ticked ones, else all): from the order lines and All Trip Details; store / van transfers have no Fusion lines. */
    function shipOrders(onlySel) {
        var want = selTrips(onlySel), set = {}, out = [], info = orderInfo();
        var add = function (o, trip, type) { o = String(o || '').trim(); if (!o || set[o] || !want[trip] || isStore(o, type)) return; set[o] = 1; out.push({ order: o, trip: trip }); };
        (st.lines || []).forEach(function (l) { add(l.order, l.trip_id, info[l.order] && info[l.order].type); });
        Object.keys(info).forEach(function (o) { add(o, info[o].trip, info[o].type); });
        return out;
    }
    function selTrips(onlySel) {
        var any = Object.keys(st.sel).length > 0, w = {};
        st.trips.forEach(function (t) { if (!onlySel || !any || st.sel[t.id]) w[t.id] = 1; });
        return w;
    }
    function shipOf(o, x) {
        var t = tripOf(o.trip) || {};
        return {
            trip_id: o.trip, lorry: t.lorry || '', order: o.order,
            shipment: String(x.Shipment || ''), ship_line: String(x.ShipmentLine || ''), order_line: String(x.OrderLine || ''),
            src_line: String(x.SourceOrderLine || ''), fline: String(x.SourceOrderFulfillmentLine || ''), fid: String(x.SourceOrderFulfillmentLineId || ''),
            item: String(x.Item || ''), description: String(x.ItemDescription || ''),
            req: num(x.RequestedQuantity), staged: num(x.StagedQuantity), shipped: num(x.ShippedQuantity), uom: String(x.RequestedQuantityUOM || x.RequestedQuantityUnitOfMeasure || ''),
            sub: String(x.SubinventoryName || x.Subinventory || ''), status: String(x.LineStatus || ''), status_code: String(x.LineStatusCode || ''),
            customer: String(x.ShipToCustomer || x.ShipToPartyName || ''), wave: String(x.PickWave || ''), raw: x
        };
    }
    var shipP = null;
    function loadShip(force) {
        if (st.shipBusy) return shipP;
        var go = function () {
            var list = shipOrders(true).filter(function (o) { return force || !st.shipBy[o.order]; });
            if (!list.length) { paint(true); return Promise.resolve(); }
            var key = st.key, base = FUSION[st.pod] || FUSION.PROD;
            st.shipBusy = true; st.stop = false; st.shipDone = 0; st.shipOf = list.length;
            list.forEach(function (o) { delete st.shipErr[o.order]; });
            paint(true);
            shipP = pool(list, 6, function (o) {
                if (st.stop || st.key !== key) return;
                return host({ action: 'executeOracleFusionGet', fullUrl: base + '/fscmRestApi/resources/11.13.18.05/shipmentLines?q=Order=' + enc(o.order) + '&limit=500', instance: st.pod }, 120000).then(function (r) {
                    if (r && typeof r === 'object' && !Array.isArray(r) && !r.items && (r.status >= 400 || r.title || r.error)) throw new Error(r.title || r.error || ('HTTP ' + r.status));
                    st.shipBy[o.order] = items(r).map(function (x) { return shipOf(o, x); });
                }, function (e) { st.shipErr[o.order] = String(e && e.message || e); }).then(function () { st.shipDone++; if (st.key === key) paintSoon(); });
            }).then(function () {
                if (st.key !== key) return;
                st.shipBusy = false; st.shipAt = now();
                if (st.stop) note('Shipment lines: stopped after ' + st.shipDone + ' of ' + st.shipOf + ' orders.', 'info');
                st.stop = false;
                paint(true);
            }, function () { st.shipBusy = false; paint(true); });
            return shipP;
        };
        // the orders come from the order lines: read those first when they are not there yet
        return (st.lines ? Promise.resolve() : loadLines()).then(go);
    }
    function shipRows() { var out = []; Object.keys(st.shipBy).forEach(function (o) { out.push.apply(out, st.shipBy[o]); }); return out.sort(function (a, b) { return lineSort({ trip_id: a.trip_id, order: a.order, line: a.order_line }, { trip_id: b.trip_id, order: b.order, line: b.order_line }); }); }

    // ─── by item: the day's pick list ──────────────────────────────────────────
    function byItem(lines, ship) {
        var map = {}, keyOf = function (it) { return String(it || '(no item)').toUpperCase(); };
        lines.forEach(function (l) {
            var k = keyOf(l.item), r = map[k] || (map[k] = { item: l.item || '(no item)', description: '', uom: '', qty: 0, cancelled_qty: 0, lines: 0, cancelled: 0, orders: {}, trips: {}, statuses: {}, req: null, staged: null, shipped: null });
            if (!r.description && l.description) r.description = l.description;
            if (!r.uom && l.uom) r.uom = l.uom;
            r.lines++; r.orders[l.order] = 1;
            r.statuses[l.status || '—'] = (r.statuses[l.status || '—'] || 0) + 1;
            if (cancelled(l.status)) { r.cancelled++; r.cancelled_qty += l.qty || 0; return; }
            r.qty += l.qty || 0; r.trips[l.trip_id] = (r.trips[l.trip_id] || 0) + (l.qty || 0);
        });
        ship.forEach(function (s) {
            var k = keyOf(s.item), r = map[k] || (map[k] = { item: s.item, description: s.description, uom: s.uom, qty: 0, cancelled_qty: 0, lines: 0, cancelled: 0, orders: {}, trips: {}, statuses: {}, req: null, staged: null, shipped: null });
            if (cancelled(s.status)) return;
            r.req = (r.req || 0) + (s.req || 0); r.staged = (r.staged || 0) + (s.staged || 0); r.shipped = (r.shipped || 0) + (s.shipped || 0);
        });
        return Object.keys(map).map(function (k) {
            var r = map[k], tids = Object.keys(r.trips).sort(function (a, b) { return (parseFloat(a) || 0) - (parseFloat(b) || 0); });
            return {
                item: r.item, description: r.description, uom: r.uom, qty: r.qty, cancelled_qty: r.cancelled_qty, lines: r.lines, cancelled: r.cancelled,
                orders: Object.keys(r.orders).length, trips: tids.length,
                per_trip: tids.map(function (t) { return t + ': ' + fmt(r.trips[t]); }).join(' · '),
                statuses: Object.keys(r.statuses).sort(function (a, b) { return r.statuses[b] - r.statuses[a]; }).map(function (s) { return s + ' ' + r.statuses[s]; }).join(' · '),
                req: r.req, staged: r.staged, shipped: r.shipped, left: r.req == null ? null : Math.max(0, r.qty - (r.shipped || 0))
            };
        }).sort(function (a, b) { return b.qty - a.qty || (a.item < b.item ? -1 : 1); });
    }

    // ─── what each view shows ──────────────────────────────────────────────────
    function enrich(list) {
        var info = orderInfo();
        list.forEach(function (l) { var i = info[l.order]; if (i) { if (!l.customer) l.customer = i.customer; if (!l.account) l.account = i.account; if (!l.order_type) l.order_type = i.type; } });
        return list;
    }
    function inTrips(list) { var w = selTrips(true); return list.filter(function (r) { return w[r.trip_id]; }); }
    function byStatus(list) { return st.status ? list.filter(function (r) { return (r.status || '—') === st.status; }) : list; }
    function viewRows() {
        if (st.view === 'lines') return byStatus(inTrips(enrich(st.lines || [])));
        if (st.view === 'ship') return byStatus(inTrips(enrich(shipRows())));
        return byItem(inTrips(st.lines || []), inTrips(shipRows()));
    }
    function statusCounts() {
        var src = st.view === 'ship' ? inTrips(shipRows()) : inTrips(st.lines || []), c = {};
        src.forEach(function (r) { var s = r.status || '—'; c[s] = (c[s] || 0) + 1; });
        return c;
    }
    function statusColor(s) {
        var u = String(s || '').toUpperCase();
        return /CANCEL/.test(u) ? 'red' : /BACKORDER/.test(u) ? 'amber' : /SCHEDULED|MANUAL/.test(u) ? 'amber' : /SHIPPED|CLOSED|INTERFAC|BILL|CONFIRMED/.test(u) ? 'green' : /STAGED|RELEASED|AWAITING|PICK/.test(u) ? 'blue' : 'grey';
    }
    function pill(s) { return s ? '<span class="ti-s ' + statusColor(s) + '">' + esc(s) + '</span>' : ''; }

    // ─── the page ──────────────────────────────────────────────────────────────
    function root() { return document.getElementById(ROOT); }
    function shell() {
        var r = root(); if (!r) return null;
        if (r.dataset.ready) return r;
        r.dataset.ready = '1';
        r.innerHTML = '<div class="ti"><div id="ti-head"></div><div id="ti-trips" class="ti-trips"></div><div id="ti-kpis" class="ti-kpis"></div>' +
            '<div id="ti-bar" class="ti-bar"></div><div id="ti-msg"></div><div id="ti-grid" class="ti-grid"></div></div>';
        r.addEventListener('click', onClick);
        return r;
    }
    function onClick(e) {
        var a = e.target.closest ? e.target.closest('[data-ti]') : null; if (!a) return;
        var what = a.getAttribute('data-ti'), v = a.getAttribute('data-v') || '';
        e.preventDefault();
        if (what === 'view') TI.view(v);
        else if (what === 'refresh') TI.refresh();
        else if (what === 'stop') TI.stop();
        else if (what === 'trip-all') { st.sel = {}; paint(true); }
        else if (what === 'trip-chip') { if (st.sel[v]) delete st.sel[v]; else st.sel[v] = 1; paint(true); }
        else if (what === 'status') { st.status = st.status === v ? '' : v; paint(true); }
        else if (what === 'open-trip') TI.trip(v);
        else if (what === 'order') TI.order(v, a.getAttribute('data-trip') || '');
        else if (what === 'item') TI.item(v);
        else if (what === 'item-clear') { st.itemFilter = ''; paint(true); }
        else if (what === 'ship-load') loadShip(false);
        else if (what === 'ship-actions') TI.shipActions(v);
        else if (what === 'fetch') { var b = document.getElementById('fetch-trips-btn'); if (b) b.click(); }
        else if (what === 'excel') excel();
    }
    function headHtml() {
        var dates = {}; st.trips.forEach(function (t) { if (t.iso) dates[t.iso] = 1; });
        var dl = Object.keys(dates).sort(), when = dl.length === 1 ? dayText(dl[0]) : dl.length ? dayText(dl[0]) + ' → ' + dayText(dl[dl.length - 1]) : (st.from ? st.from + (st.to && st.to !== st.from ? ' → ' + st.to : '') : '');
        var lines = st.lines || [], ship = shipRows();
        var count = { lines: lines.length, items: byItem(lines, []).length, ship: ship.length };
        var busy = st.linesBusy || st.shipBusy;
        var prog = st.linesBusy ? { d: st.linesDone, n: st.trips.length, t: 'reading the order lines · trip ' + Math.min(st.linesDone + 1, st.trips.length) + ' of ' + st.trips.length }
            : st.shipBusy ? { d: st.shipDone, n: st.shipOf, t: 'reading the Fusion shipment lines · order ' + Math.min(st.shipDone + 1, st.shipOf) + ' of ' + st.shipOf } : null;
        var at = st.view === 'ship' ? st.shipAt : st.linesAt;
        return '<div class="ti-head"><div class="ti-title"><i class="fas fa-boxes"></i> Trip Items' +
            '<span class="ti-sub">' + esc(when) + ' · <b>' + esc(st.pod) + '</b> · ' + st.trips.length + ' trip' + (st.trips.length === 1 ? '' : 's') + '</span></div>' +
            '<div class="ti-seg">' + VIEWS.map(function (v) {
                var n = v.id === 'ship' && !ship.length && !st.shipBusy ? '' : count[v.id];
                return '<button data-ti="view" data-v="' + v.id + '" class="' + (st.view === v.id ? 'on' : '') + '"><i class="fas ' + v.icon + '"></i> ' + v.label + (n === '' ? '' : ' <span class="n">' + n + '</span>') + '</button>';
            }).join('') + '</div><span class="ti-grow"></span>' +
            (prog ? '<span class="ti-prog" title="' + esc(prog.t) + '"><i class="fas fa-spinner fa-spin"></i> ' + esc(prog.t) + '<span class="ti-pbar"><span style="width:' + (prog.n ? Math.round(prog.d / prog.n * 100) : 0) + '%"></span></span></span>' : at ? '<span class="ti-when">read ' + esc(ago(at)) + '</span>' : '') +
            (busy ? '<button class="ti-btn light" data-ti="stop"><i class="fas fa-stop"></i> Stop</button>' : '') +
            '<button class="ti-btn light" data-ti="refresh" ' + (busy ? 'disabled' : '') + ' title="Read ' + (st.view === 'ship' ? 'the Fusion shipment lines' : 'the order lines') + ' again"><i class="fas fa-sync-alt"></i> Refresh</button>' +
            '<button class="ti-btn light" data-ti="excel" title="The grid as it is on screen (filters, grouping) to Excel"><i class="fas fa-file-excel"></i> Excel</button></div>';
    }
    function tripsHtml() {
        var any = Object.keys(st.sel).length > 0, ship = {};
        shipRows().forEach(function (s) { ship[s.trip_id] = (ship[s.trip_id] || 0) + 1; });
        return '<span class="ti-lbl">Trips</span><button class="ti-chip' + (any ? '' : ' on') + '" data-ti="trip-all">All ' + st.trips.length + '</button>' +
            st.trips.map(function (t) {
                var n = st.view === 'ship' ? ship[t.id] : t.n, err = t.err ? ' err' : '';
                return '<button class="ti-chip' + (st.sel[t.id] ? ' on' : '') + err + '" data-ti="trip-chip" data-v="' + esc(t.id) + '" title="Trip ' + esc(t.id) + (t.lorry ? ' · ' + esc(t.lorry) : '') + (t.bay ? ' · bay ' + esc(t.bay) : '') + (t.err ? ' · could not be read: ' + esc(t.err) : '') + ' — click to show only the ticked trips">' +
                    '<b>' + esc(t.id) + '</b>' + (t.lorry ? ' <span class="ti-dim">' + esc(t.lorry) + '</span>' : '') + (n != null ? ' <span class="n">' + n + '</span>' : t.err ? ' <i class="fas fa-exclamation-triangle"></i>' : '') + '</button>';
            }).join('');
    }
    function kpi(label, value, sub, cls) { return '<div class="ti-kpi ' + (cls || '') + '"><span class="l">' + esc(label) + '</span><span class="v">' + value + '</span>' + (sub ? '<span class="s">' + sub + '</span>' : '') + '</div>'; }
    function kpisHtml() {
        var lines = inTrips(st.lines || []), ship = inTrips(shipRows());
        var live = lines.filter(function (l) { return !cancelled(l.status); }), orders = {}, itemsSet = {};
        lines.forEach(function (l) { orders[l.order] = 1; itemsSet[String(l.item).toUpperCase()] = 1; });
        var qty = live.reduce(function (a, l) { return a + (l.qty || 0); }, 0), cn = lines.length - live.length;
        if (st.view === 'ship') {
            var sl = ship.filter(function (s) { return !cancelled(s.status); }), shipments = {}, req = 0, stg = 0, shp = 0, back = 0;
            ship.forEach(function (s) { if (s.shipment) shipments[s.shipment] = 1; });
            sl.forEach(function (s) { req += s.req || 0; stg += s.staged || 0; shp += s.shipped || 0; if (/backorder/i.test(s.status)) back++; });
            var errs = Object.keys(st.shipErr).length;
            return kpi('Shipment lines', fmt(ship.length), Object.keys(shipments).length + ' shipments') + kpi('Orders read', fmt(Object.keys(st.shipBy).length) + ' / ' + fmt(shipOrders(true).length), errs ? '<span class="red">' + errs + ' could not be read</span>' : 'sales orders of the trips') +
                kpi('Requested', fmt(req)) + kpi('Staged', fmt(stg), req ? Math.round(stg / req * 100) + ' %' : '', 'blue') + kpi('Shipped', fmt(shp), req ? Math.round(shp / req * 100) + ' %' : '', 'green') +
                kpi('Backordered', fmt(back), 'lines', back ? 'amber' : '') + kpi('Cancelled', fmt(ship.length - sl.length), 'lines', ship.length - sl.length ? 'red' : '');
        }
        return kpi('Lines', fmt(lines.length), fmt(Object.keys(orders).length) + ' orders') + kpi('Items', fmt(Object.keys(itemsSet).length), 'different items') +
            kpi('Quantity', fmt(qty), 'ordered, not cancelled') + kpi('Cancelled', fmt(cn), 'lines', cn ? 'red' : '') +
            kpi('Trips read', fmt(st.trips.filter(function (t) { return t.n != null; }).length) + ' / ' + st.trips.length, st.linesErr.length ? '<span class="red">' + st.linesErr.length + ' error' + (st.linesErr.length === 1 ? '' : 's') + '</span>' : '');
    }
    function barHtml() {
        var h = '';
        if (st.view !== 'items') {
            var c = statusCounts(), keys = Object.keys(c).sort(function (a, b) { return c[b] - c[a]; });
            if (keys.length) h += '<span class="ti-lbl">Status</span>' + keys.map(function (s) { return '<button class="ti-chip ' + statusColor(s) + (st.status === s ? ' on' : '') + '" data-ti="status" data-v="' + esc(s) + '">' + esc(s) + ' <span class="n">' + c[s] + '</span></button>'; }).join('');
        }
        if (st.itemFilter && st.view === 'lines') h += '<span class="ti-filter">Item <b>' + esc(st.itemFilter) + '</b> <a data-ti="item-clear" title="Show every item">✕</a></span>';
        if (st.view === 'ship') {
            var one = Object.keys(st.sel).length === 1 ? Object.keys(st.sel)[0] : '';
            h += '<span class="ti-grow"></span>' + (one ? '<button class="ti-btn" data-ti="ship-actions" data-v="' + esc(one) + '" title="Open All Shipment Lines of this trip — cancel lines, update the actual ship date"><i class="fas fa-truck"></i> All Shipment Lines · trip ' + esc(one) + '</button>'
                : '<span class="ti-hint">Tick one trip to cancel its lines or update its actual ship date</span>');
        }
        if (st.view === 'items') h += '<span class="ti-hint">Click an item to see its lines · ' + (shipRows().length ? 'staged / shipped from the Fusion shipment lines read' : 'open <b>Shipment lines</b> once to add the staged / shipped quantities') + '</span>';
        return h;
    }
    function msgHtml() {
        var errs = st.view === 'ship' ? Object.keys(st.shipErr).map(function (o) { return o + ': ' + st.shipErr[o]; }) : st.linesErr;
        if (!errs.length) return '';
        return '<div class="ti-err"><i class="fas fa-exclamation-triangle"></i> ' + errs.length + ' could not be read — ' + esc(errs.slice(0, 3).join(' · ')) + (errs.length > 3 ? ' … <span title="' + esc(errs.join('\n')) + '">(' + (errs.length - 3) + ' more)</span>' : '') + '</div>';
    }
    function emptyHtml() {
        if (!st.trips.length) return '<div class="ti-empty"><i class="fas fa-calendar-day"></i><div><b>No trips loaded</b></div><div>Pick the date above and press <b>Fetch Trips</b> — every line of those trips shows here.</div><button class="ti-btn" data-ti="fetch"><i class="fas fa-sync-alt"></i> Fetch Trips</button></div>';
        if (!hosted()) return '<div class="ti-empty"><i class="fas fa-plug"></i><div>Open this inside the Gray\'s WMS app.</div></div>';
        return '';
    }

    var paintT = null, lastGrid = 0;
    function paintSoon() {
        if (paintT) return;
        paintT = setTimeout(function () { paintT = null; var full = Date.now() - lastGrid > 2000; paint(full); }, 250);
    }
    function paint(full) {
        var r = shell(); if (!r) return;
        var set = function (id, html) { var el = document.getElementById(id); if (el) el.innerHTML = html; };
        set('ti-head', headHtml());
        set('ti-trips', st.trips.length ? tripsHtml() : '');
        set('ti-kpis', st.trips.length ? kpisHtml() : '');
        set('ti-bar', st.trips.length ? barHtml() : '');
        set('ti-msg', msgHtml());
        if (full) { lastGrid = Date.now(); paintGrid(); }
        paintBadge();
    }
    function paintBadge() {
        var b = document.querySelector('.tab-item[data-tab="' + TAB + '"] .ti-count'); if (!b) return;
        var n = st.lines ? st.lines.length : 0;
        b.style.display = n ? '' : 'none'; b.textContent = n > 9999 ? Math.round(n / 1000) + 'k' : String(n);
    }

    // ─── the grid (DevExtreme like All Trip Details; a plain table when it is not loaded) ───
    function linkCell(kind, v, trip) { return v ? '<a class="ti-lnk" data-ti="' + kind + '" data-v="' + esc(v) + '"' + (trip ? ' data-trip="' + esc(trip) + '"' : '') + '>' + esc(v) + '</a>' : ''; }
    function tpl(fn) { return function (container, o) { var html = fn(o.value, o.data || {}); if (window.jQuery) window.jQuery(container).html(html); else container.innerHTML = html; }; }
    function columns(view) {
        var n = function (f, cap, w) { return { dataField: f, caption: cap, dataType: 'number', alignment: 'right', width: w, customizeText: function (c) { return c.value == null ? '' : fmt(c.value); } }; };
        var trip = { dataField: 'trip_id', caption: 'Trip', width: 80, cellTemplate: tpl(function (v) { return linkCell('open-trip', v); }) };
        var order = { dataField: 'order', caption: 'Order', width: 130, cellTemplate: tpl(function (v, d) { return linkCell('order', v, d.trip_id); }) };
        var status = { dataField: 'status', caption: 'Status', width: 150, cellTemplate: tpl(function (v) { return pill(v); }) };
        if (view === 'lines') return [trip, { dataField: 'lorry', caption: 'Lorry', width: 100 }, order, { dataField: 'customer', caption: 'Customer', width: 200 },
            { dataField: 'line', caption: 'Line', width: 60 }, { dataField: 'item', caption: 'Item', width: 120, cellTemplate: tpl(function (v) { return linkCell('item', v); }) },
            { dataField: 'description', caption: 'Description', width: 260 }, n('qty', 'Qty', 80), { dataField: 'uom', caption: 'UOM', width: 60 }, status,
            { dataField: 'warehouse', caption: 'Warehouse', width: 90 }, { dataField: 'ship_date', caption: 'Ship date', width: 110 },
            { dataField: 'fid', caption: 'Fulfill line id', width: 140, visible: false }, { dataField: 'account', caption: 'Account', width: 110, visible: false },
            { dataField: 'order_type', caption: 'Order type', width: 130, visible: false }, { dataField: 'trip_date', caption: 'Trip date', width: 100, visible: false },
            { dataField: 'qty_live', caption: 'Qty not cancelled', dataType: 'number', visible: false, showInColumnChooser: false }];
        if (view === 'ship') return [trip, { dataField: 'lorry', caption: 'Lorry', width: 100, visible: false }, { dataField: 'shipment', caption: 'Shipment', width: 100 },
            { dataField: 'ship_line', caption: 'Shipment line', width: 100 }, order, { dataField: 'order_line', caption: 'Order line', width: 80 },
            { dataField: 'item', caption: 'Item', width: 120, cellTemplate: tpl(function (v) { return linkCell('item', v); }) }, { dataField: 'description', caption: 'Description', width: 240 },
            n('req', 'Req qty', 80), n('staged', 'Staged', 80), n('shipped', 'Shipped', 80), { dataField: 'uom', caption: 'UOM', width: 60 }, { dataField: 'sub', caption: 'Subinventory', width: 110 },
            status, { dataField: 'customer', caption: 'Ship to customer', width: 200 }, { dataField: 'wave', caption: 'Pick wave', width: 140 },
            { dataField: 'src_line', caption: 'Src order line', width: 90, visible: false }, { dataField: 'fline', caption: 'Fulfillment line', width: 90, visible: false },
            { dataField: 'fid', caption: 'Fulfillment line id', width: 150, visible: false }];
        return [{ dataField: 'item', caption: 'Item', width: 130, cellTemplate: tpl(function (v) { return linkCell('item', v); }) }, { dataField: 'description', caption: 'Description', width: 280 },
            { dataField: 'uom', caption: 'UOM', width: 60 }, n('qty', 'Qty to pick', 100), n('lines', 'Lines', 70), n('orders', 'Orders', 70), n('trips', 'Trips', 60),
            { dataField: 'per_trip', caption: 'Qty per trip', width: 240 }, n('req', 'Req (Fusion)', 100), n('staged', 'Staged', 90), n('shipped', 'Shipped', 90), n('left', 'Left to ship', 100),
            n('cancelled', 'Cancelled lines', 110), n('cancelled_qty', 'Cancelled qty', 100), { dataField: 'statuses', caption: 'Statuses', width: 260 }];
    }
    /** Every other column the API sent, hidden — the column chooser offers them. */
    function rawColumns(rows, used) {
        var have = {}, out = []; used.forEach(function (c) { have[c.dataField] = 1; });
        var seen = {};
        rows.slice(0, 300).forEach(function (r) {
            if (!r.raw) return;
            Object.keys(r.raw).forEach(function (k) {
                if (seen[k] || (r.raw[k] && typeof r.raw[k] === 'object')) return; seen[k] = 1;
                out.push({ name: 'raw_' + k, caption: k.replace(/_/g, ' ').toLowerCase(), visible: false, width: 130, calculateCellValue: function (d) { return d.raw ? d.raw[k] : ''; } });
            });
        });
        return out;
    }
    function summary(view) {
        // the quantity totals leave cancelled lines out, like the Quantity tile
        if (view === 'lines') return { totalItems: [{ column: 'order', summaryType: 'count', displayFormat: '{0} lines' }, { column: 'qty_live', showInColumn: 'qty', summaryType: 'sum', displayFormat: '{0} not cancelled', valueFormat: '#,##0.###' }],
            groupItems: [{ column: 'order', summaryType: 'count', displayFormat: '{0} lines' }, { column: 'qty_live', showInColumn: 'qty', summaryType: 'sum', displayFormat: 'qty {0}', valueFormat: '#,##0.###', alignByColumn: true }] };
        if (view === 'ship') return { totalItems: [{ column: 'shipment', summaryType: 'count', displayFormat: '{0} lines' }].concat(['req', 'staged', 'shipped'].map(function (c) { return { column: c, summaryType: 'sum', displayFormat: '{0}', valueFormat: '#,##0.###' }; })),
            groupItems: [{ column: 'shipment', summaryType: 'count', displayFormat: '{0} lines' }].concat(['req', 'staged', 'shipped'].map(function (c) { return { column: c, summaryType: 'sum', displayFormat: '{0}', valueFormat: '#,##0.###', alignByColumn: true }; })) };
        return { totalItems: [{ column: 'item', summaryType: 'count', displayFormat: '{0} items' }].concat(['qty', 'lines', 'req', 'staged', 'shipped', 'left', 'cancelled'].map(function (c) { return { column: c, summaryType: 'sum', displayFormat: '{0}', valueFormat: '#,##0.###' }; })) };
    }
    function gridHeight(el) { var top = el.getBoundingClientRect().top; return Math.max(380, Math.round(window.innerHeight - Math.max(top, 120) - 24)); }
    function paintGrid() {
        var el = document.getElementById('ti-grid'); if (!el) return;
        var empty = emptyHtml();
        if (empty) { dropGrid(); el.innerHTML = empty; return; }
        if (st.view === 'ship' && !shipRows().length && !st.shipBusy) {
            dropGrid();
            var orders = shipOrders(true).length;
            el.innerHTML = '<div class="ti-empty"><i class="fas fa-truck"></i><div><b>Fusion shipment lines</b> of ' + (st.lines ? orders + ' sales order' + (orders === 1 ? '' : 's') : 'the sales orders') + ' on ' + (Object.keys(st.sel).length ? 'the ticked trips' : 'these trips') + '</div>' +
                '<div class="ti-dim">The same lines as <b>All Shipment Lines</b> on a trip — for every trip at once. Read 6 orders at a time; Stop keeps what was read.</div>' +
                '<button class="ti-btn" data-ti="ship-load"><i class="fas fa-download"></i> Read the shipment lines</button></div>';
            return;
        }
        if (st.view !== 'ship' && !st.lines) { dropGrid(); el.innerHTML = '<div class="ti-empty"><i class="fas fa-spinner fa-spin"></i><div>Reading the order lines…</div></div>'; return; }
        var rows = viewRows();
        if (!(window.jQuery && window.jQuery.fn && window.jQuery.fn.dxDataGrid)) { dropGrid(); el.innerHTML = plainTable(rows, columns(st.view)); return; }
        if (st.grid && st.gridView === st.view && document.body.contains(st.grid.element()[0] || st.grid.element())) {
            st.grid.option('dataSource', rows);    // same view: the user's filters, grouping and sort stay
            filterItem();
            return;
        }
        dropGrid();
        el.innerHTML = '<div id="ti-dx"></div>';
        var cols = columns(st.view), view = st.view;
        st.gridView = view;
        st.grid = window.jQuery('#ti-dx').dxDataGrid({
            dataSource: rows, columns: cols.concat(rawColumns(rows, cols)), showBorders: true, showColumnLines: true, rowAlternationEnabled: true, hoverStateEnabled: true,
            allowColumnResizing: true, columnResizingMode: 'widget', allowColumnReordering: true, columnAutoWidth: false, wordWrapEnabled: false,
            filterRow: { visible: true }, headerFilter: { visible: true }, searchPanel: { visible: true, width: 240, placeholder: 'Search every column…' },
            groupPanel: { visible: true, emptyPanelText: 'Drag a column header here to group — Trip, Order, Item, Status …' }, grouping: { autoExpandAll: true },
            columnChooser: { enabled: true, mode: 'select' }, sorting: { mode: 'multiple' },
            scrolling: { mode: 'virtual', rowRenderingMode: 'virtual' }, paging: { pageSize: 200 },
            height: gridHeight(el), summary: summary(view),
            noDataText: view === 'lines' ? 'No order lines on these trips' : view === 'ship' ? 'No shipment lines' : 'No items',
            export: { enabled: false }
        }).dxDataGrid('instance');
        filterItem();
    }
    function filterItem() {
        if (!st.grid || st.view !== 'lines') return;
        try { st.grid.columnOption('item', 'filterValue', st.itemFilter || undefined); } catch (e) { /* older grids */ }
    }
    function dropGrid() { if (st.grid) { try { st.grid.dispose(); } catch (e) { /* gone already */ } st.grid = null; st.gridView = ''; } }
    function plainTable(rows, cols) {
        cols = cols.filter(function (c) { return c.visible !== false; });
        return '<div class="ti-plain"><table><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c.caption) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            rows.slice(0, 1500).map(function (r) { return '<tr>' + cols.map(function (c) { var v = r[c.dataField]; return '<td>' + (c.dataField === 'status' ? pill(v) : c.dataType === 'number' ? fmt(v) : esc(v)) + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody></table>' + (rows.length > 1500 ? '<div class="ti-dim">first 1,500 of ' + rows.length + ' rows</div>' : '') + '</div>';
    }
    function excel() {
        if (!st.grid || !(window.DevExpress && DevExpress.excelExporter && window.ExcelJS)) { note('Excel needs the grid on screen.', 'warning'); return; }
        var wb = new ExcelJS.Workbook(), ws = wb.addWorksheet(VIEWS.filter(function (v) { return v.id === st.view; })[0].label);
        var dates = {}; st.trips.forEach(function (t) { if (t.iso) dates[t.iso] = 1; });
        var name = 'trip-items-' + st.view + '-' + st.pod + '-' + (Object.keys(dates).sort()[0] || 'trips') + '.xlsx';
        DevExpress.excelExporter.exportDataGrid({ component: st.grid, worksheet: ws, autoFilterEnabled: true }).then(function () { return wb.xlsx.writeBuffer(); }).then(function (buf) {
            if (!hosted()) { if (typeof saveAs === 'function') saveAs(new Blob([buf], { type: 'application/octet-stream' }), name); return; }
            var bytes = new Uint8Array(buf), bin = ''; for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            return host({ action: 'saveFileAs', fileName: name, base64: btoa(bin), filter: 'Excel workbook (*.xlsx)|*.xlsx|All files (*.*)|*.*', title: 'Save the trip items' }, 600000).then(function (d) {
                if (d && d.cancelled) return;
                if (d && d.ok) note('Saved ' + (d.path || name), 'success'); else note('Could not save: ' + ((d && d.error) || 'the host did not save it'), 'error');
            });
        }).catch(function (e) { note('Excel: ' + (e && e.message || e), 'error'); });
    }

    // ─── actions ───────────────────────────────────────────────────────────────
    function activate() {
        document.querySelectorAll('#trip-tab-header .tab-item').forEach(function (t) { t.classList.toggle('active', t.dataset.tab === TAB); });
        document.querySelectorAll('#trip-tab-content .tab-pane').forEach(function (p) { p.classList.toggle('active', p.id === PANE); });
    }
    function active() { var p = document.getElementById(PANE); return !!(p && p.classList.contains('active')); }
    var TI = window.WmsTripItems = {
        /** Open the tab: the trips Fetch Trips loaded; new trips (another date / instance / Fetch) are read afresh. */
        show: function () {
            activate(); shell();
            var c = context();
            if (c.key !== st.key) reset(c);
            paint(true);
            if (st.view === 'ship') { if (st.trips.length && !shipRows().length && !st.shipBusy) loadShip(false); }
            else if (st.trips.length && !st.lines && !st.linesBusy) loadLines(false);
        },
        refresh: function () {
            var c = context(); if (c.key !== st.key) { reset(c); paint(true); }
            if (st.view === 'ship') return loadShip(true);
            return loadLines(true);
        },
        view: function (v) {
            if (!VIEWS.some(function (x) { return x.id === v; })) return;
            st.view = v; ls(VIEW_KEY, v); st.status = '';
            paint(true);
            if (v === 'ship' && st.trips.length && !shipRows().length && !st.shipBusy) loadShip(false);
            if (v !== 'ship' && st.trips.length && !st.lines && !st.linesBusy) loadLines(false);
        },
        stop: function () { st.stop = true; paint(false); },
        trip: function (id) {
            var t = tripOf(id) || { id: String(id) };
            if (typeof window.openTripDetails !== 'function') { note('Trip details are not loaded — refresh the page.', 'error'); return; }
            try { window.openTripDetails(String(t.id), t.date || '', t.lorry || '', st.pod, t.bay || '', t.priority || ''); } catch (e) { note('Could not open trip ' + id + ': ' + (e && e.message || e), 'error'); }
        },
        /** The order's own WMS dialog (the All Trip Details row), else its trip. */
        order: function (o, trip) {
            var i = orderInfo()[String(o)];
            if (i && i.row && typeof window.editTripOrder === 'function') {
                try { window.currentTripInstance = st.pod; } catch (e) { /* read-only in some builds */ }
                try { window.editTripOrder(i.row); return; } catch (e) { note('Could not open order ' + o + ': ' + (e && e.message || e), 'error'); return; }
            }
            if (trip) TI.trip(trip); else note('Order ' + o + ' is not in All Trip Details — open its trip.', 'info');
        },
        /** An item of By item → its order lines. */
        item: function (it) { st.itemFilter = String(it || ''); st.status = ''; TI.view('lines'); },
        /** One trip's All Shipment Lines dialog (cancel lines, update the actual ship date) — it reads the trip's orders from tripOrdersStore. */
        shipActions: function (tripId) {
            tripId = String(tripId);
            if (typeof window.showAllShipmentLines !== 'function') { note('All Shipment Lines is not loaded.', 'error'); return; }
            window.tripOrdersStore = window.tripOrdersStore || {};
            var have = window.tripOrdersStore[tripId];
            if (!Array.isArray(have) || !have.length) {
                var info = orderInfo(), rows = [], seen = {};
                Object.keys(info).forEach(function (o) { if (info[o].trip === tripId) { rows.push(info[o].row); seen[o] = 1; } });
                (st.lines || []).forEach(function (l) { if (l.trip_id === tripId && l.order && !seen[l.order] && !isStore(l.order)) { seen[l.order] = 1; rows.push({ ORDER_NUMBER: l.order, TRIP_ID: tripId, INSTANCE_NAME: st.pod }); } });
                window.tripOrdersStore[tripId] = rows;
            }
            window.showAllShipmentLines(tripId, st.pod);
        },
        state: function () { return { key: st.key, pod: st.pod, trips: st.trips, lines: st.lines, ship: shipRows(), shipErr: st.shipErr, linesErr: st.linesErr, view: st.view, sel: st.sel, status: st.status, itemFilter: st.itemFilter, busy: st.linesBusy || st.shipBusy, rows: viewRows() }; }
    };

    // ─── wiring: the tab, a new Fetch Trips while the tab is open, window size ─────────────
    function wire() {
        var tab = document.querySelector('.tab-item[data-tab="' + TAB + '"]');
        if (tab && !tab.__ti) { tab.__ti = true; tab.addEventListener('click', function () { TI.show(); }); }
        var btn = document.getElementById('fetch-trips-btn');
        if (btn && !btn.__ti) {
            btn.__ti = true;
            btn.addEventListener('click', function () {
                // app.js empties currentFullData, reads the trips and the trip details, then enables the button again and shows
                // All Trips; pressed while Trip Items was on screen, Trip Items comes back with the new trips
                var before = window.currentFullData, was = active(), t0 = Date.now();
                var watch = setInterval(function () {
                    var done = window.currentFullData !== before && !btn.disabled;
                    if (done || Date.now() - t0 > 120000) {
                        clearInterval(watch);
                        if (done && (was || active())) TI.show();
                    }
                }, 500);
            });
        }
    }
    var rz = null;
    window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { var el = document.getElementById('ti-grid'); if (st.grid && el && active()) st.grid.option('height', gridHeight(el)); }, 200); });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(wire, 0); }); else setTimeout(wire, 0);
})();
