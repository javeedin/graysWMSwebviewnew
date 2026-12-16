// ============================================================================
// ONHAND AND LOTS — a WMS page of its own (menu item and pinned page tab before Trip Management; the page the WMS opens on).
// What is on hand in Oracle Fusion per item × subinventory × locator × lot, with each lot's dates and expiry status,
// read with ONE read-only Fusion SQL query (INV_ONHAND_QUANTITIES_DETAIL × INV_ORG_PARAMETERS × EGP_SYSTEM_ITEMS_VL
// × INV_LOT_NUMBERS) through the app's BI Publisher runner (host action fusionSqlExecute, credentials "application":
// the same ARMODULE/fusion integration user the host puts on every Fusion REST call, on the pod of the WMS toolbar).
// Parameters (shared by both views): Organization (required), Subinventory, Item, Lot number, Expires before —
// they fill {{P_ORG_CODE}} {{P_SUBINVENTORY}} {{P_ITEM_NUMBER}} {{P_ITEM_TEXT}} {{P_LOT_NUMBER}} {{P_EXPIRES_BEFORE}} as SQL literals
// (Item: picked from the list = that item number exactly; typed text = every item whose number or description contains it)
// (NULL when empty). The organization / subinventory / item lists come from small Fusion SQL lookups, kept on this PC.
//   Dashboard  KPI tiles, quantity by expiry status, expiry timeline by month, on hand by subinventory, top items,
//              stock age, expiring soonest / expired lists — every bar, tile and row opens the grid filtered to it
//   Grid       DevExtreme grid of every row (filter row, header filter, search, group by, column chooser, totals),
//              status chips, quick grouping, Excel through the app's Save dialog
// The WMS opens on this page (index.html marks its menu item active; wms/page-tabs.js pins its tab first). Trip
// Management then reads its trips the first time it is opened (app.js only reads them by itself when it is the page
// on screen at start). With an organization remembered the query runs by itself when the WMS opens (switch "Run when
// the WMS opens"). </> SQL shows the query exactly as run, its parameters, rows and time.
// window.WmsOnhandLots = {open, show, run, view, drill, clearDrill, excel, sql, state}.
// ============================================================================
(function () {
    'use strict';
    var PAGE = 'onhand-lots', ROOT = 'onhand-lots-root';
    var MAX_ROWS = 50000, RUN_MS = 300000, LIST_DAYS = 7;
    var STATUS = [
        { id: 'EXPIRED', label: 'Expired', color: '#dc3c3d', icon: 'fa-circle-xmark', cls: 'red' },
        { id: 'EXPIRING <= 90 DAYS', label: 'Expiring ≤ 90 days', color: '#f2a600', icon: 'fa-hourglass-half', cls: 'amber' },
        { id: 'OK', label: 'OK', color: '#0aac23', icon: 'fa-circle-check', cls: 'green' },
        { id: 'NO EXPIRY', label: 'No expiry', color: '#94a3b8', icon: 'fa-infinity', cls: 'gray' }
    ];
    var BLUE = '#257de0', TEXT2 = '#475569', GRIDLINE = '#e2e8f0';

    // The query — as given; the {{P_…}} placeholders become SQL literals or NULL (fill()).
    var SQL_TEMPLATE = [
        'SELECT ip.organization_code                                   AS org_code,',
        '       itm.item_number                                        AS item_number,',
        '       itm.description                                        AS item_description,',
        '       ooq.subinventory_code                                  AS subinventory,',
        '       ooq.locator_id                                         AS locator_id,',
        '       ooq.revision                                           AS revision,',
        '       ooq.lot_number                                         AS lot_number,',
        '       ln.parent_lot_number                                   AS parent_lot_number,',
        '       ln.supplier_lot_number                                 AS supplier_lot_number,',
        '       ln.grade_code                                          AS lot_grade,',
        "       TO_CHAR(ln.origination_date,'DD-MON-YYYY')             AS lot_origination_date,",
        "       TO_CHAR(ln.expiration_date,'DD-MON-YYYY')              AS lot_expiration_date,",
        '       TRUNC(ln.expiration_date) - TRUNC(SYSDATE)             AS days_to_expiry,',
        "       CASE WHEN ln.expiration_date IS NULL THEN 'NO EXPIRY'",
        "            WHEN TRUNC(ln.expiration_date) < TRUNC(SYSDATE) THEN 'EXPIRED'",
        "            WHEN TRUNC(ln.expiration_date) <= TRUNC(SYSDATE) + 90 THEN 'EXPIRING <= 90 DAYS'",
        "            ELSE 'OK' END                                     AS expiry_status,",
        '       SUM(ooq.primary_transaction_quantity)                  AS onhand_primary_qty,',
        '       MAX(itm.primary_uom_code)                              AS primary_uom,',
        '       SUM(ooq.secondary_transaction_quantity)                AS onhand_secondary_qty,',
        '       MAX(ooq.secondary_uom_code)                            AS secondary_uom,',
        '       ooq.owning_type                                        AS owning_type,',
        "       TO_CHAR(MIN(ooq.date_received),'DD-MON-YYYY')          AS first_date_received",
        'FROM   fusion.inv_onhand_quantities_detail ooq',
        '       JOIN fusion.inv_org_parameters ip',
        '            ON ip.organization_id = ooq.organization_id',
        '       JOIN fusion.egp_system_items_vl itm',
        '            ON itm.inventory_item_id = ooq.inventory_item_id',
        '           AND itm.organization_id   = ooq.organization_id',
        '       LEFT JOIN fusion.inv_lot_numbers ln',
        '            ON ln.organization_id    = ooq.organization_id',
        '           AND ln.inventory_item_id  = ooq.inventory_item_id',
        '           AND ln.lot_number         = ooq.lot_number',
        'WHERE  NVL({{P_ORG_CODE}}, ip.organization_code)   = ip.organization_code',
        'AND    NVL({{P_ITEM_NUMBER}}, itm.item_number)     = itm.item_number',
        'AND    ({{P_ITEM_TEXT}} IS NULL OR UPPER(itm.item_number) LIKE {{P_ITEM_TEXT}} OR UPPER(itm.description) LIKE {{P_ITEM_TEXT}})',
        'AND    NVL({{P_SUBINVENTORY}}, ooq.subinventory_code) = ooq.subinventory_code',
        "AND    NVL({{P_LOT_NUMBER}}, NVL(ooq.lot_number,'X')) = NVL(ooq.lot_number,'X')",
        'AND    (ln.expiration_date IS NULL',
        "        OR ln.expiration_date <= NVL(TO_DATE({{P_EXPIRES_BEFORE}},'YYYY-MM-DD'), ln.expiration_date))",
        'GROUP BY ip.organization_code, itm.item_number, itm.description,',
        '         ooq.subinventory_code, ooq.locator_id, ooq.revision, ooq.lot_number,',
        '         ln.parent_lot_number, ln.supplier_lot_number, ln.grade_code,',
        '         ln.origination_date, ln.expiration_date, ooq.owning_type',
        'HAVING SUM(ooq.primary_transaction_quantity) <> 0',
        'ORDER BY org_code, item_number, lot_expiration_date, subinventory'
    ].join('\n');

    // Lookups for the parameters — each a list of alternatives, the first the pod accepts wins.
    var ORG_SQL = [
        "SELECT ip.organization_code ORG_CODE, MAX(t.name) ORG_NAME FROM fusion.inv_org_parameters ip " +
        "LEFT JOIN fusion.hr_organization_units_f_tl t ON t.organization_id = ip.organization_id AND t.language = USERENV('LANG') " +
        "AND TRUNC(SYSDATE) BETWEEN t.effective_start_date AND t.effective_end_date GROUP BY ip.organization_code ORDER BY 1",
        'SELECT ip.organization_code ORG_CODE, ip.organization_code ORG_NAME FROM fusion.inv_org_parameters ip ORDER BY 1'
    ];
    function subSql(org) {
        return [
            'SELECT s.secondary_inventory_name SUBINV, MAX(s.description) DESCRIPTION FROM fusion.inv_secondary_inventories s ' +
            'JOIN fusion.inv_org_parameters ip ON ip.organization_id = s.organization_id WHERE ip.organization_code = ' + lit(org) +
            ' GROUP BY s.secondary_inventory_name ORDER BY 1',
            'SELECT DISTINCT q.subinventory_code SUBINV, NULL DESCRIPTION FROM fusion.inv_onhand_quantities_detail q ' +
            'JOIN fusion.inv_org_parameters ip ON ip.organization_id = q.organization_id WHERE ip.organization_code = ' + lit(org) + ' ORDER BY 1'
        ];
    }
    function itemSql(org, text) {
        var t = likeOf(String(text).replace(/[%_]/g, ''));
        return ['SELECT * FROM (SELECT itm.item_number ITEM_NUMBER, itm.description DESCRIPTION FROM fusion.egp_system_items_vl itm ' +
            'JOIN fusion.inv_org_parameters ip ON ip.organization_id = itm.organization_id WHERE ip.organization_code = ' + lit(org) +
            ' AND (UPPER(itm.item_number) LIKE ' + lit(t) + ' OR UPPER(itm.description) LIKE ' + lit(t) + ')' +
            ' ORDER BY itm.item_number) WHERE ROWNUM <= 25'];
    }

    // ─── helpers ───────────────────────────────────────────────────────────────
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var lit = function (v) { return "'" + String(v == null ? '' : v).replace(/'/g, "''") + "'"; };
    var pad2 = function (n) { return ('0' + n).slice(-2); };
    function ls(k, v) { try { if (v === undefined) { var s = localStorage.getItem(k); return s == null ? null : JSON.parse(s); } localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } return v; }
    /** A DevExtreme element as a DOM node — with jQuery on the page DevExtreme hands over jQuery objects. */
    function dom(x) { return !x ? null : x.nodeType ? x : (typeof x.get === 'function' ? x.get(0) : x[0]) || null; }
    function note(m, t) { if (typeof showNotification === 'function') showNotification(m, t || 'info'); else console.log('[Onhand and Lots]', m); }
    function num(v) { if (v == null || v === '') return null; var n = Number(String(v).replace(/,/g, '')); return isFinite(n) ? n : null; }
    function fmt(n, d) { if (n == null) return ''; return Number(n).toLocaleString(undefined, { maximumFractionDigits: d == null ? 3 : d }); }
    function big(n) { if (n == null) return '—'; var a = Math.abs(n); return a >= 1e6 ? (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M' : a >= 1e4 ? (n / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'k' : fmt(n, 1); }
    function upper(r) { var o = {}; if (r && typeof r === 'object') Object.keys(r).forEach(function (k) { o[k.toUpperCase()] = r[k]; }); return o; }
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
    /** The pod of the WMS toolbar (Instance PROD / TEST). */
    function pod() {
        var el = document.getElementById('current-instance-display'), t = String(el && el.textContent || '').trim().toUpperCase();
        if (t === 'PROD' || t === 'TEST') return t;
        try { t = String(sessionStorage.getItem('loggedInInstance') || localStorage.getItem('fusionInstance') || '').toUpperCase(); } catch (e) { t = ''; }
        return t === 'TEST' ? 'TEST' : 'PROD';
    }
    /**
     * One read-only query through the Fusion SQL runner. credentials "application": signed by the host with the app's
     * Fusion integration user (ARMODULE/fusion) on this pod — the page never holds a user name or password.
     */
    function fsql(sql, max, ms) {
        return host({ action: 'fusionSqlExecute', sql: sql, rowLimit: max || 1000, instance: pod(), credentials: 'application', timeoutMs: ms || 120000 }, (ms || 120000) + 30000)
            .then(function (d) {
                if (!d || d.success === false) throw new Error((d && d.error) || 'Fusion SQL did not answer');
                return { rows: (d.rows || []).map(upper), capped: !!d.capped, ms: d.elapsedMs };
            });
    }
    function firstOk(list, max) {
        var i = 0, lastErr = null;
        function next() {
            if (i >= list.length) return Promise.reject(lastErr || new Error('No query worked'));
            return fsql(list[i++], max).catch(function (e) { lastErr = e; return next(); });
        }
        return next();
    }
    var MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
    /** DD-MON-YYYY (the query's TO_CHAR) → YYYY-MM-DD, else ''. */
    function iso(s) {
        var m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})/.exec(String(s || '').trim());
        if (m && MON[m[2].toUpperCase()]) return m[3] + '-' + pad2(MON[m[2].toUpperCase()]) + '-' + pad2(m[1]);
        m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? m[1] + '-' + m[2] + '-' + m[3] : '';
    }
    function daysSince(isoDate) { if (!isoDate) return null; var d = new Date(isoDate + 'T00:00:00'), t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((t - d) / 86400000); }
    function monthLabel(ym) { var m = /^(\d{4})-(\d{2})$/.exec(ym); if (!m) return ym; return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + m[1].slice(2); }
    function statusOf(id) { for (var i = 0; i < STATUS.length; i++) if (STATUS[i].id === id) return STATUS[i]; return { id: id, label: id || '—', color: '#94a3b8', icon: 'fa-circle', cls: 'gray' }; }
    function pill(id) { var s = statusOf(id); return '<span class="ol-s ' + s.cls + '"><i class="fas ' + s.icon + '"></i> ' + esc(s.label) + '</span>'; }
    function daysBadge(d) {
        if (d == null) return '<span class="ol-d none">—</span>';
        if (d < 0) return '<span class="ol-d red">' + Math.abs(d) + ' d ago</span>';
        if (d === 0) return '<span class="ol-d red">today</span>';
        if (d <= 30) return '<span class="ol-d amber">' + d + ' d</span>';
        if (d <= 90) return '<span class="ol-d yellow">' + d + ' d</span>';
        return '<span class="ol-d green">' + d + ' d</span>';
    }

    /** A query row → the fields the views use (lower-case names of the query's aliases + parsed dates). */
    function shape(r) {
        var x = {
            org_code: r.ORG_CODE || '', item_number: r.ITEM_NUMBER == null ? '' : String(r.ITEM_NUMBER), item_description: r.ITEM_DESCRIPTION || '',
            subinventory: r.SUBINVENTORY || '', locator_id: r.LOCATOR_ID == null ? '' : String(r.LOCATOR_ID), revision: r.REVISION || '',
            lot_number: r.LOT_NUMBER == null ? '' : String(r.LOT_NUMBER), parent_lot_number: r.PARENT_LOT_NUMBER || '', supplier_lot_number: r.SUPPLIER_LOT_NUMBER || '',
            lot_grade: r.LOT_GRADE || '', lot_origination_date: r.LOT_ORIGINATION_DATE || '', lot_expiration_date: r.LOT_EXPIRATION_DATE || '',
            days_to_expiry: num(r.DAYS_TO_EXPIRY), expiry_status: r.EXPIRY_STATUS || '', onhand_primary_qty: num(r.ONHAND_PRIMARY_QTY) || 0,
            primary_uom: r.PRIMARY_UOM || '', onhand_secondary_qty: num(r.ONHAND_SECONDARY_QTY), secondary_uom: r.SECONDARY_UOM || '',
            owning_type: r.OWNING_TYPE == null ? '' : String(r.OWNING_TYPE), first_date_received: r.FIRST_DATE_RECEIVED || ''
        };
        x.exp_iso = iso(x.lot_expiration_date);
        x.orig_iso = iso(x.lot_origination_date);
        x.rcv_iso = iso(x.first_date_received);
        x.exp_month = x.exp_iso ? x.exp_iso.slice(0, 7) : '';
        // the bar of the expiry timeline a row sits in: expired lots are in Expired, not in their month
        x.exp_bucket = !x.exp_iso ? '' : (x.days_to_expiry != null && x.days_to_expiry < 0) || x.expiry_status === 'EXPIRED' ? 'EXPIRED' : x.exp_month;
        x.age_days = daysSince(x.rcv_iso);
        x.age_band = ageBand(x.age_days);
        return x;
    }
    var AGES = ['0–30 days', '31–90 days', '91–180 days', '181–365 days', 'Over 1 year', 'Not known'];
    function ageBand(d) { return d == null ? AGES[5] : d <= 30 ? AGES[0] : d <= 90 ? AGES[1] : d <= 180 ? AGES[2] : d <= 365 ? AGES[3] : AGES[4]; }

    /** Typed item text as a LIKE pattern: upper case, anywhere, words in order ("heineken can" → %HEINEKEN%CAN%), * = anything. */
    function likeOf(t) { t = String(t || '').trim().toUpperCase().replace(/\*/g, '%').replace(/\s+/g, '%'); return t ? ('%' + t + '%').replace(/%+/g, '%') : ''; }
    /** The query with the parameters filled in as SQL literals (NULL when empty). */
    function fill(p) {
        var v = { P_ORG_CODE: p.org === '*' ? '' : p.org, P_SUBINVENTORY: p.sub, P_ITEM_NUMBER: p.itemExact ? p.item : '', P_ITEM_TEXT: !p.itemExact ? likeOf(p.item) : '', P_LOT_NUMBER: p.lot, P_EXPIRES_BEFORE: p.exp };
        return SQL_TEMPLATE.replace(/\{\{(P_[A-Z_]+)\}\}/g, function (m, k) { var x = String(v[k] == null ? '' : v[k]).trim(); return x ? lit(x) : 'NULL'; });
    }

    // ─── state ─────────────────────────────────────────────────────────────────
    var S = {
        pod: '', p: { org: '', sub: '', item: '', lot: '', exp: '' }, rows: null, busy: false, err: '', at: '', ms: 0, capped: false,
        sql: '', ran: null, seq: 0, t0: 0, tick: null,
        view: ls('wms.ol.view') === 'grid' ? 'grid' : 'dash', status: '', drill: null, group: '',
        why: null, sugIdx: -1, orgs: [], orgsBusy: false, orgsErr: '', subs: [], subsBusy: false, sugSeq: 0,
        grid: null, charts: {}, built: false, autoDone: false, tripsRead: false
    };
    function auto() { var a = ls('wms.ol.auto'); return a !== false; }
    function loadParams() {
        var p = ls('wms.ol.params.' + S.pod) || {};
        S.p = { org: p.org || '', sub: p.sub || '', item: p.item || '', itemExact: p.itemExact === true, lot: p.lot || '', exp: p.exp || '' };
    }
    function saveParams() { ls('wms.ol.params.' + S.pod, S.p); }

    // ─── shell ─────────────────────────────────────────────────────────────────
    function root() { return document.getElementById(ROOT); }
    function shell() {
        var el = root(); if (!el) return false;
        if (el.__ol) return true;
        el.__ol = true;
        el.innerHTML =
            '<div class="ol">' +
              '<div class="ol-head">' +
                '<div class="ol-title"><i class="fas fa-boxes-stacked"></i> Onhand and Lots <span class="ol-pod" id="ol-pod"></span></div>' +
                '<div class="ol-sub" id="ol-sub"></div>' +
                '<div class="ol-grow"></div>' +
                '<label class="ol-auto" title="With an organization chosen, read on hand from Fusion when the WMS opens"><input type="checkbox" id="ol-auto"> Run when the WMS opens</label>' +
                '<button class="ol-btn light" data-ol="sql" title="The query as it ran — parameters, rows, time"><i class="fas fa-code"></i> SQL</button>' +
                '<button class="ol-btn light" data-ol="excel" title="Excel of the rows (the grid\'s filters included when the grid is on screen)"><i class="fas fa-file-excel"></i> Excel</button>' +
              '</div>' +
              '<div class="ol-params">' +
                '<div class="ol-f"><label>Organization <b>*</b></label><div class="ol-row"><select id="ol-org"></select>' +
                  '<button class="ol-ico" data-ol="lists" title="Read the organizations and subinventories from Fusion again"><i class="fas fa-rotate"></i></button></div></div>' +
                '<div class="ol-f"><label>Subinventory</label><select id="ol-sub-sel"></select></div>' +
                '<div class="ol-f ol-item"><label>Item <span class="ol-mode" id="ol-item-mode"></span></label><input id="ol-item" type="text" autocomplete="off" placeholder="Part of a number or description, e.g. heineken"><div class="ol-sug" id="ol-sug"></div></div>' +
                '<div class="ol-f"><label>Lot number</label><input id="ol-lot" type="text" autocomplete="off" placeholder="Any lot"></div>' +
                '<div class="ol-f"><label>Expires before</label><input id="ol-exp" type="date"></div>' +
                '<div class="ol-f ol-act"><button class="ol-btn" id="ol-run" data-ol="run"><i class="fas fa-play"></i> Run</button>' +
                  '<button class="ol-btn light" data-ol="clear" title="Clear the parameters (keeps the organization)"><i class="fas fa-eraser"></i></button></div>' +
              '</div>' +
              '<div class="ol-bar">' +
                '<div class="ol-seg" id="ol-views"><button data-ol-view="dash"><i class="fas fa-chart-pie"></i> Dashboard</button><button data-ol-view="grid"><i class="fas fa-table"></i> Grid <span class="n" id="ol-n"></span></button></div>' +
                '<div id="ol-drill"></div>' +
                '<div class="ol-grow"></div>' +
                '<div class="ol-prog" id="ol-prog"></div>' +
              '</div>' +
              '<div id="ol-body"></div>' +
            '</div>';
        el.addEventListener('click', onClick);
        el.querySelector('#ol-org').addEventListener('change', function () { S.p.org = this.value; S.p.sub = ''; S.p.item = ''; saveParams(); loadSubs(false); paintParams(); });
        el.querySelector('#ol-sub-sel').addEventListener('change', function () { S.p.sub = this.value; saveParams(); });
        el.querySelector('#ol-lot').addEventListener('input', function () { S.p.lot = this.value.trim(); saveParams(); });
        el.querySelector('#ol-exp').addEventListener('change', function () { S.p.exp = this.value; saveParams(); });
        el.querySelector('#ol-auto').addEventListener('change', function () { ls('wms.ol.auto', this.checked); });
        var item = el.querySelector('#ol-item');
        item.addEventListener('input', function () { S.p.item = this.value.trim(); S.p.itemExact = false; saveParams(); paintItemMode(); suggest(this.value); });
        item.addEventListener('focus', function () { if (this.value.trim().length >= 2 && !S.p.itemExact) suggest(this.value); });
        item.addEventListener('blur', function () { setTimeout(function () { if (document.activeElement !== item) hideSug(); }, 150); });
        // the list keeps the focus in the box: a click (however slow) picks, the wheel / scrollbar scroll it
        el.querySelector('#ol-sug').addEventListener('mousedown', function (e) { e.preventDefault(); });
        item.addEventListener('keydown', function (e) {
            var box = document.getElementById('ol-sug'), open = box && box.style.display === 'block', opts = open ? box.querySelectorAll('.ol-sug-i') : [];
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && opts.length) {
                e.preventDefault();
                S.sugIdx = e.key === 'ArrowDown' ? Math.min(opts.length - 1, S.sugIdx + 1) : Math.max(-1, S.sugIdx - 1);
                opts.forEach(function (o, i) { o.classList.toggle('on', i === S.sugIdx); });
                if (S.sugIdx >= 0) opts[S.sugIdx].scrollIntoView({ block: 'nearest' });
                return;
            }
            if (e.key === 'Escape' && open) { e.preventDefault(); hideSug(); return; }
            if (e.key === 'Enter') {
                e.preventDefault();
                var o = open && S.sugIdx >= 0 ? opts[S.sugIdx] : null;
                if (o) { pickItem(o.dataset.olPick, o.dataset.olExact === '1'); return; }
                hideSug(); WOL.run();
            }
        });
        ['ol-lot', 'ol-exp'].forEach(function (id) {
            el.querySelector('#' + id).addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); hideSug(); WOL.run(); } });
        });
        return true;
    }
    function onClick(e) {
        var t = e.target.closest('[data-ol],[data-ol-view],[data-ol-status],[data-ol-group],[data-ol-drill],[data-ol-pick],[data-ol-sub]');
        if (!t) return;
        if (t.dataset.olView) { WOL.view(t.dataset.olView); return; }
        if (t.dataset.olStatus != null) { S.status = S.status === t.dataset.olStatus ? '' : t.dataset.olStatus; paintBody(); return; }
        if (t.dataset.olGroup != null) { S.group = S.group === t.dataset.olGroup ? '' : t.dataset.olGroup; applyGroup(); paintGroupBtns(); return; }
        if (t.dataset.olDrill) { var d = JSON.parse(t.dataset.olDrill); WOL.drill(d.f, d.v, d.l); return; }
        if (t.dataset.olSub != null) { S.p.sub = t.dataset.olSub; saveParams(); paintParams(); WOL.run(); return; }
        if (t.dataset.olPick != null) { pickItem(t.dataset.olPick, t.dataset.olExact === '1'); return; }
        var a = t.dataset.ol;
        if (a === 'run') WOL.run();
        else if (a === 'clear') { S.p.sub = ''; S.p.item = ''; S.p.itemExact = false; S.p.lot = ''; S.p.exp = ''; saveParams(); paintParams(); }
        else if (a === 'lists') { loadOrgs(true); loadSubs(true); }
        else if (a === 'sql') WOL.sql();
        else if (a === 'excel') WOL.excel();
        else if (a === 'undrill') WOL.clearDrill();
        else if (a === 'retry') WOL.run();
        else if (a === 'why') why();
        else if (a === 'allsubs') { S.p.sub = ''; saveParams(); paintParams(); WOL.run(); }
        else if (a === 'whysql') { var st = S.why && S.why.steps[+t.dataset.i]; if (st) { try { navigator.clipboard.writeText(st.sql).then(function () { note('SQL copied', 'success'); }); } catch (x) { /* no clipboard */ } } }
    }

    // ─── parameters ────────────────────────────────────────────────────────────
    function paintParams() {
        var el = root(); if (!el || !el.__ol) return;
        document.getElementById('ol-pod').textContent = S.pod;
        document.getElementById('ol-pod').title = 'Oracle Fusion ' + S.pod + ' — the pod of the WMS toolbar';
        var org = document.getElementById('ol-org');
        var opts = '<option value="">' + (S.orgsBusy ? 'Reading organizations…' : S.orgs.length ? '— choose —' : S.orgsErr ? 'Could not read them — type below' : '— choose —') + '</option>';
        S.orgs.forEach(function (o) { opts += '<option value="' + esc(o.code) + '">' + esc(o.code + (o.name && o.name !== o.code ? ' — ' + o.name : '')) + '</option>'; });
        if (S.p.org && S.p.org !== '*' && !S.orgs.some(function (o) { return o.code === S.p.org; })) opts += '<option value="' + esc(S.p.org) + '">' + esc(S.p.org) + '</option>';
        opts += '<option value="*">All organizations (slow)</option>';
        org.innerHTML = opts; org.value = S.p.org || '';
        var sub = document.getElementById('ol-sub-sel');
        var so = '<option value="">' + (S.subsBusy ? 'Reading…' : 'All subinventories') + '</option>';
        S.subs.forEach(function (s) { so += '<option value="' + esc(s.code) + '">' + esc(s.code + (s.desc ? ' — ' + s.desc : '')) + '</option>'; });
        if (S.p.sub && !S.subs.some(function (s) { return s.code === S.p.sub; })) so += '<option value="' + esc(S.p.sub) + '">' + esc(S.p.sub) + '</option>';
        sub.innerHTML = so; sub.value = S.p.sub || ''; sub.disabled = !S.p.org || S.p.org === '*';
        document.getElementById('ol-item').value = S.p.item || '';
        paintItemMode();
        document.getElementById('ol-lot').value = S.p.lot || '';
        document.getElementById('ol-exp').value = S.p.exp || '';
        document.getElementById('ol-auto').checked = auto();
    }
    function loadOrgs(force) {
        var key = 'wms.ol.orgs.' + S.pod, kept = ls(key);
        if (!force && kept && kept.list && kept.list.length && Date.now() - kept.at < LIST_DAYS * 86400000) { S.orgs = kept.list; paintParams(); return Promise.resolve(); }
        S.orgsBusy = true; S.orgsErr = ''; paintParams();
        var p0 = S.pod;
        return firstOk(ORG_SQL, 2000).then(function (r) {
            if (p0 !== S.pod) return;
            S.orgs = r.rows.map(function (x) { return { code: String(x.ORG_CODE || ''), name: x.ORG_NAME || '' }; }).filter(function (o) { return o.code; });
            ls(key, { at: Date.now(), list: S.orgs });
        }).catch(function (e) { S.orgsErr = e.message; note('Organizations: ' + e.message, 'warning'); })
          .then(function () { S.orgsBusy = false; paintParams(); });
    }
    function loadSubs(force) {
        var org = S.p.org;
        S.subs = [];
        if (!org || org === '*') { paintParams(); return Promise.resolve(); }
        var key = 'wms.ol.subs.' + S.pod + '.' + org, kept = ls(key);
        if (!force && kept && kept.list && Date.now() - kept.at < LIST_DAYS * 86400000) { S.subs = kept.list; paintParams(); return Promise.resolve(); }
        S.subsBusy = true; paintParams();
        return firstOk(subSql(org), 2000).then(function (r) {
            if (org !== S.p.org) return;
            S.subs = r.rows.map(function (x) { return { code: String(x.SUBINV || ''), desc: x.DESCRIPTION || '' }; }).filter(function (s) { return s.code; });
            ls(key, { at: Date.now(), list: S.subs });
        }).catch(function (e) { note('Subinventories: ' + e.message, 'warning'); })
          .then(function () { if (org === S.p.org) { S.subsBusy = false; paintParams(); } });
    }
    /** Item suggestions: the items of the rows on screen at once, then the organization's items from Fusion. */
    var sugTimer = null;
    function hideSug() { var b = document.getElementById('ol-sug'); if (b) b.style.display = 'none'; S.sugIdx = -1; }
    /** Item chosen in the list: one item number exactly, or the typed text as "every item containing it". */
    function pickItem(v, exact) {
        var it = document.getElementById('ol-item');
        S.p.item = String(v || '').trim(); S.p.itemExact = !!exact && !!S.p.item;
        if (it) { it.value = S.p.item; it.focus(); }
        saveParams(); paintItemMode(); hideSug();
    }
    function paintItemMode() {
        var m = document.getElementById('ol-item-mode'); if (!m) return;
        m.className = 'ol-mode' + (S.p.item ? (S.p.itemExact ? ' exact' : ' like') : '');
        m.textContent = !S.p.item ? '' : S.p.itemExact ? 'this item' : 'contains';
        m.title = !S.p.item ? '' : S.p.itemExact ? 'Only item ' + S.p.item + ' — type to search again' : 'Every item whose number or description contains "' + S.p.item + '" (words in order, * = anything)';
    }
    function suggest(text) {
        var box = document.getElementById('ol-sug'); if (!box) return;
        text = String(text || '').trim();
        clearTimeout(sugTimer);
        if (text.length < 2) { box.style.display = 'none'; return; }
        var re = new RegExp(text.toUpperCase().split(/[\s*]+/).filter(Boolean).map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('.*')), seen = {}, local = [];
        (S.rows || []).forEach(function (r) {
            if (seen[r.item_number] || local.length >= 8) return;
            if (re.test(r.item_number.toUpperCase()) || re.test(String(r.item_description).toUpperCase())) { seen[r.item_number] = 1; local.push({ n: r.item_number, d: r.item_description }); }
        });
        var my = ++S.sugSeq;
        function draw(list, more) {
            if (my !== S.sugSeq) return;
            S.sugIdx = -1;
            box.innerHTML = '<div class="ol-sug-i all" data-ol-pick="' + esc(text) + '" data-ol-exact="0"><i class="fas fa-magnifying-glass"></i> Every item containing <b>' + esc(text) + '</b> <span>— number or description · Enter</span></div>' +
                (list.length ? list.map(function (x) { return '<div class="ol-sug-i" data-ol-pick="' + esc(x.n) + '" data-ol-exact="1" title="' + esc(x.n + ' — ' + x.d) + '"><b>' + esc(x.n) + '</b> <span>' + esc(x.d) + '</span></div>'; }).join('') : '') +
                (more ? '<div class="ol-sug-m"><i class="fas fa-spinner fa-spin"></i> ' + esc(more) + '</div>' : (!list.length ? '<div class="ol-sug-m">No item matches</div>' : ''));
            box.style.display = 'block';
        }
        var org = S.p.org;
        if (!org || org === '*' || !hosted()) { draw(local, ''); return; }
        draw(local, 'Searching the items of ' + org + ' in Fusion…');
        sugTimer = setTimeout(function () {
            fsql(itemSql(org, text)[0], 25).then(function (r) {
                var list = local.slice();
                r.rows.forEach(function (x) { var n = String(x.ITEM_NUMBER || ''); if (n && !seen[n]) { seen[n] = 1; list.push({ n: n, d: x.DESCRIPTION || '' }); } });
                draw(list.slice(0, 25), '');
            }).catch(function () { draw(local, ''); });
        }, 400);
    }

    // ─── run ───────────────────────────────────────────────────────────────────
    function paintProg() {
        var el = document.getElementById('ol-prog'); if (!el) return;
        var btn = document.getElementById('ol-run'); if (btn) btn.disabled = S.busy;
        if (S.busy) { el.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Reading on hand from Fusion ' + esc(S.pod) + '… ' + Math.round((Date.now() - S.t0) / 1000) + ' s'; return; }
        el.innerHTML = '';
    }
    function paintSub() {
        var el = document.getElementById('ol-sub'); if (!el) return;
        if (!S.ran) { el.innerHTML = 'Choose an organization and press <b>Run</b>.'; return; }
        var p = S.ran, parts = [p.org === '*' ? 'all organizations' : p.org];
        if (p.sub) parts.push(p.sub); if (p.item) parts.push('item ' + p.item); if (p.lot) parts.push('lot ' + p.lot); if (p.exp) parts.push('expiring before ' + p.exp);
        el.innerHTML = '<b>' + esc(parts.join(' · ')) + '</b>' + (S.rows ? ' — ' + fmt(S.rows.length, 0) + ' row' + (S.rows.length === 1 ? '' : 's') : '') +
            (S.at ? ' · read ' + esc(S.at) + (S.ms ? ' in ' + fmt(S.ms / 1000, 1) + ' s' : '') : '') + (S.capped ? ' · <span class="ol-warn">first ' + fmt(MAX_ROWS, 0) + ' rows only — narrow the search</span>' : '');
    }
    var WOL = window.WmsOnhandLots = {
        /** Go to the page (the WMS navigation; its tab opens and show() draws it). */
        open: function () { if (typeof window.navigateToPage === 'function') window.navigateToPage(PAGE, true); else WOL.show(); },
        /** Draw the page (the first time with an organization remembered and "Run when the WMS opens" on, runs the query). */
        show: function (fromStart) {
            if (!shell()) return;
            var p0 = pod();
            if (p0 !== S.pod) { S.pod = p0; loadParams(); S.rows = null; S.ran = null; S.err = ''; S.drill = null; loadOrgs(false); loadSubs(false); }
            paintParams(); paintSub(); paintViews(); paintBody();
            if (!S.autoDone && auto() && S.p.org && !S.rows && !S.busy && hosted()) { S.autoDone = true; WOL.run(); }
            else if (!fromStart) S.autoDone = true;
        },
        run: function () {
            if (!shell()) return Promise.resolve();
            if (!S.p.org) { note('Choose an organization first.', 'warning'); document.getElementById('ol-org').focus(); return Promise.resolve(); }
            if (S.p.exp && !/^\d{4}-\d{2}-\d{2}$/.test(S.p.exp)) { note('Expires before must be a date.', 'warning'); return Promise.resolve(); }
            var p = Object.assign({}, S.p), sql = fill(p), my = ++S.seq;
            S.busy = true; S.err = ''; S.t0 = Date.now(); S.sql = sql; S.ran = p;
            clearInterval(S.tick); S.tick = setInterval(paintProg, 1000);
            paintProg(); paintSub(); paintBody();
            return fsql(sql, MAX_ROWS, RUN_MS).then(function (r) {
                if (my !== S.seq) return;
                S.rows = r.rows.map(shape); S.capped = r.capped; S.ms = r.ms || (Date.now() - S.t0);
                var d = new Date(); S.at = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
                S.drill = null; S.status = '';
            }).catch(function (e) {
                if (my !== S.seq) return;
                S.err = e.message || String(e);
            }).then(function () {
                if (my !== S.seq) return;
                S.busy = false; clearInterval(S.tick);
                paintProg(); paintSub(); paintViews(); paintBody();
            });
        },
        view: function (v) { S.view = v === 'grid' ? 'grid' : 'dash'; ls('wms.ol.view', S.view); paintViews(); paintBody(); },
        /** The grid filtered to one value (from a tile, bar or row of the dashboard). */
        drill: function (field, value, label) { S.drill = { f: field, v: value, l: label || (field + ' = ' + value) }; S.status = ''; S.view = 'grid'; ls('wms.ol.view', 'grid'); paintViews(); paintBody(); },
        clearDrill: function () { S.drill = null; paintViews(); paintBody(); },
        excel: excel,
        sql: showSql,
        state: function () { return { pod: S.pod, params: S.p, ran: S.ran, rows: S.rows, busy: S.busy, exporting: !!S.xl, err: S.err, view: S.view, status: S.status, drill: S.drill, sql: S.sql, orgs: S.orgs, subs: S.subs, capped: S.capped, built: S.built, autoDone: S.autoDone, tripsRead: S.tripsRead, charts: Object.keys(S.charts) }; }
    };

    // ─── views ─────────────────────────────────────────────────────────────────
    function paintViews() {
        var v = document.getElementById('ol-views'); if (!v) return;
        v.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.olView === S.view); });
        var n = document.getElementById('ol-n'); if (n) n.textContent = S.rows ? fmt(S.rows.length, 0) : '';
        var d = document.getElementById('ol-drill');
        if (d) d.innerHTML = S.drill ? '<span class="ol-filter"><i class="fas fa-filter"></i> ' + esc(S.drill.l) + ' <a data-ol="undrill" title="Show every row">✕</a></span>' : '';
    }
    function destroyCharts() { Object.keys(S.charts).forEach(function (k) { try { S.charts[k].destroy(); } catch (e) { /* gone */ } }); S.charts = {}; }
    function dropGrid() { if (S.grid) { try { S.grid.dispose(); } catch (e) { /* gone */ } S.grid = null; } }
    function paintBody() {
        var body = document.getElementById('ol-body'); if (!body) return;
        destroyCharts();
        if (S.busy && !S.rows) { dropGrid(); body.innerHTML = '<div class="ol-empty"><i class="fas fa-spinner fa-spin"></i><div><b>Reading on hand from Oracle Fusion ' + esc(S.pod) + '…</b></div><div class="ol-dim">One query for ' + esc(S.ran && S.ran.org === '*' ? 'every organization' : 'organization ' + (S.ran && S.ran.org)) + ' — a big organization can take a minute.</div></div>'; return; }
        if (S.err) {
            dropGrid();
            body.innerHTML = '<div class="ol-empty err"><i class="fas fa-triangle-exclamation"></i><div><b>The on-hand query did not answer</b></div><div class="ol-errtxt">' + esc(S.err) + '</div>' +
                '<div class="ol-dim">It runs through the app\'s Fusion SQL runner on ' + esc(S.pod) + ', signed with the integration user. <a data-ol="sql">See the SQL</a></div><button class="ol-btn" data-ol="retry"><i class="fas fa-rotate-right"></i> Try again</button></div>';
            return;
        }
        if (!S.rows) {
            dropGrid();
            body.innerHTML = '<div class="ol-empty"><i class="fas fa-boxes-stacked"></i><div><b>On hand and lots from Oracle Fusion</b></div><div class="ol-dim">Choose an <b>organization</b> (and a subinventory, item or lot if you like) and press <b>Run</b>. ' +
                'The dashboard and the grid show every item × subinventory × locator × lot with its expiry.</div></div>';
            return;
        }
        if (!S.rows.length) { dropGrid(); paintEmpty(body); return; }
        if (S.view === 'grid') paintGrid(body); else { dropGrid(); paintDash(body); }
    }

    // ─── no rows: what Fusion holds after each filter ─────────────────────────
    /** The empty result: the parameters as sent, "Why no rows?" and, once asked, the counts per filter. */
    function paintEmpty(body) {
        var p = S.ran || S.p, used = [['Organization', p.org === '*' ? 'all' : p.org], ['Subinventory', p.sub], [p.itemExact ? 'Item' : 'Items containing', p.item], ['Lot', p.lot], ['Expires before', p.exp]]
            .filter(function (x) { return x[1]; }).map(function (x) { return x[0] + ' <b>' + esc(x[1]) + '</b>'; }).join(' · ');
        body.innerHTML = '<div class="ol-empty"><i class="fas fa-box-open"></i><div><b>Nothing on hand</b></div>' +
            '<div class="ol-dim">Fusion answered with no rows for ' + used + '. Empty boxes are not filters — they are sent as NULL, which means <i>all</i>.</div>' +
            '<div class="ol-acts"><button class="ol-btn" data-ol="why"><i class="fas fa-magnifying-glass-chart"></i> Why no rows?</button>' +
            (p.sub ? '<button class="ol-btn light" data-ol="allsubs"><i class="fas fa-layer-group"></i> Run for all subinventories</button>' : '') + '</div>' +
            '<div id="ol-why"></div></div>';
        if (S.why && S.why.key === whyKey()) paintWhy();
    }
    function whyKey() { var p = S.ran || S.p; return [S.pod, p.org, p.sub, p.item, p.lot, p.exp].join('|'); }
    /** The checks: on-hand records of the organization, then each filter of the query added in turn, then the query itself. */
    function whySteps() {
        var p = S.ran || S.p, org = p.org === '*' ? '' : p.org;
        var from = 'FROM   fusion.inv_onhand_quantities_detail ooq\n       JOIN fusion.inv_org_parameters ip ON ip.organization_id = ooq.organization_id';
        var item = '\n       JOIN fusion.egp_system_items_vl itm ON itm.inventory_item_id = ooq.inventory_item_id AND itm.organization_id = ooq.organization_id';
        var lot = '\n       LEFT JOIN fusion.inv_lot_numbers ln ON ln.organization_id = ooq.organization_id AND ln.inventory_item_id = ooq.inventory_item_id AND ln.lot_number = ooq.lot_number';
        var sel = 'SELECT COUNT(*) AS n, SUM(ooq.primary_transaction_quantity) AS q\n', w = [], steps = [], joins = '';
        function add(label, hint) { steps.push({ label: label, hint: hint, sql: sel + from + joins + (w.length ? '\nWHERE  ' + w.join('\nAND    ') : '') }); }
        if (org) w.push('ip.organization_code = ' + lit(org));
        add(org ? 'On-hand records in organization ' + org : 'On-hand records in every organization', 'Nothing here: Fusion has no on-hand quantity in this organization at all.');
        if (p.sub) { w.push('ooq.subinventory_code = ' + lit(p.sub)); add('+ subinventory ' + p.sub, 'Nothing in this subinventory — see where the stock is below.'); }
        joins += item; add('+ joined to the item master (EGP_SYSTEM_ITEMS_VL)', 'The records do not match an item of this organization in the item master.');
        if (p.item && p.itemExact) { w.push('itm.item_number = ' + lit(p.item)); add('+ item ' + p.item, 'No on-hand record of this item here.'); }
        else if (p.item) { var lk = lit(likeOf(p.item)); w.push('(UPPER(itm.item_number) LIKE ' + lk + ' OR UPPER(itm.description) LIKE ' + lk + ')'); add('+ items containing "' + p.item + '"', 'No item here has this text in its number or description.'); }
        joins += lot;
        if (p.lot) { w.push("NVL(ooq.lot_number, 'X') = " + lit(p.lot)); add('+ lot ' + p.lot, 'No record of this lot number here.'); }
        if (p.exp) { w.push("(ln.expiration_date IS NULL OR ln.expiration_date <= TO_DATE(" + lit(p.exp) + ", 'YYYY-MM-DD'))"); add('+ expires before ' + p.exp, 'Every lot here expires after this date.'); }
        steps.push({ label: 'The query (lines whose net quantity is not 0)', final: true, hint: 'There are records, but each line nets to 0 (receipts and issues cancel out) — the query leaves those out.',
            sql: 'SELECT COUNT(*) AS n, SUM(onhand_primary_qty) AS q FROM (\n' + fill(p) + '\n)' });
        return steps;
    }
    function why() {
        var steps = whySteps(), key = whyKey(), p = S.ran || S.p, org = p.org === '*' ? '' : p.org;
        var my = S.why = { key: key, steps: steps, subs: null, subsErr: '', busy: true };
        steps.forEach(function (st) { st.state = 'wait'; });
        paintWhy();
        var i = 0;
        function next() {
            if (S.why !== my) return Promise.resolve();
            if (i >= steps.length) return Promise.resolve();
            var st = steps[i++]; st.state = 'run'; paintWhy();
            var t0 = Date.now();
            return fsql(st.sql, 5, 180000).then(function (r) {
                var x = r.rows[0] || {}; st.n = num(x.N) || 0; st.q = num(x.Q); st.ms = Date.now() - t0; st.state = 'ok';
            }, function (e) { st.state = 'err'; st.err = e.message || String(e); }).then(function () { paintWhy(); return next(); });
        }
        var subSql = 'SELECT ooq.subinventory_code AS s, COUNT(*) AS n, SUM(ooq.primary_transaction_quantity) AS q\n' +
            'FROM   fusion.inv_onhand_quantities_detail ooq\n       JOIN fusion.inv_org_parameters ip ON ip.organization_id = ooq.organization_id\n' +
            (org ? 'WHERE  ip.organization_code = ' + lit(org) + '\n' : '') +
            'GROUP BY ooq.subinventory_code\nHAVING SUM(ooq.primary_transaction_quantity) <> 0\nORDER BY 3 DESC';
        my.subSql = subSql;
        return next().then(function () {
            if (S.why !== my) return;
            return fsql(subSql, 40, 180000).then(function (r) { my.subs = r.rows; }, function (e) { my.subsErr = e.message || String(e); });
        }).then(function () { if (S.why !== my) return; my.busy = false; paintWhy(); });
    }
    function paintWhy() {
        var box = document.getElementById('ol-why'), W = S.why; if (!box || !W) return;
        var p = S.ran || S.p, stop = -1;
        W.steps.forEach(function (st, k) { if (stop < 0 && st.state === 'ok' && !st.n) stop = k; });
        var h = '<div class="ol-why"><div class="ol-why-h"><i class="fas fa-magnifying-glass-chart"></i> What Fusion ' + esc(S.pod) + ' holds after each filter' + (W.busy ? ' <i class="fas fa-spinner fa-spin"></i>' : '') + '</div><table class="ol-why-t"><tbody>';
        W.steps.forEach(function (st, k) {
            var cls = k === stop ? ' class="stop"' : '', val;
            if (st.state === 'ok') val = '<b>' + fmt(st.n, 0) + '</b> ' + (st.final ? 'lines' : 'records') + (st.q != null ? ' · qty ' + fmt(st.q) : '') + ' <span class="ol-dim">' + fmt(st.ms / 1000, 1) + ' s</span>';
            else if (st.state === 'run') val = '<i class="fas fa-spinner fa-spin"></i> counting…';
            else if (st.state === 'err') val = '<span class="ol-warn">' + esc(st.err) + '</span>';
            else val = '<span class="ol-dim">waiting</span>';
            h += '<tr' + cls + '><td>' + (k === stop ? '<i class="fas fa-circle-xmark"></i> ' : st.state === 'ok' ? '<i class="fas fa-check"></i> ' : '') + esc(st.label) + '</td><td>' + val + '</td>' +
                '<td><a data-ol="whysql" data-i="' + k + '" title="Copy this check\'s SQL"><i class="fas fa-copy"></i></a></td></tr>';
            if (k === stop) h += '<tr class="hint"><td colspan="3"><i class="fas fa-lightbulb"></i> ' + esc(st.hint) + '</td></tr>';
        });
        h += '</tbody></table>';
        if (W.subs) {
            var org = p.org === '*' ? 'every organization' : p.org;
            h += '<div class="ol-why-h sm">Subinventories with stock in ' + esc(org) + (W.subs.length ? ' — click one to run it' : '') + '</div>';
            h += W.subs.length ? '<div class="ol-subs">' + W.subs.map(function (r) {
                var on = p.sub && String(r.S) === p.sub;
                return '<button class="ol-subchip' + (on ? ' on' : '') + '" data-ol-sub="' + esc(r.S) + '"><b>' + esc(r.S) + '</b> ' + big(num(r.Q)) + ' <span>' + fmt(num(r.N), 0) + ' rec.</span></button>';
            }).join('') + '</div>' : '<div class="ol-dim">None — Fusion has no stock in ' + esc(org) + ' that the app\'s integration user can read.</div>';
        } else if (W.subsErr) h += '<div class="ol-warn">Could not list the subinventories: ' + esc(W.subsErr) + '</div>';
        box.innerHTML = h + '</div>';
    }

    function rowsInView() {
        var rows = S.rows || [];
        if (S.drill) rows = rows.filter(function (r) { return String(r[S.drill.f]) === String(S.drill.v); });
        if (S.status) rows = rows.filter(function (r) { return r.expiry_status === S.status; });
        return rows;
    }

    // ─── dashboard ─────────────────────────────────────────────────────────────
    function agg(rows, key) { var m = {}; rows.forEach(function (r) { var k = typeof key === 'function' ? key(r) : r[key]; m[k] = (m[k] || 0) + r.onhand_primary_qty; }); return m; }
    function drillAttr(f, v, l) { return ' data-ol-drill="' + esc(JSON.stringify({ f: f, v: v, l: l })) + '"'; }
    function paintDash(body) {
        var rows = rowsInView(), all = S.rows;
        if (!all.length) { paintEmpty(body); return; }
        var uoms = {}, items = {}, lots = {}, subs = {}, locs = {}, noLot = 0, total = 0, oldest = null;
        var byStatus = {}; STATUS.forEach(function (s) { byStatus[s.id] = { qty: 0, lots: {}, rows: 0 }; });
        rows.forEach(function (r) {
            uoms[r.primary_uom || '?'] = (uoms[r.primary_uom || '?'] || 0) + r.onhand_primary_qty;
            items[r.item_number] = 1; subs[r.subinventory] = 1; if (r.locator_id) locs[r.subinventory + '|' + r.locator_id] = 1;
            if (r.lot_number) lots[r.item_number + '|' + r.lot_number] = 1; else noLot++;
            total += r.onhand_primary_qty;
            if (r.age_days != null && (oldest == null || r.age_days > oldest)) oldest = r.age_days;
            var b = byStatus[r.expiry_status] || (byStatus[r.expiry_status] = { qty: 0, lots: {}, rows: 0 });
            b.qty += r.onhand_primary_qty; b.rows++; if (r.lot_number) b.lots[r.item_number + '|' + r.lot_number] = 1;
        });
        var uomList = Object.keys(uoms).sort(function (a, b) { return uoms[b] - uoms[a]; });
        var mixed = uomList.length > 1;
        function tile(cls, label, val, sub, drill) {
            return '<div class="ol-kpi ' + cls + (drill ? ' click' : '') + '"' + (drill || '') + '><div class="l">' + label + '</div><div class="v">' + val + '</div><div class="s">' + sub + '</div></div>';
        }
        function st(id) { var b = byStatus[id] || { qty: 0, lots: {}, rows: 0 }; return { lots: Object.keys(b.lots).length, qty: b.qty, rows: b.rows }; }
        var ex = st('EXPIRED'), soon = st('EXPIRING <= 90 DAYS'), ok = st('OK'), none = st('NO EXPIRY');
        var kpis =
            tile('blue', 'On hand', big(total) + (mixed ? '' : ' <small>' + esc(uomList[0] || '') + '</small>'), mixed ? uomList.length + ' units — ' + uomList.slice(0, 3).map(function (u) { return big(uoms[u]) + ' ' + esc(u); }).join(' · ') : fmt(total) + ' ' + esc(uomList[0] || '')) +
            tile('', 'Items', fmt(Object.keys(items).length, 0), fmt(rows.length, 0) + ' rows') +
            tile('', 'Lots', fmt(Object.keys(lots).length, 0), noLot ? fmt(noLot, 0) + ' rows without a lot' : 'every row has a lot') +
            tile('', 'Subinventories', fmt(Object.keys(subs).length, 0), fmt(Object.keys(locs).length, 0) + ' locators') +
            tile('red', '<i class="fas fa-circle-xmark"></i> Expired', fmt(ex.lots, 0) + ' <small>lots</small>', big(ex.qty) + ' on hand', ex.rows ? drillAttr('expiry_status', 'EXPIRED', 'Expired') : '') +
            tile('amber', '<i class="fas fa-hourglass-half"></i> Within 90 days', fmt(soon.lots, 0) + ' <small>lots</small>', big(soon.qty) + ' on hand', soon.rows ? drillAttr('expiry_status', 'EXPIRING <= 90 DAYS', 'Expiring ≤ 90 days') : '') +
            tile('green', '<i class="fas fa-circle-check"></i> OK', fmt(ok.lots, 0) + ' <small>lots</small>', big(ok.qty) + ' on hand', ok.rows ? drillAttr('expiry_status', 'OK', 'Expiry OK') : '') +
            tile('gray', '<i class="fas fa-infinity"></i> No expiry', fmt(none.rows, 0) + ' <small>rows</small>', big(none.qty) + ' on hand', none.rows ? drillAttr('expiry_status', 'NO EXPIRY', 'No expiry') : '') +
            tile('', 'Oldest stock', oldest == null ? '—' : fmt(oldest, 0) + ' <small>days</small>', 'since the first receipt');

        // Expiring soonest and expired with the most on hand
        var lotRows = rows.filter(function (r) { return r.lot_number && r.days_to_expiry != null; });
        var soonest = lotRows.filter(function (r) { return r.days_to_expiry >= 0; }).sort(function (a, b) { return a.days_to_expiry - b.days_to_expiry || b.onhand_primary_qty - a.onhand_primary_qty; }).slice(0, 12);
        var expired = lotRows.filter(function (r) { return r.days_to_expiry < 0; }).sort(function (a, b) { return b.onhand_primary_qty - a.onhand_primary_qty; }).slice(0, 12);
        function list(title, icon, arr, emptyText) {
            return '<div class="ol-card"><div class="ol-ct"><i class="fas ' + icon + '"></i> ' + title + '</div>' + (arr.length ? '<table class="ol-tbl"><thead><tr><th>Item</th><th>Lot</th><th>Subinventory</th><th class="r">On hand</th><th>Expiry</th><th>Days</th></tr></thead><tbody>' +
                arr.map(function (r) {
                    return '<tr' + drillAttr('lot_number', r.lot_number, 'Lot ' + r.lot_number) + '><td><b>' + esc(r.item_number) + '</b><div class="ol-dim1">' + esc(r.item_description) + '</div></td><td>' + esc(r.lot_number) + '</td><td>' + esc(r.subinventory) +
                        '</td><td class="r">' + fmt(r.onhand_primary_qty) + ' <span class="ol-dim1">' + esc(r.primary_uom) + '</span></td><td>' + esc(r.exp_iso) + '</td><td>' + daysBadge(r.days_to_expiry) + '</td></tr>';
                }).join('') + '</tbody></table>' : '<div class="ol-dim pad">' + emptyText + '</div>') + '</div>';
        }
        body.innerHTML =
            (mixed ? '<div class="ol-note"><i class="fas fa-circle-info"></i> Quantities are in each item\'s primary unit (' + esc(uomList.slice(0, 6).join(', ')) + (uomList.length > 6 ? '…' : '') + ') — totals across items mix units.</div>' : '') +
            '<div class="ol-kpis">' + kpis + '</div>' +
            '<div class="ol-charts">' +
              chartCard('status', 'On hand by expiry status', 'Quantity in each lot expiry state', 220) +
              chartCard('timeline', 'When the lots expire', 'Quantity by month of expiry — expired first, then the next 12 months', 220) +
              chartCard('subs', 'On hand by subinventory', 'Top subinventories by quantity', 260) +
              chartCard('items', 'Items with the most on hand', 'Top 10 items by quantity', 260) +
              chartCard('age', 'Stock age', 'Quantity by days since the first receipt', 220) +
            '</div>' +
            '<div class="ol-lists">' + list('Expiring soonest', 'fa-hourglass-half', soonest, 'No lot with an expiry date ahead.') + list('Expired — most on hand', 'fa-circle-xmark', expired, 'Nothing expired on hand.') + '</div>';
        drawCharts(rows, byStatus);
    }
    function chartCard(id, title, sub, h) {
        return '<div class="ol-card"><div class="ol-ct">' + esc(title) + '</div><div class="ol-cs">' + esc(sub) + '</div><div class="ol-cv" style="height:' + h + 'px"><canvas id="ol-c-' + id + '"></canvas></div><div class="ol-cn" id="ol-cn-' + id + '"></div></div>';
    }
    function drawCharts(rows, byStatus) {
        if (!window.Chart) { ['status', 'timeline', 'subs', 'items', 'age'].forEach(function (id) { var c = document.getElementById('ol-cn-' + id); if (c) c.textContent = 'Charts need Chart.js — the grid has every row.'; }); return; }
        var tick = { color: TEXT2, font: { size: 11 } };
        function base(horizontal, onPick, tip) {
            return {
                indexAxis: horizontal ? 'y' : 'x', responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
                plugins: { legend: { display: false }, tooltip: { callbacks: { label: tip || function (c) { return ' ' + fmt(c.parsed[horizontal ? 'x' : 'y']); } } } },
                scales: {
                    x: { grid: { display: !horizontal ? false : true, color: GRIDLINE }, ticks: horizontal ? Object.assign({ callback: function (v) { return big(v); } }, tick) : tick, border: { display: false } },
                    y: { grid: { display: horizontal ? false : true, color: GRIDLINE }, ticks: !horizontal ? Object.assign({ callback: function (v) { return big(v); } }, tick) : Object.assign({ autoSkip: false }, tick), border: { display: false } }
                },
                // deferred: the drill repaints the body and destroys this chart, which must not happen inside its own click handler
                onClick: function (ev, els) { if (els && els.length && onPick) { var i = els[0].index; setTimeout(function () { onPick(i); }, 0); } },
                onHover: function (ev, els) { var t = ev.native && ev.native.target; if (t) t.style.cursor = els && els.length && onPick ? 'pointer' : 'default'; }
            };
        }
        function bar(color) { return { backgroundColor: color, borderColor: '#ffffff', borderWidth: 1, borderRadius: 4, borderSkipped: 'start', maxBarThickness: 34 }; }
        function make(id, cfg) { var c = document.getElementById('ol-c-' + id); if (c) S.charts[id] = new window.Chart(c, cfg); }

        // 1 · expiry status (status colours, each named on the axis)
        var sIds = STATUS.map(function (s) { return s.id; }).filter(function (id) { return byStatus[id] && byStatus[id].rows; });
        make('status', { type: 'bar', data: { labels: sIds.map(function (id) { return statusOf(id).label; }), datasets: [Object.assign({ data: sIds.map(function (id) { return byStatus[id].qty; }) }, bar(sIds.map(function (id) { return statusOf(id).color; })))] },
            options: base(true, function (i) { WOL.drill('expiry_status', sIds[i], statusOf(sIds[i]).label); }, function (c) { var b = byStatus[sIds[c.dataIndex]]; return ' ' + fmt(c.parsed.x) + ' on hand · ' + Object.keys(b.lots).length + ' lots · ' + b.rows + ' rows'; }) });

        // 2 · expiry timeline: Expired, then the next 12 months (the months within 90 days amber), then Later
        var t = new Date(), months = [], expQty = 0, later = 0, mq = {};
        for (var i = 0; i < 12; i++) { var d = new Date(t.getFullYear(), t.getMonth() + i, 1); months.push(d.getFullYear() + '-' + pad2(d.getMonth() + 1)); }
        var lastM = months[months.length - 1];
        rows.forEach(function (r) {
            if (!r.exp_iso) return;
            if (r.days_to_expiry != null && r.days_to_expiry < 0) { expQty += r.onhand_primary_qty; return; }
            if (r.exp_month > lastM) { later += r.onhand_primary_qty; return; }
            mq[r.exp_month] = (mq[r.exp_month] || 0) + r.onhand_primary_qty;
        });
        var soonEnd = new Date(t.getTime() + 90 * 86400000), soonM = soonEnd.getFullYear() + '-' + pad2(soonEnd.getMonth() + 1);
        var tl = [{ k: 'EXPIRED', l: 'Expired', q: expQty, c: statusOf('EXPIRED').color }].concat(months.map(function (m) { return { k: m, l: monthLabel(m), q: mq[m] || 0, c: m <= soonM ? statusOf('EXPIRING <= 90 DAYS').color : BLUE }; }), [{ k: 'LATER', l: 'Later', q: later, c: BLUE }]);
        make('timeline', { type: 'bar', data: { labels: tl.map(function (x) { return x.l; }), datasets: [Object.assign({ data: tl.map(function (x) { return x.q; }) }, bar(tl.map(function (x) { return x.c; })))] },
            options: base(false, function (idx) {
                var x = tl[idx]; if (!x.q) return;
                if (x.k === 'EXPIRED') WOL.drill('expiry_status', 'EXPIRED', 'Expired');
                else if (x.k !== 'LATER') WOL.drill('exp_bucket', x.k, 'Expiring in ' + x.l);
            }) });
        var cn = document.getElementById('ol-cn-timeline');
        if (cn) cn.innerHTML = '<span class="ol-key"><i style="background:' + statusOf('EXPIRED').color + '"></i>Expired</span><span class="ol-key"><i style="background:' + statusOf('EXPIRING <= 90 DAYS').color + '"></i>Within 90 days</span><span class="ol-key"><i style="background:' + BLUE + '"></i>Later</span>';

        // 3 · subinventories (top 12 + Other)
        var sm = agg(rows, 'subinventory'), sk = Object.keys(sm).sort(function (a, b) { return sm[b] - sm[a]; }), top = sk.slice(0, 12), rest = sk.slice(12);
        var sl = top.map(function (k) { return { k: k, q: sm[k] }; });
        if (rest.length) sl.push({ k: null, l: 'Other (' + rest.length + ')', q: rest.reduce(function (a, k) { return a + sm[k]; }, 0) });
        make('subs', { type: 'bar', data: { labels: sl.map(function (x) { return x.l || x.k || '(none)'; }), datasets: [Object.assign({ data: sl.map(function (x) { return x.q; }) }, bar(BLUE))] },
            options: base(true, function (idx) { var x = sl[idx]; if (x.k != null) WOL.drill('subinventory', x.k, 'Subinventory ' + x.k); }) });

        // 4 · top items
        var im = {}, iu = {}, idsc = {};
        rows.forEach(function (r) { im[r.item_number] = (im[r.item_number] || 0) + r.onhand_primary_qty; iu[r.item_number] = r.primary_uom; idsc[r.item_number] = r.item_description; });
        var ik = Object.keys(im).sort(function (a, b) { return im[b] - im[a]; }).slice(0, 10);
        make('items', { type: 'bar', data: { labels: ik.map(function (k) { var d = String(idsc[k] || ''); return k + (d ? ' · ' + (d.length > 22 ? d.slice(0, 21) + '…' : d) : ''); }), datasets: [Object.assign({ data: ik.map(function (k) { return im[k]; }) }, bar(BLUE))] },
            options: base(true, function (idx) { WOL.drill('item_number', ik[idx], 'Item ' + ik[idx]); }, function (c) { var k = ik[c.dataIndex]; return ' ' + fmt(c.parsed.x) + ' ' + (iu[k] || ''); }) });

        // 5 · stock age by the first receipt
        var am = agg(rows, 'age_band'), ak = AGES.filter(function (a) { return am[a]; });
        make('age', { type: 'bar', data: { labels: ak, datasets: [Object.assign({ data: ak.map(function (a) { return am[a]; }) }, bar(BLUE))] },
            options: base(false, function (idx) { WOL.drill('age_band', ak[idx], 'Received ' + ak[idx] + ' ago'); }) });
    }

    // ─── grid ──────────────────────────────────────────────────────────────────
    var GROUPS = [
        { id: 'item_number', label: 'Item' }, { id: 'subinventory', label: 'Subinventory' },
        { id: 'expiry_status', label: 'Expiry status' }, { id: 'exp_month', label: 'Expiry month' }
    ];
    function columns() {
        return [
            { dataField: 'org_code', caption: 'Org', width: 70 },
            { dataField: 'item_number', caption: 'Item', width: 120 },
            { dataField: 'item_description', caption: 'Description', minWidth: 200 },
            { dataField: 'subinventory', caption: 'Subinventory', width: 115 },
            { dataField: 'locator_id', caption: 'Locator id', width: 100, visible: false },
            { dataField: 'revision', caption: 'Rev', width: 60, visible: false },
            { dataField: 'lot_number', caption: 'Lot', width: 130 },
            { dataField: 'parent_lot_number', caption: 'Parent lot', width: 110, visible: false },
            { dataField: 'supplier_lot_number', caption: 'Supplier lot', width: 120, visible: false },
            { dataField: 'lot_grade', caption: 'Grade', width: 70, visible: false },
            { dataField: 'orig_iso', caption: 'Origination', width: 100, dataType: 'string' },
            { dataField: 'exp_iso', caption: 'Expiry', width: 100, dataType: 'string', sortOrder: 'asc', calculateSortValue: function (r) { return r.exp_iso || '9999-12-31'; } },
            { dataField: 'days_to_expiry', caption: 'Days left', width: 85, dataType: 'number', alignment: 'right', cellTemplate: function (c, o) { var n = dom(c); if (n) n.innerHTML = daysBadge(o.value); } },
            { dataField: 'expiry_status', caption: 'Expiry status', width: 150, cellTemplate: function (c, o) { var n = dom(c); if (n) n.innerHTML = o.value ? pill(o.value) : ''; } },
            { dataField: 'onhand_primary_qty', caption: 'On hand', width: 105, dataType: 'number', customizeText: function (o) { return fmt(o.value); } },
            { dataField: 'primary_uom', caption: 'UOM', width: 65 },
            { dataField: 'onhand_secondary_qty', caption: 'Secondary qty', width: 110, dataType: 'number', visible: false, customizeText: function (o) { return fmt(o.value); } },
            { dataField: 'secondary_uom', caption: 'Sec. UOM', width: 80, visible: false },
            { dataField: 'owning_type', caption: 'Owning type', width: 95, visible: false },
            { dataField: 'rcv_iso', caption: 'First received', width: 110, dataType: 'string' },
            { dataField: 'age_days', caption: 'Age (days)', width: 90, dataType: 'number', visible: false },
            { dataField: 'exp_month', caption: 'Expiry month', width: 100, visible: false }
        ];
    }
    function gridHeight(el) { var top = el.getBoundingClientRect().top; return Math.max(360, (window.innerHeight || 900) - Math.max(top, 0) - 24); }
    function paintGroupBtns() {
        var g = document.getElementById('ol-groups'); if (!g) return;
        g.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.olGroup === S.group); });
    }
    function applyGroup() {
        if (!S.grid) return;
        S.grid.beginUpdate();
        try {
            GROUPS.forEach(function (g) { S.grid.columnOption(g.id, 'groupIndex', undefined); });
            if (S.group) S.grid.columnOption(S.group, 'groupIndex', 0);
        } finally { S.grid.endUpdate(); }
    }
    function paintGrid(body) {
        var rows = rowsInView(), counts = {};
        (S.drill ? (S.rows || []).filter(function (r) { return String(r[S.drill.f]) === String(S.drill.v); }) : (S.rows || [])).forEach(function (r) { counts[r.expiry_status] = (counts[r.expiry_status] || 0) + 1; });
        var chips = '<span class="ol-lbl">Expiry</span>' + STATUS.filter(function (s) { return counts[s.id]; }).map(function (s) {
            return '<button class="ol-chip ' + s.cls + (S.status === s.id ? ' on' : '') + '" data-ol-status="' + esc(s.id) + '"><i class="fas ' + s.icon + '"></i> ' + esc(s.label) + ' <span class="n">' + fmt(counts[s.id], 0) + '</span></button>';
        }).join('');
        var groups = '<span class="ol-lbl">Group by</span><span class="ol-seg sm" id="ol-groups">' + GROUPS.map(function (g) { return '<button data-ol-group="' + g.id + '">' + esc(g.label) + '</button>'; }).join('') + '</span>';
        var keep = body.querySelector('#ol-gridbox');
        if (!keep || !S.grid) {
            dropGrid();
            body.innerHTML = '<div class="ol-gbar"><div class="ol-chips" id="ol-chips"></div><div class="ol-grow"></div>' + groups + '</div><div class="ol-grid" id="ol-gridbox"></div>';
        }
        body.querySelector('#ol-chips').innerHTML = chips;
        paintGroupBtns();
        var el = body.querySelector('#ol-gridbox');
        if (!(window.jQuery && window.jQuery.fn && window.jQuery.fn.dxDataGrid)) { el.innerHTML = plainTable(rows); return; }
        if (S.grid) { S.grid.option('dataSource', rows); return; }
        el.innerHTML = '<div id="ol-dx"></div>';
        S.grid = window.jQuery('#ol-dx').dxDataGrid({
            dataSource: rows, columns: columns(), showBorders: true, showColumnLines: true, rowAlternationEnabled: true, hoverStateEnabled: true,
            allowColumnResizing: true, columnResizingMode: 'widget', allowColumnReordering: true, columnAutoWidth: false, wordWrapEnabled: false,
            filterRow: { visible: true }, headerFilter: { visible: true }, searchPanel: { visible: true, width: 240, placeholder: 'Search every column…' },
            groupPanel: { visible: true, emptyPanelText: 'Drag a column header here to group — Item, Subinventory, Lot, Expiry status …' }, grouping: { autoExpandAll: false },
            columnChooser: { enabled: true, mode: 'select' }, sorting: { mode: 'multiple' },
            scrolling: { mode: 'virtual', rowRenderingMode: 'virtual' }, paging: { pageSize: 200 },
            height: gridHeight(el),
            summary: {
                totalItems: [{ column: 'item_number', summaryType: 'count', displayFormat: '{0} rows' }, { column: 'onhand_primary_qty', summaryType: 'sum', customizeText: function (o) { return fmt(o.value); } }],
                groupItems: [{ column: 'item_number', summaryType: 'count', displayFormat: '{0} rows' }, { column: 'onhand_primary_qty', summaryType: 'sum', showInGroupFooter: false, alignByColumn: true, customizeText: function (o) { return fmt(o.value); } }]
            },
            onRowPrepared: function (e) { if (e.rowType === 'data' && e.data && e.data.expiry_status === 'EXPIRED') { var el = dom(e.rowElement); if (el) el.classList.add('ol-row-exp'); } },
            noDataText: 'No rows'
        }).dxDataGrid('instance');
        applyGroup();
    }
    function plainTable(rows) {
        var cols = columns().filter(function (c) { return c.visible !== false; });
        return '<div class="ol-plain"><table><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c.caption) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            rows.slice(0, 2000).map(function (r) {
                return '<tr>' + cols.map(function (c) {
                    var v = r[c.dataField];
                    return '<td' + (c.dataType === 'number' ? ' class="r"' : '') + '>' + (c.dataField === 'expiry_status' ? (v ? pill(v) : '') : c.dataField === 'days_to_expiry' ? daysBadge(v) : c.dataType === 'number' ? fmt(v) : esc(v)) + '</td>';
                }).join('') + '</tr>';
            }).join('') + '</tbody></table>' + (rows.length > 2000 ? '<div class="ol-dim pad">first 2,000 of ' + fmt(rows.length, 0) + ' rows — Excel has them all</div>' : '') + '</div>';
    }

    // ─── Excel, SQL ────────────────────────────────────────────────────────────
    /** The file as base64 without one huge string built by hand (FileReader does it natively). */
    function b64Of(buf) {
        return new Promise(function (resolve, reject) {
            var fr = new FileReader();
            fr.onload = function () { var t = String(fr.result || ''); resolve(t.slice(t.indexOf(',') + 1)); };
            fr.onerror = function () { reject(fr.error || new Error('could not read the file')); };
            fr.readAsDataURL(new Blob([buf]));
        });
    }
    /** A plain browser download to the Downloads folder — no dialog. */
    function download(name, buf) {
        var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        if (typeof saveAs === 'function') { saveAs(blob, name); return; }
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    }
    /**
     * Does this exe open the Save dialog safely? An exe built before the fix opened it inside WebView2's message
     * handler, which crashed the whole app; the fixed one answers hostCaps at once, an older one never answers.
     */
    function hostCaps() {
        if (S.caps) return S.caps;
        S.caps = host({ action: 'hostCaps' }, 2500).then(function (d) { return d || {}; }, function () { return {}; });
        return S.caps;
    }
    function saveBytes(name, buf) {
        if (!hosted()) { download(name, buf); return Promise.resolve(); }
        return hostCaps().then(function (caps) {
            if (caps.saveDialog !== 'deferred') {
                download(name, buf);
                note('Saved to your Downloads folder as ' + name + '. This copy of the app is older and would close on the Save dialog — update it to choose the folder.', 'info');
                return;
            }
            return b64Of(buf).then(function (b64) {
                return host({ action: 'saveFileAs', fileName: name, base64: b64, filter: 'Excel workbook (*.xlsx)|*.xlsx|All files (*.*)|*.*', title: 'Save on hand and lots' }, 600000);
            }).then(function (d) {
                if (d && d.cancelled) return;
                if (d && d.ok) note('Saved ' + (d.path || name), 'success'); else note('Could not save: ' + ((d && d.error) || 'the host did not save it'), 'error');
            });
        });
    }
    function excelBusy(on, n) {
        Array.prototype.forEach.call(document.querySelectorAll('[data-ol="excel"]'), function (b) {
            b.disabled = !!on;
            b.innerHTML = on ? '<i class="fas fa-spinner fa-spin"></i> Building' + (n ? ' ' + fmt(n, 0) + ' rows' : '') + '…' : '<i class="fas fa-file-excel"></i> Excel';
        });
    }
    function excel() {
        if (S.xl) return S.xl;                                   // a second click while the file is built does nothing
        if (!S.rows || !S.rows.length) { note('Run the query first.', 'info'); return Promise.resolve(); }
        if (!window.ExcelJS) { note('Excel needs ExcelJS — it did not load.', 'error'); return Promise.resolve(); }
        var p = S.ran || S.p, name = 'onhand-lots-' + S.pod + '-' + (p.org === '*' ? 'all' : p.org) + (p.sub ? '-' + p.sub : '') + '-' + new Date().toISOString().slice(0, 10) + '.xlsx';
        var wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Onhand and lots');
        var useGrid = S.view === 'grid' && S.grid && window.DevExpress && DevExpress.excelExporter;
        excelBusy(true, useGrid ? 0 : rowsInView().length);
        S.xl = new Promise(function (r) { setTimeout(r, 30); })   // let the button repaint before the work starts
            .then(function () {
                if (useGrid) return DevExpress.excelExporter.exportDataGrid({ component: S.grid, worksheet: ws, autoFilterEnabled: true });
                var cols = columns();
                ws.columns = cols.map(function (c) { return { header: c.caption, key: c.dataField, width: Math.max(10, Math.round((c.width || 160) / 7)) }; });
                rowsInView().forEach(function (r) { var o = {}; cols.forEach(function (c) { o[c.dataField] = r[c.dataField] == null ? '' : r[c.dataField]; }); ws.addRow(o); });
                ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
                ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
                ws.views = [{ state: 'frozen', ySplit: 1 }];
                ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
            })
            .then(function () { return wb.xlsx.writeBuffer(); })
            .then(function (buf) { excelBusy(false); return saveBytes(name, buf); })
            .catch(function (e) { note('Excel: ' + (e && e.message || e), 'error'); })
            .then(function () { S.xl = null; excelBusy(false); });
        return S.xl;
    }
    function showSql() {
        var sql = S.sql || fill(S.p), p = S.ran || S.p;
        var old = document.getElementById('ol-sqldlg'); if (old) old.remove();
        var d = document.createElement('div');
        d.id = 'ol-sqldlg'; d.className = 'ol-ov';
        var params = [['P_ORG_CODE', p.org === '*' ? '' : p.org], ['P_SUBINVENTORY', p.sub], ['P_ITEM_NUMBER', p.itemExact ? p.item : ''], ['P_ITEM_TEXT', !p.itemExact ? likeOf(p.item) : ''], ['P_LOT_NUMBER', p.lot], ['P_EXPIRES_BEFORE', p.exp]];
        d.innerHTML = '<div class="ol-dlg"><div class="ol-dh"><i class="fas fa-code"></i> The on-hand query <span class="ol-pod">' + esc(S.pod) + '</span><span class="ol-grow"></span><button class="ol-x" data-x>✕</button></div>' +
            '<div class="ol-db">' +
              '<div class="ol-kv"><b>Runs on</b><span>Fusion SQL — the app\'s BI Publisher query runner on ' + esc(S.pod) + ' (read-only)</span>' +
              '<b>Signed by</b><span>the app — the Fusion integration user of ARMODULE/fusion, the same user as every Fusion REST call (the page never holds the password)</span>' +
              (S.ran ? '<b>Last run</b><span>' + (S.busy ? 'running…' : S.err ? '<span class="ol-warn">failed — ' + esc(S.err) + '</span>' : esc(fmt((S.rows || []).length, 0)) + ' rows' + (S.ms ? ' in ' + fmt(S.ms / 1000, 1) + ' s' : '') + (S.at ? ' · ' + esc(S.at) : '') + (S.capped ? ' · cut at ' + fmt(MAX_ROWS, 0) : '')) + '</span>' : '<b>Last run</b><span>not run yet — this is what Run will send</span>') +
              '<b>Parameters</b><span>' + params.map(function (x) { return '<code>' + x[0] + '</code> = ' + (x[1] ? esc(lit(x[1])) : '<i>NULL</i>'); }).join(' · ') + '</span></div>' +
              '<pre class="ol-pre">' + esc(sql) + '</pre>' +
            '</div><div class="ol-df"><button class="ol-btn light" data-copy><i class="fas fa-copy"></i> Copy SQL</button><button class="ol-btn light" data-fsql><i class="fas fa-database"></i> Open in Fusion SQL</button><span class="ol-grow"></span><button class="ol-btn" data-x>Close</button></div></div>';
        document.body.appendChild(d);
        function close() { d.remove(); document.removeEventListener('keydown', key, true); }
        function key(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
        document.addEventListener('keydown', key, true);
        d.addEventListener('click', function (e) {
            if (e.target === d || e.target.closest('[data-x]')) { close(); return; }
            if (e.target.closest('[data-copy]')) { try { navigator.clipboard.writeText(sql).then(function () { note('SQL copied', 'success'); }); } catch (x) { /* no clipboard */ } return; }
            if (e.target.closest('[data-fsql]')) {
                // Fusion SQL restores its editor from fusionSql.editor (JSON) on start; opened in its own tab
                try { localStorage.setItem('fusionSql.editor', JSON.stringify(sql)); localStorage.setItem('fusionSql.tab', JSON.stringify('builder')); } catch (x) { /* storage full */ }
                try { window.open('../fusionsql/index.html', '_blank'); } catch (x) { /* blocked */ }
            }
        });
    }

    // ─── the tab: always there, the one the WMS opens on ───────────────────────
    /** The page is on screen. */
    function active() { var p = document.getElementById(PAGE); return !!(p && p.style.display !== 'none' && p.offsetParent !== null); }
    function wire() {
        // Fetch Trips has run (the button of Trip Management, a person's click or a script's)
        document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('#fetch-trips-btn')) S.tripsRead = true; }, true);
        // The WMS navigation: this page shown → draw it; Trip Management opened for the first time → read its trips
        // (app.js reads them by itself only when Trip Management is the page on screen at start, and the WMS opens here now)
        (function hook(n) {
            var orig = window.navigateToPage;
            if (typeof orig !== 'function') { if (n < 200) setTimeout(function () { hook(n + 1); }, 50); return; }
            if (orig.__ol) return;
            var wrapped = function (pageId) {
                var r = orig.apply(this, arguments);
                if (pageId === PAGE) { if (S.built) WOL.show(); }
                else if (pageId === 'trip-management' && !S.tripsRead) {
                    var b = document.getElementById('fetch-trips-btn'), prompt = window.WmsTripDatePrompt && WmsTripDatePrompt.state && WmsTripDatePrompt.state().open;
                    if (b && !b.disabled && !prompt) setTimeout(function () { if (!S.tripsRead && !b.disabled) b.click(); }, 0);
                }
                return r;
            };
            wrapped.__ol = true;
            window.navigateToPage = wrapped;
        })(0);
        // The toolbar's instance changes → this page reads the lists of that pod; the rows of the other pod go
        var disp = document.getElementById('current-instance-display');
        if (disp && window.MutationObserver) new MutationObserver(function () { if (S.built && pod() !== S.pod && active()) WOL.show(); }).observe(disp, { childList: true, characterData: true, subtree: true });
        // First paint once the login has shown the page (the instance is known then)
        var t0 = Date.now();
        (function ready() {
            if (document.body.classList.contains('auth-pending') && Date.now() - t0 < 600000) { setTimeout(ready, 500); return; }
            S.built = true;
            if (active()) WOL.show(true); else shell();
        })();
    }
    var rz = null;
    window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { var el = document.getElementById('ol-gridbox'); if (S.grid && el && active()) S.grid.option('height', gridHeight(el)); }, 200); });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(wire, 0); }); else setTimeout(wire, 0);
})();
