/*
 * Internet Search — trading accounts for the Buy & sell planner (window.ISBE), pure: no DOM, no host. Node-tested
 * (internetsearch/tests/is-broker-engine.test.js).
 *   BROKERS          the brokers the planner can connect to, with what each needs and the steps to set it up
 *   normHoldings     a broker's raw holdings answer → [{code, sym, isin, name, qty, t1, avg, ltp, close, value, pnl, exch, bcode}]
 *   normFunds        → {avail, cash, used}       normProfile → {id, name, email}
 *   parseTable       a holdings file (CSV text or rows from Excel) → the holdings, with the columns it recognised
 *   reconcile        a plan's positions against the account's holdings → per stock: same / more / less / missing
 *   adjustTrades     the trades that make the plan's book match the account (the price of shares bought since read from
 *                    the change in the average cost)
 *   kiteBasket       orders → the Kite Publisher basket (the user reviews and places them in Kite itself)
 *   tokenState       a connection's session: on / ending soon / ended
 * Keys, secrets and sessions never reach this file: the host keeps them (Form1_BrokerHandlers.cs).
 */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ISBE = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /*
     * Where the broker sends you back after its login. Nothing has to run there: the sign-in window of this app catches the
     * address before it loads (a GET with ?code=… or a form POST), so any address the broker accepts will do. Each broker gets
     * one it accepts: ICICI documents https://127.0.0.1, FYERS recommends its own hosted page, Angel One refuses IP
     * addresses and http — https://grays-wms.example (a name that never resolves) works for it and the rest.
     */
    var REDIRECT = 'https://grays-wms.example/broker/callback';
    var REDIRECTS = { icici: 'https://127.0.0.1:5089/broker/callback', fyers: 'https://trade.fyers.in/api-login/redirect-uri/index.html' };
    function redirectOf(k) { return REDIRECTS[k] || REDIRECT; }
    var HOUR = 3600000;

    function num(v) {
        if (v == null) return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        var s = String(v).trim();
        if (!s || s === '-' || s === '--') return null;
        var neg = /^\(.*\)$/.test(s);
        s = s.replace(/[()₹,\s]|Rs\.?|INR/gi, '');
        if (!/^[-+]?\d*\.?\d+(e[-+]?\d+)?%?$/i.test(s)) return null;
        var n = parseFloat(s);
        return isFinite(n) ? (neg ? -n : n) : null;
    }
    function pick(o, names) {
        if (!o) return null;
        for (var i = 0; i < names.length; i++) {
            var v = o[names[i]];
            if (v != null && v !== '') return v;
        }
        return null;
    }
    function upper(s) { return String(s == null ? '' : s).trim().toUpperCase(); }

    /** A broker's symbol → the NSE trading symbol: "NSE:SBIN-EQ" → SBIN, "SBIN-EQ" → SBIN, "NSE_EQ|INE…" → null. */
    function cleanCode(s) {
        var c = upper(s).replace(/^(NSE|BSE)\s*[:_ ]\s*/, '');
        if (/\|/.test(c)) return null;
        if (/\s/.test(c)) return null;      // a company name, not a trading symbol
        c = c.replace(/-(EQ|BE|BL|BZ|SM|ST|IL|IV|GB|GS)$/, '');
        return /^[A-Z0-9&][A-Z0-9&\-._]{0,24}$/.test(c) ? c : null;
    }
    /** The Yahoo Finance symbol the planner uses for an NSE code. */
    function yahoo(code) { return code ? code + '.NS' : null; }
    function isIsin(s) { return /^IN[A-Z0-9]{9}\d$/.test(upper(s)); }

    // ─────────────── the brokers ───────────────
    /*
     * how: 'oauth' = sign in on the broker's own page in an app window; the window catches the redirect to 127.0.0.1
     *      (nothing listens there) — the session never passes through the page.
     *      'token' = the broker makes a session on its own site; you paste it once (kept encrypted on this PC).
     *      'file'  = no API for retail customers: download the holdings file and drop it here.
     * steps: {t (text, **bold**), url (opens in your browser), copy: 'redirect'}
     */
    var BROKERS = [
        {
            k: 'zerodha', n: 'Zerodha', api: 'Kite Connect', ab: 'Z', color: '#387ed1', how: 'oauth', live: { rest: true, stream: true, note: 'Live prices need the Kite Connect plan (₹500 a month) — the free Personal plan has none, then Yahoo is used.' }, orders: 'basket',
            portal: 'https://developers.kite.trade/apps', docs: 'https://kite.trade/docs/connect/v3/',
            cost: 'Personal plan free — holdings, positions, funds and orders, all the planner needs. The Connect plan (₹500 a month) adds live market data.',
            life: 'The session ends at 6:00 AM every day — press Sign in once a day.',
            fields: [{ k: 'apiKey', n: 'API key' }, { k: 'apiSecret', n: 'API secret', secret: true }, { k: 'clientId', n: 'Your Zerodha client ID', opt: true, ph: 'e.g. AB1234' }],
            steps: [
                { t: 'Open the **Kite Connect developer site** and sign up / log in (a separate developer login — use your Zerodha client ID).', url: 'https://developers.kite.trade/signup' },
                { t: '**My Apps › Create new app**. Choose the **Personal** plan (free). App name: e.g. *Grays planner*. Zerodha client ID: yours.' },
                { t: '**Redirect URL**: paste this address exactly. Postback URL: leave it empty.', copy: 'redirect' },
                { t: 'Create the app and open it. Copy the **API key** and the **API secret** into the boxes here.' },
                { t: 'Press **Save & sign in**. Kite\'s login opens in a window of this app — log in with your user ID, password and TOTP. The window closes by itself when you are connected.' }
            ],
            note: 'Orders: the planner can send a buy / rebalance list to Kite as a basket — you review and place each order in Kite yourself.'
        },
        {
            k: 'icici', n: 'ICICI Direct', api: 'Breeze API', ab: 'i', color: '#ae282e', how: 'oauth', live: { rest: false, stream: false, note: 'Breeze gives one stock per call — live prices come from Yahoo.' },
            portal: 'https://api.icicidirect.com/apiuser/home', docs: 'https://api.icicidirect.com/breezeapi/documents/index.html',
            cost: 'Free.',
            life: 'The session lasts until midnight (or 24 hours) — sign in once a day.',
            fields: [{ k: 'apiKey', n: 'App key (API key)' }, { k: 'apiSecret', n: 'Secret key', secret: true }, { k: 'clientId', n: 'Your ICICI Direct user ID', opt: true }],
            steps: [
                { t: 'Open the **Breeze API** site and log in with your ICICI Direct user ID and password.', url: 'https://api.icicidirect.com/apiuser/home' },
                { t: '**Register an App**: an app name, and as **Redirect URL** this address (ICICI wants https — nothing has to run there, this app catches it).', copy: 'redirect' },
                { t: 'ICICI also asks for a **static IP**. Give your internet connection\'s public IP. Orders must come from it; the planner only reads your holdings.' },
                { t: '**View Apps**: copy the **App key** and the **Secret key** into the boxes here.' },
                { t: 'Press **Save & sign in**. ICICI\'s login opens in a window of this app — log in (user ID, password, date of birth / OTP). The window closes by itself when you are connected.' }
            ],
            hint: 'If ICICI refuses the reads from this PC, check the static IP of the app matches this PC\'s internet connection.',
            note: 'ICICI names stocks with its own short codes (RELIND for Reliance): the planner matches them to NSE symbols by ISIN.'
        },
        {
            k: 'upstox', n: 'Upstox', api: 'Upstox API', ab: 'U', color: '#5a2d82', how: 'oauth', live: { rest: true, stream: true, note: 'Live prices are free with the Upstox API (quotes and the market-data stream).' },
            portal: 'https://account.upstox.com/developer/apps', docs: 'https://upstox.com/developer/api-documentation/',
            cost: 'Free.',
            life: 'The session ends at 3:30 AM every day — sign in once a day.',
            fields: [{ k: 'apiKey', n: 'API key' }, { k: 'apiSecret', n: 'API secret', secret: true }, { k: 'clientId', n: 'Your Upstox client ID', opt: true }],
            steps: [
                { t: 'Log in to Upstox and open **Developer Apps** (upstox.com › Developer API › Apps).', url: 'https://account.upstox.com/developer/apps' },
                { t: '**New app**: an app name, and as **Redirect URL** this address. Postback URL: leave empty.', copy: 'redirect' },
                { t: 'Accept the terms and create it. Copy the **API key** and the **API secret** into the boxes here.' },
                { t: 'Press **Save & sign in**. Upstox\'s login (mobile, OTP, PIN) opens in a window of this app and closes by itself when you are connected.' }
            ]
        },
        {
            k: 'fyers', n: 'FYERS', api: 'FYERS API v3', ab: 'F', color: '#1b4fd6', how: 'oauth', live: { rest: true, stream: false, note: 'Live prices are free with the FYERS API — quotes every second (no stream here).' },
            portal: 'https://myapi.fyers.in/dashboard', docs: 'https://myapi.fyers.in/docsv3',
            cost: 'Free.',
            life: 'The session ends early every morning — sign in once a day.',
            fields: [{ k: 'apiKey', n: 'App ID', ph: 'e.g. XXXXXXXX-100' }, { k: 'apiSecret', n: 'Secret ID', secret: true }, { k: 'clientId', n: 'Your FYERS client ID', opt: true }],
            steps: [
                { t: 'Log in to the **FYERS API dashboard** and choose **Create App**.', url: 'https://myapi.fyers.in/dashboard' },
                { t: 'App name of your choice, and as **Redirect URL** this address (FYERS\' own landing page — this app catches it before it loads). Tick the permissions Profile, Funds, Holdings and Positions.', copy: 'redirect' },
                { t: 'Copy the **App ID** and the **Secret ID** into the boxes here.' },
                { t: 'Press **Save & sign in**. FYERS\' login opens in a window of this app and closes by itself when you are connected.' }
            ]
        },
        {
            k: 'angel', n: 'Angel One', api: 'SmartAPI', ab: 'A', color: '#f05a28', how: 'oauth', live: { rest: true, stream: true, note: 'Live prices are free with SmartAPI (quotes and SmartStream).' },
            portal: 'https://smartapi.angelbroking.com/create', docs: 'https://smartapi.angelbroking.com/docs',
            cost: 'Free.',
            life: 'The session lasts about a day — sign in once a day.',
            fields: [{ k: 'apiKey', n: 'API key' }, { k: 'clientId', n: 'Your Angel One client code', opt: true }],
            steps: [
                { t: 'Sign up / log in on **SmartAPI** with your Angel One client code.', url: 'https://smartapi.angelbroking.com/signup' },
                { t: '**Create an app** of type *Trading APIs*. As **Redirect URL** paste this address (Angel One wants https and no IP address — nothing has to run there, this app catches it); Postback URL: leave empty.', copy: 'redirect' },
                { t: 'Copy the **API key** into the box here (the secret is not needed).' },
                { t: 'Press **Save & sign in**. Angel One\'s login opens in a window of this app and closes by itself when you are connected.' }
            ]
        },
        {
            k: 'dhan', n: 'Dhan', api: 'DhanHQ API', ab: 'D', color: '#00a86b', how: 'token', live: { rest: true, stream: true, note: 'Live prices need Dhan\'s Data API (a paid add-on) — without it Yahoo is used.' },
            portal: 'https://web.dhan.co', docs: 'https://dhanhq.co/docs/v2/',
            cost: 'Free for holdings, positions, funds and orders.',
            life: 'An access token made on Dhan web lasts 24 hours — paste a new one when it ends.',
            fields: [{ k: 'clientId', n: 'Dhan client ID' }, { k: 'accessToken', n: 'Access token', secret: true, area: true }],
            steps: [
                { t: 'Log in to **web.dhan.co**.', url: 'https://web.dhan.co' },
                { t: 'Open **My Profile › Access DhanHQ APIs** and **Generate access token** (any app name).' },
                { t: 'Copy your **client ID** and the **access token** into the boxes here, and press **Save & test**. The token is kept encrypted on this PC.' }
            ]
        },
        {
            k: 'axis', n: 'Axis Direct', api: 'Holdings file', ab: 'Ax', color: '#97144d', how: 'file',
            cost: 'Free.', life: 'Import a fresh file whenever you want the planner to see your latest holdings.',
            steps: [
                { t: 'Log in at **simplehai.axisdirect.in** and open your **Holdings** (Portfolio).', url: 'https://simplehai.axisdirect.in' },
                { t: 'Use the **Excel** icon above the holdings table (or Reports & Services › Holding Statement › Excel).' },
                { t: 'Drop the file here, or open it in Excel and paste the table. The planner finds the stock, quantity and average price columns by itself.' }
            ],
            note: 'Axis Securities also has a RAPID API for customers — on request (api@axissecurities.in) — not self-service yet, so the file is the way for now.'
        },
        {
            k: 'file', n: 'Any other broker', api: 'Holdings file', ab: '↥', color: '#475569', how: 'file',
            cost: 'Free.', life: 'Import a fresh file whenever you want the planner to see your latest holdings.',
            steps: [
                { t: 'In your broker\'s website or app (Kotak, Groww, HDFC Securities, Motilal Oswal, 5paisa, Paytm Money, SBI Securities …) open **Holdings / Portfolio** and **Download** it as Excel or CSV.' },
                { t: 'Or download your **CDSL / NSDL holding statement** as Excel.' },
                { t: 'Drop the file here, or paste the table. The planner finds the stock (or ISIN), quantity and average price columns by itself; you can correct them.' }
            ]
        }
    ];
    function broker(k) { for (var i = 0; i < BROKERS.length; i++) if (BROKERS[i].k === k) return BROKERS[i]; return null; }

    // ─────────────── raw answers → holdings ───────────────
    function arr(raw) {
        if (Array.isArray(raw)) return raw;
        if (!raw || typeof raw !== 'object') return [];
        var d = raw.data != null ? raw.data : raw.Success != null ? raw.Success : raw.holdings != null ? raw.holdings : raw.result;
        if (Array.isArray(d)) return d;
        if (d && typeof d === 'object') {
            if (Array.isArray(d.holdings)) return d.holdings;
            if (Array.isArray(d.net)) return d.net;
        }
        return [];
    }
    function holding(o) {
        var qty = o.qty || 0, avg = o.avg, ltp = o.ltp;
        o.value = qty * (ltp != null ? ltp : avg != null ? avg : 0);
        if (o.pnl == null && ltp != null && avg != null) o.pnl = qty * (ltp - avg);
        o.sym = yahoo(o.code);
        return o;
    }
    var NORM = {
        zerodha: function (raw) {
            return arr(raw).map(function (h) {
                var q = (num(h.quantity) || 0) + (num(h.t1_quantity) || 0);
                return holding({ code: cleanCode(h.tradingsymbol), bcode: h.tradingsymbol, isin: h.isin || '', name: '', qty: q, t1: num(h.t1_quantity) || 0,
                    avg: num(h.average_price), ltp: num(h.last_price), close: num(h.close_price), pnl: num(h.pnl), dayChg: num(h.day_change), exch: h.exchange || 'NSE' });
            });
        },
        upstox: function (raw) {
            return arr(raw).map(function (h) {
                var q = (num(h.quantity) || 0) + (num(h.t1_quantity) || 0), ts = h.trading_symbol || h.tradingsymbol;
                return holding({ code: cleanCode(ts), bcode: ts, isin: h.isin || '', name: h.company_name || '', qty: q, t1: num(h.t1_quantity) || 0,
                    avg: num(h.average_price), ltp: num(h.last_price), close: num(h.close_price), pnl: num(h.pnl), dayChg: num(h.day_change), exch: h.exchange || 'NSE' });
            });
        },
        /** ICICI: {demat: dematholdings (ISIN + quantity), portfolio: portfolioholdings (average price, market price)} joined by ICICI's stock code. */
        icici: function (raw) {
            var dem = arr(raw && raw.demat), port = arr(raw && raw.portfolio), byCode = {}, out = [];
            port.forEach(function (p) { var c = upper(p.stock_code); if (c && (!p.exchange_code || /NSE|BSE/i.test(p.exchange_code))) byCode[c] = p; });
            dem.forEach(function (d) {
                var c = upper(d.stock_code), p = byCode[c] || {}, q = num(d.quantity);
                if (q == null) q = num(d.demat_total_bulk_quantity);
                delete byCode[c];
                out.push(holding({ code: null, bcode: c, isin: upper(d.stock_ISIN || d.isin), name: '', qty: q || 0, t1: 0, avg: num(p.average_price), ltp: num(p.current_market_price), close: null,
                    pnl: num(p.unrealized_profit), exch: 'NSE', needIsin: true }));
            });
            Object.keys(byCode).forEach(function (c) {
                var p = byCode[c];
                out.push(holding({ code: null, bcode: c, isin: '', name: '', qty: num(p.quantity) || 0, t1: 0, avg: num(p.average_price), ltp: num(p.current_market_price), close: null,
                    pnl: num(p.unrealized_profit), exch: p.exchange_code || 'NSE', needIsin: true }));
            });
            return out;
        },
        /** FYERS lists settled (HLD) and T1 shares as separate rows; remainingQuantity is what is left after today's sales. */
        fyers: function (raw) {
            return arr(raw).map(function (h) {
                var q = num(h.remainingQuantity); if (q == null) q = num(h.quantity);
                return holding({ code: cleanCode(h.symbol), bcode: h.symbol, isin: h.isin || '', name: '', qty: q || 0, t1: String(h.holdingType || '').toUpperCase() === 'T1' ? q || 0 : 0,
                    avg: num(h.costPrice), ltp: num(h.ltp), close: null, pnl: num(h.pl), exch: /^BSE/i.test(h.symbol || '') ? 'BSE' : 'NSE' });
            });
        },
        angel: function (raw) {
            return arr(raw).map(function (h) {
                var q = (num(h.quantity) || 0) + (num(h.t1quantity) || 0), code = cleanCode(h.tradingsymbol);
                return holding({ code: code, bcode: h.tradingsymbol || h.isin, isin: h.isin || '', name: h.symbolname || '', qty: q, t1: num(h.t1quantity) || 0,
                    avg: num(pick(h, ['averageprice', 'average_price'])), ltp: num(h.ltp), close: num(h.close), pnl: num(h.profitandloss), exch: h.exchange || 'NSE', needIsin: !code && !!h.isin });
            });
        },
        dhan: function (raw) {
            return arr(raw).map(function (h) {
                var q = num(h.totalQty); if (q == null) q = (num(h.dpQty) || 0) + (num(h.t1Qty) || 0);
                return holding({ code: cleanCode(h.tradingSymbol), bcode: h.tradingSymbol, isin: h.isin || '', name: '', qty: q || 0, t1: num(h.t1Qty) || 0,
                    avg: num(h.avgCostPrice), ltp: num(pick(h, ['lastTradedPrice', 'ltp'])), close: null, pnl: null, exch: h.exchange || 'NSE' });
            });
        }
    };
    /** Holdings, merged when the same stock appears twice (NSE + BSE lots, T1 rows), zero quantities left out. */
    function normHoldings(k, raw) {
        var f = NORM[k]; if (!f) return [];
        var rows = f(raw), by = {}, out = [];
        rows.forEach(function (h) {
            if (!(h.qty > 0)) return;
            var key = h.isin || h.code || h.bcode;
            var o = by[key];
            if (!o) { by[key] = h; out.push(h); return; }
            var q = o.qty + h.qty;
            if (o.avg != null && h.avg != null) o.avg = (o.avg * o.qty + h.avg * h.qty) / q;
            o.qty = q; o.t1 = (o.t1 || 0) + (h.t1 || 0);
            if (o.ltp == null) o.ltp = h.ltp;
            o.pnl = (o.pnl || 0) + (h.pnl || 0);
            holding(o);
        });
        return out;
    }
    function normFunds(k, raw) {
        var d = raw && (raw.data || raw.Success || raw.fund_limit || raw) || {};
        if (k === 'zerodha') { var e = d.equity || {}; return { avail: num(e.net), cash: num(e.available && (e.available.live_balance != null ? e.available.live_balance : e.available.cash)), used: num(e.utilised && e.utilised.debits) }; }
        if (k === 'upstox') { var u = d.equity || d; return { avail: num(u.available_margin), cash: num(u.available_margin), used: num(u.used_margin) }; }
        if (k === 'icici') return { avail: num(d.unallocated_balance) != null ? (num(d.allocated_equity) || 0) + (num(d.unallocated_balance) || 0) : num(d.allocated_equity), cash: num(d.total_bank_balance), used: num(d.block_by_trade_equity) };
        if (k === 'fyers') {
            var fl = Array.isArray(d) ? d : arr(raw), byT = {};
            (raw && raw.fund_limit || fl).forEach(function (r) { byT[String(r.title || '').toLowerCase()] = num(r.equityAmount); });
            return { avail: byT['available balance'], cash: byT['total balance'], used: byT['utilized amount'] };
        }
        if (k === 'angel') return { avail: num(d.availablecash), cash: num(d.net), used: num(d.utiliseddebits) };
        if (k === 'dhan') return { avail: num(d.availabelBalance != null ? d.availabelBalance : d.availableBalance), cash: num(d.sodLimit), used: num(d.utilizedAmount) };
        return { avail: null, cash: null, used: null };
    }
    function normProfile(k, raw) {
        var d = raw && (raw.data || raw.Success || raw) || {};
        return {
            id: pick(d, ['user_id', 'idirect_userid', 'fy_id', 'clientcode', 'dhanClientId', 'client_id', 'ucc']) || '',
            name: pick(d, ['user_name', 'idirect_user_name', 'name', 'display_name', 'clientName']) || '',
            email: pick(d, ['email', 'email_id', 'email_ID']) || ''
        };
    }

    // ─────────────── a holdings file ───────────────
    var ROLES = {
        code: ['symbol', 'trading symbol', 'tradingsymbol', 'nse symbol', 'nse code', 'scrip', 'scrip code', 'scrip symbol', 'stock symbol', 'instrument', 'ticker', 'script', 'stock code', 'security code'],
        name: ['company name', 'company', 'stock name', 'stock', 'scrip name', 'security name', 'security', 'name', 'instrument name', 'description'],
        isin: ['isin', 'isin code', 'isin no', 'isin number'],
        qty: ['quantity', 'qty', 'total quantity', 'total qty', 'quantity available', 'available qty', 'holding qty', 'holding quantity', 'free qty', 'free quantity', 'net qty', 'current qty', 'balance', 'balance qty', 'shares', 'no of shares', 'no. of shares', 'units', 'holdings'],
        avg: ['average price', 'avg price', 'avg. price', 'average cost', 'avg cost', 'avg. cost', 'avg cost price', 'average cost price', 'avg. cost price', 'buy avg', 'buy average', 'average buy price', 'avg buy price', 'purchase price', 'buy price', 'cost price', 'avg rate', 'average rate', 'acquisition price'],
        ltp: ['ltp', 'last price', 'last traded price', 'current price', 'market price', 'cmp', 'close price', 'closing price', 'prev close', 'previous close', 'rate', 'price']
    };
    function normHead(s) { return String(s == null ? '' : s).toLowerCase().replace(/[\r\n]+/g, ' ').replace(/[^a-z0-9. %]/g, ' ').replace(/\s+/g, ' ').trim(); }
    function roleScore(head, role) {
        var h = normHead(head), list = ROLES[role], best = 0;
        if (!h) return 0;
        for (var i = 0; i < list.length; i++) {
            var w = list[i];
            if (h === w) return 100 - i;
            if (h.indexOf(w) === 0 || h.indexOf(' ' + w) > 0) best = Math.max(best, 60 - i);
        }
        if (role === 'qty' && /(pledge|blocked|t1|sold|collateral|value|amount)/.test(h)) best = Math.min(best, 10);
        if (role === 'avg' && /(value|amount|total|invest)/.test(h)) best = Math.min(best, 10);
        if (role === 'ltp' && /(value|amount|change|%)/.test(h)) best = Math.min(best, 5);
        return best;
    }
    function splitCsv(text) {
        var s = String(text || '').replace(/^﻿/, ''), first = s.split(/\r?\n/).slice(0, 5).join('\n');
        var sep = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
        var rows = [], row = [], cell = '', q = false;
        for (var i = 0; i < s.length; i++) {
            var ch = s[i];
            if (q) {
                if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
                else cell += ch;
            } else if (ch === '"') q = true;
            else if (ch === sep) { row.push(cell); cell = ''; }
            else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
            else cell += ch;
        }
        if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
        return rows;
    }
    /** The header row and the column of each role. map = your own choice {role: column index}. */
    function detect(rows, map) {
        var best = null;
        for (var r = 0; r < Math.min(rows.length, 25); r++) {
            var row = rows[r] || [], cols = {}, used = {}, score = 0, cand = [];
            // every (role, column) pair scored; the best pairs are taken first, so "Scrip Name" goes to the name, not the symbol
            ['isin', 'code', 'name', 'qty', 'avg', 'ltp'].forEach(function (role) { row.forEach(function (h, i) { var sc = roleScore(h, role); if (sc >= 20) cand.push({ role: role, i: i, sc: sc }); }); });
            cand.sort(function (a, b) { return b.sc - a.sc || a.i - b.i; });
            cand.forEach(function (c) { if (cols[c.role] != null || used[c.i]) return; cols[c.role] = c.i; used[c.i] = 1; score += c.sc; });
            if (cols.qty == null || (cols.code == null && cols.isin == null && cols.name == null)) continue;
            if (!best || score > best.score) best = { head: r, cols: cols, score: score };
        }
        if (!best) best = { head: -1, cols: {}, score: 0 };
        if (map) Object.keys(map).forEach(function (k) { if (map[k] == null || map[k] === '' || map[k] < 0) delete best.cols[k]; else best.cols[k] = +map[k]; });
        return best;
    }
    /** text (CSV / TSV / pasted from Excel) or rows (arrays from Excel) → {rows: holdings, head, cols, headers, skipped, warnings}. */
    function parseTable(src, map) {
        var rows = typeof src === 'string' ? splitCsv(src) : (src || []).map(function (r) { return (r || []).map(function (c) { return c == null ? '' : c; }); });
        var d = detect(rows, map), out = [], skipped = 0, warn = [];
        if (d.head < 0) return { rows: [], head: -1, cols: {}, headers: [], skipped: 0, warnings: ['No header with a stock (or ISIN) column and a quantity column was found — pick the columns below.'] };
        var headers = (rows[d.head] || []).map(function (h) { return String(h); }), c = d.cols;
        for (var r = d.head + 1; r < rows.length; r++) {
            var row = rows[r] || [];
            if (!row.some(function (x) { return String(x).trim() !== ''; })) continue;
            var first = String(row[c.code != null ? c.code : c.name != null ? c.name : c.isin] || '').trim();
            if (/^(grand )?total|^sub ?total|^net /i.test(first)) continue;
            var qty = num(row[c.qty]);
            var isin = c.isin != null ? upper(row[c.isin]) : '';
            var code = c.code != null ? cleanCode(row[c.code]) : null;
            var name = c.name != null ? String(row[c.name] || '').trim() : '';
            if (!isIsin(isin)) { if (isIsin(String(row[c.code] || ''))) { isin = upper(row[c.code]); code = null; } else isin = ''; }
            if (!(qty > 0) || (!code && !isin && !name)) { skipped++; continue; }
            out.push(holding({ code: code, bcode: c.code != null ? String(row[c.code]) : name, isin: isin, name: name, qty: qty, t1: 0, avg: c.avg != null ? num(row[c.avg]) : null,
                ltp: c.ltp != null ? num(row[c.ltp]) : null, close: null, pnl: null, exch: 'NSE', needIsin: !code && !!isin, needName: !code && !isin }));
        }
        if (c.avg == null) warn.push('No average price column — the plan will use today\'s price for what you paid.');
        if (!out.length) warn.push('No holdings with a quantity were found under the header row.');
        return { rows: normMerge(out), head: d.head, cols: c, headers: headers, skipped: skipped, warnings: warn };
    }
    function normMerge(rows) { return normHoldings('_', rows); }
    NORM._ = function (rows) { return rows; };

    // ─────────────── the plan against the account ───────────────
    /**
     * pos = the plan's book positions {sym: {qty, avg}}; syms = the plan's stocks (held or in its mix); hold = the account's holdings.
     * → {rows [{sym, code, planQty, planAvg, brkQty, brkAvg, ltp, diff, st}], extra (holdings not in the plan), same, differ, nMissing, nMore, nLess}
     *   st: same | more (the account has more) | less | missing (the plan has it, the account has none) | none (neither has it)
     */
    function reconcile(pos, syms, hold) {
        var by = {};
        (hold || []).forEach(function (h) { if (h.sym) by[h.sym] = h; });
        var list = [];
        (syms || []).forEach(function (s) { if (list.indexOf(s) < 0) list.push(s); });
        Object.keys(pos || {}).forEach(function (s) { if (pos[s] && pos[s].qty > 0 && list.indexOf(s) < 0) list.push(s); });
        var rows = list.map(function (s) {
            var p = (pos || {})[s] || { qty: 0, avg: null }, h = by[s], pq = p.qty || 0, bq = h ? h.qty : 0, diff = bq - pq;
            var st = !pq && !bq ? 'none' : diff === 0 ? 'same' : !bq ? 'missing' : diff > 0 ? 'more' : 'less';
            return { sym: s, code: s.replace(/\.(NS|BO)$/, ''), planQty: pq, planAvg: p.avg != null ? p.avg : null, brkQty: bq, brkAvg: h ? h.avg : null, ltp: h ? h.ltp : null, diff: diff, st: st };
        });
        var extra = (hold || []).filter(function (h) { return !h.sym || list.indexOf(h.sym) < 0; });
        var cnt = function (k) { return rows.filter(function (r) { return r.st === k; }).length; };
        return { rows: rows, extra: extra, same: cnt('same'), differ: rows.filter(function (r) { return r.st === 'more' || r.st === 'less' || r.st === 'missing'; }).length,
            nMissing: cnt('missing'), nMore: cnt('more'), nLess: cnt('less') };
    }
    /**
     * The price of the shares bought since the plan last matched: from the change in the account's average cost,
     * (brkQty × brkAvg − planQty × planAvg) / (brkQty − planQty); kept only when it is within half to twice today's price.
     */
    function impliedPrice(r) {
        if (!(r.diff > 0) || r.brkAvg == null) return null;
        var v = r.planQty > 0 && r.planAvg != null ? (r.brkQty * r.brkAvg - r.planQty * r.planAvg) / r.diff : r.brkAvg;
        if (!(v > 0)) return null;
        var ref = r.ltp != null ? r.ltp : r.brkAvg;
        return v >= ref * 0.5 && v <= ref * 2 ? v : null;
    }
    /**
     * Trades that make the plan's book match the account: BUY the shares the account has more of (at the price read from the
     * average cost, else today's price), SELL the ones it has fewer of (today's price). price(sym) = today's price; o.only = [syms].
     */
    function adjustTrades(rec, day, price, o) {
        o = o || {};
        var tr = [];
        rec.rows.forEach(function (r) {
            if (o.only && o.only.indexOf(r.sym) < 0) return;
            if (r.diff === 0 || r.st === 'none') return;
            var now = price(r.sym), px;
            if (r.diff > 0) { px = o.at === 'today' ? now : (impliedPrice(r) || now || r.brkAvg); }
            else px = now != null ? now : r.ltp;
            if (!(px > 0)) return;
            tr.push({ day: day, side: r.diff > 0 ? 'BUY' : 'SELL', sym: r.sym, qty: Math.abs(r.diff), price: Math.round(px * 100) / 100, why: r.diff > 0 ? 'Matched to the account' : 'Matched to the account (sold)' });
        });
        return tr;
    }

    // ─────────────── orders ───────────────
    /** [{sym|code, side BUY|SELL, qty, price, limit}] → Kite basket items (CNC, NSE; LIMIT at the price, or MARKET). */
    function kiteBasket(orders, o) {
        o = o || {};
        return (orders || []).filter(function (x) { return x.qty > 0; }).map(function (x) {
            var code = x.code || String(x.sym || '').replace(/\.(NS|BO)$/, ''), lim = o.type !== 'MARKET' && x.price > 0;
            var item = { variety: 'regular', tradingsymbol: code, exchange: 'NSE', transaction_type: x.side === 'SELL' ? 'SELL' : 'BUY', order_type: lim ? 'LIMIT' : 'MARKET', quantity: Math.floor(x.qty), product: 'CNC', readonly: false };
            if (lim) item.price = Math.round(x.price * 20) / 20;
            return item;
        });
    }
    function orderText(orders) {
        return (orders || []).filter(function (x) { return x.qty > 0; }).map(function (x) {
            var code = x.code || String(x.sym || '').replace(/\.(NS|BO)$/, '');
            return (x.side === 'SELL' ? 'SELL' : 'BUY') + '\t' + code + '\tNSE\t' + Math.floor(x.qty) + '\t' + (x.price > 0 ? (Math.round(x.price * 20) / 20).toFixed(2) : 'MARKET') + '\tCNC (delivery)';
        }).join('\n');
    }

    // ─────────────── the session ───────────────
    function clock(ms) { var d = new Date(ms); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
    /** a = {how, hasToken, expiresAt (ms)} → {k: on | soon | off | none | file, text} */
    function tokenState(a, now) {
        now = now || Date.now();
        if (!a) return { k: 'none', text: 'Not set up' };
        if (a.how === 'file') return a.lastSync ? { k: 'file', text: 'File imported' } : { k: 'none', text: 'No file imported yet' };
        if (!a.hasToken) return { k: 'off', text: a.how === 'token' ? 'No access token — paste a new one' : 'Not signed in' };
        if (a.expiresAt && a.expiresAt <= now) return { k: 'off', text: 'Session ended — sign in again' };
        if (a.expiresAt && a.expiresAt - now < HOUR) return { k: 'soon', text: 'Connected — ends at ' + clock(a.expiresAt) };
        var d0 = new Date(now), d1 = a.expiresAt ? new Date(a.expiresAt) : null;
        return { k: 'on', text: 'Connected' + (d1 ? ' until ' + clock(a.expiresAt) + (d1.getDate() !== d0.getDate() ? ' tomorrow' : '') : '') };
    }
    function mask(id) { var s = String(id || ''); return s.length <= 4 ? s : s.slice(0, 2) + '••' + s.slice(-2); }

    return {
        REDIRECT: REDIRECT, redirectOf: redirectOf, BROKERS: BROKERS, broker: broker, num: num, cleanCode: cleanCode, yahoo: yahoo, isIsin: isIsin,
        normHoldings: normHoldings, normFunds: normFunds, normProfile: normProfile, splitCsv: splitCsv, detect: detect, parseTable: parseTable, ROLES: ROLES,
        reconcile: reconcile, impliedPrice: impliedPrice, adjustTrades: adjustTrades, kiteBasket: kiteBasket, orderText: orderText, tokenState: tokenState, mask: mask
    };
});
