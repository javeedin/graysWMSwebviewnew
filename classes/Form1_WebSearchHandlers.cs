using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Anthropic;
using Anthropic.Models.Messages;
using Microsoft.Web.WebView2.WinForms;

namespace WMSApp
{
    /// <summary>
    /// Internet Search (internetsearch/index.html) - "web*" IPC actions, reply webResponse.
    ///   webAsk       Claude with its server-side web search (and, when asked, web fetch) tools: a question → a Markdown
    ///                answer with numbered citations, the sources it read, the searches it ran. Also answers from the
    ///                page's own knowledge-base passages (context) with or without the web. The Fusion SQL Claude key
    ///                (never sent to the page), the AI kill switch first, every call audited (source INTERNETSEARCH, model,
    ///                tokens, searches, cost), text masked with DllInspector.Redact before it leaves the PC.
    ///   webFetch     one public web page read for the reader / knowledge base: http(s) only, a browser User-Agent,
    ///                redirects followed by hand (≤ 5) and every hop's host checked — loopback, private, link-local,
    ///                carrier-grade NAT and multicast addresses are refused — ≤ 8 MB, charset from the header or the page.
    ///   webExchange  the public NSE / BSE websites (search, quote, daily history) when Yahoo has no prices for a share:
    ///                fixed addresses, cookies per site, the page names only the operation and checked values (ExchangeSites.cs).
    ///   webAiStatus  whether a Claude key is saved, the model, whether the AI is paused.
    ///   webApi*      Serper / Brave / Tavily / SerpApi keys (DPAPI) and searches through them (Form1_WebSearchApis.cs).
    /// hostCaps advertises webAsk / webFetch so a page can fall back on an older exe (which never answers).
    /// </summary>
    public partial class Form1
    {
        private static bool IsWebSearchAction(string action) =>
            action != null && action.Length > 3 && action.StartsWith("web", StringComparison.Ordinal) && char.IsUpper(action[3]);

        private const int WEB_MAX_CHARS = 150_000;

        private static readonly HttpClient _webFetchHttp = CreateWebFetchClient();

        private static HttpClient CreateWebFetchClient()
        {
            var h = new HttpClientHandler
            {
                AllowAutoRedirect = false,
                AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate | DecompressionMethods.Brotli,
                UseCookies = false
            };
            var c = new HttpClient(h) { Timeout = Timeout.InfiniteTimeSpan };
            c.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 GraysWMS-InternetSearch/1.0");
            c.DefaultRequestHeaders.TryAddWithoutValidation("Accept-Language", "en-GB,en;q=0.9");
            return c;
        }

        private async Task HandleWebSearchAction(WebView2 wv, string action, JsonElement root, string requestId)
        {
            object data;
            string user = WebStr(root, "appUser");
            if (string.IsNullOrWhiteSpace(user) || user == "UNKNOWN") user = Environment.UserName;
            try
            {
                switch (action)
                {
                    case "webAsk": data = await WebAskAsync(root, user); break;
                    case "webFetch": data = await WebFetchAsync(root); break;
                    case "webExchange": data = await ExchangeSites.CallAsync(root); break;
                    case "webApiStatus": data = WebApiStatus(); break;
                    case "webApiKeySave": data = await WebApiKeySaveAsync(root, user); break;
                    case "webApiKeyDelete": data = WebApiKeyDelete(root, user); break;
                    case "webApiTest": data = await WebApiSearchAsync(root, true); break;
                    case "webApiSearch": data = await WebApiSearchAsync(root, false); break;
                    case "webAiStatus":
                        {
                            string key = WMSApp.FusionSql.FusionSqlStore.LoadAiKey();
                            string model = WMSApp.FusionSql.FusionSqlStore.LoadConfig().AiModel;
                            bool on = true;
                            try { on = await AiControl.IsEnabledAsync(user); } catch { }
                            data = new { ok = true, hasKey = !string.IsNullOrEmpty(key), model = string.IsNullOrWhiteSpace(model) ? "claude-opus-5" : model, enabled = on };
                            break;
                        }
                    default: data = new { ok = false, error = "Unknown Internet Search action " + action }; break;
                }
            }
            catch (Exception ex)
            {
                Debug.WriteLine("[InternetSearch] " + action + ": " + ex);
                data = new { ok = false, error = ex.Message };
            }
            PostWebViewMessage(wv, JsonSerializer.Serialize(new { action = "webResponse", requestId, data }));
        }

