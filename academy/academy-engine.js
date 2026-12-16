/* Fusion Academy · pure engine (window.ACE) — no DOM, no host; node-tested by academy/tests/academy-engine.test.js.
 *   ACADEMY        the content registry the course files fill: ACADEMY.course({...}), ACADEMY.glossary({...}),
 *                  ACADEMY.map({...}) (process maps), ACADEMY.trace({...}) (follow a document live), ACADEMY.path({...})
 *   ACE.md         the lesson Markdown (headings, lists, tables, callouts, ```sql blocks, chips {{t:TABLE}} {{g:term}}
 *                  {{task:…}} {{job:…}} {{nav:A › B}} {{fbdi:…}} {{rest:…}} and lesson links [[id|text]])
 *   ACE.readOnly   a lab's SQL may only read (SELECT / WITH, one statement) — the host runner is read-only too
 *   ACE.fill       {{P_X}} → a quoted literal, {{P_X:num}} → digits, {{KEY}} → a number list, {{KEY:str}} → a string list
 *   ACE.score / examPick / cardAnswer / cardsDue / progress / search / validate
 *   ACE.sim        the simulators: perpetual average cost, standard cost variances, cycle count tolerances,
 *                  item attributes → what the item can do, transfer price → intercompany entries, stock reconciliation */
