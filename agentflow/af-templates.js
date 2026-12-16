// ============================================================================
// Agent Flow — starter flows (window.AF_TEMPLATES). Positions are worked out by AFE.layout when a template is used.
// Tables used: WMS_MRA_INTERFACE_STATUS (apex_sql/90) — every MRA try with status, failed step / reason, customer.
// ============================================================================
(function () {
    'use strict';
    var MRA_FAILED = "SELECT order_number, customer_name, failed_step, failed_reason, gateway_problem,\n       TO_CHAR(created_date, 'HH24:MI') AS tried_at\n  FROM wms_mra_interface_status\n WHERE mra_interface_status = 'FAILED'\n   AND created_date >= SYSDATE - 2/24\n ORDER BY created_date DESC\n FETCH FIRST 100 ROWS ONLY";
    window.AF_TEMPLATES = [
        {
            id: 'mra-watch', name: 'MRA failures watchdog', icon: 'triangle-exclamation', color: '#dc2626', tags: ['schedule', 'If / Else', 'AI', 'Teams'],
            desc: 'Every 30 minutes in working hours: read the MRA tries that failed in the last 2 hours; if there are any, Claude groups them by reason and says what to do, and Teams gets the alert.',
            sched: { mode: 'interval', every: 30, from: '07:00', to: '20:00', days: [1, 2, 3, 4, 5, 6], skipIfRunning: true, notifyFail: true },
            def: {
                nodes: [
                    { id: 'start', type: 'start', title: 'Every 30 min', config: { inputs: [] } },
                    { id: 'q', type: 'query', title: 'Failed MRA (2 h)', config: { sql: MRA_FAILED, outputVar: 'failed' } },
                    { id: 'if', type: 'condition', title: 'Any failures?', config: { mode: 'rules', rules: { combine: 'and', rules: [{ left: '{failed.length}', op: 'gt', right: '0' }] } } },
                    { id: 'ai', type: 'agent', title: 'Explain the failures', config: { system: 'You help the warehouse team with MRA (Mauritius Revenue Authority) e-invoicing. Be short and practical.', prompt: 'These MRA interface tries failed in the last 2 hours:\n\n{failed|table}\n\nGroup them by reason, say how many orders each reason hit, and what the team should do for each group. Plain bullet points.', model: 'fast', outputVar: 'advice' } },
                    { id: 'tm', type: 'notify', title: 'Alert Teams', config: { subject: '{failed.length} MRA failure(s) in the last 2 hours', text: '{advice}' } },
                    { id: 'ok', type: 'log', title: 'All good', config: { message: 'No MRA failures since {$now}.' } },
                    { id: 'end', type: 'end', title: 'Done', config: { output: '{failed.length} failure(s)' } }
                ],
                edges: [{ from: 'start', to: 'q' }, { from: 'q', to: 'if' }, { from: 'if', to: 'ai', branch: 'true' }, { from: 'if', to: 'ok', branch: 'false' }, { from: 'ai', to: 'tm' }, { from: 'tm', to: 'end' }, { from: 'ok', to: 'end' }]
            }
        },
        {
            id: 'mra-retry', name: 'Retry failed MRA orders', icon: 'file-invoice', color: '#0f766e', tags: ['MRA interface', 'Approval', 'Teams'],
            desc: 'Find the orders whose latest MRA try failed (last N days, this pod), let a person approve the list, then send them through the app\'s MRA interface — orders MRA already has are never sent twice. What still fails goes to Teams.',
            def: {
                nodes: [
                    { id: 'start', type: 'start', title: 'Start', config: { inputs: [{ key: 'days', label: 'Look back (days)', type: 'number', default: '3' }] } },
                    { id: 'q', type: 'query', title: 'Latest try failed', config: { sql: "SELECT order_number,\n       MAX(trip_id) KEEP (DENSE_RANK LAST ORDER BY created_date, id) AS trip_id,\n       MAX(customer_name) KEEP (DENSE_RANK LAST ORDER BY created_date, id) AS customer_name,\n       MAX(failed_reason) KEEP (DENSE_RANK LAST ORDER BY created_date, id) AS last_reason,\n       COUNT(*) AS tries\n  FROM wms_mra_interface_status\n WHERE created_date >= TRUNC(SYSDATE) - {days|num}\n   AND instance_name = {$pod|sql}\n GROUP BY order_number\nHAVING MAX(mra_interface_status) KEEP (DENSE_RANK LAST ORDER BY created_date, id) = 'FAILED'\n ORDER BY MAX(created_date) DESC\n FETCH FIRST 50 ROWS ONLY", outputVar: 'orders' } },
                    { id: 'if', type: 'condition', title: 'Anything to retry?', config: { mode: 'rules', rules: { combine: 'and', rules: [{ left: '{orders.length}', op: 'gt', right: '0' }] } } },
                    { id: 'mra', type: 'mra', title: 'Send to MRA', config: { orders: '{orders}', column: 'ORDER_NUMBER', instance: 'LOGIN', approve: true, respectSwitch: true, parallel: 4, maxOrders: 50, outputVar: 'mra' } },
                    { id: 'tm', type: 'notify', title: 'Alert Teams', config: { subject: '{mra.failedOrders.length} MRA order(s) still failing', text: 'Still not interfaced on {$pod}: {mra.failedOrders|csv}\n\n{mra.results|table}' } },
                    { id: 'none', type: 'log', title: 'Nothing to retry', config: { message: 'No failed MRA orders in the last {days} day(s) on {$pod}.' } },
                    { id: 'end', type: 'end', title: 'Done', config: { output: '{mra.results|table}' } },
                    { id: 'end2', type: 'end', title: 'Nothing', config: { output: 'Nothing to retry.' } }
                ],
                edges: [{ from: 'start', to: 'q' }, { from: 'q', to: 'if' }, { from: 'if', to: 'mra', branch: 'true' }, { from: 'if', to: 'none', branch: 'false' }, { from: 'mra', to: 'end', branch: 'out' }, { from: 'mra', to: 'tm', branch: 'failed' }, { from: 'tm', to: 'end' }, { from: 'none', to: 'end2' }]
            }
        },
        {
            id: 'daily-digest', name: 'Daily MRA digest by e-mail', icon: 'envelope-open-text', color: '#e11d48', tags: ['schedule', 'AI', 'e-mail'],
            desc: 'Mon–Fri at 07:30: yesterday\'s MRA results by status, a short digest written by Claude, sent by e-mail with the table.',
            sched: { mode: 'daily', time: '07:30', days: [1, 2, 3, 4, 5], skipIfRunning: true, notifyFail: true },
            def: {
                nodes: [
                    { id: 'start', type: 'start', title: '07:30 Mon–Fri', config: { inputs: [{ key: 'to', label: 'Send to', type: 'text', default: '' }] } },
                    { id: 'q', type: 'query', title: 'Yesterday by status', config: { sql: "SELECT instance_name, mra_interface_status AS status, COUNT(*) AS tries,\n       COUNT(DISTINCT order_number) AS orders\n  FROM wms_mra_interface_status\n WHERE created_date >= TRUNC(SYSDATE) - 1 AND created_date < TRUNC(SYSDATE)\n GROUP BY instance_name, mra_interface_status\n ORDER BY instance_name, status", outputVar: 'stats' } },
                    { id: 'ai', type: 'agent', title: 'Write the digest', config: { system: 'You write a short morning digest for warehouse managers. Friendly, 4–6 lines, no fluff.', prompt: 'MRA e-invoicing results for {$today|date} (yesterday):\n{stats|table}\n\nWrite the digest. Mention anything that needs attention.', model: 'fast', outputVar: 'digest' } },
                    { id: 'mail', type: 'email', title: 'E-mail the digest', config: { to: '{to}', subject: 'MRA digest — yesterday', body: '{digest}\n\n{stats|htmltable}', format: 'markdown' } },
                    { id: 'end', type: 'end', title: 'Sent', config: { output: '{digest}' } }
                ],
                edges: [{ from: 'start', to: 'q' }, { from: 'q', to: 'ai' }, { from: 'ai', to: 'mail' }, { from: 'mail', to: 'end' }]
            }
        },
        {
            id: 'triage', name: 'Triage customer messages', icon: 'signs-post', color: '#8b5cf6', tags: ['AI Router', 'Extract', 'Human review'],
            desc: 'An AI Router reads a message and sends it down the right road: complaints are extracted and raised in Teams; delivery questions get a drafted reply a person checks before it is sent.',
            def: {
                nodes: [
                    { id: 'start', type: 'start', title: 'A message arrives', config: { inputs: [{ key: 'message', label: 'Message', type: 'textarea', default: 'Hello, the 12 crates delivered this morning for order 78326003965 were damaged. Customer: Shoprite Phoenix.' }, { key: 'from', label: 'Sender e-mail', type: 'text', default: '' }] } },
                    { id: 'r', type: 'classify', title: 'What is it?', config: { text: '{message}', categories: [{ id: 'cmp', name: 'Complaint', hint: 'damage, wrong goods, unhappy customer' }, { id: 'del', name: 'Delivery question', hint: 'when will it arrive, where is my order' }, { id: 'pay', name: 'Payment', hint: 'invoice, statement, balance' }], outputVar: 'route' } },
                    { id: 'x', type: 'extract', title: 'Pull out the facts', config: { text: '{message}', fields: [{ key: 'customer', type: 'text', hint: 'customer / shop name' }, { key: 'order_number', type: 'text', hint: 'order number' }, { key: 'issue', type: 'text', hint: 'what went wrong, in a few words' }], outputVar: 'facts' } },
                    { id: 'tm', type: 'notify', title: 'Raise the complaint', config: { subject: 'Complaint: {facts.customer} · order {facts.order_number}', text: '{facts.issue}\n\n“{message}”' } },
                    { id: 'draft', type: 'agent', title: 'Draft a reply', config: { system: 'You answer customers of Gray\'s for the warehouse team. Polite, short, never promise a date you do not know.', prompt: 'Write a reply to this message:\n\n{message}', outputVar: 'reply' } },
                    { id: 'rev', type: 'review', title: 'Check the reply', config: { title: 'Reply to {from}', value: '{reply}', instructions: 'Correct the reply if needed, then approve to send it.', outputVar: 'final' } },
                    { id: 'mail', type: 'email', title: 'Send the reply', config: { to: '{from}', subject: 'Re: your message', body: '{final}' } },
                    { id: 'fin', type: 'notify', title: 'Pass to finance', config: { subject: 'Payment question from {from}', text: '{message}' } },
                    { id: 'other', type: 'log', title: 'Not sorted', config: { message: 'Could not sort: {route.reason}' } }
                ],
                edges: [{ from: 'start', to: 'r' }, { from: 'r', to: 'x', branch: 'Complaint' }, { from: 'x', to: 'tm' }, { from: 'r', to: 'draft', branch: 'Delivery question' }, { from: 'draft', to: 'rev' }, { from: 'rev', to: 'mail', branch: 'approved' }, { from: 'r', to: 'fin', branch: 'Payment' }, { from: 'r', to: 'other', branch: 'other' }]
            }
        },
        {
            id: 'analyst', name: 'Data analyst agent', icon: 'robot', color: '#7c3aed', tags: ['Agent + tools', 'Human review'],
            desc: 'Ask a question in plain words; the agent writes and runs read-only SQL itself until it can answer, a person checks the answer, then it is e-mailed.',
            def: {
                nodes: [
                    { id: 'start', type: 'start', title: 'Your question', config: { inputs: [{ key: 'question', label: 'Question', type: 'textarea', default: 'Which customers had the most failed MRA interfaces this week, and why?' }, { key: 'email', label: 'E-mail the answer to', type: 'text', default: '' }] } },
                    { id: 'ag', type: 'agent', title: 'Analyst agent', config: { system: 'You are a data analyst for Gray\'s warehouse (Oracle APEX database). Useful table: WMS_MRA_INTERFACE_STATUS (created_date, instance_name, trip_id, order_number, customer_name, mra_interface_status SUCCESS/FAILED/SKIPPED/ALREADY_DONE, failed_step, failed_reason, gateway_problem, order_amount, app_user, source). Check your numbers with SQL; never guess. Answer in Markdown with a small table.', prompt: '{question}', tools: ['sql'], maxSteps: 6, outputVar: 'answer' } },
                    { id: 'rev', type: 'review', title: 'Check the answer', config: { title: 'Answer to: {question}', value: '{answer}', instructions: 'Check the numbers look right; edit if needed.', outputVar: 'checked' } },
                    { id: 'mail', type: 'email', title: 'E-mail it', config: { to: '{email}', subject: 'Your question: {question|slice:60}', body: '{checked}' } },
                    { id: 'end', type: 'end', title: 'Done', config: { output: '{checked}' } }
                ],
                edges: [{ from: 'start', to: 'ag' }, { from: 'ag', to: 'rev' }, { from: 'rev', to: 'mail', branch: 'approved' }, { from: 'mail', to: 'end' }]
            }
        },
        {
            id: 'python', name: 'Analyse with Python', icon: 'brands fa-python', color: '#3776ab', tags: ['Python', 'pandas', 'chart'],
            desc: 'Read a week of MRA results, pivot them with pandas, draw a chart with matplotlib, and let Claude explain the trend.',
            def: {
                nodes: [
                    { id: 'start', type: 'start', title: 'Start', config: { inputs: [{ key: 'days', label: 'Days back', type: 'number', default: '7' }] } },
                    { id: 'q', type: 'query', title: 'Tries per day', config: { sql: "SELECT TO_CHAR(TRUNC(created_date), 'YYYY-MM-DD') AS day_d, mra_interface_status AS status, COUNT(*) AS n\n  FROM wms_mra_interface_status\n WHERE created_date >= TRUNC(SYSDATE) - {days|num}\n GROUP BY TRUNC(created_date), mra_interface_status\n ORDER BY 1", outputVar: 'rows' } },
                    { id: 'py', type: 'python', title: 'Pivot + chart', config: { code: 'import pandas as pd\n\ndf = pd.DataFrame(vars.get("rows", []))\nif df.empty:\n    result = {"days": 0}\nelse:\n    pv = df.pivot_table(index="DAY_D", columns="STATUS", values="N", aggfunc="sum").fillna(0)\n    pv.to_csv("output.csv")\n    try:\n        import matplotlib\n        matplotlib.use("Agg")\n        import matplotlib.pyplot as plt\n        pv.plot(kind="bar", stacked=True, figsize=(8, 4))\n        plt.tight_layout()\n        plt.savefig("chart.png")\n    except Exception as e:\n        print("no chart:", e)\n    result = {"days": int(len(pv)), "totals": {k: int(v) for k, v in pv.sum().items()}}\nprint(result)', inputVar: 'rows', outputVar: 'py' } },
                    { id: 'ai', type: 'agent', title: 'Explain the trend', config: { prompt: 'MRA tries per day and status (pivot):\n{py.rows|table}\nTotals: {py.result|json}\n\nWhat is the trend? Anything unusual? 3 bullet points.', model: 'fast', outputVar: 'insight' } },
                    { id: 'end', type: 'end', title: 'Done', config: { output: '{insight}' } }
                ],
                edges: [{ from: 'start', to: 'q' }, { from: 'q', to: 'py' }, { from: 'py', to: 'ai' }, { from: 'ai', to: 'end' }]
            }
        },
        {
            id: 'foreach', name: 'For each failed order', icon: 'repeat', color: '#c2410c', tags: ['For each', 'collect', 'Transform'],
            desc: 'Take the latest failed MRA orders, let Claude write a one-line next step for each one, collect them and send one summary.',
            def: {
                nodes: [
                    { id: 'start', type: 'start', title: 'Start', config: { inputs: [{ key: 'to', label: 'Send to', type: 'text', default: '' }] } },
                    { id: 'q', type: 'query', title: 'Latest failures', config: { sql: "SELECT order_number, customer_name, failed_step, failed_reason\n  FROM wms_mra_interface_status\n WHERE mra_interface_status = 'FAILED'\n ORDER BY created_date DESC\n FETCH FIRST 5 ROWS ONLY", outputVar: 'orders' } },
                    { id: 'loop', type: 'loop', title: 'Each order', config: { list: '{orders}', itemVar: 'o', collect: '{o.ORDER_NUMBER}: {note}', collectVar: 'notes' } },
                    { id: 'ai', type: 'agent', title: 'Next step for it', config: { prompt: 'Order {o.ORDER_NUMBER} for {o.CUSTOMER_NAME} failed MRA at step {o.FAILED_STEP}: {o.FAILED_REASON}\nIn ONE short sentence: what should the team do?', model: 'fast', maxTokens: 300, outputVar: 'note' } },
                    { id: 'join', type: 'transform', title: 'One list', config: { input: '{notes}', op: 'join', template: '- {item}', sep: '\n', outputVar: 'summary' } },
                    { id: 'mail', type: 'email', title: 'Send the list', config: { to: '{to}', subject: 'Failed MRA orders — next steps', body: '{summary}' } },
                    { id: 'end', type: 'end', title: 'Done', config: { output: '{summary}' } }
                ],
                edges: [{ from: 'start', to: 'q' }, { from: 'q', to: 'loop' }, { from: 'loop', to: 'ai', branch: 'each' }, { from: 'loop', to: 'join', branch: 'done' }, { from: 'join', to: 'mail' }, { from: 'mail', to: 'end' }]
            }
        },
        {
            id: 'approve-change', name: 'Change data with approval', icon: 'user-check', color: '#c026d3', tags: ['Ask a person', 'Approval', 'SQL write'],
            desc: 'A person fills a short form, a second person approves, then the change runs in APEX and an e-mail confirms it. Rejected → the run ends as failed with the reason.',
            def: {
                nodes: [
                    { id: 'start', type: 'start', title: 'Start', config: { inputs: [{ key: 'to', label: 'Send the confirmation to', type: 'text', default: '' }] } },
                    { id: 'form', type: 'input', title: 'What to change', config: { title: 'Which record should change?', form: [{ key: 'id', label: 'Record id', type: 'text', required: true }, { key: 'status', label: 'New status', type: 'select', options: 'OPEN,ON HOLD,CLOSED', required: true }, { key: 'reason', label: 'Why', type: 'textarea', required: true }], outputVar: 'req' } },
                    { id: 'ap', type: 'approve', title: 'Supervisor approves', config: { title: 'Set {req.id} to {req.status}?', message: 'Asked by {$decision.by}: {req.reason}', notify: true } },
                    { id: 'w', type: 'write', title: 'Make the change', config: { sql: 'UPDATE your_table SET status = {req.status|sql} WHERE id = {req.id|sql}', approve: false } },
                    { id: 'mail', type: 'email', title: 'Confirm', config: { to: '{to}', subject: 'Changed {req.id} to {req.status}', body: 'Approved by {$decision.by}. Reason: {req.reason}' } },
                    { id: 'no', type: 'end', title: 'Rejected', config: { status: 'failed', message: 'Rejected by {$decision.by}: {$decision.comment}' } },
                    { id: 'end', type: 'end', title: 'Done', config: { output: 'changed' } }
                ],
                edges: [{ from: 'start', to: 'form' }, { from: 'form', to: 'ap' }, { from: 'ap', to: 'w', branch: 'approved' }, { from: 'ap', to: 'no', branch: 'rejected' }, { from: 'w', to: 'mail' }, { from: 'mail', to: 'end' }]
            }
        },
        {
            id: 'fusion-check', name: 'Fusion lookup with a guardrail', icon: 'shield-halved', color: '#0d9488', tags: ['Fusion SQL', 'Check', 'error port'],
            desc: 'Look a customer up in Oracle Fusion (read-only), check the answer is not empty before Claude summarises it; a Fusion error goes down the error road instead of stopping the run.',
            def: {
                nodes: [
                    { id: 'start', type: 'start', title: 'Start', config: { inputs: [{ key: 'name', label: 'Customer name contains', type: 'text', default: 'SHOPRITE' }] } },
                    { id: 'f', type: 'fusionsql', title: 'Find in Fusion', config: { sql: "SELECT p.party_number, p.party_name, p.status\n  FROM hz_parties p\n WHERE UPPER(p.party_name) LIKE UPPER({name|sql}) || '%'\n   AND ROWNUM <= 20", outputVar: 'parties' }, settings: { retries: 1, retryWait: 10, onError: 'branch' } },
                    { id: 'g', type: 'guard', title: 'Found any?', config: { value: '{parties}', checks: ['notempty'] } },
                    { id: 'ai', type: 'agent', title: 'Summarise', config: { prompt: 'Fusion parties matching "{name}":\n{parties|table}\nSummarise in two lines.', model: 'fast', outputVar: 'summary' } },
                    { id: 'end', type: 'end', title: 'Done', config: { output: '{summary}' } },
                    { id: 'none', type: 'end', title: 'Not found', config: { status: 'failed', message: 'No Fusion party matches {name}.' } },
                    { id: 'err', type: 'notify', title: 'Fusion error', config: { subject: 'Agent Flow: Fusion lookup failed', text: '{$error}' } }
                ],
                edges: [{ from: 'start', to: 'f' }, { from: 'f', to: 'g' }, { from: 'f', to: 'err', branch: 'error' }, { from: 'g', to: 'ai', branch: 'pass' }, { from: 'g', to: 'none', branch: 'fail' }, { from: 'ai', to: 'end' }]
            }
        }
    ];
})();