        private static string WebStr(JsonElement r, string n) =>
            r.ValueKind == JsonValueKind.Object && r.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

        private static bool WebBool(JsonElement r, string n, bool dflt) =>
            r.ValueKind == JsonValueKind.Object && r.TryGetProperty(n, out var v) ? (v.ValueKind == JsonValueKind.True ? true : v.ValueKind == JsonValueKind.False ? false : dflt) : dflt;

        private static int WebInt(JsonElement r, string n, int dflt, int min, int max) =>
            r.ValueKind == JsonValueKind.Object && r.TryGetProperty(n, out var v) && v.TryGetInt32(out var i) ? Math.Clamp(i, min, max) : dflt;

        private static readonly Regex WebDomainRx = new Regex(@"^(?=.{3,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$", RegexOptions.Compiled | RegexOptions.IgnoreCase);

        /// <summary>A list of plain host names (a.com, news.b.org) — anything else (paths, IPs, wildcards) is dropped.</summary>
        private static List<string> WebDomains(JsonElement root, string n)
        {
            var list = new List<string>();
            if (root.TryGetProperty(n, out var a) && a.ValueKind == JsonValueKind.Array)
                foreach (var e in a.EnumerateArray())
                {
                    string d = (e.ValueKind == JsonValueKind.String ? e.GetString() : "")?.Trim().ToLowerInvariant() ?? "";
                    d = Regex.Replace(d, @"^https?://", "").TrimEnd('/');
                    if (d.StartsWith("www.")) d = d.Substring(4);
                    if (WebDomainRx.IsMatch(d) && !list.Contains(d)) list.Add(d);
                    if (list.Count >= 40) break;
                }
            return list;
        }

        private static string WebCut(string s, int max) => string.IsNullOrEmpty(s) ? "" : (s.Length <= max ? s : s.Substring(0, max) + "\n… (cut)");

        // ─────────────────────────────── webAsk ───────────────────────────────

        private const string WEB_SYSTEM = @"You are the research assistant of Internet Search inside Gray's WMS, a warehouse and Oracle Fusion business app.
Answer the user's question accurately and usefully. When the question needs current or factual information, use web search (several searches when the topic has several parts); read a page with web fetch when its full text matters.
Write in Markdown:
- Start with a direct answer of 1 to 3 sentences.
- Then the details, with short headings, bullet lists, and a Markdown table when the user asks for a list or a comparison of several items.
- Use the user's own terms. Give numbers, names and dates exactly as the sources state them; say when sources disagree or when something could not be verified.
- Do not invent sources, numbers or quotes. If the information is not available, say so.
- Do not add a separate list of sources at the end; the app shows the sources it read.";

