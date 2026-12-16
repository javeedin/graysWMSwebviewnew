using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace WMSApp
{
    /// <summary>
    /// The public NSE and BSE websites as a second price source for Internet Search (host action webExchange):
    /// used when Yahoo Finance has no prices for a share or does not find it in a search.
    ///   NSE  search   /api/search/autocomplete?q=            (JSON: symbols)
    ///        quote    /api/quote-equity?symbol=               (JSON: info, metadata, priceInfo)
    ///        history  /api/historical/cm/equity?symbol=&series=["EQ"]&from=dd-mm-yyyy&to=dd-mm-yyyy  (JSON: data)
    ///        history2 /api/historicalOR/generateSecurityWiseHistoricalData?... (the newer form of the same)
    ///   BSE  search   api.bseindia.com/Msource/1D/getQouteSearch.aspx?Type=EQ&text=&flag=site (an HTML list of links)
    ///        quote    /BseIndiaAPI/api/getScripHeaderData/w?scripcode=
    ///        history  /BseIndiaAPI/api/StockReachGraph/w?scripcode=&flag=1M|3M|6M|12M (JSON: Data = JSON text)
    /// The addresses are fixed here — the page only names the exchange, the operation and checked values (symbol,
    /// scrip code, search words, dates), never a URL. Each site keeps its own cookies (NSE answers its API only after
    /// its home page set them), sends a browser User-Agent with the site's own Referer / Origin, is called one request
    /// at a time with ≥ 350 ms between calls, and is asked once more after a refusal with fresh cookies. The answer body
    /// goes back to the page as text (≤ 4 MB), where is-engine.js parses it. Both sites sit behind Akamai and refuse
    /// some networks (cloud servers, VPNs) with "Access Denied" — that comes back as refused, with the reason.
    /// </summary>
    public static class ExchangeSites
    {
        private const string UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
        private const int MAX_BYTES = 4_000_000;

        private sealed class Site
        {
            public string Name, Home, Referer, Origin;
            public HttpClient Http;
            public DateTime WarmAt = DateTime.MinValue, Last = DateTime.MinValue;
            public readonly SemaphoreSlim Gate = new SemaphoreSlim(1, 1);
        }

        private static Site Make(string name, string home, string referer, string origin)
        {
            var h = new SocketsHttpHandler
            {
                CookieContainer = new CookieContainer(),
                UseCookies = true,
                AllowAutoRedirect = false,
                AutomaticDecompression = DecompressionMethods.All,
                ConnectTimeout = TimeSpan.FromSeconds(15),
                PooledConnectionLifetime = TimeSpan.FromMinutes(10)
            };
            var c = new HttpClient(h) { Timeout = Timeout.InfiniteTimeSpan };
            c.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", UA);
            c.DefaultRequestHeaders.TryAddWithoutValidation("Accept-Language", "en-GB,en-US;q=0.9,en;q=0.8");
            return new Site { Name = name, Home = home, Referer = referer, Origin = origin, Http = c };
        }

        private static readonly Dictionary<string, Site> Sites = new Dictionary<string, Site>
        {
            ["NSE"] = Make("NSE", "https://www.nseindia.com/", "https://www.nseindia.com/", null),
            ["BSE"] = Make("BSE", "https://www.bseindia.com/", "https://www.bseindia.com/", "https://www.bseindia.com")
        };

        /// <summary>Tests only: every address is sent to a local fake site instead (after its host was checked).</summary>
        internal static Func<string, string> TestRewrite;

        private static readonly Regex SymRx = new Regex(@"^[A-Z0-9][A-Z0-9&\-_.]{0,19}$", RegexOptions.Compiled);
        private static readonly Regex ScRx = new Regex(@"^\d{5,6}$", RegexOptions.Compiled);
        private static readonly Regex DmyRx = new Regex(@"^\d{2}-\d{2}-\d{4}$", RegexOptions.Compiled);
        private static readonly Regex QRx = new Regex(@"^[\p{L}\p{N} &.'()\-]{1,60}$", RegexOptions.Compiled);
        private static readonly Regex SeriesRx = new Regex(@"^[A-Z][A-Z0-9]$", RegexOptions.Compiled);
        private static readonly HashSet<string> Flags = new HashSet<string> { "1M", "3M", "6M", "12M" };

        private static string Str(JsonElement r, string n) =>
            r.ValueKind == JsonValueKind.Object && r.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? (v.GetString() ?? "").Trim() : "";

        /// <summary>The fixed address for one operation, or an ArgumentException naming what is not allowed.</summary>
        public static string BuildUrl(string ex, string op, string q, string sym, string sc, string from, string to, string series, string flag)
        {
            ex = (ex ?? "").ToUpperInvariant(); op = (op ?? "").ToLowerInvariant();
            string E(string s) => Uri.EscapeDataString(s);
            void NeedSym() { if (!SymRx.IsMatch(sym ?? "")) throw new ArgumentException("Not an NSE symbol: " + sym); }
            void NeedSc() { if (!ScRx.IsMatch(sc ?? "")) throw new ArgumentException("Not a BSE scrip code: " + sc); }
            void NeedDates() { if (!DmyRx.IsMatch(from ?? "") || !DmyRx.IsMatch(to ?? "")) throw new ArgumentException("Dates must be dd-mm-yyyy"); }
            void NeedQ() { if (!QRx.IsMatch(q ?? "")) throw new ArgumentException("Search words: letters, digits, spaces and & . - ' ( ) only, at most 60"); }
            if (ex == "NSE")
            {
                switch (op)
                {
                    case "search": NeedQ(); return "https://www.nseindia.com/api/search/autocomplete?q=" + E(q);
                    case "quote": NeedSym(); return "https://www.nseindia.com/api/quote-equity?symbol=" + E(sym);
                    case "history":
                        NeedSym(); NeedDates();
                        string se = string.IsNullOrEmpty(series) ? "EQ" : series;
                        if (!SeriesRx.IsMatch(se)) throw new ArgumentException("Not an NSE series: " + series);
                        return "https://www.nseindia.com/api/historical/cm/equity?symbol=" + E(sym) + "&series=" + E("[\"" + se + "\"]") + "&from=" + from + "&to=" + to;
                    case "history2":
                        NeedSym(); NeedDates();
                        return "https://www.nseindia.com/api/historicalOR/generateSecurityWiseHistoricalData?from=" + from + "&to=" + to + "&symbol=" + E(sym) + "&type=priceVolumeDeliverable&series=ALL";
                }
            }
            else if (ex == "BSE")
            {
                switch (op)
                {
                    case "search": NeedQ(); return "https://api.bseindia.com/Msource/1D/getQouteSearch.aspx?Type=EQ&text=" + E(q) + "&flag=site";
                    case "quote": NeedSc(); return "https://api.bseindia.com/BseIndiaAPI/api/getScripHeaderData/w?Debtflag=&scripcode=" + sc + "&seriesid=";
                    case "history":
                        NeedSc();
                        string f = string.IsNullOrEmpty(flag) ? "12M" : flag.ToUpperInvariant();
                        if (!Flags.Contains(f)) throw new ArgumentException("BSE history is 1M, 3M, 6M or 12M");
                        return "https://api.bseindia.com/BseIndiaAPI/api/StockReachGraph/w?scripcode=" + sc + "&flag=" + f + "&fromdate=&todate=&seriesid=";
                }
            }
            throw new ArgumentException("Unknown exchange operation: " + ex + " " + op);
        }

        private static bool AllowedHost(string host)
        {
            host = (host ?? "").ToLowerInvariant();
            foreach (var d in new[] { "nseindia.com", "nseindia.in", "bseindia.com" })
                if (host == d || host.EndsWith("." + d, StringComparison.Ordinal)) return true;
            return false;
        }

        /// <summary>Did the site refuse us (its firewall's "Access Denied" page, 401 / 403) instead of answering?</summary>
        public static bool Refused(int status, string body) =>
            status == 401 || status == 403 || (body != null && Regex.IsMatch(body.Length > 600 ? body.Substring(0, 600) : body, @"<title>\s*Access Denied", RegexOptions.IgnoreCase));

        private sealed class Got { public int Status; public string Body = ""; public string Url = ""; public bool Truncated; }

        private static async Task<Got> GetAsync(Site s, string url, bool api, CancellationToken ct)
        {
            var uri = new Uri(url);
            for (int hop = 0; hop <= 3; hop++)
            {
                // every hop must stay on the exchanges' own https sites (a redirect elsewhere is not followed)
                if (uri.Scheme != Uri.UriSchemeHttps || !AllowedHost(uri.Host))
                    throw new HttpRequestException("The " + s.Name + " website sent us to another site (" + uri.Host + ") — not followed.");
                var gap = s.Last.AddMilliseconds(350) - DateTime.UtcNow;
                if (gap > TimeSpan.Zero) await Task.Delay(gap, ct);
                using var req = new HttpRequestMessage(HttpMethod.Get, TestRewrite != null ? new Uri(TestRewrite(uri.ToString())) : uri);
                req.Headers.TryAddWithoutValidation("Accept", api ? "application/json, text/plain, */*" : "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
                req.Headers.TryAddWithoutValidation("Referer", s.Referer);
                if (api && s.Origin != null) req.Headers.TryAddWithoutValidation("Origin", s.Origin);
                if (api) { req.Headers.TryAddWithoutValidation("Sec-Fetch-Mode", "cors"); req.Headers.TryAddWithoutValidation("Sec-Fetch-Dest", "empty"); }
                using var resp = await s.Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
                s.Last = DateTime.UtcNow;
                int code = (int)resp.StatusCode;
                if (code >= 300 && code < 400 && resp.Headers.Location != null)
                {
                    uri = resp.Headers.Location.IsAbsoluteUri ? resp.Headers.Location : new Uri(uri, resp.Headers.Location);
                    continue;
                }
                var g = new Got { Status = code, Url = uri.ToString() };
                using var stream = await resp.Content.ReadAsStreamAsync(ct);
                using var buf = new System.IO.MemoryStream();
                var chunk = new byte[65536];
                int n;
                while ((n = await stream.ReadAsync(chunk.AsMemory(0, chunk.Length), ct)) > 0)
                {
                    int take = (int)Math.Min(n, MAX_BYTES - buf.Length);
                    buf.Write(chunk, 0, take);
                    if (buf.Length >= MAX_BYTES) { g.Truncated = true; break; }
                }
                g.Body = new UTF8Encoding(false).GetString(buf.ToArray());
                if (g.Body.Length > 0 && g.Body[0] == '﻿') g.Body = g.Body.Substring(1);
                return g;
            }
            throw new HttpRequestException("The " + s.Name + " website redirected too many times.");
        }

        /// <summary>The home page (and for an NSE share its quote page) once in a while: that is where the cookies come from.</summary>
        private static async Task WarmAsync(Site s, string sym, CancellationToken ct)
        {
            try { await GetAsync(s, s.Home, false, ct); } catch (Exception ex) when (!(ex is OperationCanceledException)) { Debug.WriteLine("[Exchange] warm " + s.Name + ": " + ex.Message); }
            if (s.Name == "NSE" && !string.IsNullOrEmpty(sym) && SymRx.IsMatch(sym))
                try { await GetAsync(s, "https://www.nseindia.com/get-quotes/equity?symbol=" + Uri.EscapeDataString(sym), false, ct); } catch (Exception ex) when (!(ex is OperationCanceledException)) { Debug.WriteLine("[Exchange] warm quote: " + ex.Message); }
            s.WarmAt = DateTime.UtcNow;
        }

        /// <summary>webExchange {ex: NSE | BSE, op: search | quote | history | history2, q, sym, sc, from, to, series, flag}
        /// → {ok, status, body, url, ms, refused, error}.</summary>
        public static async Task<object> CallAsync(JsonElement root)
        {
            string ex = Str(root, "ex").ToUpperInvariant(), op = Str(root, "op").ToLowerInvariant(), sym = Str(root, "sym").ToUpperInvariant();
            string url;
            try { url = BuildUrl(ex, op, Str(root, "q"), sym, Str(root, "sc"), Str(root, "from"), Str(root, "to"), Str(root, "series").ToUpperInvariant(), Str(root, "flag")); }
            catch (ArgumentException ae) { return new { ok = false, error = ae.Message }; }
            var s = Sites[ex];
            var sw = Stopwatch.StartNew();
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(45));
            if (!await s.Gate.WaitAsync(TimeSpan.FromSeconds(40))) return new { ok = false, error = "The " + s.Name + " website is busy with other reads — try again in a moment." };
            try
            {
                if ((DateTime.UtcNow - s.WarmAt).TotalMinutes > 15) await WarmAsync(s, op == "search" ? null : sym, cts.Token);
                var g = await GetAsync(s, url, true, cts.Token);
                if (Refused(g.Status, g.Body))
                {
                    await WarmAsync(s, op == "search" ? null : sym, cts.Token);
                    g = await GetAsync(s, url, true, cts.Token);
                }
                bool refused = Refused(g.Status, g.Body);
                string error = refused
                    ? "The " + s.Name + " website refused the request (HTTP " + g.Status + (g.Body.IndexOf("Access Denied", StringComparison.OrdinalIgnoreCase) >= 0 ? " — Access Denied" : "") +
                      "). It blocks some networks and automated readers; it is tried again later."
                    : g.Status >= 400 ? "The " + s.Name + " website answered HTTP " + g.Status + "." : null;
                return new { ok = !refused && g.Status < 400, status = g.Status, body = refused ? "" : g.Body, url = g.Url, truncated = g.Truncated, ms = sw.ElapsedMilliseconds, refused, error };
            }
            catch (OperationCanceledException) { return new { ok = false, error = "The " + s.Name + " website did not answer within 45 s.", ms = sw.ElapsedMilliseconds }; }
            catch (HttpRequestException he) { return new { ok = false, error = "Could not reach the " + s.Name + " website: " + he.Message, ms = sw.ElapsedMilliseconds }; }
            finally { s.Gate.Release(); }
        }
    }
}
