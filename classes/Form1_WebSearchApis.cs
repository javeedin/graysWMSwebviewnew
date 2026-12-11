using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace WMSApp
{
    /// <summary>
    /// Internet Search - paid / free-tier search APIs (Serper.dev, Brave Search API, Tavily, SerpApi).
    ///   webApiStatus      which providers have a key on this PC (never the key: only its last 4 characters), when it was
    ///                     saved, searches made this month on this PC, the last error.
    ///   webApiKeySave     {provider, key, force} - the key is tried with one small search first; a key the provider refuses
    ///                     (HTTP 401 / 403) is not saved unless force. Saved DPAPI-encrypted (current Windows user) in
    ///                     %APPDATA%\GraysWMS\InternetSearch\search-keys.json. Audited (source INTERNETSEARCH), never the key.
    ///   webApiKeyDelete   {provider}
    ///   webApiTest        {provider} - one small search with the saved key.
    ///   webApiSearch      {provider, query, kind web | news, country (2 letters), time h | d | w | m | y, num, depth, topic}
    ///                     → {ok, items [{url, title, snippet, date, type, source, content, image}], quick, kg, related, ms}.
    /// The page never holds a key: the host adds it to the request. The addresses are fixed here, so nothing else can be called.
    /// </summary>
    public partial class Form1
    {
        private sealed class WebApiProvider
        {
            public string Id, Name, Dashboard;
        }

        private static readonly Dictionary<string, WebApiProvider> WEB_APIS = new Dictionary<string, WebApiProvider>(StringComparer.Ordinal)
        {
            ["serper"] = new WebApiProvider { Id = "serper", Name = "Serper.dev", Dashboard = "serper.dev" },
            ["brave"] = new WebApiProvider { Id = "brave", Name = "Brave Search API", Dashboard = "api-dashboard.search.brave.com" },
            ["tavily"] = new WebApiProvider { Id = "tavily", Name = "Tavily", Dashboard = "app.tavily.com" },
            ["serpapi"] = new WebApiProvider { Id = "serpapi", Name = "SerpApi", Dashboard = "serpapi.com/manage-api-key" }
        };

        private static readonly object _webApiLock = new object();
        private static readonly Dictionary<string, string> _webApiLastError = new Dictionary<string, string>(StringComparer.Ordinal);
        private static readonly HttpClient _webApiHttp = CreateWebApiClient();

        private static HttpClient CreateWebApiClient()
        {
            var h = new HttpClientHandler { AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate | DecompressionMethods.Brotli, UseCookies = false };
            var c = new HttpClient(h) { Timeout = Timeout.InfiniteTimeSpan };
            c.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "GraysWMS-InternetSearch/1.0");
            return c;
        }

        private static string WebApiFolder()
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "GraysWMS", "InternetSearch");
            Directory.CreateDirectory(dir);
            return dir;
        }
        private static string WebApiKeyFile() => Path.Combine(WebApiFolder(), "search-keys.json");
        private static string WebApiUsageFile() => Path.Combine(WebApiFolder(), "search-usage.json");

        private static JsonObject WebApiReadJson(string file)
        {
            try { if (File.Exists(file)) return JsonNode.Parse(File.ReadAllText(file)) as JsonObject ?? new JsonObject(); } catch { }
            return new JsonObject();
        }
        private static void WebApiWriteJson(string file, JsonObject o)
        {
            string tmp = file + ".tmp";
            File.WriteAllText(tmp, o.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
            File.Move(tmp, file, true);
        }

        private static string WebApiProtect(string key)
        {
            byte[] b = Encoding.UTF8.GetBytes(key);
            if (OperatingSystem.IsWindows()) return "dpapi:" + Convert.ToBase64String(ProtectedData.Protect(b, null, DataProtectionScope.CurrentUser));
            return "plain:" + Convert.ToBase64String(b);      // tests on Linux only
        }
        private static string WebApiUnprotect(string stored)
        {
            if (string.IsNullOrEmpty(stored)) return null;
            try
            {
                if (stored.StartsWith("dpapi:", StringComparison.Ordinal) && OperatingSystem.IsWindows())
                    return Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(stored.Substring(6)), null, DataProtectionScope.CurrentUser));
                if (stored.StartsWith("plain:", StringComparison.Ordinal) && !OperatingSystem.IsWindows())
                    return Encoding.UTF8.GetString(Convert.FromBase64String(stored.Substring(6)));
            }
            catch (Exception ex) { Debug.WriteLine("[InternetSearch] key unreadable: " + ex.Message); }
            return null;
        }

        private static string WebApiKey(string provider)
        {
            lock (_webApiLock)
            {
                var o = WebApiReadJson(WebApiKeyFile());
                return o[provider] is JsonObject p ? WebApiUnprotect((string)p["key"]) : null;
            }
        }

        private static void WebApiCount(string provider)
        {
            try
            {
                lock (_webApiLock)
                {
                    var o = WebApiReadJson(WebApiUsageFile());
                    string month = DateTime.Now.ToString("yyyy-MM");
                    var m = o[month] as JsonObject ?? new JsonObject();
                    m[provider] = ((int?)m[provider] ?? 0) + 1;
                    o[month] = m;
                    foreach (var old in o.Select(kv => kv.Key).Where(k => string.CompareOrdinal(k, DateTime.Now.AddMonths(-3).ToString("yyyy-MM")) < 0).ToList()) o.Remove(old);
                    WebApiWriteJson(WebApiUsageFile(), o);
                }
            }
            catch { }
        }

        private object WebApiStatus()
        {
            var providers = new Dictionary<string, object>();
            lock (_webApiLock)
            {
                var keys = WebApiReadJson(WebApiKeyFile());
                var usage = WebApiReadJson(WebApiUsageFile());
                var month = usage[DateTime.Now.ToString("yyyy-MM")] as JsonObject;
                foreach (var p in WEB_APIS.Values)
                {
                    var k = keys[p.Id] as JsonObject;
                    string key = k != null ? WebApiUnprotect((string)k["key"]) : null;
                    _webApiLastError.TryGetValue(p.Id, out var err);
                    providers[p.Id] = new
                    {
                        hasKey = !string.IsNullOrEmpty(key),
                        unreadable = k != null && string.IsNullOrEmpty(key),
                        tail = string.IsNullOrEmpty(key) || key.Length < 8 ? "" : key.Substring(key.Length - 4),
                        savedAt = (string)k?["savedAt"],
                        savedBy = (string)k?["savedBy"],
                        month = (int?)month?[p.Id] ?? 0,
                        lastError = err
                    };
                }
            }
            return new { ok = true, providers, vault = "Windows (DPAPI, this Windows user)" };
        }

        private async Task<object> WebApiKeySaveAsync(JsonElement root, string user)
        {
            string provider = WebStr(root, "provider") ?? "";
            if (!WEB_APIS.TryGetValue(provider, out var p)) return new { ok = false, error = "Unknown search API " + provider };
            string key = (WebStr(root, "key") ?? "").Trim();
            if (key.Length < 8 || key.Length > 300 || key.Any(ch => ch <= ' ' || ch > '~'))
                return new { ok = false, error = "That does not look like an API key — paste the key exactly as " + p.Name + " shows it." };

            object test = null;
            if (!WebBool(root, "force", false))
            {
                var r = await WebApiCallAsync(p.Id, key, "test", "web", "", "", 3, null, null, false);
                if (!r.Ok && (r.Status == 401 || r.Status == 403))
                    return new { ok = false, refused = true, status = r.Status, error = r.Error };
                test = new { ok = r.Ok, status = r.Status, error = r.Error, items = r.Items.Count, ms = r.Ms };
            }
            lock (_webApiLock)
            {
                var o = WebApiReadJson(WebApiKeyFile());
                o[p.Id] = new JsonObject { ["key"] = WebApiProtect(key), ["savedAt"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm"), ["savedBy"] = user };
                WebApiWriteJson(WebApiKeyFile(), o);
                _webApiLastError.Remove(p.Id);
            }
            AiControl.Audit(new AiControl.AuditEvent { User = user, Source = "INTERNETSEARCH", Action = "web_api_key_save", Target = p.Name, Detail = "key …" + (key.Length >= 8 ? key.Substring(key.Length - 4) : "") });
            return new { ok = true, saved = true, test };
        }

        private object WebApiKeyDelete(JsonElement root, string user)
        {
            string provider = WebStr(root, "provider") ?? "";
            if (!WEB_APIS.TryGetValue(provider, out var p)) return new { ok = false, error = "Unknown search API " + provider };
            lock (_webApiLock)
            {
                var o = WebApiReadJson(WebApiKeyFile());
                o.Remove(p.Id);
                WebApiWriteJson(WebApiKeyFile(), o);
                _webApiLastError.Remove(p.Id);
            }
            AiControl.Audit(new AiControl.AuditEvent { User = user, Source = "INTERNETSEARCH", Action = "web_api_key_delete", Target = p.Name });
            return new { ok = true };
        }

        private async Task<object> WebApiSearchAsync(JsonElement root, bool test)
        {
            string provider = WebStr(root, "provider") ?? "";
            if (!WEB_APIS.TryGetValue(provider, out var p)) return new { ok = false, error = "Unknown search API " + provider };
            string key = WebApiKey(p.Id);
            if (string.IsNullOrEmpty(key)) return new { ok = false, noKey = true, error = "No " + p.Name + " key is saved on this PC — add it under Search APIs." };
            string query = test ? "stock market today" : (WebStr(root, "query") ?? "").Trim();
            if (query.Length == 0) return new { ok = false, error = "Nothing to search for." };
            if (query.Length > 400) query = query.Substring(0, 400);
            string kind = WebStr(root, "kind") == "news" ? "news" : "web";
            string country = (WebStr(root, "country") ?? "").Trim().ToUpperInvariant();
            if (!Regex.IsMatch(country, "^[A-Z]{2}$")) country = "";
            string time = WebStr(root, "time") ?? "";
            if (!Regex.IsMatch(time, "^[hdwmy]?$")) time = "";
            int num = test ? 3 : WebInt(root, "num", 10, 1, 20);
            string depth = WebStr(root, "depth") == "advanced" ? "advanced" : "basic";
            string topic = WebStr(root, "topic");
            if (topic != "news" && topic != "finance") topic = null;

            var r = await WebApiCallAsync(p.Id, key, query, kind, country, time, num, depth, topic, true);
            lock (_webApiLock) { if (r.Ok) _webApiLastError.Remove(p.Id); else _webApiLastError[p.Id] = DateTime.Now.ToString("HH:mm") + " · " + r.Error; }
            if (!r.Ok) return new { ok = false, status = r.Status, error = r.Error, ms = r.Ms };
            return new { ok = true, provider = p.Id, items = r.Items, quick = r.Quick, kg = r.Kg, related = r.Related, credits = r.Credits, ms = r.Ms, test };
        }

        // ─────────────── the calls ───────────────

        private sealed class WebApiResult
        {
            public bool Ok; public int Status; public string Error; public long Ms;
            public List<Dictionary<string, string>> Items = new List<Dictionary<string, string>>();
            public object Quick, Kg; public List<string> Related = new List<string>(); public double? Credits;
        }

        private static readonly Dictionary<string, string> WEB_TAVILY_COUNTRY = new Dictionary<string, string>
        {
            ["IN"] = "india", ["AE"] = "united arab emirates", ["SA"] = "saudi arabia", ["MU"] = "mauritius", ["GB"] = "united kingdom",
            ["US"] = "united states", ["SG"] = "singapore", ["AU"] = "australia", ["ZA"] = "south africa"
        };

        private static async Task<WebApiResult> WebApiCallAsync(string provider, string key, string query, string kind, string country, string time, int num,
            string depth, string topic, bool count)
        {
            var sw = Stopwatch.StartNew();
            var res = new WebApiResult();
            try
            {
                switch (provider)
                {
                    case "serper": await SerperAsync(res, key, query, kind, country, time, num); break;
                    case "brave": await BraveAsync(res, key, query, kind, country, time, num); break;
                    case "tavily": await TavilyAsync(res, key, query, kind, country, time, num, depth, topic); break;
                    case "serpapi": await SerpApiAsync(res, key, query, kind, country, time, num); break;
                    default: res.Error = "Unknown search API"; break;
                }
                if (count && res.Status > 0) WebApiCount(provider);
            }
            catch (TaskCanceledException) { res.Ok = false; res.Error = WEB_APIS[provider].Name + " did not answer within 15 seconds."; }
            catch (HttpRequestException ex) { res.Ok = false; res.Error = WEB_APIS[provider].Name + " could not be reached: " + ex.Message; }
            catch (Exception ex) { res.Ok = false; res.Error = WEB_APIS[provider].Name + ": " + ex.Message; }
            if (!string.IsNullOrEmpty(res.Error) && key.Length >= 8) res.Error = res.Error.Replace(key, "…");    // never echo a key
            res.Ms = sw.ElapsedMilliseconds;
            return res;
        }

        /// <summary>Sends one request; status + body. The key travels only in the request the caller built.</summary>
        private static async Task<(int status, string body)> WebApiSendAsync(HttpRequestMessage req)
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            using var resp = await _webApiHttp.SendAsync(req, cts.Token);
            string body = await resp.Content.ReadAsStringAsync(cts.Token);
            return ((int)resp.StatusCode, body);
        }

        /// <summary>A refusal in plain words, with the provider's own message when it gave one.</summary>
        private static string WebApiProblem(string provider, int status, string body)
        {
            var p = WEB_APIS[provider];
            string said = "";
            try
            {
                var j = JsonNode.Parse(body);
                said = WebApiPick(j, "message") ?? WebApiPick(j, "error", "detail") ?? WebApiPick(j, "error", "message") ?? WebApiPick(j, "detail", "error")
                    ?? WebApiPick(j, "detail") ?? WebApiPick(j, "error") ?? "";
            }
            catch { said = body != null && body.Length < 200 && !body.TrimStart().StartsWith("<") ? body.Trim() : ""; }
            if (said.Length > 240) said = said.Substring(0, 240) + "…";
            string why = status switch
            {
                401 or 403 => p.Name + " refused the key (HTTP " + status + "). Check the key on " + p.Dashboard + ".",
                402 => p.Name + " says the plan needs payment or the credits are used up (HTTP 402).",
                429 => p.Name + ": too many searches, or this month's free searches are used up (HTTP 429).",
                >= 500 => p.Name + " is having trouble (HTTP " + status + ") — try again in a moment.",
                _ => p.Name + " refused the search (HTTP " + status + ")."
            };
            return said.Length > 0 && !why.Contains(said) ? why + " " + said : why;
        }

        /// <summary>A string at a path of object properties, else null (never throws on another shape).</summary>
        private static string WebApiPick(JsonNode n, params string[] path)
        {
            try
            {
                foreach (var name in path) { if (n is JsonObject o && o.TryGetPropertyValue(name, out var c)) n = c; else return null; }
                return n is JsonValue v && v.TryGetValue<string>(out var s) && !string.IsNullOrWhiteSpace(s) ? s : null;
            }
            catch { return null; }
        }

        private static string WebApiText(JsonNode n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : (n == null ? "" : n is JsonValue ? n.ToString() : "");
        private static string WebApiStrip(string s) => string.IsNullOrEmpty(s) ? "" : WebUtility.HtmlDecode(Regex.Replace(s, "<[^>]+>", "")).Trim();

        private static void WebApiAdd(WebApiResult r, string url, string title, string snippet, string date, string type, string source = null, string content = null, string image = null)
        {
            if (string.IsNullOrWhiteSpace(url) || !Regex.IsMatch(url, "^https?://", RegexOptions.IgnoreCase)) return;
            var d = new Dictionary<string, string> { ["url"] = url, ["title"] = WebApiStrip(title), ["snippet"] = WebApiStrip(snippet), ["type"] = type };
            if (!string.IsNullOrEmpty(date)) d["date"] = date;
            if (!string.IsNullOrEmpty(source)) d["source"] = WebApiStrip(source);
            if (!string.IsNullOrEmpty(content)) d["content"] = content.Length > 4000 ? content.Substring(0, 4000) : content;
            if (!string.IsNullOrEmpty(image) && image.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) d["image"] = image;
            r.Items.Add(d);
        }

        private static async Task SerperAsync(WebApiResult r, string key, string q, string kind, string country, string time, int num)
        {
            var body = new JsonObject { ["q"] = q, ["hl"] = "en", ["num"] = Math.Max(10, num) };
            if (country.Length == 2) body["gl"] = country.ToLowerInvariant();
            if (time.Length == 1) body["tbs"] = "qdr:" + time;
            var req = new HttpRequestMessage(HttpMethod.Post, kind == "news" ? "https://google.serper.dev/news" : "https://google.serper.dev/search")
            { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") };
            req.Headers.TryAddWithoutValidation("X-API-KEY", key);
            var (status, text) = await WebApiSendAsync(req);
            r.Status = status;
            if (status != 200) { r.Error = WebApiProblem("serper", status, text); return; }
            var j = JsonNode.Parse(text);
            foreach (var x in (j?["organic"] as JsonArray) ?? new JsonArray()) WebApiAdd(r, WebApiText(x?["link"]), WebApiText(x?["title"]), WebApiText(x?["snippet"]), WebApiText(x?["date"]), "web");
            foreach (var x in (j?["news"] as JsonArray) ?? new JsonArray()) WebApiAdd(r, WebApiText(x?["link"]), WebApiText(x?["title"]), WebApiText(x?["snippet"]), WebApiText(x?["date"]), "news", WebApiText(x?["source"]), null, WebApiText(x?["imageUrl"]));
            foreach (var x in (j?["topStories"] as JsonArray) ?? new JsonArray()) WebApiAdd(r, WebApiText(x?["link"]), WebApiText(x?["title"]), WebApiText(x?["source"]), WebApiText(x?["date"]), "news", WebApiText(x?["source"]), null, WebApiText(x?["imageUrl"]));
            var ab = j?["answerBox"];
            if (ab != null)
            {
                string a = WebApiText(ab["answer"]); if (a.Length == 0) a = WebApiText(ab["snippet"]);
                if (a.Length > 0) r.Quick = new { text = a, url = WebApiText(ab["link"]), title = WebApiText(ab["title"]) };
            }
            var kg = j?["knowledgeGraph"];
            if (kg != null && WebApiText(kg["title"]).Length > 0)
            {
                var attrs = new Dictionary<string, string>();
                if (kg["attributes"] is JsonObject ao) foreach (var kv in ao.Take(12)) attrs[kv.Key] = WebApiText(kv.Value);
                r.Kg = new { title = WebApiText(kg["title"]), type = WebApiText(kg["type"]), description = WebApiText(kg["description"]), url = WebApiText(kg["descriptionLink"]), website = WebApiText(kg["website"]), image = WebApiText(kg["imageUrl"]), attributes = attrs };
            }
            foreach (var x in (j?["relatedSearches"] as JsonArray) ?? new JsonArray()) { string s = WebApiText(x?["query"]); if (s.Length > 0 && r.Related.Count < 8) r.Related.Add(s); }
            r.Ok = true;
        }

        private static async Task BraveAsync(WebApiResult r, string key, string q, string kind, string country, string time, int num)
        {
            for (int attempt = 0; attempt < 2; attempt++)
            {
                var qs = new List<string> { "q=" + Uri.EscapeDataString(q), "count=" + Math.Min(20, Math.Max(num, 10)), "search_lang=en", "extra_snippets=true",
                    "result_filter=" + (kind == "news" ? "news" : "web,news") };
                if (country.Length == 2 && attempt == 0) qs.Add("country=" + country);
                string fresh = time switch { "h" => "pd", "d" => "pd", "w" => "pw", "m" => "pm", "y" => "py", _ => "" };
                if (fresh.Length > 0) qs.Add("freshness=" + fresh);
                var req = new HttpRequestMessage(HttpMethod.Get, "https://api.search.brave.com/res/v1/web/search?" + string.Join("&", qs));
                req.Headers.TryAddWithoutValidation("X-Subscription-Token", key);
                req.Headers.TryAddWithoutValidation("Accept", "application/json");
                var (status, text) = await WebApiSendAsync(req);
                r.Status = status;
                if ((status == 422 || status == 400) && attempt == 0 && country.Length == 2) continue;    // a country Brave does not cover: once more without it
                if (status != 200) { r.Error = WebApiProblem("brave", status, text); return; }
                var j = JsonNode.Parse(text);
                foreach (var x in (j?["web"]?["results"] as JsonArray) ?? new JsonArray())
                {
                    string snip = WebApiText(x?["description"]);
                    var extra = (x?["extra_snippets"] as JsonArray)?.Select(e => WebApiStrip(WebApiText(e))).Where(e => e.Length > 0).Take(3).ToList();
                    WebApiAdd(r, WebApiText(x?["url"]), WebApiText(x?["title"]), snip, WebApiText(x?["page_age"]).Length > 0 ? WebApiText(x?["page_age"]) : WebApiText(x?["age"]), "web",
                        WebApiText(x?["profile"]?["name"]), extra != null && extra.Count > 0 ? WebApiStrip(snip) + "\n" + string.Join("\n", extra) : null, WebApiText(x?["thumbnail"]?["src"]));
                }
                foreach (var x in (j?["news"]?["results"] as JsonArray) ?? new JsonArray())
                    WebApiAdd(r, WebApiText(x?["url"]), WebApiText(x?["title"]), WebApiText(x?["description"]), WebApiText(x?["page_age"]).Length > 0 ? WebApiText(x?["page_age"]) : WebApiText(x?["age"]), "news",
                        WebApiText(x?["meta_url"]?["hostname"]), null, WebApiText(x?["thumbnail"]?["src"]));
                r.Ok = true;
                return;
            }
        }

        private static async Task TavilyAsync(WebApiResult r, string key, string q, string kind, string country, string time, int num, string depth, string topic)
        {
            string useTopic = topic ?? (kind == "news" ? "news" : "general");
            bool withCountry = useTopic == "general" && WEB_TAVILY_COUNTRY.ContainsKey(country);
            for (int attempt = 0; attempt < 3; attempt++)
            {
                var body = new JsonObject
                {
                    ["query"] = q, ["search_depth"] = depth ?? "basic", ["topic"] = useTopic, ["max_results"] = Math.Min(20, Math.Max(num, 5)),
                    ["include_answer"] = false, ["include_raw_content"] = false
                };
                string tr = time switch { "h" => "day", "d" => "day", "w" => "week", "m" => "month", "y" => "year", _ => "" };
                if (tr.Length > 0) body["time_range"] = tr;
                if (withCountry) body["country"] = WEB_TAVILY_COUNTRY[country];
                var req = new HttpRequestMessage(HttpMethod.Post, "https://api.tavily.com/search") { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") };
                req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + key);
                var (status, text) = await WebApiSendAsync(req);
                r.Status = status;
                if ((status == 400 || status == 422) && attempt < 2)
                {
                    if (withCountry && text.IndexOf("country", StringComparison.OrdinalIgnoreCase) >= 0) { withCountry = false; continue; }
                    if (useTopic == "finance" && text.IndexOf("topic", StringComparison.OrdinalIgnoreCase) >= 0) { useTopic = "general"; continue; }
                }
                if (status != 200) { r.Error = WebApiProblem("tavily", status, text); return; }
                var j = JsonNode.Parse(text);
                foreach (var x in (j?["results"] as JsonArray) ?? new JsonArray())
                {
                    string content = WebApiText(x?["content"]);
                    string snip = content.Length > 420 ? content.Substring(0, 400).TrimEnd() + "…" : content;
                    WebApiAdd(r, WebApiText(x?["url"]), WebApiText(x?["title"]), snip, WebApiText(x?["published_date"]), useTopic == "news" ? "news" : "web", null, content);
                }
                try { if (j?["usage"]?["credits"] is JsonValue cv && cv.TryGetValue<double>(out var c)) r.Credits = c; } catch { }
                r.Ok = true;
                return;
            }
        }

        private static async Task SerpApiAsync(WebApiResult r, string key, string q, string kind, string country, string time, int num)
        {
            var qs = new List<string> { "engine=google", "q=" + Uri.EscapeDataString(q), "hl=en", "num=" + Math.Max(10, num) };
            if (country.Length == 2) qs.Add("gl=" + country.ToLowerInvariant());
            if (time.Length == 1) qs.Add("tbs=qdr:" + time);
            if (kind == "news") qs.Add("tbm=nws");
            qs.Add("api_key=" + Uri.EscapeDataString(key));
            var req = new HttpRequestMessage(HttpMethod.Get, "https://serpapi.com/search.json?" + string.Join("&", qs));
            var (status, text) = await WebApiSendAsync(req);
            r.Status = status;
            if (status != 200) { r.Error = WebApiProblem("serpapi", status, text); return; }
            var j = JsonNode.Parse(text);
            string err = WebApiText(j?["error"]);
            if (err.Length > 0 && !(j?["organic_results"] is JsonArray)) { r.Error = "SerpApi: " + err; return; }
            foreach (var x in (j?["organic_results"] as JsonArray) ?? new JsonArray()) WebApiAdd(r, WebApiText(x?["link"]), WebApiText(x?["title"]), WebApiText(x?["snippet"]), WebApiText(x?["date"]), "web", WebApiText(x?["source"]));
            foreach (var x in (j?["news_results"] as JsonArray) ?? new JsonArray()) WebApiAdd(r, WebApiText(x?["link"]), WebApiText(x?["title"]), WebApiText(x?["snippet"]), WebApiText(x?["date"]), "news", WebApiText(x?["source"]), null, WebApiText(x?["thumbnail"]));
            foreach (var x in (j?["top_stories"] as JsonArray) ?? new JsonArray()) WebApiAdd(r, WebApiText(x?["link"]), WebApiText(x?["title"]), WebApiText(x?["source"]), WebApiText(x?["date"]), "news", WebApiText(x?["source"]), null, WebApiText(x?["thumbnail"]));
            var ab = j?["answer_box"];
            if (ab != null)
            {
                string a = WebApiText(ab["answer"]); if (a.Length == 0) a = WebApiText(ab["snippet"]);
                if (a.Length == 0 && ab["list"] is JsonArray la) a = string.Join("; ", la.Select(WebApiText));
                if (a.Length > 0) r.Quick = new { text = a, url = WebApiText(ab["link"]), title = WebApiText(ab["title"]) };
            }
            var kg = j?["knowledge_graph"];
            if (kg != null && WebApiText(kg["title"]).Length > 0)
                r.Kg = new { title = WebApiText(kg["title"]), type = WebApiText(kg["type"]), description = WebApiText(kg["description"]), url = WebApiText(kg["source"]?["link"]), website = WebApiText(kg["website"]), image = "", attributes = new Dictionary<string, string>() };
            foreach (var x in (j?["related_searches"] as JsonArray) ?? new JsonArray()) { string s = WebApiText(x?["query"]); if (s.Length > 0 && r.Related.Count < 8) r.Related.Add(s); }
            r.Ok = true;
        }
    }
}
