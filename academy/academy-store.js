/* Fusion Academy · host bridge, Fusion SQL, progress (window.ACS).
 *   Live labs run read-only SQL on the chosen pod through the app's Fusion SQL runner (host action fusionSqlExecute —
 *   the Fusion credentials stay in C#). Outside the app the labs show their SQL and say where they run.
 *   Progress is kept on this PC (localStorage academy.p.<LOGIN>) and, when the app's APEX gateway answers, in APEX so a
 *   trainer sees the team (apex_sql/103_fusion_academy.sql — the tables are created here on first use):
 *     WMS_ACADEMY_PROGRESS   one row per login × item (LESSON / QUIZ / EXAM / SCENARIO): status, score, detail
 *     WMS_ACADEMY_LANDSCAPE  the client's own systems (Hub2U, IIP, 3PL / WMS …): what flows, how, who owns the errors
 *   Reads never contain the gateway's refused words (UPDATE / DELETE / DBMS_ / UTL_). */
(function (root) {
    'use strict';
    var S = root.ACS = {};
    S.GW = 'https://g09254cbbf8e7af-graysprod.adb.eu-frankfurt-1.oraclecloudapps.com/ords/WKSP_GRAYSAPP/WAREHOUSEMANAGEMENT/ai';
    function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
    function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
    S.ls = function (k, d) { return lsGet('academy.' + k, d); };
    S.lsSet = function (k, v) { lsSet('academy.' + k, v); };
    S.user = function () { try { return (localStorage.getItem('username') || localStorage.getItem('wms_user') || sessionStorage.getItem('loggedInUser') || '').trim(); } catch (e) { return ''; } };
    S.key = function () { return (S.user() || 'GUEST').toUpperCase(); };
    S.loginPod = function () { try { return (sessionStorage.getItem('loggedInInstance') || localStorage.getItem('fusionInstance') || localStorage.getItem('instanceName') || 'PROD').toUpperCase() === 'TEST' ? 'TEST' : 'PROD'; } catch (e) { return 'PROD'; } };
    S.pod = function () { return S.ls('pod', null) || S.loginPod(); };
    S.setPod = function (p) { S.lsSet('pod', p === 'TEST' ? 'TEST' : 'PROD'); };

    // ── host bridge (own request ids) ─────────────────────────────
    var pending = {};
    S.hasHost = function () { return !!(root.chrome && root.chrome.webview); };
    S.host = function (action, payload, ms) {
        return new Promise(function (resolve, reject) {
            if (!S.hasHost()) { reject(new Error('Live labs run inside the Gray\'s WMS app — open Fusion Academy from its Home page.')); return; }
            var id = 'aca_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
            pending[id] = { resolve: resolve, reject: reject };
            root.chrome.webview.postMessage(Object.assign({ action: action, requestId: id, appUser: S.user() || 'ACADEMY' }, payload || {}));
            if (ms !== 0) setTimeout(function () { if (pending[id]) { delete pending[id]; reject(new Error(action + ' did not answer in time')); } }, ms || 180000);
        });
    };
    if (S.hasHost()) root.chrome.webview.addEventListener('message', function (ev) {
        var r = ev.data; if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { return; } }
        if (!r || !r.requestId || !pending[r.requestId]) return;
        if (/Progress$/.test(r.action || '')) return;
        var cb = pending[r.requestId]; delete pending[r.requestId];
        if (r.action === 'error') cb.reject(new Error((r.data && r.data.message) || r.message || 'Host error'));
        else if (r.action === 'restResponse') cb.resolve({ rest: true, ok: r.success !== false, status: r.statusCode, text: r.data });
        else cb.resolve(r.data == null ? r : r.data);
    });

    /** read-only SQL on the pod → {cols, rows (objects, upper-case keys), ms} */
    S.fusionSql = function (sql, rowLimit, pod) {
        var t0 = Date.now();
        return S.host('fusionSqlExecute', { sql: sql, rowLimit: rowLimit || 500, instance: pod || S.pod() }, 300000).then(function (r) {
            if (!r || !r.success) throw new Error((r && r.error) || 'Fusion SQL failed');
            var cols = (r.columns || []).map(function (c) { return String(c.name || c).toUpperCase(); });
            var rows = (r.rows || []).map(function (row) {
                if (!Array.isArray(row)) { var o = {}; Object.keys(row).forEach(function (k) { o[k.toUpperCase()] = row[k]; }); return o; }
                var x = {}; cols.forEach(function (c, i) { x[c] = row[i]; }); return x;
            });
            if (!cols.length && rows.length) cols = Object.keys(rows[0]);
            return { cols: cols, rows: rows, ms: Date.now() - t0 };
        });
    };

    // ── APEX gateway ──────────────────────────────────────────────
    function restOut(r) { var t = r && r.rest ? r.text : (typeof r === 'string' ? r : JSON.stringify(r)); var j = null; try { j = JSON.parse(t); } catch (e) { } return j; }
    S.gw = function (op, payload) {
        return S.host('executePost', { fullUrl: S.GW + '/' + op, body: JSON.stringify(Object.assign({ appUser: S.user() || 'ACADEMY' }, payload)) }, 60000).then(function (r) {
            var d = restOut(r);
            if (!d) throw new Error('Unexpected answer from the database API');
            if (d.success === false) throw new Error(d.error || d.message || 'Database API error');
            return d;
        });
    };
    S.rows = function (sql, max) {
        return S.gw('executequery', { sql: sql, maxRows: Math.min(max || 500, 1000) }).then(function (d) {
            var cols = (d.columns || []).map(function (c) { return String(c.name || c).toUpperCase(); });
            return (d.rows || []).map(function (r) {
                if (!Array.isArray(r)) { var o = {}; Object.keys(r).forEach(function (k) { o[k.toUpperCase()] = r[k]; }); return o; }
                var x = {}; cols.forEach(function (c, i) { x[c] = r[i]; }); return x;
            });
        });
    };
    S.write = function (sql) { return S.gw('executewrite', { sql: sql }); };
    var lit = S.lit = function (s, max) { if (s == null || s === '') return 'NULL'; s = String(s); if (max && s.length > max) s = s.slice(0, max); return "'" + s.replace(/'/g, "''") + "'"; };
    S.DDL = {
        WMS_ACADEMY_PROGRESS: "CREATE TABLE wms_academy_progress (app_user VARCHAR2(100) NOT NULL, item_type VARCHAR2(20) NOT NULL, item_id VARCHAR2(120) NOT NULL, course VARCHAR2(20), status VARCHAR2(20), score NUMBER, detail VARCHAR2(1000), machine VARCHAR2(100), changed_at DATE DEFAULT SYSDATE, CONSTRAINT wms_academy_progress_pk PRIMARY KEY (app_user, item_type, item_id))",
        WMS_ACADEMY_LANDSCAPE: "CREATE TABLE wms_academy_landscape (system_code VARCHAR2(40) PRIMARY KEY, name VARCHAR2(200), kind VARCHAR2(40), direction VARCHAR2(20), objects VARCHAR2(1000), channel VARCHAR2(400), frequency VARCHAR2(200), owner VARCHAR2(200), errors VARCHAR2(1000), notes VARCHAR2(2000), status VARCHAR2(20), changed_by VARCHAR2(100), changed_at DATE DEFAULT SYSDATE)"
    };
    var ensured = null;
    S.apexState = 'unknown';   // unknown | ok | off (no host / no answer)
    S.ensure = function () {
        if (ensured) return ensured;
        if (!S.hasHost()) { S.apexState = 'off'; return Promise.reject(new Error('No host')); }
        var names = Object.keys(S.DDL);
        ensured = S.rows("SELECT table_name AS T FROM user_tables WHERE table_name IN ('" + names.join("','") + "')", 10).then(function (r) {
            var have = {}; r.forEach(function (x) { have[String(x.T).toUpperCase()] = 1; });
            return names.filter(function (t) { return !have[t]; }).reduce(function (p, t) { return p.then(function () { return S.write(S.DDL[t]).catch(function (e) { if (!/ORA-00955/.test(e.message)) throw e; }); }); }, Promise.resolve());
        }).then(function () { S.apexState = 'ok'; }).catch(function (e) { ensured = null; S.apexState = 'off'; throw e; });
        return ensured;
    };

    // ── progress ──────────────────────────────────────────────────
    S.P = null;
    S.load = function () {
        S.P = lsGet('academy.p.' + S.key(), null) || { lessons: {}, cards: {}, exams: [], scen: {}, last: null, path: null };
        ['lessons', 'cards', 'scen'].forEach(function (k) { S.P[k] = S.P[k] || {}; });
        S.P.exams = S.P.exams || [];
        return S.P;
    };
    S.save = function () { lsSet('academy.p.' + S.key(), S.P); };
    var queue = {}, qTimer = null;
    function machine() { try { return localStorage.getItem('machineName') || ''; } catch (e) { return ''; } }
    /** keep one item in APEX (best effort: queued, merged, silent when APEX is not reachable) */
    S.sync = function (type, id, course, status, score, detail) {
        if (!S.hasHost() || !S.user()) return;
        queue[type + '|' + id] = { type: type, id: id, course: course, status: status, score: score, detail: detail };
        clearTimeout(qTimer); qTimer = setTimeout(flush, 1500);
    };
    function flush() {
        var items = Object.keys(queue).map(function (k) { return queue[k]; }); queue = {};
        if (!items.length) return;
        S.ensure().then(function () {
            return items.reduce(function (p, it) {
                return p.then(function () {
                    var u = lit(S.key(), 100);
                    return S.write('MERGE INTO wms_academy_progress t USING (SELECT ' + u + ' AS app_user, ' + lit(it.type, 20) + ' AS item_type, ' + lit(it.id, 120) + ' AS item_id FROM dual) s ' +
                        'ON (t.app_user = s.app_user AND t.item_type = s.item_type AND t.item_id = s.item_id) ' +
                        'WHEN MATCHED THEN UPDATE SET t.course = ' + lit(it.course, 20) + ', t.status = ' + lit(it.status, 20) + ', t.score = ' + (it.score == null || isNaN(+it.score) ? 'NULL' : +it.score) + ', t.detail = ' + lit(it.detail, 1000) + ', t.machine = ' + lit(machine(), 100) + ', t.changed_at = SYSDATE ' +
                        'WHEN NOT MATCHED THEN INSERT (app_user, item_type, item_id, course, status, score, detail, machine, changed_at) VALUES (s.app_user, s.item_type, s.item_id, ' + lit(it.course, 20) + ', ' + lit(it.status, 20) + ', ' + (it.score == null || isNaN(+it.score) ? 'NULL' : +it.score) + ', ' + lit(it.detail, 1000) + ', ' + lit(machine(), 100) + ', SYSDATE)');
                });
            }, Promise.resolve());
        }).catch(function () { /* progress stays on this PC */ });
    }
    /** my rows in APEX → merged into this PC's record (done wins, best score wins) */
    S.pull = function () {
        if (!S.hasHost() || !S.user()) return Promise.resolve(false);
        return S.ensure().then(function () {
            return S.rows("SELECT item_type AS T, item_id AS I, status AS S, score AS SC, TO_CHAR(changed_at, 'YYYY-MM-DD HH24:MI') AS AT FROM wms_academy_progress WHERE app_user = " + lit(S.key()) + " ORDER BY changed_at", 1000);
        }).then(function (rows) {
            var P = S.P, changed = false;
            rows.forEach(function (r) {
                if (r.T === 'LESSON') { var l = P.lessons[r.I] = P.lessons[r.I] || {}; if (r.S === 'DONE' && !l.done) { l.done = Date.parse(String(r.AT).replace(' ', 'T')) || Date.now(); changed = true; } if (!l.seen) { l.seen = l.done || Date.now(); changed = true; } }
                else if (r.T === 'QUIZ') { var q = P.lessons[r.I] = P.lessons[r.I] || {}; if (r.SC != null && (q.quiz == null || +r.SC > q.quiz)) { q.quiz = +r.SC; changed = true; } }
                else if (r.T === 'SCENARIO') { if (r.SC != null && (P.scen[r.I] == null || +r.SC > P.scen[r.I])) { P.scen[r.I] = +r.SC; changed = true; } }
            });
            if (changed) S.save();
            return changed;
        }).catch(function () { return false; });
    };
    /** everyone's progress (the team view) → [{user, lessons, quizAvg, exams, best, last}] */
    S.team = function () {
        return S.ensure().then(function () {
            return S.rows("SELECT app_user AS U, SUM(CASE WHEN item_type = 'LESSON' AND status = 'DONE' THEN 1 ELSE 0 END) AS L, " +
                "ROUND(AVG(CASE WHEN item_type = 'QUIZ' THEN score END)) AS Q, SUM(CASE WHEN item_type = 'EXAM' THEN 1 ELSE 0 END) AS E, " +
                "MAX(CASE WHEN item_type = 'EXAM' THEN score END) AS B, TO_CHAR(MAX(changed_at), 'YYYY-MM-DD HH24:MI') AS AT FROM wms_academy_progress GROUP BY app_user ORDER BY 2 DESC", 1000);
        }).then(function (r) { return r.map(function (x) { return { user: x.U, lessons: +x.L || 0, quiz: x.Q == null ? null : +x.Q, exams: +x.E || 0, best: x.B == null ? null : +x.B, last: x.AT }; }); });
    };
    S.teamLessons = function () {
        return S.ensure().then(function () { return S.rows("SELECT app_user AS U, item_id AS I, course AS C FROM wms_academy_progress WHERE item_type = 'LESSON' AND status = 'DONE' ORDER BY app_user", 1000); });
    };

    // ── the client's landscape (Hub2U, IIP, 3PL …) ────────────────
    S.LANDSCAPE_SEED = [
        { system_code: 'HUB2U', name: 'Hub2U', kind: 'Integration hub', direction: 'BOTH', objects: 'Items, on-hand, inventory transactions (to confirm)', channel: 'To confirm (OIC / REST / FBDI / files)', frequency: 'To confirm', owner: 'To confirm', errors: 'Where do rejected messages land, and who reprocesses them?', notes: 'Fill in from the integration specification.', status: 'TO_CONFIRM' },
        { system_code: 'IIP', name: 'IIP', kind: 'Integration platform', direction: 'BOTH', objects: 'To confirm', channel: 'To confirm', frequency: 'To confirm', owner: 'To confirm', errors: 'To confirm', notes: 'Fill in from the integration specification.', status: 'TO_CONFIRM' },
        { system_code: '3PL_WMS', name: '3PL / external WMS', kind: 'Warehouse', direction: 'BOTH', objects: 'Outbound: shipment requests / expected receipts. Inbound: ship confirmations, receipts, adjustments, stock snapshot', channel: 'To confirm', frequency: 'To confirm', owner: 'To confirm', errors: 'Inventory: pending transactions; Receiving: receipts interface; Shipping: shipment interface', notes: 'Reconcile Fusion on-hand with the 3PL stock file daily (Simulators › Stock reconciliation).', status: 'TO_CONFIRM' },
        { system_code: 'DOWNSTREAM', name: 'Downstream applications', kind: 'Consumers', direction: 'OUT', objects: 'Item master, prices, on-hand / availability, costs', channel: 'BI Publisher extracts, OTBI, REST, business events (to confirm)', frequency: 'To confirm', owner: 'To confirm', errors: 'To confirm', notes: '', status: 'TO_CONFIRM' }
    ];
    S.landscape = {
        local: function () { return S.ls('landscape', null) || S.LANDSCAPE_SEED.map(function (x) { return Object.assign({}, x); }); },
        keepLocal: function (rows) { S.lsSet('landscape', rows); },
        list: function () {
            if (!S.hasHost()) return Promise.resolve({ rows: S.landscape.local(), src: 'this browser' });
            return S.ensure().then(function () { return S.rows('SELECT system_code, name, kind, direction, objects, channel, frequency, owner, errors, notes, status, changed_by, TO_CHAR(changed_at, \'YYYY-MM-DD HH24:MI\') AS changed FROM wms_academy_landscape ORDER BY system_code', 200); })
                .then(function (rows) {
                    if (!rows.length) return { rows: S.landscape.local(), src: 'starter list (not saved in APEX yet)' };
                    var out = rows.map(function (r) { var o = {}; Object.keys(r).forEach(function (k) { o[k.toLowerCase()] = r[k]; }); return o; });
                    S.landscape.keepLocal(out);
                    return { rows: out, src: 'APEX' };
                }).catch(function () { return { rows: S.landscape.local(), src: 'this PC (APEX did not answer)' }; });
        },
        save: function (r) {
            var rows = S.landscape.local().filter(function (x) { return x.system_code !== r.system_code; }); rows.push(r); S.landscape.keepLocal(rows);
            if (!S.hasHost()) return Promise.resolve('this browser');
            var cols = ['name', 'kind', 'direction', 'objects', 'channel', 'frequency', 'owner', 'errors', 'notes', 'status'], max = { name: 200, kind: 40, direction: 20, objects: 1000, channel: 400, frequency: 200, owner: 200, errors: 1000, notes: 2000, status: 20 };
            return S.ensure().then(function () {
                return S.write('MERGE INTO wms_academy_landscape t USING (SELECT ' + lit(r.system_code, 40) + ' AS system_code FROM dual) s ON (t.system_code = s.system_code) ' +
                    'WHEN MATCHED THEN UPDATE SET ' + cols.map(function (c) { return 't.' + c + ' = ' + lit(r[c], max[c]); }).join(', ') + ', t.changed_by = ' + lit(S.key(), 100) + ', t.changed_at = SYSDATE ' +
                    'WHEN NOT MATCHED THEN INSERT (system_code, ' + cols.join(', ') + ', changed_by, changed_at) VALUES (s.system_code, ' + cols.map(function (c) { return lit(r[c], max[c]); }).join(', ') + ', ' + lit(S.key(), 100) + ', SYSDATE)');
            }).then(function () { return 'APEX'; });
        }
    };
})(typeof window !== 'undefined' ? window : globalThis);
