// ============================================================================
// Agent Flow — the node catalogue (window.AFC; also require()-able for the node tests)
// ============================================================================
// One entry per node type: group, label, icon (Font Awesome), colour, what it does, its default config, the fields the
// inspector draws, a one-line summary for the card, its output ports and a sentence for the "Build with AI" prompt.
// Ports: "out" (next) for most nodes; If = true / false (Yes / No); Switch / AI Router = one port per case ("c:<id>")
// + default / other; Loop = each / done; Parallel = branches / done; Approval / Review = approved / rejected;
// Check = pass / fail. Any node whose "On error" is "Go to the error port" gets an extra "error" port.
// Templates in fields: {var}, {var.path}, {rows[0].NAME}, {var|filter} — see AFE.render (af-engine.js).
// ============================================================================
(function (root) {
    'use strict';

    var GROUPS = [
        { id: 'trigger', label: 'Trigger', icon: 'bolt' },
        { id: 'ai', label: 'AI & agents', icon: 'wand-magic-sparkles' },
        { id: 'data', label: 'Data', icon: 'database' },
        { id: 'code', label: 'Code & transform', icon: 'code' },
        { id: 'logic', label: 'Logic & flow', icon: 'code-branch' },
        { id: 'human', label: 'People (human in the loop)', icon: 'user-check' },
        { id: 'wms', label: 'Warehouse & MRA', icon: 'warehouse' },
        { id: 'output', label: 'Send & finish', icon: 'paper-plane' },
        { id: 'canvas', label: 'Canvas', icon: 'note-sticky' }
    ];

    function uid(p) { return (p || 'x') + Math.random().toString(36).slice(2, 8); }
    function short(s, n) { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
    var OUT = function () { return [{ id: 'out', label: 'next' }]; };

    var MODELS = [['default', 'Default (Fusion SQL › Ask AI model)'], ['fast', 'Fast & cheap (Haiku)']];
    var PODS = [['LOGIN', 'Pod of my login'], ['PROD', 'PROD'], ['TEST', 'TEST']];
    var OPS = [['eq', 'equals'], ['ne', 'does not equal'], ['gt', '>'], ['ge', '≥'], ['lt', '<'], ['le', '≤'], ['contains', 'contains'], ['ncontains', 'does not contain'],
        ['starts', 'starts with'], ['ends', 'ends with'], ['empty', 'is empty'], ['notempty', 'is not empty'], ['true', 'is true'], ['false', 'is false'],
        ['regex', 'matches regex'], ['in', 'is one of (a,b,c)'], ['lenGt', 'count >'], ['lenEq', 'count ='], ['lenLt', 'count <']];

    var T = {
        // ── Trigger ────────────────────────────────────────────────────────────
        start: {
            group: 'trigger', label: 'Start', icon: 'play', color: '#0f766e', noInput: true,
            desc: 'Where the flow begins. Inputs are asked when you press Run, given by the schedule, or passed by a parent flow.',
            def: function () { return { inputs: [{ key: 'input', label: 'Input', type: 'text', default: '' }] }; },
            fields: [{ k: 'inputs', t: 'list', label: 'Inputs', add: { key: 'v', label: '', type: 'text', default: '' },
                cols: [{ k: 'key', ph: 'variable', w: 90 }, { k: 'label', ph: 'label' }, { k: 'type', t: 'select', opts: [['text', 'Text'], ['number', 'Number'], ['date', 'Date'], ['textarea', 'Long text'], ['bool', 'Yes / No']], w: 86 }, { k: 'default', ph: 'default', w: 90 }] },
            { t: 'info', text: 'Every input becomes a variable: {input}. Built-in variables: {$today} {$now} {$user} {$pod} {$runId} {$flow}.' }],
            summary: function (c) { var k = (c.inputs || []).map(function (x) { return x.key; }).filter(Boolean); return k.length ? 'inputs: ' + k.join(', ') : 'no inputs'; },
            ports: OUT, outVars: function (c) { return (c.inputs || []).map(function (x) { return x.key; }); },
            ai: 'start {inputs:[{key,label,type:text|number|date|textarea|bool,default}]} — exactly one per flow, the entry point'
        },
        // ── AI ─────────────────────────────────────────────────────────────────
        agent: {
            group: 'ai', label: 'AI Agent', icon: 'robot', color: '#7c3aed',
            desc: 'Ask Claude. Plain answer, or JSON. Give it tools (read SQL, Fusion SQL, web GET, memory, other flows) and it works step by step like an agent.',
            def: function () { return { system: 'You are a helpful assistant for Gray\'s warehouse and finance team. Be concise.', prompt: 'Answer using {input}.', format: 'text', model: 'default', tools: [], maxSteps: 6, maxTokens: 4000, outputVar: 'reply' }; },
            fields: [
                { k: 'system', t: 'textarea', label: 'Role / instructions (system)', rows: 3, ai: 'system' },
                { k: 'prompt', t: 'textarea', label: 'Prompt', rows: 5, tpl: true, req: true, ai: 'prompt' },
                { k: 'format', t: 'select', label: 'Answer as', opts: [['text', 'Text / Markdown'], ['json', 'JSON (parsed into an object)']] },
                { k: 'schema', t: 'textarea', label: 'JSON shape (example or description)', rows: 3, show: function (c) { return c.format === 'json'; }, ph: '{"summary": "...", "risk": "LOW|MEDIUM|HIGH"}' },
                { k: 'tools', t: 'checks', label: 'Tools the agent may use (makes it an agent loop)', opts: [['sql', 'Read APEX tables (SELECT only)'], ['fusionsql', 'Read Fusion (SQL, read-only)'], ['http', 'Web GET'], ['memory', 'Memory of this flow'], ['flows', 'Run other flows']] },
                { k: 'flows', t: 'text', label: 'Flows it may run (keys, comma separated)', show: function (c) { return (c.tools || []).indexOf('flows') >= 0; } },
                { k: 'maxSteps', t: 'number', label: 'Max tool steps', min: 1, max: 20, show: function (c) { return (c.tools || []).length > 0; } },
                { k: 'model', t: 'select', label: 'Model', opts: MODELS },
                { k: 'maxTokens', t: 'number', label: 'Max answer tokens', min: 256, max: 32000 },
                { k: 'outputVar', t: 'var', label: 'Save the answer in', req: true }
            ],
            summary: function (c) { return ((c.tools || []).length ? '🛠 ' + c.tools.length + ' tool(s) · ' : '') + '“' + short(c.prompt, 46) + '” → ' + (c.outputVar || 'reply'); },
            ports: OUT, outVars: function (c) { return [c.outputVar || 'reply']; },
            ai: 'agent {system,prompt,format:text|json,schema?,tools?:[sql|fusionsql|http|memory|flows],outputVar} — Claude; with tools it is an agent loop'
        },
        classify: {
            group: 'ai', label: 'AI Router', icon: 'signs-post', color: '#8b5cf6',
            desc: 'Claude reads a text and picks ONE category; each category is its own output, plus "other".',
            def: function () { return { text: '{input}', categories: [{ id: uid('c'), name: 'Complaint', hint: 'unhappy customer, damage, late delivery' }, { id: uid('c'), name: 'Order question', hint: 'status, quantities, delivery date' }], model: 'fast', outputVar: 'route' }; },
            fields: [
                { k: 'text', t: 'textarea', label: 'Text to read', rows: 3, tpl: true, req: true },
                { k: 'categories', t: 'list', label: 'Categories (one output each)', ports: true, add: function () { return { id: uid('c'), name: 'Category', hint: '' }; }, cols: [{ k: 'name', ph: 'name', w: 120 }, { k: 'hint', ph: 'when to pick it' }] },
                { k: 'model', t: 'select', label: 'Model', opts: MODELS },
                { k: 'outputVar', t: 'var', label: 'Save the choice in', req: true }
            ],
            summary: function (c) { return (c.categories || []).map(function (x) { return x.name; }).join(' / ') || 'no categories'; },
            ports: function (c) { return (c.categories || []).map(function (x) { return { id: 'c:' + x.id, label: x.name || '?' }; }).concat([{ id: 'other', label: 'other' }]); },
            outVars: function (c) { return [c.outputVar || 'route']; },
            ai: 'classify {text,categories:[{id,name,hint}],outputVar} — ports "c:<id>" per category + "other"'
        },
        extract: {
            group: 'ai', label: 'AI Extract', icon: 'list-check', color: '#6d28d9',
            desc: 'Turn free text (an e-mail, a note, a document) into fields you can use: names, numbers, dates, lists.',
            def: function () { return { text: '{input}', fields: [{ key: 'customer', type: 'text', hint: 'customer name' }, { key: 'amount', type: 'number', hint: 'total amount' }], model: 'fast', outputVar: 'data' }; },
            fields: [
                { k: 'text', t: 'textarea', label: 'Text to read', rows: 3, tpl: true, req: true },
                { k: 'fields', t: 'list', label: 'Fields to find', add: { key: 'field', type: 'text', hint: '' }, cols: [{ k: 'key', ph: 'key', w: 90 }, { k: 'type', t: 'select', opts: [['text', 'Text'], ['number', 'Number'], ['date', 'Date'], ['bool', 'Yes / No'], ['list', 'List']], w: 80 }, { k: 'hint', ph: 'what it is' }] },
                { k: 'model', t: 'select', label: 'Model', opts: MODELS },
                { k: 'outputVar', t: 'var', label: 'Save the fields in', req: true }
            ],
            summary: function (c) { return '→ ' + (c.outputVar || 'data') + ' {' + (c.fields || []).map(function (x) { return x.key; }).join(', ') + '}'; },
            ports: OUT, outVars: function (c) { return [c.outputVar || 'data'].concat((c.fields || []).map(function (f) { return (c.outputVar || 'data') + '.' + f.key; })); },
            ai: 'extract {text,fields:[{key,type:text|number|date|bool|list,hint}],outputVar}'
        },
        // ── Data ───────────────────────────────────────────────────────────────
        query: {
            group: 'data', label: 'APEX SQL (read)', icon: 'database', color: '#2563eb',
            desc: 'Read rows from the APEX database (WMS tables) through the guarded query gateway. One SELECT / WITH.',
            def: function () { return { sql: 'SELECT order_number, customer_name, mra_interface_status, failed_reason\n  FROM wms_mra_interface_status\n WHERE created_date >= SYSDATE - 1\n FETCH FIRST 50 ROWS ONLY', maxRows: 500, outputVar: 'rows' }; },
            fields: [{ k: 'sql', t: 'code', lang: 'sql', label: 'SELECT', rows: 7, tpl: true, req: true, ai: 'sql' },
            { t: 'info', text: 'Text values: {name|sql} (quoted, safe). Lists for IN (…): {orders|csv}.' },
            { k: 'maxRows', t: 'number', label: 'Max rows', min: 1, max: 5000 }, { k: 'outputVar', t: 'var', label: 'Save the rows in', req: true }],
            summary: function (c) { return short(String(c.sql || '').replace(/^\s*select\s+/i, 'SELECT '), 44) + ' → ' + (c.outputVar || 'rows'); },
            ports: OUT, outVars: function (c) { var v = c.outputVar || 'rows'; return [v, v + '.length', v + '[0]']; },
            ai: 'query {sql,outputVar} — read APEX (Oracle) rows; output = array of objects with UPPER-CASE keys'
        },
        fusionsql: {
            group: 'data', label: 'Fusion SQL (read)', icon: 'cloud', color: '#1d4ed8',
            desc: 'Read Oracle Fusion data with SQL through the BI Publisher runner (read-only).',
            def: function () { return { sql: 'SELECT party_name, party_number FROM hz_parties WHERE ROWNUM <= 10', pod: 'LOGIN', maxRows: 1000, outputVar: 'fusionRows' }; },
            fields: [{ k: 'sql', t: 'code', lang: 'sql', label: 'SELECT (Fusion)', rows: 7, tpl: true, req: true, ai: 'sql' }, { k: 'pod', t: 'select', label: 'Pod', opts: PODS },
            { k: 'maxRows', t: 'number', label: 'Max rows', min: 1, max: 50000 }, { k: 'outputVar', t: 'var', label: 'Save the rows in', req: true }],
            summary: function (c) { return (c.pod && c.pod !== 'LOGIN' ? c.pod + ' · ' : '') + short(c.sql, 40) + ' → ' + (c.outputVar || 'fusionRows'); },
            ports: OUT, outVars: function (c) { var v = c.outputVar || 'fusionRows'; return [v, v + '.length', v + '[0]']; },
            ai: 'fusionsql {sql,pod:LOGIN|PROD|TEST,outputVar} — read-only Oracle Fusion SQL'
        },
        write: {
            group: 'data', label: 'APEX SQL (write)', icon: 'pen-to-square', color: '#dc2626',
            desc: 'INSERT / UPDATE / DELETE / MERGE in APEX through the guarded write gateway. Asks a person first unless you switch that off.',
            def: function () { return { sql: '', approve: true, outputVar: 'written' }; },
            fields: [{ k: 'sql', t: 'code', lang: 'sql', label: 'Statement', rows: 6, tpl: true, req: true, ai: 'sql' }, { k: 'approve', t: 'bool', label: 'A person approves the statement first (recommended)' },
            { k: 'outputVar', t: 'var', label: 'Save the result in' }],
            summary: function (c) { return (c.approve ? '🔒 ' : '') + short(c.sql || '(statement)', 44); },
            ports: OUT, outVars: function (c) { return [c.outputVar || 'written']; },
            ai: 'write {sql,approve:true} — change APEX data; keep approve true'
        },
        mra: {
            group: 'wms', label: 'MRA interface', icon: 'file-invoice', color: '#0f766e',
            desc: 'Interface orders to the Mauritius Revenue Authority with the same processor as the WMS (MRAProcessor in the app): the Fusion user stays in the app, an order MRA already has is never sent again, and every try is written to WMS_MRA_INTERFACE_STATUS (source AGENTFLOW).',
            def: function () { return { orders: '{orders}', column: 'ORDER_NUMBER', instance: 'LOGIN', tripId: '', approve: true, respectSwitch: true, parallel: 4, maxOrders: 50, outputVar: 'mra' }; },
            fields: [{ k: 'orders', t: 'text', label: 'Orders', tpl: true, req: true, ph: '{rows}  or  {ord.ORDER_NUMBER}  or  78326003965, 78326003970' },
            { t: 'info', text: 'A list of rows (the order number is read from the column below), one row, or order numbers separated by commas / new lines.' },
            { k: 'column', t: 'text', label: 'Column with the order number (for rows)', ph: 'ORDER_NUMBER' }, { k: 'instance', t: 'select', label: 'Instance', opts: PODS },
            { k: 'tripId', t: 'text', label: 'Trip (optional — written with each try)', tpl: true },
            { k: 'approve', t: 'bool', label: 'A person approves the list before anything is sent (recommended)' },
            { k: 'respectSwitch', t: 'bool', label: 'Follow the WMS › MRA Interface switch — send nothing while it is OFF' },
            { k: 'parallel', t: 'number', label: 'Orders at a time', min: 1, max: 6 }, { k: 'maxOrders', t: 'number', label: 'Safety limit — refuse more orders than', min: 1, max: 200 },
            { k: 'outputVar', t: 'var', label: 'Save the result in', req: true }],
            summary: function (c) { return (c.approve ? '🔒 ' : '') + (c.instance && c.instance !== 'LOGIN' ? c.instance + ' · ' : '') + short(c.orders || '(orders)', 34) + ' → MRA'; },
            ports: function () { return [{ id: 'out', label: 'all done', tone: 'yes' }, { id: 'failed', label: 'some failed', tone: 'no' }]; },
            outVars: function (c) { var v = c.outputVar || 'mra'; return [v, v + '.results', v + '.failedOrders', v + '.interfaced', v + '.already', v + '.failed', v + '.notSent']; },
            ai: 'mra {orders:"{rows}"|"{ord.ORDER_NUMBER}"|"78326003965, 78326003970",column:ORDER_NUMBER,instance:LOGIN|PROD|TEST,tripId?,approve:true,respectSwitch:true,outputVar:mra} — the REAL MRA interface of the app (never use http for MRA; there is no MRA REST endpoint). Output {interfaced, already, failed, notSent, results:[{order,status,irn,message}], failedOrders}. Ports: out = every order interfaced / already done; failed = some failed or not sent (unconnected → the node fails)'
        },
        http: {
            group: 'data', label: 'HTTP / REST', icon: 'globe', color: '#0891b2',
            desc: 'Call a REST API (GET / POST) — e.g. the app\'s ORDS endpoints. The answer is parsed when it is JSON.',
            def: function () { return { method: 'GET', url: '', body: '', outputVar: 'response' }; },
            fields: [{ k: 'method', t: 'select', label: 'Method', opts: [['GET', 'GET'], ['POST', 'POST']] }, { k: 'url', t: 'text', label: 'URL', tpl: true, req: true },
            { k: 'body', t: 'code', lang: 'json', label: 'Body (POST)', rows: 4, tpl: true, show: function (c) { return c.method === 'POST'; } }, { k: 'outputVar', t: 'var', label: 'Save the answer in', req: true }],
            summary: function (c) { return (c.method || 'GET') + ' ' + short(String(c.url || '').replace(/^https?:\/\/[^/]+/, ''), 38); },
            ports: OUT, outVars: function (c) { return [c.outputVar || 'response']; },
            ai: 'http {method:GET|POST,url,body?,outputVar} — only for a REAL address you were given; never invent one (no REPLACE-ME placeholders)'
        },
        fusionrest: {
            group: 'data', label: 'Fusion REST', icon: 'cloud-arrow-up', color: '#0e7490',
            desc: 'Oracle Fusion REST resources (GET / POST / PATCH) with the app\'s Fusion user — credentials stay in the app.',
            def: function () { return { method: 'GET', path: 'salesOrdersForOrderHub?q=OrderNumber={order}&onlyData=true', body: '', pod: 'LOGIN', approve: true, outputVar: 'fusion' }; },
            fields: [{ k: 'method', t: 'select', label: 'Method', opts: [['GET', 'GET'], ['POST', 'POST'], ['PATCH', 'PATCH']] }, { k: 'path', t: 'text', label: 'Resource (after …/resources/11.13.18.05/)', tpl: true, req: true },
            { k: 'body', t: 'code', lang: 'json', label: 'Body', rows: 4, tpl: true, show: function (c) { return c.method !== 'GET'; } }, { k: 'pod', t: 'select', label: 'Pod', opts: PODS },
            { k: 'approve', t: 'bool', label: 'A person approves POST / PATCH first', show: function (c) { return c.method !== 'GET'; } }, { k: 'outputVar', t: 'var', label: 'Save the answer in', req: true }],
            summary: function (c) { return (c.method || 'GET') + ' ' + short(c.path, 40); },
            ports: OUT, outVars: function (c) { var v = c.outputVar || 'fusion'; return [v, v + '.items']; },
            ai: 'fusionrest {method:GET|POST|PATCH,path,body?,pod,approve,outputVar}'
        },
        memory: {
            group: 'data', label: 'Memory', icon: 'brain', color: '#4338ca',
            desc: 'Remember a value between runs of this flow (kept in APEX): e.g. the last order processed, a counter, notes for the agent.',
            def: function () { return { op: 'get', key: 'last_id', value: '', outputVar: 'remembered' }; },
            fields: [{ k: 'op', t: 'select', label: 'Do', opts: [['get', 'Read'], ['set', 'Save'], ['del', 'Forget']] }, { k: 'key', t: 'text', label: 'Key', req: true },
            { k: 'value', t: 'textarea', label: 'Value', rows: 2, tpl: true, show: function (c) { return c.op === 'set'; } }, { k: 'outputVar', t: 'var', label: 'Save what was read in', show: function (c) { return c.op === 'get'; } }],
            summary: function (c) { return ({ get: 'read ', set: 'save ', del: 'forget ' }[c.op] || '') + (c.key || '?'); },
            ports: OUT, outVars: function (c) { return c.op === 'get' ? [c.outputVar || 'remembered'] : []; },
            ai: 'memory {op:get|set|del,key,value?,outputVar?} — kept between runs'
        },
        // ── Code & transform ───────────────────────────────────────────────────
        python: {
            group: 'code', label: 'Python', icon: 'brands fa-python', color: '#3776ab',
            desc: 'Run Python on this PC (pandas, matplotlib, openpyxl …). Your variables are in `vars`; set `result` to hand data back. AI admins only.',
            def: function () { return { code: '# vars = the flow\'s variables (a dict); rows of a list variable are in input.csv\nimport pandas as pd\n\nrows = vars.get("rows", [])\ndf = pd.DataFrame(rows)\nresult = {"count": len(df), "columns": list(df.columns)}\nprint(df.head())', inputVar: 'rows', packages: '', timeout: 120, outputVar: 'py' }; },
            fields: [{ k: 'code', t: 'code', lang: 'python', label: 'Python', rows: 11, req: true, ai: 'python' },
            { k: 'inputVar', t: 'text', label: 'List variable written to input.csv (optional)' }, { k: 'packages', t: 'text', label: 'Extra pip packages (comma separated)' },
            { k: 'timeout', t: 'number', label: 'Time limit (seconds)', min: 5, max: 600 }, { k: 'outputVar', t: 'var', label: 'Save the result in', req: true },
            { t: 'info', text: 'Gives {py.result} (what you set in result), {py.stdout}, {py.rows} (output.csv) and {py.image} (the first .png). Runs through the app\'s code runner — AI admins only, audited.' }],
            summary: function (c) { var l = String(c.code || '').split('\n').filter(function (x) { return x.trim() && x.trim()[0] !== '#'; }); return '🐍 ' + short(l[l.length - 1] || 'python', 40) + ' → ' + (c.outputVar || 'py'); },
            ports: OUT, outVars: function (c) { var v = c.outputVar || 'py'; return [v + '.result', v + '.stdout', v + '.rows']; },
            ai: 'python {code,inputVar?,outputVar} — code reads `vars` dict and sets `result`'
        },
        code: {
            group: 'code', label: 'JavaScript', icon: 'brands fa-js', color: '#ca8a04',
            desc: 'A small JavaScript function over your variables, run in a sealed sandbox (no network, no app access). Return a value.',
            def: function () { return { code: '// vars = the flow\'s variables. Return what you want to keep.\nconst rows = vars.rows || [];\nreturn rows.filter(r => r.MRA_INTERFACE_STATUS === \'FAILED\').length;', outputVar: 'value' }; },
            fields: [{ k: 'code', t: 'code', lang: 'javascript', label: 'Function body', rows: 9, req: true, ai: 'javascript' }, { k: 'outputVar', t: 'var', label: 'Save the return value in', req: true }],
            summary: function (c) { var l = String(c.code || '').split('\n').filter(function (x) { return x.trim() && x.trim().indexOf('//') !== 0; }); return 'ƒ ' + short(l[l.length - 1] || '', 40); },
            ports: OUT, outVars: function (c) { return [c.outputVar || 'value']; },
            ai: 'code {code,outputVar} — JS function body over `vars`, returns a value'
        },
        setvar: {
            group: 'code', label: 'Set variables', icon: 'equals', color: '#16a34a',
            desc: 'Give variables a value: text with {templates}, a number, or a whole list / object from another variable.',
            def: function () { return { assignments: [{ key: 'x', value: '1' }] }; },
            fields: [{ k: 'assignments', t: 'list', label: 'Variables', add: { key: 'v', value: '' }, cols: [{ k: 'key', ph: 'variable', w: 100 }, { k: 'value', ph: 'value or {template}', tpl: true }] },
            { t: 'info', text: 'A value that is only one {placeholder} keeps its type (list, object, number).' }],
            summary: function (c) { return (c.assignments || []).map(function (a) { return a.key + ' = ' + short(a.value, 14); }).join(', ') || '—'; },
            ports: OUT, outVars: function (c) { return (c.assignments || []).map(function (a) { return a.key; }); },
            ai: 'setvar {assignments:[{key,value}]}'
        },
        transform: {
            group: 'code', label: 'Transform list', icon: 'filter', color: '#059669',
            desc: 'Work on a list of rows without code: filter, sort, keep columns, first N, unique, group & total, join into text.',
            def: function () { return { input: '{rows}', op: 'filter', rules: { combine: 'and', rules: [{ left: '{item.MRA_INTERFACE_STATUS}', op: 'eq', right: 'FAILED' }] }, by: '', desc: false, columns: '', limit: 10, agg: 'count', col: '', sep: ', ', template: '{item}', outputVar: 'list' }; },
            fields: [{ k: 'input', t: 'text', label: 'List', tpl: true, req: true },
            { k: 'op', t: 'select', label: 'Do', opts: [['filter', 'Keep rows where…'], ['sort', 'Sort by'], ['pick', 'Keep columns'], ['limit', 'First N rows'], ['unique', 'Unique values of a column'], ['group', 'Group & total'], ['map', 'Make each row into…'], ['join', 'Join into one text']] },
            { k: 'rules', t: 'rules', label: 'Keep rows where (use {item.COLUMN})', show: function (c) { return c.op === 'filter'; } },
            { k: 'by', t: 'text', label: 'Column', show: function (c) { return c.op === 'sort' || c.op === 'unique' || c.op === 'group'; } },
            { k: 'desc', t: 'bool', label: 'Largest first', show: function (c) { return c.op === 'sort'; } },
            { k: 'columns', t: 'text', label: 'Columns (comma separated)', show: function (c) { return c.op === 'pick'; } },
            { k: 'limit', t: 'number', label: 'How many', show: function (c) { return c.op === 'limit'; } },
            { k: 'agg', t: 'select', label: 'Total', opts: [['count', 'Count'], ['sum', 'Sum'], ['avg', 'Average'], ['min', 'Min'], ['max', 'Max']], show: function (c) { return c.op === 'group'; } },
            { k: 'col', t: 'text', label: 'Of column', show: function (c) { return c.op === 'group' && c.agg !== 'count'; } },
            { k: 'template', t: 'textarea', label: 'Each row becomes (use {item.COL})', rows: 2, show: function (c) { return c.op === 'map' || c.op === 'join'; } },
            { k: 'sep', t: 'text', label: 'Between rows', show: function (c) { return c.op === 'join'; } },
            { k: 'outputVar', t: 'var', label: 'Save the result in', req: true }],
            summary: function (c) { return ({ filter: 'filter', sort: 'sort by ' + (c.by || '?'), pick: 'keep ' + short(c.columns, 24), limit: 'first ' + (c.limit || 10), unique: 'unique ' + (c.by || '?'), group: (c.agg || 'count') + ' by ' + (c.by || '?'), map: 'map rows', join: 'join rows' }[c.op] || c.op) + ' → ' + (c.outputVar || 'list'); },
            ports: OUT, outVars: function (c) { var v = c.outputVar || 'list'; return [v, v + '.length']; },
            ai: 'transform {input:"{rows}",op:filter|sort|pick|limit|unique|group|map|join,rules?,by?,desc?,columns?,limit?,agg?,col?,template?,sep?,outputVar}'
        },
        // ── Logic ──────────────────────────────────────────────────────────────
        condition: {
            group: 'logic', label: 'If / Else', icon: 'code-branch', color: '#d97706',
            desc: 'Two roads: Yes when the rules hold, No otherwise. Build the rules, or write a JavaScript expression.',
            def: function () { return { mode: 'rules', rules: { combine: 'and', rules: [{ left: '{rows.length}', op: 'gt', right: '0' }] }, expr: 'rows.length > 0' }; },
            fields: [{ k: 'mode', t: 'select', label: 'Decide with', opts: [['rules', 'Rules'], ['js', 'JavaScript expression']] },
            { k: 'rules', t: 'rules', label: 'Yes when', show: function (c) { return c.mode !== 'js'; } },
            { k: 'expr', t: 'code', lang: 'javascript', label: 'Expression over your variables', rows: 3, show: function (c) { return c.mode === 'js'; } }],
            summary: function (c, A) { return 'if ' + (c.mode === 'js' ? short(c.expr, 40) : (A ? A.rulesText(c.rules, 40) : '…')); },
            ports: function () { return [{ id: 'true', label: 'Yes', tone: 'yes' }, { id: 'false', label: 'No', tone: 'no' }]; },
            ai: 'condition {mode:"rules",rules:{combine:and|or,rules:[{left:"{x}",op,right}]}} — ports "true" (Yes) and "false" (No)'
        },
        switch: {
            group: 'logic', label: 'Switch', icon: 'shuffle', color: '#b45309',
            desc: 'Many roads by one value: each case is an output; anything else goes to "default".',
            def: function () { return { value: '{status}', match: 'eq', cases: [{ id: uid('c'), name: 'FAILED', value: 'FAILED' }, { id: uid('c'), name: 'SKIPPED', value: 'SKIPPED' }] }; },
            fields: [{ k: 'value', t: 'text', label: 'Value', tpl: true, req: true }, { k: 'match', t: 'select', label: 'Case matches when the value', opts: [['eq', 'equals'], ['contains', 'contains'], ['starts', 'starts with'], ['regex', 'matches regex'], ['gt', 'is greater than'], ['lt', 'is less than']] },
            { k: 'cases', t: 'list', label: 'Cases (one output each)', ports: true, add: function () { return { id: uid('c'), name: 'case', value: '' }; }, cols: [{ k: 'name', ph: 'label', w: 110 }, { k: 'value', ph: 'value' }] }],
            summary: function (c) { return 'on ' + short(c.value, 20) + ': ' + (c.cases || []).map(function (x) { return x.name; }).join(' · '); },
            ports: function (c) { return (c.cases || []).map(function (x) { return { id: 'c:' + x.id, label: x.name || x.value || '?' }; }).concat([{ id: 'default', label: 'default' }]); },
            ai: 'switch {value,match:eq|contains|starts|regex|gt|lt,cases:[{id,name,value}]} — ports "c:<id>" + "default"'
        },
        loop: {
            group: 'logic', label: 'For each', icon: 'repeat', color: '#c2410c',
            desc: 'Run the "each" road once for every item of a list, then carry on with "done". Collect a value from every round.',
            def: function () { return { list: '{rows}', itemVar: 'item', indexVar: 'i', max: 200, collect: '', collectVar: 'results' }; },
            fields: [{ k: 'list', t: 'text', label: 'List', tpl: true, req: true }, { k: 'itemVar', t: 'var', label: 'Each item is called', req: true }, { k: 'indexVar', t: 'var', label: 'Its number is called' },
            { k: 'max', t: 'number', label: 'At most (safety)', min: 1, max: 5000 }, { k: 'collect', t: 'text', label: 'After each round, collect (e.g. {reply})', tpl: true }, { k: 'collectVar', t: 'var', label: 'Collected list is called' },
            { t: 'info', text: 'The "each" road ends where it has no next node; the loop then takes the next item.' }],
            summary: function (c) { return 'each ' + (c.itemVar || 'item') + ' in ' + short(c.list, 26); },
            ports: function () { return [{ id: 'each', label: 'each', tone: 'loop' }, { id: 'done', label: 'done' }]; },
            outVars: function (c) { return [c.itemVar || 'item', c.indexVar || 'i', c.collectVar || 'results']; },
            ai: 'loop {list:"{rows}",itemVar,collect?,collectVar?} — ports "each" (body, runs per item) and "done"'
        },
        parallel: {
            group: 'logic', label: 'Parallel', icon: 'arrows-split-up-and-left', color: '#ea580c',
            desc: 'Start several roads at the same time (connect many nodes to "branches"); "done" waits for all of them.',
            def: function () { return {}; },
            fields: [{ t: 'info', text: 'Connect the "branches" output to two or more nodes. Each road runs to its end; then "done" carries on.' }],
            summary: function () { return 'run branches together, then done'; },
            ports: function () { return [{ id: 'branches', label: 'branches', tone: 'loop', multi: true }, { id: 'done', label: 'done' }]; },
            ai: 'parallel {} — port "branches" (connect several) and "done"'
        },
        wait: {
            group: 'logic', label: 'Wait', icon: 'hourglass-half', color: '#a16207',
            desc: 'Pause the run for a while (up to an hour), or until a time of day.',
            def: function () { return { mode: 'for', seconds: 60, until: '07:00' }; },
            fields: [{ k: 'mode', t: 'select', label: 'Wait', opts: [['for', 'For a number of seconds'], ['until', 'Until a time today']] }, { k: 'seconds', t: 'number', label: 'Seconds', min: 1, max: 3600, show: function (c) { return c.mode !== 'until'; } },
            { k: 'until', t: 'text', label: 'Time (HH:MM)', show: function (c) { return c.mode === 'until'; } }],
            summary: function (c) { return c.mode === 'until' ? 'until ' + (c.until || '?') : (c.seconds || 0) + ' s'; },
            ports: OUT, ai: 'wait {mode:for|until,seconds?,until?}'
        },
        subflow: {
            group: 'logic', label: 'Run workflow', icon: 'diagram-project', color: '#9333ea',
            desc: 'Run another flow as one step (a reusable building block), give it inputs, use what it returns.',
            def: function () { return { flow: '', inputs: [{ key: 'input', value: '{input}' }], outputVar: 'sub' }; },
            fields: [{ k: 'flow', t: 'flowpick', label: 'Flow', req: true }, { k: 'inputs', t: 'list', label: 'Its inputs', add: { key: 'input', value: '' }, cols: [{ k: 'key', ph: 'input', w: 100 }, { k: 'value', ph: '{template}', tpl: true }] },
            { k: 'outputVar', t: 'var', label: 'Save what it returns in', req: true }],
            summary: function (c) { return '⟶ ' + (c.flow || '(pick a flow)'); },
            ports: OUT, outVars: function (c) { return [c.outputVar || 'sub']; },
            ai: 'subflow {flow:"<flow key>",inputs:[{key,value}],outputVar}'
        },
        guard: {
            group: 'logic', label: 'Check (guardrail)', icon: 'shield-halved', color: '#0d9488',
            desc: 'Check a value before you use it — not empty, a number in range, valid JSON, a pattern, no secrets — pass or fail.',
            def: function () { return { value: '{reply}', checks: ['notempty'], min: '', max: '', regex: '', maxLen: 4000 }; },
            fields: [{ k: 'value', t: 'text', label: 'Value', tpl: true, req: true },
            { k: 'checks', t: 'checks', label: 'Checks', opts: [['notempty', 'Not empty'], ['number', 'Is a number'], ['range', 'Number within min / max'], ['json', 'Valid JSON'], ['regex', 'Matches the pattern'], ['maxlen', 'Not longer than'], ['nosecret', 'Holds no password / key / card number'], ['email', 'Is an e-mail address']] },
            { k: 'min', t: 'text', label: 'Min', show: function (c) { return (c.checks || []).indexOf('range') >= 0; } }, { k: 'max', t: 'text', label: 'Max', show: function (c) { return (c.checks || []).indexOf('range') >= 0; } },
            { k: 'regex', t: 'text', label: 'Pattern', show: function (c) { return (c.checks || []).indexOf('regex') >= 0; } }, { k: 'maxLen', t: 'number', label: 'Max length', show: function (c) { return (c.checks || []).indexOf('maxlen') >= 0; } }],
            summary: function (c) { return (c.checks || []).join(' · ') + ' of ' + short(c.value, 20); },
            ports: function () { return [{ id: 'pass', label: 'pass', tone: 'yes' }, { id: 'fail', label: 'fail', tone: 'no' }]; },
            outVars: function () { return ['$check']; },
            ai: 'guard {value,checks:[notempty|number|range|json|regex|maxlen|nosecret|email]} — ports "pass" / "fail"'
        },
        // ── People ─────────────────────────────────────────────────────────────
        approve: {
            group: 'human', label: 'Approval', icon: 'user-check', color: '#c026d3',
            desc: 'Stop and ask a person: Approve or Reject. Works from any PC (Needs you); a scheduled run waits for the answer.',
            def: function () { return { title: 'Please approve', message: 'Proceed with the next step?', show: '', assignees: '', notify: false, hours: 24 }; },
            fields: [{ k: 'title', t: 'text', label: 'Title', tpl: true, req: true }, { k: 'message', t: 'textarea', label: 'Message', rows: 3, tpl: true },
            { k: 'show', t: 'text', label: 'Show this data to the person (e.g. {rows})', tpl: true }, { k: 'assignees', t: 'text', label: 'Who may answer (logins, comma separated; empty = anyone)' },
            { k: 'notify', t: 'bool', label: 'Send a Teams / e-mail alert when it waits (AI Control alert settings)' }, { k: 'hours', t: 'number', label: 'Reject automatically after (hours)', min: 1, max: 720 }],
            summary: function (c) { return '✋ ' + short(c.title || c.message, 42); },
            ports: function () { return [{ id: 'approved', label: 'approved', tone: 'yes' }, { id: 'rejected', label: 'rejected', tone: 'no' }]; },
            outVars: function () { return ['$decision.by', '$decision.comment']; },
            ai: 'approve {title,message,show?,assignees?} — ports "approved" / "rejected"'
        },
        input: {
            group: 'human', label: 'Ask a person', icon: 'clipboard-question', color: '#db2777',
            desc: 'A small form a person fills in (from any PC) — the answers become variables.',
            def: function () { return { title: 'Some details please', message: '', form: [{ key: 'note', label: 'Note', type: 'textarea', required: true, options: '' }], assignees: '', notify: false, outputVar: 'answers' }; },
            fields: [{ k: 'title', t: 'text', label: 'Title', tpl: true, req: true }, { k: 'message', t: 'textarea', label: 'Explanation', rows: 2, tpl: true },
            { k: 'form', t: 'list', label: 'Fields', add: { key: 'field', label: 'Field', type: 'text', required: false, options: '' }, cols: [{ k: 'key', ph: 'key', w: 70 }, { k: 'label', ph: 'label' }, { k: 'type', t: 'select', opts: [['text', 'Text'], ['textarea', 'Long'], ['number', 'Number'], ['date', 'Date'], ['select', 'Choice'], ['bool', 'Yes/No']], w: 74 }, { k: 'options', ph: 'choices a,b', w: 70 }] },
            { k: 'assignees', t: 'text', label: 'Who may answer (logins; empty = anyone)' }, { k: 'notify', t: 'bool', label: 'Alert when it waits' }, { k: 'outputVar', t: 'var', label: 'Save the answers in', req: true }],
            summary: function (c) { return '📝 ' + (c.form || []).map(function (f) { return f.key; }).join(', ') + ' → ' + (c.outputVar || 'answers'); },
            ports: OUT, outVars: function (c) { var v = c.outputVar || 'answers'; return [v].concat((c.form || []).map(function (f) { return v + '.' + f.key; })); },
            ai: 'input {title,message,form:[{key,label,type:text|textarea|number|date|select|bool,options?,required}],outputVar}'
        },
        review: {
            group: 'human', label: 'Human review', icon: 'user-pen', color: '#be185d',
            desc: 'A person reads a draft (e.g. the AI\'s answer), may edit it, then approves or rejects. The edited text is kept.',
            def: function () { return { title: 'Check this draft', value: '{reply}', instructions: 'Correct anything that is wrong, then approve.', assignees: '', notify: false, outputVar: 'reviewed' }; },
            fields: [{ k: 'title', t: 'text', label: 'Title', tpl: true, req: true }, { k: 'value', t: 'text', label: 'Draft to review', tpl: true, req: true }, { k: 'instructions', t: 'textarea', label: 'Instructions', rows: 2 },
            { k: 'assignees', t: 'text', label: 'Who may answer (logins; empty = anyone)' }, { k: 'notify', t: 'bool', label: 'Alert when it waits' }, { k: 'outputVar', t: 'var', label: 'Save the reviewed text in', req: true }],
            summary: function (c) { return '👁 ' + short(c.value, 30) + ' → ' + (c.outputVar || 'reviewed'); },
            ports: function () { return [{ id: 'approved', label: 'approved', tone: 'yes' }, { id: 'rejected', label: 'rejected', tone: 'no' }]; },
            outVars: function (c) { return [c.outputVar || 'reviewed']; },
            ai: 'review {title,value:"{reply}",instructions,outputVar} — ports "approved" / "rejected"'
        },
        // ── Send & finish ──────────────────────────────────────────────────────
        email: {
            group: 'output', label: 'Send e-mail', icon: 'envelope', color: '#e11d48',
            desc: 'E-mail through the app\'s mail setup (Outlook on this PC, Microsoft 365 or SMTP — Finance Lens › E-mail setup).',
            def: function () { return { to: '', cc: '', subject: '', body: '', format: 'markdown', method: '', approve: false }; },
            fields: [{ k: 'to', t: 'text', label: 'To', tpl: true, req: true }, { k: 'cc', t: 'text', label: 'Cc', tpl: true }, { k: 'subject', t: 'text', label: 'Subject', tpl: true, req: true },
            { k: 'body', t: 'textarea', label: 'Message', rows: 6, tpl: true, ai: 'email' }, { k: 'format', t: 'select', label: 'Message is', opts: [['markdown', 'Markdown / plain text'], ['html', 'HTML']] },
            { k: 'method', t: 'select', label: 'Send with', opts: [['', 'The mail setup of this PC'], ['OUTLOOK', 'Outlook on this PC'], ['GRAPH', 'Microsoft 365'], ['SMTP', 'SMTP']] }, { k: 'approve', t: 'bool', label: 'A person approves before it is sent' }],
            summary: function (c) { return '✉ ' + short(c.to, 26) + (c.subject ? ' · ' + short(c.subject, 20) : ''); },
            ports: OUT, ai: 'email {to,cc?,subject,body,format:markdown|html}'
        },
        notify: {
            group: 'output', label: 'Teams / alert', icon: 'bell', color: '#f43f5e',
            desc: 'A short alert to Teams (webhook) and / or e-mail, through the AI Control alert settings.',
            def: function () { return { subject: 'Agent Flow alert', text: '', hook: '', emailTo: '' }; },
            fields: [{ k: 'subject', t: 'text', label: 'Title', tpl: true, req: true }, { k: 'text', t: 'textarea', label: 'Text', rows: 4, tpl: true },
            { k: 'hook', t: 'text', label: 'Own Teams webhook (optional)' }, { k: 'emailTo', t: 'text', label: 'Own e-mail list (optional)', tpl: true }],
            summary: function (c) { return '🔔 ' + short(c.subject, 40); },
            ports: OUT, ai: 'notify {subject,text} — Teams / e-mail alert'
        },
        log: {
            group: 'output', label: 'Log', icon: 'terminal', color: '#64748b',
            desc: 'Write a line in the run log (handy to see values while you build).',
            def: function () { return { message: '{input}', level: 'info' }; },
            fields: [{ k: 'message', t: 'textarea', label: 'Message', rows: 2, tpl: true }, { k: 'level', t: 'select', label: 'Level', opts: [['info', 'Info'], ['warn', 'Warning'], ['error', 'Error']] }],
            summary: function (c) { return short(c.message, 46); },
            ports: OUT, ai: 'log {message,level}'
        },
        end: {
            group: 'output', label: 'End', icon: 'flag-checkered', color: '#334155',
            desc: 'Finish the run and say what it produced. A parent flow receives this output.',
            def: function () { return { output: '', status: 'ok', message: '' }; },
            fields: [{ k: 'output', t: 'text', label: 'Output (e.g. {reply})', tpl: true }, { k: 'status', t: 'select', label: 'Finish as', opts: [['ok', 'Success'], ['failed', 'Failed (with a message)']] },
            { k: 'message', t: 'text', label: 'Message', tpl: true }],
            summary: function (c) { return (c.status === 'failed' ? '✗ failed' : '✓ done') + (c.output ? ' · ' + short(c.output, 30) : ''); },
            ports: function () { return []; }, ai: 'end {output?,status:ok|failed,message?}'
        },
        // ── Canvas ─────────────────────────────────────────────────────────────
        note: {
            group: 'canvas', label: 'Sticky note', icon: 'note-sticky', color: '#eab308', noInput: true, noRun: true,
            desc: 'A note on the canvas to explain part of the flow. Never runs.',
            def: function () { return { text: 'Explain this part of the flow…', tone: 'yellow' }; },
            fields: [{ k: 'text', t: 'textarea', label: 'Text', rows: 6 }, { k: 'tone', t: 'select', label: 'Colour', opts: [['yellow', 'Yellow'], ['blue', 'Blue'], ['green', 'Green'], ['pink', 'Pink']] }],
            summary: function (c) { return c.text || ''; }, ports: function () { return []; }, ai: 'note {text} — a sticky note, never runs'
        }
    };

    /** Common run settings of every runnable node (the inspector's "Run settings" tab). */
    var RUN_FIELDS = [
        { k: 'retries', t: 'number', label: 'Retries when it fails', min: 0, max: 5 },
        { k: 'retryWait', t: 'number', label: 'Seconds before the first retry (doubles each time)', min: 1, max: 600 },
        { k: 'timeout', t: 'number', label: 'Time limit (seconds, 0 = none)', min: 0, max: 3600 },
        { k: 'onError', t: 'select', label: 'When it still fails', opts: [['stop', 'Stop the run'], ['continue', 'Carry on (the output is empty)'], ['branch', 'Go to the "error" output']] },
        { k: 'disabled', t: 'bool', label: 'Skip this node (pass straight through)' },
        { k: 'notes', t: 'textarea', label: 'Notes', rows: 3 }
    ];

    var AFC = {
        GROUPS: GROUPS, TYPES: T, RUN_FIELDS: RUN_FIELDS, OPS: OPS, uid: uid, short: short,
        /** Output ports of a node incl. the error port. */
        ports: function (n) {
            var t = T[n && n.type]; if (!t) return [{ id: 'out', label: 'next' }];
            var p = (t.ports ? t.ports(n.config || {}) : OUT()).slice();
            if (n.settings && n.settings.onError === 'branch' && !t.noRun && n.type !== 'end') p.push({ id: 'error', label: 'error', tone: 'err' });
            return p;
        },
        newNode: function (type, x, y) {
            var t = T[type]; if (!t) throw new Error('Unknown node type ' + type);
            return { id: uid('n'), type: type, title: t.label, x: Math.round(x || 80), y: Math.round(y || 80), config: t.def(), settings: { retries: 0, retryWait: 5, timeout: 0, onError: 'stop' } };
        },
        /** The catalogue as text for the Build with AI prompt. */
        aiCatalog: function () {
            return Object.keys(T).map(function (k) { return '- ' + T[k].ai; }).join('\n');
        }
    };
    root.AFC = AFC;
    if (typeof module !== 'undefined' && module.exports) module.exports = AFC;
})(typeof window !== 'undefined' ? window : globalThis);