        private async Task<object> WebAskAsync(JsonElement root, string user)
        {
            if (!await AiControl.IsEnabledAsync(user)) return new { ok = false, error = "The AI is paused (AI Digital Employee › Control)." };
            string key = WMSApp.FusionSql.FusionSqlStore.LoadAiKey();
            if (string.IsNullOrEmpty(key)) return new { ok = false, error = "No Claude API key saved (Fusion SQL › Ask AI › gear)." };

            string query = (WebStr(root, "query") ?? "").Trim();
            if (query.Length == 0) return new { ok = false, error = "Type a question first." };
            query = WebCut(query, 20_000);
            bool useWeb = WebBool(root, "web", true);
            bool useFetch = useWeb && WebBool(root, "fetch", false);
            int maxUses = WebInt(root, "maxUses", 5, 1, 12);
            var allowed = WebDomains(root, "allowedDomains");
            var blocked = allowed.Count > 0 ? new List<string>() : WebDomains(root, "blockedDomains");
            string country = (WebStr(root, "country") ?? "").Trim().ToUpperInvariant();
            if (!Regex.IsMatch(country, "^[A-Z]{2}$")) country = "";

            // The page's own instructions (an agent's role) and knowledge-base passages (numbered S1 … Sn).
            var sys = new StringBuilder(WEB_SYSTEM);
            sys.Append("\nToday's date is ").Append(DateTime.Now.ToString("dddd d MMMM yyyy")).Append('.');
            string extra = WebCut(WebStr(root, "system") ?? "", 20_000);
            if (extra.Length > 0) sys.Append("\n\nInstructions from the user for this assistant:\n").Append(DllInspector.Redact(extra));
            var ctx = new StringBuilder();
            int ctxN = 0;
            if (root.TryGetProperty("context", out var cx) && cx.ValueKind == JsonValueKind.Array)
                foreach (var c in cx.EnumerateArray().Take(40))
                {
                    string text = WebStr(c, "text") ?? "";
                    if (text.Length == 0) continue;
                    if (ctx.Length + text.Length > WEB_MAX_CHARS) break;
                    ctxN++;
                    string n = WebStr(c, "n") ?? ("S" + ctxN);
                    ctx.Append("<source id=\"").Append(n).Append("\" title=\"").Append((WebStr(c, "title") ?? "").Replace("\"", "'"))
                       .Append("\" url=\"").Append((WebStr(c, "url") ?? "").Replace("\"", "'")).Append("\">\n").Append(DllInspector.Redact(text)).Append("\n</source>\n");
                }
            if (ctxN > 0)
                sys.Append("\n\nThe user's knowledge base gave the passages in <knowledge> below. Use them first; cite a passage you use as [S1], [S2] … right after the sentence it supports. ")
                   .Append(useWeb ? "Search the web only for what the passages do not cover or when the user asks for the latest information." : "Answer only from these passages; if they do not contain the answer, say so.")
                   .Append("\n<knowledge>\n").Append(ctx).Append("</knowledge>");

            var messages = new List<MessageParam>();
            int total = 0;
            if (root.TryGetProperty("messages", out var ms) && ms.ValueKind == JsonValueKind.Array)
                foreach (var m in ms.EnumerateArray().TakeLast(20))
                {
                    string role = WebStr(m, "role") ?? "user", text = WebStr(m, "content") ?? "";
                    if (text.Length == 0) continue;
                    if (total + text.Length > WEB_MAX_CHARS) break;
                    total += text.Length;
                    var r = role == "assistant" ? Role.Assistant : Role.User;
                    if (messages.Count > 0 && messages[^1].Role == r) continue;   // keep turns alternating
                    messages.Add(new MessageParam { Role = r, Content = DllInspector.Redact(text) });
                }
            if (messages.Count > 0 && messages[0].Role != Role.User) messages.RemoveAt(0);
            if (messages.Count > 0 && messages[^1].Role == Role.User) messages.RemoveAt(messages.Count - 1);
            messages.Add(new MessageParam { Role = Role.User, Content = DllInspector.Redact(query) });

            string model = WMSApp.FusionSql.FusionSqlStore.LoadConfig().AiModel;
            if (string.IsNullOrWhiteSpace(model)) model = "claude-opus-5";
            string want = (WebStr(root, "model") ?? "").Trim();
            if (want == "fast") model = "claude-haiku-5-5";
            else if (want.Length > 0 && want != "default" && Regex.IsMatch(want, "^claude-[a-z0-9.-]{3,60}$")) model = want;
            int maxTokens = WebInt(root, "maxTokens", 8000, 1024, 32000);

            var sw = Stopwatch.StartNew();
            var client = new AnthropicClient { ApiKey = key };
            bool basicTools = false;
            Anthropic.Models.Messages.Message resp = null;
            var all = new List<ContentBlock>();
            long tin = 0, tout = 0, searches = 0, fetches = 0;
            for (int attempt = 0; attempt < 2; attempt++)
            {
                try
                {
                    all.Clear(); tin = tout = searches = fetches = 0;
                    var convo = new List<MessageParam>(messages);
                    for (int turn = 0; turn < 5; turn++)          // a paused server-tool turn is sent back as it came, at most 4 times
                    {
                        var p = new MessageCreateParams { Model = model, MaxTokens = maxTokens, Messages = convo, System = sys.ToString() };
                        if (useWeb) p = p with { Tools = WebTools(basicTools, useFetch, maxUses, allowed, blocked, country) };
                        resp = await client.Messages.Create(p);
                        if (resp.Usage != null)
                        {
                            tin += Convert.ToInt64(resp.Usage.InputTokens); tout += Convert.ToInt64(resp.Usage.OutputTokens);
                            if (resp.Usage.ServerToolUse != null)
                            {
                                searches += Convert.ToInt64(resp.Usage.ServerToolUse.WebSearchRequests);
                                fetches += Convert.ToInt64(resp.Usage.ServerToolUse.WebFetchRequests);
                            }
                        }
                        all.AddRange(resp.Content);
                        if (resp.StopReason?.Value() != StopReason.PauseTurn) break;
                        convo.Add(new MessageParam { Role = Role.Assistant, Content = resp.Content.Select(b => new ContentBlockParam(b.Json)).ToList() });
                    }
                    break;
                }
                catch (Exception ex) when (attempt == 0 && useWeb && !basicTools && Regex.IsMatch(ex.Message ?? "", "web_(search|fetch)|tool", RegexOptions.IgnoreCase))
                {
                    Debug.WriteLine("[InternetSearch] retrying with the basic web tools: " + ex.Message);
                    basicTools = true;                             // an older model / account: the 2025 web tools
                }
            }
            if (resp == null) return new { ok = false, error = "Claude did not answer." };
            if (resp.StopReason?.Value() == StopReason.Refusal)
                return new { ok = false, error = "Claude declined to answer this question." };

            // Answer text with [n] after each cited sentence; n = the source's place in the list the page shows.
            var sources = new List<Dictionary<string, object>>();
            var srcIndex = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            int SourceNo(string url, string title, string age)
            {
                if (string.IsNullOrWhiteSpace(url)) return 0;
                if (srcIndex.TryGetValue(url, out int k))
                {
                    if (string.IsNullOrEmpty(sources[k - 1]["title"] as string) && !string.IsNullOrEmpty(title)) sources[k - 1]["title"] = title;
                    return k;
                }
                sources.Add(new Dictionary<string, object> { ["url"] = url, ["title"] = title ?? "", ["age"] = age ?? "", ["cited"] = 0, ["quotes"] = new List<string>() });
                srcIndex[url] = sources.Count;
                return sources.Count;
            }
            var queries = new List<string>();
            var fetched = new List<string>();
            var errors = new List<string>();
            var answer = new StringBuilder();
            foreach (var block in all)
            {
                if (block.TryPickServerToolUse(out ServerToolUseBlock su))
                {
                    try
                    {
                        if (su.Input != null && su.Input.TryGetValue("query", out var q) && q.ValueKind == JsonValueKind.String) queries.Add(q.GetString());
                        else if (su.Input != null && su.Input.TryGetValue("url", out var u) && u.ValueKind == JsonValueKind.String) fetched.Add(u.GetString());
                    }
                    catch { }
                }
                else if (block.TryPickWebSearchToolResult(out WebSearchToolResultBlock wr))
                {
                    if (wr.Content.TryPickWebSearchResultBlocks(out var results))
                        foreach (var r in results) SourceNo(r.Url, r.Title, r.PageAge);
                    else if (wr.Content.TryPickError(out var err)) errors.Add("search: " + err.ErrorCode.ToString());
                }
                else if (block.TryPickWebFetchToolResult(out WebFetchToolResultBlock fr))
                {
                    if (fr.Content.TryPickWebFetchBlock(out var fb)) { if (!fetched.Contains(fb.Url)) fetched.Add(fb.Url); SourceNo(fb.Url, "", ""); }
                    else if (fr.Content.TryPickWebFetchToolResultErrorBlock(out var fe)) errors.Add("fetch: " + fe.ErrorCode.ToString());
                }
                else if (block.TryPickText(out TextBlock t))
                {
                    answer.Append(t.Text);
                    if (t.Citations != null && t.Citations.Count > 0)
                    {
                        var marks = new List<int>();
                        foreach (var c in t.Citations)
                            if (c.TryPickCitationsWebSearchResultLocation(out var wc))
                            {
                                int n = SourceNo(wc.Url, wc.Title, "");
                                if (n <= 0) continue;
                                if (!marks.Contains(n)) marks.Add(n);
                                var s = sources[n - 1];
                                s["cited"] = (int)s["cited"] + 1;
                                var qs = (List<string>)s["quotes"];
                                string quote = (wc.CitedText ?? "").Trim();
                                if (quote.Length > 0 && qs.Count < 3 && !qs.Contains(quote)) qs.Add(quote.Length > 400 ? quote.Substring(0, 400) + "…" : quote);
                            }
                        if (marks.Count > 0) answer.Append(string.Concat(marks.Select(n => "[" + n + "]")));
                    }
                }
            }

            double? cost = null;
            try { cost = await AiControl.CostAsync(model, tin, tout, 0, 0, user); } catch { }
            if (searches > 0) cost = (cost ?? 0) + searches * 0.01;      // web search is billed per search ($10 per 1,000)
            string purpose = WebStr(root, "purpose") ?? "ask";
            if (!Regex.IsMatch(purpose, "^[a-z_]{1,30}$")) purpose = "ask";
            AiControl.Audit(new AiControl.AuditEvent
            {
                User = user, Source = "INTERNETSEARCH", Action = "web_" + purpose, Outcome = "OK", Model = model, TokensIn = tin, TokensOut = tout, CostUsd = cost,
                DurationMs = sw.ElapsedMilliseconds, Ref = WebStr(root, "agent"), Target = WebCut(query, 200).Replace("\n… (cut)", "…"),
                Detail = searches + " search(es), " + fetches + " fetch(es), " + sources.Count + " source(s)" + (ctxN > 0 ? ", " + ctxN + " knowledge passage(s)" : "")
            });
            return new
            {
                ok = true, text = answer.ToString(), sources, queries, fetched, errors, model, tokensIn = tin, tokensOut = tout, searches, fetches, cost,
                ms = sw.ElapsedMilliseconds, stop = resp.StopReason?.ToString(), basicTools, knowledge = ctxN
            };
        }

