// ============================================================================
// Agent Flow — the app bridge and the adapters the engine calls (window.AFH)
// ============================================================================
// Own request ids ("af_…") and its own message listener, so it never collides with another script's bridge.
//   AI            afAi (classes/Form1_AgentFlowHandlers.cs: Fusion SQL Claude key, kill switch, audited AGENTFLOW)
//   APEX SQL      the ai gateway (executequery / executewrite) through executePost
//   Fusion SQL    fusionSqlExecute (instance = PROD / TEST or the login's pod)
//   Fusion REST   dataLoadFusionRest (GET / POST / PATCH, https://*.oraclecloud.com/fscmRestApi/resources/… only)
//   HTTP          executeGet / executePost
//   Python        codeRun (AI admins only, audited run_code) — variables on stdin, a list variable as input.csv
//   JavaScript    a sandboxed srcdoc iframe without allow-same-origin (no app bridge, no storage, no network)
//   E-mail        finMailSend (the Finance Lens mail setup of this PC), Teams / alert: fusionSqlWatchAlert
// ============================================================================
(function () {
    'use strict';
    var AFH = {};
    var ORDS = 'https://g09254cbbf8e7af-graysprod.adb.eu-frankfurt-1.oraclecloudapps.com/ords/WKSP_GRAYSAPP';
    AFH.GW = ORDS + '/WAREHOUSEMANAGEMENT/ai';
    AFH.POD_BASE = { PROD: 'https://efmh.fa.em3.oraclecloud.com', TEST: 'https://efmh-test.fa.em3.oraclecloud.com' };

    AFH.user = function () { try { return (localStorage.getItem('username') || localStorage.getItem('wms_user') || sessionStorage.getItem('loggedInUser') || localStorage.getItem('loggedInUser') || 'UNKNOWN').trim(); } catch (e) { return 'UNKNOWN'; } };
    AFH.pod = function () { try { return (sessionStorage.getItem('loggedInInstance') || localStorage.getItem('fusionInstance') || localStorage.getItem('instanceName') || 'PROD').toUpperCase() === 'TEST' ? 'TEST' : 'PROD'; } catch (e) { return 'PROD'; } };
    AFH.pc = function () {
        try { var id = localStorage.getItem('af.pc'); if (!id) { id = 'PC-' + Math.random().toString(36).slice(2, 7).toUpperCase(); localStorage.setItem('af.pc', id); } return id + ' ' + AFH.user(); } catch (e) { return 'PC ' + AFH.user(); }
    };
    AFH.hasHost = function () { return !!(window.chrome && window.chrome.webview); };

    // ── transport ───────────────────────────────────────────────────────────
    var pending = {};
    /** onProgress (optional) gets the host's afProgress messages for this request (e.g. each MRA order as it finishes). */
    AFH.host = function (action, payload, ms, onProgress) {
        return new Promise(function (resolve, reject) {
            if (!AFH.hasHost()) { reject(new Error('Open Agent Flow inside the Gray\'s WMS app — this needs the app (' + action + ').')); return; }
            var id = 'af_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
            pending[id] = { resolve: resolve, reject: reject, onProgress: onProgress || null };
            window.chrome.webview.postMessage(Object.assign({ action: action, requestId: id, appUser: AFH.user() }, payload || {}));
            setTimeout(function () { if (pending[id]) { delete pending[id]; reject(new Error(action + ' did not answer in time')); } }, ms || 180000);
        });
    };
    if (AFH.hasHost()) window.chrome.webview.addEventListener('message', function (ev) {
        var r = ev.data; if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { return; } }
        if (!r || !r.requestId || !pending[r.requestId]) return;
        if (r.action === 'afProgress') { var pr = pending[r.requestId]; if (pr.onProgress) { try { pr.onProgress(r.data || {}); } catch (e) { } } return; }
        var cb = pending[r.requestId]; delete pending[r.requestId];
        if (r.action === 'error') cb.reject(new Error((r.data && r.data.message) || r.message || 'The app reported an error'));
        else if (r.action === 'restResponse') cb.resolve({ rest: true, ok: r.success !== false, status: r.statusCode, text: r.data });
        else cb.resolve(r.data == null ? r : r.data);
    });
    AFH.hostOk = function (action, payload, ms, onProgress) { return AFH.host(action, payload, ms, onProgress).then(function (d) { if (d && (d.ok === false || d.success === false)) throw new Error(d.error || d.content || d.message || (action + ' failed')); return d; }); };
    function restOut(r) {
        var text = r && r.text != null ? r.text : r && r.data != null ? r.data : r;
        if (typeof text !== 'string') text = text == null ? '' : JSON.stringify(text);
        var o = { ok: !!(r && r.ok !== false), status: (r && r.status) || 200, text: text, json: null }; try { o.json = JSON.parse(text); } catch (e) { } return o;
    }
    AFH.get = function (url, ms) { return AFH.host('executeGet', { fullUrl: url }, ms || 120000).then(restOut); };
    AFH.post = function (url, body, ms) { return AFH.host('executePost', { fullUrl: url, body: typeof body === 'string' ? body : JSON.stringify(body || {}) }, ms || 120000).then(restOut); };

    // ── the APEX gateway ────────────────────────────────────────────────────
    AFH.call = function (op, payload, ms) {
        return AFH.post(AFH.GW + '/' + op, Object.assign({ appUser: AFH.user() }, payload), ms).then(function (r) {
            var d = r.json;
            if (!d) throw new Error('Unexpected answer from the database API' + (r.status ? ' (HTTP ' + r.status + ')' : '') + (r.text ? ': ' + String(r.text).slice(0, 200) : ''));
            if (d.success === false) throw new Error(d.error || d.message || 'Database API error');
            return d;
        });
    };
    AFH.rows = function (sql, max) {
        return AFH.call('executequery', { sql: sql, maxRows: Math.min(max || 500, 1000) }).then(function (d) {
            var cols = (d.columns || []).map(function (c) { return String(c.name || c).toUpperCase(); });
            return (d.rows || []).map(function (r) {
                if (!Array.isArray(r)) { var o = {}; Object.keys(r).forEach(function (k) { o[k.toUpperCase()] = r[k]; }); return o; }
                var x = {}; cols.forEach(function (c, i) { x[c] = r[i]; }); return x;
            });
        });
    };
    AFH.write = function (sql) { return AFH.call('executewrite', { sql: sql }); };

    // ── JavaScript sandbox (no same-origin: no bridge, no storage, no parent DOM) ──
    var SB = null, sbWait = {}, sbSeq = 0;
    function sandbox() {
        if (SB && document.body.contains(SB)) return Promise.resolve(SB);
        return new Promise(function (res) {
            SB = document.createElement('iframe');
            SB.setAttribute('sandbox', 'allow-scripts');
            SB.style.cssText = 'position:absolute;width:0;height:0;border:0;left:-9999px';
            SB.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\'"><script>' +
                'window.addEventListener("message",function(e){var m=e.data;if(!m||m.afsb!==1)return;var out;' +
                'Promise.resolve().then(function(){var fn=new Function("vars","input",m.code);return fn(m.vars,m.vars);})' +
                '.then(function(v){try{out=JSON.parse(JSON.stringify(v===undefined?null:v));}catch(x){out=String(v);}parent.postMessage({afsb:1,id:m.id,ok:true,value:out},"*");},' +
                'function(err){parent.postMessage({afsb:1,id:m.id,ok:false,error:String(err&&err.message||err)},"*");});});<\/script>';
            SB.onload = function () { res(SB); };
            document.body.appendChild(SB);
        });
    }
    window.addEventListener('message', function (e) {
        var m = e.data; if (!m || m.afsb !== 1 || !sbWait[m.id]) return;
        if (SB && e.source !== SB.contentWindow) return;
        var w = sbWait[m.id]; delete sbWait[m.id]; clearTimeout(w.t);
        if (m.ok) w.resolve(m.value); else w.reject(new Error('JavaScript: ' + m.error));
    });
    AFH.js = function (code, vars, ms) {
        return sandbox().then(function (f) {
            return new Promise(function (resolve, reject) {
                var id = ++sbSeq;
                sbWait[id] = { resolve: resolve, reject: reject, t: setTimeout(function () { delete sbWait[id]; try { SB.remove(); } catch (e) { } SB = null; reject(new Error('JavaScript ran longer than ' + Math.round((ms || 8000) / 1000) + ' s and was stopped.')); }, ms || 8000) };
                f.contentWindow.postMessage({ afsb: 1, id: id, code: String(code || ''), vars: JSON.parse(JSON.stringify(vars || {})) }, '*');
            });
        });
    };

    // ── adapters for AFE.execute (the run manager adds human / memory / subflow) ──
    AFH.fusionUrl = function (path, pod) {
        var p = String(path || '').trim();
        if (/^https:\/\//i.test(p)) return p;
        var base = AFH.POD_BASE[pod === 'TEST' || pod === 'PROD' ? pod : AFH.pod()];
        return base + '/fscmRestApi/resources/11.13.18.05/' + p.replace(/^\/+/, '').replace(/^fscmRestApi\/resources\/[^/]+\//i, '');
    };
    AFH.adapters = function (ctxInfo) {
        ctxInfo = ctxInfo || {};
        return {
            ai: function (req) {
                return AFH.hostOk('afAi', { system: req.system || '', prompt: req.prompt || null, messages: req.messages || null, model: req.model || 'default', maxTokens: req.maxTokens || 4000,
                    flow: req.flow || ctxInfo.flowKey || '', node: req.node || '', runId: req.runId || ctxInfo.runId || '', purpose: req.purpose || 'node' }, 300000);
            },
            sql: function (q, max) { return AFH.rows(q, max); },
            write: function (q) { return AFH.write(q).then(function (d) { return { rowsAffected: d.rowsAffected != null ? d.rowsAffected : d.rows_affected, message: d.message || 'ok' }; }); },
            fusionSql: function (q, pod, max) {
                var p = { sql: q, rowLimit: max || 1000 }; if (pod === 'PROD' || pod === 'TEST') p.instance = pod;
                return AFH.host('fusionSqlExecute', p, 600000).then(function (r) { if (!r || r.success === false) throw new Error((r && r.error) || 'Fusion SQL failed'); return r.rows || []; });
            },
            fusionRest: function (method, path, body, pod) {
                return AFH.host('dataLoadFusionRest', { method: method, url: AFH.fusionUrl(path, pod), body: body || '' }, 240000).then(function (r) {
                    if (!r || r.ok === false) throw new Error((r && r.error) || 'Fusion REST failed');
                    var o = { status: r.status, text: r.body || '', json: null }; try { o.json = JSON.parse(o.text); } catch (e) { } return o;
                });
            },
            http: function (method, url, body) { return method === 'POST' ? AFH.post(url, body || '') : AFH.get(url); },
            python: function (req) {
                return AFH.host('codeRun', { language: 'python', code: req.code, stdin: req.stdin || '{}', grid: req.grid || null, packages: req.packages || [], timeout_s: req.timeout || 120 }, ((req.timeout || 120) + 120) * 1000).then(function (d) {
                    if (!d) throw new Error('No answer from the code runner');
                    var run = d.run || {};
                    if (!d.run && d.ok === false) throw new Error(d.content || d.error || 'Python could not run');
                    var rows = null; if (run.Columns && run.Rows) rows = run.Rows.map(function (r) { var o = {}; run.Columns.forEach(function (c, i) { o[c] = r[i]; }); return o; });
                    return { ok: !!d.ok, stdout: run.Stdout || '', stderr: run.Stderr || '', error: run.Error || '', rows: rows, image: run.image || null };
                });
            },
            js: function (code, vars) { return AFH.js(code, vars); },
            /** MRA interface: the app's MRAProcessor (host afMra); allow ~1 min per order, at least 10 min. */
            mra: function (req, onProgress) {
                var ms = Math.max(600000, (req.orders || []).length * 60000 / Math.max(1, req.parallel || 4) + 120000);
                return AFH.hostOk('afMra', { orders: req.orders, instance: req.instance, tripId: req.tripId || '', parallel: req.parallel || 4, approval: req.approval || 'FLOW', flow: req.flow || ctxInfo.flowKey || '', node: req.node || '', runId: req.runId || ctxInfo.runId || '' }, ms, onProgress);
            },
            /** The WMS › MRA Interface switch of an instance: 'Y' / 'N', or null when the table is missing / unreadable. */
            mraSwitch: function (instance) {
                return AFH.rows("SELECT interface_flag FROM wms_mra_interface_config WHERE UPPER(instance_name) = '" + String(instance || 'PROD').toUpperCase().replace(/[^A-Z]/g, '') + "'", 2)
                    .then(function (r) { return r.length ? String(r[0].INTERFACE_FLAG || '').toUpperCase() || null : null; }).catch(function () { return null; });
            },
            email: function (m) { return AFH.hostOk('finMailSend', { method: m.method || '', to: m.to, cc: m.cc || '', subject: m.subject, html: m.html, source: 'AGENTFLOW', auditAction: 'flow_email' }, 600000); },
            notify: function (m) { return AFH.hostOk('fusionSqlWatchAlert', { subject: m.subject, text: m.text, teamsWebhook: m.hook || '', emailTo: m.emailTo || '' }, 120000); }
        };
    };
    AFH.audit = function (actionKey, detail, extra) {
        return AFH.host('aiAudit', Object.assign({ source: 'AGENTFLOW', actionKey: actionKey, detail: detail || '', outcome: 'OK' }, extra || {}), 30000).catch(function () { });
    };
    AFH.aiStatus = function () { return AFH.host('afAiStatus', {}, 20000).catch(function (e) { return { ok: false, error: e.message }; }); };

    window.AFH = AFH;
})();
