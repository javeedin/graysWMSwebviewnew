// ============================================================================
// Agent Flow — runs on this PC, people steps and the scheduler (window.AFR)
// ============================================================================
//   start      runs a flow in the background (the page stays usable): a WMS_AI_FLOW_RUNS row, the engine with the app
//              adapters, live events for the canvas / monitor, a throttled save of status + heartbeat, the trace and
//              the state at the end
//   people     an Approval / form / review step writes a WMS_AI_FLOW_TASKS row and the run's state (variables + loop
//              frames), then waits: answered here (dialog) or on any PC (Needs you) — this PC polls the task every 8 s.
//              If the window that ran it is closed, whoever answers takes the run over and carries on (resume).
//   retry      a failed run carries on from the node that failed, with the variables it had
//   scheduler  every 30 s the PC holding the lease (WMS_AI_FLOW_LEASE, 3 min) starts the flows that are due; next_run
//              is moved forward with a claim first so no two PCs start the same run; open tasks past their time are
//              answered "rejected (no answer in time)"
// ============================================================================
(function () {
    'use strict';
    var H = window.AFH, S = window.AFS, E = window.AFE;
    var AFR = { live: {}, recent: [], listeners: [] };
    var STALE_MS = 3 * 60000;
    AFR.key = function (p) { return (p || 'r') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };
    AFR.on = function (fn) { AFR.listeners.push(fn); };
    function changed(run, ev) { AFR.listeners.forEach(function (fn) { try { fn(run, ev); } catch (e) { console.warn('[AgentFlow]', e); } }); }
    function parseStamp(s) { if (!s) return null; var d = new Date(String(s).replace(' ', 'T')); return isNaN(d) ? null : d; }
    AFR.parseStamp = parseStamp;
    AFR.isStale = function (hb) { var d = parseStamp(hb); return !d || Date.now() - d.getTime() > STALE_MS; };

    AFR.loadFlow = function (key) {
        return S.flows.get(key).then(function (m) {
            var f = E.normalize(m.def || {});
            return { key: m.key, name: m.name, version: m.version, nodes: f.nodes, edges: f.edges, settings: (m.def || {}).settings || {}, sched: m.sched, description: typeof (m.def || {}).description === 'string' ? m.def.description : m.description };
        });
    };

    // ── one run ─────────────────────────────────────────────────────────────
    function queue(run, fn) { run.wq = (run.wq || Promise.resolve()).then(fn).catch(function (e) { run.saveError = e.message; console.warn('[AgentFlow] save', e.message); }); return run.wq; }
    function persistSoon(run) {
        if (run.persistT) return;
        run.persistT = setTimeout(function () {
            run.persistT = null;
            if (run.done || !run.recorded) return;
            queue(run, function () { return S.runs.set(run.key, { status: run.status, steps: run.steps, node: run.node || null, cost: run.cost }); });
        }, 4000);
    }

    /**
     * flow = { key, name, version, nodes, edges }; opts = { inputs, trigger, parent, depth, interactive, runKey, existing,
     * resume, from, notifyFail, record (false = do not write to APEX) }
     */
    AFR.start = function (flow, opts) {
        opts = opts || {};
        var run = {
            key: opts.runKey || AFR.key('r'), flowKey: flow.key || '(unsaved)', flowName: flow.name || flow.key || 'Unsaved flow', flowVersion: flow.version || 0, flow: flow,
            trigger: opts.trigger || 'MANUAL', status: 'RUNNING', steps: 0, startedAt: new Date(), nodeState: {}, hotEdges: {}, logs: [], events: 0,
            waiting: null, cancel: false, cost: 0, interactive: opts.interactive !== false, depth: opts.depth || 0, parent: opts.parent || '', node: null,
            recorded: opts.record !== false && H.hasHost(), inputs: opts.inputs || {}, trace: [], liveTrace: [], prior: opts.priorTrace || []
        };
        AFR.live[run.key] = run;
        var log = function (kind, text, node) { run.logs.push({ t: E.stamp(new Date()).slice(11), kind: kind, text: text, node: node }); if (run.logs.length > 600) run.logs.shift(); };
        log('start', (opts.resume ? 'Carrying on after a person answered' : opts.from ? 'Running again from “' + ((flow.nodes || []).filter(function (n) { return n.id === opts.from.node; })[0] || {}).title + '”' : 'Run started') + ' · ' + run.trigger + ' · ' + H.pc());
        changed(run, { type: 'run-start' });

        var ready = Promise.resolve();
        if (run.recorded) {
            ready = S.ensure().then(function () {
                if (opts.existing) return S.runs.set(run.key, { status: 'RUNNING', pc: H.pc(), error: null, ended: false });
                return S.runs.insert({ key: run.key, flowKey: run.flowKey, flowName: run.flowName, flowVersion: run.flowVersion, by: H.user(), trigger: run.trigger, pc: H.pc(), parent: run.parent, startedAt: run.startedAt })
                    .then(function () { return S.runs.saveState(run.key, { inputs: run.inputs }); });
            }).catch(function (e) { run.recorded = false; run.saveError = e.message; log('warn', 'Not recorded in APEX: ' + e.message); });
        }

        var adapters = H.adapters({ flowKey: run.flowKey, runId: run.key });
        adapters.memory = S.memory(run.flowKey);
        adapters.human = function (task, snap) { return humanStep(run, task, snap); };
        adapters.subflow = function (key, inputs, meta) {
            return AFR.loadFlow(key).then(function (f) { return AFR.start(f, { inputs: inputs, trigger: 'SUBFLOW', parent: run.key, depth: meta.depth, interactive: run.interactive }).promise; })
                .then(function (r) { return { status: r.status === 'ok' ? 'ok' : r.status, output: r.output, error: r.error, cost: r.cost }; });
        };

        function onEvent(ev) {
            run.events++;
            var ns = ev.node ? (run.nodeState[ev.node] = run.nodeState[ev.node] || {}) : null, title = ev.node ? (((flow.nodes || []).filter(function (n) { return n.id === ev.node; })[0]) || {}).title : '';
            switch (ev.type) {
                case 'node-start': ns.status = 'running'; ns.t0 = Date.now(); run.node = ev.node; run.steps++; break;
                case 'node-end':
                    ns.status = ev.status; ns.ms = ev.ms != null ? ev.ms : (Date.now() - (ns.t0 || Date.now())); ns.branch = ev.branch; ns.out = ev.out; ns.err = ev.error; ns.count = (ns.count || 0) + 1; ns.sub = ev.sub;
                    run.liveTrace.push({ i: run.prior.length + run.liveTrace.length + 1, node: ev.node, title: title, status: ev.status, ms: ns.ms, branch: ev.branch, out: ev.out, err: ev.error, at: E.stamp(new Date()), sub: ev.sub });
                    log(ev.status === 'ok' ? 'ok' : ev.status === 'skipped' ? 'skip' : 'err', (title || ev.node) + (ev.status === 'ok' ? ' ✓' + (ev.branch && ev.branch !== 'out' ? ' → ' + ev.branch : '') : ev.status === 'skipped' ? ' skipped' : ' ✗ ' + (ev.error || '')) + (ns.ms != null ? ' (' + ns.ms + ' ms)' : ''), ev.node);
                    break;
                case 'edge': run.hotEdges[ev.edge] = Date.now(); break;
                case 'retry': log('warn', (title || ev.node) + ': try ' + (ev.attempt + 1) + ' after "' + ev.error + '"', ev.node); break;
                case 'tool': log('tool', (title || '') + ' 🛠 ' + ev.tool + ': ' + E.preview(ev.input, 160) + (ev.thought ? '  — ' + E.preview(ev.thought, 120) : ''), ev.node); break;
                case 'tool-done': log(ev.ok ? 'tool' : 'warn', '   ↳ ' + ev.out, ev.node); break;
                case 'loop': if (ns) { ns.loop = (ev.i + 1) + '/' + ev.n; } break;
                case 'log': log(ev.level === 'error' ? 'err' : ev.level === 'warn' ? 'warn' : ev.level === 'ok' ? 'ok' : 'info', ev.text, ev.node); break;
                case 'waiting': if (ns) ns.status = 'waiting'; log('wait', '✋ Waiting for a person: ' + (ev.task.title || ev.task.kind), ev.node); break;
                case 'answered': if (ns) ns.status = 'running'; log('ok', '✋ Answered: ' + (ev.decision.decision || '') + (ev.decision.by ? ' by ' + ev.decision.by : ''), ev.node); break;
            }
            changed(run, ev);
            persistSoon(run);
        }

        run.promise = ready.then(function () {
            return E.execute(flow, { inputs: opts.inputs || {}, adapters: adapters, onEvent: onEvent, isCancelled: function () { return run.cancel; }, runId: run.key, user: H.user(), pod: H.pod(),
                flowKey: run.flowKey, trigger: run.trigger, depth: run.depth, resume: opts.resume, from: opts.from });
        }).then(function (res) {
            run.done = true; clearTimeout(run.persistT);
            run.result = res; run.ctx = res.ctx; run.trace = res.trace; run.cost = res.cost; run.ms = Date.now() - run.startedAt.getTime();
            run.status = { ok: 'OK', failed: 'FAILED', cancelled: 'CANCELLED', waiting: 'WAITING' }[res.status] || 'FAILED';
            log(run.status === 'OK' ? 'done' : run.status === 'WAITING' ? 'wait' : 'err', run.status === 'OK' ? '■ Finished in ' + fmtMs(run.ms) + (res.output !== undefined ? ' · output: ' + E.preview(res.output, 200) : '') : run.status === 'CANCELLED' ? '■ Stopped' : run.status === 'WAITING' ? '■ Waiting — carries on when a person answers' : '■ Failed: ' + res.error);
            if (run.recorded) {
                queue(run, function () {
                    return S.runs.set(run.key, { status: run.status, steps: run.steps, ended: run.status !== 'WAITING', ms: run.ms, error: res.error || null, output: res.output === undefined ? null : E.preview(res.output, 3800), cost: run.cost, failedNode: res.failedNode || null, node: run.node, task: run.status === 'WAITING' ? undefined : null });
                });
                queue(run, function () { return S.runs.saveTrace(run.key, run.prior.concat(res.trace)); });
                if (run.status !== 'WAITING') queue(run, function () { return S.runs.saveState(run.key, { inputs: run.inputs, ctx: JSON.parse(E.snapshot(res.ctx, 150000)), output: res.output === undefined ? undefined : JSON.parse(E.snapshot({ v: res.output }, 60000)).v, node: res.failedNode || null, frames: res.failedFrames || [] }); });
                if (run.flowKey !== '(unsaved)') queue(run, function () { return S.flows.lastRun(run.flowKey, run.status); });
                if (run.status === 'CANCELLED' || run.status === 'FAILED') queue(run, function () { return S.tasks.cancelForRun(run.key); });
            }
            if (run.status === 'FAILED' && opts.notifyFail) adapters.notify({ subject: 'Agent Flow failed: ' + run.flowName, text: 'The scheduled flow "' + run.flowName + '" failed on ' + H.pc() + ':\n' + (res.error || '') + '\nRun ' + run.key }).catch(function () { });
            AFR.recent.unshift(run); if (AFR.recent.length > 30) AFR.recent.pop();
            setTimeout(function () { if (AFR.live[run.key] === run) delete AFR.live[run.key]; changed(run, { type: 'gone' }); }, 60000);
            changed(run, { type: 'run-end' });
            return res;
        }).catch(function (e) {
            run.done = true; run.status = 'FAILED'; log('err', '■ ' + e.message); changed(run, { type: 'run-end' });
            if (run.recorded) queue(run, function () { return S.runs.set(run.key, { status: 'FAILED', ended: true, error: e.message }); });
            return { status: 'failed', error: e.message, ctx: {}, trace: [], cost: 0 };
        });
        return run;
    };
    function fmtMs(ms) { return ms < 1000 ? ms + ' ms' : ms < 60000 ? (ms / 1000).toFixed(1) + ' s' : Math.floor(ms / 60000) + ' min ' + Math.round(ms % 60000 / 1000) + ' s'; }
    AFR.fmtMs = fmtMs;

    // ── people steps ────────────────────────────────────────────────────────
    function showOf(v) {
        if (v == null) return null;
        if (Array.isArray(v)) return v.slice(0, 200);
        if (typeof v === 'object') return v;
        var s = String(v); return s.length > 20000 ? s.slice(0, 20000) + '…' : s;
    }
    function humanStep(run, task, snap) {
        var tkey = AFR.key('t'), due = new Date(Date.now() + Math.max(1, +task.hours || 24) * 3600000);
        var t = { key: tkey, run: run.key, flowKey: run.flowKey, flowName: run.flowName, node: task.nodeId, nodeTitle: task.nodeTitle, kind: task.kind, title: task.title || task.nodeTitle, message: task.message || '', assignees: task.assignees || '', due: due,
            payload: { form: task.form || null, value: task.value != null ? task.value : null, show: showOf(task.show), message: task.message || '' } };
        run.status = 'WAITING';
        run.waiting = { key: tkey, task: t, since: Date.now() };
        var saved = run.recorded ? queue(run, function () { return S.tasks.create(t); }).then(function () {
            queue(run, function () { return S.runs.set(run.key, { status: 'WAITING', task: tkey, node: task.nodeId, steps: run.steps, cost: run.cost }); });
            queue(run, function () { return S.runs.saveState(run.key, { inputs: run.inputs, ctx: snap.ctx, node: snap.node, frames: snap.frames, waiting: tkey }); });
            return queue(run, function () { return S.runs.saveTrace(run.key, run.prior.concat(run.liveTrace)); });
        }) : Promise.resolve();
        if (task.notify) H.adapters().notify({ subject: 'Waiting for you: ' + t.title, text: 'Agent Flow "' + run.flowName + '" waits for a person: ' + t.title + (t.message ? '\n' + t.message : '') + '\nOpen Agent Flow › Needs you to answer.' }).catch(function () { });
        changed(run, { type: 'task', task: t });
        return new Promise(function (resolve) {
            run.waiting.resolve = function (d) { if (!run.waiting || run.waiting.key !== tkey) return; clearInterval(run.waiting.poll); run.waiting = null; run.status = 'RUNNING'; if (run.recorded) queue(run, function () { return S.runs.set(run.key, { status: 'RUNNING', task: null }); }); changed(run, { type: 'task-done', task: t }); resolve(d); };
            saved.then(function () {
                if (!run.waiting || run.waiting.key !== tkey || !run.recorded) return;
                run.waiting.poll = setInterval(function () {
                    if (!run.waiting || run.waiting.key !== tkey) return;
                    if (run.cancel) { run.waiting.resolve({ decision: 'rejected', comment: 'The run was stopped' }); return; }
                    S.tasks.status(tkey).then(function (st) {
                        if (!st || st.status === 'OPEN' || !run.waiting || run.waiting.key !== tkey) return;
                        return S.tasks.get(tkey).then(function (full) { if (run.waiting && run.waiting.key === tkey) run.waiting.resolve(decisionOf(full.status, full.response, full.by, full.comment)); });
                    }).catch(function () { });
                }, 8000);
            });
        });
    }
    function decisionOf(status, values, by, comment) {
        var d = { APPROVED: 'approved', SUBMITTED: 'submitted' }[status] || 'rejected';
        return { decision: d, values: values || {}, by: by || '', comment: comment || (status === 'EXPIRED' ? 'No answer in time' : '') };
    }
    AFR.decisionOf = decisionOf;
    AFR.waitingTasks = function () { var out = []; Object.keys(AFR.live).forEach(function (k) { var r = AFR.live[k]; if (r.waiting) out.push({ run: r, task: r.waiting.task }); }); return out; };

    /** A person answers a task (here, from the dialog or Needs you). status = APPROVED / REJECTED / SUBMITTED. */
    AFR.answer = function (taskKey, status, values, comment) {
        var d = decisionOf(status, values, H.user(), comment);
        var local = null; Object.keys(AFR.live).forEach(function (k) { var r = AFR.live[k]; if (r.waiting && r.waiting.key === taskKey) local = r; });
        if (local && !local.recorded) { local.waiting.resolve(d); return Promise.resolve({ ok: true, how: 'here' }); }
        return S.tasks.decide(taskKey, status, values, comment, H.user()).then(function (won) {
            if (!won) return S.tasks.status(taskKey).then(function (st) { return { ok: false, error: 'Already answered' + (st && st.by ? ' by ' + st.by : '') + (st ? ' (' + st.status + ')' : '') + '.' }; });
            H.audit('flow_task_' + String(status).toLowerCase(), taskKey + (comment ? ' · ' + comment : ''), { refId: taskKey });
            if (local) { local.waiting.resolve(d); return { ok: true, how: 'here' }; }
            return S.tasks.get(taskKey).then(function (t) { return AFR.resumeOrphan(t, d); });
        });
    };
    /** The run that waited is not alive on this PC: if its own PC is still alive, it carries on by itself; else take it over. */
    AFR.resumeOrphan = function (t, d) {
        return S.runs.meta(t.run).then(function (m) {
            if (!m) return { ok: true, how: 'gone', note: 'The answer is saved, but the run no longer exists.' };
            if (m.status !== 'WAITING' && m.status !== 'INTERRUPTED') return { ok: true, how: 'saved', note: 'The answer is saved (the run is ' + m.status + ').' };
            if (m.status === 'WAITING' && !AFR.isStale(m.hb) && m.pc !== H.pc()) return { ok: true, how: 'other', note: 'The run is open on ' + m.pc + ' — it carries on there within a few seconds.' };
            var staleBefore = new Date(Date.now() - STALE_MS);
            return S.runs.claim(t.run, H.pc(), staleBefore).then(function (won) {
                if (!won) return { ok: true, how: 'other', note: 'Another PC took the run over.' };
                return Promise.all([S.runs.get(t.run), AFR.loadFlow(m.flowKey)]).then(function (x) {
                    var full = x[0], flow = x[1], st = full.state || {};
                    if (!st.ctx || !st.node) throw new Error('The run\'s saved state is missing — it cannot carry on.');
                    var run = AFR.start(flow, { runKey: t.run, existing: true, trigger: m.trigger, interactive: true, inputs: st.inputs || {}, priorTrace: full.trace || [], resume: { ctx: st.ctx, node: st.node, frames: st.frames || [], decision: d || decisionOf(t.status, t.response, t.by, t.comment) } });
                    return { ok: true, how: 'resumed', run: run };
                });
            });
        });
    };
    /** Carry a failed / stopped run on from the node that failed (or run an interrupted one again with its inputs). */
    AFR.retry = function (runKey, fromStart) {
        return S.runs.get(runKey).then(function (m) {
            if (!m) throw new Error('Run not found.');
            if (m.flowKey === '(unsaved)') throw new Error('The flow was not saved — run it again from the studio.');
            return S.runs.claim(runKey, H.pc(), new Date(Date.now() - STALE_MS)).then(function (won) {
                if (!won) throw new Error('The run is still running on ' + m.pc + '.');
                return AFR.loadFlow(m.flowKey).then(function (flow) {
                    var st = m.state || {};
                    if (!fromStart && st.ctx && st.node) return AFR.start(flow, { runKey: runKey, existing: true, trigger: 'RETRY', inputs: st.inputs || {}, priorTrace: (m.trace || []).filter(function (x) { return x.status !== 'failed'; }), from: { node: st.node, ctx: st.ctx, frames: st.frames || [] } });
                    return AFR.start(flow, { runKey: runKey, existing: true, trigger: 'RETRY', inputs: st.inputs || {} });
                });
            });
        });
    };
    AFR.cancel = function (runKey) {
        var r = AFR.live[runKey];
        if (r && !r.done) { r.cancel = true; if (r.waiting) r.waiting.resolve({ decision: 'rejected', comment: 'The run was stopped' }); changed(r, { type: 'cancelling' }); return Promise.resolve({ ok: true, here: true }); }
        return S.runs.set(runKey, { cancel: true }).then(function () {
            return S.runs.meta(runKey).then(function (m) {
                if (m && (m.status === 'WAITING' || m.status === 'RUNNING') && AFR.isStale(m.hb)) return S.runs.set(runKey, { status: 'CANCELLED', ended: true, error: 'Stopped by ' + H.user() }).then(function () { return S.tasks.cancelForRun(runKey); }).then(function () { return { ok: true }; });
                return { ok: true, remote: m && m.pc };
            });
        });
    };

    // ── heartbeat + remote stop ─────────────────────────────────────────────
    setInterval(function () {
        var keys = Object.keys(AFR.live).filter(function (k) { var r = AFR.live[k]; return !r.done && r.recorded; });
        if (!keys.length) return;
        keys.forEach(function (k) { var r = AFR.live[k]; queue(r, function () { return S.runs.set(k, {}); }); });
        S.runs.cancelRequested(keys).then(function (m) { Object.keys(m).forEach(function (k) { var r = AFR.live[k]; if (r && !r.cancel) { r.cancel = true; if (r.waiting) r.waiting.resolve({ decision: 'rejected', comment: 'Stopped from another PC' }); changed(r, { type: 'cancelling' }); } }); }).catch(function () { });
    }, 60000);

    /** Runs this PC started earlier and that are no longer alive (the window was closed / reloaded) → INTERRUPTED. */
    AFR.sweep = function () {
        return S.runs.list({ days: 3, max: 300 }).then(function (rows) {
            var me = H.pc();
            return Promise.all(rows.filter(function (r) { return r.pc === me && r.status === 'RUNNING' && !AFR.live[r.key] && AFR.isStale(r.hb); }).map(function (r) {
                return S.runs.set(r.key, { status: 'INTERRUPTED', error: 'The window that ran it was closed before it finished.' }).catch(function () { });
            }));
        }).catch(function () { });
    };

    // ── scheduler ───────────────────────────────────────────────────────────
    var SCHED_KEY = 'AGENTFLOW_SCHED';
    AFR.sched = {
        state: { leader: false, lease: null, last: null, error: '', started: [] },
        enabled: function () { try { return localStorage.getItem('af.sched.on') !== '0'; } catch (e) { return true; } },
        enable: function (on) { try { localStorage.setItem('af.sched.on', on ? '1' : '0'); } catch (e) { } if (!on) S.lease.release(SCHED_KEY, H.pc()); AFR.sched.tick(); },
        tick: function () {
            var st = AFR.sched.state;
            if (!H.hasHost() || AFR.sched.busy) return Promise.resolve();
            AFR.sched.busy = true;
            var run = function () {
                if (!AFR.sched.enabled()) return S.lease.get(SCHED_KEY).then(function (l) { st.leader = false; st.lease = l; });
                return S.lease.take(SCHED_KEY, H.pc(), 3).then(function (won) {
                    st.leader = won;
                    return S.lease.get(SCHED_KEY).then(function (l) { st.lease = l; });
                }).then(function () {
                    if (!st.leader) return;
                    return S.flows.list().then(function (flows) {
                        var now = new Date();
                        return flows.filter(function (f) { return f.schedOn && f.active && f.sched; }).reduce(function (p, f) {
                            return p.then(function () {
                                var nr = parseStamp(f.nextRun);
                                if (!nr) { var nx = E.sched.next(f.sched, now); return S.flows.setSched(f.key, f.sched, true, nx); }
                                if (nr > now) return;
                                var next = E.sched.next(f.sched, now);
                                return S.flows.claimNext(f.key, f.nextRun, next).then(function (won) {
                                    if (!won) return;
                                    var busy = Object.keys(AFR.live).some(function (k) { var r = AFR.live[k]; return r.flowKey === f.key && !r.done; });
                                    var check = busy || f.sched.skipIfRunning === false ? Promise.resolve(busy) : S.runs.list({ flow: f.key, days: 2, max: 20 }).then(function (rs) { return rs.some(function (r) { return (r.status === 'RUNNING') && !AFR.isStale(r.hb); }); });
                                    return check.then(function (still) {
                                        if (still && f.sched.skipIfRunning !== false) {
                                            var k = AFR.key('r');
                                            return S.runs.insert({ key: k, flowKey: f.key, flowName: f.name, flowVersion: f.version, by: 'scheduler', trigger: 'SCHEDULE', pc: H.pc(), status: 'SKIPPED' }).then(function () { return S.runs.set(k, { status: 'SKIPPED', ended: true, ms: 0, error: 'Skipped — the previous run was still running.' }); });
                                        }
                                        return AFR.loadFlow(f.key).then(function (flow) {
                                            var r = AFR.start(flow, { trigger: 'SCHEDULE', inputs: f.sched.inputs || {}, interactive: false, notifyFail: !!f.sched.notifyFail });
                                            st.started.unshift({ at: E.stamp(new Date()), flow: f.name, run: r.key }); if (st.started.length > 20) st.started.pop();
                                        });
                                    });
                                });
                            }).catch(function (e) { st.error = f.name + ': ' + e.message; });
                        }, Promise.resolve());
                    }).then(function () {
                        // people steps past their time → rejected (no answer in time)
                        return S.tasks.list({ open: true }).then(function (ts) {
                            var now2 = new Date();
                            return ts.filter(function (t) { var d = parseStamp(t.due); return d && d < now2; }).reduce(function (p, t) { return p.then(function () { return AFR.answer(t.key, 'EXPIRED', {}, 'No answer in time').catch(function () { }); }); }, Promise.resolve());
                        });
                    });
                });
            };
            return S.ensure().then(run).then(function () { st.last = E.stamp(new Date()); st.error = st.error && st.error.indexOf(':') > 0 ? st.error : ''; }).catch(function (e) { st.error = e.message; })
                .then(function () { AFR.sched.busy = false; changed(null, { type: 'sched' }); });
        },
        start: function () { if (AFR.sched.timer) return; AFR.sched.timer = setInterval(AFR.sched.tick, 30000); setTimeout(AFR.sched.tick, 2500); }
    };

    window.AFR = AFR;
})();
