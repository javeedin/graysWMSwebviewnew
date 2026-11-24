// ============================================================================
// Agent Flow — the engine (window.AFE; also require()-able: node agentflow/tests/af-engine.test.js)
// ============================================================================
// Pure: no DOM, no network. Everything that touches the outside world is an adapter the page passes in
// (af-host.js): ai, sql, write, fusionSql, fusionRest, http, python, js, email, notify, human, memory, subflow.
//   render / renderValue   {var}, {a.b[0].C}, {x|sql}, {rows|table}, {v|default:none} …
//   evalRules / rulesText  the If / Transform / Check rule builder (no eval)
//   sched                  next run of a schedule (every N minutes, hourly, daily on days, monthly, cron)
//   layout                 left → right layered layout (Yes above No, cases in order)
//   validate               errors and warnings before Run / Save
//   normalize              makes any flow JSON safe (old format, AI output): ids, types, ports, defaults
//   execute                runs a flow: retries, time limits, on-error policy, If / Switch / AI Router branches,
//                          For each, Parallel, fan-out, sub-flows, people steps (approval / form / review) and resume
//                          after a person answers — also on another PC (frames of loops / fan-outs are kept)
// ============================================================================
(function (root) {
    'use strict';
    var AFC = root.AFC || (typeof require === 'function' ? require('./af-catalog.js') : null);
    var AFE = {};

    // ── values & paths ──────────────────────────────────────────────────────
    function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
    function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
    AFE.clone = clone;
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function stamp(d) { return ymd(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
    AFE.ymd = ymd; AFE.stamp = stamp;

    function pathTokens(p) {
        var out = [], re = /([^.[\]]+)|\[(\d+)\]/g, m;
        while ((m = re.exec(p))) out.push(m[1] != null ? m[1] : +m[2]);
        return out;
    }
    /** a.b[0].C — keys are matched exactly, then without case (APEX rows have UPPER-CASE keys). `length` works on lists / text. */
    function getPath(obj, p) {
        var toks = pathTokens(p), v = obj;
        for (var i = 0; i < toks.length; i++) {
            var t = toks[i];
            if (v == null) return undefined;
            if (t === 'length' && (Array.isArray(v) || typeof v === 'string')) { v = v.length; continue; }
            if (t === 'count' && Array.isArray(v)) { v = v.length; continue; }
            if (typeof v !== 'object') return undefined;
            if (Object.prototype.hasOwnProperty.call(v, t)) { v = v[t]; continue; }
            if (typeof t === 'string') {
                var low = t.toLowerCase(), k = Object.keys(v).filter(function (x) { return x.toLowerCase() === low; })[0];
                if (k !== undefined) { v = v[k]; continue; }
            }
            return undefined;
        }
        return v;
    }
    AFE.get = getPath;
    function str(v) { if (v === undefined || v === null) return ''; if (typeof v === 'object') return JSON.stringify(v); return String(v); }
    AFE.str = str;
    function toNum(v) { if (typeof v === 'number') return v; if (typeof v === 'boolean') return v ? 1 : 0; var s = String(v == null ? '' : v).trim().replace(/,/g, ''); if (s === '' || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return NaN; return +s; }
    AFE.toNum = toNum;
    function toArray(v) {
        if (Array.isArray(v)) return v;
        if (v == null || v === '') return [];
        if (typeof v === 'string') { var s = v.trim(); if (s[0] === '[') { try { var a = JSON.parse(s); if (Array.isArray(a)) return a; } catch (e) { } } return s.split(/\r?\n|,/).map(function (x) { return x.trim(); }).filter(Boolean); }
        if (isObj(v) && Array.isArray(v.items)) return v.items;
        return [v];
    }
    AFE.toArray = toArray;
    function sqlLit(v) {
        if (v === null || v === undefined || v === '') return 'NULL';
        if (Array.isArray(v)) return v.length ? v.map(sqlLit).join(', ') : 'NULL';
        if (typeof v === 'number' && isFinite(v)) return String(v);
        if (typeof v === 'object') v = JSON.stringify(v);
        return "'" + String(v).replace(/'/g, "''") + "'";
    }
    AFE.sqlLit = sqlLit;
    function escHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    AFE.escHtml = escHtml;
    function rowsOf(v) { return toArray(v).filter(function (r) { return r !== null && r !== undefined; }); }
    function colsOf(rows) { var seen = {}, out = []; rows.slice(0, 50).forEach(function (r) { if (isObj(r)) Object.keys(r).forEach(function (k) { if (!seen[k]) { seen[k] = 1; out.push(k); } }); }); return out; }

    function mdTable(v, max) {
        var rows = rowsOf(v); if (!rows.length) return '(no rows)';
        if (!isObj(rows[0])) return rows.slice(0, max || 50).map(function (x) { return '- ' + str(x); }).join('\n');
        var cols = colsOf(rows), lim = rows.slice(0, max || 50);
        var cell = function (x) { return str(x).replace(/\|/g, '/').replace(/\r?\n/g, ' ').slice(0, 120); };
        return '| ' + cols.join(' | ') + ' |\n| ' + cols.map(function () { return '---'; }).join(' | ') + ' |\n' +
            lim.map(function (r) { return '| ' + cols.map(function (c) { return cell(r[c]); }).join(' | ') + ' |'; }).join('\n') + (rows.length > lim.length ? '\n… ' + (rows.length - lim.length) + ' more row(s)' : '');
    }
    function htmlTable(v, max) {
        var rows = rowsOf(v); if (!rows.length) return '<p><i>No rows.</i></p>';
        if (!isObj(rows[0])) return '<ul>' + rows.slice(0, max || 200).map(function (x) { return '<li>' + escHtml(str(x)) + '</li>'; }).join('') + '</ul>';
        var cols = colsOf(rows), lim = rows.slice(0, max || 200);
        return '<table style="border-collapse:collapse;font-family:Segoe UI,Arial;font-size:13px"><thead><tr>' + cols.map(function (c) { return '<th style="background:#ede9fe;color:#4c1d95;text-align:left;padding:6px 9px;border:1px solid #ddd6fe">' + escHtml(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            lim.map(function (r, i) { return '<tr>' + cols.map(function (c) { return '<td style="padding:5px 9px;border:1px solid #e5e7eb;' + (i % 2 ? 'background:#fafafa' : '') + '">' + escHtml(str(r[c])) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>' +
            (rows.length > lim.length ? '<p style="color:#64748b;font-size:12px">… ' + (rows.length - lim.length) + ' more row(s)</p>' : '');
    }

    var FILTERS = {
        sql: function (v) { return sqlLit(v); },
        csv: function (v) { return toArray(v).length ? toArray(v).map(function (x) { return "'" + str(x).replace(/'/g, "''") + "'"; }).join(', ') : "''"; },
        num: function (v) { var n = toNum(v); return isNaN(n) ? 0 : n; },
        json: function (v) { return JSON.stringify(v === undefined ? null : v); },
        pretty: function (v) { return JSON.stringify(v === undefined ? null : v, null, 2); },
        upper: function (v) { return str(v).toUpperCase(); },
        lower: function (v) { return str(v).toLowerCase(); },
        trim: function (v) { return str(v).trim(); },
        len: function (v) { return Array.isArray(v) || typeof v === 'string' ? v.length : isObj(v) ? Object.keys(v).length : v == null ? 0 : str(v).length; },
        first: function (v) { var a = toArray(v); return a[0]; },
        last: function (v) { var a = toArray(v); return a[a.length - 1]; },
        join: function (v, a) { return toArray(v).map(str).join(a == null ? ', ' : a); },
        default: function (v, a) { return v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) ? (a == null ? '' : a) : v; },
        round: function (v, a) { var n = toNum(v); if (isNaN(n)) return v; var p = Math.pow(10, +a || 0); return Math.round(n * p) / p; },
        date: function (v) { var d = v ? new Date(v) : new Date(); return isNaN(d) ? str(v) : ymd(d); },
        slice: function (v, a) { return Array.isArray(v) ? v.slice(0, +a || 10) : str(v).slice(0, +a || 100); },
        pluck: function (v, a) { return toArray(v).map(function (r) { return isObj(r) ? getPath(r, a) : r; }); },
        sum: function (v, a) { return toArray(v).reduce(function (s, r) { var n = toNum(a ? getPath(r, a) : r); return s + (isNaN(n) ? 0 : n); }, 0); },
        keys: function (v) { return isObj(v) ? Object.keys(v) : []; },
        table: function (v, a) { return mdTable(v, +a || 50); },
        htmltable: function (v, a) { return htmlTable(v, +a || 200); },
        escape: function (v) { return escHtml(str(v)); }
    };
    FILTERS.length = FILTERS.len; FILTERS.count = FILTERS.len; FILTERS.quote = FILTERS.sql; FILTERS.md = FILTERS.table;
    AFE.FILTERS = FILTERS;

    var RX = /\{\{?\s*([A-Za-z_$][\w$]*(?:\.[\w$]+|\[\d+\])*)\s*((?:\|\s*[A-Za-z]+(?::[^|}]*)?\s*)*)\}?\}/g;
    function applyFilters(v, chain) {
        if (!chain) return v;
        chain.split('|').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (f) {
            var i = f.indexOf(':'), name = (i < 0 ? f : f.slice(0, i)).toLowerCase(), arg = i < 0 ? undefined : f.slice(i + 1);
            var fn = FILTERS[name]; if (fn) v = fn(v, arg);
        });
        return v;
    }
    function lookup(ctx, path) { return getPath(ctx, path); }
    /** Fills {placeholders}. An unknown variable stays as written (so a JSON body or a typo shows up), unless a default filter is given. */
    AFE.render = function (s, ctx) {
        if (s === undefined || s === null) return '';
        if (typeof s !== 'string') return str(s);
        return s.replace(RX, function (m, path, chain) {
            var v = lookup(ctx || {}, path);
            if (v === undefined && !/\|\s*default/i.test(chain || '')) return m;
            return str(applyFilters(v, chain));
        });
    };
    /** Like render, but a template that is exactly one placeholder keeps the value's type (a list stays a list). */
    AFE.renderValue = function (s, ctx) {
        if (typeof s !== 'string') return s;
        var t = s.trim(), m = /^\{\{?\s*([A-Za-z_$][\w$]*(?:\.[\w$]+|\[\d+\])*)\s*((?:\|\s*[A-Za-z]+(?::[^|}]*)?\s*)*)\}?\}$/.exec(t);
        if (m && t.indexOf('{', 2) < 0) { var v = lookup(ctx || {}, m[1]); if (v !== undefined || /default/i.test(m[2] || '')) return applyFilters(v, m[2]); }
        return AFE.render(s, ctx);
    };
    AFE.varsIn = function (s) { var out = [], m; RX.lastIndex = 0; s = String(s || ''); while ((m = RX.exec(s))) out.push(m[1].split(/[.[]/)[0]); return out; };

    // ── rules (If / Transform filter / Check) ───────────────────────────────
    function isEmpty(v) { return v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length) || (typeof v === 'string' && !v.trim()); }
    function truthy(v) { if (typeof v === 'string') return /^(true|yes|y|1|ok|on)$/i.test(v.trim()); return !!v && !isEmpty(v); }
    function cmp(a, b) { var x = toNum(a), y = toNum(b); if (!isNaN(x) && !isNaN(y)) return x - y; var s = str(a).trim().toLowerCase(), t = str(b).trim().toLowerCase(); return s < t ? -1 : s > t ? 1 : 0; }
    function lenOf(v) { return Array.isArray(v) || typeof v === 'string' ? v.length : isObj(v) ? Object.keys(v).length : v == null ? 0 : str(v).length; }
    AFE.test = function (op, L, R) {
        var ls = str(L).trim().toLowerCase(), rs = str(R).trim().toLowerCase();
        switch (op) {
            case 'eq': return Array.isArray(L) ? false : cmp(L, R) === 0;
            case 'ne': return !(cmp(L, R) === 0);
            case 'gt': return cmp(L, R) > 0;
            case 'ge': return cmp(L, R) >= 0;
            case 'lt': return cmp(L, R) < 0;
            case 'le': return cmp(L, R) <= 0;
            case 'contains': return Array.isArray(L) ? L.some(function (x) { return str(x).trim().toLowerCase() === rs; }) : ls.indexOf(rs) >= 0;
            case 'ncontains': return !AFE.test('contains', L, R);
            case 'starts': return ls.indexOf(rs) === 0;
            case 'ends': return rs.length <= ls.length && ls.slice(ls.length - rs.length) === rs;
            case 'empty': return isEmpty(L);
            case 'notempty': return !isEmpty(L);
            case 'true': return truthy(L);
            case 'false': return !truthy(L);
            case 'regex': try { return new RegExp(str(R), 'i').test(str(L)); } catch (e) { return false; }
            case 'in': return str(R).split(',').map(function (x) { return x.trim().toLowerCase(); }).indexOf(ls) >= 0;
            case 'lenGt': return lenOf(L) > toNum(R);
            case 'lenEq': return lenOf(L) === toNum(R);
            case 'lenLt': return lenOf(L) < toNum(R);
            default: return false;
        }
    };
    AFE.evalRules = function (g, ctx) {
        g = g || {}; var rules = (g.rules || []).filter(function (r) { return r && (r.left || r.op); });
        if (!rules.length) return true;
        var res = rules.map(function (r) { return AFE.test(r.op || 'eq', AFE.renderValue(r.left, ctx), AFE.render(r.right, ctx)); });
        return g.combine === 'or' ? res.some(Boolean) : res.every(Boolean);
    };
    var OPTXT = {}; (AFC ? AFC.OPS : []).forEach(function (o) { OPTXT[o[0]] = o[1]; });
    AFE.rulesText = function (g, max) {
        var rules = ((g || {}).rules || []);
        var t = rules.map(function (r) { var l = String(r.left || '').replace(/^\{|\}$/g, ''); var noR = /^(empty|notempty|true|false)$/.test(r.op); return l + ' ' + (OPTXT[r.op] || r.op) + (noR ? '' : ' ' + (r.right === '' ? "''" : r.right)); }).join(g && g.combine === 'or' ? ' or ' : ' and ');
        return max && t.length > max ? t.slice(0, max - 1) + '…' : (t || 'always');
    };

    // ── schedules ───────────────────────────────────────────────────────────
    var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    function hm(s) { var m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim()); return m ? Math.min(23, +m[1]) * 60 + Math.min(59, +m[2]) : null; }
    function cronField(spec, lo, hi) {
        var set = {}; spec = String(spec == null ? '*' : spec).trim() || '*';
        spec.split(',').forEach(function (part) {
            var step = 1, m = /^(.*)\/(\d+)$/.exec(part); if (m) { part = m[1]; step = Math.max(1, +m[2]); }
            var a = lo, b = hi;
            if (part !== '*' && part !== '?') { var r = /^(\d+)(?:-(\d+))?$/.exec(part); if (!r) throw new Error('Bad cron field "' + spec + '"'); a = +r[1]; b = r[2] != null ? +r[2] : (m ? hi : a); }
            for (var i = a; i <= b; i += step) if (i >= lo && i <= hi) set[i] = true;
        });
        return set;
    }
    AFE.parseCron = function (expr) {
        var f = String(expr || '').trim().split(/\s+/);
        if (f.length !== 5) throw new Error('A cron expression has 5 parts: minute hour day-of-month month day-of-week');
        var dow = cronField(f[4], 0, 7); if (dow[7]) dow[0] = true;
        return { min: cronField(f[0], 0, 59), hour: cronField(f[1], 0, 23), dom: cronField(f[2], 1, 31), mon: cronField(f[3], 1, 12), dow: dow, domAny: f[2] === '*' || f[2] === '?', dowAny: f[4] === '*' || f[4] === '?' };
    };
    function lastDom(d) { return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); }
    function inWindow(s, tot) { var a = hm(s.from), b = hm(s.to); if (a == null || b == null) return true; return a <= b ? tot >= a && tot <= b : tot >= a || tot <= b; }
    function daysOk(s, d) { return !s.days || !s.days.length || s.days.indexOf(d.getDay()) >= 0; }
    function matcher(s) {
        var mode = s.mode || 'daily';
        if (mode === 'cron') {
            var c = AFE.parseCron(s.cron);
            return {
                day: function (d) { if (!c.mon[d.getMonth() + 1]) return false; var dm = c.dom[d.getDate()], dw = c.dow[d.getDay()]; return c.domAny && c.dowAny ? true : c.domAny ? dw : c.dowAny ? dm : dm || dw; },
                hour: function (d) { return !!c.hour[d.getHours()]; }, min: function (d) { return !!c.min[d.getMinutes()]; }
            };
        }
        if (mode === 'interval') {
            var every = Math.max(1, Math.round(+s.every || 60));
            return { day: function (d) { return daysOk(s, d); }, hour: function () { return true; }, min: function (d) { var tot = d.getHours() * 60 + d.getMinutes(); return inWindow(s, tot) && tot % every === 0; } };
        }
        if (mode === 'hourly') {
            var mm = Math.min(59, Math.max(0, +s.minute || 0));
            return { day: function (d) { return daysOk(s, d); }, hour: function (d) { return inWindow(s, d.getHours() * 60 + mm); }, min: function (d) { return d.getMinutes() === mm; } };
        }
        var at = hm(s.time); if (at == null) at = 7 * 60;
        if (mode === 'monthly') {
            var dom = String(s.dom || '1');
            return { day: function (d) { return dom.toUpperCase() === 'L' ? d.getDate() === lastDom(d) : d.getDate() === Math.min(+dom || 1, lastDom(d)); }, hour: function (d) { return d.getHours() === Math.floor(at / 60); }, min: function (d) { return d.getMinutes() === at % 60; } };
        }
        return { day: function (d) { return daysOk(s, d); }, hour: function (d) { return d.getHours() === Math.floor(at / 60); }, min: function (d) { return d.getMinutes() === at % 60; } };
    }
    AFE.sched = {
        /** The first run time strictly after `from` (a Date), or null. */
        next: function (s, from) {
            if (!s) return null;
            var m = matcher(s), d = new Date((from || new Date()).getTime()); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
            var limit = d.getTime() + 400 * 86400000;
            while (d.getTime() < limit) {
                if (!m.day(d)) { d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); continue; }
                if (!m.hour(d)) { d.setHours(d.getHours() + 1, 0, 0, 0); continue; }
                if (m.min(d)) return d;
                d.setMinutes(d.getMinutes() + 1);
            }
            return null;
        },
        upcoming: function (s, from, n) { var out = [], d = from || new Date(); for (var i = 0; i < (n || 5); i++) { d = AFE.sched.next(s, d); if (!d) break; out.push(d); } return out; },
        describe: function (s) {
            if (!s || !s.mode) return 'Not scheduled';
            var days = s.days && s.days.length && s.days.length < 7 ? (s.days.slice().sort().join(',') === '1,2,3,4,5' ? 'Mon–Fri' : s.days.slice().sort().map(function (i) { return DOW[i]; }).join(', ')) : '';
            var win = s.from && s.to ? ', ' + s.from + '–' + s.to : '';
            switch (s.mode) {
                case 'interval': { var e = +s.every || 60; return 'Every ' + (e % 60 === 0 ? (e / 60 === 1 ? 'hour' : e / 60 + ' hours') : e + ' minutes') + win + (days ? ', ' + days : ''); }
                case 'hourly': return 'Every hour at :' + pad(+s.minute || 0) + win + (days ? ', ' + days : '');
                case 'monthly': return 'Monthly on ' + (String(s.dom).toUpperCase() === 'L' ? 'the last day' : 'day ' + (s.dom || 1)) + ' at ' + (s.time || '07:00');
                case 'cron': return 'Cron ' + s.cron;
                default: return (days ? days : 'Every day') + ' at ' + (s.time || '07:00');
            }
        }
    };

    // ── graph helpers ───────────────────────────────────────────────────────
    function byId(flow) { var m = {}; (flow.nodes || []).forEach(function (n) { m[n.id] = n; }); return m; }
    function portsOf(n) { return AFC ? AFC.ports(n) : [{ id: 'out' }]; }
    function firstPort(n) { var p = portsOf(n); return p.length ? p[0].id : 'out'; }
    function defaultPort(n) { var p = portsOf(n).map(function (x) { return x.id; }); if (p.indexOf('out') >= 0) return 'out'; if (p.indexOf('done') >= 0) return 'done'; if (p.indexOf('default') >= 0) return 'default'; if (p.indexOf('other') >= 0) return 'other'; return p[0] || 'out'; }
    AFE.portsOf = portsOf;
    AFE.outEdges = function (flow, id, port, N) {
        N = N || byId(flow);
        var list = (flow.edges || []).filter(function (e) { return e.from === id && (e.branch || 'out') === (port || 'out') && N[e.to]; });
        return list.sort(function (a, b) { return (N[a.to].y || 0) - (N[b.to].y || 0); });
    };

    /** The order numbers of a value: a list of rows (the column given, else ORDER_NUMBER / ORDER / SOURCE_ORDER_NUMBER), one row,
     *  a list of numbers, or text with numbers separated by commas / spaces / new lines. Unique, in the order given. */
    AFE.mraOrders = function (v, column) {
        var out = [], seen = {}, col = String(column || '').trim();
        var pick = function (row) {
            var keys = Object.keys(row), want = [col, 'ORDER_NUMBER', 'ORDER', 'ORDERNUMBER', 'SOURCE_ORDER_NUMBER', 'ORDER_NO'].filter(Boolean);
            for (var i = 0; i < want.length; i++) { var k = keys.filter(function (x) { return x.toUpperCase().replace(/[\s-]/g, '_') === want[i].toUpperCase(); })[0]; if (k != null && row[k] != null && row[k] !== '') return row[k]; }
            return null;
        };
        var add = function (x) {
            if (x == null) return;
            if (typeof x === 'object' && !Array.isArray(x)) { if (x.__cut) return; return add(pick(x)); }
            String(x).split(/[\s,;]+/).forEach(function (s) { s = s.trim(); if (/^[A-Za-z0-9\-_/]{1,40}$/.test(s) && !seen[s]) { seen[s] = 1; out.push(s); } });
        };
        if (Array.isArray(v)) v.forEach(add); else add(v);
        return out;
    };
    /** An address nobody answers: REPLACE-ME, example.com, <your-host>, your-… — what an AI writes when it does not know the endpoint. */
    AFE.placeholderUrl = function (url) { var u = String(url || ''); return /replace[-_ ]?me|example\.(com|org)|your[-_]?(host|server|domain|api|endpoint)|<[^>]+>|\bTODO\b|placeholder|xxx\./i.test(u); };

    // ── layout (left → right) ───────────────────────────────────────────────
    AFE.layout = function (flow, opts) {
        opts = opts || {};
        var N = byId(flow), nodes = (flow.nodes || []).filter(function (n) { return n.type !== 'note'; });
        if (!nodes.length) return flow;
        var gapX = opts.gapX || 300, gapY = opts.gapY || 150, x0 = opts.x0 || 60, y0 = opts.y0 || 60;
        var out = {}, indeg = {};
        nodes.forEach(function (n) { out[n.id] = []; indeg[n.id] = 0; });
        (flow.edges || []).forEach(function (e) { if (out[e.from] && N[e.to] && N[e.to].type !== 'note') { var ports = portsOf(N[e.from]).map(function (p) { return p.id; }); out[e.from].push({ to: e.to, pi: Math.max(0, ports.indexOf(e.branch || 'out')), np: ports.length }); } });
        // back edges by DFS from the roots (start first)
        var roots = nodes.filter(function (n) { return n.type === 'start'; }).concat(nodes.filter(function (n) { return n.type !== 'start'; }));
        var state = {}, back = {}, order = [];
        function dfs(id) { state[id] = 1; order.push(id); out[id].slice().sort(function (a, b) { return a.pi - b.pi; }).forEach(function (o) { if (state[o.to] === 1) back[id + '>' + o.to] = true; else if (!state[o.to]) dfs(o.to); }); state[id] = 2; }
        roots.forEach(function (n) { if (!state[n.id]) dfs(n.id); });
        nodes.forEach(function (n) { out[n.id].forEach(function (o) { if (!back[n.id + '>' + o.to]) indeg[o.to]++; }); });
        // longest path rank (Kahn over forward edges)
        var rank = {}, q = nodes.filter(function (n) { return !indeg[n.id]; }).map(function (n) { return n.id; }), deg = Object.assign({}, indeg);
        q.forEach(function (id) { rank[id] = 0; });
        while (q.length) { var id = q.shift(); out[id].forEach(function (o) { if (back[id + '>' + o.to]) return; rank[o.to] = Math.max(rank[o.to] || 0, (rank[id] || 0) + 1); if (--deg[o.to] === 0) q.push(o.to); }); }
        nodes.forEach(function (n) { if (rank[n.id] == null) rank[n.id] = 0; });
        // parents for vertical placement
        var parents = {}; nodes.forEach(function (n) { parents[n.id] = []; });
        nodes.forEach(function (n) { out[n.id].forEach(function (o) { if (!back[n.id + '>' + o.to] && parents[o.to]) parents[o.to].push({ id: n.id, pi: o.pi, np: o.np }); }); });
        var cols = {}; nodes.forEach(function (n) { (cols[rank[n.id]] = cols[rank[n.id]] || []).push(n); });
        var pos = {}, maxR = Math.max.apply(null, Object.keys(cols).map(Number));
        for (var r = 0; r <= maxR; r++) {
            var col = cols[r] || [];
            col.forEach(function (n) {
                var ps = parents[n.id].filter(function (p) { return pos[p.id]; });
                n.__want = ps.length ? ps.reduce(function (s, p) { return s + pos[p.id].y + (p.pi - (p.np - 1) / 2) * gapY; }, 0) / ps.length : null;
                n.__ord = order.indexOf(n.id);
            });
            col.sort(function (a, b) { var wa = a.__want == null ? 1e9 + a.__ord : a.__want, wb = b.__want == null ? 1e9 + b.__ord : b.__want; return wa - wb || a.__ord - b.__ord; });
            var prev = null;
            col.forEach(function (n) {
                var y = n.__want == null ? (prev == null ? y0 : prev + gapY) : Math.max(n.__want, prev == null ? -1e9 : prev + gapY);
                pos[n.id] = { x: x0 + r * gapX, y: y }; prev = y;
                delete n.__want; delete n.__ord;
            });
        }
        var minY = Math.min.apply(null, Object.keys(pos).map(function (k) { return pos[k].y; }));
        nodes.forEach(function (n) { n.x = Math.round(pos[n.id].x); n.y = Math.round(pos[n.id].y - minY + y0); });
        return flow;
    };

    // ── normalize (old flows, AI output) ────────────────────────────────────
    var ALIAS = { if: 'condition', ifelse: 'condition', branch: 'condition', llm: 'agent', ai: 'agent', claude: 'agent', sql: 'query', select: 'query', read: 'query', router: 'classify', route: 'classify', categorize: 'classify', foreach: 'loop', for_each: 'loop', each: 'loop',
        mra_interface: 'mra', mrainterface: 'mra', mra_api: 'mra', approval: 'approve', form: 'input', ask: 'input', human: 'approve', subworkflow: 'subflow', workflow: 'subflow', js: 'code', javascript: 'code', py: 'python', teams: 'notify', alert: 'notify', mail: 'email', delay: 'wait', sleep: 'wait', check: 'guard', guardrail: 'guard',
        setvars: 'setvar', set: 'setvar', variables: 'setvar', filter: 'transform', map: 'transform', rest: 'http', api: 'http', fusion: 'fusionsql', fusion_sql: 'fusionsql', fusion_rest: 'fusionrest', finish: 'end', stop: 'end', sticky: 'note', comment: 'note', update: 'write', insert: 'write' };
    function mergeDef(def, cfg) { var out = Object.assign({}, def); Object.keys(cfg || {}).forEach(function (k) { if (cfg[k] !== undefined) out[k] = cfg[k]; }); return out; }
    AFE.normalize = function (def) {
        def = def || {}; var T = AFC ? AFC.TYPES : {};
        var seen = {}, nodes = [];
        (def.nodes || []).forEach(function (n, i) {
            if (!n || typeof n !== 'object') return;
            var type = String(n.type || '').toLowerCase().replace(/[\s-]/g, '_'); type = T[type] ? type : (ALIAS[type] || type);
            if (!T[type]) type = 'log';
            var id = String(n.id || ('n' + (i + 1))).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || ('n' + i);
            while (seen[id]) id = id + '_' + i; seen[id] = true;
            var cfg = mergeDef(T[type].def(), n.config || {});
            ['categories', 'cases'].forEach(function (k) { if (Array.isArray(cfg[k])) cfg[k] = cfg[k].map(function (c, j) { c = typeof c === 'string' ? { name: c, value: c } : Object.assign({}, c); c.id = String(c.id || ('c' + (j + 1))).replace(/[^A-Za-z0-9_-]/g, '_'); if (c.name == null) c.name = c.value != null ? c.value : 'case ' + (j + 1); if (k === 'cases' && c.value == null) c.value = c.name; return c; }); });
            if (type === 'condition' && n.type === 'condition' && cfg.expr && !(n.config && n.config.mode) && !(n.config && n.config.rules)) cfg.mode = 'js';
            var st = Object.assign({ retries: 0, retryWait: 5, timeout: 0, onError: 'stop' }, n.settings || {});
            nodes.push({ id: id, type: type, title: String(n.title || T[type].label).slice(0, 80), x: +n.x, y: +n.y, config: cfg, settings: st, __old: n.id });
        });
        var idMap = {}; nodes.forEach(function (n) { idMap[String(n.__old)] = n.id; idMap[n.id] = n.id; delete n.__old; });
        var N = byId({ nodes: nodes }), edges = [], eseen = {};
        (def.edges || []).forEach(function (e, i) {
            if (!e) return;
            var from = idMap[String(e.from != null ? e.from : e.source)], to = idMap[String(e.to != null ? e.to : e.target)];
            if (!from || !to || from === to && N[from].type !== 'loop' || !N[from] || !N[to]) return;
            var ports = portsOf(N[from]), ids = ports.map(function (p) { return p.id; }), b = e.branch != null ? e.branch : (e.port != null ? e.port : e.label);
            b = b == null || b === '' ? null : String(b);
            if (b != null && ids.indexOf(b) < 0) {
                var low = b.toLowerCase();
                if (/^(yes|true|then|y|ok|pass|success|done)$/.test(low)) b = ids.indexOf('true') >= 0 ? 'true' : ids.indexOf('pass') >= 0 ? 'pass' : ids.indexOf('approved') >= 0 ? 'approved' : null;
                else if (/^(no|false|else|n|fail|failed|failure|error)$/.test(low)) b = ids.indexOf('false') >= 0 ? 'false' : ids.indexOf('fail') >= 0 ? 'fail' : ids.indexOf('failed') >= 0 ? 'failed' : ids.indexOf('rejected') >= 0 ? 'rejected' : low === 'error' && ids.indexOf('error') >= 0 ? 'error' : null;
                else if (/^(next|out|default|then)$/.test(low) && ids.indexOf('out') >= 0) b = 'out';
                else if (/^approve/.test(low) && ids.indexOf('approved') >= 0) b = 'approved';
                else if (/^reject/.test(low) && ids.indexOf('rejected') >= 0) b = 'rejected';
                else { var hit = ports.filter(function (p) { return String(p.label).toLowerCase() === low || p.id.toLowerCase() === 'c:' + low; })[0]; b = hit ? hit.id : (ids.indexOf(low) >= 0 ? low : null); }
            }
            if (b == null) b = N[from].type === 'approve' || N[from].type === 'review' ? 'approved' : ids[0] || 'out';
            if (ids.indexOf(b) < 0) return;
            var key = from + '>' + b + '>' + to; if (eseen[key]) return; eseen[key] = true;
            edges.push({ id: String(e.id || ('e' + (i + 1))).replace(/[^A-Za-z0-9_-]/g, '_') + (edges.some(function (x) { return x.id === e.id; }) ? '_' + i : ''), from: from, to: to, branch: b });
        });
        var flow = { nodes: nodes, edges: edges };
        if (nodes.some(function (n) { return !isFinite(n.x) || !isFinite(n.y); })) AFE.layout(flow);
        return flow;
    };

    // ── validate ────────────────────────────────────────────────────────────
    AFE.validate = function (flow, opts) {
        opts = opts || {}; var T = AFC ? AFC.TYPES : {}, issues = [], N = byId(flow);
        var add = function (level, node, msg) { issues.push({ level: level, node: node || null, msg: msg }); };
        var nodes = (flow.nodes || []).filter(function (n) { return n.type !== 'note'; });
        var starts = nodes.filter(function (n) { return n.type === 'start'; });
        if (!starts.length) add('error', null, 'Add a Start node — the run begins there.');
        if (starts.length > 1) add('warn', starts[1].id, 'More than one Start: only the first one runs.');
        (flow.edges || []).forEach(function (e) { if (!N[e.from] || !N[e.to]) add('error', null, 'A connection points to a node that no longer exists.'); });
        // reachability
        var seen = {}, stack = starts.slice(0, 1).map(function (n) { return n.id; });
        while (stack.length) { var id = stack.pop(); if (seen[id]) continue; seen[id] = true; (flow.edges || []).forEach(function (e) { if (e.from === id && !seen[e.to]) stack.push(e.to); }); }
        nodes.forEach(function (n) {
            var t = T[n.type]; if (!t) { add('error', n.id, 'Unknown node type "' + n.type + '".'); return; }
            var c = n.config || {};
            if (starts.length && !seen[n.id]) add('warn', n.id, '“' + (n.title || t.label) + '” is not connected to the Start — it never runs.');
            (t.fields || []).forEach(function (f) {
                if (!f.req || !f.k) return; if (f.show && !f.show(c)) return;
                var v = c[f.k]; if (v === undefined || v === null || String(v).trim() === '' || (Array.isArray(v) && !v.length)) add('error', n.id, '“' + (n.title || t.label) + '”: ' + f.label + ' is empty.');
            });
            var ports = portsOf(n), outs = (flow.edges || []).filter(function (e) { return e.from === n.id; });
            if (n.type === 'loop' && !outs.some(function (e) { return e.branch === 'each'; })) add('error', n.id, '“' + n.title + '”: connect the "each" output to the steps to repeat.');
            if (n.type === 'http' && AFE.placeholderUrl((n.config || {}).url) && /mra/i.test((n.config || {}).url + ' ' + n.title)) issues.push({ level: 'error', node: n.id, fix: 'mra', msg: '“' + n.title + '”: the address ' + AFE.preview((n.config || {}).url, 60) + ' is a placeholder — nothing real answers there, so no order reaches MRA. Replace it with the MRA interface node (the app\'s real MRA processor).' });
            else if (n.type === 'http' && AFE.placeholderUrl((n.config || {}).url)) add('error', n.id, '“' + n.title + '”: the address ' + AFE.preview((n.config || {}).url, 60) + ' is a placeholder — nothing real answers there.' + (/mra/i.test((n.config || {}).url + ' ' + n.title) ? ' To send orders to MRA use the MRA interface node (Warehouse & MRA).' : ''));
            else if (n.type === 'http' && /\bmra\b|\/mra\//i.test((n.config || {}).url || '')) add('warn', n.id, '“' + n.title + '”: MRA through HTTP — the MRA interface node runs the real processor (Fusion user kept in the app, never sent twice, every try logged).');
            if (n.type === 'mra' && !String((n.config || {}).orders || '').trim()) add('error', n.id, '“' + n.title + '”: say which orders to send (e.g. {rows} or {ord.ORDER_NUMBER}).');
            if (n.type === 'parallel' && outs.filter(function (e) { return e.branch === 'branches'; }).length < 2) add('warn', n.id, '“' + n.title + '”: connect two or more nodes to "branches".');
            if (ports.length > 1 && n.type !== 'loop' && n.type !== 'parallel') {
                var missing = ports.filter(function (p) { return p.id !== 'error' && !outs.some(function (e) { return e.branch === p.id; }); });
                if (missing.length && missing.length < ports.length) add('info', n.id, '“' + n.title + '”: ' + missing.map(function (p) { return '"' + p.label + '"'; }).join(', ') + ' not connected — the run ends there.');
            }
            if (n.type === 'subflow' && c.flow && opts.flowKey && c.flow === opts.flowKey) add('error', n.id, '“' + n.title + '” runs this same flow (endless).');
            if (n.type === 'python') add('info', n.id, '“' + n.title + '”: Python runs only for AI admins (AI Digital Employee › Control).');
            if (n.type === 'write' && !c.approve && !AFE.ancestors(flow, n.id).some(function (a) { return N[a] && (N[a].type === 'approve' || N[a].type === 'review'); })) add('warn', n.id, '“' + n.title + '” changes data without asking a person first.');
            if (n.type === 'query' && c.sql && !AFE.readOnly(AFE.render(c.sql, {}))) add('error', n.id, '“' + n.title + '”: a read node takes one SELECT / WITH only — use APEX SQL (write) to change data.');
        });
        var ends = nodes.filter(function (n) { return n.type === 'end'; });
        if (nodes.length > 1 && !ends.length) add('info', null, 'No End node: the run finishes where a road has no next node.');
        return issues;
    };

    /** Every node a node can be reached from. */
    AFE.ancestors = function (flow, id) {
        var seen = {}, stack = [id];
        while (stack.length) { var x = stack.pop(); (flow.edges || []).forEach(function (e) { if (e.to === x && !seen[e.from]) { seen[e.from] = true; stack.push(e.from); } }); }
        return Object.keys(seen);
    };
    /** One SELECT / WITH, no data change, no PL/SQL, no DBMS_ / UTL_ (comments and quoted text ignored). */
    AFE.readOnly = function (sql) {
        var s = String(sql || '').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ').replace(/'(?:[^']|'')*'/g, "''").trim().replace(/;\s*$/, '');
        if (!/^(select|with)\b/i.test(s)) return false;
        if (s.indexOf(';') >= 0) return false;
        return !/\b(insert|update|delete|merge|drop|alter|create|truncate|grant|revoke|execute|exec|begin|declare|call|lock|commit|rollback)\b|\b(dbms_|utl_)/i.test(s);
    };

    // ── previews / snapshots ────────────────────────────────────────────────
    AFE.preview = function (v, max) {
        max = max || 600;
        if (v === undefined) return '';
        if (Array.isArray(v)) { var head = '[' + v.length + (v.length === 1 ? ' item' : ' items') + ']'; if (!v.length) return head; var s1 = head + ' ' + str(v[0]); return s1.length > max ? s1.slice(0, max - 1) + '…' : s1; }
        var s = typeof v === 'string' ? v : JSON.stringify(v);
        return s && s.length > max ? s.slice(0, max - 1) + '…' : s;
    };
    /** The variables as JSON for saving (big lists cut to 300 items, the whole thing to `max` characters). */
    AFE.snapshot = function (ctx, max) {
        max = max || 200000;
        var cut = {}; Object.keys(ctx || {}).forEach(function (k) { var v = ctx[k]; if (typeof v === 'function') return; cut[k] = Array.isArray(v) && v.length > 300 ? v.slice(0, 300).concat([{ __cut: v.length - 300 }]) : v; });
        var s = JSON.stringify(cut);
        if (s.length <= max) return s;
        Object.keys(cut).sort(function (a, b) { return str(cut[b]).length - str(cut[a]).length; }).forEach(function (k) { if (s.length > max) { cut[k] = { __cut: 'too big to keep (' + str(cut[k]).length + ' chars)' }; s = JSON.stringify(cut); } });
        return s;
    };

    // ── tiny Markdown → HTML (e-mail bodies) ────────────────────────────────
    AFE.md2html = function (md) {
        var lines = String(md || '').replace(/\r/g, '').split('\n'), out = [], list = null, i = 0;
        var inl = function (t) { return escHtml(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>'); };
        var close = function () { if (list) { out.push('</' + list + '>'); list = null; } };
        while (i < lines.length) {
            var l = lines[i], fence = /^\s*(`{3,}|~{3,})\s*([\w+-]*)\s*$/.exec(l);
            if (fence) {   // ``` code ``` — kept exactly as written, never read as Markdown
                close(); var code = []; i++;
                while (i < lines.length && lines[i].trim().indexOf(fence[1]) !== 0) { code.push(lines[i]); i++; }
                i++;
                out.push('<pre style="background:#f1f5f9;border:1px solid #e2e8f0;border-radius:6px;padding:9px 11px;margin:8px 0;overflow:auto;font-family:Consolas,monospace;font-size:12.5px;line-height:1.45;white-space:pre"><code>' + escHtml(code.join('\n')) + '</code></pre>');
                continue;
            }
            if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { close(); out.push('<hr style="border:0;border-top:1px solid #e2e8f0;margin:12px 0">'); i++; continue; }
            if (/^\s*>/.test(l)) {   // > quote (consecutive lines = one quote)
                close(); var q = [];
                while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(inl(lines[i].replace(/^\s*>\s?/, ''))); i++; }
                out.push('<blockquote style="margin:8px 0;padding:6px 12px;border-left:3px solid #a78bfa;background:#f5f3ff;color:#334155">' + q.join('<br>') + '</blockquote>');
                continue;
            }
            if (/^\s*<(table|div|p|ul|ol|h\d)[\s>]/i.test(l)) { close(); out.push(l); i++; continue; }
            if (/^\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\|?\s*:?-{2,}/.test(lines[i + 1])) {
                close(); var head = l.split('|').slice(1, -1).map(function (x) { return x.trim(); }); i += 2; var rows = [];
                while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) { rows.push(lines[i].split('|').slice(1, -1).map(function (x) { return x.trim(); })); i++; }
                out.push('<table style="border-collapse:collapse;font-size:13px"><tr>' + head.map(function (h) { return '<th style="background:#ede9fe;padding:5px 8px;border:1px solid #ddd6fe;text-align:left">' + inl(h) + '</th>'; }).join('') + '</tr>' + rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td style="padding:4px 8px;border:1px solid #e5e7eb">' + inl(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>');
                continue;
            }
            var h = /^(#{1,4})\s+(.*)$/.exec(l), li = /^\s*[-*]\s+(.*)$/.exec(l), ol = /^\s*\d+[.)]\s+(.*)$/.exec(l);
            if (h) { close(); out.push('<h' + (h[1].length + 1) + ' style="margin:12px 0 6px">' + inl(h[2]) + '</h' + (h[1].length + 1) + '>'); }
            else if (li) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } var tk = /^\[([ xX])\]\s+(.*)$/.exec(li[1]); out.push(tk ? '<li style="list-style:none;margin-left:-18px">' + (tk[1] === ' ' ? '☐ ' : '☑ ') + inl(tk[2]) + '</li>' : '<li>' + inl(li[1]) + '</li>'); }
            else if (ol) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push('<li>' + inl(ol[1]) + '</li>'); }
            else if (!l.trim()) close();
            else { close(); out.push('<p style="margin:6px 0">' + inl(l) + '</p>'); }
            i++;
        }
        close();
        return '<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f172a">' + out.join('\n') + '</div>';
    };

    // ── AI helpers ──────────────────────────────────────────────────────────
    /** The first JSON object / array in a text (```json fences allowed). */
    AFE.parseJson = function (text) {
        var s = String(text == null ? '' : text).trim();
        var fence = /```(?:json|flow)?\s*([\s\S]*?)```/i.exec(s); if (fence) s = fence[1].trim();
        try { return JSON.parse(s); } catch (e) { }
        var i0 = s.search(/[[{]/); if (i0 < 0) throw new Error('The answer holds no JSON.');
        var open = s[i0], closeCh = open === '{' ? '}' : ']', depth = 0, inStr = false;
        for (var i = i0; i < s.length; i++) {
            var ch = s[i];
            if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; continue; }
            if (ch === '"') inStr = true; else if (ch === open) depth++; else if (ch === closeCh && --depth === 0) return JSON.parse(s.slice(i0, i + 1));
        }
        throw new Error('The answer\'s JSON is not complete.');
    };
    AFE.pythonWrap = function (code) {
        return 'import json as _af_json, sys as _af_sys\nvars = _af_json.loads(_af_sys.stdin.read() or "{}")\nresult = None\n# ── your code ──\n' + String(code || '') +
            '\n# ── hand the result back to the flow ──\nprint("\\n__AF_RESULT__" + _af_json.dumps(result, default=str))\n';
    };
    AFE.pythonParse = function (stdout) {
        var s = String(stdout || ''), i = s.lastIndexOf('__AF_RESULT__'), result = null;
        if (i >= 0) { var line = s.slice(i + 13).split('\n')[0]; try { result = JSON.parse(line); } catch (e) { result = line; } s = s.slice(0, i).replace(/\n$/, ''); }
        return { result: result, stdout: s };
    };
    function coerce(v, type) {
        if (v === null || v === undefined) return null;
        switch (type) {
            case 'number': { var n = toNum(v); return isNaN(n) ? null : n; }
            case 'bool': return typeof v === 'boolean' ? v : truthy(v);
            case 'date': { var d = new Date(v); return isNaN(d) ? str(v) : ymd(d); }
            case 'list': return toArray(v);
            default: return typeof v === 'object' ? v : str(v);
        }
    }

    // ── guard checks ────────────────────────────────────────────────────────
    AFE.guard = function (c, v) {
        var failed = [], s = str(v);
        (c.checks || []).forEach(function (k) {
            switch (k) {
                case 'notempty': if (isEmpty(v)) failed.push('is empty'); break;
                case 'number': if (isNaN(toNum(v))) failed.push('is not a number'); break;
                case 'range': { var n = toNum(v); if (isNaN(n) || (c.min !== '' && c.min != null && n < toNum(c.min)) || (c.max !== '' && c.max != null && n > toNum(c.max))) failed.push('is outside ' + (c.min || '…') + '–' + (c.max || '…')); break; }
                case 'json': if (typeof v === 'string') { try { JSON.parse(v); } catch (e) { failed.push('is not valid JSON'); } } break;
                case 'regex': try { if (!new RegExp(c.regex || '.*', 'i').test(s)) failed.push('does not match ' + c.regex); } catch (e) { failed.push('bad pattern'); } break;
                case 'maxlen': if (s.length > (+c.maxLen || 4000)) failed.push('is longer than ' + (+c.maxLen || 4000)); break;
                case 'nosecret': if (/(password|pwd|secret|api[_-]?key|token)\s*[:=]\s*\S+|\bsk-[A-Za-z0-9_-]{16,}|\b(?:\d[ -]?){13,16}\b/i.test(s)) failed.push('looks like it holds a password / key / card number'); break;
                case 'email': if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.trim())) failed.push('is not an e-mail address'); break;
            }
        });
        return { ok: !failed.length, failed: failed };
    };

    // ── transform ───────────────────────────────────────────────────────────
    AFE.transform = function (c, list, ctx) {
        var rows = toArray(list), withItem = function (x, i) { var o = Object.assign({}, ctx); o.item = x; o.i = i; return o; };
        var col = function (r, k) { return isObj(r) ? getPath(r, k) : r; };
        switch (c.op) {
            case 'filter': return rows.filter(function (x, i) { return AFE.evalRules(c.rules, withItem(x, i)); });
            case 'sort': return rows.slice().sort(function (a, b) { var d = cmp(col(a, c.by), col(b, c.by)); return c.desc ? -d : d; });
            case 'pick': { var ks = String(c.columns || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); return rows.map(function (r) { var o = {}; ks.forEach(function (k) { o[k] = col(r, k); }); return o; }); }
            case 'limit': return rows.slice(0, Math.max(0, +c.limit || 10));
            case 'unique': { var seen = {}, out = []; rows.forEach(function (r) { var v = col(r, c.by), k = str(v); if (!seen[k]) { seen[k] = 1; out.push(v); } }); return out; }
            case 'group': {
                var g = {}, order = [];
                rows.forEach(function (r) { var k = str(col(r, c.by)); if (!g[k]) { g[k] = []; order.push(k); } g[k].push(r); });
                return order.map(function (k) {
                    var list2 = g[k], nums = list2.map(function (r) { return toNum(col(r, c.col)); }).filter(function (n) { return !isNaN(n); }), v;
                    switch (c.agg) { case 'sum': v = nums.reduce(function (a, b) { return a + b; }, 0); break; case 'avg': v = nums.length ? nums.reduce(function (a, b) { return a + b; }, 0) / nums.length : null; break; case 'min': v = nums.length ? Math.min.apply(null, nums) : null; break; case 'max': v = nums.length ? Math.max.apply(null, nums) : null; break; default: v = list2.length; }
                    var o = {}; o[c.by || 'group'] = k; o[(c.agg || 'count').toUpperCase()] = v; o.ROWS = list2.length; return o;
                }).sort(function (a, b) { return (b[(c.agg || 'count').toUpperCase()] || 0) - (a[(c.agg || 'count').toUpperCase()] || 0); });
            }
            case 'map': return rows.map(function (x, i) { return AFE.renderValue(c.template, withItem(x, i)); });
            case 'join': return rows.map(function (x, i) { return AFE.render(c.template || '{item}', withItem(x, i)); }).join(c.sep == null ? ', ' : c.sep);
            default: return rows;
        }
    };

    // ── execute ─────────────────────────────────────────────────────────────
    var END = { end: true }, CANCEL = { cancelled: true };
    function sleep(ms, isCancelled) {
        return new Promise(function (res, rej) {
            var t0 = Date.now();
            (function tick() { if (isCancelled && isCancelled()) return rej(CANCEL); var left = ms - (Date.now() - t0); if (left <= 0) return res(); setTimeout(tick, Math.min(500, left)); })();
        });
    }
    function withTimeout(p, s) {
        if (!s || s <= 0) return p;
        return new Promise(function (res, rej) {
            var t = setTimeout(function () { rej(new Error('Stopped after ' + s + ' s (time limit of the node).')); }, s * 1000);
            p.then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
        });
    }
    function plainCtx(ctx) { var o = {}; Object.keys(ctx).forEach(function (k) { if (typeof ctx[k] !== 'function') o[k] = ctx[k]; }); return o; }

    var AGENT_TOOLS = {
        sql: 'sql — read the APEX (Oracle) database of the warehouse app. input: one SELECT statement (Oracle SQL, FETCH FIRST n ROWS ONLY). Returns rows.',
        fusionsql: 'fusionsql — read Oracle Fusion Cloud tables with SQL (read-only). input: one SELECT statement. Returns rows.',
        http: 'http — GET a URL. input: the https URL. Returns the answer (JSON or text).',
        memory: 'memory — this flow\'s memory between runs. input: {"op":"get"|"set","key":"…","value":…}.',
        flows: 'flow — run another flow. input: {"flow":"<key>","inputs":{…}}. Returns its output.'
    };

    /**
     * Runs a flow. opts: { inputs, adapters, onEvent(ev), isCancelled(), runId, user, pod, flowKey, trigger, depth,
     *                     resume: { ctx, node, decision, frames } , maxSteps }
     * Returns a promise of { status: ok | failed | cancelled, output, error, failedNode, ctx, trace, steps, cost }.
     */
    AFE.execute = function (flow, opts) {
        opts = opts || {};
        var A = opts.adapters || {}, T = AFC ? AFC.TYPES : {}, N = byId(flow);
        var emit = function (ev) { try { if (opts.onEvent) opts.onEvent(ev); } catch (e) { } };
        var isCancelled = function () { return !!(opts.isCancelled && opts.isCancelled()); };
        var maxSteps = opts.maxSteps || 1000, steps = 0, trace = [], cost = 0, depth = opts.depth || 0;
        var now = new Date(), tomorrow = new Date(now.getTime() + 86400000);
        var ctx = opts.resume && opts.resume.ctx ? opts.resume.ctx : opts.from && opts.from.ctx ? opts.from.ctx : {};
        Object.assign(ctx, { $today: ymd(now), $tomorrow: ymd(tomorrow), $now: stamp(now), $user: opts.user || '', $pod: opts.pod || 'PROD', $runId: opts.runId || '', $flow: opts.flowKey || '', $trigger: opts.trigger || 'MANUAL' });
        var endState = { status: 'ok', output: undefined, message: '' };
        var need = function (k, what) { if (typeof A[k] !== 'function' && !(A[k] && typeof A[k] === 'object')) throw new Error(what + ' needs the Gray\'s WMS app (open Agent Flow inside the app).'); return A[k]; };
        var ai = function (req) { return Promise.resolve(need('ai', 'An AI step')(Object.assign({ flow: opts.flowKey, runId: opts.runId }, req))).then(function (r) { if (r && r.cost) cost += +r.cost || 0; return r; }); };
        var snap = function (n, fs) { return { ctx: JSON.parse(AFE.snapshot(plainCtx(ctx))), node: n.id, frames: clone(fs) }; };
        var human = function (n, task, fs) {
            task = Object.assign({ nodeId: n.id, nodeTitle: n.title, assignees: (n.config || {}).assignees || '', notify: !!(n.config || {}).notify, hours: +(n.config || {}).hours || 24 }, task);
            emit({ type: 'waiting', node: n.id, task: task });
            return Promise.resolve(need('human', 'A people step')(task, snap(n, fs))).then(function (d) { emit({ type: 'answered', node: n.id, decision: d }); return d || { decision: 'rejected' }; });
        };
        var approval = function (n, title, message, show, fs) {
            return human(n, { kind: 'APPROVAL', title: title, message: message, show: show }, fs).then(function (d) {
                ctx.$decision = { decision: d.decision, by: d.by || '', comment: d.comment || '', at: stamp(new Date()) };
                if (d.decision !== 'approved') throw new Error('Not approved' + (d.by ? ' by ' + d.by : '') + (d.comment ? ': ' + d.comment : ''));
            });
        };

        function rec(n, status, extra) {
            var s = Object.assign({ i: trace.length + 1, node: n.id, type: n.type, title: n.title || (T[n.type] || {}).label, status: status, at: stamp(new Date()) }, extra || {});
            trace.push(s); return s;
        }

        async function runAgent(n, c, fs, step) {
            var system = AFE.render(c.system, ctx), prompt = AFE.render(c.prompt, ctx);
            var tools = (c.tools || []).filter(function (t) { return AGENT_TOOLS[t]; });
            if (c.format === 'json') system += '\n\nAnswer ONLY with JSON' + (c.schema ? ' shaped like: ' + c.schema : '') + '. No text around it.';
            if (!tools.length) {
                var r = await ai({ system: system, prompt: prompt, model: c.model, maxTokens: +c.maxTokens || 4000, node: n.title, purpose: 'agent' });
                var text = r && r.text != null ? r.text : str(r);
                return c.format === 'json' ? AFE.parseJson(text) : text;
            }
            system += '\n\nYou can use tools. Each turn, answer with exactly ONE JSON object and nothing else:\n' +
                '  {"thought":"…","tool":"<name>","input":…}   to use a tool, or\n  {"final": <your answer>}   when you are done.\nTools:\n' +
                tools.map(function (t) { return '- ' + AGENT_TOOLS[t]; }).join('\n') + (tools.indexOf('flows') >= 0 && c.flows ? '\nFlows you may run: ' + c.flows : '') +
                '\nUse a tool only when you need data you do not have. Never invent data.';
            var msgs = [{ role: 'user', content: prompt }], maxS = Math.min(20, Math.max(1, +c.maxSteps || 6)), sub = step.sub = [];
            for (var k = 0; k <= maxS; k++) {
                if (isCancelled()) throw CANCEL;
                if (k === maxS) msgs.push({ role: 'user', content: 'You have used all your tool steps. Answer now with {"final": …}.' });
                var res = await ai({ system: system, messages: msgs, model: c.model, maxTokens: +c.maxTokens || 4000, node: n.title, purpose: 'agent' });
                var txt = res && res.text != null ? res.text : str(res), obj = null;
                try { obj = AFE.parseJson(txt); } catch (e) { obj = { final: txt }; }
                if (!isObj(obj) || obj.final !== undefined || !obj.tool || k === maxS) {
                    var fin = isObj(obj) && obj.final !== undefined ? obj.final : txt;
                    if (c.format === 'json' && typeof fin === 'string') { try { fin = AFE.parseJson(fin); } catch (e2) { } }
                    if (c.format !== 'json' && typeof fin !== 'string') fin = JSON.stringify(fin, null, 2);
                    return fin;
                }
                var tool = String(obj.tool).toLowerCase(), input = obj.input, out, ok = true;
                emit({ type: 'tool', node: n.id, tool: tool, input: input, thought: obj.thought });
                try {
                    if (tool === 'sql' && tools.indexOf('sql') >= 0) { if (!AFE.readOnly(input)) throw new Error('Only one SELECT is allowed.'); out = await need('sql', 'SQL')(String(input), 200); }
                    else if (tool === 'fusionsql' && tools.indexOf('fusionsql') >= 0) { if (!AFE.readOnly(input)) throw new Error('Only one SELECT is allowed.'); out = await need('fusionSql', 'Fusion SQL')(String(input), 'LOGIN', 200); }
                    else if (tool === 'http' && tools.indexOf('http') >= 0) { var hr = await need('http', 'HTTP')('GET', String(input), ''); out = hr && hr.json != null ? hr.json : hr && hr.text; }
                    else if (tool === 'memory' && tools.indexOf('memory') >= 0) { var mi = isObj(input) ? input : { op: 'get', key: String(input) }; var mem = need('memory', 'Memory'); out = mi.op === 'set' ? (await mem.set(mi.key, mi.value), 'saved') : await mem.get(mi.key); }
                    else if ((tool === 'flow' || tool === 'flows') && tools.indexOf('flows') >= 0) {
                        var fi = isObj(input) ? input : { flow: String(input) }, allowed = String(c.flows || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
                        if (allowed.length && allowed.indexOf(fi.flow) < 0) throw new Error('Flow ' + fi.flow + ' is not in the list this agent may run.');
                        if (depth >= 5) throw new Error('Flows inside flows are limited to 5 levels.');
                        var sr = await need('subflow', 'Run workflow')(fi.flow, fi.inputs || {}, { depth: depth + 1, parentRun: opts.runId });
                        if (sr.cost) cost += sr.cost;
                        out = sr.status === 'ok' ? sr.output : 'The flow failed: ' + sr.error;
                    }
                    else throw new Error('Unknown tool ' + tool + ' (allowed: ' + tools.join(', ') + ')');
                } catch (te) { ok = false; out = 'ERROR: ' + (te && te.message || te); }
                var obs = typeof out === 'string' ? out : JSON.stringify(out); if (obs && obs.length > 8000) obs = obs.slice(0, 8000) + '… (cut)';
                sub.push({ tool: tool, input: AFE.preview(input, 400), ok: ok, out: AFE.preview(out, 400) });
                emit({ type: 'tool-done', node: n.id, tool: tool, ok: ok, out: AFE.preview(out, 300) });
                msgs.push({ role: 'assistant', content: txt }, { role: 'user', content: 'Result of ' + tool + ':\n' + obs });
            }
            return '';
        }

        // the body of one node → { branch, out }
        async function body(n, fs, step) {
            var c = n.config || {}, R = function (s) { return AFE.render(s, ctx); }, V = function (s) { return AFE.renderValue(s, ctx); };
            var outVar = c.outputVar, set = function (v) { if (outVar) ctx[outVar] = v; ctx.$last = v; return v; };
            switch (n.type) {
                case 'start': return { branch: 'out' };
                case 'agent': return { branch: 'out', out: set(await runAgent(n, c, fs, step)) };
                case 'classify': {
                    var cats = c.categories || [];
                    var sys = 'You sort a text into exactly ONE category. Categories:\n' + cats.map(function (x, i) { return (i + 1) + '. ' + x.name + (x.hint ? ' — ' + x.hint : ''); }).join('\n') +
                        '\nIf none fits, use "other". Answer ONLY with JSON: {"category":"<exact category name or other>","reason":"<one short sentence>","confidence":0-1}';
                    var r = await ai({ system: sys, prompt: R(c.text), model: c.model || 'fast', maxTokens: 400, node: n.title, purpose: 'router' });
                    var o; try { o = AFE.parseJson(r.text); } catch (e) { o = { category: String(r.text || '').trim() }; }
                    var nm = str(o.category).trim().toLowerCase(), hit = cats.filter(function (x) { return String(x.name).trim().toLowerCase() === nm; })[0]
                        || cats.filter(function (x) { return nm && (nm.indexOf(String(x.name).toLowerCase()) >= 0 || String(x.name).toLowerCase().indexOf(nm) >= 0); })[0];
                    set({ category: hit ? hit.name : 'other', reason: o.reason || '', confidence: o.confidence });
                    return { branch: hit ? 'c:' + hit.id : 'other', out: ctx[outVar] };
                }
                case 'extract': {
                    var fl = c.fields || [];
                    var sys2 = 'Extract these fields from the text. Answer ONLY with one JSON object with exactly these keys (null when the text does not say):\n' + fl.map(function (f) { return '- ' + f.key + ' (' + (f.type || 'text') + ')' + (f.hint ? ': ' + f.hint : ''); }).join('\n') + '\nDates as YYYY-MM-DD, numbers without currency or thousands separators.';
                    var r2 = await ai({ system: sys2, prompt: R(c.text), model: c.model || 'fast', maxTokens: 2000, node: n.title, purpose: 'extract' });
                    var obj = AFE.parseJson(r2.text), res = {};
                    fl.forEach(function (f) { res[f.key] = coerce(getPath(obj, f.key), f.type); });
                    return { branch: 'out', out: set(res) };
                }
                case 'query': {
                    var q = R(c.sql); if (!AFE.readOnly(q)) throw new Error('A read node takes one SELECT / WITH only.');
                    return { branch: 'out', out: set(await need('sql', 'APEX SQL')(q, Math.min(5000, +c.maxRows || 500))) };
                }
                case 'fusionsql': {
                    var fq = R(c.sql); if (!AFE.readOnly(fq)) throw new Error('Fusion SQL is read-only: one SELECT / WITH.');
                    return { branch: 'out', out: set(await need('fusionSql', 'Fusion SQL')(fq, c.pod || 'LOGIN', Math.min(50000, +c.maxRows || 1000))) };
                }
                case 'write': {
                    var ws = R(c.sql); if (!ws.trim()) throw new Error('The statement is empty.');
                    if (c.approve) await approval(n, 'Change data in APEX?', 'The flow wants to run this statement:\n\n' + ws, null, fs);
                    return { branch: 'out', out: set(await need('write', 'APEX SQL (write)')(ws)) };
                }
                case 'mra': {
                    var orders = AFE.mraOrders(V(c.orders), c.column), mraMax = Math.max(1, Math.min(200, +c.maxOrders || 50));
                    if (!orders.length) { emit({ type: 'log', node: n.id, level: 'warn', text: 'MRA: no order numbers in ' + (c.orders || '(empty)') + ' — nothing sent.' }); return { branch: 'out', out: set({ instance: '', total: 0, interfaced: 0, already: 0, notRequired: 0, failed: 0, notSent: 0, results: [], failedOrders: [], note: 'No orders to send.' }) }; }
                    if (orders.length > mraMax) throw new Error(orders.length + ' orders — more than the safety limit of ' + mraMax + ' on this node. Raise the limit or send smaller lists.');
                    var inst = c.instance === 'PROD' || c.instance === 'TEST' ? c.instance : (opts.pod === 'TEST' ? 'TEST' : 'PROD'), mraA = need('mra', 'The MRA interface'), tripTxt = R(c.tripId || '').trim();
                    if (c.respectSwitch !== false && typeof A.mraSwitch === 'function') {
                        var flag = await A.mraSwitch(inst);
                        if (flag === 'N') throw new Error('The MRA interface is switched OFF for ' + inst + ' (WMS › MRA Interface) — nothing was sent.');
                    }
                    if (c.approve) await approval(n, 'Send ' + orders.length + ' order(s) to MRA (' + inst + ')?', 'The flow wants to interface ' + (orders.length === 1 ? 'this order' : 'these orders') + ' to the Mauritius Revenue Authority:\n\n' + orders.join(', ') + (tripTxt ? '\n\nTrip ' + tripTxt : '') + '\n\nAn order MRA already has is never sent again.', orders.map(function (o) { return { ORDER_NUMBER: o }; }), fs);
                    emit({ type: 'log', node: n.id, level: 'info', text: 'MRA ' + inst + ': sending ' + orders.length + ' order(s), ' + (+c.parallel || 4) + ' at a time…' });
                    var mr = await mraA({ orders: orders, instance: inst, tripId: tripTxt, parallel: +c.parallel || 4, approval: c.approve ? 'PERSON' : 'FLOW', flow: opts.flowKey || '', node: n.id, runId: opts.runId || '' }, function (p) {
                        if (p && p.kind === 'done') emit({ type: 'log', node: n.id, level: /^(INTERFACED|ALREADY_DONE|NOT_REQUIRED)$/.test(p.status) ? 'ok' : 'error', text: p.order + ' → ' + p.status + (p.irn ? ' · IRN ' + p.irn : '') + (p.message && p.status !== 'INTERFACED' ? ' · ' + AFE.preview(p.message, 160) : '') });
                    });
                    mr = mr || {}; mr.results = mr.results || [];
                    mr.failedOrders = mr.results.filter(function (r) { return r.status === 'FAILED' || r.status === 'NOT_SENT'; }).map(function (r) { return r.order; });
                    set(mr);
                    var bad = mr.failedOrders.length;
                    if (bad && !AFE.outEdges(flow, n.id, 'failed', N).length) throw new Error(bad + ' of ' + mr.results.length + ' order(s) not interfaced: ' + mr.results.filter(function (r) { return r.status === 'FAILED' || r.status === 'NOT_SENT'; }).slice(0, 5).map(function (r) { return r.order + ' (' + AFE.preview(r.message || r.status, 80) + ')'; }).join('; ') + (mr.stopped ? ' — ' + mr.stopped : ''));
                    return { branch: bad ? 'failed' : 'out', out: mr };
                }
                case 'http': {
                    var hr = await need('http', 'HTTP')(c.method || 'GET', R(c.url), c.method === 'POST' ? R(c.body) : '');
                    if (hr && hr.status >= 400) throw new Error('HTTP ' + hr.status + ': ' + AFE.preview(hr.text, 300));
                    return { branch: 'out', out: set(hr && hr.json != null ? hr.json : hr && hr.text) };
                }
                case 'fusionrest': {
                    var m = (c.method || 'GET').toUpperCase(), bodyTxt = m === 'GET' ? '' : R(c.body);
                    if (m !== 'GET' && c.approve) await approval(n, 'Change data in Oracle Fusion?', m + ' ' + R(c.path) + '\n\n' + bodyTxt, null, fs);
                    var fr = await need('fusionRest', 'Fusion REST')(m, R(c.path), bodyTxt, c.pod || 'LOGIN');
                    if (fr && fr.status >= 400) throw new Error('Fusion answered HTTP ' + fr.status + ': ' + AFE.preview(fr.text, 400));
                    return { branch: 'out', out: set(fr && fr.json != null ? fr.json : fr && fr.text) };
                }
                case 'memory': {
                    var mem = need('memory', 'Memory'), key = R(c.key);
                    if (c.op === 'set') { await mem.set(key, V(c.value)); return { branch: 'out', out: 'saved' }; }
                    if (c.op === 'del') { await mem.del(key); return { branch: 'out', out: 'forgotten' }; }
                    return { branch: 'out', out: set(await mem.get(key)) };
                }
                case 'python': {
                    var grid = null, iv = c.inputVar ? AFE.renderValue('{' + String(c.inputVar).replace(/[{}]/g, '') + '}', ctx) : null;
                    if (Array.isArray(iv) && iv.length && isObj(iv[0])) { var gc = colsOf(iv); grid = { columns: gc, rows: iv.slice(0, 100000).map(function (r) { return gc.map(function (k) { return r[k] == null ? '' : str(r[k]); }); }) }; }
                    var pr = await need('python', 'Python')({ code: AFE.pythonWrap(c.code), stdin: AFE.snapshot(plainCtx(ctx), 2000000), grid: grid, packages: String(c.packages || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean), timeout: +c.timeout || 120 });
                    var parsed = AFE.pythonParse(pr.stdout);
                    if (!pr.ok) throw new Error('Python failed: ' + (pr.error || '') + ' ' + String(pr.stderr || '').slice(-800));
                    return { branch: 'out', out: set({ result: parsed.result, stdout: parsed.stdout, stderr: pr.stderr || '', rows: pr.rows || null, image: pr.image || null }) };
                }
                case 'code': return { branch: 'out', out: set(await need('js', 'JavaScript')(c.code, plainCtx(ctx))) };
                case 'setvar': {
                    var vals = {};
                    (c.assignments || []).forEach(function (a) { if (a.key) { ctx[a.key] = V(a.value); vals[a.key] = ctx[a.key]; } });
                    ctx.$last = vals; return { branch: 'out', out: vals };
                }
                case 'transform': return { branch: 'out', out: set(AFE.transform(c, V(c.input), ctx)) };
                case 'condition': {
                    var yes = c.mode === 'js' ? !!(await need('js', 'JavaScript')('return (' + (c.expr || 'false') + ');', plainCtx(ctx))) : AFE.evalRules(c.rules, ctx);
                    ctx.$last = yes; return { branch: yes ? 'true' : 'false', out: yes };
                }
                case 'switch': {
                    var val = V(c.value), hitC = (c.cases || []).filter(function (x) { return AFE.test(c.match || 'eq', val, AFE.render(x.value, ctx)); })[0];
                    ctx.$last = val; return { branch: hitC ? 'c:' + hitC.id : 'default', out: hitC ? hitC.name : 'default' };
                }
                case 'loop': {
                    var items = toArray(V(c.list)).slice(0, Math.max(1, +c.max || 200));
                    var f = { kind: 'loop', node: n.id, i: 0, items: items, collect: [] };
                    await loopFrom(n, f, 0, fs);
                    return { branch: 'done', out: c.collect ? ctx[c.collectVar || 'results'] : items.length + ' round(s)' };
                }
                case 'parallel': {
                    var outs = AFE.outEdges(flow, n.id, 'branches', N), pf = { kind: 'par', node: n.id };
                    await Promise.all(outs.map(function (e) { return execPath(e.to, fs.concat([pf])); }));
                    return { branch: 'done', out: outs.length + ' branch(es)' };
                }
                case 'wait': {
                    var ms = 0;
                    if (c.mode === 'until') { var t = hm(c.until), d = new Date(); if (t != null) { var tgt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(t / 60), t % 60); ms = Math.max(0, tgt - d); } }
                    else ms = Math.min(3600, Math.max(0, +c.seconds || 0)) * 1000;
                    await sleep(Math.min(ms, 3600000), isCancelled);
                    return { branch: 'out', out: Math.round(ms / 1000) + ' s' };
                }
                case 'subflow': {
                    if (depth >= 5) throw new Error('Flows inside flows are limited to 5 levels.');
                    if (c.flow && c.flow === opts.flowKey) throw new Error('A flow cannot run itself.');
                    var inp = {}; (c.inputs || []).forEach(function (x) { if (x.key) inp[x.key] = V(x.value); });
                    var sr = await need('subflow', 'Run workflow')(c.flow, inp, { depth: depth + 1, parentRun: opts.runId });
                    if (sr.cost) cost += sr.cost;
                    if (sr.status !== 'ok') throw new Error('Flow "' + c.flow + '" ' + (sr.status || 'failed') + ': ' + (sr.error || ''));
                    return { branch: 'out', out: set(sr.output) };
                }
                case 'guard': { var g = AFE.guard(c, V(c.value)); ctx.$check = g; return { branch: g.ok ? 'pass' : 'fail', out: g.ok ? 'pass' : g.failed.join('; ') }; }
                case 'approve': {
                    var d1 = await human(n, { kind: 'APPROVAL', title: R(c.title), message: R(c.message), show: c.show ? V(c.show) : null }, fs);
                    ctx.$decision = { decision: d1.decision, by: d1.by || '', comment: d1.comment || '', at: stamp(new Date()) };
                    return { branch: d1.decision === 'approved' ? 'approved' : 'rejected', out: d1.decision + (d1.by ? ' by ' + d1.by : '') };
                }
                case 'input': {
                    var d2 = await human(n, { kind: 'INPUT', title: R(c.title), message: R(c.message), form: c.form || [] }, fs);
                    if (d2.decision === 'rejected') throw new Error('The form was not filled in' + (d2.by ? ' (' + d2.by + ')' : '') + (d2.comment ? ': ' + d2.comment : ''));
                    ctx.$decision = { decision: 'submitted', by: d2.by || '', at: stamp(new Date()) };
                    return { branch: 'out', out: set(d2.values || {}) };
                }
                case 'review': {
                    var draft = R(c.value);
                    var d3 = await human(n, { kind: 'REVIEW', title: R(c.title), message: R(c.instructions), value: draft }, fs);
                    ctx.$decision = { decision: d3.decision, by: d3.by || '', comment: d3.comment || '', at: stamp(new Date()) };
                    set(d3.values && d3.values.text != null ? d3.values.text : draft);
                    return { branch: d3.decision === 'approved' ? 'approved' : 'rejected', out: ctx[outVar] };
                }
                case 'email': {
                    var to = R(c.to), subj = R(c.subject), html = c.format === 'html' ? R(c.body) : AFE.md2html(R(c.body));
                    if (c.approve) await approval(n, 'Send this e-mail?', 'To: ' + to + (c.cc ? '\nCc: ' + R(c.cc) : '') + '\nSubject: ' + subj + '\n\n' + R(c.body), null, fs);
                    await need('email', 'E-mail')({ to: to, cc: R(c.cc), subject: subj, html: html, method: c.method || '' });
                    return { branch: 'out', out: 'sent to ' + to };
                }
                case 'notify': { var nr = await need('notify', 'Alert')({ subject: R(c.subject), text: R(c.text), hook: c.hook || '', emailTo: R(c.emailTo) }); return { branch: 'out', out: nr && nr.sent ? 'sent: ' + str(nr.sent) : 'sent' }; }
                case 'log': { var msg = R(c.message); emit({ type: 'log', node: n.id, level: c.level || 'info', text: msg }); return { branch: 'out', out: msg }; }
                case 'end': {
                    endState.output = c.output ? V(c.output) : undefined; endState.status = c.status === 'failed' ? 'failed' : 'ok'; endState.message = R(c.message);
                    return { branch: null, end: true, out: endState.output };
                }
                default: return { branch: defaultPort(n) };
            }
        }

        async function runNode(n, fs) {
            var t = T[n.type] || {};
            if (t.noRun) return { branch: null };
            if (isCancelled()) throw CANCEL;
            if (++steps > maxSteps) throw new Error('Stopped after ' + maxSteps + ' steps — a loop without an end?');
            var st = n.settings || {};
            emit({ type: 'node-start', node: n.id });
            if (st.disabled) { rec(n, 'skipped', { ms: 0, branch: defaultPort(n) }); emit({ type: 'node-end', node: n.id, status: 'skipped', branch: defaultPort(n) }); return { branch: defaultPort(n) }; }
            var t0 = Date.now(), step = rec(n, 'running', { ms: 0 }), tries = Math.min(5, Math.max(0, +st.retries || 0)), last = null, r = null;
            for (var a = 0; a <= tries; a++) {
                try { r = await withTimeout(body(n, fs, step), +st.timeout || 0); last = null; break; }
                catch (e) {
                    if (e === END || e === CANCEL || (e && e.detach)) throw e;
                    last = e; step.attempt = a + 1;
                    if (a < tries) { emit({ type: 'retry', node: n.id, attempt: a + 1, error: String(e && e.message || e) }); await sleep(Math.min(600, Math.max(1, +st.retryWait || 5)) * 1000 * Math.pow(2, a), isCancelled); }
                }
            }
            step.ms = Date.now() - t0;
            if (last) {
                var msg = String(last && last.message || last);
                step.err = msg;
                if (st.onError === 'continue') { if ((n.config || {}).outputVar) ctx[n.config.outputVar] = null; ctx.$error = msg; step.status = 'error'; step.branch = defaultPort(n); emit({ type: 'node-end', node: n.id, status: 'error', error: msg, branch: step.branch }); return { branch: step.branch }; }
                if (st.onError === 'branch') { ctx.$error = msg; step.status = 'error'; step.branch = 'error'; emit({ type: 'node-end', node: n.id, status: 'error', error: msg, branch: 'error' }); return { branch: 'error' }; }
                step.status = 'failed'; emit({ type: 'node-end', node: n.id, status: 'failed', error: msg });
                var ex = new Error(msg); ex.node = n.id; ex.frames = clone(fs); throw ex;
            }
            step.status = 'ok'; step.branch = r.branch; step.out = AFE.preview(r.out, 1500);
            emit({ type: 'node-end', node: n.id, status: 'ok', branch: r.branch, out: step.out, ms: step.ms, sub: step.sub });
            if (r.end) throw END;
            return r;
        }

        async function follow(n, branch, fs) {
            var outs = AFE.outEdges(flow, n.id, branch, N);
            if (!outs.length) return;
            outs.forEach(function (e) { emit({ type: 'edge', edge: e.id, from: e.from, to: e.to, branch: branch }); });
            if (outs.length === 1) return execPath(outs[0].to, fs);
            var f = { kind: 'fan', node: n.id, port: branch, k: 0 };
            for (var k = 0; k < outs.length; k++) { f.k = k; await execPath(outs[k].to, fs.concat([f])); }
        }
        async function execPath(id, fs) {
            var n = N[id]; if (!n) return;
            var r = await runNode(n, fs);
            if (r.branch == null) return;
            return follow(n, r.branch, fs);
        }
        async function loopFrom(n, f, start, fs) {
            var c = n.config || {}, eachOuts = AFE.outEdges(flow, n.id, 'each', N), inner = fs.concat([f]);
            for (var i = start; i < f.items.length; i++) {
                if (isCancelled()) throw CANCEL;
                f.i = i; ctx[c.itemVar || 'item'] = f.items[i]; if (c.indexVar) ctx[c.indexVar] = i;
                emit({ type: 'loop', node: n.id, i: i, n: f.items.length });
                for (var k = 0; k < eachOuts.length; k++) { emit({ type: 'edge', edge: eachOuts[k].id, from: n.id, to: eachOuts[k].to, branch: 'each' }); await execPath(eachOuts[k].to, inner); }
                if (c.collect) f.collect.push(AFE.renderValue(c.collect, ctx));
            }
            if (c.collect) ctx[c.collectVar || 'results'] = f.collect;
        }

        // resume after a person answered: apply the answer to the waiting node, carry on, then unwind the saved frames
        async function resume(rs) {
            var n = N[rs.node]; if (!n) throw new Error('The node the run waited on is no longer in the flow.');
            var fs = rs.frames || [], d = rs.decision || { decision: 'rejected' }, c = n.config || {}, branch = 'out', t0 = Date.now();
            ctx.$decision = { decision: d.decision, by: d.by || '', comment: d.comment || '', at: stamp(new Date()) };
            if (n.type === 'approve') branch = d.decision === 'approved' ? 'approved' : 'rejected';
            else if (n.type === 'review') { if (c.outputVar) ctx[c.outputVar] = d.values && d.values.text != null ? d.values.text : AFE.render(c.value, ctx); branch = d.decision === 'approved' ? 'approved' : 'rejected'; }
            else if (n.type === 'input') { if (d.decision === 'rejected') throw Object.assign(new Error('The form was not filled in'), { node: n.id }); if (c.outputVar) ctx[c.outputVar] = d.values || {}; }
            else {
                // an approval inside write / email / fusionrest: run the node again with the approval granted
                if (d.decision !== 'approved') throw Object.assign(new Error('Not approved' + (d.by ? ' by ' + d.by : '') + (d.comment ? ': ' + d.comment : '')), { node: n.id });
                var saved = A.human; A.human = function () { A.human = saved; return Promise.resolve(d); };
                try { var rr = await runNode(n, fs); A.human = saved; if (rr.branch != null) await follow(n, rr.branch, fs); } finally { A.human = saved; }
                return unwind(fs);
            }
            rec(n, 'ok', { ms: Date.now() - t0, branch: branch, out: d.decision + (d.by ? ' by ' + d.by : '') + ' (resumed)' });
            emit({ type: 'node-end', node: n.id, status: 'ok', branch: branch });
            await follow(n, branch, fs);
            return unwind(fs);
        }
        async function unwind(fs) {
            for (var j = fs.length - 1; j >= 0; j--) {
                var f = fs[j], inner = fs.slice(0, j), fn = N[f.node]; if (!fn) continue;
                if (f.kind === 'loop') {
                    var c = fn.config || {}; if (c.collect) f.collect.push(AFE.renderValue(c.collect, ctx));
                    await loopFrom(fn, f, f.i + 1, inner);
                    rec(fn, 'ok', { ms: 0, branch: 'done', out: f.items.length + ' round(s) (resumed)' });
                    await follow(fn, 'done', inner);
                } else if (f.kind === 'fan') {
                    var outs = AFE.outEdges(flow, fn.id, f.port, N);
                    for (var k = f.k + 1; k < outs.length; k++) { f.k = k; await execPath(outs[k].to, inner.concat([f])); }
                } else if (f.kind === 'par') {
                    await follow(fn, 'done', inner);
                }
            }
        }

        var started = Date.now();
        var p = (async function () {
            var out = { status: 'ok' };
            try {
                if (opts.resume && opts.resume.node) await resume(opts.resume);
                else if (opts.from && opts.from.node) {
                    // retry / run from a node: the saved variables, then that node and everything after it
                    if (!N[opts.from.node]) throw new Error('The node to start from is no longer in the flow.');
                    await execPath(opts.from.node, opts.from.frames || []);
                    await unwind(opts.from.frames || []);
                } else {
                    var start = (flow.nodes || []).filter(function (n) { return n.type === 'start'; })[0];
                    if (!start) throw new Error('The flow has no Start node.');
                    ((start.config || {}).inputs || []).forEach(function (inp) { if (inp.key && ctx[inp.key] === undefined) ctx[inp.key] = inp.type === 'number' ? toNum(inp.default) : inp.default != null ? inp.default : ''; });
                    Object.keys(opts.inputs || {}).forEach(function (k) { ctx[k] = opts.inputs[k]; });
                    ctx.$input = clone(opts.inputs || {});
                    await execPath(start.id, []);
                }
                out.status = endState.status; out.output = endState.output; if (endState.status === 'failed') out.error = endState.message || 'The flow ended as failed.';
            } catch (e) {
                if (e === END) { out.status = endState.status; out.output = endState.output; if (endState.status === 'failed') out.error = endState.message || 'The flow ended as failed.'; }
                else if (e === CANCEL) { out.status = 'cancelled'; out.error = 'Stopped by a person.'; }
                else if (e && e.detach) { out.status = 'waiting'; out.waiting = e.waiting; }
                else { out.status = 'failed'; out.error = String(e && e.message || e); out.failedNode = e && e.node; out.failedFrames = e && e.frames || []; }
            }
            if (out.output === undefined && out.status === 'ok') out.output = ctx.$last;
            out.ctx = ctx; out.trace = trace; out.steps = steps; out.cost = cost; out.ms = Date.now() - started;
            emit({ type: 'run-end', status: out.status, error: out.error, output: out.output });
            return out;
        })();
        return p;
    };

    /** Variables a node can use: Start inputs, the outputs of every node before it, loop variables, built-ins, and (when a
     *  previous run is given) the columns of rows it saw. */
    AFE.upstreamVars = function (flow, nodeId, lastCtx) {
        var N = byId(flow), T = AFC ? AFC.TYPES : {}, seen = {}, out = [], stack = [nodeId], add = function (v, from, kind) { if (v && !out.some(function (x) { return x.v === v; })) out.push({ v: v, from: from, kind: kind || 'var' }); };
        while (stack.length) {
            var id = stack.pop();
            (flow.edges || []).forEach(function (e) {
                if (e.to !== id || seen[e.from]) return; seen[e.from] = true;
                var n = N[e.from]; if (!n) return; var t = T[n.type] || {};
                (t.outVars ? t.outVars(n.config || {}) : []).forEach(function (v) { add(v, n.title, n.type); });
                stack.push(e.from);
            });
        }
        if (lastCtx) Object.keys(lastCtx).forEach(function (k) {
            if (k[0] === '$') return; var v = lastCtx[k];
            if (!out.some(function (x) { return x.v === k; })) add(k, 'last run', 'run');
            if (Array.isArray(v) && isObj(v[0])) Object.keys(v[0]).slice(0, 14).forEach(function (col) { add(k + '[0].' + col, 'last run', 'col'); });
            else if (isObj(v)) Object.keys(v).slice(0, 14).forEach(function (col) { add(k + '.' + col, 'last run', 'col'); });
        });
        ['$today', '$tomorrow', '$now', '$user', '$pod', '$runId', '$flow', '$last', '$error', '$decision.by'].forEach(function (v) { add(v, 'built-in', 'builtin'); });
        return out;
    };

    root.AFE = AFE;
    if (typeof module !== 'undefined' && module.exports) module.exports = AFE;
})(typeof window !== 'undefined' ? window : globalThis);