(function (root) {
    'use strict';
    var E = root.ACE = {};
    var A = root.ACADEMY = root.ACADEMY || { courses: [], glossaryTerms: {}, maps: [], traces: [], paths: [], lineMap: null };
    A.course = function (c) { A.courses = A.courses.filter(function (x) { return x.id !== c.id; }); A.courses.push(c); A.courses.sort(function (a, b) { return (a.order || 99) - (b.order || 99); }); return c; };
    A.glossary = function (g) { Object.keys(g).forEach(function (k) { A.glossaryTerms[k] = g[k]; }); };
    A.map = function (m) { A.maps = A.maps.filter(function (x) { return x.id !== m.id; }); A.maps.push(m); return m; };
    A.trace = function (t) { A.traces = A.traces.filter(function (x) { return x.id !== t.id; }); A.traces.push(t); return t; };
    A.path = function (p) { A.paths = A.paths.filter(function (x) { return x.id !== p.id; }); A.paths.push(p); return p; };

    // ── text helpers ──────────────────────────────────────────────
    var esc = E.esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); };
    E.plain = function (md) {
        return String(md || '').replace(/```[\s\S]*?```/g, ' ').replace(/\{\{(?:t|g|task|job|nav|fbdi|rest):([^}|]+)(?:\|([^}]+))?\}\}/g, function (m, a, b) { return b || a; })
            .replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, '$1').replace(/[*`#>|]/g, ' ').replace(/\[!(TIP|KEY|WARN|NOTE|EXAMPLE)\]/g, ' ').replace(/\s+/g, ' ').trim();
    };
    E.slug = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60); };

    /** inline Markdown on an already escaped string */
    function inline(s) {
        var codes = [];
        s = s.replace(/`([^`]+)`/g, function (m, c) { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
        s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
        s = s.replace(/\{\{(t|g|task|job|nav|fbdi|rest):([^}|]+)(?:\|([^}]+))?\}\}/g, function (m, k, a, b) {
            var v = a.trim(), shown = (b || a).trim();
            if (k === 't') return '<button type="button" class="chip tbl" data-act="describe" data-t="' + v.toUpperCase().replace(/[^A-Z0-9_$#]/g, '') + '" title="Describe this table on your pod">' + shown + '</button>';
            if (k === 'g') return '<span class="gl" tabindex="0" data-g="' + v + '">' + shown + '</span>';
            if (k === 'task') return '<span class="chip task" title="Setup task (search it in Setup and Maintenance)">' + shown + '</span>';
            if (k === 'job') return '<span class="chip job" title="Scheduled process (Tools › Scheduled Processes)">' + shown + '</span>';
            if (k === 'fbdi') return '<span class="chip fbdi" data-fbdi="' + v + '" title="FBDI template">' + shown + '</span>';
            if (k === 'rest') return '<span class="chip rest" data-rest="' + v + '" title="REST resource">' + shown + '</span>';
            return '<span class="navp">' + v.split(/\s*(?:›|&gt;)\s*/).map(function (p) { return '<span>' + p + '</span>'; }).join('<i>›</i>') + '</span>';
        });
        s = s.replace(/\[\[([a-z0-9-]+)\|([^\]]+)\]\]/g, '<a href="#lesson-$1" class="lk" data-act="lesson" data-id="$1">$2</a>');
        s = s.replace(/\u0000(\d+)\u0000/g, function (m, i) { return '<code>' + codes[+i] + '</code>'; });
        return s;
    }
    E.inline = function (text) { return inline(esc(text)); };

    /** block Markdown → HTML (safe: the text is escaped first, only the markup above is produced) */
    E.md = function (text) {
        var lines = String(text || '').replace(/\r/g, '').split('\n'), out = [], i = 0, sqlN = 0;
        function para(buf) { if (buf.length) out.push('<p>' + inline(esc(buf.join(' '))) + '</p>'); }
        var buf = [];
        while (i < lines.length) {
            var ln = lines[i], t = ln.trim();
            if (/^```/.test(t)) {
                para(buf); buf = [];
                var lang = t.slice(3).trim().toLowerCase(), code = []; i++;
                while (i < lines.length && !/^```/.test(lines[i].trim())) { code.push(lines[i]); i++; }
                i++;
                var body = esc(code.join('\n'));
                out.push(lang === 'sql' ? '<div class="sqlblk" data-sql-n="' + (sqlN++) + '"><pre class="code">' + body + '</pre><div class="sqlbar"><button type="button" class="btn sm" data-act="runblock">Run on my pod</button><button type="button" class="btn sm ghost" data-act="copyblock">Copy</button></div></div>'
                    : '<pre class="code">' + body + '</pre>');
                continue;
            }
            if (!t) { para(buf); buf = []; i++; continue; }
            var h = /^(#{2,4})\s+(.*)$/.exec(t);
            if (h) { para(buf); buf = []; var lv = h[1].length; out.push('<h' + lv + ' id="s-' + E.slug(h[2]) + '">' + inline(esc(h[2])) + '</h' + lv + '>'); i++; continue; }
            if (/^>/.test(t)) {
                para(buf); buf = [];
                var q = [];
                while (i < lines.length && /^>/.test(lines[i].trim())) { q.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
                var kind = 'note', m0 = /^\[!(TIP|KEY|WARN|NOTE|EXAMPLE)\]\s*/.exec(q[0] || '');
                if (m0) { kind = m0[1].toLowerCase(); q[0] = q[0].slice(m0[0].length); }
                var label = { tip: 'Tip', key: 'Key point', warn: 'Watch out', note: 'Note', example: 'Example' }[kind];
                out.push('<div class="callout ' + kind + '"><b class="cl">' + label + '</b>' + q.filter(function (x) { return x; }).map(function (x) { return '<p>' + inline(esc(x)) + '</p>'; }).join('') + '</div>');
                continue;
            }
            if (/^\|/.test(t)) {
                para(buf); buf = [];
                var rows = [];
                while (i < lines.length && /^\|/.test(lines[i].trim())) { rows.push(lines[i].trim()); i++; }
                var cells = rows.filter(function (r) { return !/^\|[\s:|-]+\|?$/.test(r); }).map(function (r) { return r.replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); });
                if (cells.length) {
                    var head = cells.shift();
                    out.push('<div class="tblwrap"><table class="mdt"><thead><tr>' + head.map(function (c) { return '<th>' + inline(esc(c)) + '</th>'; }).join('') + '</tr></thead><tbody>' +
                        cells.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + inline(esc(c)) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>');
                }
                continue;
            }
            var ul = /^[-*]\s+/.test(t), ol = /^\d+[.)]\s+/.test(t);
            if (ul || ol) {
                para(buf); buf = [];
                var items = [];
                while (i < lines.length) {
                    var tt = lines[i].trim();
                    if (ul ? /^[-*]\s+/.test(tt) : /^\d+[.)]\s+/.test(tt)) { items.push(tt.replace(ul ? /^[-*]\s+/ : /^\d+[.)]\s+/, '')); i++; }
                    else if (tt && /^\s{2,}/.test(lines[i]) && items.length) { items[items.length - 1] += ' ' + tt; i++; }
                    else break;
                }
                var tag = ul ? 'ul' : 'ol';
                out.push('<' + tag + '>' + items.map(function (x) { return '<li>' + inline(esc(x)) + '</li>'; }).join('') + '</' + tag + '>');
                continue;
            }
            buf.push(t); i++;
        }
        para(buf);
        return out.join('\n');
    };
    /** the ```sql blocks of a lesson body, in order (the page runs block n) */
    E.sqlBlocks = function (text) { var out = [], re = /```sql\n([\s\S]*?)```/gi, m; while ((m = re.exec(String(text || '')))) out.push(m[1].replace(/\s+$/, '')); return out; };
    /** the section headings of a lesson body → [{id, text}] (the "On this page" list) */
    E.headings = function (text) { var out = []; String(text || '').split('\n').forEach(function (l) { var m = /^##\s+(.*)$/.exec(l.trim()); if (m) out.push({ id: 's-' + E.slug(m[1]), text: E.plain(m[1]) }); }); return out; };

    // ── SQL ───────────────────────────────────────────────────────
    function strip(sql) { return String(sql || '').replace(/'(?:[^']|'')*'/g, "''").replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' '); }
    /** a lab statement must only read: one SELECT / WITH, no DML / DDL / PL/SQL outside string literals */
    E.readOnly = function (sql) {
        var s = strip(sql).trim().replace(/;\s*$/, '');
        if (!s) return { ok: false, why: 'The query is empty.' };
        if (!/^(select|with)\b/i.test(s)) return { ok: false, why: 'Only SELECT or WITH queries run here.' };
        if (/;/.test(s)) return { ok: false, why: 'One statement at a time.' };
        var bad = /\b(insert|update|delete|merge|drop|alter|create|truncate|grant|revoke|execute|begin|declare|commit|rollback|call|lock)\b/i.exec(s);
        if (bad) return { ok: false, why: 'The word ' + bad[1].toUpperCase() + ' is not allowed in a lab query.' };
        if (/\b(dbms_|utl_)/i.test(s)) return { ok: false, why: 'Packages (DBMS_ / UTL_) are not allowed in a lab query.' };
        return { ok: true };
    };
    E.lit = function (v) { return "'" + String(v == null ? '' : v).replace(/'/g, "''") + "'"; };
    /** fill placeholders: {{P_X}} literal, {{P_X:num}} number, {{KEY}} number list, {{KEY:str}} string list. → {sql, missing, empty} */
    E.fill = function (sql, vars) {
        vars = vars || {}; var missing = [], empty = [];
        var out = String(sql || '').replace(/\{\{([A-Z0-9_]+)(?::(num|str))?\}\}/g, function (m, k, kind) {
            var v = vars[k];
            if (v == null) { missing.push(k); return m; }
            if (Array.isArray(v)) {
                var vals = v.filter(function (x) { return x != null && x !== ''; });
                if (kind === 'str') vals = vals.map(function (x) { return E.lit(x); });
                else vals = vals.map(function (x) { return String(x).trim(); }).filter(function (x) { return /^-?\d+(\.\d+)?$/.test(x); });
                vals = vals.filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 1000);
                if (!vals.length) { empty.push(k); return 'NULL'; }
                return vals.join(', ');
            }
            if (kind === 'num') { var n = String(v).trim(); if (!/^-?\d+(\.\d+)?$/.test(n)) { empty.push(k); return 'NULL'; } return n; }
            return E.lit(v);
        });
        return { sql: out, missing: missing.filter(function (x, i, a) { return a.indexOf(x) === i; }), empty: empty };
    };
    /** the FUSION tables a query reads (FROM / JOIN), for the Describe buttons after an error */
    E.tablesOf = function (sql) {
        var s = strip(sql), out = [], re = /\b(?:from|join)\s+(?:fusion\.)?([a-z][a-z0-9_$#]*)/gi, m;
        while ((m = re.exec(s))) { var t = m[1].toUpperCase(); if (t !== 'DUAL' && t !== 'SELECT' && out.indexOf(t) < 0) out.push(t); }
        return out;
    };
    E.describeSql = function (t) { t = String(t || '').toUpperCase().replace(/[^A-Z0-9_$#]/g, ''); return "SELECT owner, column_name, data_type, data_length, nullable FROM all_tab_columns WHERE table_name = '" + t + "' ORDER BY owner, column_id"; };
    E.sampleSql = function (t) { t = String(t || '').toUpperCase().replace(/[^A-Z0-9_$#]/g, ''); return 'SELECT * FROM fusion.' + t.toLowerCase() + ' WHERE ROWNUM <= 20'; };
    /** distinct values of the named columns over rows (column names compared upper-case) → {COL: [values]} */
    E.collect = function (rows, cols) {
        var out = {};
        (cols || []).forEach(function (c) {
            var k = String(c).toUpperCase(), seen = {}, vals = [];
            (rows || []).forEach(function (r) { var v = r[k]; if (v == null || v === '') return; var s = String(v); if (!seen[s]) { seen[s] = 1; vals.push(s); } });
            out[k] = vals;
        });
        return out;
    };

    // ── quizzes, exam, flashcards, progress ───────────────────────
    E.score = function (qs, answers) {
        var right = 0, wrong = [];
        (qs || []).forEach(function (q, i) { if (answers && answers[i] === q.a) right++; else wrong.push(i); });
        var total = (qs || []).length;
        return { right: right, total: total, pct: total ? Math.round(right / total * 100) : 0, wrong: wrong };
    };
    function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
    E.shuffle = function (arr, seed) { var a = arr.slice(), r = rng(seed == null ? Date.now() : seed); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
    /** every quiz question of the chosen courses → [{course, lesson, q, o, a, why}] */
    E.pool = function (courses, ids) {
        var out = [];
        (courses || []).forEach(function (c) {
            if (ids && ids.length && ids.indexOf(c.id) < 0) return;
            (c.lessons || []).forEach(function (l) { (l.quiz || []).forEach(function (q, i) { out.push({ id: l.id + '#' + i, course: c.id, lesson: l.id, q: q.q, o: q.o, a: q.a, why: q.why }); }); });
        });
        return out;
    };
    /** n questions spread over the courses (round robin over each course's shuffled questions), options shuffled too */
    E.examPick = function (pool, n, seed) {
        var by = {}, order = [];
        E.shuffle(pool, seed).forEach(function (q) { if (!by[q.course]) { by[q.course] = []; order.push(q.course); } by[q.course].push(q); });
        var out = [], k = 0;
        while (out.length < n && order.some(function (c) { return by[c].length; })) { var c = order[k++ % order.length]; if (by[c].length) out.push(by[c].shift()); }
        var r = rng((seed || 1) * 7 + 3);
        return out.map(function (q) {
            var idx = q.o.map(function (_, i) { return i; });
            for (var i = idx.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
            return Object.assign({}, q, { o: idx.map(function (i) { return q.o[i]; }), a: idx.indexOf(q.a) });
        });
    };
    E.examResult = function (qs, answers) {
        var s = E.score(qs, answers), per = {};
        qs.forEach(function (q, i) { var p = per[q.course] = per[q.course] || { right: 0, total: 0 }; p.total++; if (answers[i] === q.a) p.right++; });
        Object.keys(per).forEach(function (k) { per[k].pct = Math.round(per[k].right / per[k].total * 100); });
        s.per = per; s.pass = s.pct >= 70; s.grade = s.pct >= 90 ? 'Distinction' : s.pct >= 70 ? 'Pass' : 'Not yet';
        return s;
    };
    /** Leitner boxes 1-5: knew it → next box (due 1, 2, 4, 8, 16 days), did not → box 1, due now */
    E.BOX_DAYS = [0, 1, 2, 4, 8, 16];
    E.cardAnswer = function (st, ok, now) {
        now = now || Date.now(); st = st || { box: 0, due: 0, seen: 0 };
        var box = ok ? Math.min(5, (st.box || 0) + 1) : 1;
        return { box: box, due: ok ? now + E.BOX_DAYS[box] * 86400000 : now, seen: (st.seen || 0) + 1, last: now };
    };
    /** the cards to study now: never seen or due, box 1 first */
    E.cardsDue = function (cards, state, now) {
        now = now || Date.now(); state = state || {};
        return cards.filter(function (c) { var s = state[c.id]; return !s || s.due <= now; }).sort(function (a, b) { var x = state[a.id], y = state[b.id]; return (x ? x.box : 0) - (y ? y.box : 0); });
    };
    E.allCards = function (courses) {
        var out = [];
        (courses || []).forEach(function (c) { (c.lessons || []).forEach(function (l) { (l.cards || []).forEach(function (k, i) { out.push({ id: l.id + '~' + i, course: c.id, lesson: l.id, front: k[0], back: k[1] }); }); }); });
        return out;
    };
    /** progress of every course from the per-lesson record {seen, done, quiz} */
    E.progress = function (courses, prog) {
        prog = prog || {}; var all = 0, done = 0, per = {};
        (courses || []).forEach(function (c) {
            var n = (c.lessons || []).length, d = (c.lessons || []).filter(function (l) { return prog[l.id] && prog[l.id].done; }).length;
            var scores = (c.lessons || []).map(function (l) { return prog[l.id] && prog[l.id].quiz; }).filter(function (x) { return x != null; });
            per[c.id] = { done: d, total: n, pct: n ? Math.round(d / n * 100) : 0, quiz: scores.length ? Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length) : null };
            all += n; done += d;
        });
        return { per: per, done: done, total: all, pct: all ? Math.round(done / all * 100) : 0 };
    };
    /** the next lesson to study: the first not done in the path (or in course order) */
    E.nextLesson = function (courses, prog, path) {
        var ids = path && path.lessons ? path.lessons : [];
        if (!ids.length) (courses || []).forEach(function (c) { (c.lessons || []).forEach(function (l) { ids.push(l.id); }); });
        prog = prog || {};
        for (var i = 0; i < ids.length; i++) if (!(prog[ids[i]] && prog[ids[i]].done)) return ids[i];
        return null;
    };
    E.lesson = function (courses, id) {
        for (var i = 0; i < (courses || []).length; i++) { var c = courses[i]; for (var j = 0; j < (c.lessons || []).length; j++) if (c.lessons[j].id === id) return { course: c, lesson: c.lessons[j], index: j }; }
        return null;
    };

    // ── search ────────────────────────────────────────────────────
    function words(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9_]+/g, ' ').split(' ').filter(function (w) { return w.length > 1; }); }
    E.index = function (A0) {
        var docs = [];
        (A0.courses || []).forEach(function (c) {
            (c.lessons || []).forEach(function (l) {
                docs.push({ kind: 'lesson', id: l.id, course: c.id, title: l.title, sub: c.title, text: [l.title, l.goal, l.story, E.plain(l.body), (l.tables || []).map(function (t) { return t[0] + ' ' + t[1]; }).join(' '), (l.setup || []).map(function (t) { return t[0]; }).join(' '), (l.jobs || []).map(function (t) { return t[0]; }).join(' ')].join(' ') });
                (l.pitfalls || []).forEach(function (p, i) { docs.push({ kind: 'pitfall', id: l.id + '!' + i, lesson: l.id, course: c.id, title: p.s, sub: 'Exception · ' + l.title, text: [p.s, p.c, p.f].join(' ') }); });
                (l.tables || []).forEach(function (t) { docs.push({ kind: 'table', id: t[0], lesson: l.id, course: c.id, title: t[0], sub: t[1], text: t[0] + ' ' + t[1] }); });
            });
        });
        Object.keys(A0.glossaryTerms || {}).forEach(function (k) { var g = A0.glossaryTerms[k]; docs.push({ kind: 'term', id: k, title: k, sub: 'Glossary', text: k + ' ' + (g.d || g) }); });
        (A0.maps || []).forEach(function (m) { docs.push({ kind: 'map', id: m.id, title: m.title, sub: 'Process map', text: m.title + ' ' + (m.blurb || '') + ' ' + (m.steps || []).map(function (s) { return s.label + ' ' + (s.note || ''); }).join(' ') }); });
        docs.forEach(function (d) { d.tw = words(d.title); d.w = words(d.text); });
        return docs;
    };
    E.search = function (docs, q, max) {
        var qs = words(q); if (!qs.length) return [];
        var res = [];
        docs.forEach(function (d) {
            var s = 0, all = true;
            qs.forEach(function (w) {
                var hitT = d.tw.some(function (x) { return x.indexOf(w) === 0; }), hit = hitT || d.w.some(function (x) { return x.indexOf(w) === 0; });
                if (!hit) all = false; s += hitT ? 5 : hit ? 1 : 0;
            });
            if (!all) return;
            if (String(d.title).toLowerCase().indexOf(String(q).toLowerCase().trim()) >= 0) s += 6;
            s += { lesson: 3, pitfall: 2, table: 2, term: 2, map: 2 }[d.kind] || 0;
            res.push({ d: d, s: s });
        });
        return res.sort(function (a, b) { return b.s - a.s; }).slice(0, max || 20).map(function (x) { return x.d; });
    };

    // ── content checks (the CI test runs these) ───────────────────
    E.validate = function (A0) {
        var errs = [], ids = {}, courses = A0.courses || [];
        courses.forEach(function (c) {
            if (!c.id || !c.title || !c.tone) errs.push('course without id / title / tone: ' + (c.id || c.title));
            (c.lessons || []).forEach(function (l) {
                if (ids[l.id]) errs.push('duplicate lesson id ' + l.id); ids[l.id] = 1;
                if (!l.title || !l.goal || !l.body) errs.push(l.id + ': title, goal and body are required');
                (l.quiz || []).forEach(function (q, i) {
                    if (!q.q || !Array.isArray(q.o) || q.o.length < 2 || !(q.a >= 0 && q.a < q.o.length) || !q.why) errs.push(l.id + ' quiz ' + i + ': needs q, 2+ options, a valid answer and why');
                });
                (l.labs || []).concat((l.pitfalls || []).filter(function (p) { return p.sql; }).map(function (p) { return { id: 'pitfall', sql: p.sql }; })).forEach(function (lab) {
                    var ro = E.readOnly(E.fill(lab.sql, Object.assign({}, (lab.params || []).reduce(function (o, p) { o[p.n] = p.d == null ? 'X' : p.d; return o; }, {}))).sql);
                    if (!ro.ok) errs.push(l.id + ' lab ' + lab.id + ': ' + ro.why);
                    var left = E.fill(lab.sql, (lab.params || []).reduce(function (o, p) { o[p.n] = p.d == null ? 'X' : p.d; return o; }, {})).missing;
                    if (left.length) errs.push(l.id + ' lab ' + lab.id + ': no parameter for ' + left.join(', '));
                });
                E.sqlBlocks(l.body).forEach(function (s, i) { var ro = E.readOnly(s); if (!ro.ok) errs.push(l.id + ' sql block ' + i + ': ' + ro.why); });
                (l.cards || []).forEach(function (k, i) { if (!k || !k[0] || !k[1]) errs.push(l.id + ' card ' + i + ' needs front and back'); });
            });
        });
        courses.forEach(function (c) { (c.lessons || []).forEach(function (l) {
            (l.links || []).forEach(function (x) { if (!ids[x]) errs.push(l.id + ' links to unknown lesson ' + x); });
            String(l.body || '').replace(/\[\[([a-z0-9-]+)\|/g, function (m, x) { if (!ids[x]) errs.push(l.id + ' body links to unknown lesson ' + x); return m; });
        }); });
        (A0.maps || []).forEach(function (m) { (m.steps || []).forEach(function (s) { if (s.lesson && !ids[s.lesson]) errs.push('map ' + m.id + ' step ' + s.id + ' → unknown lesson ' + s.lesson); if ((m.lanes || []).indexOf(s.lane) < 0) errs.push('map ' + m.id + ' step ' + s.id + ' lane ' + s.lane + ' not in lanes'); }); });
        (A0.traces || []).forEach(function (t) {
            var have = {}; (t.params || []).forEach(function (p) { have[p.n] = 1; });
            (t.steps || []).forEach(function (s) {
                var vars = {}; Object.keys(have).forEach(function (k) { vars[k] = 'X'; });
                var f = E.fill(s.sql, vars);
                f.missing.forEach(function (k) { if (!have[k]) errs.push('trace ' + t.id + ' step ' + s.key + ' uses {{' + k + '}} before a step outputs it'); });
                var ro = E.readOnly(f.sql); if (!ro.ok) errs.push('trace ' + t.id + ' step ' + s.key + ': ' + ro.why);
                (s.outputs || []).forEach(function (o) { have[o.toUpperCase()] = 1; });
                if (s.lesson && !ids[s.lesson]) errs.push('trace ' + t.id + ' step ' + s.key + ' → unknown lesson ' + s.lesson);
            });
        });
        (A0.paths || []).forEach(function (p) { (p.lessons || []).forEach(function (x) { if (!ids[x]) errs.push('path ' + p.id + ' → unknown lesson ' + x); }); });
        if (A0.lineMap) Object.keys(A0.lineMap.stations || {}).forEach(function (k) { if (!ids[k]) errs.push('line map station for unknown lesson ' + k); });
        return errs;
    };

    // ── pasted tables + CSV ───────────────────────────────────────
    /** text pasted from Excel / CSV → {cols, rows} (tab, ; or , — the first line is the header) */
    E.parseTable = function (text) {
        var lines = String(text || '').replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); });
        if (!lines.length) return { cols: [], rows: [] };
        var sep = /\t/.test(lines[0]) ? '\t' : /;/.test(lines[0]) && !/,/.test(lines[0]) ? ';' : ',';
        function split(l) {
            if (sep === '\t') return l.split('\t').map(function (x) { return x.trim(); });
            var out = [], cur = '', q = false;
            for (var i = 0; i < l.length; i++) { var ch = l[i]; if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === sep) { out.push(cur.trim()); cur = ''; } else cur += ch; }
            out.push(cur.trim()); return out;
        }
        var cols = split(lines[0]).map(function (c) { return c.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, ''); });
        var rows = lines.slice(1).map(function (l) { var v = split(l), o = {}; cols.forEach(function (c, i) { o[c] = v[i] == null ? '' : v[i]; }); return o; });
        return { cols: cols, rows: rows };
    };
    E.csv = function (cols, rows) {
        function q(v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
        return [cols.map(q).join(',')].concat((rows || []).map(function (r) { return cols.map(function (c) { return q(r[c]); }).join(','); })).join('\n');
    };
    function num(v) { if (v == null || v === '') return 0; var n = +String(v).replace(/,/g, ''); return isNaN(n) ? 0 : n; }
    E.num = num;
    E.round = function (v, d) { var f = Math.pow(10, d == null ? 2 : d); return Math.round((+v || 0) * f) / f; };

    // ── simulators ────────────────────────────────────────────────
    var S = E.sim = {};
    /** Perpetual average: receipts at their cost move the average; issues leave at the current average; a receipt into
     *  negative on-hand values the covered part at the average and the rest at the receipt cost (Fusion's default
     *  behaviour is close to this — the exact handling of negative quantities is a cost-profile choice). */
    S.avgCost = function (events, start) {
        var q = num(start && start.qty), avg = num(start && start.cost), v = q * avg, rows = [], varTotal = 0;
        (events || []).forEach(function (e, i) {
            var qty = Math.abs(num(e.qty)), c = num(e.cost), val = 0, variance = 0, note = '';
            if (e.type === 'receipt') {
                val = qty * c;
                if (q >= 0) { q += qty; v += val; avg = q ? v / q : c; note = 'The receipt cost is blended into the average: (old value + receipt value) ÷ new quantity.'; }
                else {
                    var nq = q + qty;
                    // the units issued while on-hand was negative went out at the old average; the receipt now replaces them at its own cost
                    variance = (q < 0 ? Math.min(-q, qty) : 0) * (c - avg);
                    if (nq > 0) { v = nq * c; avg = c; } else v = nq * avg;
                    q = nq; note = 'Receipt into negative on-hand: the shortage was issued at the old average, the difference to the receipt cost is a variance.';
                }
            } else if (e.type === 'issue') {
                val = -qty * avg; q -= qty; v = q * avg;
                note = q < 0 ? 'On-hand is now negative: the issue is valued at the last average and the next receipt settles the difference.' : 'Issues leave at the current average — the average does not change.';
            } else if (e.type === 'adjust') {
                val = q * c - v; v = q * c; avg = c; note = 'Cost adjustment: the on-hand is revalued at the new unit cost; the difference goes to the adjustment account.';
            } else if (e.type === 'ipv') {
                // the invoice price differs from the PO price after the receipt: qty invoiced × (invoice price − PO price)
                var diff = qty * c, onShare = q > 0 ? Math.min(1, q / Math.max(qty, 1)) : 0;
                val = diff * onShare; variance = diff - val; v += val; avg = q > 0 ? v / q : avg;
                note = 'Invoice price variance: the share still on hand (' + E.round(onShare * 100, 0) + ' %) changes the average, the rest is a variance.';
            }
            varTotal += variance;
            rows.push({ n: i + 1, type: e.type, qty: qty, cost: c, value: E.round(val), variance: E.round(variance), onhand: E.round(q, 4), total: E.round(v), avg: E.round(avg, 4), note: note });
        });
        return { rows: rows, onhand: E.round(q, 4), value: E.round(v), avg: E.round(avg, 4), variance: E.round(varTotal) };
    };
    /** Standard cost: inventory always at standard; differences become variances */
    S.stdCost = function (std, events) {
        var s = num(std), q = 0, rows = [], ppv = 0, adj = 0;
        (events || []).forEach(function (e, i) {
            var qty = Math.abs(num(e.qty)), c = num(e.cost), row = { n: i + 1, type: e.type, qty: qty, cost: c, inv: 0, variance: 0, note: '' };
            if (e.type === 'receipt') { row.inv = qty * s; row.variance = E.round(qty * (c - s)); ppv += row.variance; q += qty; row.note = row.variance ? 'Purchase price variance: (PO price − standard) × quantity.' : 'Received at standard — no variance.'; }
            else if (e.type === 'issue') { row.inv = -qty * s; q -= qty; row.note = 'Issued at standard.'; }
            else if (e.type === 'update') { row.variance = E.round(q * (c - s)); adj += row.variance; row.note = 'New standard published: on-hand revalued, the difference is a standard cost adjustment.'; s = c; }
            row.inv = E.round(row.inv); row.onhand = q; row.std = s; row.value = E.round(q * s);
            rows.push(row);
        });
        return { rows: rows, onhand: q, value: E.round(q * s), ppv: E.round(ppv), adjustment: E.round(adj), std: s };
    };
    /** cycle count: adjustment quantity / value against the tolerances → approval needed? */
    S.cycleCount = function (o) {
        var sys = num(o.sys), cnt = num(o.count), uc = num(o.unitCost), adj = cnt - sys, val = adj * uc;
        var pct = sys ? adj / sys * 100 : (adj ? 100 : 0);
        var tq = adj >= 0 ? num(o.qtyPos) : num(o.qtyNeg), tv = adj >= 0 ? num(o.valPos) : num(o.valNeg);
        var inQty = !tq || Math.abs(pct) <= tq, inVal = !tv || Math.abs(val) <= tv, inTol = inQty && inVal;
        var hitQ = o.hitQty == null ? null : num(o.hitQty);
        var hit = hitQ == null ? null : Math.abs(pct) <= hitQ;
        var mode = o.approval || 'OUT_OF_TOLERANCE', needs = mode === 'ALWAYS' ? !!adj : mode === 'NEVER' ? false : !inTol;
        var recount = !inTol && o.recount ? true : false;
        var outcome = !adj ? 'No adjustment — the count matches the system.' : recount && (o.recountsLeft == null || num(o.recountsLeft) > 0) ? 'Out of tolerance: a recount is requested before anything is adjusted.'
            : needs ? 'Out of tolerance (or approval always required): the adjustment waits for an approver — nothing moves until it is approved.' : 'Within tolerance: the adjustment posts automatically as a cycle count transaction.';
        return { adjQty: E.round(adj, 4), adjValue: E.round(val), pct: E.round(pct, 2), inQty: inQty, inValue: inVal, inTolerance: inTol, needsApproval: needs, recount: recount, hit: hit, outcome: outcome };
    };
    /** item attributes → what Fusion lets the item do (a teaching model of the status / operational attributes) */
    S.ITEM_ATTRS = [
        ['inventoryItem', 'Inventory item', 'The item can be held in inventory (prerequisite for stockable).'],
        ['stockable', 'Stockable', 'On-hand can be kept in subinventories.'],
        ['transactable', 'Transactable', 'Inventory transactions (receipts to stock, transfers, issues) are allowed.'],
        ['reservable', 'Reservable', 'Stock can be reserved against demand.'],
        ['purchasable', 'Purchasable', 'New purchase orders and requisitions can use the item.'],
        ['purchased', 'Purchased', 'The item is bought (the Purchasing attribute group applies).'],
        ['customerOrdered', 'Customer ordered', 'The item can appear on sales orders (Sales and Order Management).'],
        ['customerOrderable', 'Customer orderable', 'New sales order lines are allowed now.'],
        ['shippable', 'Shippable', 'Order lines go to Shipping (pick, pack, ship).'],
        ['invoiceEnabled', 'Invoice enabled', 'Receivables can invoice the line (AutoInvoice).'],
        ['invoiceable', 'Invoiceable item', 'The item can appear on an invoice.'],
        ['costingEnabled', 'Costing enabled', 'Cost Management keeps a cost for the item.'],
        ['assetValue', 'Inventory asset value', 'The on-hand is valued as an asset (inventory valuation account).'],
        ['lotControl', 'Lot control', 'Every transaction needs a lot number.'],
        ['serialControl', 'Serial control', 'Serial numbers are captured (at receipt, at sales order issue …).']
    ];
    S.itemCan = function (a) {
        a = a || {}; var out = [];
        function chk(label, ok, why, needs) { out.push({ label: label, ok: !!ok, why: ok ? why : 'Blocked — needs ' + needs.join(' + ') + '.' }); }
        chk('Create a purchase order line', a.purchased && a.purchasable, 'Purchased and Purchasable are set.', ['Purchased', 'Purchasable']);
        chk('Receive into a stock subinventory', a.inventoryItem && a.stockable && a.transactable && a.purchased, 'Stockable and Transactable: the receipt can be delivered to inventory.', ['Inventory item', 'Stockable', 'Transactable']);
        chk('Receive to an expense destination only', a.purchased && !(a.stockable && a.transactable), 'Not stocked: delivered to expense, no on-hand.', ['Purchased (and not stockable)']);
        chk('Move stock (subinventory / org transfer)', a.stockable && a.transactable, 'Transactable stock can move.', ['Stockable', 'Transactable']);
        chk('Reserve against a sales order', a.stockable && a.reservable, 'Reservable stock.', ['Stockable', 'Reservable']);
        chk('Enter a sales order line', a.customerOrdered && a.customerOrderable, 'Customer ordered + orderable.', ['Customer ordered', 'Customer orderable']);
        chk('Pick and ship the order line', a.shippable && a.stockable && a.transactable, 'Shippable stock leaves with a sales order issue.', ['Shippable', 'Stockable', 'Transactable']);
        chk('Invoice the customer', a.invoiceable && a.invoiceEnabled, 'AutoInvoice can create the invoice line.', ['Invoiceable item', 'Invoice enabled']);
        chk('Value the on-hand in the balance sheet', a.costingEnabled && a.assetValue && a.stockable, 'Costed asset: on-hand appears in inventory valuation.', ['Costing enabled', 'Inventory asset value', 'Stockable']);
        var warn = [];
        if (a.stockable && !a.inventoryItem) warn.push('Stockable needs Inventory item.');
        if (a.transactable && !a.stockable) warn.push('Transactable without Stockable: the item can be transacted only through non-stock flows.');
        if (a.reservable && !a.stockable) warn.push('Reservable has no effect without Stockable.');
        if (a.assetValue && !a.costingEnabled) warn.push('Inventory asset value needs Costing enabled.');
        if (a.serialControl && a.lotControl) warn.push('Lot and serial control together: every serial belongs to a lot — plan the receiving screens.');
        if (a.customerOrderable && !a.customerOrdered) warn.push('Customer orderable without Customer ordered is not a valid combination.');
        if (a.purchasable && !a.purchased) warn.push('Purchasable without Purchased is not a valid combination.');
        return { can: out, warnings: warn };
    };
    /** transfer between legal entities: the transfer price and the entries of each side (+ the group elimination) */
    S.transfer = function (o) {
        var qty = num(o.qty), cost = num(o.cost), method = o.method || 'MARKUP', price = method === 'MARKUP' ? cost * (1 + num(o.markup) / 100) : num(o.price);
        var rate = num(o.rate) || 1, value = E.round(qty * price), costV = E.round(qty * cost), recvValue = E.round(value * rate), margin = E.round(value - costV);
        var sellCcy = o.sellCcy || 'MUR', buyCcy = o.buyCcy || sellCcy;
        var sell = [
            { acct: 'Intercompany COGS', dr: costV, cr: 0, src: 'Cost Management — logical sales order issue at cost' },
            { acct: 'Inventory (shipping org)', dr: 0, cr: costV, src: 'Cost Management' },
            { acct: 'Intercompany receivable', dr: value, cr: 0, src: 'Receivables — intercompany AR invoice' },
            { acct: 'Intercompany revenue', dr: 0, cr: value, src: 'Receivables' }
        ];
        var buy = [
            { acct: 'Inventory (receiving org) at transfer price', dr: recvValue, cr: 0, src: 'Cost Management — logical receipt at transfer price' },
            { acct: 'Intercompany accrual', dr: 0, cr: recvValue, src: 'Cost Management / Receipt Accounting' },
            { acct: 'Intercompany accrual', dr: recvValue, cr: 0, src: 'Payables — intercompany AP invoice matched' },
            { acct: 'Intercompany payable', dr: 0, cr: recvValue, src: 'Payables' }
        ];
        var elim = [
            { acct: 'Intercompany revenue', dr: value, cr: 0 },
            { acct: 'Intercompany COGS', dr: 0, cr: costV },
            { acct: 'Inventory (unrealised profit while unsold)', dr: 0, cr: margin },
            { acct: 'Intercompany payable', dr: value, cr: 0 },
            { acct: 'Intercompany receivable', dr: 0, cr: value }
        ];
        return { price: E.round(price, 4), value: value, cost: costV, margin: margin, marginPct: costV ? E.round(margin / costV * 100, 2) : 0, recvValue: recvValue, sellCcy: sellCcy, buyCcy: buyCcy, sell: sell, buy: buy, elim: elim };
    };
    /** external stock list vs Fusion on-hand by key → [{key, ext, fusion, diff, status}] */
    S.reconcile = function (ext, fus, keyOf, qtyExt, qtyFus) {
        var map = {}, out = [];
        (ext || []).forEach(function (r) { var k = keyOf(r); if (!k) return; var m = map[k] = map[k] || { key: k, ext: 0, fusion: 0, inExt: false, inFus: false }; m.ext += num(qtyExt(r)); m.inExt = true; });
        (fus || []).forEach(function (r) { var k = keyOf(r); if (!k) return; var m = map[k] = map[k] || { key: k, ext: 0, fusion: 0, inExt: false, inFus: false }; m.fusion += num(qtyFus(r)); m.inFus = true; });
        Object.keys(map).forEach(function (k) {
            var m = map[k]; m.ext = E.round(m.ext, 4); m.fusion = E.round(m.fusion, 4); m.diff = E.round(m.ext - m.fusion, 4);
            m.status = !m.inFus ? 'ONLY_EXTERNAL' : !m.inExt ? 'ONLY_FUSION' : Math.abs(m.diff) < 1e-9 ? 'MATCH' : 'DIFFERENT';
            out.push(m);
        });
        var rank = { DIFFERENT: 0, ONLY_EXTERNAL: 1, ONLY_FUSION: 2, MATCH: 3 };
        return out.sort(function (a, b) { return rank[a.status] - rank[b.status] || Math.abs(b.diff) - Math.abs(a.diff) || (a.key < b.key ? -1 : 1); });
    };
})(typeof window !== 'undefined' ? window : globalThis);
