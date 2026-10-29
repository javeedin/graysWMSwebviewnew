using System;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace WMSApp
{
    /// <summary>
    /// The Oracle Fusion REST call behind the executeOracleFusionGet / Post / Patch actions, signed with
    /// the integration user of the ARMODULE/fusion webservice. When Fusion answers 401 the webservice is
    /// read again (its password may have been changed since the app started) and, when the user or the
    /// password changed, the call is sent once more — Fusion refuses a 401 request before it runs, so a
    /// POST / PATCH is never done twice. A 401 that stays gets a message naming the pod and the user.
    /// </summary>
    public partial class Form1
    {
        private sealed class FusionRestReply
        {
            public bool Ok;
            public int Status;
            public string StatusName;
            public string Content;
        }

        private async Task<FusionRestReply> SendFusionRestAsync(HttpMethod method, string url, string body)
        {
            var reply = await SendFusionRestOnceAsync(method, url, body, _fusionUsername, _fusionPassword).ConfigureAwait(false);
            if (reply.Status != 401) return reply;

            var (user, pass) = await FusionCredentialsService.RefreshAsync().ConfigureAwait(false);
            if (string.IsNullOrEmpty(user) || string.IsNullOrEmpty(pass) || (user == _fusionUsername && pass == _fusionPassword))
            {
                System.Diagnostics.Debug.WriteLine($"[ORACLE FUSION] 401 from {url} — ARMODULE/fusion has no other credentials");
                return reply;
            }

            System.Diagnostics.Debug.WriteLine($"[ORACLE FUSION] 401 — the ARMODULE/fusion credentials changed, sending again as {user}");
            _fusionUsername = user;
            _fusionPassword = pass;
            _fusionCredentialsLoaded = true;
            return await SendFusionRestOnceAsync(method, url, body, user, pass).ConfigureAwait(false);
        }

        private static async Task<FusionRestReply> SendFusionRestOnceAsync(HttpMethod method, string url, string body, string user, string pass)
        {
            using (var http = new HttpClient { Timeout = TimeSpan.FromSeconds(120) })
            using (var req = new HttpRequestMessage(method, url))
            {
                req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue(
                    "Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{user}:{pass}")));
                req.Headers.Accept.Add(new System.Net.Http.Headers.MediaTypeWithQualityHeaderValue("application/json"));
                if (method != HttpMethod.Get)
                {
                    req.Content = new StringContent(body ?? "{}", Encoding.UTF8, "application/json");
                }

                using (var resp = await http.SendAsync(req).ConfigureAwait(false))
                {
                    string content = await resp.Content.ReadAsStringAsync().ConfigureAwait(false);
                    return new FusionRestReply
                    {
                        Ok = resp.IsSuccessStatusCode,
                        Status = (int)resp.StatusCode,
                        StatusName = resp.StatusCode.ToString(),
                        Content = content
                    };
                }
            }
        }

        /// <summary>
        /// What a page gets for a failed call: Fusion's own answer, else { ReturnStatus: Error, ErrorCode, ErrorExplanation }.
        /// A 401 always gets the readable error (Fusion's 401 body is empty or an HTML page).
        /// </summary>
        private string FusionRestErrorData(FusionRestReply r, string url)
        {
            if (r.Status != 401 && !string.IsNullOrEmpty(r.Content)) return r.Content;

            string host = url ?? "";
            try { host = new Uri(url).Host; } catch { }

            string text = r.Status == 401
                ? $"Oracle Fusion ({host}) refused the integration user '{_fusionUsername}' — 401 Unauthorized. " +
                  "The user and password come from the WMS webservice ARMODULE/fusion; the app read them again and this pod still refuses them. " +
                  "Check you are working on the right pod (PROD / TEST) and that this user's password is valid on it."
                : $"HTTP Error: {r.StatusName}";

            return JsonSerializer.Serialize(new
            {
                ReturnStatus = "Error",
                ErrorCode = $"HTTP_{r.Status}",
                ErrorExplanation = text,
                FusionHost = host,
                FusionUser = r.Status == 401 ? _fusionUsername : null
            });
        }
    }
}
