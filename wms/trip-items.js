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
// Every line carries its trip's date, lorry, loading bay and priority, the order's picker (All Trip Details, else
// wms_picker_assignment) and its ACTUAL SHIP DATE (APEX WMS_ACTUAL_SHIPDATE, the latest SUCCESS row per order).
// Actual ship date… (header) = the shared dialog of wms/ship-date.js for the ticked grid rows' orders, else every sales order
// of the trips chosen with the chips: each order's shipments read live, one ShipmentUpdate per shipment, results saved in
// WMS_ACTUAL_SHIPDATE — every trip of the date at once instead of All Shipment Lines trip by trip.
// Trip chips narrow every view to some trips, status chips to one status; the grids are DevExtreme (tick boxes, filter row,
// header filter, search, group by dragging a column, column chooser with every column the API sends, totals, Excel).
// DuckDB (the WMS 2.0 file, w2_ti_trips / _lines / _ship / _ship_read / _facts): everything read is kept on this PC, so the
// tab opens from DuckDB at once (trips read before = no APEX / Fusion call; only trips never read here are read live);
// Refresh reads APEX / Fusion again and overwrites the copy. Without DuckDB (an exe built before WMS 2.0) it reads live as before.
// The order lines also go to the MRA Interface's DuckDB copy (MraInterface.keepLines) so the toolbar search finds the items.
// window.WmsTripItems = {show, refresh, view, stop, trip, order, item, shipActions, shipDate, state}.
// ============================================================================
(function () {
    'use strict';
    var ORDS = 'https://g09254cbbf8e7af-graysprod.adb.eu-frankfurt-1.oraclecloudapps.com/ords/WKSP_GRAYSAPP';
    var TM = ORDS + '/TRIPMANAGEMENT', GW = ORDS + '/WAREHOUSEMANAGEMENT/ai';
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
    function user() { try { return localStorage.getItem('wms_user') || localStorage.getItem('username') || 'WMS'; } catch (e) { return 'WMS'; } }
    var lit = function (v) { return "'" + String(v == null ? '' : v).replace(/'/g, "''") + "'"; };
    /** One read-only query through the APEX gateway → rows with UPPER-case keys. */
    function gw(sql) {
        return host({ action: 'executePost', fullUrl: GW + '/executequery', body: JSON.stringify({ appUser: user(), sql: sql, maxRows: 5000 }) }).then(function (d) {
            if (!d || d.success === false) throw new Error((d && d.error) || 'APEX query failed');
            var cols = (d.columns || []).map(function (c) { return String(c.name || c).toUpperCase(); });
            return (d.rows || []).map(function (r) {
                if (!Array.isArray(r)) { var o = {}; Object.keys(r).forEach(function (k) { o[k.toUpperCase()] = r[k]; }); return o; }
                var x = {}; cols.forEach(function (c, i) { x[c] = r[i]; }); return x;
            });
        });
    }
    /** The WMS 2.0 DuckDB file (w2Status / w2Put / w2Queries) — this tab's own w2_ti_* tables; best effort. */
    var DB = {
        host: null, probing: null, io: Promise.resolve(),
        call: function (action, payload, ms, attempt) {
            return host(Object.assign({ action: action, appUser: user() }, payload || {}), ms || 120000).then(function (d) {
                var busy = d && d.ok === false && (d.busy || /another .*window|busy/i.test(String(d.error || '')));
                if (busy && (attempt || 0) < 3) return new Promise(function (r) { setTimeout(r, 1500 + 1500 * (attempt || 0)); }).then(function () { return DB.call(action, payload, ms, (attempt || 0) + 1); });
                return d;
            });
        },
        probe: function () {
            if (DB.probing) return DB.probing;
            if (!hosted()) { DB.host = false; DB.probing = Promise.resolve(false); return DB.probing; }
            DB.probing = DB.call('w2Status', {}, 15000).then(function (d) { DB.host = !!(d && d.ok !== false); return DB.host; }, function () { DB.host = false; return false; });
            return DB.probing;
        },
        on: function () { return DB.host === true; },
        rowsOf: function (d) { var cols = (d.columns || []).map(function (c) { return String(c).toLowerCase(); }); return (d.rows || []).map(function (r) { var o = {}; cols.forEach(function (c, i) { o[c] = r[i]; }); return o; }); },
        qs: function (list) { return DB.call('w2Queries', { queries: list }).then(function (d) { return ((d && d.results) || []).map(function (r) { return !r || r.error ? [] : DB.rowsOf(r); }); }); },
        put: function (table, scope, rows) {
            return DB.call('w2Put', { table: table, scope: scope, rows: rows || [], replaceAll: false, columns: COLS[table] || [] }, 300000)
                .then(function (d) { if (!d || d.ok === false) throw new Error((d && d.error) || 'save failed'); return d; });
        },
        /** Writes one after another, never two at once from this tab. */
        serial: function (fn) { if (!DB.on()) return Promise.resolve(); var p = DB.io.then(fn, fn); DB.io = p.catch(function (e) { console.warn('[Trip items] DuckDB write failed:', e && e.message || e); }); return p; }
    };
    var COLS = {
        w2_ti_trips: ['pod', 'trip_id', 'trip_date', 'lorry', 'bay', 'priority', 'lines_n', 'lines_err', 'lines_at'],
        w2_ti_lines: ['pod', 'trip_id', 'trip_date', 'order_number', 'line', 'item', 'status', 'seq', 'read_at', 'raw_json'],
        w2_ti_ship: ['pod', 'trip_id', 'order_number', 'shipment', 'item', 'status', 'seq', 'read_at', 'raw_json'],
        w2_ti_ship_read: ['pod', 'trip_id', 'order_number', 'n', 'err', 'read_at'],
        w2_ti_facts: ['pod', 'trip_id', 'order_number', 'picker', 'picker_at', 'asd', 'asd_shp', 'read_at']
    };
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
        facts: {}, factsBusy: false, factsAt: '', factsErr: '',
        src: '', dbAt: '', dbTried: false, dbLoading: false, shipSrc: '',
        grid: null, gridView: '', fetchRef: null, gridSel: []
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
                account: String(first(m, ['account_number', 'customer_number']) || ''), type: String(first(m, ['order_type', 'transaction_type']) || ''),
                picker: String(first(m, ['picker_name', 'picker', 'assigned_picker']) || ''), header_id: String(first(m, ['header_id', 'source_order_id', 'order_header_id']) || ''),
                order_date: String(first(m, ['order_date', 'ordered_date']) || '') };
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
        st.facts = {}; st.factsBusy = false; st.factsAt = ''; st.factsErr = ''; st.src = ''; st.dbAt = ''; st.dbTried = false; st.dbLoading = false; st.shipSrc = ''; st.gridSel = [];
    }

    // ─── order lines (every trip) ──────────────────────────────────────────────
    function lineOf(t, l) {
        var m = lower(l);
        return {
            trip_id: t.id, trip_date: t.iso || t.date, lorry: t.lorry, bay: t.bay || '', priority: t.priority || '',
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
            line_picker: String(first(m, ['picker_name', 'picker']) || ''),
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
    /** Reads the order lines of every trip (force) or of the trips not read yet (`only` = some trips; the others keep theirs). */
    function loadLines(force, only) {
        if (st.linesBusy) return linesP;
        if (st.lines && !force && !only) return Promise.resolve();
        if (!st.trips.length) return Promise.resolve();
        if (!hosted()) { st.linesErr = ['Open this inside the Gray\'s WMS app.']; st.lines = []; paint(true); return Promise.resolve(); }
        var key = st.key, trips = (only || st.trips).slice(), ids = {};
        trips.forEach(function (t) { ids[t.id] = 1; delete t.n; delete t.err; });
        var got = (st.lines || []).filter(function (l) { return !ids[l.trip_id]; });
        st.linesBusy = true; st.stop = false; st.linesDone = 0; st.linesOf = trips.length;
        st.linesErr = st.linesErr.filter(function (e) { return !trips.some(function (t) { return e.indexOf('trip ' + t.id + ':') === 0; }); });
        if (!st.lines) st.lines = got.slice();
        paint(true);
        linesP = pool(trips, 3, function (t) {
            if (st.stop || st.key !== key) return;
            return host({ action: 'executeGet', fullUrl: TM + '/trip/orders/getsalesorderlinesbytrip/' + enc(t.id) + '?P_INSTANCE_NAME=' + enc(st.pod) }, 120000).then(function (r) {
                var rows = items(r); t.n = rows.length; t.rawLines = rows; t.readAt = now();
                rows.forEach(function (l) { got.push(lineOfLive(t, l)); });
            }, function (e) { t.err = String(e && e.message || e); st.linesErr.push('trip ' + t.id + ': ' + t.err); }).then(function () {
                st.linesDone++;
                if (st.key === key) { st.lines = got.slice().sort(lineSort); paintSoon(); }
            });
        }).then(function () {
            if (st.key !== key) return;
            st.lines = got.sort(lineSort); st.linesAt = now(); st.linesBusy = false;
            if (!only || st.src !== 'duckdb') st.src = 'live';
            if (st.stop) st.linesErr.push('stopped — ' + (trips.length - st.linesDone) + ' trip(s) not read');
            st.stop = false;
            keep(trips);
            saveLines(trips);
            paint(true); paintBadge();
            var read = trips.filter(function (t) { return t.n != null; });
            return loadFacts(ordersOfTrips(read.map(function (t) { return t.id; })), true);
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
    /** The trips read just now → DuckDB w2_ti_trips + w2_ti_lines (scope pod + those trips). */
    function saveLines(trips) {
        var pod = st.pod, read = trips.filter(function (t) { return t.n != null; });
        if (!read.length) return;
        DB.serial(function () {
            var trows = read.map(function (t) { return { pod: pod, trip_id: t.id, trip_date: t.iso || t.date, lorry: t.lorry, bay: t.bay, priority: t.priority, lines_n: String(t.n), lines_err: '', lines_at: t.readAt || now() }; });
            var lrows = [], seq = 0;
            read.forEach(function (t) { (t.rawLines || []).forEach(function (l) { var x = lineOf(t, l); lrows.push({ pod: pod, trip_id: t.id, trip_date: t.iso || t.date, order_number: x.order, line: x.line, item: x.item, status: x.status, seq: String(seq++), read_at: t.readAt || now(), raw_json: JSON.stringify(l) }); }); });
            var scope = { pod: pod, trip_id: read.map(function (t) { return t.id; }) };
            return DB.put('w2_ti_trips', scope, trows).then(function () { return DB.put('w2_ti_lines', scope, lrows); });
        });
    }

    // ─── order facts: picker + actual ship date ───────────────────────────────────
    /** The sales orders of some trips (store / van transfers have no Fusion shipments and no ship date). */
    function ordersOfTrips(tripIds) {
        var want = {}; (tripIds || []).forEach(function (t) { want[t] = 1; });
        var set = {}, out = [], info = orderInfo();
        var add = function (o, trip) { o = String(o || '').trim(); if (!o || set[o] || !want[trip] || isStore(o, info[o] && info[o].type)) return; set[o] = 1; out.push({ order: o, trip: trip }); };
        (st.lines || []).forEach(function (l) { add(l.order, l.trip_id); });
        Object.keys(info).forEach(function (o) { add(o, info[o].trip); });
        return out;
    }
    /** Picker (All Trip Details, else the latest wms_picker_assignment row) and actual ship date (WMS_ACTUAL_SHIPDATE) per order. */
    var factsP = null;
    function loadFacts(list, force) {
        list = (list || []).filter(function (o) { return force || !st.facts[o.order]; });
        if (!list.length || !hosted()) return Promise.resolve();
        if (st.factsBusy) return factsP.then(function () { return loadFacts(list, force); });
        var key = st.key, pod = st.pod, at = now(), info = orderInfo(), orders = list.map(function (o) { return o.order; });
        st.factsBusy = true; st.factsErr = '';
        var pick = {}, asd = {}, chunks = [];
        for (var i = 0; i < orders.length; i += 300) chunks.push(orders.slice(i, i + 300));
        var pickers = Promise.all(chunks.map(function (c) {
            return gw("SELECT TRIM(source_order_number) AS o, MAX(picker_name) KEEP (DENSE_RANK LAST ORDER BY picker_assignment_date) AS p, TO_CHAR(MAX(picker_assignment_date), 'DD-MM-YYYY HH24:MI') AS d " +
                'FROM wms_picker_assignment WHERE TRIM(source_order_number) IN (' + c.map(lit).join(', ') + ') GROUP BY TRIM(source_order_number)')
                .then(function (rows) { rows.forEach(function (r) { pick[String(r.O).trim()] = { p: r.P || '', d: r.D || '' }; }); });
        })).catch(function (e) { st.factsErr = 'pickers: ' + (e && e.message || e); });
        var dates = (typeof window.wmsShipDates === 'function' ? window.wmsShipDates(orders, pod) : Promise.resolve({}))
            .then(function (m) { asd = m || {}; }, function (e) { st.factsErr = (st.factsErr ? st.factsErr + ' · ' : '') + 'actual ship dates: ' + (e && e.message || e); });
        factsP = Promise.all([pickers, dates]).then(function () {
            st.factsBusy = false;
            if (st.key !== key) return;
            var rows = [];
            list.forEach(function (o) {
                var i0 = info[o.order] || {}, p0 = pick[o.order] || {}, a0 = asd[o.order] || {};
                var f = st.facts[o.order] = { trip: o.trip, picker: i0.picker || p0.p || '', picker_at: p0.d || '', asd: a0.d || '', asd_shp: a0.shp || '', at: at };
                rows.push({ pod: pod, trip_id: o.trip, order_number: o.order, picker: f.picker, picker_at: f.picker_at, asd: f.asd, asd_shp: f.asd_shp, read_at: at });
            });
            st.factsAt = at;
            DB.serial(function () { return DB.put('w2_ti_facts', { pod: pod, order_number: orders }, rows); });
            paint(true);
        });
        return factsP;
    }
    /** The shared dialog finished: the dates it set + the shipment lines it read live go to the page and DuckDB. */
    function afterShipDate(res, rows) {
        var pod = st.pod, at = now(), facts = [], shipRowsOut = [], orders = [];
        rows.forEach(function (r) {
            var o = res.byOrder[r.order]; if (!o) return;
            var f = st.facts[r.order] || (st.facts[r.order] = { trip: r.trip_id, picker: (orderInfo()[r.order] || {}).picker || '' });
            if ((o.state === 'OK' || o.state === 'PART') && o.shown) { f.asd = o.shown; f.asd_shp = (o.shipments || []).join(', '); }
            f.at = at;
            facts.push({ pod: pod, trip_id: r.trip_id, order_number: r.order, picker: f.picker || '', picker_at: f.picker_at || '', asd: f.asd || '', asd_shp: f.asd_shp || '', read_at: at });
            var lines = res.lines && res.lines[r.order];
            if (Array.isArray(lines)) {
                orders.push(r.order);
                st.shipBy[r.order] = lines.map(function (x) { return shipOf({ order: r.order, trip: r.trip_id }, x); });
                delete st.shipErr[r.order];
                lines.forEach(function (x, i) { var s0 = shipOf({ order: r.order, trip: r.trip_id }, x); shipRowsOut.push({ pod: pod, trip_id: r.trip_id, order_number: r.order, shipment: s0.shipment, item: s0.item, status: s0.status, seq: String(i), read_at: at, raw_json: JSON.stringify(x) }); });
            }
        });
        DB.serial(function () {
            var p = facts.length ? DB.put('w2_ti_facts', { pod: pod, order_number: facts.map(function (f) { return f.order_number; }) }, facts) : Promise.resolve();
            if (!orders.length) return p;
            var reads = orders.map(function (o) { return { pod: pod, trip_id: (st.facts[o] || {}).trip || '', order_number: o, n: String((st.shipBy[o] || []).length), err: '', read_at: at }; });
            return p.then(function () { return DB.put('w2_ti_ship', { pod: pod, order_number: orders }, shipRowsOut); })
                .then(function () { return DB.put('w2_ti_ship_read', { pod: pod, order_number: orders }, reads); });
        });
        paint(true);
    }

    // ─── this PC's copy (DuckDB) ───────────────────────────────────────────────
    /** The trips, lines, shipment lines and order facts kept on this PC for these trips. Trips never read here stay unread. */
    function fromDuck() {
        var key = st.key, pod = st.pod, ids = st.trips.map(function (t) { return t.id; });
        if (!ids.length) return Promise.resolve();
        var w = ' WHERE pod = ' + lit(pod) + ' AND trip_id IN (' + ids.map(lit).join(', ') + ')';
        return DB.qs(['SELECT * FROM w2_ti_trips' + w, 'SELECT trip_id, raw_json FROM w2_ti_lines' + w + ' ORDER BY CAST(seq AS BIGINT)',
            'SELECT trip_id, order_number, raw_json FROM w2_ti_ship' + w + ' ORDER BY order_number, CAST(seq AS BIGINT)', 'SELECT * FROM w2_ti_ship_read' + w, 'SELECT * FROM w2_ti_facts' + w]).then(function (r) {
            if (st.key !== key) return;
            var kept = {}, oldest = '', lines = [];
            r[0].forEach(function (x) { kept[x.trip_id] = x; });
            st.trips.forEach(function (t) {
                var k = kept[t.id]; if (!k) return;
                t.n = +k.lines_n || 0; t.readAt = k.lines_at || ''; t.fromDb = true; t.rawLines = [];
                if (!oldest || (k.lines_at && k.lines_at < oldest)) oldest = k.lines_at || '';
            });
            r[1].forEach(function (x) {
                var t = tripOf(x.trip_id); if (!t || !kept[t.id]) return;
                var raw; try { raw = JSON.parse(x.raw_json || '{}'); } catch (e) { return; }
                lines.push(lineOfLive(t, raw)); t.rawLines.push(raw);
            });
            if (Object.keys(kept).length) { st.lines = lines.sort(lineSort); st.linesAt = oldest; st.src = 'duckdb'; st.dbAt = oldest; }
            var shipOld = '';
            r[3].forEach(function (x) { st.shipBy[x.order_number] = []; if (!shipOld || (x.read_at && x.read_at < shipOld)) shipOld = x.read_at || ''; });
            r[2].forEach(function (x) {
                var raw; try { raw = JSON.parse(x.raw_json || '{}'); } catch (e) { return; }
                (st.shipBy[x.order_number] = st.shipBy[x.order_number] || []).push(shipOf({ order: x.order_number, trip: x.trip_id }, raw));
            });
            if (r[3].length) { st.shipAt = shipOld; st.shipSrc = 'duckdb'; }
            r[4].forEach(function (x) { st.facts[x.order_number] = { trip: x.trip_id, picker: x.picker || '', picker_at: x.picker_at || '', asd: x.asd || '', asd_shp: x.asd_shp || '', at: x.read_at || '' }; });
            if (r[4].length) st.factsAt = r[4].map(function (x) { return x.read_at || ''; }).sort()[0];
        }).catch(function (e) { console.warn('[Trip items] DuckDB read failed:', e && e.message || e); });
    }
    /** First open of these trips: this PC's copy, then whatever it lacks (only that) is read live. */
    function start() {
        if (!st.trips.length) return;
        if (!st.dbTried) {
            var key = st.key;
            st.dbTried = true; st.dbLoading = true; paint(true);
            DB.probe().then(function (ok) { return ok ? fromDuck() : null; }).catch(function () {}).then(function () {
                if (st.key !== key) return;
                st.dbLoading = false; paint(true); paintBadge(); fill();
            });
            return;
        }
        fill();
    }
    /** Reads what is not on screen yet for the view: the trips' lines (only trips never read), the orders' shipment lines, the facts. */
    function fill() {
        if (!st.trips.length || st.dbLoading) return;
        if (st.view === 'ship') { if (!st.shipBusy) loadShip(false); }
        else if (!st.linesBusy) {
            var missing = st.trips.filter(function (t) { return t.n == null && !t.err; });
            if (!st.lines) loadLines(false); else if (missing.length) loadLines(false, missing);
        }
        if (st.lines && !st.linesBusy) {
            var need = ordersOfTrips(st.trips.filter(function (t) { return t.n != null; }).map(function (t) { return t.id; })).filter(function (o) { return !st.facts[o.order]; });
            if (need.length) loadFacts(need, false);
        }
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
            trip_id: o.trip, trip_date: t.iso || t.date || '', lorry: t.lorry || '', bay: t.bay || '', priority: t.priority || '', order: o.order,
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
            var key = st.key, base = FUSION[st.pod] || FUSION.PROD, pod = st.pod, raw = {}, at = now();
            st.shipBusy = true; st.stop = false; st.shipDone = 0; st.shipOf = list.length;
            list.forEach(function (o) { delete st.shipErr[o.order]; });
            paint(true);
            shipP = pool(list, 6, function (o) {
                if (st.stop || st.key !== key) return;
                return host({ action: 'executeOracleFusionGet', fullUrl: base + '/fscmRestApi/resources/11.13.18.05/shipmentLines?q=Order=' + enc(o.order) + '&limit=500', instance: st.pod }, 120000).then(function (r) {
                    if (r && typeof r === 'object' && !Array.isArray(r) && !r.items && (r.status >= 400 || r.title || r.error)) throw new Error(r.title || r.error || ('HTTP ' + r.status));
                    raw[o.order] = items(r);
                    st.shipBy[o.order] = raw[o.order].map(function (x) { return shipOf(o, x); });
                }, function (e) { st.shipErr[o.order] = String(e && e.message || e); }).then(function () { st.shipDone++; if (st.key === key) paintSoon(); });
            }).then(function () {
                if (st.key !== key) return;
                st.shipBusy = false; st.shipAt = now(); st.shipSrc = 'live';
                if (st.stop) note('Shipment lines: stopped after ' + st.shipDone + ' of ' + st.shipOf + ' orders.', 'info');
                st.stop = false;
                // → DuckDB: the lines of the orders read (an order with none is kept as read too)
                var done = list.filter(function (o) { return raw[o.order]; });
                if (done.length) DB.serial(function () {
                    var rows = [], reads = [];
                    done.forEach(function (o) {
                        reads.push({ pod: pod, trip_id: o.trip, order_number: o.order, n: String(raw[o.order].length), err: '', read_at: at });
                        raw[o.order].forEach(function (x, i) { var s0 = shipOf(o, x); rows.push({ pod: pod, trip_id: o.trip, order_number: o.order, shipment: s0.shipment, item: s0.item, status: s0.status, seq: String(i), read_at: at, raw_json: JSON.stringify(x) }); });
                    });
                    var scope = { pod: pod, order_number: done.map(function (o) { return o.order; }) };
                    return DB.put('w2_ti_ship', scope, rows).then(function () { return DB.put('w2_ti_ship_read', scope, reads); });
                });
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
        list.forEach(function (l) {
            var i = info[l.order]; if (i) { if (!l.customer) l.customer = i.customer; if (!l.account) l.account = i.account; if (!l.order_type) l.order_type = i.type; }
            var f = st.facts[l.order];
            l.picker = (f && f.picker) || (i && i.picker) || l.line_picker || '';
            l.picker_at = (f && f.picker_at) || '';
            l.asd = (f && f.asd) || ''; l.asd_shp = (f && f.asd_shp) || '';
        });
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
        else if (what === 'ship-date') TI.shipDate();
        else if (what === 'clear-sel') { if (st.grid) st.grid.clearSelection(); }
        else if (what === 'fetch') { var b = document.getElementById('fetch-trips-btn'); if (b) b.click(); }
        else if (what === 'excel') excel();
    }
    function headHtml() {
        var dates = {}; st.trips.forEach(function (t) { if (t.iso) dates[t.iso] = 1; });
        var dl = Object.keys(dates).sort(), when = dl.length === 1 ? dayText(dl[0]) : dl.length ? dayText(dl[0]) + ' → ' + dayText(dl[dl.length - 1]) : (st.from ? st.from + (st.to && st.to !== st.from ? ' → ' + st.to : '') : '');
        var lines = st.lines || [], ship = shipRows();
        var count = { lines: lines.length, items: byItem(lines, []).length, ship: ship.length };
        var busy = st.linesBusy || st.shipBusy;
        var lo = st.linesOf || st.trips.length;
        var prog = st.dbLoading ? { d: 0, n: 0, t: 'reading this PC\'s copy (DuckDB)…' }
            : st.linesBusy ? { d: st.linesDone, n: lo, t: 'reading the order lines · trip ' + Math.min(st.linesDone + 1, lo) + ' of ' + lo }
            : st.shipBusy ? { d: st.shipDone, n: st.shipOf, t: 'reading the Fusion shipment lines · order ' + Math.min(st.shipDone + 1, st.shipOf) + ' of ' + st.shipOf } : null;
        var at = st.view === 'ship' ? st.shipAt : st.linesAt, src = st.view === 'ship' ? st.shipSrc : st.src;
        var sd = sdOrders();
        return '<div class="ti-head"><div class="ti-title"><i class="fas fa-boxes"></i> Trip Items' +
            '<span class="ti-sub">' + esc(when) + ' · <b>' + esc(st.pod) + '</b> · ' + st.trips.length + ' trip' + (st.trips.length === 1 ? '' : 's') + '</span></div>' +
            '<div class="ti-seg">' + VIEWS.map(function (v) {
                var n = v.id === 'ship' && !ship.length && !st.shipBusy ? '' : count[v.id];
                return '<button data-ti="view" data-v="' + v.id + '" class="' + (st.view === v.id ? 'on' : '') + '"><i class="fas ' + v.icon + '"></i> ' + v.label + (n === '' ? '' : ' <span class="n">' + n + '</span>') + '</button>';
            }).join('') + '</div><span class="ti-grow"></span>' +
            (prog ? '<span class="ti-prog" title="' + esc(prog.t) + '"><i class="fas fa-spinner fa-spin"></i> ' + esc(prog.t) + '<span class="ti-pbar"><span style="width:' + (prog.n ? Math.round(prog.d / prog.n * 100) : 0) + '%"></span></span></span>'
                : at ? '<span class="ti-when' + (src === 'duckdb' ? ' db' : '') + '" title="' + (src === 'duckdb' ? 'Kept on this PC (DuckDB) — opened without asking APEX / Fusion. Refresh reads them again.' : 'Read live and kept on this PC') + '">' + (src === 'duckdb' ? '<i class="fas fa-database"></i> from this PC · read ' : 'read ') + esc(ago(at)) + '</span>' : '') +
            (busy ? '<button class="ti-btn light" data-ti="stop"><i class="fas fa-stop"></i> Stop</button>' : '') +
            '<button class="ti-btn light" data-ti="refresh" ' + (busy ? 'disabled' : '') + ' title="Read ' + (st.view === 'ship' ? 'the Fusion shipment lines' : 'the order lines') + ' again"><i class="fas fa-sync-alt"></i> Refresh</button>' +
            '<button class="ti-btn light" data-ti="excel" title="The grid as it is on screen (filters, grouping) to Excel"><i class="fas fa-file-excel"></i> Excel</button>' +
            '<button class="ti-btn sd" id="ti-sd" data-ti="ship-date"' + (sd.length && hosted() ? '' : ' disabled') + ' title="' + esc(sdTitle(sd)) + '"><i class="fas fa-calendar-check"></i> Actual ship date · <span id="ti-sd-n">' + sd.length + ' order' + (sd.length === 1 ? '' : 's') + '</span></button></div>';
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
                kpi('Backordered', fmt(back), 'lines', back ? 'amber' : '') + kpi('Cancelled', fmt(ship.length - sl.length), 'lines', ship.length - sl.length ? 'red' : '') + asdKpi();
        }
        return kpi('Lines', fmt(lines.length), fmt(Object.keys(orders).length) + ' orders') + kpi('Items', fmt(Object.keys(itemsSet).length), 'different items') +
            kpi('Quantity', fmt(qty), 'ordered, not cancelled') + kpi('Cancelled', fmt(cn), 'lines', cn ? 'red' : '') +
            kpi('Trips read', fmt(st.trips.filter(function (t) { return t.n != null; }).length) + ' / ' + st.trips.length, st.linesErr.length ? '<span class="red">' + st.linesErr.length + ' error' + (st.linesErr.length === 1 ? '' : 's') + '</span>' : '') + asdKpi();
    }
    /** Sales orders of the trips in view with an actual ship date (WMS_ACTUAL_SHIPDATE). */
    function asdKpi() {
        var list = ordersOfTrips(Object.keys(selTrips(true))), set = list.filter(function (o) { return st.facts[o.order] && st.facts[o.order].asd; }).length;
        var known = list.filter(function (o) { return st.facts[o.order]; }).length;
        return kpi('Actual ship date', fmt(set) + ' / ' + fmt(list.length), st.factsBusy ? '<i class="fas fa-spinner fa-spin"></i> reading…' : known < list.length ? fmt(list.length - known) + ' not read yet' : list.length - set ? fmt(list.length - set) + ' without one' : 'every sales order', set === list.length && list.length ? 'green' : set ? 'blue' : '');
    }
    /** The orders the Actual ship date button works on: the ticked grid rows' orders, else every sales order of the trips in view. */
    function sdOrders() {
        var info = orderInfo(), set = {}, out = [];
        var add = function (o, trip) { o = String(o || '').trim(); if (!o || set[o] || isStore(o, info[o] && info[o].type)) return; set[o] = 1; out.push({ order: o, trip: String(trip || (info[o] && info[o].trip) || '') }); };
        if (st.view !== 'items' && st.gridSel.length) st.gridSel.forEach(function (r) { add(r.order, r.trip_id); });
        else ordersOfTrips(Object.keys(selTrips(true))).forEach(function (o) { add(o.order, o.trip); });
        return out.map(function (o) {
            var t = tripOf(o.trip) || {}, i = info[o.order] || {};
            return { order: o.order, trip_id: o.trip, trip_date: t.iso || t.date || '', lorry: t.lorry || '', customer: i.customer || '', account: i.account || '', order_type: i.type || '', header_id: i.header_id || '', order_date: i.order_date || '' };
        });
    }
    function sdTitle(list) {
        var trips = {}; list.forEach(function (o) { trips[o.trip_id] = 1; });
        return 'Set the actual ship date in Fusion for ' + list.length + ' sales order(s) on ' + Object.keys(trips).length + ' trip(s) — ' +
            (st.view !== 'items' && st.gridSel.length ? 'the orders of the ticked rows' : Object.keys(st.sel).length ? 'every sales order of the ticked trips' : 'every sales order of these trips') +
            '. Each order\'s shipments are read live; one ShipmentUpdate per shipment, like All Shipment Lines.';
    }
    function paintSd() {
        var b = document.getElementById('ti-sd'), n = document.getElementById('ti-sd-n'); if (!b || !n) return;
        var list = sdOrders();
        n.textContent = list.length + ' order' + (list.length === 1 ? '' : 's'); b.disabled = !list.length || !hosted(); b.title = sdTitle(list);
        var hint = document.getElementById('ti-selhint');
        if (hint) hint.innerHTML = st.gridSel.length ? '<b>' + st.gridSel.length + '</b> row' + (st.gridSel.length === 1 ? '' : 's') + ' ticked · ' + list.length + ' order' + (list.length === 1 ? '' : 's') + ' <a data-ti="clear-sel">clear</a>' : '';
    }
    function barHtml() {
        var h = '';
        if (st.view !== 'items') {
            var c = statusCounts(), keys = Object.keys(c).sort(function (a, b) { return c[b] - c[a]; });
            if (keys.length) h += '<span class="ti-lbl">Status</span>' + keys.map(function (s) { return '<button class="ti-chip ' + statusColor(s) + (st.status === s ? ' on' : '') + '" data-ti="status" data-v="' + esc(s) + '">' + esc(s) + ' <span class="n">' + c[s] + '</span></button>'; }).join('');
        }
        if (st.itemFilter && st.view === 'lines') h += '<span class="ti-filter">Item <b>' + esc(st.itemFilter) + '</b> <a data-ti="item-clear" title="Show every item">✕</a></span>';
        if (st.view !== 'items') h += '<span class="ti-selhint" id="ti-selhint"></span>';
        if (st.view === 'ship') {
            var one = Object.keys(st.sel).length === 1 ? Object.keys(st.sel)[0] : '';
            h += '<span class="ti-grow"></span>' + (one ? '<button class="ti-btn" data-ti="ship-actions" data-v="' + esc(one) + '" title="Open All Shipment Lines of this trip — cancel lines"><i class="fas fa-truck"></i> All Shipment Lines · trip ' + esc(one) + '</button>'
                : '<span class="ti-hint">Tick one trip to open its All Shipment Lines (cancel lines) · the actual ship date of every trip: <b>Actual ship date</b> at the top</span>');
        }
        if (st.view === 'items') h += '<span class="ti-hint">Click an item to see its lines · ' + (shipRows().length ? 'staged / shipped from the Fusion shipment lines read' : 'open <b>Shipment lines</b> once to add the staged / shipped quantities') + '</span>';
        return h;
    }
    function msgHtml() {
        var errs = st.view === 'ship' ? Object.keys(st.shipErr).map(function (o) { return o + ': ' + st.shipErr[o]; }) : st.linesErr;
        var fe = st.factsErr ? '<div class="ti-err"><i class="fas fa-exclamation-triangle"></i> Picker / actual ship date not read: ' + esc(st.factsErr) + '</div>' : '';
        if (!errs.length) return fe;
        return '<div class="ti-err"><i class="fas fa-exclamation-triangle"></i> ' + errs.length + ' could not be read — ' + esc(errs.slice(0, 3).join(' · ')) + (errs.length > 3 ? ' … <span title="' + esc(errs.join('\n')) + '">(' + (errs.length - 3) + ' more)</span>' : '') + '</div>' + fe;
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
        paintBadge(); paintSd();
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
        var tdate = { dataField: 'trip_date', caption: 'Trip date', width: 100, cellTemplate: tpl(function (v) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return esc(m ? m[3] + '-' + m[2] + '-' + m[1] : v); }) };
        var bay = { dataField: 'bay', caption: 'Bay', width: 70 }, prio = { dataField: 'priority', caption: 'Priority', width: 80, cellTemplate: tpl(function (v) { return v ? '<span class="ti-prio ' + (/high|^1$/i.test(v) ? 'hi' : /low/i.test(v) ? 'lo' : '') + '">' + esc(v) + '</span>' : ''; }) };
        var picker = { dataField: 'picker', caption: 'Picker', width: 130, cellTemplate: tpl(function (v, d) { return v ? '<span title="' + esc(d.picker_at ? 'Assigned ' + d.picker_at : '') + '">' + esc(v) + '</span>' : '<span class="ti-dim">—</span>'; }) };
        var asd = { dataField: 'asd', caption: 'Actual ship date', width: 145, cellTemplate: tpl(function (v, d) {
            return v ? '<span class="ti-asd" title="Actual ship date sent to Fusion: ' + esc(v + (d.asd_shp ? ' · shipment(s) ' + d.asd_shp : '')) + '"><i class="fas fa-truck-fast"></i> ' + esc(v) + '</span>' : '<span class="ti-dim" title="No actual ship date yet — Actual ship date… at the top">—</span>'; }) };
        if (view === 'lines') return [trip, tdate, { dataField: 'lorry', caption: 'Lorry', width: 100 }, bay, prio, order, { dataField: 'customer', caption: 'Customer', width: 200 }, picker, asd,
            { dataField: 'line', caption: 'Line', width: 60 }, { dataField: 'item', caption: 'Item', width: 120, cellTemplate: tpl(function (v) { return linkCell('item', v); }) },
            { dataField: 'description', caption: 'Description', width: 260 }, n('qty', 'Qty', 80), { dataField: 'uom', caption: 'UOM', width: 60 }, status,
            { dataField: 'warehouse', caption: 'Warehouse', width: 90 }, { dataField: 'ship_date', caption: 'Ship date', width: 110 },
            { dataField: 'fid', caption: 'Fulfill line id', width: 140, visible: false }, { dataField: 'account', caption: 'Account', width: 110, visible: false },
            { dataField: 'order_type', caption: 'Order type', width: 130, visible: false },
            { dataField: 'qty_live', caption: 'Qty not cancelled', dataType: 'number', visible: false, showInColumnChooser: false }];
        if (view === 'ship') return [trip, tdate, { dataField: 'lorry', caption: 'Lorry', width: 100, visible: false }, bay, prio, picker, asd, { dataField: 'shipment', caption: 'Shipment', width: 100 },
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
        if (st.dbLoading && !st.lines) { dropGrid(); el.innerHTML = '<div class="ti-empty"><i class="fas fa-database"></i><div>Reading this PC\'s copy…</div></div>'; return; }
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
            selection: view === 'items' ? { mode: 'none' } : { mode: 'multiple', showCheckBoxesMode: 'always', selectAllMode: 'allPages' },
            onSelectionChanged: function (e) { st.gridSel = e.selectedRowsData || []; paintSd(); },
            noDataText: view === 'lines' ? 'No order lines on these trips' : view === 'ship' ? 'No shipment lines' : 'No items',
            export: { enabled: false }
        }).dxDataGrid('instance');
        filterItem();
    }
    function filterItem() {
        if (!st.grid || st.view !== 'lines') return;
        try { st.grid.columnOption('item', 'filterValue', st.itemFilter || undefined); } catch (e) { /* older grids */ }
    }
    function dropGrid() { if (st.grid) { try { st.grid.dispose(); } catch (e) { /* gone already */ } st.grid = null; st.gridView = ''; } st.gridSel = []; }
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
            start();
        },
        refresh: function () {
            var c = context(); if (c.key !== st.key) { reset(c); paint(true); }
            st.dbTried = true; st.dbLoading = false;
            if (st.view === 'ship') return loadShip(true).then(function () { return loadFacts(ordersOfTrips(Object.keys(selTrips(true))), true); });
            return loadLines(true);
        },
        view: function (v) {
            if (!VIEWS.some(function (x) { return x.id === v; })) return;
            st.view = v; ls(VIEW_KEY, v); st.status = '';
            paint(true);
            start();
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
        /** Actual ship date for the ticked rows' orders (else every sales order of the trips in view) — the shared dialog of ship-date.js. */
        shipDate: function () {
            if (!window.WmsShipDate) { note('The actual ship date dialog (ship-date.js) is not loaded — refresh the page.', 'error'); return; }
            var list = sdOrders();
            if (!list.length) { note('No sales orders here to set an actual ship date for.', 'info'); return; }
            var cur = {}, lines = {}, all = true, trips = {}, dates = {};
            list.forEach(function (o) {
                var f = st.facts[o.order]; if (f) cur[o.order] = { d: f.asd || '', shp: f.asd_shp || '' }; else all = false;
                if (st.shipBy[o.order]) lines[o.order] = st.shipBy[o.order].map(function (x) { return x.raw; });
                trips[o.trip_id] = 1; if (o.trip_date) dates[o.trip_date] = 1;
            });
            var nt = Object.keys(trips).length;
            return window.WmsShipDate.open({
                title: 'Actual ship date — ' + (st.view !== 'items' && st.gridSel.length ? 'the ticked rows' : nt === 1 ? 'trip ' + Object.keys(trips)[0] : nt + ' trips') + (Object.keys(dates).length === 1 ? ' · ' + dayText(Object.keys(dates)[0]) : ''),
                pod: st.pod, orders: list, source: 'WMS_TRIP_ITEMS', current: all ? cur : null, lines: lines, onDone: afterShipDate
            });
        },
        state: function () { return { key: st.key, pod: st.pod, trips: st.trips, lines: st.lines, ship: shipRows(), shipErr: st.shipErr, linesErr: st.linesErr, view: st.view, sel: st.sel, status: st.status, itemFilter: st.itemFilter, busy: st.linesBusy || st.shipBusy || st.factsBusy || st.dbLoading, rows: viewRows(), facts: st.facts, src: st.src, shipSrc: st.shipSrc, gridSel: st.gridSel, sdOrders: sdOrders(), db: DB.host }; }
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