        private static List<ToolUnion> WebTools(bool basic, bool fetch, int maxUses, List<string> allowed, List<string> blocked, string country)
        {
            var tools = new List<ToolUnion>();
            UserLocation loc = country.Length == 2 ? new UserLocation { Country = country } : null;
            if (basic)
            {
                var s = new WebSearchTool20250305 { MaxUses = maxUses };
                if (allowed.Count > 0) s = s with { AllowedDomains = allowed };
                else if (blocked.Count > 0) s = s with { BlockedDomains = blocked };
                if (loc != null) s = s with { UserLocation = loc };
                tools.Add(new ToolUnion(s));
                if (fetch) tools.Add(new ToolUnion(new WebFetchTool20250910 { MaxUses = Math.Min(maxUses, 6) }));
            }
            else
            {
                var s = new WebSearchTool20260318 { MaxUses = maxUses };
                if (allowed.Count > 0) s = s with { AllowedDomains = allowed };
                else if (blocked.Count > 0) s = s with { BlockedDomains = blocked };
                if (loc != null) s = s with { UserLocation = loc };
                tools.Add(new ToolUnion(s));
                if (fetch) tools.Add(new ToolUnion(new WebFetchTool20260318 { MaxUses = Math.Min(maxUses, 6) }));
            }
            return tools;
        }

