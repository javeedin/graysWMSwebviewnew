/* ============================================================================
   Inventory › API log — "what API is this page running?"
   Every call a page sends through its host bridge (_invSendToCS) is recorded here:
   the method, the full Fusion REST address (or the SQL of a Fusion SQL query), the
   pod, the HTTP status, the time it took, how many rows came back and Fusion's answer.
   Each call is filed under the panel that was on screen when it started, so the
   `</> API` button of a panel shows that panel's calls:
       <button class="inv-api-btn" data-api-panel="search-lots" onclick="INV_API.open('search-lots')">…
   The host adds the Authorization header (the integration user of ARMODULE/fusion);
   it never reaches the page, so it is never shown and a cURL copy carries a placeholder.
   Nothing is stored: the log lives in this window (the last 300 calls).
   ============================================================================ */
(function () {
    'use strict';

    var MAX = 300;
    var SKIP = { getInventoryCache: 1, saveInventoryCache: 1, saveFileAs: 1, revealFile: 1 };
    var log = [], seq = 0, seen = {}, view = null;   // view = { panel, all, open: {id: true} }
    var NAMES = { 'query-onhand': 'Query Onhand', 'search-lots': 'Search Lots', 'item-lots': 'Inventory Item Lots',
                  'org-list': 'Organizations', 'subinv-list': 'Subinventories', welcome: 'Start page' };

    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function activePanel() { var p = document.querySelector('.panel.active'); return p && p.id ? p.id.replace(/^panel-/, '') : ''; }
    function pod() { try { return window.INV_POD ? INV_POD.pod() : ''; } catch (e) { return ''; } }
    function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function clock(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }

    var KINDS = {
        executeOracleFusionGet: { method: 'GET', where: 'Fusion REST' },
        executeOracleFusionPost: { method: 'POST', where: 'Fusion REST' },
        executeOracleFusionPatch: { method: 'PATCH', where: 'Fusion REST' },
        executeGet: { method: 'GET', where: 'APEX' },
        executePost: { method: 'POST', where: 'APEX' },
        fusionSqlExecute: { method: 'SQL', where: 'Fusion SQL' }
    };

    /** A short name for a call: its label, else the REST resource and its filter. */
    function nameOf(e) {
        if (e.label) return e.label;
        if (e.method === 'SQL') return 'Fusion SQL query';
        var u = e.url || '';
        var m = /\/resources\/[^/]+\/([^?]+)/.exec(u) || /\/ords\/[^/]+\/(.+?)(\?|$)/.exec(u);
        return m ? decodeURIComponent(m[1]) : (e.action || 'call');
    }

    /** The q= filter of an address, decoded, for reading. */
    function filterOf(u) {
        var m = /[?&]q=([^&]*)/.exec(u || '');
        if (!m) return '';
        try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { return m[1]; }
    }

    function excerpt(x, max) {
        var s;
        try {
            s = typeof x === 'string' ? x : JSON.stringify(x, null, 2)
                // a list of plain values on one line ("columns": ["A", "B"]) instead of one line each
                .replace(/\[\n\s*((?:(?:"(?:[^"\\\n]|\\.)*"|-?\d[\d.eE+-]*|true|false|null),\n\s*)*(?:"(?:[^"\\\n]|\\.)*"|-?\d[\d.eE+-]*|true|false|null))\n\s*\]/g,
                    function (m, inner) { return '[' + inner.replace(/,\n\s*/g, ', ') + ']'; });
        } catch (e) { s = String(x); }
        s = s || '';
        return s.length > max ? s.slice(0, max) + '\n… (' + (s.length - max).toLocaleString() + ' more characters)' : s;
    }

    /** Called by the bridge before a message goes to the host; null = not recorded. */
    function start(message) {
        var label = message._label || '', panel = message._panel || '';
        delete message._label; delete message._panel;
        var k = KINDS[message.action];
        if (!k || SKIP[message.action]) return null;
        var e = {
            id: ++seq, panel: panel || activePanel(), action: message.action, method: k.method, where: k.where,
            url: message.fullUrl || message.url || '', sql: message.sql || '', body: message.body || null,
            label: label, pod: message.instance || pod(), cred: message.credentials || '', at: new Date(), t0: now(), state: 'running'
        };
        log.push(e);
        if (log.length > MAX) log.splice(0, log.length - MAX);
        changed();
        return e;
    }

    /** Called with the host's answer: (err, data, the raw reply). */
    function end(e, err, data, resp) {
        if (!e) return;
        e.ms = Math.round(now() - e.t0);
        e.status = resp && resp.statusCode != null ? resp.statusCode : null;
        var d = data;
        if (typeof d === 'string') { try { d = JSON.parse(d); } catch (x) {} }
        if (err) {
            e.state = 'error'; e.error = String(err);
        } else if (d && d.ReturnStatus === 'Error') {
            e.state = 'error';
            e.error = d.ErrorExplanation || d.title || d.detail || 'Fusion API error';
            e.code = d.ErrorCode || '';
            if (e.status == null) { var m = /^HTTP_(\d{3})$/.exec(e.code); if (m) e.status = +m[1]; }
        } else if (e.method === 'SQL' && d && d.success === false) {
            e.state = 'error'; e.error = d.error || 'The query failed';
        } else {
            e.state = 'ok';
        }
        if (d && d.items && d.items.length != null) {
            e.rows = d.items.length; e.hasMore = !!d.hasMore;
            var shown = d.items.slice(0, 3), rest = d.items.length - shown.length;
            var a = { count: d.count != null ? d.count : d.items.length, hasMore: d.hasMore, limit: d.limit, offset: d.offset, items: shown };
            if (rest > 0) a['…'] = rest + ' more item(s) not shown here';
            e.answer = excerpt(a, 8000);
        } else if (d && d.rows && d.rows.length != null) {
            e.rows = d.rows.length; e.capped = !!d.capped;
            var r = { success: d.success, rowCount: d.rowCount != null ? d.rowCount : d.rows.length, capped: d.capped, elapsedMs: d.elapsedMs, columns: d.columns, rows: d.rows.slice(0, 5) };
            if (d.rows.length > 5) r['…'] = (d.rows.length - 5) + ' more row(s) not shown here';
            e.answer = excerpt(r, 8000);
        } else if (d != null) {
            e.answer = excerpt(d, 8000);
        }
        changed();
    }

    function list(panel) { return log.filter(function (e) { return !panel || e.panel === panel; }); }

    /* ── Buttons: number of calls, spinner while one runs, red dot after a failure not seen yet ── */
    function paintButtons() {
        var btns = document.querySelectorAll('[data-api-panel]');
        for (var i = 0; i < btns.length; i++) {
            var b = btns[i], p = b.getAttribute('data-api-panel'), mine = list(p);
            var running = mine.some(function (e) { return e.state === 'running'; });
            var failed = mine.some(function (e) { return e.state === 'error' && e.id > (seen[p] || 0); });
            var n = b.querySelector('.inv-api-n');
            if (!n) { n = document.createElement('span'); n.className = 'inv-api-n'; b.appendChild(n); }
            n.textContent = mine.length ? String(mine.length) : '';
            b.classList.toggle('run', running);
            b.classList.toggle('err', failed);
            b.title = 'API calls of this panel' + (mine.length ? ' — ' + mine.length + ' so far' : '') +
                (failed ? ' (one failed — click to see why)' : '') + '\nShows the address, status, time and Fusion\'s answer of every call';
        }
    }

    var paintTimer = null;
    function changed() {
        if (paintTimer) return;
        paintTimer = setTimeout(function () {
            paintTimer = null;
            paintButtons();
            if (view) paintDialog();
        }, 60);
    }

    /* ── Dialog ── */
    function css() {
        if (document.getElementById('inv-api-css')) return;
        var s = document.createElement('style');
        s.id = 'inv-api-css';
        s.textContent = [
            '.inv-api-btn{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;background:#0f172a;color:#e2e8f0;border:1px solid #0f172a;border-radius:6px;font:600 .8rem "Segoe UI",sans-serif;cursor:pointer;position:relative;white-space:nowrap}',
            '.inv-api-btn:hover{background:#1e293b}',
            '.inv-api-btn .inv-api-n{font-size:.68rem;background:#334155;color:#cbd5e1;border-radius:9px;padding:0 6px;min-width:18px;text-align:center}',
            '.inv-api-btn .inv-api-n:empty{display:none}',
            '.inv-api-btn.run::after{content:"";width:10px;height:10px;border:2px solid #64748b;border-top-color:#22d3ee;border-radius:50%;animation:invapispin .8s linear infinite}',
            '.inv-api-btn.err::before{content:"";position:absolute;top:-4px;right:-4px;width:10px;height:10px;background:#ef4444;border:2px solid #fff;border-radius:50%}',
            '@keyframes invapispin{to{transform:rotate(360deg)}}',
            '#inv-api-dlg{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:100000;display:flex;align-items:flex-start;justify-content:center;padding:4vh 16px;font-family:"Segoe UI",sans-serif}',
            '#inv-api-dlg .ia-box{background:#fff;border-radius:12px;width:min(1100px,100%);max-height:92vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.3);overflow:hidden}',
            '#inv-api-dlg .ia-head{display:flex;align-items:center;gap:10px;padding:12px 16px;background:#0f172a;color:#e2e8f0}',
            '#inv-api-dlg .ia-head h3{font-size:.95rem;font-weight:700;margin:0;flex:1;display:flex;align-items:center;gap:8px}',
            '#inv-api-dlg .ia-pod{font-size:.72rem;background:#1e293b;border:1px solid #334155;border-radius:10px;padding:2px 9px;color:#93c5fd;font-weight:600}',
            '#inv-api-dlg .ia-head select,#inv-api-dlg .ia-head button{background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:6px;padding:5px 10px;font:inherit;font-size:.78rem;cursor:pointer}',
            '#inv-api-dlg .ia-head button:hover{background:#334155}',
            '#inv-api-dlg .ia-note{padding:8px 16px;font-size:.76rem;color:#64748b;background:#f8fafc;border-bottom:1px solid #e2e8f0}',
            '#inv-api-dlg .ia-body{overflow:auto;flex:1}',
            '#inv-api-dlg .ia-empty{padding:40px;text-align:center;color:#94a3b8;font-size:.88rem}',
            '#inv-api-dlg .ia-row{display:grid;grid-template-columns:42px 64px 58px 52px 1fr 90px 64px;gap:8px;align-items:center;padding:8px 16px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:.8rem;color:#334155}',
            '#inv-api-dlg .ia-row:hover{background:#f8fafc}',
            '#inv-api-dlg .ia-row.open{background:#eef2ff}',
            '#inv-api-dlg .ia-id{color:#94a3b8;font-size:.72rem}',
            '#inv-api-dlg .ia-t{color:#64748b;font-variant-numeric:tabular-nums}',
            '#inv-api-dlg .ia-m{font:700 .68rem Consolas,monospace;border-radius:4px;padding:2px 6px;text-align:center}',
            '#inv-api-dlg .m-GET{background:#dbeafe;color:#1d4ed8}#inv-api-dlg .m-SQL{background:#ede9fe;color:#6d28d9}#inv-api-dlg .m-POST,#inv-api-dlg .m-PATCH{background:#fef3c7;color:#92400e}',
            '#inv-api-dlg .ia-s{font:700 .7rem Consolas,monospace;border-radius:4px;padding:2px 6px;text-align:center}',
            '#inv-api-dlg .s-ok{background:#dcfce7;color:#166534}#inv-api-dlg .s-err{background:#fee2e2;color:#b91c1c}#inv-api-dlg .s-run{background:#f1f5f9;color:#64748b}',
            '#inv-api-dlg .ia-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '#inv-api-dlg .ia-name small{color:#94a3b8;margin-left:6px;font-family:Consolas,monospace}',
            '#inv-api-dlg .ia-r,#inv-api-dlg .ia-ms{text-align:right;color:#64748b;font-variant-numeric:tabular-nums}',
            '#inv-api-dlg .ia-det{padding:10px 16px 14px 66px;background:#f8fafc;border-bottom:1px solid #e2e8f0;font-size:.78rem;color:#334155}',
            '#inv-api-dlg .ia-kv{display:grid;grid-template-columns:110px 1fr;gap:4px 10px;margin-bottom:8px}',
            '#inv-api-dlg .ia-kv b{color:#64748b;font-weight:600}',
            '#inv-api-dlg pre{background:#0f172a;color:#a5f3fc;border-radius:6px;padding:10px 12px;margin:4px 0 8px;white-space:pre-wrap;word-break:break-all;font:.76rem/1.45 Consolas,monospace;max-height:320px;overflow:auto}',
            '#inv-api-dlg pre.ia-ans{color:#e2e8f0}',
            '#inv-api-dlg pre.ia-errp{background:#450a0a;color:#fecaca}',
            '#inv-api-dlg .ia-btns{display:flex;gap:6px;flex-wrap:wrap;margin:2px 0 8px}',
            '#inv-api-dlg .ia-btns button{background:#fff;border:1px solid #cbd5e1;border-radius:5px;padding:4px 10px;font:inherit;font-size:.75rem;cursor:pointer;color:#334155}',
            '#inv-api-dlg .ia-btns button:hover{border-color:#6366f1;color:#4338ca}',
            '#inv-api-dlg .ia-lbl{font-size:.7rem;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.5px;margin-top:4px}'
        ].join('\n');
        document.head.appendChild(s);
    }

    function curlOf(e) {
        if (e.method === 'SQL') return '';
        var auth = e.where === 'Fusion REST' ? ' -u "<FUSION_USER>:<PASSWORD>"' : '';
        var c = 'curl' + auth + ' -H "Accept: application/json"';
        if (e.method !== 'GET') c += ' -X ' + e.method + ' -H "Content-Type: application/json" --data \'' + excerpt(e.body || {}, 100000).replace(/'/g, "'\\''") + '\'';
        return c + ' "' + e.url + '"';
    }

    /** Who the host signs a call as. The page never holds the user or the password. */
    function signedBy(e) {
        if (e.where === 'Fusion REST') return 'the app — Authorization: Basic with the Fusion integration user of ARMODULE/fusion (the same user for every panel, Query Onhand included)';
        if (e.method === 'SQL') return e.cred === 'application'
            ? 'the app — the same Fusion integration user as the REST calls (ARMODULE/fusion), inside the BI Publisher request'
            : 'the app — the user set in Fusion SQL › Connection (the integration user unless a custom one is saved there)';
        return 'no Fusion sign-in (APEX REST of the app)';
    }

    function detail(e) {
        var h = '<div class="ia-det">';
        h += '<div class="ia-kv"><b>Panel</b><span>' + esc(NAMES[e.panel] || e.panel || '—') + '</span>' +
             '<b>Runs on</b><span>' + esc(e.where) + (e.pod ? ' · ' + esc(e.pod) : '') +
             (e.method === 'SQL' ? ' — through the BI Publisher query runner of the app (read-only)' : '') + '</span>' +
             '<b>Signed by</b><span>' + esc(signedBy(e)) + '</span>' +
             '<b>Started</b><span>' + esc(e.at.toLocaleString()) + (e.ms != null ? ' · ' + e.ms.toLocaleString() + ' ms' : ' · still running') + '</span>';
        if (e.status != null) h += '<b>HTTP status</b><span>' + esc(e.status) + (e.code ? ' · ' + esc(e.code) : '') + '</span>';
        if (e.rows != null) h += '<b>Rows back</b><span>' + e.rows.toLocaleString() + (e.hasMore ? ' · Fusion has more (next page)' : '') + (e.capped ? ' · cut at the row limit' : '') + '</span>';
        var f = filterOf(e.url);
        if (f) h += '<b>Filter (q)</b><span style="font-family:Consolas,monospace">' + esc(f) + '</span>';
        h += '</div>';
        if (e.url) {
            h += '<div class="ia-lbl">' + esc(e.method) + ' address</div><pre>' + esc(e.url) + '</pre>';
            h += '<div class="ia-btns"><button data-ia-copy="url" data-ia-id="' + e.id + '"><i class="fa-regular fa-copy"></i> Copy URL</button>' +
                 '<button data-ia-copy="curl" data-ia-id="' + e.id + '"><i class="fa-solid fa-terminal"></i> Copy as cURL</button>';
            if (e.answer) h += '<button data-ia-copy="answer" data-ia-id="' + e.id + '"><i class="fa-regular fa-file-lines"></i> Copy answer</button>';
            h += '</div>';
            if (e.where === 'Fusion REST') h += '<div style="color:#64748b;font-size:.72rem;margin:-4px 0 6px">The page sends only this address; the app adds <code>Authorization: Basic …</code> (user + password of the integration user — never sent to this page) and, when Fusion answers 401, reads ARMODULE/fusion again and retries once. The cURL copy has a placeholder.</div>';
        }
        if (e.sql) {
            h += '<div class="ia-lbl">SQL</div><pre>' + esc(e.sql) + '</pre>' +
                 '<div class="ia-btns"><button data-ia-copy="sql" data-ia-id="' + e.id + '"><i class="fa-regular fa-copy"></i> Copy SQL</button>' +
                 (e.answer ? '<button data-ia-copy="answer" data-ia-id="' + e.id + '"><i class="fa-regular fa-file-lines"></i> Copy answer</button>' : '') + '</div>';
        }
        if (e.body && e.method !== 'GET') h += '<div class="ia-lbl">Body</div><pre>' + esc(excerpt(e.body, 6000)) + '</pre>';
        if (e.error) h += '<div class="ia-lbl">Error</div><pre class="ia-errp">' + esc(e.error) + '</pre>';
        if (e.answer) h += '<div class="ia-lbl">Answer' + (e.rows != null ? ' (first rows)' : '') + '</div><pre class="ia-ans">' + esc(e.answer) + '</pre>';
        return h + '</div>';
    }

    function paintDialog() {
        var dlg = document.getElementById('inv-api-dlg');
        if (!dlg || !view) return;
        var rows = list(view.all ? '' : view.panel).slice().reverse();
        if (!view.all) seen[view.panel] = seq;
        var p = pod(), host = window.INV_POD && INV_POD.rest ? INV_POD.rest() : '';
        dlg.querySelector('.ia-title').textContent = 'API calls — ' + (view.all ? 'every panel' : (NAMES[view.panel] || view.panel));
        dlg.querySelector('.ia-pod').textContent = p ? p + (host ? ' · ' + host.replace(/^https:\/\//, '').replace(/\/fscmRestApi.*/, '') : '') : '';
        var body = dlg.querySelector('.ia-body');
        var top = body.scrollTop;
        if (!rows.length) {
            body.innerHTML = '<div class="ia-empty"><i class="fa-solid fa-satellite-dish" style="font-size:28px;opacity:.4;display:block;margin-bottom:10px"></i>' +
                'No calls yet. Run a search — every Fusion call of ' + (view.all ? 'this page' : 'this panel') + ' shows up here with its address, status and answer.</div>';
        } else {
            body.innerHTML = rows.map(function (e) {
                var st = e.state === 'running' ? '<span class="ia-s s-run">…</span>' :
                         '<span class="ia-s ' + (e.state === 'ok' ? 's-ok' : 's-err') + '">' + esc(e.status != null ? e.status : (e.state === 'ok' ? 'OK' : 'ERR')) + '</span>';
                var f = filterOf(e.url);
                var open = !!view.open[e.id];
                return '<div class="ia-row' + (open ? ' open' : '') + '" data-ia-row="' + e.id + '">' +
                    '<span class="ia-id">#' + e.id + '</span>' +
                    '<span class="ia-t">' + clock(e.at) + '</span>' +
                    '<span class="ia-m m-' + e.method + '">' + e.method + '</span>' + st +
                    '<span class="ia-name" title="' + esc(e.url || e.sql) + '">' + esc(nameOf(e)) + (f ? '<small>' + esc(f) + '</small>' : '') +
                        (e.error ? '<small style="color:#b91c1c">' + esc(e.error.slice(0, 90)) + '</small>' : '') + '</span>' +
                    '<span class="ia-r">' + (e.rows != null ? e.rows.toLocaleString() + ' row' + (e.rows === 1 ? '' : 's') : '') + '</span>' +
                    '<span class="ia-ms">' + (e.ms != null ? e.ms.toLocaleString() + ' ms' : '') + '</span>' +
                    '</div>' + (open ? detail(e) : '');
            }).join('');
        }
        body.scrollTop = top;
        paintButtons();
    }

    function copy(text) {
        function fallback() {
            var t = document.createElement('textarea');
            t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
            document.body.appendChild(t); t.select();
            try { document.execCommand('copy'); } catch (e) {}
            document.body.removeChild(t);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(fallback);
        else fallback();
    }

    function open(panel) {
        css();
        panel = panel || activePanel();
        var mine = list(panel);
        view = { panel: panel, all: false, open: {} };
        if (mine.length) view.open[mine[mine.length - 1].id] = true;   // the latest call starts open
        var dlg = document.getElementById('inv-api-dlg');
        if (!dlg) {
            dlg = document.createElement('div');
            dlg.id = 'inv-api-dlg';
            dlg.innerHTML = '<div class="ia-box" role="dialog" aria-modal="true">' +
                '<div class="ia-head"><h3><i class="fa-solid fa-code"></i> <span class="ia-title"></span> <span class="ia-pod"></span></h3>' +
                '<select class="ia-scope" title="Which calls to show"><option value="panel">This panel</option><option value="all">Every panel</option></select>' +
                '<button class="ia-clear" title="Forget the calls of this window"><i class="fa-solid fa-broom"></i> Clear</button>' +
                '<button class="ia-x" title="Close (Esc)"><i class="fa-solid fa-xmark"></i></button></div>' +
                '<div class="ia-note">Newest first. Click a call to see its full address or SQL, the status, how long it took and what Fusion answered. ' +
                'The app signs Fusion calls itself — the password is never in this page.</div>' +
                '<div class="ia-body"></div></div>';
            document.body.appendChild(dlg);
            dlg.addEventListener('click', function (ev) {
                var t = ev.target;
                if (t === dlg || t.closest('.ia-x')) { close(); return; }
                if (t.closest('.ia-clear')) {
                    var keep = view.all ? function () { return false; } : function (e) { return e.panel !== view.panel; };
                    log = log.filter(keep); view.open = {}; changed(); return;
                }
                var cb = t.closest('[data-ia-copy]');
                if (cb) {
                    var e = log.filter(function (x) { return String(x.id) === cb.getAttribute('data-ia-id'); })[0];
                    if (!e) return;
                    var what = cb.getAttribute('data-ia-copy');
                    copy(what === 'url' ? e.url : what === 'curl' ? curlOf(e) : what === 'sql' ? e.sql : (e.answer || ''));
                    var was = cb.innerHTML;
                    cb.innerHTML = '<i class="fa-solid fa-check"></i> Copied';
                    setTimeout(function () { cb.innerHTML = was; }, 1200);
                    return;
                }
                var row = t.closest('[data-ia-row]');
                if (row) {
                    var id = row.getAttribute('data-ia-row');
                    if (view.open[id]) delete view.open[id]; else view.open[id] = true;
                    paintDialog();
                }
            });
            dlg.querySelector('.ia-scope').addEventListener('change', function () {
                view.all = this.value === 'all'; paintDialog();
            });
            document.addEventListener('keydown', function (ev) {
                if (ev.key === 'Escape' && document.getElementById('inv-api-dlg') && view) { ev.stopPropagation(); close(); }
            }, true);
        }
        dlg.querySelector('.ia-scope').value = 'panel';
        dlg.style.display = 'flex';
        dlg.querySelector('.ia-body').scrollTop = 0;
        paintDialog();
    }

    function close() {
        var dlg = document.getElementById('inv-api-dlg');
        if (dlg) dlg.style.display = 'none';
        view = null;
    }

    css();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paintButtons);
    else paintButtons();

    window.INV_API = {
        start: start, end: end, open: open, close: close, list: list, paint: paintButtons,
        curl: curlOf, get log() { return log.slice(); }
    };
})();
