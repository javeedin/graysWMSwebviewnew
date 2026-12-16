/* ============================================================================
   Inventory › which Oracle Fusion pod the pages talk to.
   The pod follows the instance you logged in with (PROD → efmh, TEST → efmh-test),
   exactly like the WMS. Before this the Onhand page always called TEST and the
   Transactions page always PROD, whatever the login. The host signs every call
   with the integration user of the WMS webservice ARMODULE/fusion — the page
   never sees the password.
   A click on the instance under the user name switches the pod for this window
   (sessionStorage `inv.pod`, also carried as ?pod= in the address of the reload —
   a sessionStorage write just before a reload can be lost); the cache files are
   kept per pod.
   ============================================================================ */
(function () {
    'use strict';

    var HOSTS = { PROD: 'https://efmh.fa.em3.oraclecloud.com', TEST: 'https://efmh-test.fa.em3.oraclecloud.com' };
    var REST = '/fscmRestApi/resources/11.13.18.05';

    function get(store, key) { try { return store.getItem(key) || ''; } catch (e) { return ''; } }
    function norm(p) { p = String(p || '').trim().toUpperCase(); return HOSTS[p] ? p : ''; }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

    /** The instance of the login (PROD when none is known). */
    function login() {
        return norm(get(sessionStorage, 'loggedInInstance')) || norm(get(localStorage, 'instanceName')) ||
               norm(get(localStorage, 'fusionInstance')) || 'PROD';
    }

    /** ?pod=PROD|TEST in the address (set by use()) wins and becomes this window's choice. */
    (function fromUrl() {
        var m = /[?&]pod=([A-Za-z]+)/.exec(location.search), p = m && norm(m[1]);
        if (!p) return;
        try { if (p === login()) sessionStorage.removeItem('inv.pod'); else sessionStorage.setItem('inv.pod', p); } catch (e) {}
    })();

    /** The pod these pages call: the address, else this window's choice, else the login's. */
    function pod() {
        var m = /[?&]pod=([A-Za-z]+)/.exec(location.search);
        return (m && norm(m[1])) || norm(get(sessionStorage, 'inv.pod')) || login();
    }

    function use(p) {
        p = norm(p) || login();
        try { if (p === login()) sessionStorage.removeItem('inv.pod'); else sessionStorage.setItem('inv.pod', p); } catch (e) {}
        var q = location.search.replace(/^\?/, '').split('&').filter(function (kv) { return kv && !/^pod=/.test(kv); });
        q.push('pod=' + p);
        location.href = location.pathname + '?' + q.join('&') + location.hash;
    }

    /** The instance under the user name: the pod, amber when it is not the login's; a click switches. */
    function paint() {
        var el = document.getElementById('displayInstance');
        if (!el) return;
        var p = pod(), other = p === 'PROD' ? 'TEST' : 'PROD', off = p !== login();
        el.innerHTML = '<span class="inv-pod' + (off ? ' off' : '') + '" role="button" tabindex="0" title="Oracle Fusion pod: ' +
            esc(HOSTS[p].replace('https://', '')) + (off ? ' — you logged in to ' + login() : '') + '\nClick to use ' + other + ' in this window">' +
            '<i class="fa-solid fa-cloud"></i> ' + p + (off ? ' · not your login' : '') + '</span>';
        var chip = el.firstChild;
        function go() {
            if (confirm('Use Oracle Fusion ' + other + ' (' + HOSTS[other].replace('https://', '') + ') in this window?')) use(other);
        }
        chip.onclick = go;
        chip.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    }

    /**
     * A Fusion error as HTML for a page: the host's explanation, and for a 401 what to do —
     * try the other pod (the integration user's password is often only valid on one).
     */
    function errorHtml(payload, fallback) {
        payload = payload || {};
        var text = payload.ErrorExplanation || payload.title || payload.detail || fallback || 'Fusion API error';
        var html = '<span>' + esc(text) + '</span>';
        if (String(payload.ErrorCode) === 'HTTP_401') {
            var other = pod() === 'PROD' ? 'TEST' : 'PROD';
            html += '<span class="inv-pod-fix">' +
                '<button type="button" onclick="INV_POD.use(\'' + other + '\')"><i class="fa-solid fa-right-left"></i> Try ' + other + '</button>' +
                '<button type="button" onclick="location.reload()"><i class="fa-solid fa-rotate-right"></i> Try again</button></span>';
        }
        return html;
    }

    var css = document.createElement('style');
    css.textContent =
        '.inv-pod{display:inline-flex;align-items:center;gap:4px;cursor:pointer;padding:0 6px;border-radius:9px;' +
        'background:rgba(255,255,255,.18);font-weight:600;letter-spacing:.02em}' +
        '.inv-pod:hover,.inv-pod:focus{background:rgba(255,255,255,.32);outline:none}' +
        '.inv-pod.off{background:#f59e0b;color:#1f2937}' +
        '.inv-pod-fix{display:flex;gap:8px;justify-content:center;margin-top:10px}' +
        '.inv-pod-fix button{border:1px solid #cbd5e1;background:#fff;color:#1e293b;border-radius:6px;padding:5px 10px;' +
        'font-size:.8rem;cursor:pointer}.inv-pod-fix button:hover{background:#f1f5f9}';
    (document.head || document.documentElement).appendChild(css);

    window.INV_POD = {
        HOSTS: HOSTS,
        pod: pod,
        login: login,
        use: use,
        /** https://<pod host> */
        host: function () { return HOSTS[pod()]; },
        /** https://<pod host>/fscmRestApi/resources/11.13.18.05 */
        rest: function () { return HOSTS[pod()] + REST; },
        /** A cache file name of this pod (PROD_organizations …) so PROD and TEST data never mix. */
        key: function (k) { return pod() + '_' + k; },
        errorHtml: errorHtml,
        paint: paint
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paint);
    else paint();
})();