        // ─────────────────────────────── webFetch ───────────────────────────────

        private static bool WebBlockedAddress(IPAddress ip)
        {
            if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
            if (IPAddress.IsLoopback(ip) || ip.Equals(IPAddress.Any) || ip.Equals(IPAddress.IPv6Any) || ip.Equals(IPAddress.Broadcast)) return true;
            if (ip.AddressFamily == AddressFamily.InterNetwork)
            {
                var b = ip.GetAddressBytes();
                return b[0] == 0 || b[0] == 10 || b[0] == 127 || (b[0] == 169 && b[1] == 254) || (b[0] == 172 && b[1] >= 16 && b[1] <= 31)
                    || (b[0] == 192 && b[1] == 168) || (b[0] == 100 && b[1] >= 64 && b[1] <= 127) || (b[0] == 192 && b[1] == 0 && b[2] == 0)
                    || (b[0] == 198 && (b[1] == 18 || b[1] == 19)) || b[0] >= 224;
            }
            if (ip.AddressFamily == AddressFamily.InterNetworkV6)
            {
                var b = ip.GetAddressBytes();
                return ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal || ip.IsIPv6Multicast || (b[0] & 0xFE) == 0xFC;
            }
            return true;
        }

        /// <summary>Null when the URL may be read; else why not (scheme, a local / private host).</summary>
        private static async Task<string> WebUrlProblemAsync(Uri u)
        {
            if (u == null || !u.IsAbsoluteUri) return "Not a full web address.";
            if (u.Scheme != Uri.UriSchemeHttp && u.Scheme != Uri.UriSchemeHttps) return "Only http and https addresses can be read.";
            string host = u.IdnHost.Trim('[', ']').ToLowerInvariant();
            if (host.Length == 0 || host == "localhost" || host.EndsWith(".localhost") || host.EndsWith(".local") || host.EndsWith(".internal") || !host.Contains('.') && !IPAddress.TryParse(host, out _))
                return "Addresses on this PC or the local network are not read (" + host + ").";
            IPAddress[] ips;
            if (IPAddress.TryParse(host, out var lit)) ips = new[] { lit };
            else
            {
                try { ips = await Dns.GetHostAddressesAsync(host); }
                catch (Exception ex) { return "The site's name could not be found (" + host + "): " + ex.Message; }
            }
            if (ips.Length == 0) return "The site's name could not be found (" + host + ").";
            if (ips.Any(WebBlockedAddress)) return "Addresses on this PC or the local network are not read (" + host + ").";
            return null;
        }

