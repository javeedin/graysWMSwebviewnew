using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace WMSApp
{
    /// <summary>
    /// Internet Search › Buy &amp; sell planner › Trading accounts (internetsearch/is-broker.js) - "broker*" IPC actions, reply brokerResponse.
    /// The planner READS a person's own broker account (holdings, positions, funds) to compare it with a plan. It never places an
    /// order through an API: orders go to Kite as a basket that the person reviews and places in Kite itself.
    ///   brokerStatus        the accounts on this PC (never a key, a secret or a session - only the last 4 of the key) + the sign-in in progress
    ///   brokerSave          {id?, broker, label, clientId, redirect, apiKey, apiSecret, accessToken} - secrets DPAPI-encrypted for this Windows user in
    ///                       %APPDATA%\GraysWMS\Brokers\accounts.json; a blank secret keeps the saved one. Dhan's pasted token is tried at once.
    ///   brokerDelete        {id}
    ///   brokerSignIn        {id} - opens the broker's own login in a window of this app. The window catches the redirect address (a GET with
    ///                       ?request_token / code / auth_code / auth_token, or ICICI's form POST of API_Session) before it loads - nothing has to
    ///                       listen there - and exchanges it for a session here. The page polls brokerSignInState.
    ///   brokerSignInPaste   {id, url} - the same from an address copied out of a browser
    ///   brokerSignInState   → {id, state open | working | done | error | closed, error, userName}
    ///   brokerSignOut       {id} - forgets the session (and ends it at Zerodha / Upstox)
    ///   brokerRead          {id, what profile | holdings | positions | funds} → {ok, data (the broker's answer), ms} | {ok:false, expired, error}
    ///   brokerLog           the last 80 calls (what, path, status, ms) - no keys, no answers
    ///   brokerBasket        {id, orders [{code, side, qty, price, type}]} - Zerodha only: Kite's basket page with these orders, in a window of this app
    ///   brokerQuotes / brokerLiveStart / brokerLiveTicks / brokerLiveStop - live prices of the account (Form1_BrokerLive.cs)
    /// Hosts are fixed here (the page names only the account and what to read). Audited (source INTERNETSEARCH), never a secret.
    /// </summary>
    public partial class Form1
    {
        private static bool IsBrokerAction(string action) =>
            action != null && action.Length > 6 && action.StartsWith("broker", StringComparison.Ordinal) && char.IsUpper(action[6]);

        private sealed class BrokerDef
        {
            public string Id, Name, How, Redirect;
        }

        private const string BROKER_REDIRECT = "https://grays-wms.example/broker/callback";
        private static readonly Dictionary<string, BrokerDef> BROKER_DEFS = new Dictionary<string, BrokerDef>(StringComparer.Ordinal)
        {
            ["zerodha"] = new BrokerDef { Id = "zerodha", Name = "Zerodha", How = "oauth", Redirect = BROKER_REDIRECT },
            ["icici"] = new BrokerDef { Id = "icici", Name = "ICICI Direct", How = "oauth", Redirect = "https://127.0.0.1:5089/broker/callback" },
            ["upstox"] = new BrokerDef { Id = "upstox", Name = "Upstox", How = "oauth", Redirect = BROKER_REDIRECT },
            ["fyers"] = new BrokerDef { Id = "fyers", Name = "FYERS", How = "oauth", Redirect = "https://trade.fyers.in/api-login/redirect-uri/index.html" },
            ["angel"] = new BrokerDef { Id = "angel", Name = "Angel One", How = "oauth", Redirect = BROKER_REDIRECT },
            ["dhan"] = new BrokerDef { Id = "dhan", Name = "Dhan", How = "token", Redirect = null }
        };

        private static readonly object _bkLock = new object();
        private static readonly HttpClient _bkHttp = CreateBrokerClient();
        private static readonly LinkedList<object> _bkLog = new LinkedList<object>();
        private sealed class BrokerSignInRun { public string Id, State = "open", Error, UserName, Nonce, Redirect; public DateTime Started = DateTime.Now; public int Done; }
        private static BrokerSignInRun _bkRun;
        private System.Windows.Forms.Form _bkForm;
        private WebView2 _bkWv;

        private static HttpClient CreateBrokerClient()
        {
            var h = new HttpClientHandler { AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate | DecompressionMethods.Brotli, UseCookies = false, AllowAutoRedirect = false };
            var c = new HttpClient(h) { Timeout = TimeSpan.FromSeconds(30) };
            c.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "GraysWMS-Planner/1.0");
            return c;
        }

        // ─────────────── storage ───────────────
        private static string BrokerFile()
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "GraysWMS", "Brokers");
            Directory.CreateDirectory(dir);
            return Path.Combine(dir, "accounts.json");
        }
        private static JsonObject BrokerAll()
        {
            var o = WebApiReadJson(BrokerFile());
            if (!(o["accounts"] is JsonObject)) o["accounts"] = new JsonObject();
            return o;
        }
        private static JsonObject BrokerAcct(JsonObject all, string id) => id != null ? (all["accounts"] as JsonObject)?[id] as JsonObject : null;
        private static string BkS(JsonObject a, string n) => a?[n] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
        private static string BkSecret(JsonObject a, string n) => WebApiUnprotect(BkS(a, n));

        private async Task HandleBrokerAction(WebView2 wv, string action, JsonElement root, string requestId)
        {
            object data;
            string user = WebStr(root, "appUser");
            if (string.IsNullOrWhiteSpace(user) || user == "UNKNOWN") user = Environment.UserName;
            try
            {
                switch (action)
                {
                    case "brokerStatus": data = BrokerStatus(); break;
                    case "brokerSave": data = await BrokerSaveAsync(root, user); break;
                    case "brokerDelete": data = BrokerDelete(root, user); break;
                    case "brokerSignIn": data = BrokerSignIn(root, user); break;
                    case "brokerSignInPaste": data = await BrokerSignInPasteAsync(root, user); break;
                    case "brokerSignInState": data = BrokerSignInState(); break;
                    case "brokerSignOut": data = await BrokerSignOutAsync(root, user); break;
                    case "brokerRead": data = await BrokerReadAsync(WebStr(root, "id"), WebStr(root, "what") ?? "holdings"); break;
                    case "brokerLog": lock (_bkLock) data = new { ok = true, calls = _bkLog.ToList(), quotes = BkQuoteStatsView() }; break;
                    case "brokerBasket": data = BrokerBasket(root, user); break;
                    case "brokerQuotes": data = await BrokerQuotesAsync(root); break;
                    case "brokerLiveStart": data = await BrokerLiveStartAsync(root); break;
                    case "brokerLiveTicks": data = BrokerLiveTicks(root); break;
                    case "brokerLiveStop": data = BrokerLiveStop(root); break;
                    default: data = new { ok = false, error = "Unknown trading-account action " + action }; break;
                }
            }
            catch (Exception ex)
            {
                Debug.WriteLine("[Broker] " + action + ": " + ex);
                data = new { ok = false, error = ex.Message };
            }
            PostWebViewMessage(wv, JsonSerializer.Serialize(new { action = "brokerResponse", requestId, data }));
        }

        private object BrokerStatus()
        {
            var list = new List<object>();
            lock (_bkLock)
            {
                var all = BrokerAll();
                foreach (var kv in (JsonObject)all["accounts"])
                {
                    var a = kv.Value as JsonObject; if (a == null) continue;
                    string key = BkSecret(a, "apiKey"), tok = BkSecret(a, "token");
                    string broker = BkS(a, "broker");
                    BROKER_DEFS.TryGetValue(broker ?? "", out var def);
                    DateTime.TryParse(BkS(a, "expiresAt"), null, System.Globalization.DateTimeStyles.RoundtripKind, out var exp);
                    list.Add(new
                    {
                        id = kv.Key, broker, how = def?.How, label = BkS(a, "label"), clientId = BkS(a, "clientId"), redirect = BkS(a, "redirect") ?? def?.Redirect,
                        hasKey = !string.IsNullOrEmpty(key), keyTail = string.IsNullOrEmpty(key) || key.Length < 8 ? "" : key.Substring(key.Length - 4),
                        hasSecret = !string.IsNullOrEmpty(BkSecret(a, "apiSecret")), hasToken = !string.IsNullOrEmpty(tok),
                        unreadable = BkS(a, "token") != null && string.IsNullOrEmpty(tok),
                        expiresAt = exp == default ? (long?)null : new DateTimeOffset(exp.ToUniversalTime()).ToUnixTimeMilliseconds(),
                        userId = BkS(a, "userId"), userName = BkS(a, "userName"), signedInAt = BkS(a, "signedInAt"), lastRead = BkS(a, "lastRead"), lastError = BkS(a, "lastError"),
                        created = BkS(a, "created"), createdBy = BkS(a, "createdBy")
                    });
                }
            }
            var r = _bkRun;
            return new { ok = true, vault = "Windows (DPAPI, this Windows user)", defaultRedirect = BROKER_REDIRECT, accounts = list,
                signin = r == null ? null : new { id = r.Id, state = r.State, error = r.Error, userName = r.UserName } };
        }

        private static bool BkPrintable(string s, int min, int max) => s != null && s.Length >= min && s.Length <= max && s.All(ch => ch > ' ' && ch <= '~');

        private async Task<object> BrokerSaveAsync(JsonElement root, string user)
        {
            string broker = WebStr(root, "broker") ?? "";
            if (!BROKER_DEFS.TryGetValue(broker, out var def)) return new { ok = false, error = "Unknown broker " + broker };
            string id = WebStr(root, "id");
            string label = (WebStr(root, "label") ?? "").Trim();
            if (label.Length == 0) label = def.Name;
            if (label.Length > 60) label = label.Substring(0, 60);
            string clientId = (WebStr(root, "clientId") ?? "").Trim();
            if (clientId.Length > 0 && !Regex.IsMatch(clientId, "^[A-Za-z0-9_.@-]{1,60}$")) return new { ok = false, error = "The client ID may hold only letters, digits and . _ - @" };
            string redirect = (WebStr(root, "redirect") ?? "").Trim();
            if (def.How == "oauth")
            {
                if (redirect.Length == 0) redirect = def.Redirect;
                if (!Uri.TryCreate(redirect, UriKind.Absolute, out var ru) || (ru.Scheme != Uri.UriSchemeHttps && !(ru.Scheme == Uri.UriSchemeHttp && ru.IsLoopback)) || redirect.Length > 200 || ru.Query.Length > 0)
                    return new { ok = false, error = "The redirect address must be an https address without a query (as registered with " + def.Name + ")." };
            }
            string apiKey = (WebStr(root, "apiKey") ?? "").Trim(), secret = (WebStr(root, "apiSecret") ?? "").Trim(), token = (WebStr(root, "accessToken") ?? "").Trim();
            if (apiKey.Length > 0 && !BkPrintable(apiKey, 4, 300)) return new { ok = false, error = "That does not look like an API key — paste it exactly as " + def.Name + " shows it." };
            if (secret.Length > 0 && !BkPrintable(secret, 4, 300)) return new { ok = false, error = "That does not look like an API secret — paste it exactly as " + def.Name + " shows it." };
            if (token.Length > 0 && !BkPrintable(token, 10, 4000)) return new { ok = false, error = "That does not look like an access token." };
            bool newAcct;
            lock (_bkLock)
            {
                var all = BrokerAll();
                var accts = (JsonObject)all["accounts"];
                var a = BrokerAcct(all, id);
                newAcct = a == null;
                if (newAcct)
                {
                    id = "bk" + Convert.ToHexString(RandomNumberGenerator.GetBytes(5)).ToLowerInvariant();
                    a = new JsonObject { ["broker"] = broker, ["created"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm"), ["createdBy"] = user };
                    accts[id] = a;
                }
                else if (BkS(a, "broker") != broker) return new { ok = false, error = "An account cannot change broker — add a new one." };
                a["label"] = label; a["clientId"] = clientId;
                if (def.How == "oauth") a["redirect"] = redirect;
                if (apiKey.Length > 0 && apiKey != BkSecret(a, "apiKey")) { a["apiKey"] = WebApiProtect(apiKey); a.Remove("token"); a.Remove("token2"); a.Remove("expiresAt"); }
                if (secret.Length > 0) a["apiSecret"] = WebApiProtect(secret);
                if (token.Length > 0)
                {
                    a["token"] = WebApiProtect(token);
                    a["signedInAt"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm");
                    a["expiresAt"] = (BkJwtExp(token) ?? DateTime.UtcNow.AddHours(24)).ToString("o");
                    a.Remove("lastError");
                }
                if (def.How == "oauth" && BkSecret(a, "apiKey") == null) return new { ok = false, error = "Enter the API key." };
                if (def.How == "oauth" && broker != "angel" && BkSecret(a, "apiSecret") == null) return new { ok = false, error = "Enter the API secret." };
                if (def.How == "token" && clientId.Length == 0) return new { ok = false, error = "Enter your " + def.Name + " client ID." };
                WebApiWriteJson(BrokerFile(), all);
            }
            AiControl.Audit(new AiControl.AuditEvent { User = user, Source = "INTERNETSEARCH", Action = newAcct ? "broker_add" : "broker_edit", Target = def.Name + " · " + label });
            object test = null;
            if (def.How == "token" && token.Length > 0) test = await BrokerReadAsync(id, "profile");
            return new { ok = true, id, test };
        }

        private object BrokerDelete(JsonElement root, string user)
        {
            string id = WebStr(root, "id"), name;
            lock (_bkLock)
            {
                var all = BrokerAll();
                var a = BrokerAcct(all, id);
                if (a == null) return new { ok = false, error = "No such account." };
                name = BkS(a, "broker") + " · " + BkS(a, "label");
                ((JsonObject)all["accounts"]).Remove(id);
                WebApiWriteJson(BrokerFile(), all);
            }
            BkStopFeed(id);
            AiControl.Audit(new AiControl.AuditEvent { User = user, Source = "INTERNETSEARCH", Action = "broker_delete", Target = name });
            return new { ok = true };
        }

        // ─────────────── signing in ───────────────
        private object BrokerSignIn(JsonElement root, string user)
        {
            string id = WebStr(root, "id"), broker, key, redirect;
            lock (_bkLock)
            {
                var a = BrokerAcct(BrokerAll(), id);
                if (a == null) return new { ok = false, error = "No such account." };
                broker = BkS(a, "broker");
                if (!BROKER_DEFS.TryGetValue(broker ?? "", out var def) || def.How != "oauth") return new { ok = false, error = "This account does not sign in through a login page." };
                key = BkSecret(a, "apiKey");
                redirect = BkS(a, "redirect") ?? def.Redirect;
            }
            if (string.IsNullOrEmpty(key)) return new { ok = false, error = "The API key cannot be read on this PC — enter it again (Edit)." };
            string nonce = Convert.ToHexString(RandomNumberGenerator.GetBytes(12)).ToLowerInvariant();
            string url = BrokerLoginUrl(broker, key, redirect, nonce);
            var run = new BrokerSignInRun { Id = id, Nonce = nonce, Redirect = redirect };
            _bkRun = run;
            BeginInvoke(new Action(async () =>
            {
                try { await BrokerWindowAsync("Sign in — " + BROKER_DEFS[broker].Name, w => w.CoreWebView2.Navigate(url), run, user); }
                catch (Exception ex) { run.State = "error"; run.Error = "The sign-in window could not open: " + ex.Message; }
            }));
            return new { ok = true, opened = true, redirect };
        }

        private static string BrokerLoginUrl(string broker, string key, string redirect, string state)
        {
            string k = Uri.EscapeDataString(key), r = Uri.EscapeDataString(redirect), s = Uri.EscapeDataString(state);
            switch (broker)
            {
                case "zerodha": return "https://kite.zerodha.com/connect/login?v=3&api_key=" + k;
                case "icici": return "https://api.icicidirect.com/apiuser/login?api_key=" + k;
                case "upstox": return "https://api.upstox.com/v2/login/authorization/dialog?response_type=code&client_id=" + k + "&redirect_uri=" + r + "&state=" + s;
                case "fyers": return "https://api-t1.fyers.in/api/v3/generate-authcode?client_id=" + k + "&redirect_uri=" + r + "&response_type=code&state=" + s;
                case "angel": return "https://smartapi.angelone.in/publisher-login?api_key=" + k + "&state=" + s;
                default: throw new InvalidOperationException("No login page for " + broker);
            }
        }

        private static bool BkIsRedirect(string uri, string redirect) =>
            uri != null && redirect != null && (uri.Equals(redirect, StringComparison.OrdinalIgnoreCase) || uri.StartsWith(redirect + "?", StringComparison.OrdinalIgnoreCase) ||
                uri.StartsWith(redirect + "#", StringComparison.OrdinalIgnoreCase) || uri.StartsWith(redirect + "/", StringComparison.OrdinalIgnoreCase));

        /// <summary>One window for the broker's pages: the login (catching the redirect) or Kite's basket.</summary>
        private async Task BrokerWindowAsync(string title, Action<WebView2> start, BrokerSignInRun run, string user)
        {
            if (_bkForm != null && !_bkForm.IsDisposed) { try { _bkForm.Close(); } catch { } }
            var f = new System.Windows.Forms.Form { Text = title, Width = 1080, Height = 820, StartPosition = System.Windows.Forms.FormStartPosition.CenterScreen, Icon = this.Icon };
            var w = new WebView2 { Dock = System.Windows.Forms.DockStyle.Fill };
            f.Controls.Add(w);
            _bkForm = f; _bkWv = w;
            f.FormClosed += (s, e) =>
            {
                if (run != null && (run.State == "open")) { run.State = "closed"; run.Error = "The sign-in window was closed before the broker sent you back."; }
                if (ReferenceEquals(_bkForm, f)) { _bkForm = null; _bkWv = null; }
            };
            f.Show();
            await w.EnsureCoreWebView2Async(await GetSharedEnvironmentAsync());
            var core = w.CoreWebView2;
            core.DocumentTitleChanged += (s, e) => { try { f.Text = title + " — " + core.DocumentTitle; } catch { } };
            core.NewWindowRequested += (s, e) => { e.Handled = true; if (e.Uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) core.Navigate(e.Uri); };
            if (run != null)
            {
                // a GET back to the redirect address: the parameters are in the address - take them and stop the page loading
                core.NavigationStarting += (s, e) =>
                {
                    if (!BkIsRedirect(e.Uri, run.Redirect)) return;
                    var q = BkQuery(e.Uri);
                    if (!BkHasCode(q)) return;               // a form POST: WebResourceRequested reads its body
                    e.Cancel = true;
                    if (Interlocked.Exchange(ref run.Done, 1) == 1) return;
                    _ = BrokerFinishAsync(run, q, user, core);
                };
                // a form POST back to it (ICICI sends API_Session this way): read the body, answer with a page of our own
                core.AddWebResourceRequestedFilter(run.Redirect + "*", CoreWebView2WebResourceContext.All);
                core.WebResourceRequested += (s, e) =>
                {
                    if (!BkIsRedirect(e.Request.Uri, run.Redirect)) return;
                    var q = BkQuery(e.Request.Uri);
                    try
                    {
                        if (string.Equals(e.Request.Method, "POST", StringComparison.OrdinalIgnoreCase) && e.Request.Content != null)
                        {
                            using var sr = new StreamReader(e.Request.Content, Encoding.UTF8);
                            string body = sr.ReadToEnd();
                            if (body.Length < 20000) foreach (var kv in BkQuery("?" + body)) q[kv.Key] = kv.Value;
                        }
                    }
                    catch (Exception ex) { Debug.WriteLine("[Broker] POST body: " + ex.Message); }
                    e.Response = core.Environment.CreateWebResourceResponse(new MemoryStream(Encoding.UTF8.GetBytes(BkPage("Connecting…", "Checking the sign-in with the broker."))), 200, "OK", "Content-Type: text/html; charset=utf-8");
                    if (!BkHasCode(q)) { run.State = "error"; run.Error = "The broker came back without a sign-in code — try again."; return; }
                    if (Interlocked.Exchange(ref run.Done, 1) == 1) return;
                    _ = BrokerFinishAsync(run, q, user, core);
                };
            }
            start(w);
        }

        private static readonly string[] BK_CODES = { "request_token", "code", "auth_code", "auth_token", "apisession", "api_session" };
        private static bool BkHasCode(Dictionary<string, string> q) => BK_CODES.Any(k => q.ContainsKey(k) && !string.IsNullOrEmpty(q[k]));
        private static Dictionary<string, string> BkQuery(string uri)
        {
            var d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (string.IsNullOrEmpty(uri)) return d;
            int i = uri.IndexOf('?');
            string q = i >= 0 ? uri.Substring(i + 1) : uri;
            int h = q.IndexOf('#'); if (h >= 0) q = q.Substring(0, h) + "&" + q.Substring(h + 1);
            foreach (var part in q.Split('&', StringSplitOptions.RemoveEmptyEntries))
            {
                int e = part.IndexOf('=');
                string k = Uri.UnescapeDataString((e >= 0 ? part.Substring(0, e) : part).Replace('+', ' '));
                string v = e >= 0 ? Uri.UnescapeDataString(part.Substring(e + 1).Replace('+', ' ')) : "";
                if (k.Length > 0 && !d.ContainsKey(k)) d[k] = v;
            }
            return d;
        }
        private static string BkPage(string head, string text) =>
            "<!doctype html><meta charset=utf-8><title>" + WebUtility.HtmlEncode(head) + "</title><body style=\"font:15px Segoe UI,Arial;display:flex;align-items:center;justify-content:center;height:90vh;color:#0f172a;background:#f4f6fb\">" +
            "<div style=\"background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:28px 34px;max-width:520px;text-align:center\"><h2 style=\"margin:0 0 8px\">" + WebUtility.HtmlEncode(head) + "</h2><p style=\"color:#475569;margin:0\">" + WebUtility.HtmlEncode(text) + "</p></div>";

        private async Task BrokerFinishAsync(BrokerSignInRun run, Dictionary<string, string> q, string user, CoreWebView2 core)
        {
            run.State = "working";
            object r = await BrokerExchangeAsync(run.Id, q, run.Nonce, user);
            var ok = r.GetType().GetProperty("ok")?.GetValue(r) as bool? == true;
            if (ok) { run.State = "done"; run.UserName = r.GetType().GetProperty("userName")?.GetValue(r) as string; }
            else { run.State = "error"; run.Error = r.GetType().GetProperty("error")?.GetValue(r) as string; }
            try
            {
                BeginInvoke(new Action(() =>
                {
                    try { core.NavigateToString(ok ? BkPage("Connected", "Signed in" + (string.IsNullOrEmpty(run.UserName) ? "" : " as " + run.UserName) + ". This window closes by itself.") : BkPage("Not connected", run.Error ?? "")); } catch { }
                }));
                if (ok) { await Task.Delay(1600); BeginInvoke(new Action(() => { try { _bkForm?.Close(); } catch { } })); }
            }
            catch { }
        }

        private async Task<object> BrokerSignInPasteAsync(JsonElement root, string user)
        {
            string id = WebStr(root, "id"), url = (WebStr(root, "url") ?? "").Trim();
            if (url.Length == 0 || url.Length > 6000) return new { ok = false, error = "Paste the whole address from the browser's address bar." };
            var q = BkQuery(url);
            if (!BkHasCode(q)) return new { ok = false, error = "That address has no sign-in code (request_token / code / auth_code / auth_token / apisession) — paste the address the broker sent you back to." };
            var run = _bkRun;
            string nonce = run != null && run.Id == id ? run.Nonce : null;
            var r = await BrokerExchangeAsync(id, q, nonce, user);
            if (run != null && run.Id == id) { run.Done = 1; run.State = r.GetType().GetProperty("ok")?.GetValue(r) as bool? == true ? "done" : "error"; }
            return r;
        }

        private object BrokerSignInState()
        {
            var r = _bkRun;
            if (r == null) return new { ok = true, state = "idle" };
            if (r.State == "open" && (DateTime.Now - r.Started).TotalMinutes > 15) { r.State = "error"; r.Error = "No sign-in within 15 minutes."; }
            return new { ok = true, id = r.Id, state = r.State, error = r.Error, userName = r.UserName };
        }

        /// <summary>The code from the redirect → a session, kept encrypted.</summary>
        private async Task<object> BrokerExchangeAsync(string id, Dictionary<string, string> q, string nonce, string user)
        {
            string broker, key, secret, redirect;
            lock (_bkLock)
            {
                var a = BrokerAcct(BrokerAll(), id);
                if (a == null) return new { ok = false, error = "No such account." };
                broker = BkS(a, "broker"); key = BkSecret(a, "apiKey"); secret = BkSecret(a, "apiSecret");
                redirect = BkS(a, "redirect") ?? BROKER_DEFS[broker].Redirect;
            }
            if (q.TryGetValue("state", out var st) && nonce != null && st.Length > 0 && st != nonce)
                return new { ok = false, error = "The sign-in answer does not belong to this sign-in (state differs) — try again." };
            if (q.TryGetValue("status", out var stat) && stat.Length > 0 && !stat.Equals("success", StringComparison.OrdinalIgnoreCase) && broker == "zerodha")
                return new { ok = false, error = "Kite says the login did not succeed (" + stat + ")." };
            var sw = Stopwatch.StartNew();
            string token = null, token2 = null, token3 = null, uid = null, uname = null, err = null; DateTime exp;
            try
            {
                switch (broker)
                {
                    case "zerodha":
                        {
                            string rt = BkGet(q, "request_token");
                            string sum = BkSha256(key + rt + secret);
                            var req = new HttpRequestMessage(HttpMethod.Post, "https://api.kite.trade/session/token")
                            { Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["api_key"] = key, ["request_token"] = rt, ["checksum"] = sum }) };
                            req.Headers.TryAddWithoutValidation("X-Kite-Version", "3");
                            var (status, node, text) = await BkSendAsync(req, id, broker, "sign-in", "/session/token");
                            var d = node?["data"];
                            token = (string)d?["access_token"]; uid = (string)d?["user_id"]; uname = (string)d?["user_name"];
                            if (token == null) err = BkErr(status, node, text);
                            exp = BkNextIst(6, 0);
                            break;
                        }
                    case "upstox":
                        {
                            var req = new HttpRequestMessage(HttpMethod.Post, "https://api.upstox.com/v2/login/authorization/token")
                            { Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["code"] = BkGet(q, "code"), ["client_id"] = key, ["client_secret"] = secret, ["redirect_uri"] = redirect, ["grant_type"] = "authorization_code" }) };
                            req.Headers.TryAddWithoutValidation("Accept", "application/json");
                            var (status, node, text) = await BkSendAsync(req, id, broker, "sign-in", "/v2/login/authorization/token");
                            var d = node?["data"] as JsonObject ?? node as JsonObject;
                            token = (string)d?["access_token"]; uid = (string)d?["user_id"]; uname = (string)d?["user_name"];
                            if (token == null) err = BkErr(status, node, text);
                            exp = BkNextIst(3, 30);
                            break;
                        }
                    case "icici":
                        {
                            string sess = BkGet(q, "apisession") ?? BkGet(q, "api_session");
                            string body = JsonSerializer.Serialize(new Dictionary<string, string> { ["SessionToken"] = sess, ["AppKey"] = key });
                            var req = new HttpRequestMessage(HttpMethod.Get, "https://api.icicidirect.com/breezeapi/api/v1/customerdetails") { Content = new StringContent(body, Encoding.UTF8, "application/json") };
                            var (status, node, text) = await BkSendAsync(req, id, broker, "sign-in", "/customerdetails");
                            var d = node?["Success"];
                            token = (string)d?["session_token"]; uid = (string)d?["idirect_userid"]; uname = (string)d?["idirect_user_name"];
                            if (token == null) err = BkErr(status, node, text);
                            var mid = BkNextIst(0, 0); exp = mid < DateTime.UtcNow.AddHours(24) ? mid : DateTime.UtcNow.AddHours(24);
                            break;
                        }
                    case "fyers":
                        {
                            string body = JsonSerializer.Serialize(new Dictionary<string, string> { ["grant_type"] = "authorization_code", ["appIdHash"] = BkSha256(key + ":" + secret), ["code"] = BkGet(q, "auth_code") });
                            var req = new HttpRequestMessage(HttpMethod.Post, "https://api-t1.fyers.in/api/v3/validate-authcode") { Content = new StringContent(body, Encoding.UTF8, "application/json") };
                            var (status, node, text) = await BkSendAsync(req, id, broker, "sign-in", "/validate-authcode");
                            token = (string)node?["access_token"]; token2 = (string)node?["refresh_token"];
                            if (token == null) err = BkErr(status, node, text);
                            exp = BkJwtExp(token) ?? BkNextIst(6, 0);
                            break;
                        }
                    case "angel":
                        {
                            token = BkGet(q, "auth_token"); token2 = BkGet(q, "refresh_token"); token3 = BkGet(q, "feed_token");
                            if (string.IsNullOrEmpty(token)) err = "Angel One came back without auth_token.";
                            exp = BkJwtExp(token) ?? DateTime.UtcNow.AddHours(24);
                            break;
                        }
                    default: return new { ok = false, error = "This account does not sign in through a login page." };
                }
            }
            catch (Exception ex) { err = BkScrub(ex.Message, key, secret); exp = default; }
            if (err != null || string.IsNullOrEmpty(token))
            {
                BkSetError(id, err ?? "No session in the answer.");
                AiControl.Audit(new AiControl.AuditEvent { User = user, Source = "INTERNETSEARCH", Action = "broker_signin", Outcome = "FAILED", Target = BROKER_DEFS[broker].Name, Detail = BkScrub(err, key, secret) });
                return new { ok = false, error = BkScrub(err ?? "No session in the answer.", key, secret) };
            }
            lock (_bkLock)
            {
                var all = BrokerAll();
                var a = BrokerAcct(all, id);
                if (a != null)
                {
                    a["token"] = WebApiProtect(token);
                    if (token2 != null) a["token2"] = WebApiProtect(token2); else a.Remove("token2");
                    if (token3 != null) a["feedToken"] = WebApiProtect(token3); else a.Remove("feedToken");
                    a["expiresAt"] = exp.ToString("o");
                    a["signedInAt"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm");
                    if (!string.IsNullOrEmpty(uid)) a["userId"] = uid;
                    if (!string.IsNullOrEmpty(uname)) a["userName"] = uname;
                    a.Remove("lastError");
                    WebApiWriteJson(BrokerFile(), all);
                }
            }
            AiControl.Audit(new AiControl.AuditEvent { User = user, Source = "INTERNETSEARCH", Action = "broker_signin", Target = BROKER_DEFS[broker].Name, Detail = uid, DurationMs = sw.ElapsedMilliseconds });
            return new { ok = true, userName = uname ?? uid, userId = uid, expiresAt = new DateTimeOffset(exp).ToUnixTimeMilliseconds() };
        }

        private async Task<object> BrokerSignOutAsync(JsonElement root, string user)
        {
            string id = WebStr(root, "id"), broker, key, tok;
            lock (_bkLock)
            {
                var all = BrokerAll();
                var a = BrokerAcct(all, id);
                if (a == null) return new { ok = false, error = "No such account." };
                broker = BkS(a, "broker"); key = BkSecret(a, "apiKey"); tok = BkSecret(a, "token");
                a.Remove("token"); a.Remove("token2"); a.Remove("feedToken"); a.Remove("expiresAt");
                WebApiWriteJson(BrokerFile(), all);
            }
            BkStopFeed(id);
            try
            {
                if (!string.IsNullOrEmpty(tok) && broker == "zerodha")
                {
                    var req = new HttpRequestMessage(HttpMethod.Delete, "https://api.kite.trade/session/token?api_key=" + Uri.EscapeDataString(key) + "&access_token=" + Uri.EscapeDataString(tok));
                    req.Headers.TryAddWithoutValidation("X-Kite-Version", "3");
                    await BkSendAsync(req, id, broker, "sign-out", "/session/token");
                }
                else if (!string.IsNullOrEmpty(tok) && broker == "upstox")
                {
                    var req = new HttpRequestMessage(HttpMethod.Delete, "https://api.upstox.com/v2/logout");
                    req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); req.Headers.TryAddWithoutValidation("Accept", "application/json");
                    await BkSendAsync(req, id, broker, "sign-out", "/v2/logout");
                }
            }
            catch { /* forgotten here either way */ }
            AiControl.Audit(new AiControl.AuditEvent { User = user, Source = "INTERNETSEARCH", Action = "broker_signout", Target = BROKER_DEFS.TryGetValue(broker ?? "", out var d) ? d.Name : broker });
            return new { ok = true };
        }

        // ─────────────── reading the account ───────────────
        private static readonly Dictionary<string, Dictionary<string, string>> BK_PATHS = new Dictionary<string, Dictionary<string, string>>
        {
            ["zerodha"] = new Dictionary<string, string> { ["profile"] = "https://api.kite.trade/user/profile", ["holdings"] = "https://api.kite.trade/portfolio/holdings", ["positions"] = "https://api.kite.trade/portfolio/positions", ["funds"] = "https://api.kite.trade/user/margins" },
            ["upstox"] = new Dictionary<string, string> { ["profile"] = "https://api.upstox.com/v2/user/profile", ["holdings"] = "https://api.upstox.com/v2/portfolio/long-term-holdings", ["positions"] = "https://api.upstox.com/v2/portfolio/short-term-positions", ["funds"] = "https://api.upstox.com/v2/user/get-funds-and-margin" },
            ["icici"] = new Dictionary<string, string> { ["demat"] = "https://api.icicidirect.com/breezeapi/api/v1/dematholdings", ["portfolio"] = "https://api.icicidirect.com/breezeapi/api/v1/portfolioholdings", ["positions"] = "https://api.icicidirect.com/breezeapi/api/v1/portfoliopositions", ["funds"] = "https://api.icicidirect.com/breezeapi/api/v1/funds" },
            ["fyers"] = new Dictionary<string, string> { ["profile"] = "https://api-t1.fyers.in/api/v3/profile", ["holdings"] = "https://api-t1.fyers.in/api/v3/holdings", ["positions"] = "https://api-t1.fyers.in/api/v3/positions", ["funds"] = "https://api-t1.fyers.in/api/v3/funds" },
            ["angel"] = new Dictionary<string, string> { ["profile"] = "https://apiconnect.angelone.in/rest/secure/angelbroking/user/v1/getProfile", ["holdings"] = "https://apiconnect.angelone.in/rest/secure/angelbroking/portfolio/v1/getAllHolding", ["positions"] = "https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/getPosition", ["funds"] = "https://apiconnect.angelone.in/rest/secure/angelbroking/user/v1/getRMS" },
            ["dhan"] = new Dictionary<string, string> { ["profile"] = "https://api.dhan.co/v2/profile", ["holdings"] = "https://api.dhan.co/v2/holdings", ["positions"] = "https://api.dhan.co/v2/positions", ["funds"] = "https://api.dhan.co/v2/fundlimit" }
        };

        private async Task<object> BrokerReadAsync(string id, string what)
        {
            if (!new[] { "profile", "holdings", "positions", "funds" }.Contains(what)) return new { ok = false, error = "Unknown read " + what };
            string broker, key, tok, clientId, userName, secret;
            lock (_bkLock)
            {
                var a = BrokerAcct(BrokerAll(), id);
                if (a == null) return new { ok = false, error = "No such account." };
                broker = BkS(a, "broker"); key = BkSecret(a, "apiKey"); tok = BkSecret(a, "token"); clientId = BkS(a, "clientId"); userName = BkS(a, "userName"); secret = BkSecret(a, "apiSecret");
                if (DateTime.TryParse(BkS(a, "expiresAt"), null, System.Globalization.DateTimeStyles.RoundtripKind, out var exp) && exp.ToUniversalTime() < DateTime.UtcNow)
                    return new { ok = false, expired = true, error = "The session has ended — sign in again." };
            }
            if (string.IsNullOrEmpty(tok)) return new { ok = false, expired = true, error = broker == "dhan" ? "No access token — paste a new one (Edit)." : "Not signed in — press Sign in." };
            var sw = Stopwatch.StartNew();
            try
            {
                JsonNode data;
                if (broker == "icici")
                {
                    if (what == "profile") return new { ok = true, data = new JsonObject { ["Success"] = new JsonObject { ["idirect_user_name"] = userName, ["idirect_userid"] = clientId } }, ms = 0 };
                    if (what == "holdings")
                    {
                        var dem = await BkIciciAsync(id, key, secret, tok, "demat", "{}");
                        if (dem.Fail != null) return dem.Fail;
                        var port = await BkIciciAsync(id, key, secret, tok, "portfolio", JsonSerializer.Serialize(new Dictionary<string, string> { ["exchange_code"] = "NSE", ["from_date"] = "", ["to_date"] = "", ["stock_code"] = "", ["portfolio_type"] = "" }));
                        data = new JsonObject { ["demat"] = dem.Node?.DeepClone(), ["portfolio"] = port.Fail == null ? port.Node?.DeepClone() : null };
                    }
                    else
                    {
                        var one = await BkIciciAsync(id, key, secret, tok, what, "{}");
                        if (one.Fail != null) return one.Fail;
                        data = one.Node;
                    }
                }
                else
                {
                    var req = new HttpRequestMessage(HttpMethod.Get, BK_PATHS[broker][what]);
                    req.Headers.TryAddWithoutValidation("Accept", "application/json");
                    switch (broker)
                    {
                        case "zerodha": req.Headers.TryAddWithoutValidation("X-Kite-Version", "3"); req.Headers.TryAddWithoutValidation("Authorization", "token " + key + ":" + tok); break;
                        case "upstox": req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok); break;
                        case "fyers": req.Headers.TryAddWithoutValidation("Authorization", key + ":" + tok); break;
                        case "dhan": req.Headers.TryAddWithoutValidation("access-token", tok); req.Headers.TryAddWithoutValidation("client-id", clientId ?? ""); req.Headers.TryAddWithoutValidation("dhanClientId", clientId ?? ""); break;
                        case "angel":
                            {
                                req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + tok);
                                req.Headers.TryAddWithoutValidation("X-UserType", "USER"); req.Headers.TryAddWithoutValidation("X-SourceID", "WEB");
                                var (ip, mac) = BkLocalIpMac();
                                req.Headers.TryAddWithoutValidation("X-ClientLocalIP", ip); req.Headers.TryAddWithoutValidation("X-ClientPublicIP", ip);
                                req.Headers.TryAddWithoutValidation("X-MACAddress", mac); req.Headers.TryAddWithoutValidation("X-PrivateKey", key);
                                break;
                            }
                    }
                    var (status, node, text) = await BkSendAsync(req, id, broker, what, new Uri(BK_PATHS[broker][what]).AbsolutePath);
                    if (status == 401 || (status == 403 && (broker == "zerodha" || broker == "upstox")) || BkSaysExpired(node))
                        return BkExpired(id, BkErr(status, node, text));
                    if (status >= 400 || node == null) return BkFail(id, BkScrub(BkErr(status, node, text), key, tok), status);
                    data = node;
                }
                BkTouch(id, null);
                return new { ok = true, data, ms = sw.ElapsedMilliseconds };
            }
            catch (TaskCanceledException) { return BkFail(id, BROKER_DEFS[broker].Name + " did not answer within 30 seconds.", 0); }
            catch (HttpRequestException ex) { return BkFail(id, BROKER_DEFS[broker].Name + " could not be reached: " + BkScrub(ex.Message, key, tok), 0); }
        }

        private sealed class BkIciciResult { public JsonNode Node; public object Fail; }
        /// <summary>ICICI Breeze: a GET with a JSON body; X-Checksum = "token " + SHA-256(timestamp + body + secret).</summary>
        private async Task<BkIciciResult> BkIciciAsync(string id, string key, string secret, string tok, string what, string body)
        {
            string ts = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture) + ".000Z";
            var req = new HttpRequestMessage(HttpMethod.Get, BK_PATHS["icici"][what]) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
            req.Headers.TryAddWithoutValidation("X-Checksum", "token " + BkSha256(ts + body + secret));
            req.Headers.TryAddWithoutValidation("X-Timestamp", ts);
            req.Headers.TryAddWithoutValidation("X-AppKey", key);
            req.Headers.TryAddWithoutValidation("X-SessionToken", tok);
            var (status, node, text) = await BkSendAsync(req, id, "icici", what, new Uri(BK_PATHS["icici"][what]).AbsolutePath);
            if (status == 401 || BkSaysExpired(node)) return new BkIciciResult { Fail = BkExpired(id, BkErr(status, node, text)) };
            int? inner = node?["Status"] is JsonValue sv && sv.TryGetValue<int>(out var si) ? si : (int?)null;
            if (status >= 400 || node == null || (inner.HasValue && inner.Value >= 400)) return new BkIciciResult { Fail = BkFail(id, BkScrub(BkErr(status, node, text), key, tok), status) };
            return new BkIciciResult { Node = node };
        }

        private static bool BkSaysExpired(JsonNode node)
        {
            string e = (node?["Error"] ?? node?["error_type"] ?? node?["message"])?.ToString() ?? "";
            return Regex.IsMatch(e, "TokenException|Invalid session|Resource not available|session.*expired|token.*(expired|invalid)|Invalid Token|Unauthori[sz]ed", RegexOptions.IgnoreCase);
        }
        private object BkExpired(string id, string err)
        {
            lock (_bkLock)
            {
                var all = BrokerAll();
                var a = BrokerAcct(all, id);
                if (a != null) { a.Remove("token"); a.Remove("token2"); a.Remove("feedToken"); a.Remove("expiresAt"); a["lastError"] = DateTime.Now.ToString("HH:mm") + " · session ended"; WebApiWriteJson(BrokerFile(), all); }
            }
            BkStopFeed(id);
            return new { ok = false, expired = true, error = "The session has ended — sign in again." + (string.IsNullOrEmpty(err) ? "" : " (" + err + ")") };
        }
        private object BkFail(string id, string err, int status) { BkSetError(id, err); return new { ok = false, status, error = err }; }
        private static void BkSetError(string id, string err)
        {
            lock (_bkLock)
            {
                var all = BrokerAll(); var a = BrokerAcct(all, id);
                if (a != null) { a["lastError"] = DateTime.Now.ToString("HH:mm") + " · " + (err ?? "").Substring(0, Math.Min(300, (err ?? "").Length)); WebApiWriteJson(BrokerFile(), all); }
            }
        }
        private static void BkTouch(string id, string err)
        {
            lock (_bkLock)
            {
                var all = BrokerAll(); var a = BrokerAcct(all, id);
                if (a != null) { a["lastRead"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm"); a.Remove("lastError"); WebApiWriteJson(BrokerFile(), all); }
            }
        }

        private static async Task<(int status, JsonNode node, string text)> BkSendAsync(HttpRequestMessage req, string id, string broker, string what, string path, bool quiet = false)
        {
            var sw = Stopwatch.StartNew();
            int status = 0; string text = null, err = null; JsonNode node = null; long bytes = 0;
            try
            {
                using var resp = await _bkHttp.SendAsync(req, HttpCompletionOption.ResponseHeadersRead);
                status = (int)resp.StatusCode;
                var buf = await resp.Content.ReadAsByteArrayAsync();
                bytes = buf.Length;
                if (buf.Length > 8_000_000) throw new InvalidOperationException("The answer is larger than 8 MB.");
                text = Encoding.UTF8.GetString(buf);
                try { node = text.Length > 0 ? JsonNode.Parse(text) : null; } catch { node = null; }
                return (status, node, text);
            }
            catch (Exception ex) { err = ex.Message; throw; }
            finally
            {
                if (!quiet || err != null || status >= 400) lock (_bkLock)
                {
                    _bkLog.AddFirst(new { at = DateTime.Now.ToString("HH:mm:ss"), id, broker, what, method = req.Method.Method, host = req.RequestUri?.Host, path, status, ms = sw.ElapsedMilliseconds, bytes, error = err });
                    while (_bkLog.Count > 80) _bkLog.RemoveLast();
                }
            }
        }

        private static string BkErr(int status, JsonNode node, string text)
        {
            string m = (node?["message"] ?? node?["Error"] ?? node?["errors"]?[0]?["message"] ?? node?["error"] ?? node?["errorMessage"] ?? node?["remarks"])?.ToString();
            if (string.IsNullOrWhiteSpace(m)) m = string.IsNullOrEmpty(text) ? "no answer" : Regex.Replace(text, "\\s+", " ").Substring(0, Math.Min(200, Regex.Replace(text, "\\s+", " ").Length));
            return (status > 0 ? "HTTP " + status + ": " : "") + m;
        }
        private static string BkScrub(string s, params string[] secrets)
        {
            if (string.IsNullOrEmpty(s)) return s;
            foreach (var x in secrets) if (!string.IsNullOrEmpty(x) && x.Length >= 6) s = s.Replace(x, "…");
            return s;
        }
        private static string BkGet(Dictionary<string, string> q, string k) => q.TryGetValue(k, out var v) && !string.IsNullOrEmpty(v) ? v : null;
        private static string BkSha256(string s) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s ?? ""))).ToLowerInvariant();

        /// <summary>The next h:m in India (UTC+5:30), as UTC.</summary>
        private static DateTime BkNextIst(int h, int m)
        {
            var off = TimeSpan.FromMinutes(330);
            var nowIst = DateTime.UtcNow + off;
            var at = new DateTime(nowIst.Year, nowIst.Month, nowIst.Day, h, m, 0, DateTimeKind.Unspecified);
            if (at <= nowIst) at = at.AddDays(1);
            return DateTime.SpecifyKind(at - off, DateTimeKind.Utc);
        }
        /// <summary>The expiry inside a JWT session, when the session is one.</summary>
        private static DateTime? BkJwtExp(string token)
        {
            try
            {
                var parts = (token ?? "").Split('.');
                if (parts.Length != 3) return null;
                string p = parts[1].Replace('-', '+').Replace('_', '/');
                p = p.PadRight(p.Length + (4 - p.Length % 4) % 4, '=');
                var node = JsonNode.Parse(Encoding.UTF8.GetString(Convert.FromBase64String(p)));
                if (node?["exp"] is JsonValue v && v.TryGetValue<long>(out var exp) && exp > 0) return DateTimeOffset.FromUnixTimeSeconds(exp).UtcDateTime;
            }
            catch { }
            return null;
        }
        private static (string ip, string mac) BkLocalIpMac()
        {
            try
            {
                foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up || ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    var ip = ni.GetIPProperties().UnicastAddresses.FirstOrDefault(u => u.Address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork);
                    if (ip == null) continue;
                    var b = ni.GetPhysicalAddress().GetAddressBytes();
                    return (ip.Address.ToString(), b.Length == 6 ? string.Join(":", b.Select(x => x.ToString("X2"))) : "00:00:00:00:00:00");
                }
            }
            catch { }
            return ("127.0.0.1", "00:00:00:00:00:00");
        }

        // ─────────────── Kite basket: the person places the orders in Kite ───────────────
        private object BrokerBasket(JsonElement root, string user)
        {
            string id = WebStr(root, "id"), key;
            lock (_bkLock)
            {
                var a = BrokerAcct(BrokerAll(), id);
                if (a == null || BkS(a, "broker") != "zerodha") return new { ok = false, error = "Baskets go to Kite only — choose a Zerodha account." };
                key = BkSecret(a, "apiKey");
            }
            if (string.IsNullOrEmpty(key)) return new { ok = false, error = "The API key cannot be read on this PC — enter it again (Edit)." };
            if (!root.TryGetProperty("orders", out var arr) || arr.ValueKind != JsonValueKind.Array) return new { ok = false, error = "No orders." };
            var items = new List<Dictionary<string, object>>();
            foreach (var o in arr.EnumerateArray())
            {
                string code = (WebStr(o, "code") ?? "").Trim().ToUpperInvariant(), side = WebStr(o, "side") == "SELL" ? "SELL" : "BUY";
                if (!Regex.IsMatch(code, "^[A-Z0-9&][A-Z0-9&._-]{0,24}$")) return new { ok = false, error = "Not an NSE symbol: " + code };
                int qty = o.TryGetProperty("qty", out var qv) && qv.TryGetInt32(out var qi) ? qi : 0;
                if (qty < 1 || qty > 1_000_000) continue;
                double price = o.TryGetProperty("price", out var pv) && pv.TryGetDouble(out var pd) ? pd : 0;
                bool limit = WebStr(o, "type") != "MARKET" && price > 0 && price < 10_000_000;
                var it = new Dictionary<string, object> { ["variety"] = "regular", ["tradingsymbol"] = code, ["exchange"] = "NSE", ["transaction_type"] = side, ["order_type"] = limit ? "LIMIT" : "MARKET", ["quantity"] = qty, ["product"] = "CNC", ["readonly"] = false };
                if (limit) it["price"] = Math.Round(price * 20) / 20;
                items.Add(it);
            }
            if (items.Count == 0) return new { ok = false, error = "No order with a quantity." };
            if (items.Count > 50) return new { ok = false, error = "Kite takes at most 50 orders in one basket." };
            string form = "api_key=" + Uri.EscapeDataString(key) + "&data=" + Uri.EscapeDataString(JsonSerializer.Serialize(items));
            BeginInvoke(new Action(async () =>
            {
                try
                {
                    await BrokerWindowAsync("Kite — review and place your orders", w =>
                    {
                        var req = w.CoreWebView2.Environment.CreateWebResourceRequest("https://kite.zerodha.com/connect/basket", "POST",
                            new MemoryStream(Encoding.UTF8.GetBytes(form)), "Content-Type: application/x-www-form-urlencoded");
                        w.CoreWebView2.NavigateWithWebResourceRequest(req);
                    }, null, user);
                }
                catch (Exception ex) { Debug.WriteLine("[Broker] basket window: " + ex.Message); }
            }));
            lock (_bkLock)
            {
                _bkLog.AddFirst(new { at = DateTime.Now.ToString("HH:mm:ss"), id, broker = "zerodha", what = "basket", method = "POST", host = "kite.zerodha.com", path = "/connect/basket", status = 0, ms = 0L, bytes = (long)form.Length, error = (string)null });
                while (_bkLog.Count > 80) _bkLog.RemoveLast();
            }
            AiControl.Audit(new AiControl.AuditEvent { User = user, Source = "INTERNETSEARCH", Action = "broker_basket", Target = "Zerodha", Detail = items.Count + " orders sent to Kite for review: " + string.Join(", ", items.Take(12).Select(i => i["transaction_type"] + " " + i["quantity"] + " " + i["tradingsymbol"])) });
            return new { ok = true, n = items.Count };
        }
    }
}
