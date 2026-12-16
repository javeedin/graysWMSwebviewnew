using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace WMSApp
{
    /// <summary>One price of one instrument: the last traded price, the previous day's close when the broker gives it, when (ms since 1970).</summary>
    internal sealed class LiveQuote
    {
        public double Ltp;
        public double? Prev;
        public long T;
    }

    /// <summary>
    /// Live prices for Internet Search › Buy &amp; sell (internetsearch/is-live.js): the pure parts — Yahoo symbol → broker instrument,
    /// the brokers' quote answers, their instrument lists, and their market-data streams (Kite binary, Upstox v3 protobuf, Angel One
    /// SmartStream, Dhan feed). No Form1, no keys: Form1_BrokerLive.cs does the calls. Read-only — nothing here can place an order.
    /// </summary>
    internal static class BrokerLive
    {
        // ─────────────── symbols ───────────────
        /// <summary>A Yahoo symbol the planner uses (RELIANCE.NS, 500325.BO, ^NSEI) as exchange + code, or an index.</summary>
        internal sealed class Inst { public string Sym, Exch, Code, Index; }
        private static readonly Dictionary<string, string> INDEX = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        { ["^NSEI"] = "NIFTY50", ["^NSEBANK"] = "BANKNIFTY", ["^BSESN"] = "SENSEX" };
        private static readonly Regex CODE = new Regex("^[A-Z0-9&_\\-]{1,30}$", RegexOptions.CultureInvariant);

        public static Inst Parse(string sym)
        {
            if (string.IsNullOrWhiteSpace(sym)) return null;
            sym = sym.Trim();
            if (INDEX.TryGetValue(sym, out var ix)) return new Inst { Sym = sym, Exch = ix == "SENSEX" ? "BSE" : "NSE", Index = ix };
            string u = sym.ToUpperInvariant(), exch = u.EndsWith(".NS") ? "NSE" : u.EndsWith(".BO") ? "BSE" : null;
            if (exch == null) return null;
            string code = u.Substring(0, u.Length - 3);
            return CODE.IsMatch(code) ? new Inst { Sym = sym, Exch = exch, Code = code } : null;
        }

        /// <summary>Zerodha Kite: "NSE:INFY", "NSE:NIFTY 50".</summary>
        public static string KiteKey(Inst i) => i.Index switch { "NIFTY50" => "NSE:NIFTY 50", "BANKNIFTY" => "NSE:NIFTY BANK", "SENSEX" => "BSE:SENSEX", _ => i.Exch + ":" + i.Code };
        /// <summary>FYERS: "NSE:SBIN-EQ", "NSE:NIFTY50-INDEX" (NSE only).</summary>
        public static string FyersKey(Inst i) => i.Index switch
        { "NIFTY50" => "NSE:NIFTY50-INDEX", "BANKNIFTY" => "NSE:NIFTYBANK-INDEX", "SENSEX" => "BSE:SENSEX-INDEX", _ => i.Exch == "NSE" ? "NSE:" + i.Code + "-EQ" : null };
        /// <summary>Upstox: "NSE_EQ|INE…" from the instrument list, "NSE_INDEX|Nifty 50".</summary>
        public static string UpstoxKey(Inst i, IReadOnlyDictionary<string, string> master) => i.Index switch
        { "NIFTY50" => "NSE_INDEX|Nifty 50", "BANKNIFTY" => "NSE_INDEX|Nifty Bank", "SENSEX" => "BSE_INDEX|SENSEX", _ => i.Exch == "NSE" && master != null && master.TryGetValue(i.Code, out var k) ? k : null };
        /// <summary>Angel One: (exchange, token) — "NSE" + "2885", Nifty 50 = 99926000.</summary>
        public static (string ex, string tok) AngelKey(Inst i, IReadOnlyDictionary<string, string> master) => i.Index switch
        {
            "NIFTY50" => ("NSE", "99926000"), "BANKNIFTY" => ("NSE", "99926009"), "SENSEX" => ("BSE", "99919000"),
            _ => i.Exch == "NSE" && master != null && master.TryGetValue(i.Code, out var t) ? ("NSE", t) : (null, null)
        };
        /// <summary>Dhan: (segment, security id) — "NSE_EQ" + "1333", Nifty 50 = IDX_I 13.</summary>
        public static (string seg, string id) DhanKey(Inst i, IReadOnlyDictionary<string, string> master) => i.Index switch
        {
            "NIFTY50" => ("IDX_I", "13"), "BANKNIFTY" => ("IDX_I", "25"), "SENSEX" => ("IDX_I", "51"),
            _ => i.Exch == "NSE" && master != null && master.TryGetValue(i.Code, out var t) ? ("NSE_EQ", t) : (null, null)
        };
        private static readonly Dictionary<int, string> DHAN_SEG = new Dictionary<int, string> { [0] = "IDX_I", [1] = "NSE_EQ", [2] = "NSE_FNO", [3] = "NSE_CURRENCY", [4] = "BSE_EQ", [5] = "MCX_COMM", [7] = "BSE_CURRENCY", [8] = "BSE_FNO" };

        // ─────────────── quote answers (REST) ───────────────
        private static double? Num(JsonNode n)
        {
            if (n is JsonValue v)
            {
                if (v.TryGetValue<double>(out var d)) return d;
                if (v.TryGetValue<long>(out var l)) return l;
                if (v.TryGetValue<string>(out var s) && double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var p)) return p;
            }
            return null;
        }
        private static void Put(Dictionary<string, LiveQuote> o, string sym, double? ltp, double? prev, long t)
        {
            if (sym == null || ltp == null || !(ltp > 0) || double.IsNaN(ltp.Value)) return;
            o[sym] = new LiveQuote { Ltp = Math.Round(ltp.Value, 4), Prev = prev > 0 ? Math.Round(prev.Value, 4) : (double?)null, T = t };
        }
        private static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

        /// <summary>GET /quote/ohlc?i=NSE:INFY — data {"NSE:INFY": {instrument_token, last_price, ohlc {close = the last day's close}}}.</summary>
        public static Dictionary<string, LiveQuote> KiteOhlc(JsonNode node, IReadOnlyDictionary<string, string> keyToSym, IDictionary<string, long> tokens)
        {
            var o = new Dictionary<string, LiveQuote>(); long t = Now();
            if (node?["data"] is JsonObject d)
                foreach (var kv in d)
                {
                    if (!keyToSym.TryGetValue(kv.Key, out var sym)) continue;
                    Put(o, sym, Num(kv.Value?["last_price"]), Num(kv.Value?["ohlc"]?["close"]), t);
                    var tok = Num(kv.Value?["instrument_token"]);
                    if (tok != null && tokens != null) tokens[sym] = (long)tok.Value;
                }
            return o;
        }
        /// <summary>GET /data/quotes?symbols=… — {s, d [{n, s, v {lp, prev_close_price}}]}.</summary>
        public static Dictionary<string, LiveQuote> Fyers(JsonNode node, IReadOnlyDictionary<string, string> keyToSym)
        {
            var o = new Dictionary<string, LiveQuote>(); long t = Now();
            if (node?["d"] is JsonArray a)
                foreach (var x in a)
                {
                    string n = x?["n"]?.ToString();
                    if (n == null || !keyToSym.TryGetValue(n, out var sym) || (x["s"]?.ToString() ?? "ok") != "ok") continue;
                    Put(o, sym, Num(x["v"]?["lp"]), Num(x["v"]?["prev_close_price"]), t);
                }
            return o;
        }
        /// <summary>GET /v3/market-quote/ltp?instrument_key=… — data {"NSE_EQ:NHPC": {last_price, instrument_token "NSE_EQ|INE…", cp = previous close}}.</summary>
        public static Dictionary<string, LiveQuote> Upstox(JsonNode node, IReadOnlyDictionary<string, string> keyToSym)
        {
            var o = new Dictionary<string, LiveQuote>(); long t = Now();
            if (node?["data"] is JsonObject d)
                foreach (var kv in d)
                {
                    string key = kv.Value?["instrument_token"]?.ToString() ?? kv.Key.Replace(':', '|');
                    if (!keyToSym.TryGetValue(key, out var sym)) continue;
                    Put(o, sym, Num(kv.Value?["last_price"]), Num(kv.Value?["cp"]) ?? Num(kv.Value?["close_price"]), t);
                }
            return o;
        }
        /// <summary>POST /market/v1/quote/ (mode OHLC) — data {fetched [{exchange, symbolToken, ltp, close}]}; keyToSym by "NSE:2885".</summary>
        public static Dictionary<string, LiveQuote> Angel(JsonNode node, IReadOnlyDictionary<string, string> keyToSym)
        {
            var o = new Dictionary<string, LiveQuote>(); long t = Now();
            if (node?["data"]?["fetched"] is JsonArray a)
                foreach (var x in a)
                {
                    string k = (x?["exchange"]?.ToString() ?? "NSE") + ":" + x?["symbolToken"];
                    if (!keyToSym.TryGetValue(k, out var sym)) continue;
                    Put(o, sym, Num(x["ltp"]), Num(x["close"]), t);
                }
            return o;
        }
        /// <summary>POST /v2/marketfeed/ohlc — data {"NSE_EQ": {"1333": {last_price, ohlc {close}}}}; keyToSym by "NSE_EQ:1333".</summary>
        public static Dictionary<string, LiveQuote> Dhan(JsonNode node, IReadOnlyDictionary<string, string> keyToSym)
        {
            var o = new Dictionary<string, LiveQuote>(); long t = Now();
            if (node?["data"] is JsonObject d)
                foreach (var seg in d)
                    if (seg.Value is JsonObject ids)
                        foreach (var kv in ids)
                        {
                            if (!keyToSym.TryGetValue(seg.Key + ":" + kv.Key, out var sym)) continue;
                            Put(o, sym, Num(kv.Value?["last_price"]), Num(kv.Value?["ohlc"]?["close"]), t);
                        }
            return o;
        }

        // ─────────────── instrument lists ───────────────
        /// <summary>Upstox NSE.json (an array): NSE_EQ rows → trading_symbol → instrument_key (an EQ series row wins).</summary>
        public static async Task<Dictionary<string, string>> UpstoxMasterAsync(Stream json, CancellationToken ct)
        {
            var o = new Dictionary<string, string>(StringComparer.Ordinal); var eq = new HashSet<string>();
            await foreach (var e in JsonSerializer.DeserializeAsyncEnumerable<JsonElement>(json, cancellationToken: ct))
            {
                if (e.ValueKind != JsonValueKind.Object) continue;
                if (Str(e, "segment") != "NSE_EQ") continue;
                string sym = Str(e, "trading_symbol")?.ToUpperInvariant(), key = Str(e, "instrument_key"), type = Str(e, "instrument_type");
                if (string.IsNullOrEmpty(sym) || string.IsNullOrEmpty(key)) continue;
                bool isEq = type == "EQ";
                if (!o.ContainsKey(sym) || (isEq && !eq.Contains(sym))) { o[sym] = key; if (isEq) eq.Add(sym); }
            }
            return o;
        }
        /// <summary>Angel One OpenAPIScripMaster.json (an array): exch_seg NSE, symbol "RELIANCE-EQ" → token.</summary>
        public static async Task<Dictionary<string, string>> AngelMasterAsync(Stream json, CancellationToken ct)
        {
            var o = new Dictionary<string, string>(StringComparer.Ordinal);
            await foreach (var e in JsonSerializer.DeserializeAsyncEnumerable<JsonElement>(json, cancellationToken: ct))
            {
                if (e.ValueKind != JsonValueKind.Object || Str(e, "exch_seg") != "NSE") continue;
                string s = Str(e, "symbol"), tok = Str(e, "token");
                if (s == null || tok == null || !s.EndsWith("-EQ", StringComparison.Ordinal)) continue;
                o[s.Substring(0, s.Length - 3).ToUpperInvariant()] = tok;
            }
            return o;
        }
        /// <summary>Dhan api-scrip-master.csv: NSE, segment E, equity (series EQ preferred) → trading symbol → security id.</summary>
        public static Dictionary<string, string> DhanMaster(TextReader csv)
        {
            var o = new Dictionary<string, string>(StringComparer.Ordinal); var eq = new HashSet<string>();
            string head = csv.ReadLine(); if (head == null) return o;
            var h = SplitCsv(head).Select(x => x.Trim().ToUpperInvariant()).ToList();
            int ex = h.IndexOf("SEM_EXM_EXCH_ID"), seg = h.IndexOf("SEM_SEGMENT"), id = h.IndexOf("SEM_SMST_SECURITY_ID"), ts = h.IndexOf("SEM_TRADING_SYMBOL"),
                ins = h.IndexOf("SEM_INSTRUMENT_NAME"), ser = h.IndexOf("SEM_SERIES");
            if (ex < 0 || id < 0 || ts < 0) throw new InvalidDataException("The Dhan instrument list has unexpected columns.");
            string line;
            while ((line = csv.ReadLine()) != null)
            {
                var f = SplitCsv(line);
                string F(int i) => i >= 0 && i < f.Count ? f[i].Trim() : "";
                if (F(ex) != "NSE" || (seg >= 0 && F(seg) != "E")) continue;
                string kind = F(ins); if (kind.Length > 0 && kind != "EQUITY") continue;
                string sym = F(ts).ToUpperInvariant(), sid = F(id), series = F(ser);
                if (sym.Length == 0 || sid.Length == 0) continue;
                bool isEq = series == "EQ";
                if (!o.ContainsKey(sym) || (isEq && !eq.Contains(sym))) { o[sym] = sid; if (isEq) eq.Add(sym); }
            }
            return o;
        }
        private static string Str(JsonElement e, string n) => e.TryGetProperty(n, out var v) ? (v.ValueKind == JsonValueKind.String ? v.GetString() : v.ValueKind == JsonValueKind.Number ? v.GetRawText() : null) : null;
        internal static List<string> SplitCsv(string line)
        {
            var o = new List<string>(); var sb = new StringBuilder(); bool q = false;
            for (int i = 0; i < line.Length; i++)
            {
                char c = line[i];
                if (q) { if (c == '"') { if (i + 1 < line.Length && line[i + 1] == '"') { sb.Append('"'); i++; } else q = false; } else sb.Append(c); }
                else if (c == '"') q = true;
                else if (c == ',') { o.Add(sb.ToString()); sb.Clear(); }
                else sb.Append(c);
            }
            o.Add(sb.ToString());
            return o;
        }

        // ─────────────── stream frames ───────────────
        internal struct Tick { public string Key; public double? Ltp; public double? Prev; }
        internal sealed class Decoded { public readonly List<Tick> Ticks = new List<Tick>(); public string Error; }

        private static int BE16(byte[] b, int o) => (b[o] << 8) | b[o + 1];
        private static int BE32(byte[] b, int o) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];

        /// <summary>
        /// Kite ticker (wss://ws.kite.trade), big-endian: int16 packet count, then per packet int16 length + bytes. Packet: token, last price
        /// (paise; ÷10⁷ for currency, ÷10⁴ for BSE currency); length 28 / 32 = an index (close at 20), 44 / 184 = a stock in quote / full mode
        /// (close at 40); 8 = last price only. A 1-byte message is a heartbeat; text messages (JSON) are order updates or errors.
        /// </summary>
        public static Decoded Kite(byte[] b, int len)
        {
            var r = new Decoded();
            if (len < 4) return r;
            int n = BE16(b, 0), off = 2;
            for (int k = 0; k < n && off + 2 <= len; k++)
            {
                int pl = BE16(b, off); off += 2;
                if (pl < 8 || off + pl > len) break;
                int tok = BE32(b, off), seg = tok & 0xff;
                double div = seg == 3 ? 10_000_000.0 : seg == 6 ? 10_000.0 : 100.0;
                double ltp = BE32(b, off + 4) / div; double? prev = null;
                if ((pl == 28 || pl == 32) && off + 24 <= len) prev = BE32(b, off + 20) / div;
                else if (pl >= 44 && off + 44 <= len) prev = BE32(b, off + 40) / div;
                r.Ticks.Add(new Tick { Key = ((uint)tok).ToString(CultureInfo.InvariantCulture), Ltp = ltp, Prev = prev });
                off += pl;
            }
            return r;
        }
        /// <summary>Kite's text messages: {"type":"error","data":"…"} is shown; order updates and messages are ignored.</summary>
        public static Decoded KiteText(string s)
        {
            var r = new Decoded();
            try { var n = JsonNode.Parse(s); if (n?["type"]?.ToString() == "error") r.Error = n["data"]?.ToString(); } catch { /* not JSON */ }
            return r;
        }

        /// <summary>
        /// Upstox market-data feed v3 (protobuf FeedResponse): field 2 = map&lt;string, Feed&gt; (entry: 1 key, 2 Feed). Feed: 1 LTPC, 2 FullFeed
        /// (1 marketFF / 2 indexFF, each with 1 LTPC), 3 FirstLevelWithGreeks (1 LTPC). LTPC: 1 ltp (double), 4 cp = previous close (double).
        /// </summary>
        public static Decoded Upstox(byte[] b, int len)
        {
            var r = new Decoded();
            var pb = new Pb(b, 0, len);
            while (pb.Next(out int f, out int wt))
            {
                if (f == 2 && wt == 2)
                {
                    var entry = pb.Sub(); string key = null; Tick? t = null;
                    while (entry.Next(out int ef, out int ewt))
                    {
                        if (ef == 1 && ewt == 2) key = entry.Text();
                        else if (ef == 2 && ewt == 2) t = UpFeed(entry.Sub());
                        else entry.Skip(ewt);
                    }
                    if (key != null && t != null && t.Value.Ltp != null) { var x = t.Value; x.Key = key; r.Ticks.Add(x); }
                }
                else pb.Skip(wt);
            }
            return r;
        }
        private static Tick? UpFeed(Pb feed)
        {
            Tick? t = null;
            while (feed.Next(out int f, out int wt))
            {
                if (f == 1 && wt == 2) t = UpLtpc(feed.Sub());
                else if ((f == 2 || f == 3) && wt == 2)
                {
                    var sub = feed.Sub();
                    while (sub.Next(out int g, out int gw))
                    {
                        if (f == 3 && g == 1 && gw == 2) t = UpLtpc(sub.Sub());
                        else if (f == 2 && (g == 1 || g == 2) && gw == 2)
                        {
                            var ff = sub.Sub();
                            while (ff.Next(out int h, out int hw)) { if (h == 1 && hw == 2) t = UpLtpc(ff.Sub()); else ff.Skip(hw); }
                        }
                        else sub.Skip(gw);
                    }
                }
                else feed.Skip(wt);
            }
            return t;
        }
        private static Tick UpLtpc(Pb l)
        {
            var t = new Tick();
            while (l.Next(out int f, out int wt))
            {
                if (f == 1 && wt == 1) t.Ltp = l.Double();
                else if (f == 4 && wt == 1) t.Prev = l.Double();
                else l.Skip(wt);
            }
            return t;
        }
        /// <summary>A minimal protobuf reader: varints, 64-bit doubles, length-delimited fields.</summary>
        private sealed class Pb
        {
            private readonly byte[] _b; private int _p; private readonly int _end;
            public Pb(byte[] b, int start, int end) { _b = b; _p = start; _end = end; }
            public bool Next(out int field, out int wire)
            {
                field = wire = 0;
                if (_p >= _end) return false;
                ulong k = Varint(); field = (int)(k >> 3); wire = (int)(k & 7);
                return field > 0;
            }
            public ulong Varint()
            {
                ulong v = 0; int s = 0;
                while (_p < _end) { byte x = _b[_p++]; v |= (ulong)(x & 0x7f) << s; if ((x & 0x80) == 0) return v; s += 7; if (s > 63) break; }
                throw new InvalidDataException("Bad varint.");
            }
            public double Double() { if (_p + 8 > _end) throw new InvalidDataException("Short double."); double d = BitConverter.ToDouble(_b, _p); _p += 8; return d; }
            public Pb Sub() { int n = (int)Varint(); if (n < 0 || _p + n > _end) throw new InvalidDataException("Short field."); var s = new Pb(_b, _p, _p + n); _p += n; return s; }
            public string Text() { int n = (int)Varint(); if (n < 0 || _p + n > _end) throw new InvalidDataException("Short text."); string s = Encoding.UTF8.GetString(_b, _p, n); _p += n; return s; }
            public void Skip(int wire)
            {
                switch (wire)
                {
                    case 0: Varint(); break;
                    case 1: _p += 8; break;
                    case 2: { int n = (int)Varint(); _p += n; break; }
                    case 5: _p += 4; break;
                    default: throw new InvalidDataException("Unknown wire type " + wire + ".");
                }
                if (_p > _end) throw new InvalidDataException("Short field.");
            }
        }

        /// <summary>
        /// Angel One SmartStream v2, little-endian, one packet per message: 0 mode (1 LTP, 2 quote, 3 snap quote), 1 exchange type,
        /// 2–26 token (zero-padded text), 27 sequence, 35 exchange time, 43 last price (int64, paise); quote mode adds the close at 115.
        /// "pong" answers our "ping".
        /// </summary>
        public static Decoded Angel(byte[] b, int len)
        {
            var r = new Decoded();
            if (len < 51) return r;
            int mode = b[0], ex = b[1];
            string tok = Encoding.ASCII.GetString(b, 2, 25).TrimEnd('\0', ' ');
            double div = ex == 13 ? 10_000_000.0 : 100.0;
            double ltp = BitConverter.ToInt64(b, 43) / div;
            double? prev = mode >= 2 && len >= 123 ? BitConverter.ToInt64(b, 115) / div : (double?)null;
            r.Ticks.Add(new Tick { Key = (ex == 3 ? "BSE" : "NSE") + ":" + tok, Ltp = ltp, Prev = prev > 0 ? prev : null });
            return r;
        }

        /// <summary>
        /// Dhan live market feed v2, little-endian. Header 8 bytes: 0 response code, 1–2 message length, 3 exchange segment, 4–7 security id.
        /// 2 ticker: last price (float32) at 8; 4 quote / 8 full: last price at 8; 6 previous close: float32 at 8; 50 disconnect: reason at 8.
        /// </summary>
        public static Decoded Dhan(byte[] b, int len)
        {
            var r = new Decoded();
            int off = 0;
            while (off + 8 <= len)
            {
                int code = b[off], ml = b[off + 1] | (b[off + 2] << 8), seg = b[off + 3];
                int sid = BitConverter.ToInt32(b, off + 4);
                int size = ml >= 8 ? ml : len - off;
                if (off + size > len) size = len - off;
                string key = (DHAN_SEG.TryGetValue(seg, out var s) ? s : seg.ToString(CultureInfo.InvariantCulture)) + ":" + sid.ToString(CultureInfo.InvariantCulture);
                if ((code == 2 || code == 4 || code == 8) && size >= 12) r.Ticks.Add(new Tick { Key = key, Ltp = Math.Round(BitConverter.ToSingle(b, off + 8), 2) });
                else if (code == 6 && size >= 12) r.Ticks.Add(new Tick { Key = key, Prev = Math.Round(BitConverter.ToSingle(b, off + 8), 2) });
                else if (code == 50) r.Error = "Dhan closed the feed (reason " + (size >= 10 ? (b[off + 8] | (b[off + 9] << 8)).ToString(CultureInfo.InvariantCulture) : "?") + ")";
                off += size;
            }
            return r;
        }
    }

    /// <summary>
    /// One market-data stream of one trading account: connects, subscribes, keeps the latest price of every instrument, reconnects with
    /// back-off (1, 2, 4 … 30 s) and stops for good on a refused sign-in (401 / 403). The page reads <see cref="Snapshot"/> every second.
    /// The address may carry the session (Kite, Dhan): it is never logged or shown.
    /// </summary>
    internal sealed class BrokerFeed : IDisposable
    {
        public string AcctId, Broker;
        public Func<CancellationToken, Task<Uri>> Url;
        public Dictionary<string, string> Headers = new Dictionary<string, string>();
        public Func<List<(bool binary, byte[] data)>> Subscribe;
        public Func<byte[], int, BrokerLive.Decoded> DecodeBinary;
        public Func<string, BrokerLive.Decoded> DecodeText;
        public string PingText; public TimeSpan PingEvery = TimeSpan.FromSeconds(30);
        public Dictionary<string, string> KeyToSym = new Dictionary<string, string>(StringComparer.Ordinal);
        public string Signature = "";
        public Action<string> Log;

        public volatile string State = "connecting";
        public volatile string Error;
        public long LastTick, Started = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), Frames;
        public int Reconnects;
        private readonly ConcurrentDictionary<string, LiveQuote> _q = new ConcurrentDictionary<string, LiveQuote>(StringComparer.Ordinal);
        private CancellationTokenSource _cts;
        private Task _run;

        public void Seed(Dictionary<string, LiveQuote> bySym) { foreach (var kv in bySym) _q[kv.Key] = kv.Value; }
        public Dictionary<string, LiveQuote> Snapshot() => _q.ToDictionary(kv => kv.Key, kv => kv.Value);

        public void Start()
        {
            _cts = new CancellationTokenSource();
            var ct = _cts.Token;
            _run = Task.Run(() => RunAsync(ct));
        }
        public void Dispose()
        {
            try { _cts?.Cancel(); } catch { /* already gone */ }
            State = "stopped";
        }

        /// <summary>Apply decoded ticks (by the broker's key) — a tick without a price keeps the last price and only sets the previous close.</summary>
        public int Apply(BrokerLive.Decoded d)
        {
            int n = 0; long t = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            foreach (var x in d.Ticks)
            {
                if (x.Key == null || !KeyToSym.TryGetValue(x.Key, out var sym)) continue;
                _q.TryGetValue(sym, out var old);
                double? ltp = x.Ltp > 0 ? x.Ltp : old?.Ltp;
                if (ltp == null) { if (x.Prev > 0) _q[sym] = new LiveQuote { Ltp = 0, Prev = x.Prev, T = 0 }; continue; }
                _q[sym] = new LiveQuote { Ltp = Math.Round(ltp.Value, 4), Prev = x.Prev > 0 ? x.Prev : old?.Prev, T = x.Ltp > 0 ? t : old?.T ?? 0 };
                if (x.Ltp > 0) n++;
            }
            if (n > 0) LastTick = t;
            if (d.Error != null) Error = d.Error;
            return n;
        }

        private async Task RunAsync(CancellationToken ct)
        {
            int fails = 0;
            while (!ct.IsCancellationRequested)
            {
                try
                {
                    State = Reconnects == 0 && fails == 0 ? "connecting" : "reconnecting";
                    var uri = await Url(ct);
                    using var ws = new ClientWebSocket();
                    foreach (var h in Headers) ws.Options.SetRequestHeader(h.Key, h.Value);
                    ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(20);
                    using (var cto = CancellationTokenSource.CreateLinkedTokenSource(ct)) { cto.CancelAfter(TimeSpan.FromSeconds(20)); await ws.ConnectAsync(uri, cto.Token); }
                    foreach (var (bin, data) in Subscribe())
                        await ws.SendAsync(new ArraySegment<byte>(data), bin ? WebSocketMessageType.Binary : WebSocketMessageType.Text, true, ct);
                    State = "live"; Error = null; fails = 0;
                    Log?.Invoke("connected");
                    using var pingCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                    var ping = PingText == null ? Task.CompletedTask : Task.Run(async () =>
                    {
                        while (!pingCts.IsCancellationRequested && ws.State == WebSocketState.Open)
                        {
                            await Task.Delay(PingEvery, pingCts.Token);
                            await ws.SendAsync(new ArraySegment<byte>(Encoding.UTF8.GetBytes(PingText)), WebSocketMessageType.Text, true, pingCts.Token);
                        }
                    }, pingCts.Token);
                    var buf = new byte[64 * 1024]; int used = 0;
                    while (!ct.IsCancellationRequested && ws.State == WebSocketState.Open)
                    {
                        if (used == buf.Length) { if (buf.Length >= 4 * 1024 * 1024) throw new InvalidDataException("A message larger than 4 MB."); Array.Resize(ref buf, buf.Length * 2); }
                        var res = await ws.ReceiveAsync(new ArraySegment<byte>(buf, used, buf.Length - used), ct);
                        if (res.MessageType == WebSocketMessageType.Close)
                        {
                            Error = (ws.CloseStatusDescription ?? "").Length > 0 ? ws.CloseStatusDescription : "The broker closed the feed.";
                            break;
                        }
                        used += res.Count;
                        if (!res.EndOfMessage) continue;
                        Frames++;
                        try
                        {
                            BrokerLive.Decoded d = res.MessageType == WebSocketMessageType.Binary ? DecodeBinary?.Invoke(buf, used)
                                : DecodeText?.Invoke(Encoding.UTF8.GetString(buf, 0, used));
                            if (d != null) Apply(d);
                        }
                        catch (Exception ex) { Error = "A message could not be read: " + ex.Message; }
                        used = 0;
                    }
                    pingCts.Cancel();
                    try { await ping; } catch { /* ended */ }
                    if (ws.State == WebSocketState.Open || ws.State == WebSocketState.CloseReceived) { try { await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None); } catch { /* gone */ } }
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
                catch (Exception ex)
                {
                    string m = ex.InnerException?.Message is string im && im.Length > 0 && !ex.Message.Contains(im) ? ex.Message + " " + im : ex.Message;
                    Error = Clean(m);
                    if (System.Text.RegularExpressions.Regex.IsMatch(m, "\\b(401|403)\\b|Unauthori[sz]ed|Forbidden"))
                    {
                        State = "error"; Error = "The broker refused the stream (" + Error + "). Your plan may not include live market data, or the session ended.";
                        Log?.Invoke("refused"); return;
                    }
                }
                if (ct.IsCancellationRequested) break;
                fails++; Reconnects++;
                State = fails >= 6 ? "error" : "reconnecting";
                Log?.Invoke("reconnect " + fails);
                try { await Task.Delay(TimeSpan.FromSeconds(Math.Min(30, 1 << Math.Min(5, fails - 1))), ct); } catch (OperationCanceledException) { break; }
            }
            State = "stopped";
        }
        private static string Clean(string s)
        {
            if (string.IsNullOrEmpty(s)) return s;
            s = System.Text.RegularExpressions.Regex.Replace(s, "(access_token|token|api_key|apikey|clientId|code)=[^&\\s'\"]+", "$1=…", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            return s.Length > 300 ? s.Substring(0, 300) : s;
        }
    }
}
