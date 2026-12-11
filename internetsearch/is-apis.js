/* Internet Search — Search APIs: sign up for Serper.dev, Brave Search API, Tavily or SerpApi, paste the key, test it, use it.
 * Keys are kept by the WMS app (DPAPI, this Windows user) through the host actions webApiStatus / webApiKeySave /
 * webApiKeyDelete / webApiTest / webApiSearch — the page never holds a key, and the host makes every call.
 * window.ISP = { PROVIDERS, ready, refresh, has, isOn, setOn, watchOn, setWatch, pref, setPref, supported, search, open, onChange, legacySerpKey }
 */
(function () {
    'use strict';
    var C = window.ISC, E = window.ISE, esc = E.esc;
    var PREF_KEY = 'is.api.v1';

    var PROVIDERS = [
        {
            id: 'serper', name: 'Serper.dev', icon: 'fa-bolt', color: '#0e7490', tag: 'Google results · the fastest',
            speed: 'about 1 second', free: 'about 2,500 free searches to start',
            adds: 'Google’s own results, news, answer box and knowledge panel — through an API, so it does not break like a scraped page.',
            signup: 'https://serper.dev', keys: 'https://serper.dev',
            steps: ['Sign up on serper.dev (a Google account works)', 'Open <b>API Key</b> in the dashboard and copy it', 'Paste it below and press <b>Save &amp; test</b>'],
            hint: 'Serper key'
        },
        {
            id: 'brave', name: 'Brave Search API', icon: 'fa-shield', color: '#c2410c', tag: 'its own index · news included',
            speed: 'about 1 second', free: 'has a free plan',
            adds: 'An independent web index (not Google or Bing) with news and extra snippets per page — a second opinion on every search.',
            signup: 'https://brave.com/search/api/', keys: 'https://api-dashboard.search.brave.com/',
            steps: ['Sign up and pick a plan (there is a free one)', 'Open <b>API Keys</b>, add a key and copy it', 'Paste it below and press <b>Save &amp; test</b>'],
            hint: 'Brave subscription token'
        },
        {
            id: 'tavily', name: 'Tavily', icon: 'fa-wand-magic-sparkles', color: '#7c3aed', tag: 'built for AI · page text included',
            speed: '1–3 seconds', free: 'about 1,000 free credits a month',
            adds: 'Each result comes with the cleaned text of the page, so the AI answer is faster and better — it reads the pages, not just a line of snippet.',
            signup: 'https://app.tavily.com', keys: 'https://app.tavily.com',
            steps: ['Sign up on app.tavily.com', 'Your key (it starts with <code>tvly-</code>) is on the home page — copy it', 'Paste it below and press <b>Save &amp; test</b>'],
            hint: 'tvly-…', pattern: /^tvly-/i
        },
        {
            id: 'serpapi', name: 'SerpApi', icon: 'fa-g', brand: true, color: '#2563eb', tag: 'Google + news · already supported',
            speed: '2–4 seconds', free: '100 free searches a month',
            adds: 'Google results, top stories and the answer box. IT Jobs uses SerpApi for Google Jobs too.',
            signup: 'https://serpapi.com/users/sign_up', keys: 'https://serpapi.com/manage-api-key',
            steps: ['Sign up on serpapi.com', 'Open <b>Your Account › API Key</b> and copy it', 'Paste it below and press <b>Save &amp; test</b>'],
            hint: 'SerpApi key (64 characters)'
        }
    ];
    function prov(id) { for (var i = 0; i < PROVIDERS.length; i++) if (PROVIDERS[i].id === id) return PROVIDERS[i]; return null; }

    // ─────────────── preferences (this PC, no secrets) ───────────────
    function prefs() { try { return JSON.parse(localStorage.getItem(PREF_KEY) || 'null') || {}; } catch (e) { return {}; } }
    function savePrefs(p) { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) { /* full */ } }
    function pref(id) { var p = prefs()[id] || {}; return { use: p.use !== false, watch: !!p.watch, depth: p.depth === 'advanced' ? 'advanced' : 'basic', topic: p.topic || 'auto' }; }
    function setPref(id, patch) { var all = prefs(); all[id] = Object.assign(pref(id), patch || {}); savePrefs(all); fire(); }

    // ─────────────── status from the host ───────────────
    var ST = { caps: null, providers: {}, loaded: false, err: '' }, readyP = null, listeners = [];
    function onChange(fn) { listeners.push(fn); }
    function fire() { listeners.forEach(function (fn) { try { fn(); } catch (e) { /* a listener */ } }); paintHeaderBtn(); }
    function supported() { return !!(ST.caps && ST.caps.webApi); }
    function refresh() {
        return C.caps().then(function (caps) {
            ST.caps = caps || {};
            if (!ST.caps.webApi) { ST.providers = {}; ST.loaded = true; return ST; }
            return C.host({ action: 'webApiStatus' }, 15000).then(function (d) {
                ST.providers = (d && d.providers) || {}; ST.loaded = true; ST.err = d && d.ok === false ? d.error || '' : '';
                return ST;
            }, function (e) { ST.loaded = true; ST.err = e.message || String(e); return ST; });
        }).then(function (s) { fire(); return s; });
    }
    function ready() { if (!readyP) readyP = refresh(); return readyP; }
    function has(id) { var p = ST.providers[id]; return !!(p && p.hasKey); }
    function isOn(id) { return pref(id).use; }
    function setOn(id, on) { setPref(id, { use: !!on }); }
    function watchOn(id) { return has(id) && pref(id).watch; }
    function setWatch(id, on) { setPref(id, { watch: !!on }); }
    function connectedCount() { return PROVIDERS.filter(function (p) { return has(p.id); }).length; }

    /** The SerpApi key the older Setup &amp; Keys page kept in this page's localStorage (not encrypted). */
    function legacySerpKey() { try { var s = JSON.parse(localStorage.getItem('is_settings_v1') || 'null'); return (s && s.keys && s.keys.serpapi) || ''; } catch (e) { return ''; } }
    function dropLegacySerpKey() {
        try {
            var s = JSON.parse(localStorage.getItem('is_settings_v1') || 'null');
            if (s && s.keys) { s.keys.serpapi = ''; if (s.enabled) s.enabled.serpapi = false; localStorage.setItem('is_settings_v1', JSON.stringify(s)); }
        } catch (e) { /* nothing kept */ }
    }

    /** One search through a provider (the host adds the key). → {items, quick, kg, related, ms} */
    function search(id, query, o) {
        o = o || {};
        var p = pref(id);
        var topic = id === 'tavily' && p.topic !== 'auto' ? p.topic : (id === 'tavily' && o.kind === 'news' ? 'news' : undefined);
        return C.host({
            action: 'webApiSearch', provider: id, query: query, kind: o.kind || 'web', country: o.country || '', time: o.time || '', num: o.num || 10,
            depth: id === 'tavily' ? p.depth : undefined, topic: topic
        }, 25000).then(function (d) {
            if (!d || d.ok === false) {
                var msg = (d && d.error) || 'No answer';
                if (ST.providers[id]) { ST.providers[id].lastError = msg; }
                throw new Error(msg);
            }
            if (ST.providers[id]) { ST.providers[id].month = (ST.providers[id].month || 0) + 1; ST.providers[id].lastError = ''; }
            return d;
        });
    }

    // ─────────────── header button ───────────────
    function paintHeaderBtn() {
        var b = document.getElementById('is-apis-btn'); if (!b) return;
        var n = connectedCount();
        b.innerHTML = '<i class="fas fa-plug-circle-bolt"></i> Search APIs' + (n ? ' <span class="api-n">' + n + '</span>' : ' <span class="api-n add">+</span>');
        b.title = n ? n + ' search API' + (n > 1 ? 's' : '') + ' connected — faster, more reliable results' : 'Connect Serper, Brave, Tavily or SerpApi for faster, more reliable results';
    }

    // ─────────────── the dialog ───────────────
    var dlg = null;
    function open(focusId) {
        if (dlg) { dlg.close(); }
        dlg = C.modal({
            title: 'Search APIs — faster, more reliable search', wide: true,
            html: '<div class="api-dlg"><div class="api-intro">The free sources (Bing and DuckDuckGo pages, Google News, Wikipedia) need no sign-up, but they are unofficial and can stop working without notice. A search API is the reliable route — and faster. Sign up for one or more below; each has a free tier.</div>' +
                '<div class="api-env"></div><div class="api-grid"></div>' +
                '<div class="api-notes"><div><i class="fas fa-lock"></i> Keys are kept by the WMS app, encrypted for this Windows user on this PC (DPAPI). This page never sees a key after you save it; the app adds it to each search.</div>' +
                '<div><i class="fas fa-circle-info"></i> Free tiers and prices are as last known — check each site before you rely on them.</div>' +
                '<div><i class="fas fa-ban"></i> Not an option: Microsoft retired the official Bing Search API in August 2025.</div></div></div>',
            buttons: [{ label: 'Close' }],
            onClose: function () { dlg = null; },
            onOpen: function (el) {
                paintDialog(el);
                refresh().then(function () { if (dlg && dlg.el === el) paintDialog(el, focusId); });
            }
        });
        return dlg;
    }

    function stateOf(id) {
        var p = ST.providers[id] || {};
        if (p.unreadable) return { cls: 'warn', text: 'Key unreadable on this Windows user — save it again' };
        if (p.hasKey) return { cls: 'ok', text: 'Connected · key …' + (p.tail || '') };
        if (id === 'serpapi' && legacySerpKey()) return { cls: 'warn', text: 'Key in old page settings (not encrypted)' };
        return { cls: 'off', text: 'Not connected' };
    }

    function paintDialog(el, focusId) {
        var env = el.querySelector('.api-env');
        if (!C.hosted()) env.innerHTML = '<div class="api-warn"><i class="fas fa-triangle-exclamation"></i> Open Internet Search inside the WMS app to save keys. You can still sign up from here.</div>';
        else if (ST.loaded && !supported()) env.innerHTML = '<div class="api-warn"><i class="fas fa-triangle-exclamation"></i> Saving keys needs the latest WMS app (this one is older). Sign up now, update the app, then paste the key here.</div>';
        else if (ST.err) env.innerHTML = '<div class="api-warn"><i class="fas fa-triangle-exclamation"></i> ' + esc(ST.err) + '</div>';
        else env.innerHTML = '';
        var canSave = C.hosted() && supported();
        el.querySelector('.api-grid').innerHTML = PROVIDERS.map(function (p) {
            var s = ST.providers[p.id] || {}, st = stateOf(p.id), pr = pref(p.id), connected = !!s.hasKey;
            var legacy = p.id === 'serpapi' && !connected && legacySerpKey();
            return '<div class="api-card' + (connected ? ' on' : '') + '" data-p="' + p.id + '" style="--api:' + p.color + '">' +
                '<div class="api-h"><span class="api-ic"><i class="' + (p.brand ? 'fab ' : 'fas ') + p.icon + '"></i></span><div><b>' + esc(p.name) + '</b><small>' + esc(p.tag) + '</small></div>' +
                '<span class="api-st ' + st.cls + '">' + (st.cls === 'ok' ? '<i class="fas fa-circle-check"></i> ' : '') + esc(st.text) + '</span></div>' +
                '<div class="api-facts"><span><i class="fas fa-gauge-high"></i> ' + esc(p.speed) + '</span><span><i class="fas fa-gift"></i> ' + esc(p.free) + '</span>' +
                (connected ? '<span><i class="fas fa-chart-simple"></i> ' + (s.month || 0) + ' search' + ((s.month || 0) === 1 ? '' : 'es') + ' this month on this PC</span>' : '') + '</div>' +
                '<div class="api-adds">' + esc(p.adds) + '</div>' +
                (connected ? '' : '<ol class="api-steps">' + p.steps.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>') +
                '<div class="api-links"><button class="btn sm' + (connected ? '' : ' btn-primary') + '" data-a="signup"><i class="fas fa-user-plus"></i> ' + (connected ? 'Open ' + esc(p.name) : 'Sign up') + ' <i class="fas fa-arrow-up-right-from-square"></i></button>' +
                (p.keys !== p.signup ? '<button class="btn sm" data-a="keys"><i class="fas fa-key"></i> My keys page <i class="fas fa-arrow-up-right-from-square"></i></button>' : '') + '</div>' +
                (legacy && canSave ? '<div class="api-legacy"><i class="fas fa-triangle-exclamation"></i> A SerpApi key (…' + esc(legacySerpKey().slice(-4)) + ') is kept in this page’s old settings, not encrypted.' +
                    '<label><input type="checkbox" class="api-drop" checked> remove that copy (IT Jobs’ Google Jobs will then need the key again)</label>' +
                    '<button class="btn sm btn-primary" data-a="move"><i class="fas fa-lock"></i> Move it into the app’s vault</button></div>' : '') +
                '<div class="api-key">' + (connected ? '<button class="btn sm" data-a="test"><i class="fas fa-vial"></i> Test</button><button class="btn sm" data-a="replace"><i class="fas fa-rotate"></i> Replace key</button><button class="btn sm danger" data-a="del"><i class="fas fa-trash"></i> Remove</button>' :
                    '<div class="api-in"><input type="password" autocomplete="off" spellcheck="false" placeholder="Paste your ' + esc(p.hint) + '"' + (canSave ? '' : ' disabled') + '><button class="eye" title="Show / hide" tabindex="-1"><i class="fas fa-eye"></i></button></div>' +
                    '<button class="btn sm btn-primary" data-a="save"' + (canSave ? '' : ' disabled') + '><i class="fas fa-floppy-disk"></i> Save &amp; test</button>') + '</div>' +
                (connected ? '<div class="api-opts"><label class="sw"><input type="checkbox" data-o="use"' + (pr.use ? ' checked' : '') + '> Use on every search</label>' +
                    '<label class="sw" title="Each run of an agent’s watch spends one search"><input type="checkbox" data-o="watch"' + (pr.watch ? ' checked' : '') + '> Also in agent watches</label>' +
                    (p.id === 'tavily' ? '<label>Depth <select data-o="depth"><option value="basic"' + (pr.depth === 'basic' ? ' selected' : '') + '>Basic · 1 credit</option><option value="advanced"' + (pr.depth === 'advanced' ? ' selected' : '') + '>Advanced · 2 credits</option></select></label>' +
                        '<label>Topic <select data-o="topic">' + [['auto', 'Automatic'], ['general', 'General'], ['news', 'News'], ['finance', 'Finance']].map(function (t) { return '<option value="' + t[0] + '"' + (pr.topic === t[0] ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select></label>' : '') + '</div>' : '') +
                '<div class="api-msg">' + (s.lastError ? '<span class="err"><i class="fas fa-circle-xmark"></i> Last search: ' + esc(s.lastError) + '</span>' : '') + '</div>' +
                '</div>';
        }).join('');
        Array.prototype.forEach.call(el.querySelectorAll('.api-card'), function (card) { wireCard(el, card); });
        if (focusId) { var f = el.querySelector('.api-card[data-p="' + focusId + '"]'); if (f) { f.scrollIntoView({ block: 'nearest' }); f.classList.add('flash'); var inp = f.querySelector('.api-in input'); if (inp && !inp.disabled) inp.focus(); } }
    }

    function wireCard(el, card) {
        var id = card.getAttribute('data-p'), p = prov(id), msg = card.querySelector('.api-msg');
        function say(html, cls) { msg.innerHTML = '<span class="' + (cls || '') + '">' + html + '</span>'; }
        function busy(btn, on) { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.html = btn.innerHTML; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ' + btn.textContent.trim(); } else if (btn.dataset.html) btn.innerHTML = btn.dataset.html; }
        var input = card.querySelector('.api-in input');
        var eye = card.querySelector('.eye');
        if (eye) eye.onclick = function (e) { e.preventDefault(); input.type = input.type === 'password' ? 'text' : 'password'; };
        if (input) input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); card.querySelector('[data-a="save"]').click(); } });
        function saveKey(key, btn, force, after) {
            key = String(key || '').trim();
            if (!key) { say('Paste the key first.', 'err'); return; }
            if (p.pattern && !p.pattern.test(key) && !force && !confirm(p.name + ' keys usually start with “tvly-”. Save this one anyway?')) return;
            busy(btn, true); say('<i class="fas fa-spinner fa-spin"></i> Trying the key with one small search…');
            C.host({ action: 'webApiKeySave', provider: id, key: key, force: !!force }, 30000).then(function (d) {
                busy(btn, false);
                if (!d || d.ok === false) {
                    if (d && d.refused) {
                        say('<i class="fas fa-circle-xmark"></i> ' + esc(d.error) + ' Not saved. <a href="#" class="api-force">Save it anyway</a>', 'err');
                        var fl = msg.querySelector('.api-force'); if (fl) fl.onclick = function (e) { e.preventDefault(); saveKey(key, btn, true, after); };
                    } else say('<i class="fas fa-circle-xmark"></i> ' + esc((d && d.error) || 'Not saved.'), 'err');
                    return;
                }
                if (input) input.value = '';
                if (after) after();
                var t = d.test;
                C.toast(p.name + ' connected' + (t && t.ok ? ' — ' + t.items + ' results in ' + (t.ms / 1000).toFixed(1) + ' s' : ''), t && !t.ok ? 'err' : 'ok');
                refresh().then(function () {
                    if (!dlg || dlg.el !== el) return;
                    paintDialog(el);
                    var c2 = el.querySelector('.api-card[data-p="' + id + '"] .api-msg');
                    if (c2) c2.innerHTML = t && !t.ok ? '<span class="warn"><i class="fas fa-triangle-exclamation"></i> Saved, but the test search failed: ' + esc(t.error || '') + '</span>'
                        : t ? '<span class="ok"><i class="fas fa-circle-check"></i> Saved and tested: ' + t.items + ' results in ' + (t.ms / 1000).toFixed(1) + ' s. It is used on your next search.</span>'
                        : '<span class="ok"><i class="fas fa-circle-check"></i> Saved (not tested).</span>';
                });
            }, function (e) { busy(btn, false); say('<i class="fas fa-circle-xmark"></i> ' + esc(e.message || String(e)), 'err'); });
        }
        Array.prototype.forEach.call(card.querySelectorAll('[data-a]'), function (b) {
            b.onclick = function (e) {
                e.preventDefault();
                var a = b.getAttribute('data-a');
                if (a === 'signup') C.open(p.signup);
                else if (a === 'keys') C.open(p.keys);
                else if (a === 'save') saveKey(input && input.value, b, false);
                else if (a === 'move') { var drop = card.querySelector('.api-drop'); saveKey(legacySerpKey(), b, false, function () { if (drop && drop.checked) dropLegacySerpKey(); }); }
                else if (a === 'replace') {
                    var keys = card.querySelector('.api-key');
                    keys.innerHTML = '<div class="api-in"><input type="password" autocomplete="off" spellcheck="false" placeholder="Paste the new ' + esc(p.hint) + '"><button class="eye" tabindex="-1"><i class="fas fa-eye"></i></button></div><button class="btn sm btn-primary" data-r="save"><i class="fas fa-floppy-disk"></i> Save &amp; test</button><button class="btn sm" data-r="cancel">Cancel</button>';
                    var inp = keys.querySelector('input'); inp.focus();
                    keys.querySelector('.eye').onclick = function (ev) { ev.preventDefault(); inp.type = inp.type === 'password' ? 'text' : 'password'; };
                    keys.querySelector('[data-r="save"]').onclick = function () { saveKey(inp.value, this, false); };
                    inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') keys.querySelector('[data-r="save"]').click(); });
                    keys.querySelector('[data-r="cancel"]').onclick = function () { paintDialog(el); };
                }
                else if (a === 'test') {
                    busy(b, true); say('<i class="fas fa-spinner fa-spin"></i> Searching “stock market today”…');
                    C.host({ action: 'webApiTest', provider: id }, 30000).then(function (d) {
                        busy(b, false);
                        if (!d || d.ok === false) { say('<i class="fas fa-circle-xmark"></i> ' + esc((d && d.error) || 'The test failed.'), 'err'); return; }
                        if (ST.providers[id]) ST.providers[id].month = (ST.providers[id].month || 0) + 1;
                        var top = (d.items || [])[0];
                        say('<i class="fas fa-circle-check"></i> Works — ' + (d.items || []).length + ' results in ' + (d.ms / 1000).toFixed(1) + ' s' + (top ? ' · first: ' + esc(top.title || top.url) : '') + (d.credits != null ? ' · ' + d.credits + ' credit(s)' : ''), 'ok');
                    }, function (er) { busy(b, false); say('<i class="fas fa-circle-xmark"></i> ' + esc(er.message || String(er)), 'err'); });
                }
                else if (a === 'del') {
                    if (!confirm('Remove the ' + p.name + ' key from this PC? Searches stop using ' + p.name + ' until you add a key again.')) return;
                    C.host({ action: 'webApiKeyDelete', provider: id }, 15000).then(function () { C.toast(p.name + ' key removed'); return refresh(); }).then(function () { if (dlg && dlg.el === el) paintDialog(el); });
                }
            };
        });
        Array.prototype.forEach.call(card.querySelectorAll('[data-o]'), function (x) {
            x.onchange = function () {
                var o = x.getAttribute('data-o'), patch = {};
                patch[o] = x.type === 'checkbox' ? x.checked : x.value;
                setPref(id, patch);
            };
        });
    }

    /** A compact strip for the launcher: one pill per provider (✓ connected · + not), Manage. */
    function strip() {
        var n = connectedCount();
        if (!C.hosted() && !n) return '';
        return '<div class="api-strip' + (n ? '' : ' none') + '">' +
            (n ? '<span class="lbl">Search APIs</span>' : '<span class="api-pitch"><i class="fas fa-plug-circle-bolt"></i> <b>Faster, more reliable search:</b> connect a search API — each has a free tier.</span>') +
            PROVIDERS.map(function (p) {
                var on = has(p.id);
                return '<button class="chip' + (on ? ' api-on' : ' ghost') + '" data-api="' + p.id + '" title="' + esc(on ? p.name + ' connected — ' + p.tag : 'Sign up for ' + p.name + ' (' + p.free + ')') + '">' +
                    (on ? '<i class="fas fa-circle-check"></i> ' : '<i class="fas fa-plus"></i> ') + esc(p.name) + '</button>';
            }).join('') + '<button class="chip ghost" data-api="">' + (n ? 'Manage' : 'Compare') + ' <i class="fas fa-chevron-right"></i></button></div>';
    }
    function wireStrip(box) {
        Array.prototype.forEach.call(box.querySelectorAll('[data-api]'), function (b) { b.onclick = function () { open(b.getAttribute('data-api') || null); }; });
    }

    window.ISP = {
        PROVIDERS: PROVIDERS, prov: prov, ready: ready, refresh: refresh, has: has, isOn: isOn, setOn: setOn, watchOn: watchOn, setWatch: setWatch,
        pref: pref, setPref: setPref, supported: supported, search: search, open: open, onChange: onChange, strip: strip, wireStrip: wireStrip,
        connectedCount: connectedCount, legacySerpKey: legacySerpKey, state: function () { return ST; }, paintHeaderBtn: paintHeaderBtn
    };
})();
