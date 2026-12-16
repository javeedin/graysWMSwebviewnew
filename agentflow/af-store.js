// ============================================================================
// Agent Flow — APEX storage (window.AFS), tables created / upgraded by the page (DDL also in apex_sql/104_agent_flow.sql)
// ============================================================================
//   WMS_AI_FLOWS       one row per flow: the definition (JSON CLOB), version, schedule, next / last run
//   WMS_AI_FLOW_RUNS   one row per run: status RUNNING / WAITING / OK / FAILED / CANCELLED / INTERRUPTED / SKIPPED,
//                      trigger, PC, heartbeat, steps, cost, error, the trace and the saved state (variables + loop
//                      frames) so a run can carry on on another PC after a person answers
//   WMS_AI_FLOW_TASKS  people steps (approval / form / review) any PC can answer
//   WMS_AI_FLOW_MEMORY the Memory node (flow × key)
//   WMS_AI_FLOW_LEASE  one PC runs the schedules at a time (MERGE … WHERE lease_until < SYSDATE OR holder = me)
// CLOBs: JSON with every non-ASCII character escaped (\uXXXX), so one character = one byte: written as TO_CLOB literals
// of ≤ 3,800 bytes (quotes counted twice), read back in 3,900-character pieces and checked against LENGTH().
// Reads never contain the words the query gateway refuses (UPDATE / DELETE …): new columns are changed_* / ended_on.
// Times are this PC's local clock (TO_DATE of a local stamp) — the PCs share one time zone; the lease uses SYSDATE.
// ============================================================================
(function () {
    'use strict';
    var H = window.AFH, AFS = {};

    /** UTF-8 length — what an Oracle VARCHAR2(n) counts (byte semantics): é = 2 bytes, an em dash or € = 3, an emoji = 4. */
    AFS.utf8Len = function (s) {
        s = String(s == null ? '' : s); var n = 0;
        for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); if (c < 0x80) n += 1; else if (c < 0x800) n += 2; else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) { n += 4; i++; } else n += 3; }
        return n;
    };
    /** Cuts text to at most maxBytes UTF-8 bytes, never inside a character, ending with … when it was cut. */
    AFS.fit = function (s, maxBytes) {
        s = String(s == null ? '' : s);
        if (!maxBytes || AFS.utf8Len(s) <= maxBytes) return s;
        var room = Math.max(0, maxBytes - 3), n = 0, i = 0;
        while (i < s.length) {
            var c = s.charCodeAt(i), pair = c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length, b = c < 0x80 ? 1 : c < 0x800 ? 2 : pair ? 4 : 3;
            if (n + b > room) break;
            n += b; i += pair ? 2 : 1;
        }
        return s.slice(0, i) + '\u2026';
    };
    /** A SQL text literal; max = the column size in BYTES (VARCHAR2 counts bytes, so 1,000 characters with dashes or accents did not fit). */
    AFS.lit = function (s, max) { if (s == null || s === '') return 'NULL'; s = AFS.fit(s, max); return "'" + s.replace(/'/g, "''") + "'"; };
    AFS.num = function (n) { return n == null || n === '' || isNaN(+n) ? 'NULL' : String(+n); };
    AFS.date = function (d) { if (!d) return 'NULL'; var s = d instanceof Date ? window.AFE.stamp(d) : String(d).replace('T', ' ').slice(0, 19); if (s.length === 16) s += ':00'; if (s.length === 10) s += ' 00:00:00'; return "TO_DATE('" + s + "', 'YYYY-MM-DD HH24:MI:SS')"; };
    AFS.now = function () { return AFS.date(new Date()); };
    var D = function (col) { return "TO_CHAR(" + col + ", 'YYYY-MM-DD HH24:MI:SS')"; };
    /** JSON with every non-ASCII character escaped — stored byte = character. */
    AFS.ascii = function (v) { return (typeof v === 'string' ? v : JSON.stringify(v == null ? null : v)).replace(/[\u007f-￿]/g, function (c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); }); };
    function pieces(s) { var out = [], i = 0; while (i < s.length) { var j = i, b = 0; while (j < s.length && b < 3800) { b += s.charCodeAt(j) === 39 ? 2 : 1; j++; } out.push(s.slice(i, j)); i = j; } return out; }
    function litC(p) { return "TO_CLOB('" + p.replace(/'/g, "''") + "')"; }

    /** Writes a CLOB of one row (ASCII text): the first ~15 KB in one statement, the rest appended, then LENGTH() checked. */
    AFS.writeClob = function (table, col, where, text) {
        text = AFS.ascii(text == null ? '' : String(text));
        var ps = pieces(text), groups = [];
        for (var i = 0; i < ps.length; i += 4) groups.push(ps.slice(i, i + 4));
        var first = groups.length ? groups[0].map(litC).join(' || ') : 'EMPTY_CLOB()';
        var p = H.write('UPDATE ' + table + ' SET ' + col + ' = ' + first + ' WHERE ' + where);
        groups.slice(1).forEach(function (g) { p = p.then(function () { return H.write('UPDATE ' + table + ' SET ' + col + ' = ' + col + ' || ' + g.map(litC).join(' || ') + ' WHERE ' + where); }); });
        return p.then(function () { return H.rows('SELECT NVL(LENGTH(' + col + '), 0) AS L FROM ' + table + ' WHERE ' + where, 2); }).then(function (r) {
            var got = r.length ? +r[0].L || 0 : -1;
            if (got !== text.length) throw new Error('APEX kept ' + (got < 0 ? 'no row' : got + ' characters') + ' of the ' + text.length + ' written to ' + table + '.' + col + '.');
            return got;
        });
    };
    /** Reads a CLOB of one row (3,900-character pieces, 60 per query). */
    AFS.readClob = function (table, col, where) {
        return H.rows('SELECT NVL(LENGTH(' + col + '), 0) AS L FROM ' + table + ' WHERE ' + where, 2).then(function (r) {
            if (!r.length) return null;
            var len = +r[0].L || 0; if (!len) return '';
            var calls = [], P = 3900, PER = 60;
            for (var s = 1; s <= len; s += P * PER) calls.push(s);
            var out = '';
            return calls.reduce(function (pr, s0) {
                return pr.then(function () {
                    var cols = []; for (var k = 0; k < PER && s0 + k * P <= len; k++) cols.push('TO_CHAR(SUBSTR(' + col + ', ' + (s0 + k * P) + ', ' + P + ')) AS P' + k);
                    return H.rows('SELECT ' + cols.join(', ') + ' FROM ' + table + ' WHERE ' + where, 2).then(function (rows) { var x = rows[0] || {}; for (var k = 0; k < cols.length; k++) out += x['P' + k] == null ? '' : x['P' + k]; });
                });
            }, Promise.resolve()).then(function () {
                if (out.length !== len) throw new Error(table + '.' + col + ' came back damaged from APEX (' + out.length + ' of ' + len + ' characters).');
                return out;
            });
        });
    };
    AFS.readJson = function (table, col, where) { return AFS.readClob(table, col, where).then(function (t) { if (!t) return null; try { return JSON.parse(t); } catch (e) { throw new Error(table + '.' + col + ' is not valid JSON.'); } }); };

    // ── tables ──────────────────────────────────────────────────────────────
    AFS.TABLES = {
        WMS_AI_FLOWS: {
            create: 'CREATE TABLE wms_ai_flows (id NUMBER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, flow_key VARCHAR2(100) NOT NULL UNIQUE, name VARCHAR2(200) NOT NULL, description VARCHAR2(1000), definition CLOB, active VARCHAR2(1) DEFAULT \'Y\', created_by VARCHAR2(100), created_on DATE DEFAULT SYSDATE)',
            cols: { DESCRIPTION: 'VARCHAR2(1000)', ACTIVE: "VARCHAR2(1) DEFAULT 'Y'", CREATED_BY: 'VARCHAR2(100)', CREATED_ON: 'DATE', CHANGED_BY: 'VARCHAR2(100)', CHANGED_ON: 'DATE', VERSION_NO: 'NUMBER DEFAULT 1', FOLDER: 'VARCHAR2(100)', TAGS: 'VARCHAR2(400)',
                SCHED_JSON: 'VARCHAR2(2000)', SCHED_ON: "VARCHAR2(1) DEFAULT 'N'", NEXT_RUN: 'DATE', LAST_RUN: 'DATE', LAST_STATUS: 'VARCHAR2(20)', NODE_COUNT: 'NUMBER' }
        },
        WMS_AI_FLOW_RUNS: {
            create: 'CREATE TABLE wms_ai_flow_runs (id NUMBER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, run_key VARCHAR2(40), flow_key VARCHAR2(100), run_by VARCHAR2(100), started_on DATE, status VARCHAR2(20), steps NUMBER, trace CLOB)',
            cols: { RUN_KEY: 'VARCHAR2(40)', FLOW_KEY: 'VARCHAR2(100)', RUN_BY: 'VARCHAR2(100)', STARTED_ON: 'DATE', STATUS: 'VARCHAR2(20)', STEPS: 'NUMBER', TRACE: 'CLOB',
                FLOW_NAME: 'VARCHAR2(200)', FLOW_VERSION: 'NUMBER', TRIG: 'VARCHAR2(20)', ENDED_ON: 'DATE', MS: 'NUMBER', PC: 'VARCHAR2(200)', HB: 'DATE', ERROR_TEXT: 'VARCHAR2(2000)',
                CUR_NODE: 'VARCHAR2(60)', WAIT_TASK: 'VARCHAR2(40)', STATE_JSON: 'CLOB', OUTPUT_TEXT: 'VARCHAR2(4000)', COST: 'NUMBER', CANCEL_REQ: 'VARCHAR2(1)', PARENT_RUN: 'VARCHAR2(40)', FAILED_NODE: 'VARCHAR2(60)' },
            index: 'CREATE INDEX wms_ai_flow_runs_k ON wms_ai_flow_runs (run_key)'
        },
        WMS_AI_FLOW_TASKS: {
            create: 'CREATE TABLE wms_ai_flow_tasks (task_key VARCHAR2(40) PRIMARY KEY, run_key VARCHAR2(40), flow_key VARCHAR2(100), flow_name VARCHAR2(200), node_id VARCHAR2(60), node_title VARCHAR2(200), kind VARCHAR2(20), title VARCHAR2(400), message VARCHAR2(4000), assignees VARCHAR2(1000), status VARCHAR2(20), payload CLOB, response CLOB, decided_by VARCHAR2(100), decided_on DATE, comment_text VARCHAR2(2000), created_on DATE, created_by VARCHAR2(100), due_on DATE, pc VARCHAR2(200))',
            cols: {}
        },
        WMS_AI_FLOW_MEMORY: {
            create: 'CREATE TABLE wms_ai_flow_memory (flow_key VARCHAR2(100) NOT NULL, mem_key VARCHAR2(200) NOT NULL, mem_value VARCHAR2(4000), changed_on DATE, changed_by VARCHAR2(100), CONSTRAINT wms_ai_flow_memory_pk PRIMARY KEY (flow_key, mem_key))',
            cols: {}
        },
        WMS_AI_FLOW_LEASE: {
            create: 'CREATE TABLE wms_ai_flow_lease (lease_key VARCHAR2(60) PRIMARY KEY, holder VARCHAR2(200), lease_until DATE, tick_on DATE)',
            cols: {}
        }
    };
    var ensured = null;
    AFS.ensure = function () {
        if (ensured) return ensured;
        var names = Object.keys(AFS.TABLES);
        ensured = H.rows("SELECT table_name AS T, column_name AS C FROM user_tab_columns WHERE table_name IN (" + names.map(function (n) { return "'" + n + "'"; }).join(', ') + ")", 2000).then(function (rows) {
            var have = {}; rows.forEach(function (r) { (have[r.T] = have[r.T] || {})[r.C] = true; });
            var steps = [], made = [];
            names.forEach(function (t) {
                var spec = AFS.TABLES[t], isNew = !have[t];
                if (isNew) {
                    // a new table: the CREATE has the first columns; the others are added right after
                    steps.push(spec.create); if (spec.index) steps.push(spec.index); made.push(t);
                    have[t] = {}; (spec.create.match(/[(,]\s*([a-z_]+)\s+(?:NUMBER|VARCHAR2|CLOB|DATE)/gi) || []).forEach(function (m) { have[t][m.replace(/^[(,]\s*/, '').split(/\s+/)[0].toUpperCase()] = true; });
                }
                Object.keys(spec.cols).forEach(function (c) { if (!have[t][c]) steps.push('ALTER TABLE ' + t.toLowerCase() + ' ADD (' + c.toLowerCase() + ' ' + spec.cols[c] + ')'); });
                if (!isNew && spec.index && !have[t].RUN_KEY) steps.push(spec.index);
            });
            return steps.reduce(function (p, s) { return p.then(function () { return H.write(s).catch(function (e) { if (!/ORA-0(0955|1430|1408)/.test(e.message)) throw new Error('Could not prepare the Agent Flow tables: ' + e.message + ' — or run apex_sql/104_agent_flow.sql once.'); }); }); }, Promise.resolve()).then(function () { return { created: made, changed: steps.length }; });
        }).catch(function (e) { ensured = null; throw e; });
        return ensured;
    };

    // ── flows ───────────────────────────────────────────────────────────────
    function flowRow(r) {
        var s = null; try { s = r.SCHED_JSON ? JSON.parse(r.SCHED_JSON) : null; } catch (e) { }
        return { key: r.FLOW_KEY, name: r.NAME, description: r.DESCRIPTION || '', active: r.ACTIVE !== 'N', version: +r.VERSION_NO || 1, folder: r.FOLDER || '', tags: r.TAGS || '',
            sched: s, schedOn: r.SCHED_ON === 'Y', nextRun: r.NEXT_RUN || '', lastRun: r.LAST_RUN || '', lastStatus: r.LAST_STATUS || '', changedBy: r.CHANGED_BY || r.CREATED_BY || '', changedOn: r.CHANGED_ON || r.CREATED_ON || '', nodes: +r.NODE_COUNT || 0 };
    }
    var FLOW_COLS = 'flow_key, name, description, active, NVL(version_no, 1) AS version_no, folder, tags, sched_json, sched_on, ' + D('next_run') + ' AS next_run, ' + D('last_run') + ' AS last_run, last_status, changed_by, created_by, ' + D('changed_on') + ' AS changed_on, ' + D('created_on') + ' AS created_on, node_count';
    AFS.flows = {
        list: function () { return H.rows('SELECT ' + FLOW_COLS + ' FROM wms_ai_flows ORDER BY LOWER(name)', 2000).then(function (r) { return r.map(flowRow); }); },
        meta: function (key) { return H.rows('SELECT ' + FLOW_COLS + ' FROM wms_ai_flows WHERE flow_key = ' + AFS.lit(key), 2).then(function (r) { return r.length ? flowRow(r[0]) : null; }); },
        get: function (key) {
            return AFS.flows.meta(key).then(function (m) {
                if (!m) throw new Error('Flow ' + key + ' was not found.');
                return AFS.readClob('wms_ai_flows', 'definition', 'flow_key = ' + AFS.lit(key)).then(function (t) {
                    var def = { nodes: [], edges: [] }; if (t) { try { def = JSON.parse(t); } catch (e) { throw new Error('The stored flow is not valid JSON.'); } }
                    m.def = def; return m;
                });
            });
        },
        /** Saves meta + definition; refuses when someone saved a newer version since `baseVersion` (unless force). */
        save: function (f, opts) {
            opts = opts || {};
            // the full description goes into the definition CLOB too — the DESCRIPTION column (1,000 bytes) keeps what fits, for the list
            var key = f.key, def = { nodes: f.nodes, edges: f.edges, settings: f.settings || {}, description: f.description || '' }, user = H.user();
            return AFS.flows.meta(key).then(function (m) {
                if (m && f.isNew && !opts.force) throw Object.assign(new Error('A flow with the key "' + key + '" already exists.'), { exists: true });
                if (m && !f.isNew && f.version && m.version > f.version && !opts.force) throw Object.assign(new Error(m.changedBy + ' saved a newer version (' + m.version + ') on ' + m.changedOn + ' after you opened it.'), { conflict: m });
                var ver = (m ? m.version : 0) + 1, where = 'flow_key = ' + AFS.lit(key);
                var sql = m
                    ? 'UPDATE wms_ai_flows SET name = ' + AFS.lit(f.name, 200) + ', description = ' + AFS.lit(f.description, 1000) + ', folder = ' + AFS.lit(f.folder, 100) + ', tags = ' + AFS.lit(f.tags, 400) + ', version_no = ' + ver + ', node_count = ' + (f.nodes || []).length + ', changed_by = ' + AFS.lit(user) + ', changed_on = ' + AFS.now() + ' WHERE ' + where
                    : 'INSERT INTO wms_ai_flows (flow_key, name, description, folder, tags, definition, active, version_no, node_count, created_by, created_on, changed_by, changed_on, sched_on) VALUES (' + [AFS.lit(key), AFS.lit(f.name || key, 200), AFS.lit(f.description, 1000), AFS.lit(f.folder, 100), AFS.lit(f.tags, 400), 'EMPTY_CLOB()', "'Y'", ver, (f.nodes || []).length, AFS.lit(user), AFS.now(), AFS.lit(user), AFS.now(), "'N'"].join(', ') + ')';
                return H.write(sql).then(function () { return AFS.writeClob('wms_ai_flows', 'definition', where, JSON.stringify(def)); }).then(function () { return ver; });
            });
        },
        del: function (key) { return H.write('DELETE FROM wms_ai_flows WHERE flow_key = ' + AFS.lit(key)); },
        setSched: function (key, sched, on, next) {
            return H.write('UPDATE wms_ai_flows SET sched_json = ' + AFS.lit(sched ? JSON.stringify(sched) : '', 2000) + ', sched_on = ' + (on ? "'Y'" : "'N'") + ', next_run = ' + (on && next ? AFS.date(next) : 'NULL') + ', changed_by = ' + AFS.lit(H.user()) + ', changed_on = ' + AFS.now() + ' WHERE flow_key = ' + AFS.lit(key));
        },
        /** Moves next_run forward only if nobody else did (the scheduler's claim) → true when this PC won. */
        claimNext: function (key, oldNext, newNext) {
            var cond = oldNext ? 'next_run = ' + AFS.date(oldNext) : 'next_run IS NULL';
            return H.write('UPDATE wms_ai_flows SET next_run = ' + (newNext ? AFS.date(newNext) : 'NULL') + ' WHERE flow_key = ' + AFS.lit(key) + " AND sched_on = 'Y' AND " + cond).then(function (d) {
                if (d && d.rowsAffected != null) return +d.rowsAffected === 1;
                return AFS.flows.meta(key).then(function (m) { return !!m && m.nextRun === (newNext ? window.AFE.stamp(newNext) : ''); });
            });
        },
        lastRun: function (key, status) { return H.write('UPDATE wms_ai_flows SET last_run = ' + AFS.now() + ', last_status = ' + AFS.lit(status, 20) + ' WHERE flow_key = ' + AFS.lit(key)).catch(function () { }); }
    };

    // ── runs ────────────────────────────────────────────────────────────────
    var RUN_COLS = 'run_key, flow_key, flow_name, flow_version, run_by, trig, status, steps, ' + D('started_on') + ' AS started_on, ' + D('ended_on') + ' AS ended_on, ms, pc, ' + D('hb') + ' AS hb, error_text, cur_node, wait_task, output_text, cost, cancel_req, parent_run, failed_node';
    function runRow(r) {
        return { key: r.RUN_KEY, flowKey: r.FLOW_KEY, flowName: r.FLOW_NAME || r.FLOW_KEY, flowVersion: +r.FLOW_VERSION || 0, by: r.RUN_BY || '', trigger: r.TRIG || 'MANUAL', status: r.STATUS || '', steps: +r.STEPS || 0,
            started: r.STARTED_ON || '', ended: r.ENDED_ON || '', ms: r.MS == null ? null : +r.MS, pc: r.PC || '', hb: r.HB || '', error: r.ERROR_TEXT || '', node: r.CUR_NODE || '', task: r.WAIT_TASK || '',
            output: r.OUTPUT_TEXT || '', cost: r.COST == null ? 0 : +r.COST, cancel: r.CANCEL_REQ === 'Y', parent: r.PARENT_RUN || '', failedNode: r.FAILED_NODE || '' };
    }
    AFS.runs = {
        insert: function (r) {
            return H.write('INSERT INTO wms_ai_flow_runs (run_key, flow_key, flow_name, flow_version, run_by, trig, status, steps, started_on, pc, hb, parent_run, cost) VALUES (' +
                [AFS.lit(r.key), AFS.lit(r.flowKey, 100), AFS.lit(r.flowName, 200), AFS.num(r.flowVersion), AFS.lit(r.by, 100), AFS.lit(r.trigger, 20), AFS.lit(r.status || 'RUNNING', 20), '0', AFS.date(r.startedAt || new Date()), AFS.lit(r.pc, 200), AFS.now(), AFS.lit(r.parent, 40), '0'].join(', ') + ')');
        },
        /** fields: status, steps, node, task, error, output, cost, ms, ended, failedNode, cancel (null to clear) — always bumps the heartbeat. */
        set: function (key, f) {
            var s = ['hb = ' + AFS.now()];
            if (f.status != null) s.push('status = ' + AFS.lit(f.status, 20));
            if (f.steps != null) s.push('steps = ' + AFS.num(f.steps));
            if (f.node !== undefined) s.push('cur_node = ' + AFS.lit(f.node, 60));
            if (f.task !== undefined) s.push('wait_task = ' + AFS.lit(f.task, 40));
            if (f.error !== undefined) s.push('error_text = ' + AFS.lit(f.error, 2000));
            if (f.output !== undefined) s.push('output_text = ' + AFS.lit(f.output, 3900));
            if (f.cost != null) s.push('cost = ' + AFS.num(f.cost));
            if (f.ms != null) s.push('ms = ' + AFS.num(f.ms));
            if (f.ended) s.push('ended_on = ' + AFS.now());
            if (f.failedNode !== undefined) s.push('failed_node = ' + AFS.lit(f.failedNode, 60));
            if (f.pc) s.push('pc = ' + AFS.lit(f.pc, 200));
            if (f.cancel !== undefined) s.push('cancel_req = ' + (f.cancel ? "'Y'" : 'NULL'));
            return H.write('UPDATE wms_ai_flow_runs SET ' + s.join(', ') + ' WHERE run_key = ' + AFS.lit(key));
        },
        saveTrace: function (key, trace) { return AFS.writeClob('wms_ai_flow_runs', 'trace', 'run_key = ' + AFS.lit(key), JSON.stringify(trace || [])); },
        saveState: function (key, state) { return AFS.writeClob('wms_ai_flow_runs', 'state_json', 'run_key = ' + AFS.lit(key), JSON.stringify(state || {})); },
        list: function (o) {
            o = o || {};
            var w = ['started_on >= ' + AFS.date(new Date(Date.now() - (o.days || 7) * 86400000))];
            if (o.flow) w.push('flow_key = ' + AFS.lit(o.flow));
            if (o.status) w.push('status = ' + AFS.lit(o.status));
            return H.rows('SELECT * FROM (SELECT ' + RUN_COLS + ' FROM wms_ai_flow_runs WHERE ' + w.join(' AND ') + ' AND run_key IS NOT NULL ORDER BY started_on DESC) WHERE ROWNUM <= ' + (o.max || 1000), o.max || 1000).then(function (r) { return r.map(runRow); });
        },
        meta: function (key) { return H.rows('SELECT ' + RUN_COLS + ' FROM wms_ai_flow_runs WHERE run_key = ' + AFS.lit(key), 2).then(function (r) { return r.length ? runRow(r[0]) : null; }); },
        get: function (key) {
            return AFS.runs.meta(key).then(function (m) {
                if (!m) return null;
                var w = 'run_key = ' + AFS.lit(key);
                return AFS.readJson('wms_ai_flow_runs', 'trace', w).catch(function () { return []; }).then(function (t) { m.trace = t || []; return AFS.readJson('wms_ai_flow_runs', 'state_json', w).catch(function () { return null; }); }).then(function (s) { m.state = s; return m; });
            });
        },
        /** Takes a run over for this PC (a WAITING / INTERRUPTED / FAILED run nobody else is running) → true when claimed. */
        claim: function (key, pc, staleBefore) {
            return H.write('UPDATE wms_ai_flow_runs SET status = \'RUNNING\', pc = ' + AFS.lit(pc, 200) + ', hb = ' + AFS.now() + ', cancel_req = NULL WHERE run_key = ' + AFS.lit(key) +
                " AND (status IN ('INTERRUPTED', 'FAILED', 'CANCELLED') OR (status IN ('WAITING', 'RUNNING') AND (hb IS NULL OR hb < " + AFS.date(staleBefore) + ' OR pc = ' + AFS.lit(pc, 200) + ')))').then(function (d) {
                if (d && d.rowsAffected != null) return +d.rowsAffected === 1;
                return AFS.runs.meta(key).then(function (m) { return !!m && m.pc === pc && m.status === 'RUNNING'; });
            });
        },
        cancelRequested: function (keys) {
            if (!keys.length) return Promise.resolve({});
            return H.rows("SELECT run_key, cancel_req FROM wms_ai_flow_runs WHERE run_key IN (" + keys.map(function (k) { return AFS.lit(k); }).join(', ') + ")", 200).then(function (r) { var o = {}; r.forEach(function (x) { if (x.CANCEL_REQ === 'Y') o[x.RUN_KEY] = true; }); return o; });
        },
        del: function (key) { return H.write('DELETE FROM wms_ai_flow_runs WHERE run_key = ' + AFS.lit(key)); }
    };

    // ── people steps ────────────────────────────────────────────────────────
    var TASK_COLS = 'task_key, run_key, flow_key, flow_name, node_id, node_title, kind, title, message, assignees, status, decided_by, ' + D('decided_on') + ' AS decided_on, comment_text, ' + D('created_on') + ' AS created_on, created_by, ' + D('due_on') + ' AS due_on, pc';
    function taskRow(r) { return { key: r.TASK_KEY, run: r.RUN_KEY, flowKey: r.FLOW_KEY, flowName: r.FLOW_NAME || r.FLOW_KEY, node: r.NODE_ID, nodeTitle: r.NODE_TITLE || '', kind: r.KIND, title: r.TITLE || '', message: r.MESSAGE || '', assignees: r.ASSIGNEES || '', status: r.STATUS, by: r.DECIDED_BY || '', decided: r.DECIDED_ON || '', comment: r.COMMENT_TEXT || '', created: r.CREATED_ON || '', createdBy: r.CREATED_BY || '', due: r.DUE_ON || '', pc: r.PC || '' }; }
    AFS.tasks = {
        create: function (t) {
            return H.write('INSERT INTO wms_ai_flow_tasks (task_key, run_key, flow_key, flow_name, node_id, node_title, kind, title, message, assignees, status, payload, created_on, created_by, due_on, pc) VALUES (' +
                [AFS.lit(t.key), AFS.lit(t.run, 40), AFS.lit(t.flowKey, 100), AFS.lit(t.flowName, 200), AFS.lit(t.node, 60), AFS.lit(t.nodeTitle, 200), AFS.lit(t.kind, 20), AFS.lit(t.title, 400), AFS.lit(t.message, 3900), AFS.lit(t.assignees, 1000), "'OPEN'", 'EMPTY_CLOB()', AFS.now(), AFS.lit(H.user(), 100), AFS.date(t.due), AFS.lit(H.pc(), 200)].join(', ') + ')')
                .then(function () { return AFS.writeClob('wms_ai_flow_tasks', 'payload', 'task_key = ' + AFS.lit(t.key), JSON.stringify(t.payload || {})); });
        },
        list: function (o) {
            o = o || {}; var w = [];
            if (o.open) w.push("status = 'OPEN'"); else w.push('created_on >= ' + AFS.date(new Date(Date.now() - (o.days || 7) * 86400000)));
            if (o.run) w.push('run_key = ' + AFS.lit(o.run));
            return H.rows('SELECT ' + TASK_COLS + ' FROM wms_ai_flow_tasks WHERE ' + w.join(' AND ') + ' ORDER BY created_on DESC', 500).then(function (r) { return r.map(taskRow); });
        },
        get: function (key) {
            return H.rows('SELECT ' + TASK_COLS + ' FROM wms_ai_flow_tasks WHERE task_key = ' + AFS.lit(key), 2).then(function (r) {
                if (!r.length) return null; var t = taskRow(r[0]), w = 'task_key = ' + AFS.lit(key);
                return AFS.readJson('wms_ai_flow_tasks', 'payload', w).catch(function () { return {}; }).then(function (p) { t.payload = p || {}; return t.status !== 'OPEN' ? AFS.readJson('wms_ai_flow_tasks', 'response', w).catch(function () { return {}; }) : null; }).then(function (resp) { t.response = resp || {}; return t; });
            });
        },
        status: function (key) { return H.rows('SELECT status, decided_by, comment_text FROM wms_ai_flow_tasks WHERE task_key = ' + AFS.lit(key), 2).then(function (r) { return r.length ? { status: r[0].STATUS, by: r[0].DECIDED_BY || '', comment: r[0].COMMENT_TEXT || '' } : null; }); },
        /** Records the answer only while the task is still open → true when this answer counted. */
        decide: function (key, status, values, comment, by) {
            return H.write('UPDATE wms_ai_flow_tasks SET status = ' + AFS.lit(status, 20) + ', decided_by = ' + AFS.lit(by || H.user(), 100) + ', decided_on = ' + AFS.now() + ', comment_text = ' + AFS.lit(comment, 2000) + ', response = EMPTY_CLOB() WHERE task_key = ' + AFS.lit(key) + " AND status = 'OPEN'").then(function (d) {
                var won = d && d.rowsAffected != null ? +d.rowsAffected === 1 : null;
                var check = won === null ? AFS.tasks.status(key).then(function (s) { return !!s && s.status === status && s.by === (by || H.user()); }) : Promise.resolve(won);
                return check.then(function (w) { if (!w) return false; return AFS.writeClob('wms_ai_flow_tasks', 'response', 'task_key = ' + AFS.lit(key), JSON.stringify(values || {})).then(function () { return true; }); });
            });
        },
        cancelForRun: function (run) { return H.write("UPDATE wms_ai_flow_tasks SET status = 'CANCELLED', decided_on = " + AFS.now() + ' WHERE run_key = ' + AFS.lit(run) + " AND status = 'OPEN'").catch(function () { }); }
    };

    // ── memory ──────────────────────────────────────────────────────────────
    AFS.memory = function (flowKey) {
        var w = function (k) { return 'flow_key = ' + AFS.lit(flowKey) + ' AND mem_key = ' + AFS.lit(k, 200); };
        return {
            get: function (k) { return H.rows('SELECT mem_value FROM wms_ai_flow_memory WHERE ' + w(k), 2).then(function (r) { if (!r.length) return null; var v = r[0].MEM_VALUE; try { return JSON.parse(v); } catch (e) { return v; } }); },
            set: function (k, v) {
                var s = typeof v === 'string' ? v : JSON.stringify(v);
                return H.write('MERGE INTO wms_ai_flow_memory m USING (SELECT ' + AFS.lit(flowKey) + ' AS fk, ' + AFS.lit(k, 200) + ' AS mk FROM dual) s ON (m.flow_key = s.fk AND m.mem_key = s.mk) ' +
                    'WHEN MATCHED THEN UPDATE SET mem_value = ' + AFS.lit(s, 3900) + ', changed_on = ' + AFS.now() + ', changed_by = ' + AFS.lit(H.user()) + ' WHEN NOT MATCHED THEN INSERT (flow_key, mem_key, mem_value, changed_on, changed_by) VALUES (s.fk, s.mk, ' + AFS.lit(s, 3900) + ', ' + AFS.now() + ', ' + AFS.lit(H.user()) + ')');
            },
            del: function (k) { return H.write('DELETE FROM wms_ai_flow_memory WHERE ' + w(k)); },
            all: function () { return H.rows('SELECT mem_key, mem_value, ' + D('changed_on') + ' AS changed_on, changed_by FROM wms_ai_flow_memory WHERE flow_key = ' + AFS.lit(flowKey) + ' ORDER BY mem_key', 500); }
        };
    };

    // ── scheduler lease ─────────────────────────────────────────────────────
    AFS.lease = {
        take: function (key, holder, minutes) {
            return H.write('MERGE INTO wms_ai_flow_lease l USING (SELECT ' + AFS.lit(key) + ' AS k FROM dual) s ON (l.lease_key = s.k) ' +
                'WHEN MATCHED THEN UPDATE SET holder = ' + AFS.lit(holder, 200) + ', lease_until = SYSDATE + ' + (minutes || 3) + '/1440, tick_on = ' + AFS.now() + ' WHERE l.lease_until < SYSDATE OR l.holder = ' + AFS.lit(holder, 200) + ' ' +
                'WHEN NOT MATCHED THEN INSERT (lease_key, holder, lease_until, tick_on) VALUES (s.k, ' + AFS.lit(holder, 200) + ', SYSDATE + ' + (minutes || 3) + '/1440, ' + AFS.now() + ')')
                .then(function () { return AFS.lease.get(key); }).then(function (l) { return !!l && l.holder === holder; });
        },
        get: function (key) { return H.rows('SELECT holder, ' + D('tick_on') + ' AS tick_on, CASE WHEN lease_until > SYSDATE THEN \'Y\' ELSE \'N\' END AS live FROM wms_ai_flow_lease WHERE lease_key = ' + AFS.lit(key), 2).then(function (r) { return r.length ? { holder: r[0].HOLDER, tick: r[0].TICK_ON, live: r[0].LIVE === 'Y' } : null; }); },
        release: function (key, holder) { return H.write('UPDATE wms_ai_flow_lease SET lease_until = SYSDATE - 1/1440 WHERE lease_key = ' + AFS.lit(key) + ' AND holder = ' + AFS.lit(holder, 200)).catch(function () { }); }
    };

    window.AFS = AFS;
})();
