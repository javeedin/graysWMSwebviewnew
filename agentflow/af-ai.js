// ============================================================================
// Agent Flow — AI in the studio (window.AFAI): Build with AI (describe → a whole flow, refine it in a chat, preview on a
// canvas, then use it), Change with AI (the open flow is sent along), Explain this flow, and "Write" on SQL / Python /
// JavaScript / prompt / e-mail fields. Every call goes through afAi (kill switch, audited AGENTFLOW, cost).
// ============================================================================
(function () {
    'use strict';
    var C = window.AFC, E = window.AFE, H = window.AFH, U = window.AFU, esc = U.esc;
    var AFAI = window.AFAI = {};

    AFAI.system = function () {
        return [
            'You design automation flows ("agents") for Agent Flow, the visual workflow builder inside Gray\'s WMS — a warehouse management app for a distributor in Mauritius that uses Oracle Fusion Cloud ERP and an Oracle APEX database.',
            'Answer with ONE JSON object inside a ```json block, then nothing else except at most 3 short lines of explanation before it:',
            '{"name":"…","description":"…","nodes":[{"id":"short_id","type":"<type>","title":"Short title","config":{…},"settings":{…}}],"edges":[{"from":"id","to":"id","branch":"<port>"}],"schedule":null,"notes":["assumptions and what the person must check / fill in"]}',
            '',
            'NODE TYPES (type {config}):', C.aiCatalog(),
            '',
            'PORTS (edge "branch"): most nodes "out"; condition "true" (Yes) / "false" (No); switch and classify "c:<case id>" plus "default" / "other"; loop "each" (the steps repeated per item; that road simply ends) / "done"; parallel "branches" (connect several) / "done"; guard "pass" / "fail"; approve and review "approved" / "rejected". A node with "settings":{"onError":"branch"} also gets an "error" port. Optional settings: retries (0-5), retryWait (s), timeout (s).',
            'VARIABLES: every node saves its result in config.outputVar; later nodes use {var}, {var.FIELD}, {rows[0].COLUMN}, {rows.length}. Filters: {x|sql} = a quoted SQL literal (ALWAYS use it for text inside SQL), {list|csv} for IN (…), {rows|table} = a Markdown table (for prompts), {rows|htmltable} (for e-mails), {x|default:…}, {x|json}, {rows|sum:COL}, {rows|pluck:COL}. Built-ins: {$today} {$tomorrow} {$now} {$user} {$pod}. Inside a loop the item is {item} (or the itemVar) and {item.COLUMN}.',
            'SQL is Oracle. APEX query rows come back with UPPER-CASE keys. A read node takes one SELECT / WITH only. Known table: WMS_MRA_INTERFACE_STATUS (created_date, instance_name, trip_id, order_number, header_id, order_type, customer_number, customer_name, order_amount, mra_interface_id, mra_interface_status SUCCESS/FAILED/SKIPPED/ALREADY_DONE, failed_step, failed_reason, gateway_problem, app_user, source). For other data you do not know, use an AI Agent with tools ["sql"] (it explores the schema itself) or write a clear placeholder SQL and say so in notes — never pretend a table exists.',
            'MRA (the Mauritius Revenue Authority interface): ALWAYS the "mra" node — it runs the app\'s own MRAProcessor (Fusion user kept in the app, an order MRA already has is never sent again, every try written to WMS_MRA_INTERFACE_STATUS). There is NO MRA REST endpoint: never use an http node, a write node or a Python node to send orders to MRA, and never write the log row yourself. Give it the order list ({rows} with column ORDER_NUMBER, or {ord.ORDER_NUMBER} inside a For each — but prefer one mra node over the whole list), keep approve true, connect its "failed" road (e.g. to a Teams alert listing {mra.failedOrders|csv}). Orders not yet interfaced: WMS_TRIP_DETAILS rows whose latest WMS_MRA_INTERFACE_STATUS try is not SUCCESS / ALREADY_DONE.',
            'ADDRESSES: an http node needs a REAL address the user gave you or one of the app\'s known ORDS endpoints — never invent one and never write placeholders such as REPLACE-ME / example.com / <host>; if you do not know it, ask in notes instead of adding the node.',
            'RULES: exactly one start node; every node reachable from start; connect both roads of every If when both matter; put an Approval (or write.approve true) before changing data, and a Human review before sending AI-written text to customers; keep the flow as small as clear; short titles; ids short snake_case; no positions needed.',
            'SCHEDULE (optional): {"mode":"interval","every":30,"from":"07:00","to":"19:00","days":[1,2,3,4,5]} | {"mode":"daily","time":"07:30","days":[1,2,3,4,5]} | {"mode":"hourly","minute":5} | {"mode":"monthly","dom":"1","time":"06:00"} | {"mode":"cron","cron":"0 7 * * 1-5"}; days 0 = Sunday; add "skipIfRunning":true,"notifyFail":true.',
            'When you are given an existing flow to change, return the WHOLE new flow and keep the ids of the nodes you keep.'
        ].join('\n');
    };
    function compact(f) {
        return JSON.stringify({ name: f.name, description: f.description, nodes: f.nodes.map(function (n) { var o = { id: n.id, type: n.type, title: n.title, config: n.config }; if (n.settings && (n.settings.onError !== 'stop' || n.settings.retries || n.settings.timeout || n.settings.disabled)) o.settings = n.settings; return o; }), edges: f.edges.map(function (e) { return { from: e.from, to: e.to, branch: e.branch }; }) });
    }
    AFAI.ask = function (req) {
        if (!H.hasHost()) return Promise.reject(new Error('Claude is reached through the Gray\'s WMS app — open Agent Flow inside the app.'));
        return H.hostOk('afAi', Object.assign({ model: 'default', maxTokens: 12000, flow: (window.AF.flow && window.AF.flow.key) || '' }, req), 300000);
    };

    // ── Build / Change with AI ──────────────────────────────────────────────
    var EXAMPLES = [
        'Every weekday at 07:00 read yesterday\'s failed MRA interfaces; if there are any, let Claude group them by reason and send the summary to Teams, otherwise do nothing.',
        'A person types a customer complaint; Claude extracts customer, order and issue, drafts a polite reply, a supervisor reviews it, then it is e-mailed.',
        'Every hour, for each MRA failure of the last hour, ask Claude for the next step, collect the answers and e-mail one list to the warehouse manager.',
        'Ask a question in plain words; an agent writes read-only SQL on the APEX database until it can answer; show the answer for review; e-mail it.',
        'Read the last 30 days of MRA results, analyse them in Python with pandas (trend per day and status, a chart) and let Claude explain the trend.'
    ];
    AFAI.build = function (change) {
        var AF = window.AF, cur = change && AF.flow ? AF.flow : null;
        var st = { msgs: [], result: null, busy: false };
        var m = U.modal({ title: cur ? 'Change “' + cur.name + '” with AI' : 'Build a flow with AI', icon: 'wand-magic-sparkles', cls: 'wide', focus: true,
            body: '<div class="ai-grid"><div>' +
                '<div class="fld"><label>' + (cur ? 'What should change?' : 'Describe what the flow should do — when, with which data, who decides, what comes out') + '</label><textarea class="inp" id="ai-q" rows="7" placeholder="' + (cur ? 'e.g. add an approval before the e-mail, and send a Teams alert when the SQL fails' : 'e.g. Every morning at 7, check …') + '"></textarea></div>' +
                (cur ? '' : '<div style="font-size:11px;font-weight:800;color:#64748b">IDEAS</div><div class="ai-ex">' + EXAMPLES.map(function (x, i) { return '<button data-ex="' + i + '">' + esc(x.length > 90 ? x.slice(0, 88) + '…' : x) + '</button>'; }).join('') + '</div>') +
                '<div class="ai-chat" id="ai-chat"></div><div style="display:flex;gap:8px;align-items:center"><button class="btn ai" id="ai-go"><i class="fas fa-wand-magic-sparkles"></i> ' + (cur ? 'Change it' : 'Build it') + '</button><span class="muted" id="ai-cost" style="font-size:11.5px"></span></div>' +
                '<div class="info" style="margin-top:12px">Claude knows every node type, the variables and the MRA status table. You can refine the result in more messages, then use it — nothing is saved until you press Save.</div>' +
                '</div><div style="display:flex;flex-direction:column;min-width:0"><div class="ai-prev" id="ai-prev"><div class="thinking" style="color:#94a3b8;font-weight:600"><i class="fas fa-diagram-project"></i> The flow appears here</div></div><div id="ai-out" style="margin-top:10px"></div></div></div>',
            buttons: [{ label: 'Close' }, { label: cur ? 'Use the changed flow' : 'Open it in the studio', cls: 'pri', icon: 'check', act: function () { if (!st.result) { U.toast('Build it first.', 'warn'); return false; } use(); } }] });
        var el = m.el, prevCv = null;
        U.$$('[data-ex]', el).forEach(function (b) { b.onclick = function () { el.querySelector('#ai-q').value = EXAMPLES[+b.getAttribute('data-ex')]; el.querySelector('#ai-q').focus(); }; });
        el.querySelector('#ai-q').addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(); });
        el.querySelector('#ai-go').onclick = send;
        var totalCost = 0;
        function chat() { el.querySelector('#ai-chat').innerHTML = st.msgs.map(function (x) { return '<div class="m ' + (x.role === 'user' ? 'u' : 'a') + '">' + esc(x.show || x.content).slice(0, 600) + '</div>'; }).join(''); var c = el.querySelector('#ai-chat'); c.scrollTop = c.scrollHeight; }
        function send() {
            var q = el.querySelector('#ai-q').value.trim(); if (!q || st.busy) return;
            st.busy = true;
            var content = q;
            if (!st.msgs.length && cur) content = 'THE FLOW NOW:\n' + compact(cur) + '\n\nCHANGE: ' + q;
            if (st.msgs.length && st.result) content = 'Change the flow you gave: ' + q;
            st.msgs.push({ role: 'user', content: content, show: q });
            chat(); el.querySelector('#ai-q').value = '';
            el.querySelector('#ai-prev').innerHTML = '<div class="thinking"><i class="fas fa-circle-notch fa-spin"></i> Claude is designing the flow…</div>';
            el.querySelector('#ai-go').disabled = true;
            AFAI.ask({ system: AFAI.system(), messages: st.msgs.map(function (x) { return { role: x.role, content: x.content }; }), purpose: 'build' }).then(function (r) {
                totalCost += +r.cost || 0; el.querySelector('#ai-cost').textContent = (r.model || '') + (totalCost ? ' · $' + totalCost.toFixed(4) : '');
                var j = E.parseJson(r.text);
                if (!j || !Array.isArray(j.nodes)) throw new Error('Claude did not return a flow.');
                var flow = E.normalize(j); E.layout(flow);
                st.result = { name: j.name || (cur && cur.name) || 'AI flow', description: j.description || '', flow: flow, schedule: j.schedule || null, notes: j.notes || [] };
                var said = String(r.text).split('```')[0].trim();
                st.msgs.push({ role: 'assistant', content: r.text, show: (said ? said + ' — ' : '') + 'Flow “' + st.result.name + '”: ' + flow.nodes.length + ' nodes.' });
                chat(); preview();
            }).catch(function (e) {
                st.msgs.pop(); chat();
                el.querySelector('#ai-prev').innerHTML = '<div class="note-err" style="margin:20px">' + esc(e.message) + '</div>';
            }).then(function () { st.busy = false; el.querySelector('#ai-go').disabled = false; el.querySelector('#ai-go').innerHTML = '<i class="fas fa-wand-magic-sparkles"></i> ' + (st.result ? 'Refine' : cur ? 'Change it' : 'Build it'); });
        }
        function preview() {
            var box = el.querySelector('#ai-prev'), r = st.result; box.innerHTML = '';
            prevCv = new window.AFCanvas(box, { readOnly: true });
            prevCv.setFlow(r.flow); setTimeout(function () { prevCv.fit(0.9); }, 30);
            var issues = E.validate(r.flow);
            el.querySelector('#ai-out').innerHTML = '<div class="card" style="margin:0"><div class="card-h"><i class="fas fa-diagram-project" style="color:#7c3aed"></i> ' + esc(r.name) + '<span class="sp"></span>' + (r.schedule ? '<span class="pill info"><i class="fas fa-clock"></i> ' + esc(E.sched.describe(r.schedule)) + '</span>' : '') + '</div><div class="card-b ai-notes">' +
                (r.description ? '<div style="margin-bottom:6px">' + esc(r.description) + '</div>' : '') +
                (r.notes.length ? '<b>Check before you run it:</b><ul style="margin:4px 0 6px;padding-left:18px">' + r.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' : '') +
                (issues.filter(function (i) { return i.level !== 'info'; }).length ? '<b>Problems:</b><ul style="margin:4px 0 0;padding-left:18px">' + issues.filter(function (i) { return i.level !== 'info'; }).map(function (i) { return '<li style="color:' + (i.level === 'error' ? '#b91c1c' : '#92400e') + '">' + esc(i.msg) + '</li>'; }).join('') + '</ul>' : '<span style="color:#15803d"><i class="fas fa-circle-check"></i> No problems found.</span>') +
                '</div></div>';
        }
        function use() {
            var r = st.result;
            if (cur) {
                AF.snap(); cur.nodes = r.flow.nodes; cur.edges = r.flow.edges; if (r.description && !cur.description) cur.description = r.description;
                AF.canvas.setFlow(cur); AF.changed(); AF.renderAll(); setTimeout(function () { AF.canvas.fit(1, 0.62); }, 30);
                if (r.schedule && !cur.isNew) setTimeout(function () { window.AFM.schedDialog(cur.key, r.schedule); }, 300);
                U.toast('Flow changed — check it, then Save (Ctrl+Z undoes).', 'ok');
            } else {
                AF.guard().then(function (ok) {
                    if (!ok) return;
                    AF.newFlow(r.flow, { name: r.name, description: r.description, sched: r.schedule });
                    AF.view('studio');
                    if (r.notes.length) U.toast('Built by Claude — read the notes in Flow settings and fill in what is missing, then Save.', 'ok', 6000);
                    if (r.notes.length) AF.flow.description = (AF.flow.description ? AF.flow.description + '\n\n' : '') + 'To check: ' + r.notes.join(' · ');
                });
            }
        }
    };

    // ── Explain ─────────────────────────────────────────────────────────────
    AFAI.explain = function () {
        var f = window.AF.flow; if (!f) return;
        var m = U.modal({ title: 'What “' + f.name + '” does', icon: 'comment-dots', cls: 'mid', body: '<div class="thinking"><i class="fas fa-circle-notch fa-spin"></i> Claude is reading the flow…</div>', buttons: [{ label: 'Close' }] });
        var body = m.el.querySelector('.modal-b');
        AFAI.ask({ system: 'You explain automation flows of Agent Flow (Gray\'s WMS) to a business user. Markdown: a one-paragraph summary, then the steps in order (mention which road each decision takes), when it runs, what can go wrong and how it is handled, and up to 3 concrete improvements. Short.',
            prompt: 'FLOW:\n' + compact(f) + (f.schedOn ? '\nSCHEDULE: ' + E.sched.describe(f.sched) : ''), model: 'fast', maxTokens: 2500, purpose: 'explain' })
            .then(function (r) { body.innerHTML = '<div style="font-size:13px;line-height:1.6">' + U.md(r.text) + '</div>'; })
            .catch(function (e) { body.innerHTML = '<div class="note-err">' + esc(e.message) + '</div>'; });
    };

    // ── Write a field ───────────────────────────────────────────────────────
    var KIND = {
        sql: 'Write ONE Oracle SQL statement for this node. Reply with only the SQL (no fences, no explanation). Use {variable|sql} for text values from variables.',
        python: 'Write Python 3 for an Agent Flow Python node: the dict `vars` holds the flow\'s variables (rows are lists of dicts with UPPER-CASE keys); pandas, matplotlib, openpyxl are installed; write output.csv for a table and chart.png for a chart; set `result` to what the next steps need. Reply with only the code.',
        javascript: 'Write the BODY of a JavaScript function for an Agent Flow JavaScript node: `vars` holds the flow\'s variables (rows have UPPER-CASE keys). No network, no DOM. End with `return …`. Reply with only the code.',
        prompt: 'Write the prompt for an AI step of an automation flow. Use {variables} where data must go (e.g. {rows|table}). Be specific about the output wanted. Reply with only the prompt.',
        system: 'Write a short system instruction (role, tone, rules) for an AI step of an automation flow at Gray\'s (warehouse / finance, Mauritius). Reply with only the text.',
        email: 'Write the body of an e-mail an automation flow sends, in Markdown, using {variables} where data goes ({rows|htmltable} for a table). Short and clear. Reply with only the body.'
    };
    AFAI.writeField = function (n, f, apply) {
        var AF = window.AF, t = C.TYPES[n.type], vars = E.upstreamVars(AF.flow, n.id, AF.lastCtx).filter(function (v) { return v.kind !== 'builtin'; }).map(function (v) { return '{' + v.v + '}'; }).slice(0, 40);
        var cur = (n.config || {})[f.k] || '';
        var m = U.modal({ title: 'Write “' + f.label + '” with AI', icon: 'wand-magic-sparkles', cls: 'mid',
            body: '<div class="fld"><label>What should it do?</label><textarea class="inp" id="w-q" rows="3" placeholder="' + (f.ai === 'sql' ? 'e.g. failed MRA tries of yesterday per customer, most first' : f.ai === 'python' ? 'e.g. group rows by customer, sum ORDER_AMOUNT, plot the top 10' : 'e.g. summarise the failures for a manager') + '"></textarea></div>' +
                (vars.length ? '<div class="info">Variables it can use: ' + vars.map(function (v) { return '<code>' + esc(v) + '</code>'; }).join(' ') + '</div>' : '') +
                '<div id="w-out"></div>',
            buttons: [{ label: 'Cancel' }, { label: 'Write', cls: 'ai', icon: 'wand-magic-sparkles', act: function (close, el) {
                var q = el.querySelector('#w-q').value.trim(); if (!q) return false;
                var out = el.querySelector('#w-out'); out.innerHTML = '<div class="thinking"><i class="fas fa-circle-notch fa-spin"></i> Writing…</div>';
                var sample = {}; if (AF.lastCtx) Object.keys(AF.lastCtx).forEach(function (k) { if (k[0] !== '$') { var v = AF.lastCtx[k]; sample[k] = Array.isArray(v) ? v.slice(0, 2) : v; } });
                AFAI.ask({ system: KIND[f.ai] || KIND.prompt, prompt: 'NODE: ' + t.label + ' “' + n.title + '”\nFLOW: ' + (AF.flow.name || '') + ' — ' + (AF.flow.description || '') + '\nVARIABLES AVAILABLE: ' + vars.join(', ') + (Object.keys(sample).length ? '\nSAMPLE VALUES FROM THE LAST RUN: ' + JSON.stringify(sample).slice(0, 4000) : '') + (cur ? '\nWHAT IS THERE NOW:\n' + cur : '') + '\n\nTASK: ' + q, model: 'default', maxTokens: 4000, purpose: 'write', node: n.title })
                    .then(function (r) {
                        var text = String(r.text || '').trim(), fm = /```[a-z]*\s*([\s\S]*?)```/i.exec(text); if (fm) text = fm[1].trim();
                        out.innerHTML = '<div class="fld"><label>Claude wrote</label><textarea class="inp ' + (/sql|python|javascript/.test(f.ai) ? 'code' : '') + '" id="w-res" rows="10">' + esc(text) + '</textarea></div><button class="btn pri" id="w-use"><i class="fas fa-check"></i> Use it</button>';
                        out.querySelector('#w-use').onclick = function () { apply(out.querySelector('#w-res').value); close(); };
                    }).catch(function (e) { out.innerHTML = '<div class="note-err">' + esc(e.message) + '</div>'; });
                return false;
            } }] });
        void m;
    };
})();
