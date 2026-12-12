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
 *     like today's beat Nifty over the next month in the past two years;
 *   - movements: turning points that never look ahead (a zigzag scaled to each sector's volatility, on the price or the
 *     line against Nifty), the cause of each turn (market vs sector, stocks, drivers, events, peers), how long moves
 *     like the current one lasted (Kaplan–Meier over every sector's moves), a health check of the move, days when
 *     many sectors turned together, and the growth score over time.
 *   - seasonality: every calendar month of a long series (base = the close before the month), one month across the last
 *     N years (years up, average, median, best / worst, the usual path through the month, this year against it), the
 *     twelve months together; baskets that chain daily returns so members may join later, series spliced together.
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
    function pc(v, d) { if (v == null || !isFinite(v)) return '—'; var t = Math.abs(v * 100).toFixed(d == null ? 1 : d); return (+t === 0 ? '' : v > 0 ? '+' : '−') + t + '%'; }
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

    // ─────────────── movements: when a sector turned up or down, why, and how long moves like it lasted ───────────────
    var SENS = { fine: 0.75, normal: 1.25, broad: 2 };
    var SENS_NAMES = { fine: 'Fine', normal: 'Normal', broad: 'Broad' };
    var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    function dShort(d) { var x = new Date(d * DAY); return x.getUTCDate() + ' ' + MON[x.getUTCMonth()] + ' ' + String(x.getUTCFullYear()).slice(2); }
    function meanOf(a) { return a.length ? a.reduce(function (s, v) { return s + v; }, 0) / a.length : null; }
    function sdOf(a) { if (a.length < 2) return null; var m = meanOf(a); return Math.sqrt(a.reduce(function (s, v) { return s + (v - m) * (v - m); }, 0) / (a.length - 1)); }
    function quant(a, q) {
        if (!a.length) return null;
        var s = a.slice().sort(function (x, y) { return x - y; }), p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
        return s[lo] + (s[hi] - s[lo]) * (p - lo);
    }
    function median(a) { return quant(a, 0.5); }
    function logRets(c, from, to) { var r = []; for (var i = Math.max(1, from); i <= to; i++) if (c[i] > 0 && c[i - 1] > 0) r.push(Math.log(c[i] / c[i - 1])); return r; }
    /** A standard deviation that one outlier day cannot move: 1.4826 × the median absolute deviation. */
    function robustSd(a) { if (a.length < 2) return null; var m = median(a); return 1.4826 * median(a.map(function (v) { return Math.abs(v - m); })); }
    /**
     * The size of a move that counts as a turn: `sens` × a month of this series' typical daily moves (its last year,
     * measured robustly so one huge day does not redraw every past turn), at least `floor` and at most 25 %. Calm series
     * get a small threshold, volatile ones a big one, so the swings of every sector are comparable.
     */
    function turnThreshold(c, sens, floor) {
        var t = c.length - 1, r = logRets(c, t - 249, t), sd = r.length >= 30 ? robustSd(r) : null;
        var k = typeof sens === 'number' ? sens : SENS[sens] || SENS.normal, f = floor == null ? 0.03 : floor;
        return sd == null ? f : Math.max(f, Math.min(0.25, k * sd * Math.sqrt(21)));
    }
    function legOf(c, i0, i1, dir, thr, partial, at0, at1) {
        return { dir: dir, i0: i0, i1: i1, v0: c[i0], v1: c[i1], ret: c[i1] / c[i0] - 1, len: i1 - i0, thr: thr, done: true, partial: !!partial, at0: at0, at1: at1 };
    }
    /**
     * Turning points that never look ahead: a top is only called once the price has fallen `thr` from it (a bottom once
     * it has risen `thr`), on the day that happens (`at`). Pivots {i, kind H|L, v, at}; legs between them
     * {dir, i0, i1, ret, len, at0 (the start was confirmed), at1 (the end was confirmed), partial (the first)};
     * cur = the move under way with its extreme, the level that would call it over (`turnLevel`) and how far that is.
     */
    function swings(c, thr) {
        var n = c.length, s = -1;
        for (var q = 0; q < n; q++) if (c[q] != null && c[q] > 0) { s = q; break; }
        var out = { thr: thr, pivots: [], legs: [], cur: null, start: s, n: n };
        if (s < 0) return out;
        var dir = 0, hi = s, lo = s, ext = s, P = out.pivots, last = s;
        for (var i = s + 1; i < n; i++) {
            var x = c[i];
            if (x == null || !(x > 0)) continue;
            last = i;
            if (dir === 0) {
                if (x > c[hi]) hi = i;
                if (x < c[lo]) lo = i;
                if (i === hi && c[hi] >= c[lo] * (1 + thr)) { P.push({ i: lo, kind: 'L', v: c[lo], at: i }); dir = 1; ext = i; }
                else if (i === lo && c[lo] <= c[hi] * (1 - thr)) { P.push({ i: hi, kind: 'H', v: c[hi], at: i }); dir = -1; ext = i; }
            } else if (dir === 1) {
                if (x >= c[ext]) ext = i;
                else if (x <= c[ext] * (1 - thr)) { P.push({ i: ext, kind: 'H', v: c[ext], at: i }); dir = -1; ext = i; }
            } else {
                if (x <= c[ext]) ext = i;
                else if (x >= c[ext] * (1 + thr)) { P.push({ i: ext, kind: 'L', v: c[ext], at: i }); dir = 1; ext = i; }
            }
        }
        if (!P.length) return out;
        if (P[0].i > s) out.legs.push(legOf(c, s, P[0].i, P[0].kind === 'L' ? -1 : 1, thr, true, null, P[0].at));
        for (var k = 0; k + 1 < P.length; k++) out.legs.push(legOf(c, P[k].i, P[k + 1].i, P[k].kind === 'L' ? 1 : -1, thr, false, P[k].at, P[k + 1].at));
        var lp = P[P.length - 1], d = lp.kind === 'L' ? 1 : -1, cur = legOf(c, lp.i, last, d, thr, false, lp.at, null);
        cur.done = false; cur.ext = ext; cur.vExt = c[ext]; cur.retExt = c[ext] / lp.v - 1; cur.fromExt = c[last] / c[ext] - 1;
        cur.turnLevel = d > 0 ? c[ext] * (1 - thr) : c[ext] * (1 + thr);
        cur.turnDist = cur.turnLevel / c[last] - 1;
        out.cur = cur;
        return out;
    }
    /** The direction every day was in (+1 up, −1 down, 0 before the first turn) — for the movement map and trend breadth. */
    function dirAt(sw, n) {
        var d = new Array(n);
        for (var i = 0; i < n; i++) d[i] = 0;
        (sw.legs || []).concat(sw.cur ? [sw.cur] : []).forEach(function (l) { for (var j = l.i0 + 1; j <= l.i1 && j < n; j++) d[j] = l.dir; });
        return d;
    }
    /** Kaplan–Meier: S(t) = the share of moves that lasted more than t sessions; moves still running count as "at least". */
    function survival(obs) {
        var o = (obs || []).filter(function (x) { return x && x.len > 0; }).sort(function (a, z) { return a.len - z.len; });
        var atRisk = o.length, s = 1, steps = [{ t: 0, s: 1 }];
        for (var i = 0; i < o.length;) {
            var L = o[i].len, dn = 0, cn = 0;
            while (i < o.length && o[i].len === L) { if (o[i].done) dn++; else cn++; i++; }
            if (dn && atRisk) { s *= 1 - dn / atRisk; steps.push({ t: L, s: s }); }
            atRisk -= dn + cn;
        }
        return { steps: steps, n: o.length };
    }
    function survAt(sv, t) { var s = 1; for (var i = 0; i < sv.steps.length && sv.steps[i].t <= t; i++) s = sv.steps[i].s; return s; }
    /**
     * How long the move under way may last, from every earlier move the same way (`pool`: legs of all sectors, finished
     * and still running) and this sector's own (`own`): the chance it lasts 10 / 21 / 63 more sessions given its age,
     * the remaining sessions at the 25th / 50th / 75th percentile, the typical length and size, a target at the typical
     * size and how much of a typical move is done. History, not a forecast.
     */
    function trendLife(cur, pool, own) {
        if (!cur) return null;
        var a = cur.len, same = (pool || []).filter(function (l) { return l && l.dir === cur.dir && !l.partial && l !== cur; });
        var doneL = same.filter(function (l) { return l.done !== false; });
        var out = { age: a, n: doneL.length, dir: cur.dir };
        if (doneL.length < 5) { out.few = true; return out; }
        var sv = survival(same.map(function (l) { return { len: l.len, done: l.done !== false }; })), Sa = survAt(sv, a);
        function rem(q) { for (var i = 1; i < sv.steps.length; i++) { var st = sv.steps[i]; if (st.t > a && st.s / Sa <= q + 1e-9) return st.t - a; } return null; }
        out.Sa = Sa;
        if (Sa <= 0.02) out.stretched = true;
        else { out.p10 = survAt(sv, a + 10) / Sa; out.p21 = survAt(sv, a + 21) / Sa; out.p63 = survAt(sv, a + 63) / Sa; out.q25 = rem(0.75); out.med = rem(0.5); out.q75 = rem(0.25); }
        var lens = doneL.map(function (l) { return l.len; }), mags = doneL.map(function (l) { return Math.abs(l.ret) / (l.thr || cur.thr); });
        out.medLen = median(lens); out.q25Len = quant(lens, 0.25); out.q75Len = quant(lens, 0.75);
        out.longer = lens.filter(function (x) { return x > a; }).length / lens.length;
        out.medMag = median(mags);
        out.target = cur.v0 * (1 + cur.dir * Math.min(0.95, out.medMag * cur.thr));
        out.targetDist = out.target / cur.v1 - 1;
        out.used = Math.abs(cur.retExt) / (out.medMag * cur.thr);
        out.reached = cur.dir > 0 ? cur.vExt >= out.target : cur.vExt <= out.target;
        var mine = (own || []).filter(function (l) { return l && l.dir === cur.dir && !l.partial && l.done !== false && l !== cur; });
        out.ownN = mine.length;
        if (mine.length) {
            out.ownMedLen = median(mine.map(function (l) { return l.len; }));
            out.ownMedRet = median(mine.map(function (l) { return l.ret; }));
            out.ownLast = { len: mine[mine.length - 1].len, ret: mine[mine.length - 1].ret };
        }
        return out;
    }
    /**
     * How healthy the move under way is: eight plain signals (room to the turn level, momentum divergence, stretch from
     * the 50-day, the 20-day slope, breadth, rotation, the last week, age against history), each for / against / neutral,
     * weighted into 0–100 with a verdict. `c` = the series the move is on (the price, or the line against Nifty).
     */
    function legHealth(cur, A, life, opts) {
        if (!cur) return null;
        opts = opts || {};
        var c = opts.c || A.P.c, onPrice = !opts.c || opts.c === A.P.c, t = cur.i1, d = cur.dir, thr = cur.thr, sig = [];
        var up = d > 0, word = up ? 'up' : 'down';
        function add(k, w, s, text) { sig.push({ k: k, w: w, s: s, text: text }); }
        // 1. room left before the turn level
        var pb = -d * cur.fromExt, used = pb / thr;
        add('room', 18, used <= 0.25 ? 1 : used <= 0.6 ? 0 : -1,
            used <= 0.05 ? (up ? 'At the high of the move' : 'At the low of the move') + ' — nothing has given way yet' :
                (up ? 'Off its high by ' : 'Up from its low by ') + pc(Math.abs(cur.fromExt)).replace('+', '') + ' — ' + Math.round(Math.min(1, used) * 100) + '% of the way to the turn level ' + num(cur.turnLevel));
        // 2. momentum divergence at the latest extreme
        var R = onPrice ? A.P.rsi : rsiArr(c, 14);
        if (cur.ext - cur.i0 >= 10 && R[cur.ext] != null) {
            var ref = null;
            for (var i = cur.i0; i <= cur.ext - 5; i++) if (R[i] != null && (ref == null || (up ? R[i] > ref : R[i] < ref))) ref = R[i];
            if (ref != null) {
                var div = up ? R[cur.ext] < ref - 5 : R[cur.ext] > ref + 5;
                add('divergence', 15, div ? -1 : 1, div ? (up ? 'Bearish divergence: the latest high came with weaker momentum (RSI ' + R[cur.ext].toFixed(0) + ' vs ' + ref.toFixed(0) + ' earlier)' : 'Bullish divergence: the latest low came with less selling force (RSI ' + R[cur.ext].toFixed(0) + ' vs ' + ref.toFixed(0) + ' earlier)') :
                    'Momentum confirms the latest ' + (up ? 'high' : 'low') + ' (RSI ' + R[cur.ext].toFixed(0) + ')');
            }
        }
        // 3. stretch from the 50-day average
        var S50 = onPrice ? A.P.s50 : smaArr(c, 50), S20 = onPrice ? A.P.s20 : smaArr(c, 20);
        if (S50[t] != null) {
            var gap = c[t] / S50[t] - 1, st = d * gap / thr;
            add('stretch', 12, st > 1.6 ? -1 : st >= 0 ? 1 : -1, st > 1.6 ? 'Stretched: ' + pc(Math.abs(gap)).replace('+', '') + (up ? ' above' : ' below') + ' the 50-day average — moves this far out usually pause' :
                st >= 0 ? 'On the right side of the 50-day average (' + pc(gap) + ')' : 'Already back ' + (up ? 'below' : 'above') + ' the 50-day average (' + pc(gap) + ')');
        }
        // 4. the 20-day slope
        if (S20[t] != null && S20[t - 5] != null) {
            var sl = d * (S20[t] / S20[t - 5] - 1);
            add('slope', 12, sl > 0 ? 1 : -1, sl > 0 ? 'The 20-day average still points ' + word : 'The 20-day average has turned against the move');
        }
        // 5. breadth of its stocks (price moves only)
        if (onPrice && A.M && A.M.length) {
            var b1 = breadthAt(A.M, t), b0 = breadthAt(A.M, t - 10);
            if (b1 && b0) {
                var db = d * (b1.above50 - b0.above50);
                add('breadth', 10, db >= 5 ? 1 : db <= -5 ? -1 : 0, 'Stocks above their 50-day average: ' + b0.above50.toFixed(0) + '% → ' + b1.above50.toFixed(0) + '% in two weeks' + (db >= 5 ? ' — more joining' : db <= -5 ? ' — fewer taking part' : ''));
            }
        }
        // 6. rotation heading
        if (A.rot && A.rot.head && A.rot.head !== 'steady') {
            var momUp = A.rot.head.indexOf('up') === 0, sr = (momUp ? 1 : -1) * d;
            add('rotation', 10, sr, 'Rotation: ' + A.rot.q + ', ' + (HEAD[A.rot.head] || '') + (sr > 0 ? ' — with the move' : ' — against the move'));
        }
        // 7. the last week
        if (c[t - 5]) {
            var w1 = c[t] / c[t - 5] - 1, sw1 = Math.abs(w1) < thr * 0.1 ? 0 : (w1 > 0 ? 1 : -1) * d;
            add('week', 8, sw1, 'Last week ' + pc(w1) + (sw1 > 0 ? ' — still moving ' + word : sw1 < 0 ? ' — against the move' : ' — flat'));
        }
        // 8. age against history
        if (life && !life.few) {
            var sa = life.stretched || life.longer < 0.25 ? -1 : life.longer > 0.6 ? 1 : 0;
            add('age', 15, sa, life.stretched ? 'Older than almost every ' + word + '-move in two years (' + cur.len + ' sessions)' :
                Math.round(life.longer * 100) + '% of past ' + word + '-moves ran longer than this one (' + cur.len + ' sessions so far, typical ' + Math.round(life.medLen) + ')');
        }
        var tw = 0, sum = 0;
        sig.forEach(function (x) { tw += x.w; sum += x.w * x.s; });
        var h = tw ? Math.round(50 + 50 * sum / tw) : null;
        var verdict = h == null ? null : h >= 65 ? { k: 'go', n: 'Likely to continue' } : h >= 45 ? { k: 'mature', n: 'Maturing — watch the turn level' } : { k: 'late', n: 'Late — fragile' };
        return { score: h, verdict: verdict, signals: sig };
    }
    /**
     * Why a turn happened — what the data shows around it (associations, not proof):
     *   market vs sector-specific (beta to Nifty over 120 sessions before the turn), which stocks led and how many joined,
     *   breadth before / after, macro drivers that moved unusually and in the direction that fits the turn, events within
     *   a week (overbought / oversold RSI, a 52-week high / low, 50 / 200-day crosses, the biggest day, the line against
     *   Nifty crossing its average) and other sectors turning at the same time.
     * inp: {days, c, bench, members [{s, n, c}], M (prep'd members, optional), drivers [{s, n, rel, why, c}], peers [{k, n, pivots}]};
     * p = the pivot {i, kind, at}; opts {w: sessions after the turn to measure (10)}.
     */
    function shiftCause(inp, p, opts) {
        opts = opts || {};
        var c = inp.c, bc = inp.bench, n = c.length, w = opts.w || 10, dir = p.kind === 'L' ? 1 : -1, up = dir > 0;
        var i0 = p.i, e = Math.min(n - 1, i0 + Math.max(w, Math.min(21, (p.at || i0) - i0))), span = e - i0;
        var r = c[e] / c[i0] - 1, rb = bc && bc[e] && bc[i0] ? bc[e] / bc[i0] - 1 : null;
        var xs = [], ys = [];
        for (var i = Math.max(1, i0 - 120); i <= i0; i++) if (c[i] && c[i - 1] && bc && bc[i] && bc[i - 1]) { xs.push(bc[i] / bc[i - 1] - 1); ys.push(c[i] / c[i - 1] - 1); }
        var beta = null;
        if (xs.length >= 40) {
            var mx = meanOf(xs), my = meanOf(ys), cv = 0, vx = 0;
            for (var k = 0; k < xs.length; k++) { cv += (xs[k] - mx) * (ys[k] - my); vx += (xs[k] - mx) * (xs[k] - mx); }
            beta = vx ? cv / vx : null;
        }
        var market = beta != null && rb != null ? beta * rb : null, specific = market != null ? r - market : null;
        var share = market != null ? Math.abs(market) / ((Math.abs(market) + Math.abs(specific)) || 1) : null;
        var kind = share == null ? null : share >= 0.65 ? 'market' : share <= 0.35 ? 'sector' : 'mixed';
        // its stocks
        var mem = (inp.members || []).map(function (m) { var a0 = m.c[i0], z = m.c[e]; return a0 && z ? { s: m.s, n: m.n, ret: z / a0 - 1 } : null; }).filter(Boolean);
        var avg = mem.length ? meanOf(mem.map(function (m) { return m.ret; })) : null;
        mem.forEach(function (m) { m.contrib = avg && avg * dir > 0 ? (m.ret / mem.length) / avg : null; });
        mem.sort(function (a, z) { return dir * (z.ret - a.ret); });
        var withT = mem.filter(function (m) { return m.ret * dir > 0; });
        var pos = withT.reduce(function (s, m) { return s + Math.abs(m.ret); }, 0);
        var conc = pos ? (withT.slice(0, 2).reduce(function (s, m) { return s + Math.abs(m.ret); }, 0)) / pos : null;
        var M = inp.M || (inp.members || []).map(function (m) { return prep(m.c); });
        var bBefore = M.length ? breadthAt(M, i0) : null, bAfter = M.length ? breadthAt(M, e) : null;
        // macro drivers
        var drivers = (inp.drivers || []).map(function (dv) {
            var a1 = dv.c[i0], z1 = dv.c[e];
            if (!a1 || z1 == null) return null;
            var mv = z1 / a1 - 1, moves = [];
            for (var j = Math.max(span || 1, i0 - 250); j <= i0; j++) if (dv.c[j] && dv.c[j - (span || 1)]) moves.push(dv.c[j] / dv.c[j - (span || 1)] - 1);
            var sd = moves.length >= 30 ? sdOf(moves) : null, z = sd ? mv / sd : null;
            var fits = dv.rel ? dv.rel * (mv > 0 ? 1 : -1) * dir > 0 : null;
            return { s: dv.s, n: dv.n, rel: dv.rel, why: dv.why, move: mv, z: z, fits: fits, notable: z != null && Math.abs(z) >= 1 };
        }).filter(Boolean).sort(function (a, z) { return Math.abs(z.z || 0) - Math.abs(a.z || 0); });
        // events within a week of the turn
        var P = inp.P || prep(c), ev = [], a0 = Math.max(1, i0 - 5), days = inp.days;
        var dw = function (ix) { return days && days[ix] != null ? dShort(days[ix]) : 'session ' + ix; };
        var ext = null, exI = -1;
        for (var q = Math.max(0, i0 - 5); q <= i0; q++) if (P.rsi[q] != null && (ext == null || (up ? P.rsi[q] < ext : P.rsi[q] > ext))) { ext = P.rsi[q]; exI = q; }
        if (ext != null) {
            if (!up && ext >= 65) ev.push({ k: 'rsi', i: exI, w: ext >= 70 ? 0.6 : 0.35, short: 'RSI ' + ext.toFixed(0) + (ext >= 70 ? ' overbought' : ' stretched'), text: 'RSI reached ' + ext.toFixed(0) + ' at the top — ' + (ext >= 70 ? 'overbought, buyers were exhausted' : 'stretched') });
            if (up && ext <= 35) ev.push({ k: 'rsi', i: exI, w: ext <= 30 ? 0.6 : 0.35, short: 'RSI ' + ext.toFixed(0) + (ext <= 30 ? ' oversold' : ' weak'), text: 'RSI fell to ' + ext.toFixed(0) + ' at the low — ' + (ext <= 30 ? 'oversold, sellers were exhausted' : 'weak, selling was stretched') });
        }
        if (i0 >= 200) {
            if (!up && c[i0] >= maxIn(c, i0 - 249, i0)) ev.push({ k: 'hi52', i: i0, w: 0.5, short: 'topped at a 52-week high', text: 'The top was a new 52-week high — the rally ran out of buyers at the high' });
            if (up && c[i0] <= minIn(c, i0 - 249, i0)) ev.push({ k: 'lo52', i: i0, w: 0.5, short: 'bottomed at a 52-week low', text: 'The low was a new 52-week low — a washout before the turn' });
        }
        [['s50', '50-day', 0.4], ['s200', '200-day', 0.5]].forEach(function (sp) {
            var S = P[sp[0]];
            for (var x = a0; x <= e; x++) {
                if (S[x] == null || S[x - 1] == null || c[x - 1] == null) continue;
                var crossUp = c[x] > S[x] && c[x - 1] <= S[x - 1], crossDn = c[x] < S[x] && c[x - 1] >= S[x - 1];
                if ((up && crossUp) || (!up && crossDn)) {
                    ev.push({ k: 'cross' + sp[0].slice(1), i: x, w: sp[2], short: (up ? 'back above' : 'broke') + ' the ' + sp[1], text: (up ? 'Climbed back above' : 'Broke below') + ' the ' + sp[1] + ' average (' + num(S[x]) + ') on ' + dw(x) });
                    break;
                }
            }
        });
        var dr = [], bigI = -1, big = 0;
        for (var y = Math.max(1, i0 - 120); y < i0; y++) if (c[y] && c[y - 1]) dr.push(c[y] / c[y - 1] - 1);
        var dsd = dr.length >= 30 ? sdOf(dr) : null;
        for (var b = a0; b <= e; b++) if (c[b] && c[b - 1]) { var rr = c[b] / c[b - 1] - 1; if (rr * dir > big) { big = rr * dir; bigI = b; } }
        if (dsd && bigI >= 0 && big / dsd >= 2.5) {
            var bm = bc && bc[bigI] && bc[bigI - 1] ? bc[bigI] / bc[bigI - 1] - 1 : null;
            ev.push({ k: 'bigday', i: bigI, w: 0.5, short: 'a ' + pc(big * dir) + ' day', text: 'Its biggest day: ' + pc(big * dir) + ' on ' + dw(bigI) + (bm != null ? ' (Nifty ' + pc(bm) + ')' : '') + ' — ' + (big / dsd).toFixed(1) + '× a normal day' });
        }
        if (bc) {
            var ratio = c.map(function (v, ix) { return v != null && bc[ix] ? v / bc[ix] : null; }), rs50 = smaArr(ratio, 50);
            for (var z2 = a0; z2 <= e; z2++) {
                if (rs50[z2] == null || rs50[z2 - 1] == null || ratio[z2 - 1] == null) continue;
                if ((up && ratio[z2] > rs50[z2] && ratio[z2 - 1] <= rs50[z2 - 1]) || (!up && ratio[z2] < rs50[z2] && ratio[z2 - 1] >= rs50[z2 - 1])) {
                    ev.push({ k: 'rsline', i: z2, w: 0.45, short: up ? 'started beating Nifty' : 'started trailing Nifty', text: (up ? 'Started beating Nifty again' : 'Started trailing Nifty') + ' — the line against Nifty crossed its 50-day average on ' + dw(z2) });
                    break;
                }
            }
        }
        // other sectors turning the same way within a week
        var peers = (inp.peers || []).filter(function (pp) { return (pp.pivots || []).some(function (x) { return x.kind === p.kind && Math.abs(x.i - i0) <= 5; }); }).map(function (pp) { return pp.n; });
        // reasons, strongest first
        var R = [];
        if (kind === 'market') R.push({ k: 'market', w: 0.9, short: 'Market-wide', text: (up ? 'Turned up' : 'Turned down') + ' with the whole market — Nifty ' + pc(rb) + ' in the same ' + span + ' sessions; with its usual sensitivity (beta ' + beta.toFixed(2) + ') that explains about ' + Math.round(share * 100) + '% of the move' });
        else if (kind === 'sector') R.push({ k: 'sector', w: 0.95, short: 'Sector-specific', text: 'Its own move — the sector ' + pc(r) + ' while Nifty ' + pc(rb) + ' over ' + span + ' sessions: about ' + Math.round((1 - share) * 100) + '% of the move was the sector itself' });
        else if (kind === 'mixed') R.push({ k: 'mixed', w: 0.7, short: 'Part market, part sector', text: 'Part market, part sector: Nifty ' + pc(rb) + ' explains about ' + Math.round(share * 100) + '%, the rest (' + pc(specific) + ') was the sector itself' });
        if (mem.length >= 3) {
            var sh = withT.length / mem.length, nm = function (m) { return m.n + ' ' + pc(m.ret); };
            if (sh >= 0.75) R.push({ k: 'broad', w: 0.7, short: withT.length + '/' + mem.length + ' stocks', text: withT.length + ' of ' + mem.length + ' stocks turned ' + (up ? 'up' : 'down') + ' with it — a broad move (led by ' + withT.slice(0, 2).map(nm).join(', ') + ')' });
            else if (conc != null && conc >= 0.6 && withT.length) R.push({ k: 'narrow', w: 0.75, short: 'led by ' + withT[0].n, text: 'Driven by a few stocks: ' + withT.slice(0, 2).map(nm).join(', ') + ' — only ' + withT.length + ' of ' + mem.length + ' moved with it' });
            else R.push({ k: 'members', w: 0.45, short: withT.length + '/' + mem.length + ' stocks', text: withT.length + ' of ' + mem.length + ' stocks moved with the turn' + (withT.length ? '; the biggest: ' + withT.slice(0, 2).map(nm).join(', ') : '') });
        }
        drivers.filter(function (x) { return x.notable && x.fits; }).slice(0, 2).forEach(function (x) {
            R.push({ k: 'driver', w: Math.min(0.85, 0.3 + Math.abs(x.z) * 0.15), short: x.n + ' ' + pc(x.move), text: x.n + ' ' + pc(x.move) + ' (' + Math.abs(x.z).toFixed(1) + '× a normal ' + span + '-session move) — ' + x.why });
        });
        ev.forEach(function (x) { R.push(x); });
        if (peers.length) R.push({ k: 'peers', w: peers.length >= 3 ? 0.55 : 0.3, short: 'with ' + peers.length + ' other sector' + (peers.length > 1 ? 's' : ''), text: 'Not alone: ' + peers.length + ' other sector' + (peers.length > 1 ? 's' : '') + ' turned ' + (up ? 'up' : 'down') + ' within a week (' + peers.slice(0, 4).join(', ') + (peers.length > 4 ? ' …' : '') + ')' });
        R.sort(function (a, z) { return z.w - a.w; });
        var first = R.filter(function (x) { return x.k === kind; })[0], rest = R.filter(function (x) { return x !== first; }).slice(0, 2);
        var headline = (first ? [first.short] : []).concat(rest.map(function (x) { return x.short; })).join(' · ');
        return {
            p: p, dir: dir, i0: i0, e: e, span: span, ret: r, nifty: rb, beta: beta, market: market, specific: specific, share: share, kind: kind,
            members: { n: mem.length, with: withT.length, list: mem, conc: conc }, breadth: { before: bBefore ? bBefore.above50 : null, after: bAfter ? bAfter.above50 : null },
            drivers: drivers, events: ev, peers: peers, reasons: R, headline: headline
        };
    }
    /** Days on which many sectors turned the same way within `win` sessions (≥ `minShare` of them and at least 3). */
    function marketTurns(list, n, win, minShare) {
        win = win || 5; minShare = minShare || 0.35;
        var tot = list.length, out = [];
        if (!tot) return out;
        ['L', 'H'].forEach(function (kind) {
            var cand = [];
            for (var i = 0; i < n; i++) {
                var secs = [], idx = [];
                list.forEach(function (x) {
                    var hit = (x.pivots || []).filter(function (q) { return q.kind === kind && q.i >= i && q.i < i + win; })[0];
                    if (hit) { secs.push(x.k); idx.push(hit.i); }
                });
                if (secs.length >= 3 && secs.length / tot >= minShare) cand.push({ i: Math.round(median(idx)), kind: kind, dir: kind === 'L' ? 1 : -1, n: secs.length, share: secs.length / tot, secs: secs });
            }
            cand.sort(function (a, z) { return z.n - a.n || a.i - z.i; });
            var acc = [];
            cand.forEach(function (cn) { if (!acc.some(function (a) { return Math.abs(a.i - cn.i) < win * 2; })) acc.push(cn); });
            out = out.concat(acc);
        });
        return out.sort(function (a, z) { return a.i - z.i; });
    }
    /** The growth score over time (lite analysis every `step` sessions, completed weeks only) — [{i, s, q}]. */
    function scoreSeries(inp, from, step) {
        var n = inp.days.length, P = inp.P || prep(inp.c), B = inp.B || prep(inp.bench);
        var M = inp.M || (inp.members || []).map(function (x) { return prep(x.c); }), W = inp.W || weekEnds(inp.days).slice(0, -1), out = [];
        step = step || 1;
        var at = function (t) { var A = analyse({ days: inp.days, P: P, B: B, M: M, W: W }, { at: t, lite: true, live: true }); if (A && A.score != null) out.push({ i: t, s: A.score, q: A.rot ? A.rot.q : '' }); };
        for (var t = Math.max(200, from || 0); t < n; t += step) at(t);
        if (n - 1 >= 200 && (!out.length || out[out.length - 1].i !== n - 1)) at(n - 1);
        return out;
    }
    /** One line for the AI / exports. */
    function movementLine(sec, sw, life, health, days, mode) {
        var cur = sw && sw.cur;
        if (!cur) return sec.n + (mode === 'rel' ? ' vs Nifty' : '') + ': no clear move yet';
        var dd = function (ix) { return days && days[ix] != null ? dayStr(days[ix]) : 'session ' + ix; };
        var last = sw.pivots.length > 1 ? sw.pivots[sw.pivots.length - 2] : null;
        return sec.n + (mode === 'rel' ? ' vs Nifty' : '') + ': ' + (cur.dir > 0 ? 'UP' : 'DOWN') + '-move since ' + dd(cur.i0) + ' (confirmed ' + dd(cur.at0) + ', ' + cur.len + ' sessions, ' + pc(cur.ret) + ', ' + (cur.dir > 0 ? 'high ' : 'low ') + num(cur.vExt) + ')' +
            '; turn level ' + num(cur.turnLevel) + ' (' + pc(cur.turnDist) + ' away)' + (last ? '; before that ' + (last.kind === 'H' ? 'a fall' : 'a rise') + ' from ' + dd(last.i) : '') +
            (life && !life.few ? '; moves like it lasted a median ' + Math.round(life.medLen) + ' sessions, ' + (life.stretched ? 'this one is older than almost all' : Math.round(life.longer * 100) + '% ran longer than this one, median ' + (life.med == null ? 'many' : life.med) + ' more sessions') : '') +
            (health && health.score != null ? '; health ' + health.score + '/100 (' + health.verdict.n + ')' : '');
    }

    // ─────────────── seasonality: the same month in every year ───────────────
    var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var SEASON = {
        tail2: { n: 'Strong tailwind', tone: 2, why: 'up in at least 4 of 5 years, by 1%+ on average' },
        tail: { n: 'Tailwind', tone: 1, why: 'up in most years, by 0.5%+ on average' },
        mixed: { n: 'Mixed', tone: 0, why: 'no reliable pattern — up some years, down others' },
        head: { n: 'Headwind', tone: -1, why: 'down in most years, by 0.5%+ on average' },
        head2: { n: 'Strong headwind', tone: -2, why: 'down in at least 4 of 5 years, by 1%+ on average' },
        few: { n: 'Too few years', tone: 0, why: 'fewer than 3 years of this month in the prices' }
    };
    function ymOf(day) { var d = new Date(day * DAY); return d.getUTCFullYear() * 12 + d.getUTCMonth(); }
    /** The series against Nifty (100 × sector / Nifty) — its monthly change is the sector's lead over the market. */
    function relOf(c, bench) { return c.map(function (v, i) { return v != null && bench && bench[i] ? 100 * v / bench[i] : null; }); }
    /** Equal-weight index that chains the daily returns of the members trading on both days — members may join or leave. */
    function chainIndex(cols, minShare) {
        var k = cols.length, n = k ? cols[0].length : 0, out = new Array(n), started = false;
        var need = k < 2 ? 1 : Math.max(2, Math.ceil((minShare == null ? 0.4 : minShare) * k));
        for (var i = 0; i < n; i++) {
            if (!started) {
                var have = 0;
                for (var j = 0; j < k; j++) if (cols[j][i] != null) have++;
                out[i] = have >= need && have ? 100 : null;
                started = out[i] != null;
                continue;
            }
            var sum = 0, cnt = 0;
            for (var q = 0; q < k; q++) { var a = cols[q][i - 1], b = cols[q][i]; if (a != null && b != null && a > 0) { sum += b / a - 1; cnt++; } }
            out[i] = out[i - 1] * (1 + (cnt ? sum / cnt : 0));
        }
        return out;
    }
    /** `late` wherever it has values; before its first value `early`, scaled to meet it (another base, a split, a basket before the index). */
    function spliceArr(early, late) {
        if (!late) return early ? early.slice() : null;
        if (!early) return late.slice();
        var f = -1;
        for (var i = 0; i < late.length; i++) if (late[i] != null) { f = i; break; }
        if (f < 0) return early.slice();
        var out = late.slice(), base = null;
        for (var j = f; j >= 0 && j >= f - 5; j--) if (early[j] != null) { base = early[j]; break; }
        if (base == null || !base) return out;
        var sc = late[f] / base;
        for (var k = 0; k < f; k++) out[k] = early[k] == null ? null : early[k] * sc;
        return out;
    }
    /**
     * Every calendar month of an aligned series: base = the last close before the month (within 10 days), ret = the last
     * close in it / base − 1, path = each trading day's close / base − 1, complete = today is in a later month.
     */
    function monthTable(days, c, today) {
        var list = [], cur = null, todayYm = today == null ? null : ymOf(today);
        for (var i = 0; i < days.length; i++) {
            var ym = ymOf(days[i]);
            if (!cur || cur.ym !== ym) { cur = { ym: ym, y: Math.floor(ym / 12), m: ym % 12, a: i, b: i }; list.push(cur); }
            else cur.b = i;
        }
        var out = [], by = {};
        list.forEach(function (x, j) {
            var base = x.a - 1;
            while (base >= 0 && c[base] == null) base--;
            if (base < 0 || days[x.a] - days[base] > 10) return;
            var last = x.b;
            while (last >= x.a && c[last] == null) last--;
            if (last < x.a) return;
            var path = [];
            for (var k = x.a; k <= x.b; k++) path.push(c[k] == null ? null : c[k] / c[base] - 1);
            x.base = base; x.path = path; x.days = x.b - x.a + 1; x.ret = c[last] / c[base] - 1;
            x.complete = todayYm == null ? j < list.length - 1 : x.ym < todayYm;
            out.push(x); by[x.y + '-' + x.m] = x;
        });
        return { list: out, by: by };
    }
    function seasonLabel(st) {
        if (!st || st.n < 3) return Object.assign({ k: 'few' }, SEASON.few);
        var share = st.hits / st.n, k = 'mixed';
        if (share >= 0.8 && st.avg >= 0.01) k = 'tail2';
        else if (share >= 0.6 && st.avg >= 0.005) k = 'tail';
        else if (share <= 0.2 && st.avg <= -0.01) k = 'head2';
        else if (share <= 0.4 && st.avg <= -0.005) k = 'head';
        return Object.assign({ k: k }, SEASON[k]);
    }
    /** One month over the years it covers: average, median, years up, best / worst, spread, the average path through the month. */
    function seasonStats(cells) {
        var r = cells.map(function (x) { return x.ret; }), n = r.length;
        if (!n) return { n: 0, hits: 0, label: seasonLabel(null), avgPath: [], loPath: [], hiPath: [] };
        var best = cells[0], worst = cells[0];
        cells.forEach(function (x) { if (x.ret > best.ret) best = x; if (x.ret < worst.ret) worst = x; });
        var avg = meanOf(r), sd = sdOf(r), maxLen = 0;
        cells.forEach(function (x) { maxLen = Math.max(maxLen, x.path.length); });
        var avgPath = [], loPath = [], hiPath = [];
        for (var k = 0; k < maxLen; k++) {
            var v = cells.map(function (x) { return x.path[k]; }).filter(function (q) { return q != null; });
            if (v.length < Math.ceil(n / 2)) break;
            avgPath.push(meanOf(v)); loPath.push(Math.min.apply(null, v)); hiPath.push(Math.max.apply(null, v));
        }
        var st = { n: n, avg: avg, med: median(r), hits: r.filter(function (v) { return v > 0; }).length, sd: sd, t: sd ? avg / (sd / Math.sqrt(n)) : null,
            best: { y: best.y, ret: best.ret }, worst: { y: worst.y, ret: worst.ret }, avgPath: avgPath, loPath: loPath, hiPath: hiPath };
        st.label = seasonLabel(st);
        return st;
    }
    /**
     * One month (0 = January) in the last `years` years it is complete, plus the same month this year while it runs
     * (`cur`, not counted): where it is now against the usual path at the same trading day (`usual`, `gap`).
     */
    function seasonMonth(tab, month, years) {
        var all = tab.list.filter(function (x) { return x.m === month; });
        var done = all.filter(function (x) { return x.complete; }), cells = done.slice(-Math.max(1, years || 5));
        var st = seasonStats(cells), cur = all.filter(function (x) { return !x.complete; })[0] || null, now = null;
        if (cur) {
            var k = cur.path.length - 1;
            while (k >= 0 && cur.path[k] == null) k--;
            var usual = k >= 0 && st.avgPath[Math.min(k, st.avgPath.length - 1)];
            now = { y: cur.y, m: cur.m, a: cur.a, b: cur.b, ret: cur.ret, path: cur.path, day: k + 1, usual: usual == null || usual === false ? null : usual, gap: usual == null || usual === false ? null : cur.ret - usual };
        }
        return { month: month, cells: cells, cur: now, st: st };
    }
    /** The twelve months, each over its last `years` complete years. */
    function seasonYear(tab, years) {
        var out = [];
        for (var m = 0; m < 12; m++) out.push(seasonMonth(tab, m, years));
        return out;
    }
    /** The years a month view covers: the last `years` complete occurrences of the month before `today`. */
    function seasonYears(month, years, today) {
        var t = ymOf(today), y = Math.floor(t / 12), last = month < t % 12 ? y : y - 1, out = [];
        for (var i = years - 1; i >= 0; i--) out.push(last - i);
        return out;
    }
    function seasonLine(sec, sm, mode) {
        var st = sm.st, name = MONTHS_LONG[sm.month];
        if (!st.n) return sec.n + ' in ' + name + ': no years in the prices';
        var hits = sm.cells.map(function (x) { return x.y + ' ' + pc(x.ret); }).join(', ');
        return sec.n + (mode === 'rel' ? ' vs Nifty' : '') + ' in ' + name + ', last ' + st.n + ' years: up ' + st.hits + ' of ' + st.n + ', average ' + pc(st.avg) + ', median ' + pc(st.med) +
            ' (' + hits + ') — ' + st.label.n + (sm.cur ? '; this year so far ' + pc(sm.cur.ret) + ' after ' + sm.cur.day + ' sessions' + (sm.cur.usual != null ? ' vs the usual ' + pc(sm.cur.usual) + ' by then' : '') : '');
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
        rsTurn: 'Starts beating Nifty (1-month)',
        turnUp: 'Movement turns up',
        turnDown: 'Movement turns down'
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
            case 'turnUp': case 'turnDown': {
                var sw = A.mvs && A.mvs[(a.mode || 'abs') + ':' + (a.sens || 'normal')];
                return sw && sw.cur ? sw.cur.dir === (a.type === 'turnUp' ? 1 : -1) : null;
            }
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
            case 'turnUp': case 'turnDown': return 'Turns ' + (a.type === 'turnUp' ? 'up' : 'down') + (a.mode === 'rel' ? ' against Nifty' : '') + (a.sens && a.sens !== 'normal' ? ' (' + (SENS_NAMES[a.sens] || a.sens).toLowerCase() + ' swings)' : '');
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
        alertCond: alertCond, alertEval: alertEval, alertLabel: alertLabel, sectorLine: sectorLine, triggerLines: triggerLines, pc: pc, num: num,
        SENS: SENS, SENS_NAMES: SENS_NAMES, dShort: dShort, median: median, quant: quant, turnThreshold: turnThreshold, swings: swings, dirAt: dirAt,
        survival: survival, survAt: survAt, trendLife: trendLife, legHealth: legHealth, shiftCause: shiftCause, marketTurns: marketTurns,
        scoreSeries: scoreSeries, movementLine: movementLine,
        MONTHS: MONTHS, MONTHS_LONG: MONTHS_LONG, SEASON: SEASON, ymOf: ymOf, relOf: relOf, chainIndex: chainIndex, spliceArr: spliceArr, monthTable: monthTable,
        seasonLabel: seasonLabel, seasonStats: seasonStats, seasonMonth: seasonMonth, seasonYear: seasonYear, seasonYears: seasonYears, seasonLine: seasonLine
    };
});
