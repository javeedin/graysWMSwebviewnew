/*
 * Internet Search — sector engine (no DOM, no host): runs in the page (window.ISXE) and in node (tests).
 * Sector rotation for the Indian market from daily closes:
 *   - the sector list (NSE sector indices with Yahoo symbols, thematic baskets of leading stocks, news queries,
 *     macro drivers, catalysts and risks);
 *   - daily series kept as IST trading days, merged, aligned on the Nifty 50 calendar, equal-weight basket indices;
 *   - per sector: returns 1D…1Y, strength vs Nifty, 20/50/150/200-day averages, RSI, 52-week range, volatility,
 *     Bollinger squeeze, trend stage (basing / advancing / topping / declining), breadth of its stocks;
 *   - a relative rotation graph (RS-Ratio / RS-Momentum, weekly or daily) with Leading / Weakening / Lagging / Improving;
 *   - a 0–100 growth score from six factors, each with its reason in words;
 *   - buy triggers with their levels (what has to happen for an opportunity) and their status now;
 *   - sector alerts (fire once per change), driver correlations, and a walk-forward check of how often a score
 *     like today's beat Nifty over the next month in the past two years.
 * Information, not investment advice: every rule is plain price maths and says so in its text.
 */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ISXE = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var DAY = 86400000, IST = 19800000;
    var BENCH = { s: '^NSEI', n: 'Nifty 50' };

    // ─────────────── the sectors ───────────────
    function b(list) { return list.map(function (x) { var p = x.split('|'); return { s: p[0] + (p[0].indexOf('.') < 0 && p[0].charAt(0) !== '^' ? '.NS' : ''), n: p[1] || p[0] }; }); }
    var DRIVERS = [
        { s: 'INR=X', n: 'USD/INR', unit: '' },
        { s: 'BZ=F', n: 'Brent crude', unit: '$' },
        { s: 'HG=F', n: 'Copper', unit: '$' },
        { s: 'GC=F', n: 'Gold', unit: '$' },
        { s: '^TNX', n: 'US 10-year yield', unit: '%' },
        { s: '^IXIC', n: 'Nasdaq', unit: '' },
        { s: '^HSI', n: 'Hang Seng (China)', unit: '' },
        { s: '^INDIAVIX', n: 'India VIX', unit: '' }
    ];
    // rel: +1 = the driver rising helps the sector, −1 = it hurts, 0 = mixed
    var SECTORS = [
        { k: 'bank', n: 'Bank', short: 'Bank', g: 'sector', idx: ['^NSEBANK'], q: 'Bank Nifty banking stocks',
            basket: b(['HDFCBANK|HDFC Bank', 'ICICIBANK|ICICI Bank', 'SBIN|State Bank of India', 'KOTAKBANK|Kotak Mahindra Bank', 'AXISBANK|Axis Bank', 'BANKBARODA|Bank of Baroda']),
            drivers: [{ s: '^INDIAVIX', rel: -1, why: 'calmer markets bring foreign money back to banks' }, { s: '^TNX', rel: -1, why: 'lower US yields help foreign inflows' }],
            catalysts: ['RBI rate cuts or easier liquidity', 'Credit growth running ahead of deposit growth', 'Falling slippages and stable margins in results', 'Foreign investors buying again'],
            risks: ['Margins squeezed after rate cuts', 'Rising bad loans in unsecured credit', 'Deposit war lifting funding costs'] },
        { k: 'psubank', n: 'PSU Bank', short: 'PSU Bk', g: 'sector', idx: ['^CNXPSUBANK'], q: 'PSU bank stocks Nifty PSU Bank',
            basket: b(['SBIN|State Bank of India', 'BANKBARODA|Bank of Baroda', 'PNB|Punjab National Bank', 'CANBK|Canara Bank', 'UNIONBANK|Union Bank of India', 'INDIANB|Indian Bank']),
            drivers: [{ s: '^INDIAVIX', rel: -1, why: 'risk appetite lifts high-beta PSU banks' }],
            catalysts: ['Strong credit growth', 'Better asset quality and write-backs', 'Government divestment or merger news', 'Higher dividends'],
            risks: ['Government stake sales (supply)', 'Treasury losses when bond yields rise', 'Asset-quality slips'] },
        { k: 'fin', n: 'Financial services', short: 'Fin', g: 'sector', idx: ['NIFTY_FIN_SERVICE.NS'], q: 'NBFC insurance financial services stocks India',
            basket: b(['BAJFINANCE|Bajaj Finance', 'BAJAJFINSV|Bajaj Finserv', 'HDFCLIFE|HDFC Life', 'SBILIFE|SBI Life', 'SHRIRAMFIN|Shriram Finance', 'CHOLAFIN|Cholamandalam Finance', 'ICICIGI|ICICI Lombard']),
            drivers: [{ s: '^TNX', rel: -1, why: 'falling yields lower NBFC funding costs' }, { s: '^INDIAVIX', rel: -1, why: 'calm markets favour lenders' }],
            catalysts: ['Rate cuts lowering funding costs', 'RBI easing risk weights on loans', 'Insurance premium growth', 'Rising credit demand'],
            risks: ['RBI tightening on unsecured lending', 'Credit-cost spikes', 'Regulatory changes for insurers'] },
        { k: 'it', n: 'IT', short: 'IT', g: 'sector', idx: ['^CNXIT'], q: 'Nifty IT stocks TCS Infosys outlook',
            basket: b(['TCS|TCS', 'INFY|Infosys', 'HCLTECH|HCL Technologies', 'WIPRO|Wipro', 'TECHM|Tech Mahindra', 'LTIM|LTIMindtree', 'PERSISTENT|Persistent Systems', 'COFORGE|Coforge']),
            drivers: [{ s: 'INR=X', rel: 1, why: 'a weaker rupee lifts dollar earnings' }, { s: '^IXIC', rel: 1, why: 'US tech spending drives orders' }],
            catalysts: ['Rupee weakening against the dollar', 'US tech spending and a rising Nasdaq', 'Large deal wins and better guidance in results', 'Fed rate cuts reviving US discretionary spend'],
            risks: ['US slowdown and delayed projects', 'AI replacing traditional services work', 'Visa and tariff rules', 'A stronger rupee'] },
        { k: 'auto', n: 'Auto', short: 'Auto', g: 'sector', idx: ['^CNXAUTO'], q: 'auto stocks monthly sales India Nifty Auto',
            basket: b(['M&M|Mahindra & Mahindra', 'MARUTI|Maruti Suzuki', 'BAJAJ-AUTO|Bajaj Auto', 'EICHERMOT|Eicher Motors', 'HEROMOTOCO|Hero MotoCorp', 'TVSMOTOR|TVS Motor', 'ASHOKLEY|Ashok Leyland', 'BOSCHLTD|Bosch']),
            drivers: [{ s: 'BZ=F', rel: -1, why: 'cheaper fuel and inputs help demand and margins' }],
            catalysts: ['Strong monthly sales numbers (1st of each month)', 'Rate cuts making car and bike loans cheaper', 'Good monsoon and rural demand', 'Falling steel and fuel prices', 'Tax cuts on vehicles'],
            risks: ['Weak rural demand', 'Rising commodity costs', 'EV disruption for laggards', 'Export markets slowing'] },
        { k: 'pharma', n: 'Pharma', short: 'Pharma', g: 'sector', idx: ['^CNXPHARMA'], q: 'pharma stocks India USFDA Nifty Pharma',
            basket: b(['SUNPHARMA|Sun Pharma', 'CIPLA|Cipla', 'DRREDDY|Dr Reddy\'s', 'DIVISLAB|Divi\'s Labs', 'LUPIN|Lupin', 'AUROPHARMA|Aurobindo Pharma', 'TORNTPHARM|Torrent Pharma', 'ZYDUSLIFE|Zydus Lifesciences']),
            drivers: [{ s: 'INR=X', rel: 1, why: 'a weaker rupee lifts export earnings' }, { s: '^INDIAVIX', rel: 1, why: 'pharma is a defensive haven when fear rises' }],
            catalysts: ['USFDA approvals and clean plant inspections', 'Stable US generic prices', 'A weaker rupee', 'Big launches and specialty drugs'],
            risks: ['USFDA warning letters', 'US tariffs on pharma imports', 'Price controls'] },
        { k: 'fmcg', n: 'FMCG', short: 'FMCG', g: 'sector', idx: ['^CNXFMCG'], q: 'FMCG stocks rural demand India',
            basket: b(['HINDUNILVR|Hindustan Unilever', 'ITC|ITC', 'NESTLEIND|Nestle India', 'BRITANNIA|Britannia', 'TATACONSUM|Tata Consumer', 'DABUR|Dabur', 'GODREJCP|Godrej Consumer', 'MARICO|Marico']),
            drivers: [{ s: 'BZ=F', rel: -1, why: 'crude-linked packaging and inputs get cheaper' }, { s: '^INDIAVIX', rel: 1, why: 'a defensive sector when fear rises' }],
            catalysts: ['Rural demand recovery and a good monsoon', 'Falling input costs (crude, palm oil)', 'Volume growth in results', 'Tax relief raising disposable income'],
            risks: ['Food inflation hurting volumes', 'Competition from new brands and quick commerce', 'Rich valuations'] },
        { k: 'metal', n: 'Metal', short: 'Metal', g: 'sector', idx: ['^CNXMETAL'], q: 'metal stocks steel aluminium prices India',
            basket: b(['TATASTEEL|Tata Steel', 'JSWSTEEL|JSW Steel', 'HINDALCO|Hindalco', 'VEDL|Vedanta', 'JINDALSTEL|Jindal Steel', 'SAIL|SAIL', 'NMDC|NMDC', 'NATIONALUM|NALCO']),
            drivers: [{ s: 'HG=F', rel: 1, why: 'copper tracks global metal demand' }, { s: '^HSI', rel: 1, why: 'China drives world metal prices' }],
            catalysts: ['China stimulus and rising LME prices', 'Safeguard duties on cheap imports', 'Global growth picking up', 'A weaker dollar'],
            risks: ['China dumping surplus steel', 'Global slowdown', 'Higher coking-coal costs'] },
        { k: 'realty', n: 'Realty', short: 'Realty', g: 'sector', idx: ['^CNXREALTY'], q: 'real estate stocks housing sales India',
            basket: b(['DLF|DLF', 'GODREJPROP|Godrej Properties', 'OBEROIRLTY|Oberoi Realty', 'PRESTIGE|Prestige Estates', 'PHOENIXLTD|Phoenix Mills', 'BRIGADE|Brigade Enterprises']),
            drivers: [{ s: '^TNX', rel: -1, why: 'lower rates make home loans cheaper' }],
            catalysts: ['Rate cuts and cheaper home loans', 'Strong pre-sales and new launches', 'Falling unsold inventory'],
            risks: ['Rate hikes', 'Slowing sales after a long boom', 'Regulatory delays'] },
        { k: 'energy', n: 'Energy', short: 'Energy', g: 'sector', idx: ['^CNXENERGY'], q: 'energy power oil stocks India',
            basket: b(['RELIANCE|Reliance Industries', 'NTPC|NTPC', 'POWERGRID|Power Grid', 'ONGC|ONGC', 'COALINDIA|Coal India', 'TATAPOWER|Tata Power']),
            drivers: [{ s: 'BZ=F', rel: 0, why: 'oil producers gain, fuel retailers lose' }],
            catalysts: ['Rising power demand', 'Renewable capacity additions', 'Stable fuel prices'],
            risks: ['Windfall taxes', 'Crude spikes for refiners', 'Tariff cuts for utilities'] },
        { k: 'oilgas', n: 'Oil & Gas', short: 'Oil&Gas', g: 'sector', idx: ['NIFTY_OIL_AND_GAS.NS'], q: 'oil marketing companies crude ONGC BPCL stocks',
            basket: b(['RELIANCE|Reliance Industries', 'ONGC|ONGC', 'IOC|Indian Oil', 'BPCL|BPCL', 'HINDPETRO|HPCL', 'GAIL|GAIL', 'OIL|Oil India', 'PETRONET|Petronet LNG']),
            drivers: [{ s: 'BZ=F', rel: 0, why: 'ONGC / Oil India gain on higher crude; IOC / BPCL / HPCL gain on lower crude' }],
            catalysts: ['Falling crude with stable pump prices (refiners and fuel retailers)', 'Higher crude (oil producers)', 'Cheaper LNG (gas distributors)'],
            risks: ['Government holding pump prices while crude rises', 'Windfall taxes', 'Weak refining margins'] },
        { k: 'infra', n: 'Infrastructure', short: 'Infra', g: 'sector', idx: ['^CNXINFRA'], q: 'infrastructure stocks government capex India',
            basket: b(['LT|Larsen & Toubro', 'BHARTIARTL|Bharti Airtel', 'ULTRACEMCO|UltraTech Cement', 'ADANIPORTS|Adani Ports', 'NTPC|NTPC', 'POWERGRID|Power Grid', 'GRASIM|Grasim']),
            drivers: [{ s: '^TNX', rel: -1, why: 'lower rates cut project funding costs' }],
            catalysts: ['Higher government capex in the Budget', 'Strong order inflows', 'Faster execution after the monsoon'],
            risks: ['Capex cuts to meet the fiscal deficit', 'Execution delays', 'Rising input costs'] },
        { k: 'media', n: 'Media', short: 'Media', g: 'sector', idx: ['^CNXMEDIA'], q: 'media entertainment stocks India advertising',
            basket: b(['SUNTV|Sun TV', 'PVRINOX|PVR INOX', 'ZEEL|Zee Entertainment', 'NAZARA|Nazara Technologies', 'SAREGAMA|Saregama']),
            drivers: [{ s: '^INDIAVIX', rel: -1, why: 'ad budgets follow confidence' }],
            catalysts: ['Ad spending revival and the festive season', 'Box-office hits', 'Sports rights and digital growth'],
            risks: ['Ad cuts in a slowdown', 'Digital disruption of TV', 'Gaming regulation'] },
        { k: 'consum', n: 'Consumption', short: 'Consum', g: 'sector', idx: ['^CNXCONSUM'], q: 'consumption stocks India demand retail',
            basket: b(['TITAN|Titan', 'ASIANPAINT|Asian Paints', 'TRENT|Trent', 'DMART|Avenue Supermarts', 'HINDUNILVR|Hindustan Unilever', 'ITC|ITC', 'M&M|Mahindra & Mahindra', 'BHARTIARTL|Bharti Airtel']),
            drivers: [{ s: 'BZ=F', rel: -1, why: 'cheaper crude lowers paint and packaging costs' }, { s: 'GC=F', rel: 0, why: 'gold moves jewellery demand both ways' }],
            catalysts: ['Income-tax cuts and higher disposable income', 'Festive and wedding season demand', 'Rate cuts'],
            risks: ['Urban demand slowdown', 'Inflation', 'High valuations'] },
        { k: 'durables', n: 'Consumer durables', short: 'Durables', g: 'sector', idx: ['NIFTY_CONSR_DURBL.NS'], q: 'consumer durables stocks AC demand India',
            basket: b(['TITAN|Titan', 'HAVELLS|Havells', 'VOLTAS|Voltas', 'DIXON|Dixon Technologies', 'CROMPTON|Crompton Greaves Consumer', 'BLUESTARCO|Blue Star', 'KALYANKJIL|Kalyan Jewellers']),
            drivers: [{ s: 'HG=F', rel: -1, why: 'copper is a big input cost' }],
            catalysts: ['A hot summer (ACs, coolers)', 'Festive demand', 'Production-linked incentives for electronics', 'Lower GST on appliances'],
            risks: ['A mild summer', 'Copper and aluminium prices rising', 'Import competition'] },
        { k: 'pse', n: 'PSE (public sector)', short: 'PSE', g: 'sector', idx: ['^CNXPSE'], q: 'PSU stocks government companies India',
            basket: b(['NTPC|NTPC', 'POWERGRID|Power Grid', 'ONGC|ONGC', 'COALINDIA|Coal India', 'BEL|Bharat Electronics', 'HAL|Hindustan Aeronautics', 'IOC|Indian Oil', 'GAIL|GAIL']),
            drivers: [{ s: 'BZ=F', rel: 0, why: 'oil PSUs move both ways with crude' }],
            catalysts: ['Government capex and order flow', 'High dividends', 'Divestment and asset monetisation'],
            risks: ['Government stake sales', 'Policy-driven pricing', 'Profit-taking after a long rally'] },
        { k: 'capgoods', n: 'Capital goods', short: 'CapGds', g: 'theme', idx: [], q: 'capital goods stocks order inflows India',
            basket: b(['LT|Larsen & Toubro', 'SIEMENS|Siemens', 'ABB|ABB India', 'BHEL|BHEL', 'CGPOWER|CG Power', 'CUMMINSIND|Cummins India', 'THERMAX|Thermax']),
            drivers: [{ s: 'HG=F', rel: 1, why: 'global capex cycles lift metals and machinery together' }],
            catalysts: ['Private capex revival', 'Government capex and PLI schemes', 'Big order wins', 'Power transmission spending'],
            risks: ['Rich valuations', 'Order slowdown', 'Execution delays'] },
        { k: 'defence', n: 'Defence', short: 'Defence', g: 'theme', idx: [], q: 'defence stocks orders India HAL BEL',
            basket: b(['HAL|Hindustan Aeronautics', 'BEL|Bharat Electronics', 'BDL|Bharat Dynamics', 'MAZDOCK|Mazagon Dock', 'COCHINSHIP|Cochin Shipyard', 'DATAPATTNS|Data Patterns']),
            drivers: [{ s: '^INDIAVIX', rel: 0, why: 'geopolitical tension moves defence both ways' }],
            catalysts: ['Defence budget increases', 'Large orders and export deals', 'Import-ban (positive indigenisation) lists'],
            risks: ['Very high valuations', 'Order delays', 'Ceasefires cooling the theme'] },
        { k: 'rail', n: 'Railways', short: 'Rail', g: 'theme', idx: [], q: 'railway stocks IRFC RVNL orders',
            basket: b(['IRFC|IRFC', 'RVNL|Rail Vikas Nigam', 'IRCTC|IRCTC', 'RAILTEL|RailTel', 'IRCON|IRCON International', 'TITAGARH|Titagarh Rail']),
            drivers: [],
            catalysts: ['Railway Budget allocation', 'Order wins (Vande Bharat, wagons, Kavach)', 'Government capex'],
            risks: ['Budget disappointments', 'Order slowdown', 'High valuations of PSU rail names'] },
        { k: 'cement', n: 'Cement', short: 'Cement', g: 'theme', idx: [], q: 'cement stocks prices demand India',
            basket: b(['ULTRACEMCO|UltraTech Cement', 'SHREECEM|Shree Cement', 'AMBUJACEM|Ambuja Cements', 'ACC|ACC', 'DALBHARAT|Dalmia Bharat', 'JKCEMENT|JK Cement']),
            drivers: [{ s: 'BZ=F', rel: -1, why: 'cheaper fuel and pet coke lift margins' }],
            catalysts: ['Price hikes holding', 'Housing and infrastructure demand', 'Cheaper fuel (pet coke, coal)', 'End of the monsoon (construction season)'],
            risks: ['Price wars as capacity grows', 'A long monsoon', 'Fuel costs rising'] },
        { k: 'chem', n: 'Chemicals', short: 'Chem', g: 'theme', idx: [], q: 'specialty chemicals stocks India China',
            basket: b(['PIDILITIND|Pidilite', 'SRF|SRF', 'DEEPAKNTR|Deepak Nitrite', 'NAVINFLUOR|Navin Fluorine', 'AARTIIND|Aarti Industries', 'TATACHEM|Tata Chemicals']),
            drivers: [{ s: '^HSI', rel: -1, why: 'Chinese overcapacity and dumping weigh on prices' }, { s: 'BZ=F', rel: -1, why: 'crude-based feedstocks get cheaper' }],
            catalysts: ['China+1 orders moving to India', 'End of global destocking', 'Anti-dumping duties', 'Falling raw-material costs'],
            risks: ['Chinese dumping', 'Weak global demand', 'Margin pressure'] },
        { k: 'capmkt', n: 'Capital markets', short: 'CapMkt', g: 'theme', idx: [], q: 'capital market stocks BSE CDSL brokers AMC',
            basket: b(['BSE|BSE Ltd', 'MCX|MCX', 'CDSL|CDSL', 'ANGELONE|Angel One', 'CAMS|CAMS', 'HDFCAMC|HDFC AMC']),
            drivers: [{ s: '^INDIAVIX', rel: 1, why: 'more volatility means more trading volume' }],
            catalysts: ['High trading volumes and new demat accounts', 'A busy IPO pipeline', 'Mutual-fund SIP inflows'],
            risks: ['SEBI curbs on F&O trading', 'A market downturn drying up volumes', 'Fee cuts'] },
        { k: 'power', n: 'Power', short: 'Power', g: 'theme', idx: [], q: 'power stocks electricity demand India',
            basket: b(['NTPC|NTPC', 'POWERGRID|Power Grid', 'TATAPOWER|Tata Power', 'ADANIPOWER|Adani Power', 'NHPC|NHPC', 'JSWENERGY|JSW Energy']),
            drivers: [],
            catalysts: ['Record power demand (heat waves)', 'Renewable and transmission capacity awards', 'Higher merchant power prices'],
            risks: ['A mild summer', 'Falling exchange power prices', 'Rich valuations'] },
        { k: 'telecom', n: 'Telecom', short: 'Telecom', g: 'theme', idx: [], q: 'telecom stocks tariff hike Airtel',
            basket: b(['BHARTIARTL|Bharti Airtel', 'INDUSTOWER|Indus Towers', 'TATACOMM|Tata Communications', 'IDEA|Vodafone Idea']),
            drivers: [],
            catalysts: ['Tariff hikes and rising revenue per user', 'Data growth and 5G monetisation', 'Relief on dues (AGR)'],
            risks: ['A price war', 'Heavy spectrum payments', 'Debt at weaker players'] },
        { k: 'health', n: 'Hospitals & diagnostics', short: 'Hosp', g: 'theme', idx: [], q: 'hospital stocks India healthcare Apollo Max',
            basket: b(['APOLLOHOSP|Apollo Hospitals', 'MAXHEALTH|Max Healthcare', 'FORTIS|Fortis Healthcare', 'NH|Narayana Hrudayalaya', 'LALPATHLAB|Dr Lal PathLabs']),
            drivers: [{ s: '^INDIAVIX', rel: 1, why: 'a defensive sector when fear rises' }],
            catalysts: ['New hospital beds and higher occupancy', 'Insurance penetration', 'Medical tourism'],
            risks: ['Price caps on procedures', 'High valuations', 'Doctor costs rising'] }
    ];

    // ─────────────── series ───────────────
    /** Epoch day in India time (a NSE candle at 09:15 IST lands on its own trading day). */
    function dayOf(t) { return Math.floor((t + IST) / DAY); }
    function dayStr(d) { return new Date(d * DAY).toISOString().slice(0, 10); }
    function isoDow(d) { return ((d + 3) % 7 + 7) % 7; } // 0 = Monday (epoch day 0 was a Thursday)
    function weekOf(d) { return Math.floor((d + 3) / 7); }
    /** Chart points [{t, v}] → {d: [epoch days], c: [closes]} — one close per day (the last one). */
    function fromPoints(points) {
        var m = {};
        (points || []).forEach(function (p) { if (p && p.v != null && isFinite(p.v)) m[dayOf(p.t)] = +p.v; });
        var d = Object.keys(m).map(Number).sort(function (x, y) { return x - y; });
        return { d: d, c: d.map(function (k) { return m[k]; }) };
    }
    /** Old series + newer points: the newer wins per day, the oldest days beyond `keep` are dropped. */
    function mergeSeries(old, add, keep) {
        var m = {};
        [old, add].forEach(function (s) { if (s && s.d) for (var i = 0; i < s.d.length; i++) if (s.c[i] != null && isFinite(s.c[i])) m[s.d[i]] = s.c[i]; });
        var d = Object.keys(m).map(Number).sort(function (x, y) { return x - y; });
        if (keep && d.length > keep) d = d.slice(d.length - keep);
        return { d: d, c: d.map(function (k) { return m[k]; }) };
    }
    /** Values of `s` on the master calendar; a gap of up to 5 days takes the last value, before the first value null. */
    function alignTo(days, s) {
        var out = new Array(days.length), j = 0, last = null, lastDay = null;
        if (!s || !s.d || !s.d.length) { for (var k = 0; k < days.length; k++) out[k] = null; return out; }
        for (var i = 0; i < days.length; i++) {
            while (j < s.d.length && s.d[j] <= days[i]) { last = s.c[j]; lastDay = s.d[j]; j++; }
            out[i] = last != null && days[i] - lastDay <= 5 ? last : null;
        }
        return out;
    }
    /** Equal-weight index of aligned member closes, 100 on the first day at least 60 % of them trade. */
    function basketIndex(cols) {
        var n = cols.length ? cols[0].length : 0, out = new Array(n), base = null, used = null;
        for (var i = 0; i < n; i++) {
            if (base == null) {
                var have = cols.filter(function (c) { return c[i] != null; }).length;
                if (cols.length && have / cols.length >= 0.6) { base = i; used = cols.map(function (c) { return c[i] != null ? c[i] : null; }); }
                else { out[i] = null; continue; }
            }
            var sum = 0, cnt = 0;
            for (var k = 0; k < cols.length; k++) if (used[k] && cols[k][i] != null) { sum += cols[k][i] / used[k]; cnt++; }
            out[i] = cnt ? 100 * sum / cnt : (i ? out[i - 1] : null);
        }
        return out;
    }

    // ─────────────── indicators (arrays aligned on one calendar, nulls only before the start) ───────────────
    function smaArr(c, n) {
        var out = new Array(c.length), sum = 0, cnt = 0;
        for (var i = 0; i < c.length; i++) {
            if (c[i] != null) { sum += c[i]; cnt++; }
            if (i >= n && c[i - n] != null) { sum -= c[i - n]; cnt--; }
            out[i] = cnt === n ? sum / n : null;
        }
        return out;
    }
    function sdArr(c, n, mean) {
        var out = new Array(c.length);
        for (var i = 0; i < c.length; i++) {
            if (mean[i] == null) { out[i] = null; continue; }
            var s = 0; for (var k = i - n + 1; k <= i; k++) s += (c[k] - mean[i]) * (c[k] - mean[i]);
            out[i] = Math.sqrt(s / n);
        }
        return out;
    }
    /** Wilder's RSI. */
    function rsiArr(c, n) {
        n = n || 14;
        var out = new Array(c.length), ag = 0, al = 0, seen = 0, start = -1;
        for (var i = 0; i < c.length; i++) {
            out[i] = null;
            if (c[i] == null) continue;
            if (start < 0) { start = i; continue; }
            var ch = c[i] - c[i - 1], g = ch > 0 ? ch : 0, l = ch < 0 ? -ch : 0;
            seen++;
            if (seen <= n) { ag += g; al += l; if (seen === n) { ag /= n; al /= n; out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); } }
            else { ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n; out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
        }
        return out;
    }
    function prep(c) {
        var s20 = smaArr(c, 20), sd20 = sdArr(c, 20, s20);
        return {
            c: c, s20: s20, s50: smaArr(c, 50), s150: smaArr(c, 150), s200: smaArr(c, 200), rsi: rsiArr(c, 14),
            up: s20.map(function (m, i) { return m == null ? null : m + 2 * sd20[i]; }),
            bw: s20.map(function (m, i) { return m == null || !m ? null : 4 * sd20[i] / m; })
        };
    }
    function retAt(c, t, k) { return t - k >= 0 && c[t - k] != null && c[t] != null && c[t - k] ? c[t] / c[t - k] - 1 : null; }
    function excess(a, bb) { return a == null || bb == null ? null : (1 + a) / (1 + bb) - 1; }
    function maxIn(c, from, to) { var m = -Infinity; for (var i = Math.max(0, from); i <= to; i++) if (c[i] != null && c[i] > m) m = c[i]; return m === -Infinity ? null : m; }
    function minIn(c, from, to) { var m = Infinity; for (var i = Math.max(0, from); i <= to; i++) if (c[i] != null && c[i] < m) m = c[i]; return m === Infinity ? null : m; }
    function volAt(c, t, n) {
        var r = [];
        for (var i = t - n + 1; i <= t; i++) if (i > 0 && c[i] != null && c[i - 1]) r.push(Math.log(c[i] / c[i - 1]));
        if (r.length < n * 0.8) return null;
        var m = r.reduce(function (a, x) { return a + x; }, 0) / r.length;
        return Math.sqrt(r.reduce(function (a, x) { return a + (x - m) * (x - m); }, 0) / (r.length - 1 || 1)) * Math.sqrt(252) * 100;
    }

    // ─────────────── metrics of one sector at day t ───────────────
    var STAGES = {
        1: { n: 'Stage 1 · basing', why: 'went sideways after a fall — a base is forming' },
        2: { n: 'Stage 2 · advancing', why: 'above a rising 30-week average — an uptrend' },
        3: { n: 'Stage 3 · topping', why: 'the advance has stalled and the 30-week average is flattening' },
        4: { n: 'Stage 4 · declining', why: 'below a falling 30-week average — a downtrend' }
    };
    function metricsAt(P, B, t) {
        var c = P.c, bc = B ? B.c : null, x = c[t];
        if (x == null) return null;
        var r = function (k) { return retAt(c, t, k); }, rb = function (k) { return bc ? retAt(bc, t, k) : null; };
        var m = {
            t: t, price: x, chg1d: r(1), r1w: r(5), r1m: r(21), r3m: r(63), r6m: r(126), r1y: r(250),
            s20: P.s20[t], s50: P.s50[t], s150: P.s150[t], s200: P.s200[t], rsi: P.rsi[t], upper: P.up[t], bw: P.bw[t]
        };
        m.rs1m = excess(m.r1m, rb(21)); m.rs3m = excess(m.r3m, rb(63)); m.rs6m = excess(m.r6m, rb(126)); m.rs1y = excess(m.r1y, rb(250)); m.rs1w = excess(m.r1w, rb(5));
        m.above50 = m.s50 != null ? x > m.s50 : null;
        m.above200 = m.s200 != null ? x > m.s200 : null;
        m.golden = m.s50 != null && m.s200 != null ? m.s50 > m.s200 : null;
        m.slope50 = m.s50 != null && P.s50[t - 10] != null ? m.s50 / P.s50[t - 10] - 1 : null;
        m.slope200 = m.s200 != null && P.s200[t - 20] != null ? m.s200 / P.s200[t - 20] - 1 : null;
        m.hi52 = maxIn(c, t - 249, t); m.lo52 = minIn(c, t - 249, t);
        m.fromHi = m.hi52 ? x / m.hi52 - 1 : null; m.fromLo = m.lo52 ? x / m.lo52 - 1 : null;
        m.vol = volAt(c, t, 20);
        var bwMin = minIn(P.bw, t - 125, t);
        m.squeeze = m.bw != null && bwMin != null && m.bw <= bwMin * 1.1;
        // the RS line against its own 50-day average
        if (bc && bc[t]) {
            var rl = 0, cnt = 0;
            for (var i = t - 49; i <= t; i++) if (i >= 0 && c[i] != null && bc[i]) { rl += c[i] / bc[i]; cnt++; }
            m.rsLineUp = cnt >= 45 ? (x / bc[t]) > rl / cnt : null;
        }
        // trend stage on the 150-day (≈ 30-week) average
        if (m.s150 != null && P.s150[t - 20] != null) {
            var sl = m.s150 / P.s150[t - 20] - 1, above = x > m.s150, prior = retAt(c, t - 21, 105);
            m.stage = sl > 0.01 ? (above ? 2 : 3) : sl < -0.01 ? (above ? 1 : 4) : (prior != null && prior < 0 ? 1 : 3);
            m.slope150 = sl;
        }
        return m;
    }
    /** Share of members above their 50 / 200-day average and up on the day. */
    function breadthAt(members, t) {
        var a50 = 0, n50 = 0, a200 = 0, n200 = 0, up = 0, nup = 0;
        (members || []).forEach(function (M) {
            var x = M.c[t]; if (x == null) return;
            if (M.s50[t] != null) { n50++; if (x > M.s50[t]) a50++; }
            if (M.s200[t] != null) { n200++; if (x > M.s200[t]) a200++; }
            if (M.c[t - 1] != null) { nup++; if (x > M.c[t - 1]) up++; }
        });
        return n50 ? { above50: a50 / n50 * 100, above200: n200 ? a200 / n200 * 100 : null, up: nup ? up / nup * 100 : null, n: n50, a50: a50 } : null;
    }

    // ─────────────── relative rotation graph ───────────────
    /** Indices of the last trading day of every week (the current, unfinished week last). */
    function weekEnds(days) {
        var out = [];
        for (var i = 0; i < days.length; i++) if (i === days.length - 1 || weekOf(days[i + 1]) !== weekOf(days[i])) out.push(i);
        return out;
    }
    /**
     * RS-Ratio (relative strength against its own trend) and RS-Momentum (the turn of the RS-Ratio), centred on 100,
     * at the given day indices. An open approximation of the relative rotation graph, not the licensed JdK formula.
     */
    function emaArr(a, n) { var k = 2 / (n + 1), e = null; return a.map(function (v) { if (v == null) return null; e = e == null ? v : e + k * (v - e); return e; }); }
    function rrgSeries(c, bc, idx, n1, n2) {
        n1 = n1 || 10; n2 = n2 || 4;
        // the relative strength smoothed over 3 periods first, so one noisy week does not flip the quadrant
        var rs = emaArr(idx.map(function (i) { return c[i] != null && bc[i] ? 100 * c[i] / bc[i] : null; }), 3);
        var ma = smaArr(rs, n1), ratio = rs.map(function (v, k) { return v != null && ma[k] ? 100 * v / ma[k] : null; });
        var ma2 = smaArr(ratio, n2), mom = ratio.map(function (v, k) { return v != null && ma2[k] ? 100 + (v - ma2[k]) * 4 : null; });
        return idx.map(function (i, k) { return { i: i, x: ratio[k], y: mom[k] }; }).filter(function (p) { return p.x != null && p.y != null; });
    }
    function quadrant(p) { if (!p) return ''; return p.x >= 100 ? (p.y >= 100 ? 'Leading' : 'Weakening') : (p.y >= 100 ? 'Improving' : 'Lagging'); }
    var QUAD = {
        Leading: { why: 'beating Nifty and still gaining strength', col: '#0aac23' },
        Weakening: { why: 'still beating Nifty, but losing strength', col: '#d28e05' },
        Lagging: { why: 'trailing Nifty and still losing ground', col: '#dc3c3d' },
        Improving: { why: 'trailing Nifty, but gaining strength', col: '#257de0' }
    };
    function heading(tail) {
        if (!tail || tail.length < 2) return '';
        var a = tail[tail.length - 2], z = tail[tail.length - 1], dx = z.x - a.x, dy = z.y - a.y;
        if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return 'steady';
        return (dy >= 0 ? 'up' : 'down') + '-' + (dx >= 0 ? 'right' : 'left');
    }
    var HEAD = { 'up-right': 'gaining on both counts', 'down-right': 'still outperforming, momentum fading', 'down-left': 'losing ground', 'up-left': 'momentum turning up', steady: 'little change' };

    // ─────────────── the growth score ───────────────
    var WEIGHTS = { rs: 25, rot: 20, trend: 20, mom: 15, breadth: 10, room: 10 };
    var FACTOR_NAMES = { rs: 'Strength vs Nifty', rot: 'Rotation', trend: 'Trend', mom: 'Momentum', breadth: 'Breadth', room: 'Room to run' };
    function lin(x, lo, hi) { if (x == null || !isFinite(x)) return null; return Math.max(0, Math.min(100, (x - lo) / (hi - lo) * 100)); }
    function pc(v, d) { return v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toFixed(d == null ? 1 : d) + '%'; }
    function num(v, d) {
        if (v == null || !isFinite(v)) return '—';
        var s = Math.abs(v).toFixed(d == null ? 2 : d).split('.');
        return (v < 0 ? '−' : '') + s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (s[1] ? '.' + s[1] : '');
    }
    /** {score, outlook, factors: {key: {v, w, why, good}}, plus, minus} — factors without data drop out and the weights rescale. */
    function score(m, rot, br) {
        var F = {};
        if (m.rs3m != null) {
            var v = m.rs1m != null ? 0.6 * lin(m.rs3m, -0.10, 0.10) + 0.4 * lin(m.rs1m, -0.05, 0.05) : lin(m.rs3m, -0.10, 0.10);
            F.rs = { v: v, why: (m.rs3m >= 0 ? 'Beat Nifty by ' : 'Trailed Nifty by ') + pc(Math.abs(m.rs3m)).replace('+', '') + ' over 3 months' + (m.rs1m != null ? ' (' + pc(m.rs1m) + ' in the last month)' : '') };
        }
        if (rot && rot.q) {
            var base = { Leading: 80, Improving: 62, Weakening: 38, Lagging: 18 }[rot.q];
            var adj = (rot.dy == null ? 0 : rot.dy >= 0 ? 8 : -8) + (rot.dx == null ? 0 : rot.dx >= 0 ? 6 : -6);
            F.rot = { v: Math.max(0, Math.min(100, base + adj)), why: rot.q + ' — ' + QUAD[rot.q].why + (rot.head ? ', ' + HEAD[rot.head] : '') };
        }
        if (m.above200 != null || m.above50 != null) {
            var tv = (m.above200 ? 35 : 0) + (m.above50 ? 25 : 0) + (m.golden ? 20 : 0) + (m.slope50 != null && m.slope50 > 0 ? 20 : 0);
            var parts = [];
            parts.push(m.above200 == null ? '' : m.above200 ? 'above its 200-day average' : 'below its 200-day average');
            parts.push(m.above50 == null ? '' : m.above50 ? 'above the 50-day' : 'below the 50-day');
            if (m.golden != null) parts.push(m.golden ? '50-day above the 200-day' : '50-day below the 200-day');
            F.trend = { v: tv, why: parts.filter(Boolean).join(', ').replace(/^./, function (s) { return s.toUpperCase(); }) };
        }
        if (m.r3m != null) {
            var mv = m.r1m != null ? 0.6 * lin(m.r3m, -0.15, 0.15) + 0.4 * lin(m.r1m, -0.08, 0.08) : lin(m.r3m, -0.15, 0.15);
            F.mom = { v: mv, why: pc(m.r3m) + ' in 3 months, ' + pc(m.r1m) + ' in 1 month' };
        }
        if (br && br.n) F.breadth = { v: br.above50, why: br.a50 + ' of ' + br.n + ' stocks above their 50-day average' };
        if (m.rsi != null) {
            var rv, rw;
            if (m.rsi > 75) { rv = 25; rw = 'RSI ' + m.rsi.toFixed(0) + ' — overbought, better to wait for a pullback'; }
            else if (m.rsi > 65) { rv = 70; rw = 'RSI ' + m.rsi.toFixed(0) + ' — strong, getting stretched'; }
            else if (m.rsi >= 45) { rv = 100; rw = 'RSI ' + m.rsi.toFixed(0) + ' — healthy, not stretched'; }
            else if (m.rsi >= 35) { rv = 60; rw = 'RSI ' + m.rsi.toFixed(0) + ' — soft'; }
            else if (m.above200) { rv = 75; rw = 'RSI ' + m.rsi.toFixed(0) + ' — oversold inside a long-term uptrend (a dip)'; }
            else { rv = 30; rw = 'RSI ' + m.rsi.toFixed(0) + ' — oversold in a downtrend'; }
            if (m.vol != null && m.vol > 35) { rv = Math.max(0, rv - 15); rw += '; volatile (' + m.vol.toFixed(0) + '% a year)'; }
            F.room = { v: rv, why: rw };
        }
        var tw = 0, sum = 0;
        Object.keys(F).forEach(function (k) { F[k].w = WEIGHTS[k]; F[k].good = F[k].v >= 55; tw += WEIGHTS[k]; sum += WEIGHTS[k] * F[k].v; });
        var s = tw ? sum / tw : null;
        var list = Object.keys(F).map(function (k) { return { k: k, n: FACTOR_NAMES[k], v: F[k].v, w: F[k].w, why: F[k].why }; });
        return {
            score: s == null ? null : Math.round(s), outlook: outlookOf(s), factors: F,
            plus: list.filter(function (f) { return f.v >= 60; }).sort(function (a, z) { return z.v * z.w - a.v * a.w; }).slice(0, 3),
            minus: list.filter(function (f) { return f.v < 45; }).sort(function (a, z) { return a.v * a.w - z.v * z.w; }).slice(0, 2)
        };
    }
    function outlookOf(s) {
        if (s == null) return { k: 'na', n: 'Not enough data' };
        return s >= 70 ? { k: 'strong', n: 'Strong' } : s >= 58 ? { k: 'positive', n: 'Positive' } : s >= 45 ? { k: 'neutral', n: 'Neutral' } : s >= 35 ? { k: 'weak', n: 'Weak' } : { k: 'avoid', n: 'Avoid for now' };
    }

    // ─────────────── buy triggers — what has to happen ───────────────
    var STATUS = { met: 'Buy signal now', on: 'In place', near: 'Close', far: 'Not yet', na: 'Not applicable' };
    /** Each trigger: {id, title, status, level, dist, text}. `level` is the price that has to be crossed, `dist` the % from here. */
    function triggers(A) {
        var P = A.P, m = A.m, t = m.t, c = P.c, x = m.price, out = [];
        function add(o) { out.push(o); }
        function dist(level) { return level ? level / x - 1 : null; }
        // 1. breakout to a 3-month high
        var h63 = maxIn(c, t - 63, t - 1);
        if (h63 != null) {
            var d1 = dist(h63);
            add({ id: 'breakout', title: 'Breaks out to a 3-month high', level: h63, dist: d1,
                status: x > h63 ? 'met' : d1 <= 0.02 ? 'near' : 'far',
                text: x > h63 ? 'Closed above the 3-month high of ' + num(h63) + ' — buyers are in control.' : 'A close above ' + num(h63) + ' (the 3-month high, ' + pc(d1).replace('+', '') + ' away) would confirm buyers are back.' });
        }
        // 2. a new 52-week high
        var h250 = maxIn(c, t - 249, t - 1);
        if (h250 != null) {
            var d2 = dist(h250);
            add({ id: 'high52', title: 'Makes a new 52-week high', level: h250, dist: d2,
                status: x >= h250 ? 'met' : d2 <= 0.03 ? 'near' : 'far',
                text: x >= h250 ? 'At a new 52-week high — no overhead supply from trapped buyers.' : 'The 52-week high is ' + num(h250) + ' (' + pc(d2).replace('+', '') + ' away); a new high means no sellers left from the past year.' });
        }
        // 3. pullback to the 50-day average inside an uptrend
        if (m.s50 != null && m.s200 != null) {
            var up = m.above200 && m.golden, g = x / m.s50 - 1;
            add({ id: 'pullback50', title: 'Pulls back to the 50-day average in an uptrend', level: m.s50, dist: -g,
                status: !up ? 'na' : Math.abs(g) <= 0.015 ? 'met' : g > 0.015 && g <= 0.04 ? 'near' : g > 0.04 ? 'far' : 'near',
                text: !up ? 'Only a buy zone in an uptrend (above the 200-day, 50-day above 200-day) — not the case now.' :
                    Math.abs(g) <= 0.015 ? 'Trading at the 50-day average (' + num(m.s50) + ') inside an uptrend — the classic low-risk entry zone.' :
                        g > 0 ? 'In an uptrend, ' + pc(g).replace('+', '') + ' above the 50-day average (' + num(m.s50) + '); a dip to ~' + num(m.s50) + ' is the low-risk entry.' :
                            'Slipped ' + pc(-g) + ' below the 50-day average (' + num(m.s50) + '); a quick recovery above it keeps the uptrend intact.' });
        }
        // 4. relative strength turns up — the sector enters Leading
        if (A.rot && A.rot.q) {
            var q = A.rot.q, wk = A.rot.weeksIn || 0;
            add({ id: 'leading', title: 'Turns Leading against Nifty', level: null, dist: null,
                status: q === 'Leading' ? (wk <= 2 ? 'met' : 'on') : q === 'Improving' && A.rot.x >= 98.5 ? 'near' : 'far',
                text: q === 'Leading' ? (wk <= 2 ? 'Just moved into Leading — money is rotating into this sector.' : 'Leading for ' + wk + ' ' + (A.rotUnit || 'periods') + ' — the rotation is under way.') :
                    q === 'Improving' ? 'Improving — momentum is turning up; the move into Leading (RS-Ratio above 100, now ' + A.rot.x.toFixed(1) + ') is the confirmation.' :
                        q === 'Weakening' ? 'Weakening — still ahead of Nifty but losing steam; wait for it to turn up again.' : 'Lagging — it first has to move to Improving (momentum turning up).' });
        }
        // 5. golden cross
        if (m.s50 != null && m.s200 != null) {
            var since = -1;
            for (var i = t; i > t - 15 && i > 0; i--) if (P.s50[i] != null && P.s200[i] != null && P.s50[i - 1] != null && P.s200[i - 1] != null && P.s50[i] > P.s200[i] && P.s50[i - 1] <= P.s200[i - 1]) { since = t - i; break; }
            var gap = m.s50 / m.s200 - 1;
            add({ id: 'golden', title: '50-day average crosses above the 200-day', level: m.s200, dist: null,
                status: since >= 0 ? 'met' : m.golden ? 'on' : gap >= -0.015 && m.slope50 > 0 ? 'near' : 'far',
                text: since >= 0 ? 'Golden cross ' + (since === 0 ? 'today' : since + ' sessions ago') + ' — the long-term trend has turned up.' :
                    m.golden ? 'The 50-day average is above the 200-day — the long-term trend is up.' :
                        'The 50-day average (' + num(m.s50) + ') is ' + pc(-gap) + ' below the 200-day (' + num(m.s200) + ')' + (m.slope50 > 0 ? ' and rising — a golden cross is getting close.' : '; it has to turn up first.') });
        }
        // 6. climbs back above the 200-day average
        if (m.s200 != null) {
            var back = -1;
            for (var j = t; j > t - 10 && j > 0; j--) if (c[j] > P.s200[j] && P.s200[j - 1] != null && c[j - 1] <= P.s200[j - 1]) { back = t - j; break; }
            var d6 = dist(m.s200);
            add({ id: 'reclaim200', title: 'Climbs back above the 200-day average', level: m.s200, dist: d6,
                status: back >= 0 ? 'met' : m.above200 ? 'on' : d6 <= 0.03 ? 'near' : 'far',
                text: back >= 0 ? 'Back above the 200-day average (' + num(m.s200) + ') ' + (back === 0 ? 'today' : back + ' sessions ago') + ' — the long-term trend is being repaired.' :
                    m.above200 ? 'Above the 200-day average (' + num(m.s200) + ').' : 'Below the 200-day average; a close above ' + num(m.s200) + ' (' + pc(d6).replace('+', '') + ' away) would turn the long-term trend.' });
        }
        // 7. oversold dip in a long-term uptrend
        if (m.rsi != null) {
            var ok = m.above200 || (m.slope200 != null && m.slope200 > 0);
            add({ id: 'oversold', title: 'Oversold dip in a long-term uptrend', level: null, dist: null,
                status: !ok ? 'na' : m.rsi <= 35 ? 'met' : m.rsi <= 42 ? 'near' : 'far',
                text: !ok ? 'Not in a long-term uptrend — an oversold reading is not a buy signal here.' :
                    m.rsi <= 35 ? 'RSI ' + m.rsi.toFixed(0) + ' — oversold while the long-term trend is up: a dip-buying zone.' : 'RSI ' + m.rsi.toFixed(0) + '; an RSI near 30–35 while the long-term trend stays up would be a dip to buy.' });
        }
        // 8. breadth thrust
        if (A.brHist && A.brHist.length >= 5) {
            var now = A.brHist[A.brHist.length - 1], low = Math.min.apply(null, A.brHist.slice(-10)), prev = A.brHist[A.brHist.length - 2];
            add({ id: 'breadth', title: 'Breadth thrust — most stocks turn up together', level: null, dist: null,
                status: now >= 60 && low <= 40 ? 'met' : now >= 60 ? 'on' : now >= 50 && now > prev ? 'near' : 'far',
                text: now >= 60 && low <= 40 ? 'Stocks above their 50-day average jumped from ' + low.toFixed(0) + '% to ' + now.toFixed(0) + '% in two weeks — a broad, healthy start.' :
                    now >= 60 ? now.toFixed(0) + '% of its stocks are above their 50-day average — broad participation.' : 'Only ' + now.toFixed(0) + '% of its stocks are above their 50-day average; a jump above 60% would show the whole sector moving.' });
        }
        // 9. volatility squeeze resolving upward
        if (m.upper != null && m.bw != null) {
            var sq = false; for (var s = t; s > t - 10 && s >= 0; s--) { var mn = minIn(P.bw, s - 125, s); if (P.bw[s] != null && mn != null && P.bw[s] <= mn * 1.1) { sq = true; break; } }
            var d9 = dist(m.upper);
            add({ id: 'squeeze', title: 'Volatility squeeze breaks upward', level: m.upper, dist: d9,
                status: sq && x > m.upper ? 'met' : sq ? 'near' : 'far',
                text: sq && x > m.upper ? 'A quiet, tight range just broke upward — these often start bigger moves.' : sq ? 'Price range is the tightest in 6 months — a big move is building; a close above ' + num(m.upper) + ' would point it up.' : 'No squeeze — the range is not unusually tight.' });
        }
        return out;
    }

    // ─────────────── one full analysis ───────────────
    /**
     * Inputs (aligned on bench.d): {days, bench (closes), c (sector closes), members: [{s, n, c}]}.
     * opts: {at (default last day), rrg: 'weekly' | 'daily', tail (points), live}.
     */
    function analyse(inp, opts) {
        opts = opts || {};
        var n = inp.days.length, t = opts.at != null ? opts.at : n - 1;
        var P = inp.P || prep(inp.c), B = inp.B || prep(inp.bench);
        var M = inp.M || (inp.members || []).map(function (x) { var p = prep(x.c); p.s = x.s; p.n = x.n; return p; });
        var m = metricsAt(P, B, t);
        if (!m) return null;
        var idx = opts.rrg === 'daily' ? null : (inp.W || weekEnds(inp.days));
        var pts;
        if (opts.rrg === 'daily') { var di = []; for (var k = Math.max(0, t - 80); k <= t; k++) di.push(k); pts = rrgSeries(P.c, B.c, di, 10, 4); }
        else {
            var wi = idx.filter(function (i) { return i <= t; });
            if (opts.live && (!wi.length || wi[wi.length - 1] !== t)) wi.push(t);
            pts = rrgSeries(P.c, B.c, wi.slice(-60), 10, 4);
        }
        var tail = pts.slice(-(opts.tail || 8)), head = tail[tail.length - 1];
        var rot = null;
        if (head) {
            var pv = tail.length > 1 ? tail[tail.length - 2] : null, q = quadrant(head), weeksIn = 0;
            for (var r = pts.length - 1; r >= 0 && quadrant(pts[r]) === q; r--) weeksIn++;
            rot = { x: head.x, y: head.y, q: q, dx: pv ? head.x - pv.x : null, dy: pv ? head.y - pv.y : null, head: heading(tail), tail: tail, weeksIn: weeksIn, prevQ: pv ? quadrant(pv) : '' };
        }
        var br = breadthAt(M, t), brHist = [];
        if (M.length && !opts.lite) for (var h = Math.max(0, t - 14); h <= t; h++) { var bh = breadthAt(M, h); if (bh) brHist.push(bh.above50); }
        var sc = score(m, rot, br);
        var A = { P: P, B: B, M: M, m: m, rot: rot, br: br, brHist: brHist, score: sc.score, outlook: sc.outlook, factors: sc.factors, plus: sc.plus, minus: sc.minus };
        A.stage = m.stage ? { k: m.stage, n: STAGES[m.stage].n, why: STAGES[m.stage].why } : null;
        A.rotUnit = opts.rrg === 'daily' ? 'days' : 'weeks';
        if (opts.lite) return A;
        A.triggers = triggers(A);
        A.counts = countStatus(A.triggers);
        return A;
    }
    function countStatus(list) { var o = { met: 0, near: 0, on: 0 }; (list || []).forEach(function (x) { if (o[x.status] != null) o[x.status]++; }); return o; }
    /** Members ranked by 3-month strength against the sector, with their own trend flags. */
    function leaders(A) {
        var t = A.m.t;
        return (A.M || []).map(function (M) {
            var x = M.c[t]; if (x == null) return null;
            var r3 = retAt(M.c, t, 63), r1 = retAt(M.c, t, 21);
            return { s: M.s, n: M.n, price: x, chg1d: retAt(M.c, t, 1), r1m: r1, r3m: r3, vsSector: excess(r3, A.m.r3m), above50: M.s50[t] != null ? x > M.s50[t] : null, above200: M.s200[t] != null ? x > M.s200[t] : null, rsi: M.rsi[t] };
        }).filter(Boolean).sort(function (a, z) { return (z.vsSector == null ? -9 : z.vsSector) - (a.vsSector == null ? -9 : a.vsSector); });
    }

    // ─────────────── evidence: how did scores like this do? ───────────────
    /**
     * Walk forward through the history: the score on each day (completed weeks only, so nothing from the future)
     * against the sector's return over Nifty in the next `h` sessions. Overlapping windows — a rough guide.
     */
    function evidence(inp, h, nowScore) {
        h = h || 21;
        var n = inp.days.length, P = inp.P || prep(inp.c), B = inp.B || prep(inp.bench);
        var M = inp.M || (inp.members || []).map(function (x) { return prep(x.c); });
        var W = weekEnds(inp.days).slice(0, -1);
        var buckets = { high: { n: 0, hit: 0, sum: 0 }, mid: { n: 0, hit: 0, sum: 0 }, low: { n: 0, hit: 0, sum: 0 } };
        for (var t = 200; t < n - h; t += 2) {
            var A = analyse({ days: inp.days, P: P, B: B, M: M, W: W }, { at: t, lite: true });
            if (!A || A.score == null || P.c[t + h] == null || !B.c[t + h]) continue;
            var ex = excess(P.c[t + h] / P.c[t] - 1, B.c[t + h] / B.c[t] - 1), k = A.score >= 65 ? 'high' : A.score >= 45 ? 'mid' : 'low';
            buckets[k].n++; buckets[k].sum += ex; if (ex > 0) buckets[k].hit++;
        }
        Object.keys(buckets).forEach(function (k) { var x = buckets[k]; x.hitRate = x.n ? x.hit / x.n : null; x.avg = x.n ? x.sum / x.n : null; });
        var nowK = nowScore == null ? null : nowScore >= 65 ? 'high' : nowScore >= 45 ? 'mid' : 'low';
        return { h: h, buckets: buckets, now: nowK, samples: buckets.high.n + buckets.mid.n + buckets.low.n };
    }

    // ─────────────── drivers ───────────────
    /** Correlation of daily % changes over the last n aligned days. */
    function corr(a, bb, n) {
        var x = [], y = [];
        for (var i = Math.max(1, a.length - n); i < a.length; i++) {
            if (a[i] != null && a[i - 1] && bb[i] != null && bb[i - 1]) { x.push(a[i] / a[i - 1] - 1); y.push(bb[i] / bb[i - 1] - 1); }
        }
        if (x.length < 20) return null;
        var mx = x.reduce(function (s, v) { return s + v; }, 0) / x.length, my = y.reduce(function (s, v) { return s + v; }, 0) / y.length, sxy = 0, sxx = 0, syy = 0;
        for (var k = 0; k < x.length; k++) { sxy += (x[k] - mx) * (y[k] - my); sxx += (x[k] - mx) * (x[k] - mx); syy += (y[k] - my) * (y[k] - my); }
        return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
    }
    /** One driver against one sector: its 1-month move, whether that helps (by the sector's rule) and the measured correlation. */
    function driverView(d, sectorC, driverC) {
        var t = driverC.length - 1;
        var r1 = retAt(driverC, t, 21), r3 = retAt(driverC, t, 63);
        var helps = d.rel === 0 || r1 == null ? null : (r1 > 0 ? 1 : -1) * d.rel > 0;
        return { s: d.s, rel: d.rel, why: d.why, r1m: r1, r3m: r3, last: driverC[t], helps: helps, corr: corr(sectorC, driverC, 120) };
    }

    // ─────────────── alerts ───────────────
    var ALERT_TYPES = {
        trigger: 'A buy trigger fires',
        quadrant: 'Enters a rotation quadrant',
        scoreUp: 'Growth score rises to',
        scoreDown: 'Growth score falls to',
        moveUp: 'Rises in a day by',
        moveDown: 'Falls in a day by',
        above: 'Index goes above',
        below: 'Index goes below',
        rsTurn: 'Starts beating Nifty (1-month)'
    };
    /** The condition of one alert against a sector's analysis → true / false / null (no data). */
    function alertCond(a, A) {
        if (!A || !A.m) return null;
        switch (a.type) {
            case 'trigger': { var tr = (A.triggers || []).filter(function (x) { return x.id === a.trig; })[0]; return tr ? tr.status === 'met' : null; }
            case 'quadrant': return A.rot ? A.rot.q === a.quadrant : null;
            case 'scoreUp': return A.score == null ? null : A.score >= +a.v;
            case 'scoreDown': return A.score == null ? null : A.score <= +a.v;
            case 'moveUp': return A.m.chg1d == null ? null : A.m.chg1d * 100 >= +a.v;
            case 'moveDown': return A.m.chg1d == null ? null : A.m.chg1d * 100 <= -Math.abs(+a.v);
            case 'above': return A.m.price >= +a.v;
            case 'below': return A.m.price <= +a.v;
            case 'rsTurn': return A.m.rs1m == null ? null : A.m.rs1m > 0;
        }
        return null;
    }
    /**
     * {alert (state updated), hit}. Fires on a change from false to true — not on the first look (a new alert notes the
     * state it was created in) — and day moves at most once a trading day.
     */
    function alertEval(alert, A, today) {
        var a = Object.assign({}, alert), on = alertCond(a, A), hit = false;
        if (on == null) return { alert: a, hit: false, on: null };
        if (a.type === 'moveUp' || a.type === 'moveDown') { if (on && a.lastDay !== today) { hit = a.prev !== undefined || a.armed; a.lastDay = today; } }
        else if (on && a.prev === false) hit = true;
        a.prev = on; a.armed = true;
        if (hit) { a.lastFired = Date.now(); a.fires = (a.fires || 0) + 1; }
        return { alert: a, hit: hit, on: on };
    }
    function alertLabel(a) {
        var tr = a.trigName || a.trig;
        switch (a.type) {
            case 'trigger': return 'Buy trigger: ' + tr;
            case 'quadrant': return 'Enters ' + a.quadrant;
            case 'scoreUp': return 'Score ≥ ' + a.v;
            case 'scoreDown': return 'Score ≤ ' + a.v;
            case 'moveUp': return 'Up ≥ ' + a.v + '% in a day';
            case 'moveDown': return 'Down ≥ ' + Math.abs(a.v) + '% in a day';
            case 'above': return 'Above ' + num(+a.v);
            case 'below': return 'Below ' + num(+a.v);
            case 'rsTurn': return 'Starts beating Nifty';
        }
        return a.type;
    }

    // ─────────────── text for the AI / exports ───────────────
    function sectorLine(sec, A) {
        if (!A) return sec.n + ': no data';
        var m = A.m;
        return sec.n + (sec.g === 'theme' ? ' (theme basket)' : '') + ': level ' + num(m.price) + ', 1D ' + pc(m.chg1d) + ', 1W ' + pc(m.r1w) + ', 1M ' + pc(m.r1m) + ', 3M ' + pc(m.r3m) + ', 6M ' + pc(m.r6m) + ', 1Y ' + pc(m.r1y) +
            ' | vs Nifty 1M ' + pc(m.rs1m) + ', 3M ' + pc(m.rs3m) + ' | rotation ' + (A.rot ? A.rot.q + ' (' + (HEAD[A.rot.head] || '') + ')' : '—') + ' | ' + (A.stage ? A.stage.n : '') +
            ' | RSI ' + (m.rsi != null ? m.rsi.toFixed(0) : '—') + ', ' + (m.above200 ? 'above' : 'below') + ' 200-DMA' + (A.br ? ' | breadth ' + A.br.above50.toFixed(0) + '% above 50-DMA' : '') +
            ' | growth score ' + (A.score == null ? '—' : A.score) + '/100 (' + A.outlook.n + ')';
    }
    function triggerLines(sec, A) {
        return (A && A.triggers || []).filter(function (x) { return x.status === 'met' || x.status === 'near'; }).map(function (x) { return sec.n + ' — ' + x.title + ' [' + STATUS[x.status] + ']: ' + x.text; });
    }

    return {
        BENCH: BENCH, DRIVERS: DRIVERS, SECTORS: SECTORS, STAGES: STAGES, QUAD: QUAD, HEAD: HEAD, WEIGHTS: WEIGHTS, FACTOR_NAMES: FACTOR_NAMES, STATUS: STATUS, ALERT_TYPES: ALERT_TYPES,
        dayOf: dayOf, dayStr: dayStr, isoDow: isoDow, weekOf: weekOf, fromPoints: fromPoints, mergeSeries: mergeSeries, alignTo: alignTo, basketIndex: basketIndex,
        smaArr: smaArr, emaArr: emaArr, rsiArr: rsiArr, prep: prep, retAt: retAt, excess: excess, metricsAt: metricsAt, breadthAt: breadthAt,
        weekEnds: weekEnds, rrgSeries: rrgSeries, quadrant: quadrant, heading: heading, score: score, outlookOf: outlookOf, triggers: triggers,
        analyse: analyse, leaders: leaders, evidence: evidence, corr: corr, driverView: driverView,
        alertCond: alertCond, alertEval: alertEval, alertLabel: alertLabel, sectorLine: sectorLine, triggerLines: triggerLines, pc: pc, num: num
    };
});
