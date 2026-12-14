using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace WMSApp
{
    /// <summary>
    /// Live prices of a connected trading account for Internet Search › Buy &amp; sell (internetsearch/is-live.js) — "broker*" actions on the
    /// same reply (brokerResponse). Read-only: last price + previous close, never an order.
    ///   brokerQuotes      {id, syms ["RELIANCE.NS", "^NSEI" …]} → {ok, broker, quotes {sym: {ltp, prev, t}}, missing [], ms, master}
    ///                     | {ok:false, expired | noData | rate | unsupported, error}. One call per account per 0.9 s at most (Kite and Dhan
    ///                     allow 1 a second) — a faster ask gets the last answer again (cached: true).
    ///                     Zerodha GET /quote/ohlc (Kite Connect plan; the free Personal plan has no prices), Upstox GET /v3/market-quote/ltp,
    ///                     FYERS GET /data/quotes, Angel One POST /market/v1/quote (OHLC), Dhan POST /v2/marketfeed/ohlc (Data API plan).
    ///                     ICICI Breeze answers one stock per call: not used (the page falls back to Yahoo).
    ///   brokerLiveStart   {id, syms} → a market-data stream for the account (Kite binary, Upstox v3 protobuf, Angel SmartStream, Dhan feed),
    ///                     seeded with one brokerQuotes; the same set again keeps the running stream.
    ///   brokerLiveTicks   {id} → {ok, state connecting | live | reconnecting | error | stopped, error, ticks {sym: {ltp, prev, t}}, lastTick, reconnects}
    ///   brokerLiveStop    {id} | {} (every stream)
    /// Instrument lists (Upstox, Angel One, Dhan: stock code → the broker's key) are downloaded once a day into
    /// %APPDATA%\GraysWMS\Brokers\master_{broker}.json. Kite needs none: its quote answer carries the token the stream subscribes.
    /// </summary>
    public partial class Form1
    {
        private static readonly ConcurrentDictionary<string, BrokerFeed> _bkFeeds = new ConcurrentDictionary<string, BrokerFeed>(StringComparer.Ordinal);
        private static readonly ConcurrentDictionary<string, long> _bkKiteTok = new ConcurrentDictionary<string, long>(StringComparer.OrdinalIgnoreCase);
        private static readonly ConcurrentDictionary<string, Task<Dictionary<string, string>>> _bkMasterTasks = new ConcurrentDictionary<string, Task<Dictionary<string, string>>>();
        private static readonly ConcurrentDictionary<string, (string day, Dictionary<string, string> map)> _bkMasterMem = new ConcurrentDictionary<string, (string, Dictionary<string, string>)>();
        private static readonly ConcurrentDictionary<string, DateTime> _bkMasterFail = new ConcurrentDictionary<string, DateTime>();
        private static readonly ConcurrentDictionary<string, (long at, string sig, object answer)> _bkQuoteLast = new ConcurrentDictionary<string, (long, string, object)>();
        private static readonly ConcurrentDictionary<string, BkQuoteStat> _bkQuoteStats = new ConcurrentDictionary<string, BkQuoteStat>();
        private sealed class BkQuoteStat { public int Calls, Fails; public string Last, LastError, Broker; public long Ms; }
        private static readonly HttpClient _bkDl = new HttpClient(new HttpClientHandler { AllowAutoRedirect = true, AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate | DecompressionMethods.Brotli })
        { Timeout = TimeSpan.FromMinutes(4) };

        private static readonly Dictionary<string, string> BK_MASTER_URL = new Dictionary<string, string>
        {
            ["upstox"] = "https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz",
            ["angel"] = "https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json",
            ["dhan"] = "https://images.dhan.co/api-data/api-scrip-master.csv"
        };
        private static readonly string[] BK_LIVE_REST = { "zerodha", "upstox", "fyers", "angel", "dhan" };
        private static readonly string[] BK_LIVE_STREAM = { "zerodha", "upstox", "angel", "dhan" };

        private sealed class BkLiveAcct { public string Id, Broker, Key, Tok, ClientId, FeedTok; }
        private static object BkLiveLoad(string id, out BkLiveAcct a)
        {
            a = null;
            lock (_bkLock)
            {
                var x = BrokerAcct(BrokerAll(), id);
                if (x == null) return new { ok = false, error = "No such account." };
                a = new BkLiveAcct { Id = id, Broker = BkS(x, "broker"), Key = BkSecret(x, "apiKey"), Tok = BkSecret(x, "token"), ClientId = BkS(x, "clientId"), FeedTok = BkSecret(x, "feedToken") };
                if (DateTime.TryParse(BkS(x, "expiresAt"), null, System.Globalization.DateTimeStyles.RoundtripKind, out var exp) && exp.ToUniversalTime() < DateTime.UtcNow)
                    return new { ok = false, expired = true, error = "The session has ended — sign in again." };
            }
            if (string.IsNullOrEmpty(a.Tok)) return new { ok = false, expired = true, error = a.Broker == "dhan" ? "No access token — paste a new one (Edit)." : "Not signed in — press Sign in." };
            return null;
        }
        private static List<string> BkSyms(JsonElement root)
        {
            var o = new List<string>();
            if (root.TryGetProperty("syms", out var arr) && arr.ValueKind == JsonValueKind.Array)
                foreach (var e in arr.EnumerateArray())
                    if (e.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(e.GetString()) && o.Count < 600) o.Add(e.GetString().Trim());
            return o.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        }
        private static string BkName(string broker) => BROKER_DEFS.TryGetValue(broker ?? "", out var d) ? d.Name : broker;

        // ─────────────── quotes (REST) ───────────────
        private async Task<object> BrokerQuotesAsync(JsonElement root)
        {
            string id = WebStr(root, "id");
            var syms = BkSyms(root);
            var fail = BkLiveLoad(id, out var a); if (fail != null) return fail;
            if (Array.IndexOf(BK_LIVE_REST, a.Broker) < 0)
                return new { ok = false, unsupported = true, error = BkName(a.Broker) + "'s API gives one stock per call — prices for this account come from Yahoo." };
            string sig = string.Join(",", syms.OrderBy(s => s, StringComparer.OrdinalIgnoreCase));
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (_bkQuoteLast.TryGetValue(id, out var last) && now - last.at < 900 && last.sig == sig) return last.answer;
            var r = await BkQuotesCoreAsync(a, syms, 20);
            _bkQuoteLast[id] = (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), sig, r.Answer);
            return r.Answer;
        }

        private sealed class BkQuotesResult { public object Answer; public Dictionary<string, LiveQuote> Quotes; public bool Ok; public Dictionary<string, string> KeyToSym = new Dictionary<string, string>(StringComparer.Ordinal); }

        /// <summary>One round of quotes for the symbols (in batches the broker accepts) → the answer for the page + the quotes by symbol.</summary>
        private async Task<BkQuotesResult> BkQuotesCoreAsync(BkLiveAcct a, List<string> syms, int masterWait)
        {
            var sw = Stopwatch.StartNew();
            var res = new BkQuotesResult { Quotes = new Dictionary<string, LiveQuote>(StringComparer.OrdinalIgnoreCase) };
            var insts = syms.Select(BrokerLive.Parse).Where(x => x != null).ToList();
            Dictionary<string, string> master = null; string masterState = null;
            if (BK_MASTER_URL.ContainsKey(a.Broker) && insts.Any(i => i.Index == null))
            {
                var m = await BkMasterAsync(a.Broker, masterWait);
                master = m.map; masterState = m.state;
            }
            var batches = new List<(HttpRequestMessage req, string what, Dictionary<string, string> k2s)>();
            switch (a.Broker)
            {
                case "zerodha":
                    foreach (var chunk in insts.Chunk(500))
                    {
                        var k2s = chunk.ToDictionary(BrokerLive.KiteKey, i => i.Sym, StringComparer.Ordinal);
                        var req = new HttpRequestMessage(HttpMethod.Get, "https://api.kite.trade/quote/ohlc?" + string.Join("&", k2s.Keys.Select(k => "i=" + Uri.EscapeDataString(k))));
                        req.Headers.TryAddWithoutValidation("X-Kite-Version", "3"); req.Headers.TryAddWithoutValidation("Authorization", "token " + a.Key + ":" + a.Tok);
                        batches.Add((req, "/quote/ohlc", k2s));
                    }
                    break;
                case "fyers":
                    foreach (var chunk in insts.Select(i => (i, k: BrokerLive.FyersKey(i))).Where(x => x.k != null).Chunk(50))
                    {
                        var k2s = chunk.ToDictionary(x => x.k, x => x.i.Sym, StringComparer.Ordinal);
                        var req = new HttpRequestMessage(HttpMethod.Get, "https://api-t1.fyers.in/data/quotes?symbols=" + string.Join(",", k2s.Keys.Select(Uri.EscapeDataString)));
                        req.Headers.TryAddWithoutValidation("Authorization", a.Key + ":" + a.Tok);
                        batches.Add((req, "/data/quotes", k2s));
                    }
                    break;
                case "upstox":
                    foreach (var chunk in insts.Select(i => (i, k: BrokerLive.UpstoxKey(i, master))).Where(x => x.k != null).Chunk(450))
                    {
                        var k2s = chunk.GroupBy(x => x.k).ToDictionary(g => g.Key, g => g.First().i.Sym, StringComparer.Ordinal);
                        var req = new HttpRequestMessage(HttpMethod.Get, "https://api.upstox.com/v3/market-quote/ltp?instrument_key=" + string.Join(",", k2s.Keys.Select(Uri.EscapeDataString)));
                        req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + a.Tok); req.Headers.TryAddWithoutValidation("Accept", "application/json");
                        batches.Add((req, "/v3/market-quote/ltp", k2s));
                    }
                    break;
                case "angel":
                    foreach (var chunk in insts.Select(i => (i, k: BrokerLive.AngelKey(i, master))).Where(x => x.k.tok != null).Chunk(50))
                    {
                        var k2s = chunk.GroupBy(x => x.k.ex + ":" + x.k.tok).ToDictionary(g => g.Key, g => g.First().i.Sym, StringComparer.Ordinal);
                        var body = new JsonObject { ["mode"] = "OHLC", ["exchangeTokens"] = new JsonObject() };
                        foreach (var g in chunk.GroupBy(x => x.k.ex)) body["exchangeTokens"][g.Key] = new JsonArray(g.Select(x => (JsonNode)x.k.tok).Distinct().ToArray());
                        var req = new HttpRequestMessage(HttpMethod.Post, "https://apiconnect.angelone.in/rest/secure/angelbroking/market/v1/quote/") { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") };
                        BkAngelHeaders(req, a);
                        batches.Add((req, "/market/v1/quote", k2s));
                    }
                    break;
                case "dhan":
                    foreach (var chunk in insts.Select(i => (i, k: BrokerLive.DhanKey(i, master))).Where(x => x.k.id != null).Chunk(900))
                    {
                        var k2s = chunk.GroupBy(x => x.k.seg + ":" + x.k.id).ToDictionary(g => g.Key, g => g.First().i.Sym, StringComparer.Ordinal);
                        var body = new JsonObject();
                        foreach (var g in chunk.GroupBy(x => x.k.seg)) body[g.Key] = new JsonArray(g.Select(x => (JsonNode)long.Parse(x.k.id, System.Globalization.CultureInfo.InvariantCulture)).ToArray());
                        var req = new HttpRequestMessage(HttpMethod.Post, "https://api.dhan.co/v2/marketfeed/ohlc") { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") };
                        req.Headers.TryAddWithoutValidation("access-token", a.Tok); req.Headers.TryAddWithoutValidation("client-id", a.ClientId ?? "");
                        req.Headers.TryAddWithoutValidation("Accept", "application/json");
                        batches.Add((req, "/v2/marketfeed/ohlc", k2s));
                    }
                    break;
            }
            foreach (var (req, what, k2s) in batches)
            {
                foreach (var kv in k2s) res.KeyToSym[kv.Key] = kv.Value;
                int status; JsonNode node; string text;
                try { (status, node, text) = await BkSendAsync(req, a.Id, a.Broker, "quotes", what, true); }
                catch (TaskCanceledException) { return BkQuoteDone(res, a, sw, new { ok = false, error = BkName(a.Broker) + " did not answer within 30 seconds." }); }
                catch (HttpRequestException ex) { return BkQuoteDone(res, a, sw, new { ok = false, error = BkName(a.Broker) + " could not be reached: " + BkScrub(ex.Message, a.Key, a.Tok) }); }
                var f = BkQuoteFailure(a, status, node, text);
                if (f != null) return BkQuoteDone(res, a, sw, f);
                var q = a.Broker switch
                {
                    "zerodha" => BrokerLive.KiteOhlc(node, k2s, _bkKiteTok),
                    "fyers" => BrokerLive.Fyers(node, k2s),
                    "upstox" => BrokerLive.Upstox(node, k2s),
                    "angel" => BrokerLive.Angel(node, k2s),
                    _ => BrokerLive.Dhan(node, k2s)
                };
                foreach (var kv in q) res.Quotes[kv.Key] = kv.Value;
            }
            res.Ok = true;
            var missing = syms.Where(s => !res.Quotes.ContainsKey(s)).ToList();
            string note = masterState != null && masterState != "ready" ? (masterState == "loading" ? "Getting " + BkName(a.Broker) + "'s list of instruments (once a day) — stocks come in a moment."
                : masterState.StartsWith("stale", StringComparison.Ordinal) ? "Using yesterday's list of instruments (" + masterState + ")." : "The list of instruments could not be read: " + masterState) : null;
            return BkQuoteDone(res, a, sw, new
            {
                ok = true, broker = a.Broker, quotes = res.Quotes.ToDictionary(kv => kv.Key, kv => new { ltp = kv.Value.Ltp, prev = kv.Value.Prev, t = kv.Value.T }),
                missing, ms = sw.ElapsedMilliseconds, master = masterState, note
            });
        }
        private static BkQuotesResult BkQuoteDone(BkQuotesResult r, BkLiveAcct a, Stopwatch sw, object answer)
        {
            r.Answer = answer;
            var st = _bkQuoteStats.GetOrAdd(a.Id, _ => new BkQuoteStat());
            lock (st)
            {
                st.Calls++; st.Broker = a.Broker; st.Ms = sw.ElapsedMilliseconds; st.Last = DateTime.Now.ToString("HH:mm:ss");
                if (!r.Ok) { st.Fails++; st.LastError = JsonSerializer.SerializeToNode(answer)?["error"]?.ToString(); }
            }
            return r;
        }
        private static void BkAngelHeaders(HttpRequestMessage req, BkLiveAcct a)
        {
            req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + a.Tok); req.Headers.TryAddWithoutValidation("Accept", "application/json");
            req.Headers.TryAddWithoutValidation("X-UserType", "USER"); req.Headers.TryAddWithoutValidation("X-SourceID", "WEB");
            var (ip, mac) = BkLocalIpMac();
            req.Headers.TryAddWithoutValidation("X-ClientLocalIP", ip); req.Headers.TryAddWithoutValidation("X-ClientPublicIP", ip);
            req.Headers.TryAddWithoutValidation("X-MACAddress", mac); req.Headers.TryAddWithoutValidation("X-PrivateKey", a.Key);
        }

        /// <summary>A refused quote call as the page needs it: the session ended (expired), the plan has no prices (noData), too fast (rate).</summary>
        private object BkQuoteFailure(BkLiveAcct a, int status, JsonNode node, string text)
        {
            string et = (node?["error_type"] ?? node?["errorType"] ?? node?["errorcode"] ?? node?["errorCode"] ?? node?["code"])?.ToString() ?? "";
            string ec = (node?["errorCode"] ?? node?["errorcode"] ?? node?["code"])?.ToString() ?? "";
            bool apiError = (node?["status"] is JsonValue sv && ((sv.TryGetValue<string>(out var ss) && ss == "error") || (sv.TryGetValue<bool>(out var sb) && !sb)))
                || node?["s"]?.ToString() == "error";
            if (status < 400 && !apiError && node != null) return null;
            string msg = BkScrub(BkErr(status, node, text), a.Key, a.Tok);
            if (status == 401 || et == "TokenException" || ec == "DH-901" || ec == "AG8001" || ec == "AG8002" || ec == "-16" || ec == "-15" || ec == "-8"
                || (BkSaysExpired(node) && et != "PermissionException" && ec != "DH-902"))
                return BkExpired(a.Id, msg);
            if (status == 429 || ec == "DH-904" || et == "NetworkException" && Regex.IsMatch(msg, "too many|rate", RegexOptions.IgnoreCase) || ec == "-429")
                return new { ok = false, rate = true, error = BkName(a.Broker) + " asks to slow down (too many requests) — the next try is in a moment." };
            if (status == 403 || et == "PermissionException" || ec == "DH-902" || Regex.IsMatch(msg, "permission|subscri|not enabled|data api|market data", RegexOptions.IgnoreCase))
                return new { ok = false, noData = true, error = BkNoData(a.Broker) + " (" + msg + ")" };
            return new { ok = false, status, error = BkName(a.Broker) + ": " + msg };
        }
        private static string BkNoData(string broker) => broker switch
        {
            "zerodha" => "This Kite Connect app has no market data — the free Personal plan does not include prices, the Connect plan (₹500 a month) does",
            "dhan" => "Dhan's Data API is not switched on for this account — it is a paid add-on in web.dhan.co › DhanHQ Trading APIs",
            _ => BkName(broker) + " does not give market prices to this app"
        };

        // ─────────────── instrument lists ───────────────
        private static string BkIstDay() => (DateTime.UtcNow + TimeSpan.FromMinutes(330)).ToString("yyyy-MM-dd");
        private static string BkMasterFile(string broker) => Path.Combine(Path.GetDirectoryName(BrokerFile()), "master_" + broker + ".json");

        /// <summary>The broker's stock code → instrument key: from memory, else the file of today, else downloaded (waiting at most waitS).</summary>
        private static async Task<(Dictionary<string, string> map, string state)> BkMasterAsync(string broker, int waitS)
        {
            string day = BkIstDay();
            if (_bkMasterMem.TryGetValue(broker, out var mem) && mem.day == day) return (mem.map, "ready");
            Dictionary<string, string> old = mem.map;
            try
            {
                string f = BkMasterFile(broker);
                if (old == null && File.Exists(f))
                {
                    var o = JsonNode.Parse(File.ReadAllText(f)) as JsonObject;
                    var map = (o?["map"] as JsonObject)?.ToDictionary(kv => kv.Key, kv => kv.Value?.ToString(), StringComparer.Ordinal);
                    if (map != null && map.Count > 0)
                    {
                        _bkMasterMem[broker] = (o["day"]?.ToString(), map);
                        if (o["day"]?.ToString() == day) return (map, "ready");
                        old = map;
                    }
                }
            }
            catch { /* downloaded again */ }
            if (_bkMasterFail.TryGetValue(broker, out var failedAt) && DateTime.UtcNow - failedAt < TimeSpan.FromMinutes(10))
                return (old, old != null ? "stale — today's list could not be read" : "failed — the list of instruments could not be downloaded; tried again in 10 minutes");
            var task = _bkMasterTasks.GetOrAdd(broker, b => Task.Run(() => BkDownloadMasterAsync(b)));
            var done = await Task.WhenAny(task, Task.Delay(TimeSpan.FromSeconds(Math.Max(0, waitS))));
            if (done != task) return (old, old != null ? "stale — today's list is being read" : "loading");
            _bkMasterTasks.TryRemove(broker, out _);
            try
            {
                var map = await task;
                _bkMasterMem[broker] = (day, map);
                try { File.WriteAllText(BkMasterFile(broker), new JsonObject { ["day"] = day, ["count"] = map.Count, ["source"] = BK_MASTER_URL[broker], ["map"] = new JsonObject(map.Select(kv => new KeyValuePair<string, JsonNode>(kv.Key, kv.Value))) }.ToJsonString()); }
                catch { /* kept in memory */ }
                return (map, "ready");
            }
            catch (Exception ex)
            {
                _bkMasterFail[broker] = DateTime.UtcNow;
                Debug.WriteLine("[Broker] instrument list " + broker + ": " + ex.Message);
                return (old, (old != null ? "stale — " : "failed — ") + ex.Message);
            }
        }
        private static async Task<Dictionary<string, string>> BkDownloadMasterAsync(string broker)
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromMinutes(4));
            using var resp = await _bkDl.GetAsync(BK_MASTER_URL[broker], HttpCompletionOption.ResponseHeadersRead, cts.Token);
            resp.EnsureSuccessStatusCode();
            Dictionary<string, string> map;
            if (broker == "upstox")
            {
                var bytes = await resp.Content.ReadAsByteArrayAsync(cts.Token);
                Stream s = new MemoryStream(bytes);
                if (bytes.Length > 2 && bytes[0] == 0x1f && bytes[1] == 0x8b) s = new GZipStream(s, CompressionMode.Decompress);
                using (s) map = await BrokerLive.UpstoxMasterAsync(s, cts.Token);
            }
            else
            {
                using var s = await resp.Content.ReadAsStreamAsync(cts.Token);
                map = broker == "angel" ? await BrokerLive.AngelMasterAsync(s, cts.Token) : BrokerLive.DhanMaster(new StreamReader(s, Encoding.UTF8));
            }
            if (map.Count < 200) throw new InvalidDataException("The list holds only " + map.Count + " stocks.");
            return map;
        }

        // ─────────────── streams ───────────────
        private async Task<object> BrokerLiveStartAsync(JsonElement root)
        {
            string id = WebStr(root, "id");
            var syms = BkSyms(root);
            var fail = BkLiveLoad(id, out var a); if (fail != null) return fail;
            if (Array.IndexOf(BK_LIVE_STREAM, a.Broker) < 0)
                return new { ok = false, unsupported = true, error = BkName(a.Broker) + ": no stream here — prices every second come from quote calls instead." };
            string sig = a.Broker + "|" + string.Join(",", syms.OrderBy(s => s, StringComparer.OrdinalIgnoreCase));
            if (_bkFeeds.TryGetValue(id, out var cur) && cur.Signature == sig && cur.State != "stopped" && cur.State != "error")
                return new { ok = true, state = cur.State, kept = true, subscribed = cur.KeyToSym.Count };
            BkStopFeed(id);
            if (a.Broker == "angel" && string.IsNullOrEmpty(a.FeedTok))
                return new { ok = false, needSignIn = true, error = "Sign in to Angel One once more: the stream needs the feed token Angel sends at sign-in (accounts signed in before this version do not have it)." };
            var seed = await BkQuotesCoreAsync(a, syms, 60);
            if (!seed.Ok) return seed.Answer;
            var insts = syms.Select(BrokerLive.Parse).Where(x => x != null).ToList();
            var master = BK_MASTER_URL.ContainsKey(a.Broker) && _bkMasterMem.TryGetValue(a.Broker, out var m) ? m.map : null;
            var feed = new BrokerFeed { AcctId = id, Broker = a.Broker, Signature = sig, Log = ev => BkStreamLog(id, a.Broker, ev) };
            switch (a.Broker)
            {
                case "zerodha":
                    {
                        var toks = new List<long>();
                        foreach (var i in insts) if (_bkKiteTok.TryGetValue(i.Sym, out var t)) { toks.Add(t); feed.KeyToSym[((uint)t).ToString(System.Globalization.CultureInfo.InvariantCulture)] = i.Sym; }
                        if (toks.Count == 0) return new { ok = false, error = "Kite gave no instrument tokens for these stocks." };
                        string key = a.Key, tok = a.Tok;
                        feed.Url = _ => Task.FromResult(new Uri("wss://ws.kite.trade?api_key=" + Uri.EscapeDataString(key) + "&access_token=" + Uri.EscapeDataString(tok)));
                        feed.Headers["X-Kite-Version"] = "3";
                        var arr = "[" + string.Join(",", toks) + "]";
                        feed.Subscribe = () => new List<(bool, byte[])> { (false, Encoding.UTF8.GetBytes("{\"a\":\"subscribe\",\"v\":" + arr + "}")), (false, Encoding.UTF8.GetBytes("{\"a\":\"mode\",\"v\":[\"quote\"," + arr + "]}")) };
                        feed.DecodeBinary = BrokerLive.Kite; feed.DecodeText = BrokerLive.KiteText;
                        break;
                    }
                case "upstox":
                    {
                        var keys = insts.Select(i => (i, k: BrokerLive.UpstoxKey(i, master))).Where(x => x.k != null).ToList();
                        foreach (var x in keys) feed.KeyToSym[x.k] = x.i.Sym;
                        if (keys.Count == 0) return new { ok = false, error = "None of these stocks is in Upstox's list of instruments yet." };
                        string tok = a.Tok, aid = id;
                        feed.Url = async ct =>
                        {
                            var req = new HttpRequestMessage(HttpMethod.Get, "https://api.upstox.com/v3/feed/market-data-feed/authorize");
                            req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); req.Headers.TryAddWithoutValidation("Accept", "application/json");
                            var (status, node, text) = await BkSendAsync(req, aid, "upstox", "stream", "/v3/feed/market-data-feed/authorize", true);
                            string u = (node?["data"]?["authorized_redirect_uri"] ?? node?["data"]?["authorizedRedirectUri"])?.ToString();
                            if (string.IsNullOrEmpty(u)) throw new InvalidOperationException("HTTP " + status + " " + BkErr(status, node, text));
                            return new Uri(u);
                        };
                        var body = new JsonObject { ["guid"] = Guid.NewGuid().ToString("N").Substring(0, 20), ["method"] = "sub", ["data"] = new JsonObject { ["mode"] = "ltpc", ["instrumentKeys"] = new JsonArray(keys.Select(x => (JsonNode)x.k).ToArray()) } };
                        var frame = Encoding.UTF8.GetBytes(body.ToJsonString());
                        feed.Subscribe = () => new List<(bool, byte[])> { (true, frame) };
                        feed.DecodeBinary = BrokerLive.Upstox;
                        break;
                    }
                case "angel":
                    {
                        var keys = insts.Select(i => (i, k: BrokerLive.AngelKey(i, master))).Where(x => x.k.tok != null).ToList();
                        foreach (var x in keys) feed.KeyToSym[x.k.ex + ":" + x.k.tok] = x.i.Sym;
                        if (keys.Count == 0) return new { ok = false, error = "None of these stocks is in Angel One's list of instruments yet." };
                        feed.Url = _ => Task.FromResult(new Uri("wss://smartapisocket.angelone.in/smart-stream"));
                        feed.Headers["Authorization"] = "Bearer " + a.Tok; feed.Headers["x-api-key"] = a.Key ?? ""; feed.Headers["x-client-code"] = a.ClientId ?? ""; feed.Headers["x-feed-token"] = a.FeedTok;
                        var list = new JsonArray(keys.GroupBy(x => x.k.ex).Select(g => (JsonNode)new JsonObject { ["exchangeType"] = g.Key == "BSE" ? 3 : 1, ["tokens"] = new JsonArray(g.Select(x => (JsonNode)x.k.tok).Distinct().ToArray()) }).ToArray());
                        var frame = Encoding.UTF8.GetBytes(new JsonObject { ["correlationID"] = "wmsplanner", ["action"] = 1, ["params"] = new JsonObject { ["mode"] = 2, ["tokenList"] = list } }.ToJsonString());
                        feed.Subscribe = () => new List<(bool, byte[])> { (false, frame) };
                        feed.PingText = "ping"; feed.DecodeBinary = BrokerLive.Angel;
                        break;
                    }
                case "dhan":
                    {
                        var keys = insts.Select(i => (i, k: BrokerLive.DhanKey(i, master))).Where(x => x.k.id != null).ToList();
                        foreach (var x in keys) feed.KeyToSym[x.k.seg + ":" + x.k.id] = x.i.Sym;
                        if (keys.Count == 0) return new { ok = false, error = "None of these stocks is in Dhan's list of instruments yet." };
                        string tok = a.Tok, cid = a.ClientId ?? "";
                        feed.Url = _ => Task.FromResult(new Uri("wss://api-feed.dhan.co?version=2&token=" + Uri.EscapeDataString(tok) + "&clientId=" + Uri.EscapeDataString(cid) + "&authType=2"));
                        var frames = keys.Chunk(100).Select(c => (false, Encoding.UTF8.GetBytes(new JsonObject
                        {
                            ["RequestCode"] = 15, ["InstrumentCount"] = c.Length,
                            ["InstrumentList"] = new JsonArray(c.Select(x => (JsonNode)new JsonObject { ["ExchangeSegment"] = x.k.seg, ["SecurityId"] = x.k.id }).ToArray())
                        }.ToJsonString()))).ToList();
                        feed.Subscribe = () => frames;
                        feed.DecodeBinary = BrokerLive.Dhan;
                        break;
                    }
            }
            feed.Seed(seed.Quotes);
            _bkFeeds[id] = feed;
            feed.Start();
            return new { ok = true, state = feed.State, subscribed = feed.KeyToSym.Count, missing = syms.Where(s => !feed.KeyToSym.ContainsValue(s)).ToList() };
        }
        private static object BrokerLiveTicks(JsonElement root)
        {
            string id = WebStr(root, "id");
            if (id == null || !_bkFeeds.TryGetValue(id, out var f)) return new { ok = false, state = "off" };
            var ticks = f.Snapshot().Where(kv => kv.Value.Ltp > 0).ToDictionary(kv => kv.Key, kv => new { ltp = kv.Value.Ltp, prev = kv.Value.Prev, t = kv.Value.T });
            return new { ok = true, state = f.State, error = f.Error, ticks, lastTick = f.LastTick, started = f.Started, reconnects = f.Reconnects, frames = f.Frames, subscribed = f.KeyToSym.Count };
        }
        private static object BrokerLiveStop(JsonElement root)
        {
            string id = WebStr(root, "id");
            if (id != null) BkStopFeed(id);
            else foreach (var k in _bkFeeds.Keys.ToList()) BkStopFeed(k);
            return new { ok = true };
        }
        private static void BkStopFeed(string id)
        {
            if (id != null && _bkFeeds.TryRemove(id, out var f)) { try { f.Dispose(); } catch { /* gone */ } }
            if (id != null) _bkQuoteLast.TryRemove(id, out _);
        }
        private static void BkStreamLog(string id, string broker, string ev)
        {
            lock (_bkLock)
            {
                _bkLog.AddFirst(new { at = DateTime.Now.ToString("HH:mm:ss"), id, broker, what = "stream", method = "WS", host = "", path = ev, status = ev == "connected" ? 101 : 0, ms = 0L, bytes = 0L, error = ev == "connected" ? null : ev });
                while (_bkLog.Count > 80) _bkLog.RemoveLast();
            }
        }
        private static object BkQuoteStatsView() => _bkQuoteStats.Select(kv => { lock (kv.Value) return new { id = kv.Key, broker = kv.Value.Broker, calls = kv.Value.Calls, fails = kv.Value.Fails, last = kv.Value.Last, ms = kv.Value.Ms, lastError = kv.Value.LastError }; }).ToList();
    }
}
