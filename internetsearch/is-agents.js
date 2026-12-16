/*
 * Internet Search — agents (window.ISA). An agent has a role (its instructions), knowledge bases it answers from,
 * and may search the web (Claude web search, optionally limited to some sites / a country). Chat with it: the best
 * passages of its knowledge bases go with every question and the answer cites them ([S1] …) and the web ([1] …).
 * A watch agent also runs a search on a schedule while this page is open: new pages land in its inbox, can be added
 * to a knowledge base automatically, and an AI digest says what is new. Kept in w2_kb_agents / w2_kb_chats /
 * w2_kb_inbox (DuckDB) or this page's storage.
 */
var ISA = (function () {
    'use strict';
    var E = window.ISE, C = window.ISC, DB = C.DB, esc = E.esc;
    var EVERY = [{ k: 0, label: 'Off' }, { k: 30, label: 'Every 30 minutes' }, { k: 60, label: 'Every hour' }, { k: 180, label: 'Every 3 hours' }, { k: 360, label: 'Every 6 hours' }, { k: 720, label: 'Twice a day' }, { k: 1440, label: 'Once a day' }, { k: 10080, label: 'Once a week' }];
    var TEMPLATES = [
        { name: 'Market watcher', icon: 'fa-chart-line', color: '#c2410c', web: 'Y', watch_q: 'Sensex Nifty stock market today', watch_every: 60, watch_digest: 'Y', country: 'IN', role: 'Track the Indian stock market. Report index levels, the biggest movers and the reasons, with exact numbers and times. Information, not investment advice.', ask: ['How did the Sensex close today and why?', 'Which sectors moved most this week?'] },
        { name: 'Stock analyst', icon: 'fa-magnifying-glass-dollar', color: '#047857', web: 'Y', domains: '', country: 'IN', role: 'Analyse listed companies for an investor: latest results (revenue, profit, margins vs last year), guidance, orders, debt, promoter holding, valuation and what brokers say — with exact numbers, dates and sources. Say clearly when data is missing. Information, not investment advice.', ask: ['Compare HDFC Bank and ICICI Bank results last quarter', 'What is the outlook for Tata Motors?'] },
        { name: 'Results & earnings tracker', icon: 'fa-file-invoice-dollar', color: '#7c3aed', web: 'Y', watch_q: 'quarterly results net profit India', watch_every: 360, watch_digest: 'Y', country: 'IN', role: 'Follow company quarterly results: revenue, net profit and margins vs a year ago, beats and misses vs estimates, management commentary. Table first, then the takeaways.', ask: ['Which big companies beat estimates this week?'] },
        { name: 'Economy & RBI watcher', icon: 'fa-building-columns', color: '#0e7490', web: 'Y', watch_q: 'RBI repo rate inflation rupee', watch_every: 720, watch_digest: 'Y', country: 'IN', role: 'Follow the economy: RBI decisions, inflation (CPI / WPI), GDP, rupee, bond yields, FII / DII flows and government policy. Explain what each item means for markets.', ask: ['What did the RBI decide at its last meeting?', 'Is inflation rising or falling?'] },
        { name: 'Research assistant', icon: 'fa-user-graduate', color: '#2563eb', web: 'Y', role: 'You are a careful research assistant for any topic. Search widely, compare sources, and give a clear answer with the key numbers, names and dates. Flag anything uncertain.', ask: ['Explain this topic simply', 'Compare the top 3 options'] },
        { name: 'Knowledge expert', icon: 'fa-book-open-reader', color: '#0f766e', web: 'N', role: 'Answer only from the knowledge bases. If they do not cover the question, say so and suggest what to add.', needKb: true, ask: ['Summarise what we know', 'What are the open questions?'] },
        { name: 'Company & competitor watch', icon: 'fa-binoculars', color: '#be123c', web: 'Y', watch_q: '', watch_every: 1440, watch_digest: 'Y', role: 'Follow the companies named in the watch search: launches, prices, deals, results, management changes and legal issues — and why each matters.', ask: ['What did they announce this month?'] }
    ];
    var st = { agents: [], loaded: false, cur: null, tab: 'chat', chats: {}, inbox: {}, el: null, running: {}, timer: null, sending: false };

    function nowIso() { return new Date().toISOString(); }
    function kbIds(a) { try { var x = JSON.parse(a.kb_ids || '[]'); return Array.isArray(x) ? x : []; } catch (e) { return []; } }
    function domains(a) { return String(a.domains || '').split(/[\s,;]+/).map(function (d) { return E.domainOf(d) || d.toLowerCase(); }).filter(function (d) { return /\./.test(d); }); }
    function agent(id) { for (var i = 0; i < st.agents.length; i++) if (st.agents[i].agent_id === id) return st.agents[i]; return null; }
    function everyLabel(m) { m = Number(m) || 0; var e = EVERY.filter(function (x) { return x.k === m; })[0]; return e ? e.label : 'Every ' + m + ' min'; }

    function load(force) {
        if (st.loaded && !force) return Promise.resolve();
        return Promise.all([DB.select('w2_kb_agents', {}, null, { col: 'updated_at', desc: true }), ISK.load(), DB.select('w2_kb_inbox', { seen: 'N' }, ['agent_id', 'norm'])]).then(function (r) {
            st.agents = r[0]; st.loaded = true;
            st.newCount = {}; r[2].forEach(function (x) { st.newCount[x.agent_id] = (st.newCount[x.agent_id] || 0) + 1; });
            badge();
        });
    }
    function save(a) {
        a.updated_at = nowIso(); if (!a.created_at) a.created_at = a.updated_at; a.by_user = a.by_user || C.user();
        return DB.put('w2_kb_agents', { agent_id: a.agent_id }, [a]).then(function () {
            var i = st.agents.findIndex(function (x) { return x.agent_id === a.agent_id; });
            if (i >= 0) st.agents[i] = a; else st.agents.unshift(a);
            return a;
        });
    }
    function remove(id) {
        return DB.put('w2_kb_chats', { agent_id: id }, []).then(function () { return DB.put('w2_kb_inbox', { agent_id: id }, []); }).then(function () { return DB.put('w2_kb_agents', { agent_id: id }, []); }).then(function () {
            st.agents = st.agents.filter(function (a) { return a.agent_id !== id; }); delete st.chats[id]; delete st.inbox[id]; if (st.cur === id) st.cur = null; badge();
        });
    }
    function badge() {
        var n = 0; Object.keys(st.newCount || {}).forEach(function (k) { if (agent(k)) n += st.newCount[k]; });
        if (window.IS && IS.setBadge) IS.setBadge('launch-agents', n);
    }

    // ─────────────── editor ───────────────
    /** Opens the editor for a new agent (prefill) or an existing one. */
    function edit(pre) {
        return load().then(function () {
            var a = pre && pre.agent_id ? agent(pre.agent_id) || pre : Object.assign({ agent_id: '', name: '', icon: 'fa-robot', color: '#2563eb', role: '', kb_ids: '[]', web: 'Y', fetch: 'N', domains: '', country: '', watch_q: '', watch_every: 0, watch_kb: '', watch_digest: 'N' }, pre || {});
            if (Array.isArray(a.kb_ids)) a.kb_ids = JSON.stringify(a.kb_ids);
            var bases = ISK.bases(), sel = kbIds(a);
            var tplHtml = !a.agent_id ? '<div class="fl">Start from<div class="tpls">' + TEMPLATES.map(function (t, i) { return '<button class="tpl" data-t="' + i + '"><i class="fas ' + t.icon + '" style="color:' + t.color + '"></i> ' + esc(t.name) + '</button>'; }).join('') + '</div></div>' : '';
            C.modal({
                title: a.agent_id ? 'Edit agent' : 'New agent', wide: true,
                html: tplHtml +
                    '<div class="grid2"><label class="fl">Name<input type="text" class="ae-name" value="' + esc(a.name) + '" placeholder="e.g. Market watcher"></label>' +
                    '<label class="fl">Country for web results<select class="ae-country"><option value="">Anywhere</option>' + ISS.REGIONS.filter(function (r) { return r.k; }).map(function (r) { return '<option value="' + r.k + '"' + (r.k === a.country ? ' selected' : '') + '>' + esc(r.label) + '</option>'; }).join('') + '</select></label></div>' +
                    '<label class="fl">Role — what this agent does and how it answers<textarea class="ae-role" rows="4" placeholder="e.g. Track the Indian stock market. Report index levels and the reasons, with exact numbers.">' + esc(a.role) + '</textarea></label>' +
                    '<div class="fl">Knowledge bases it answers from' + (bases.length ? '<div class="ae-kbs">' + bases.map(function (b) { return '<label class="chk"><input type="checkbox" value="' + esc(b.kb_id) + '"' + (sel.indexOf(b.kb_id) >= 0 ? ' checked' : '') + '> <i class="fas ' + esc(b.icon || 'fa-book') + '" style="color:' + esc(b.color || '#0f766e') + '"></i> ' + esc(b.name) + '</label>'; }).join('') + '</div>' : '<div class="muted">No knowledge base yet — make one in the Knowledge tab (or answer from the web only).</div>') + '</div>' +
                    '<div class="grid2"><label class="chk big"><input type="checkbox" class="ae-web"' + (a.web === 'Y' ? ' checked' : '') + '> <span><b>Search the web</b><small>Claude searches the web for what the knowledge bases do not cover</small></span></label>' +
                    '<label class="chk big"><input type="checkbox" class="ae-fetch"' + (a.fetch === 'Y' ? ' checked' : '') + '> <span><b>Read pages in full</b><small>slower and costs more, for deep answers</small></span></label></div>' +
                    '<label class="fl">Only these sites (optional)<input type="text" class="ae-domains" value="' + esc(a.domains) + '" placeholder="e.g. bseindia.com, moneycontrol.com, economictimes.indiatimes.com"></label>' +
                    '<div class="ae-watch"><div class="ae-wh"><i class="fas fa-satellite-dish"></i> <b>Watch</b> <small>runs a search on a schedule while Internet Search is open and collects new pages</small></div>' +
                    '<div class="grid2"><label class="fl">Watch search<input type="text" class="ae-wq" value="' + esc(a.watch_q) + '" placeholder="e.g. BSE Sensex Nifty today"></label>' +
                    '<label class="fl">How often<select class="ae-every">' + EVERY.map(function (x) { return '<option value="' + x.k + '"' + (x.k === (Number(a.watch_every) || 0) ? ' selected' : '') + '>' + x.label + '</option>'; }).join('') + '</select></label></div>' +
                    '<div class="grid2"><label class="fl">Add new pages to<select class="ae-wkb"><option value="">— keep in the inbox only —</option>' + bases.map(function (b) { return '<option value="' + esc(b.kb_id) + '"' + (b.kb_id === a.watch_kb ? ' selected' : '') + '>' + esc(b.name) + '</option>'; }).join('') + '<option value="__new">+ a new knowledge base</option></select></label>' +
                    '<label class="chk big"><input type="checkbox" class="ae-digest"' + (a.watch_digest === 'Y' ? ' checked' : '') + '> <span><b>Write a digest</b><small>Claude summarises what is new after each run</small></span></label></div></div>',
                buttons: [{ label: 'Cancel' }, {
                    label: '<i class="fas fa-floppy-disk"></i> Save agent', kind: 'primary', click: function (close, el) {
                        var name = el.querySelector('.ae-name').value.trim(); if (!name) { C.toast('Give the agent a name', 'err'); return false; }
                        var ids = Array.prototype.map.call(el.querySelectorAll('.ae-kbs input:checked'), function (c) { return c.value; });
                        var web = el.querySelector('.ae-web').checked;
                        if (!web && !ids.length) { C.toast('Tick a knowledge base or “Search the web” — the agent needs something to answer from', 'err'); return false; }
                        var na = Object.assign({}, a, {
                            agent_id: a.agent_id || E.uid('ag'), name: name.slice(0, 80), role: el.querySelector('.ae-role').value.trim().slice(0, 4000), kb_ids: JSON.stringify(ids), web: web ? 'Y' : 'N', fetch: el.querySelector('.ae-fetch').checked ? 'Y' : 'N',
                            domains: el.querySelector('.ae-domains').value.trim(), country: el.querySelector('.ae-country').value, watch_q: el.querySelector('.ae-wq').value.trim(), watch_every: el.querySelector('.ae-every').value,
                            watch_kb: el.querySelector('.ae-wkb').value, watch_digest: el.querySelector('.ae-digest').checked ? 'Y' : 'N'
                        });
                        if (Number(na.watch_every) > 0 && !na.watch_q) { C.toast('Type the watch search, or set How often to Off', 'err'); return false; }
                        var p = na.watch_kb === '__new' ? ISK.newBase(na.name + ' — found', 'Pages the agent ' + na.name + ' collected').then(function (b) { na.watch_kb = b.kb_id; }) : Promise.resolve();
                        p.then(function () { return save(na); }).then(function (s) { st.cur = s.agent_id; st.tab = 'chat'; IS.activate('launch-agents'); paint(); C.toast('Agent saved', 'ok'); if (pre && pre.watch_q && !pre.agent_id && Number(s.watch_every) > 0) runWatch(s, true); });
                    }
                }],
                onOpen: function (el) {
                    Array.prototype.forEach.call(el.querySelectorAll('.tpl'), function (b) {
                        b.onclick = function () {
                            var t = TEMPLATES[+b.getAttribute('data-t')];
                            el.querySelector('.ae-name').value = t.name; el.querySelector('.ae-role').value = t.role;
                            el.querySelector('.ae-web').checked = t.web === 'Y'; el.querySelector('.ae-domains').value = t.domains || '';
                            el.querySelector('.ae-country').value = t.country || ''; el.querySelector('.ae-wq').value = t.watch_q || el.querySelector('.ae-wq').value;
                            el.querySelector('.ae-every').value = String(t.watch_every || 0); el.querySelector('.ae-digest').checked = t.watch_digest === 'Y';
                            a.icon = t.icon; a.color = t.color;
                            Array.prototype.forEach.call(el.querySelectorAll('.tpl'), function (x) { x.classList.toggle('on', x === b); });
                        };
                    });
                }
            });
        });
    }

    // ─────────────── the Agents tab ───────────────
    function mountLauncher(el) { st.el = el; el.innerHTML = '<div class="ag"><div class="ag-side"></div><div class="ag-main"></div></div>'; load(true).then(paint, function (e) { el.querySelector('.ag-main').innerHTML = '<div class="empty"><i class="fas fa-triangle-exclamation"></i><b>Could not open the agents.</b><div>' + esc(e.message) + '</div></div>'; }); }
    function paint() {
        if (!st.el) return;
        var side = st.el.querySelector('.ag-side'), main = st.el.querySelector('.ag-main');
        if (st.cur && !agent(st.cur)) st.cur = null;
        if (!st.cur && st.agents.length) st.cur = st.agents[0].agent_id;
        side.innerHTML = '<button class="btn btn-primary ag-new"><i class="fas fa-plus"></i> New agent</button>' + st.agents.map(function (a) {
            var n = (st.newCount || {})[a.agent_id] || 0, kbs = kbIds(a).length;
            return '<div class="agc' + (a.agent_id === st.cur ? ' on' : '') + '" data-id="' + esc(a.agent_id) + '"><span class="pk-i" style="background:' + esc(a.color || '#2563eb') + '"><i class="fas ' + esc(a.icon || 'fa-robot') + '"></i></span>' +
                '<span class="pk-t"><b>' + esc(a.name) + '</b><small>' + [kbs ? kbs + ' KB' : '', a.web === 'Y' ? 'web' : '', Number(a.watch_every) > 0 ? '<i class="fas fa-satellite-dish"></i> ' + everyLabel(a.watch_every).replace('Every ', '').replace('Once a ', '1 / ') : ''].filter(Boolean).join(' · ') + '</small></span>' +
                (st.running[a.agent_id] ? '<i class="fas fa-circle-notch fa-spin run"></i>' : n ? '<span class="nb">' + n + '</span>' : '') + '</div>';
        }).join('') + '<div class="store-note"><i class="fas fa-clock"></i> Watches run while Internet Search is open on this PC.</div>';
        side.querySelector('.ag-new').onclick = function () { edit(null); };
        Array.prototype.forEach.call(side.querySelectorAll('.agc'), function (c) { c.onclick = function () { st.cur = c.getAttribute('data-id'); st.tab = 'chat'; paint(); }; });
        if (!st.cur) {
            main.innerHTML = '<div class="kb-empty"><i class="fas fa-robot"></i><h3>Agents that get the content for you</h3><p>Give an agent a role and the knowledge bases it may use. Chat with it — every answer shows where it came from. Turn on <b>Watch</b> and it searches on a schedule, collects new pages and tells you what changed.</p>' +
                '<div class="tpl-grid">' + TEMPLATES.map(function (t, i) { return '<button class="tplc" data-t="' + i + '"><i class="fas ' + t.icon + '" style="background:' + t.color + '"></i><b>' + esc(t.name) + '</b><small>' + esc(t.role.slice(0, 110)) + '…</small></button>'; }).join('') + '</div></div>';
            Array.prototype.forEach.call(main.querySelectorAll('.tplc'), function (b) { b.onclick = function () { var t = TEMPLATES[+b.getAttribute('data-t')]; edit(Object.assign({}, t, { ask: undefined, needKb: undefined })); }; });
            return;
        }
        var a = agent(st.cur), n = (st.newCount || {})[a.agent_id] || 0, kbs = kbIds(a).map(ISK.base).filter(Boolean);
        main.innerHTML = '<div class="ag-h"><span class="pk-i lg" style="background:' + esc(a.color || '#2563eb') + '"><i class="fas ' + esc(a.icon || 'fa-robot') + '"></i></span><div class="kb-ht"><h2>' + esc(a.name) + '</h2><div class="kb-d">' + esc((a.role || '').slice(0, 220)) + '</div>' +
            '<div class="ag-chips">' + kbs.map(function (b) { return '<span class="chip sm on"><i class="fas ' + esc(b.icon || 'fa-book') + '"></i> ' + esc(b.name) + '</span>'; }).join('') +
            (a.web === 'Y' ? '<span class="chip sm on"><i class="fas fa-globe"></i> web' + (domains(a).length ? ' · ' + esc(domains(a).slice(0, 3).join(', ')) + (domains(a).length > 3 ? '…' : '') : '') + '</span>' : '<span class="chip sm">no web</span>') +
            (Number(a.watch_every) > 0 ? '<span class="chip sm on"><i class="fas fa-satellite-dish"></i> “' + esc(a.watch_q.slice(0, 40)) + '” · ' + everyLabel(a.watch_every) + (a.watch_last ? ' · last ' + esc(E.relTime(a.watch_last)) : '') + '</span>' : '') + '</div></div><span class="sp"></span>' +
            '<button class="btn ag-edit"><i class="fas fa-pen"></i> Edit</button>' + (a.watch_q ? '<button class="btn ag-run"' + (st.running[a.agent_id] ? ' disabled' : '') + '><i class="fas fa-satellite-dish"></i> ' + (st.running[a.agent_id] ? 'Watching…' : 'Run watch now') + '</button>' : '') +
            '<button class="btn ag-del" title="Delete agent"><i class="fas fa-trash"></i></button></div>' +
            '<div class="ag-tabs"><button class="tt' + (st.tab === 'chat' ? ' on' : '') + '" data-tab="chat"><i class="fas fa-comments"></i> Chat</button><button class="tt' + (st.tab === 'inbox' ? ' on' : '') + '" data-tab="inbox"><i class="fas fa-inbox"></i> Found <span>' + (n ? n + ' new' : '') + '</span></button></div>' +
            '<div class="ag-body"></div>';
        main.querySelector('.ag-edit').onclick = function () { edit({ agent_id: a.agent_id }); };
        var rb = main.querySelector('.ag-run'); if (rb) rb.onclick = function () { runWatch(a, true); };
        main.querySelector('.ag-del').onclick = function () { C.modal({ title: 'Delete “' + a.name + '”?', html: '<p>Its chat and found pages are removed. Knowledge bases stay.</p>', buttons: [{ label: 'Cancel' }, { label: '<i class="fas fa-trash"></i> Delete', kind: 'danger', click: function () { remove(a.agent_id).then(paint); } }] }); };
        Array.prototype.forEach.call(main.querySelectorAll('.ag-tabs [data-tab]'), function (b) { b.onclick = function () { st.tab = b.getAttribute('data-tab'); paint(); }; });
        if (st.tab === 'inbox') paintInbox(a, main.querySelector('.ag-body')); else paintChat(a, main.querySelector('.ag-body'));
    }

    // ─────────────── chat ───────────────
    function chatOf(id) {
        if (st.chats[id]) return Promise.resolve(st.chats[id]);
        return DB.select('w2_kb_chats', { agent_id: id }, null, { col: 'seq', num: true }).then(function (rows) { st.chats[id] = rows; return rows; });
    }
    function addMsg(a, role, text, sources) {
        var list = st.chats[a.agent_id] || (st.chats[a.agent_id] = []);
        var m = { agent_id: a.agent_id, msg_id: E.uid('m'), seq: String(list.length ? (Number(list[list.length - 1].seq) || 0) + 1 : 1), role: role, text: text, sources_json: sources ? JSON.stringify(sources) : '', at: nowIso() };
        list.push(m);
        return DB.put('w2_kb_chats', { agent_id: a.agent_id, msg_id: m.msg_id }, [m]).then(function () { return m; });
    }
    function msgHtml(m) {
        if (m.role === 'user') return '<div class="msg u"><div class="bub">' + esc(m.text) + '</div></div>';
        var src = {}; try { src = JSON.parse(m.sources_json || '{}') || {}; } catch (e) { /* none */ }
        return '<div class="msg a" data-id="' + esc(m.msg_id) + '"><div class="bub"><div class="md">' + E.md(m.text) + '</div>' + ISK.citesHtml(src.map || {}, src.web || []) +
            '<div class="ai-meta">' + (src.digest ? '<span><i class="fas fa-satellite-dish"></i> watch digest</span>' : '') + (src.model ? '<span>' + esc(src.model) + '</span>' : '') + (src.cost != null ? '<span>$' + Number(src.cost).toFixed(3) + '</span>' : '') + '<span>' + esc(E.relTime(m.at)) + '</span>' +
            '<span class="sp"></span><a href="#" data-m="copy"><i class="fas fa-copy"></i> Copy</a><a href="#" data-m="kb"><i class="fas fa-book-bookmark"></i> Keep</a></div></div></div>';
    }
    function paintChat(a, box) {
        box.innerHTML = '<div class="chat"><div class="msgs"><div class="skel"><i></i><i></i></div></div><div class="compose"><textarea rows="2" placeholder="Ask ' + esc(a.name) + '…  (Enter to send, Shift+Enter for a new line)"></textarea><button class="btn btn-primary send"><i class="fas fa-paper-plane"></i></button></div></div>';
        var msgs = box.querySelector('.msgs'), ta = box.querySelector('textarea');
        chatOf(a.agent_id).then(function (list) {
            var tpl = TEMPLATES.filter(function (t) { return t.name === a.name; })[0];
            var ideas = (tpl && tpl.ask) || ['What is the latest on this?', 'Summarise the key points', 'What should I watch out for?'];
            msgs.innerHTML = list.length ? list.map(msgHtml).join('') : '<div class="chat-hi"><i class="fas ' + esc(a.icon || 'fa-robot') + '" style="color:' + esc(a.color || '#2563eb') + '"></i><b>Ask ' + esc(a.name) + ' anything</b><div class="ideas">' + ideas.map(function (q) { return '<button class="chip ghost" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div></div>';
            if (list.length) { var clr = document.createElement('a'); clr.href = '#'; clr.className = 'clear-chat'; clr.innerHTML = '<i class="fas fa-broom"></i> Clear chat'; clr.onclick = function (e) { e.preventDefault(); DB.put('w2_kb_chats', { agent_id: a.agent_id }, []).then(function () { st.chats[a.agent_id] = []; paintChat(a, box); }); }; msgs.insertBefore(clr, msgs.firstChild); }
            Array.prototype.forEach.call(msgs.querySelectorAll('[data-q]'), function (b) { b.onclick = function () { send(a, b.getAttribute('data-q'), box); }; });
            wireMsgs(a, msgs);
            msgs.scrollTop = msgs.scrollHeight;
        });
        var go = function () { var v = ta.value.trim(); if (v && !st.sending) { ta.value = ''; send(a, v, box); } };
        box.querySelector('.send').onclick = go;
        ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } });
        setTimeout(function () { ta.focus(); }, 30);
    }
    function wireMsgs(a, msgs) {
        C.wireLinks(msgs);
        Array.prototype.forEach.call(msgs.querySelectorAll('.msg.a'), function (el) {
            var m = (st.chats[a.agent_id] || []).filter(function (x) { return x.msg_id === el.getAttribute('data-id'); })[0]; if (!m) return;
            var src = {}; try { src = JSON.parse(m.sources_json || '{}') || {}; } catch (e) { /* none */ }
            ISK.wireCites(el, null, src.map || {}, src.q || '');
            Array.prototype.forEach.call(el.querySelectorAll('[data-m]'), function (b) {
                b.onclick = function (e) {
                    e.preventDefault();
                    if (b.getAttribute('data-m') === 'copy') C.copy(m.text, E.md(m.text));
                    else ISK.pickAndAdd([{ text: (src.q ? '## ' + src.q + '\n\n' : '') + m.text, title: (src.q ? 'Q: ' + src.q : a.name + ' answer').slice(0, 140), kind: 'answer', source: 'Agent ' + a.name }]);
                };
            });
        });
    }
    function send(a, question, box) {
        if (st.sending) return;
        st.sending = true;
        var msgs = box.querySelector('.msgs');
        var hist = (st.chats[a.agent_id] || []).filter(function (m) { var s = {}; try { s = JSON.parse(m.sources_json || '{}'); } catch (e) { /* none */ } return !s.digest; }).slice(-10).map(function (m) { return { role: m.role === 'user' ? 'user' : 'assistant', content: m.text }; });
        addMsg(a, 'user', question).then(function () {
            var hi = msgs.querySelector('.chat-hi'); if (hi) hi.remove();
            msgs.insertAdjacentHTML('beforeend', msgHtml({ role: 'user', text: question }) + '<div class="msg a pending"><div class="bub"><i class="fas fa-circle-notch fa-spin"></i> ' + (kbIds(a).length ? 'Looking in the knowledge bases' + (a.web === 'Y' ? ' and the web' : '') : 'Searching the web') + '… <span class="secs">0 s</span></div></div>');
            msgs.scrollTop = msgs.scrollHeight;
            var t0 = Date.now(), tm = setInterval(function () { var s = msgs.querySelector('.pending .secs'); if (s) s.textContent = Math.round((Date.now() - t0) / 1000) + ' s'; else clearInterval(tm); }, 1000);
            var ids = kbIds(a), cx = { context: [], map: {} };
            var lastQ = hist.filter(function (h) { return h.role === 'user'; }).slice(-1)[0];
            return (ids.length ? ISK.search(ids, question + (lastQ && question.split(/\s+/).length < 6 ? ' ' + lastQ.content : ''), 8).then(function (h) { return h.length ? h : ISK.overview(ids, 6); }) : Promise.resolve([])).then(function (hits) {
                cx = ISK.contextOf(hits);
                if (!hits.length && a.web !== 'Y') throw new Error('Nothing in ' + (ids.length === 1 ? 'its knowledge base' : 'its knowledge bases') + ' matches — add pages, or let the agent search the web (Edit).');
                return C.aiStatus().then(function (s) { if (!s.ok) throw new Error(s.why); });
            }).then(function () {
                return C.ask({
                    query: question, system: 'You are the agent "' + a.name + '".\n' + (a.role || ''), context: cx.context, messages: hist, web: a.web === 'Y', fetch: a.fetch === 'Y',
                    allowedDomains: domains(a), country: a.country || '', maxUses: a.fetch === 'Y' ? 8 : 5, purpose: 'agent', agent: a.agent_id
                });
            }).then(function (d) {
                clearInterval(tm);
                return addMsg(a, 'assistant', d.text || '', { map: cx.map, web: d.sources || [], model: d.model, cost: d.cost, q: question });
            }, function (e) { clearInterval(tm); throw e; });
        }).then(function () {
            st.sending = false; paintChat(a, box);
        }).catch(function (e) {
            st.sending = false;
            var p = msgs.querySelector('.pending'); if (p) p.outerHTML = '<div class="msg a"><div class="bub err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message || String(e)) + '</div></div>';
        });
    }

    // ─────────────── watch ───────────────
    function inboxOf(id) {
        return DB.select('w2_kb_inbox', { agent_id: id }, null, { col: 'found_at', desc: true }).then(function (rows) { st.inbox[id] = rows; return rows; });
    }
    function paintInbox(a, box) {
        box.innerHTML = '<div class="skel"><i></i><i></i></div>';
        inboxOf(a.agent_id).then(function (rows) {
            var newOnes = rows.filter(function (r) { return r.seen !== 'Y'; });
            var next = a.watch_last && Number(a.watch_every) > 0 ? E.toTime(a.watch_last) + Number(a.watch_every) * 60000 : 0;
            box.innerHTML = '<div class="ib-h">' + (a.watch_q ? '<span><i class="fas fa-satellite-dish"></i> “' + esc(a.watch_q) + '” · ' + everyLabel(a.watch_every) + (a.watch_last ? ' · last run ' + esc(E.relTime(a.watch_last)) : ' · not run yet') + (next ? ' · next ' + esc(new Date(Math.max(next, Date.now())).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : '') + '</span>' : '<span class="muted">This agent has no watch search — Edit to add one.</span>') +
                '<span class="sp"></span>' + (newOnes.length ? '<button class="btn sm ib-seen"><i class="fas fa-check-double"></i> Mark all seen</button>' : '') + (rows.length ? '<button class="btn sm ib-kb"><i class="fas fa-book-bookmark"></i> Add ' + (newOnes.length ? 'new ' : 'all ') + 'to knowledge base</button>' : '') + '</div>' +
                (rows.length ? '<div class="ib-list">' + rows.slice(0, 200).map(function (r) {
                    return '<div class="ib' + (r.seen !== 'Y' ? ' new' : '') + '" data-n="' + esc(r.norm) + '"><div class="c-url">' + C.favicon(r.site) + '<span class="dom">' + esc(r.site) + '</span>' + (r.published ? '<span class="date">' + esc(E.relTime(r.published)) + '</span>' : '') + '<span class="date">found ' + esc(E.relTime(r.found_at)) + '</span></div>' +
                        '<a class="c-title" href="#" data-href="' + esc(r.url) + '">' + esc(r.title) + '</a>' + (r.snippet ? '<div class="c-snip">' + esc(r.snippet.slice(0, 300)) + '</div>' : '') +
                        '<div class="c-acts"><a href="#" data-i="kb"><i class="fas fa-book-bookmark"></i> Add to knowledge base</a><a href="#" data-i="seen"><i class="fas fa-check"></i> ' + (r.seen !== 'Y' ? 'Seen' : 'Remove') + '</a></div></div>';
                }).join('') + '</div>' : '<div class="empty"><i class="fas fa-inbox"></i><b>Nothing found yet.</b><div>' + (a.watch_q ? 'Press <b>Run watch now</b>, or wait for the next run.' : '') + '</div></div>');
            C.wireLinks(box);
            var seenB = box.querySelector('.ib-seen'); if (seenB) seenB.onclick = function () { markSeen(a, newOnes).then(function () { paint(); }); };
            var kbB = box.querySelector('.ib-kb'); if (kbB) kbB.onclick = function () { ISK.pickAndAdd((newOnes.length ? newOnes : rows).slice(0, 40).map(itemOf)).then(function (ok) { if (ok) markSeen(a, newOnes).then(function () { paint(); }); }); };
            Array.prototype.forEach.call(box.querySelectorAll('.ib'), function (el) {
                var r = rows.filter(function (x) { return x.norm === el.getAttribute('data-n'); })[0]; if (!r) return;
                Array.prototype.forEach.call(el.querySelectorAll('[data-i]'), function (b) {
                    b.onclick = function (e) {
                        e.preventDefault();
                        if (b.getAttribute('data-i') === 'kb') ISK.pickAndAdd([itemOf(r)]).then(function (ok) { if (ok) markSeen(a, [r]).then(function () { paint(); }); });
                        else if (r.seen !== 'Y') markSeen(a, [r]).then(function () { paint(); });
                        else DB.put('w2_kb_inbox', { agent_id: a.agent_id, norm: r.norm }, []).then(function () { paint(); });
                    };
                });
            });
        });
    }
    function itemOf(r) { return { url: r.url, title: r.title, snippet: r.snippet, kind: r.kind || 'web', published: r.published, source: 'Watch', site: r.site }; }
    function markSeen(a, rows) {
        if (!rows.length) return Promise.resolve();
        var norms = rows.map(function (r) { return r.norm; });
        return DB.put('w2_kb_inbox', { agent_id: a.agent_id, norm: norms }, rows.map(function (r) { return Object.assign({}, r, { seen: 'Y' }); })).then(function () {
            st.newCount[a.agent_id] = Math.max(0, (st.newCount[a.agent_id] || 0) - rows.filter(function (r) { return r.seen !== 'Y'; }).length); badge();
        });
    }
    /** One watch run: search (Bing, Google News, DuckDuckGo, + the search APIs ticked for watches), keep pages never seen. */
    function runWatch(a, manual) {
        if (!a || !a.watch_q || st.running[a.agent_id]) return Promise.resolve();
        st.running[a.agent_id] = true; paint();
        var q = E.parseQuery(a.watch_q), o = { region: a.country || '', time: a.watch_last ? 'w' : '' };
        // free sources always; a search API only when its "Also in agent watches" box is ticked (each run spends one search)
        var keys = ['bing', 'news', 'ddg'], P = window.ISP;
        ISS.SOURCES.forEach(function (s) { if (s.api && P && P.watchOn(s.api)) keys.push(s.key); });
        if (keys.indexOf('serp') < 0 && !(P && P.has('serpapi'))) keys.push('serp');      // the old page-settings SerpApi key, as before
        var found = 0;
        return Promise.all(keys.map(function (k) {
            var s = ISS.sourceByKey(k); if (!s) return null;
            return Promise.resolve().then(function () { return s.run(q, o); }).then(function (items) { return { source: s.label, weight: s.weight, items: items || [] }; }, function () { return null; });
        })).then(function (lists) {
            var merged = E.merge(lists.filter(Boolean), q);
            if (domains(a).length) merged = merged.filter(function (it) { return domains(a).some(function (d) { return it.domain === d || it.domain.slice(-(d.length + 1)) === '.' + d; }); });
            return Promise.all([DB.select('w2_kb_inbox', { agent_id: a.agent_id }, ['norm']), a.watch_kb ? DB.select('w2_kb_docs', { kb_id: a.watch_kb }, ['norm']) : Promise.resolve([])]).then(function (r) {
                var seen = {}; r[0].concat(r[1]).forEach(function (x) { if (x.norm) seen[x.norm] = 1; });
                var fresh = E.newItems(merged, seen).slice(0, 30);
                found = fresh.length;
                if (!fresh.length) return null;
                var rows = fresh.map(function (it) { return { agent_id: a.agent_id, norm: E.normUrl(it.url), url: it.url, title: it.title, site: it.domain, snippet: it.snippet, kind: it.type, published: it.date || '', found_at: nowIso(), seen: 'N' }; });
                return DB.put('w2_kb_inbox', { agent_id: a.agent_id, norm: rows.map(function (x) { return x.norm; }) }, rows).then(function () {
                    st.newCount[a.agent_id] = (st.newCount[a.agent_id] || 0) + rows.length; badge();
                    var jobs = [];
                    if (a.watch_kb && ISK.base(a.watch_kb)) jobs.push(ISK.addItems(a.watch_kb, fresh.slice(0, 10).map(function (it) { return { url: it.url, title: it.title, snippet: it.snippet, kind: it.type, published: it.date, source: 'Watch: ' + a.name, query: a.watch_q, site: it.domain }; })));
                    if (a.watch_digest === 'Y') jobs.push(digest(a, fresh));
                    return Promise.all(jobs.map(function (j) { return j.catch(function (e) { console.warn('[Internet Search] watch step failed:', e.message); }); }));
                });
            });
        }).then(function () {
            a.watch_last = nowIso();
            return save(a);
        }).then(function () {
            delete st.running[a.agent_id];
            if (found || manual) C.toast(a.name + ': ' + (found ? found + ' new page' + (found > 1 ? 's' : '') : 'nothing new'), found ? 'ok' : '');
            if (st.el) paint();
        }, function (e) { delete st.running[a.agent_id]; if (manual) C.toast(a.name + ': ' + e.message, 'err'); if (st.el) paint(); });
    }
    function digest(a, fresh) {
        return C.aiStatus().then(function (s) {
            if (!s.ok) return null;
            var cx = { context: [], map: {} };
            fresh.slice(0, 15).forEach(function (it, i) { var n = 'S' + (i + 1); cx.map[n] = { title: it.title, url: it.url, site: it.domain, heading: '', text: it.snippet }; cx.context.push({ n: n, title: it.title, url: it.url, text: it.title + '\n' + (it.snippet || '') + (it.date ? '\nDate: ' + it.date : '') + '\nSite: ' + it.domain }); });
            return C.ask({ web: false, model: 'fast', purpose: 'watch_digest', agent: a.agent_id, system: 'You are the agent "' + a.name + '".\n' + (a.role || ''), context: cx.context, query: 'New results for the watch search "' + a.watch_q + '". Write a short digest: what is new and why it matters, the most important first, with exact numbers and dates. Cite them as [S1] …' }).then(function (d) {
                return addMsg(a, 'assistant', '**What\'s new** — ' + new Date().toLocaleString() + '\n\n' + (d.text || ''), { map: cx.map, web: [], model: d.model, cost: d.cost, digest: 1, q: a.watch_q });
            });
        });
    }
    /** Every minute while the page is open: one due watch at a time. */
    function startWatches() {
        if (st.timer || !C.hosted()) return;
        var tick = function () {
            load().then(function () {
                if (Object.keys(st.running).length) return;
                var due = st.agents.filter(function (a) { return E.watchDue(a); })[0];
                if (due) return runWatch(due, false);
            }).catch(function () { /* next minute */ });
        };
        st.timer = setInterval(tick, 60000);
        setTimeout(tick, 20000);
    }

    return { edit: edit, mountLauncher: mountLauncher, paint: paint, runWatch: runWatch, startWatches: startWatches, state: st, TEMPLATES: TEMPLATES };
})();