        private async Task<object> WebFetchAsync(JsonElement root)
        {
            string url = (WebStr(root, "url") ?? "").Trim();
            if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return new { ok = false, error = "Not a full web address: " + url };
            int maxBytes = WebInt(root, "maxBytes", 3_000_000, 50_000, 8_000_000);
            int timeoutS = WebInt(root, "timeoutS", 25, 5, 60);
            var sw = Stopwatch.StartNew();
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(timeoutS));
            HttpResponseMessage resp = null;
            try
            {
                for (int hop = 0; hop <= 5; hop++)
                {
                    string why = await WebUrlProblemAsync(uri);
                    if (why != null) return new { ok = false, error = why, finalUrl = uri.ToString() };
                    var req = new HttpRequestMessage(HttpMethod.Get, uri);
                    req.Headers.TryAddWithoutValidation("Accept", WebStr(root, "accept") ?? "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,application/json;q=0.8,*/*;q=0.5");
                    resp?.Dispose();
                    resp = await _webFetchHttp.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, cts.Token);
                    int code = (int)resp.StatusCode;
                    if (code >= 300 && code < 400 && resp.Headers.Location != null)
                    {
                        if (hop == 5) return new { ok = false, error = "Too many redirects.", finalUrl = uri.ToString() };
                        uri = resp.Headers.Location.IsAbsoluteUri ? resp.Headers.Location : new Uri(uri, resp.Headers.Location);
                        continue;
                    }
                    break;
                }
                string ctype = resp.Content.Headers.ContentType?.MediaType ?? "";
                string charset = resp.Content.Headers.ContentType?.CharSet;
                bool textual = ctype.Length == 0 || ctype.StartsWith("text/") || ctype.Contains("html") || ctype.Contains("xml") || ctype.Contains("json") || ctype.Contains("javascript");
                long? len = resp.Content.Headers.ContentLength;
                if (!textual)
                    return new { ok = true, status = (int)resp.StatusCode, finalUrl = uri.ToString(), contentType = ctype, binary = true, bytes = len ?? 0, body = "", truncated = false, ms = sw.ElapsedMilliseconds };
                using var stream = await resp.Content.ReadAsStreamAsync(cts.Token);
                using var buf = new System.IO.MemoryStream();
                var chunk = new byte[81920];
                bool truncated = false;
                int n;
                while ((n = await stream.ReadAsync(chunk.AsMemory(0, chunk.Length), cts.Token)) > 0)
                {
                    int take = (int)Math.Min(n, maxBytes - buf.Length);
                    buf.Write(chunk, 0, take);
                    if (buf.Length >= maxBytes) { truncated = true; break; }
                }
                byte[] bytes = buf.ToArray();
                Encoding enc = null;
                try { if (!string.IsNullOrWhiteSpace(charset)) enc = Encoding.GetEncoding(charset.Trim('"', '\'', ' ')); } catch { }
                if (enc == null)
                {
                    string head = Encoding.ASCII.GetString(bytes, 0, Math.Min(bytes.Length, 4096));
                    var m = Regex.Match(head, @"<meta[^>]+charset\s*=\s*[""']?([A-Za-z0-9_\-]+)", RegexOptions.IgnoreCase);
                    try { if (m.Success) enc = Encoding.GetEncoding(m.Groups[1].Value); } catch { }
                }
                string body = (enc ?? new UTF8Encoding(false)).GetString(bytes);
                if (body.Length > 0 && body[0] == '﻿') body = body.Substring(1);
                return new { ok = true, status = (int)resp.StatusCode, finalUrl = uri.ToString(), contentType = ctype, binary = false, bytes = bytes.Length, body, truncated, ms = sw.ElapsedMilliseconds };
            }
            catch (OperationCanceledException) { return new { ok = false, error = "The site did not answer within " + timeoutS + " s.", finalUrl = uri.ToString() }; }
            catch (HttpRequestException ex) { return new { ok = false, error = "Could not read the page: " + ex.Message, finalUrl = uri.ToString() }; }
            finally { resp?.Dispose(); }
        }
    }
}
