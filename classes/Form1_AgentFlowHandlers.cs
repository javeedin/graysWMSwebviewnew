using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Anthropic;
using Anthropic.Models.Messages;
using Microsoft.Web.WebView2.WinForms;

namespace WMSApp
{
    /// <summary>
    /// Agent Flow (agentflow/index.html) - "af*" IPC actions, reply afResponse.
    ///   afAi        one Claude call for a flow node or for the studio (AI Agent / AI Router / AI Extract nodes,
    ///               Build with AI, Explain, Fix): system + messages (user / assistant turns, text only) → text.
    ///               The Fusion SQL Claude key (never sent to the page), the model of Fusion SQL › Ask AI unless the page
    ///               asks for "fast"; the AI kill switch is checked first; every call is audited (source AGENTFLOW,
    ///               model, tokens, cost) with the flow / node it came from. Passwords / keys in the text are masked
    ///               (DllInspector.Redact) before anything leaves the PC.
    ///   afAiStatus  whether a key is saved, the model, whether the AI is paused (so the page can say why before a run)
    ///   afMra       the MRA interface node: orders → MraBatch.RunAsync → MRAProcessor, the same path as the WMS / the AI Agent
    ///               (Fusion user from ARMODULE/fusion, kept here; an order already SUCCESS / ALREADY_DONE in
    ///               WMS_MRA_INTERFACE_STATUS is never sent again; every try writes its own row there with source AGENTFLOW;
    ///               stops after two gateway problems in a row). Live steps go back as afProgress with the same requestId.
    ///               The kill switch is checked first and every order is audited (AGENTFLOW / mra_interface).
    /// Everything else a flow does goes through actions that already exist (executeGet / executePost / the ai gateway,
    /// fusionSqlExecute, dataLoadFusionRest, codeRun, finMailSend, fusionSqlWatchAlert, aiAudit, aiControlStatus).
    /// </summary>
    public partial class Form1
    {
        private static bool IsAgentFlowAction(string action) =>
            action != null && action.Length > 2 && action.StartsWith("af", StringComparison.Ordinal) && char.IsUpper(action[2]);

        private const int AF_MAX_CHARS = 120_000;

        private async Task HandleAgentFlowAction(WebView2 wv, string action, JsonElement root, string requestId)
        {
            object data;
            string user = PStr(root, "appUser");
            if (string.IsNullOrWhiteSpace(user) || user == "UNKNOWN") user = Environment.UserName;
            try
            {
                switch (action)
                {
                    case "afAi": data = await AgentFlowAiAsync(root, user); break;
                    case "afMra": data = await AgentFlowMraAsync(wv, root, requestId, user); break;
                    case "afAiStatus":
                        {
                            string key = WMSApp.FusionSql.FusionSqlStore.LoadAiKey();
                            string model = WMSApp.FusionSql.FusionSqlStore.LoadConfig().AiModel;
                            bool on = true;
                            try { on = await AiControl.IsEnabledAsync(user); } catch { }
                            data = new { ok = true, hasKey = !string.IsNullOrEmpty(key), model = string.IsNullOrWhiteSpace(model) ? "claude-opus-5" : model, enabled = on };
                            break;
                        }
                    default: data = new { ok = false, error = "Unknown Agent Flow action " + action }; break;
                }
            }
            catch (Exception ex)
            {
                Debug.WriteLine("[AgentFlow] " + action + ": " + ex);
                data = new { ok = false, error = ex.Message };
            }
            PostWebViewMessage(wv, JsonSerializer.Serialize(new { action = "afResponse", requestId, data }));
        }

        private const int AF_MRA_MAX_ORDERS = 200;

        private async Task<object> AgentFlowMraAsync(WebView2 wv, JsonElement root, string requestId, string user)
        {
            if (!await AiControl.IsEnabledAsync(user)) return new { ok = false, error = "Automations are paused (AI Digital Employee › Control) - nothing was sent to MRA." };
            var orders = new List<string>();
            if (root.TryGetProperty("orders", out var oEl) && oEl.ValueKind == JsonValueKind.Array)
                foreach (var x in oEl.EnumerateArray())
                {
                    string o = x.ValueKind == JsonValueKind.String ? x.GetString() : x.ValueKind == JsonValueKind.Number ? x.GetRawText() : null;
                    o = (o ?? "").Trim();
                    if (Regex.IsMatch(o, @"^[A-Za-z0-9\-_/]{1,40}$") && !orders.Contains(o)) orders.Add(o);
                }
            if (orders.Count == 0) return new { ok = false, error = "No order numbers to send to MRA." };
            if (orders.Count > AF_MRA_MAX_ORDERS) return new { ok = false, error = orders.Count + " orders - at most " + AF_MRA_MAX_ORDERS + " in one step. Split the list (For each over smaller lists)." };
            string inst = (PStr(root, "instance") ?? "").Trim().ToUpperInvariant();
            if (inst != "PROD" && inst != "TEST") return new { ok = false, error = "Instance must be PROD or TEST." };
            var (fusionUser, fusionPass) = await FusionCredentialsService.GetAsync();
            if (string.IsNullOrEmpty(fusionUser)) return new { ok = false, error = "The Fusion integration user is not available (ARMODULE/fusion) - nothing was sent to MRA." };
            string trip = PStr(root, "tripId")?.Trim();
            if (trip != null && !Regex.IsMatch(trip.Trim(), @"^[0-9A-Za-z\-_]{1,30}$")) trip = null;
            int parallel = root.TryGetProperty("parallel", out var pEl) && pEl.ValueKind == JsonValueKind.Number && pEl.TryGetInt32(out int pn) ? Math.Max(1, Math.Min(6, pn)) : WMSApp.MRA.MraBatch.PARALLEL;
            string flow = PStr(root, "flow") ?? "", approval = PStr(root, "approval") ?? "FLOW";
            var sw = Stopwatch.StartNew();
            void Progress(object p)
            {
                try { PostWebViewMessage(wv, JsonSerializer.Serialize(new { action = "afProgress", requestId, data = p })); } catch { }
            }
            var (items, stop) = await WMSApp.MRA.MraBatch.RunAsync(orders,
                order => new WMSApp.MRA.MRAProcessor(fusionUser, fusionPass, inst) { Source = "AGENTFLOW", AppUser = user, TripId = trip },
                onStart: (i, o) => Progress(new { kind = "start", i, order = o }),
                onStep: (i, o, msg) => Progress(new { kind = "step", i, order = o, step = msg }),
                onDone: (i, it) => Progress(new { kind = "done", i, order = it.Order, status = it.Status, irn = it.Result?.IrnCode, message = it.Result != null ? it.Result.Message : it.NotSentReason }),
                parallel: parallel);
            int interfaced = 0, already = 0, notRequired = 0, failed = 0, notSent = 0;
            var results = new List<object>();
            foreach (var it in items)
            {
                if (it == null) continue;
                if (it.Result == null)
                {
                    notSent++;
                    results.Add(new { order = it.Order, status = "NOT_SENT", irn = (string)null, message = "Not sent: " + it.NotSentReason, step = (string)null, gateway = (string)null });
                    continue;
                }
                var r = it.Result;
                switch (it.Status)
                {
                    case "INTERFACED": interfaced++; break;
                    case "ALREADY_DONE": already++; break;
                    case "NOT_REQUIRED": notRequired++; break;
                    default: failed++; break;
                }
                results.Add(new { order = it.Order, status = it.Status, irn = r.IrnCode, message = r.Message, step = r.CurrentStep.ToString(), gateway = r.GatewayProblem });
                AiControl.Audit(new AiControl.AuditEvent { User = user, Source = "AGENTFLOW", Action = "mra_interface", Outcome = it.Status, Approval = approval, Instance = inst, Ref = "ORDER:" + it.Order, Detail = (flow.Length > 0 ? "flow " + flow + " - " : "") + r.Message });
            }
            return new { ok = true, instance = inst, total = orders.Count, interfaced, already, notRequired, failed, notSent, stopped = stop, ms = sw.ElapsedMilliseconds, results };
        }

        private async Task<object> AgentFlowAiAsync(JsonElement root, string user)
        {
            if (!await AiControl.IsEnabledAsync(user)) return new { ok = false, error = "The AI is paused (AI Digital Employee › Control)." };
            string key = WMSApp.FusionSql.FusionSqlStore.LoadAiKey();
            if (string.IsNullOrEmpty(key)) return new { ok = false, error = "No Claude API key saved (Fusion SQL › Ask AI › gear)." };

            string system = PStr(root, "system") ?? "";
            if (system.Length > AF_MAX_CHARS) system = system.Substring(0, AF_MAX_CHARS);
            var messages = new List<MessageParam>();
            int total = 0;
            if (root.TryGetProperty("messages", out var ms) && ms.ValueKind == JsonValueKind.Array)
                foreach (var m in ms.EnumerateArray().Take(60))
                {
                    string role = PStr(m, "role") ?? "user", text = PStr(m, "content") ?? "";
                    if (text.Length == 0) continue;
                    if (total + text.Length > AF_MAX_CHARS * 2) text = text.Substring(0, Math.Max(0, AF_MAX_CHARS * 2 - total)) + "\n… (cut)";
                    total += text.Length;
                    messages.Add(new MessageParam { Role = role == "assistant" ? Role.Assistant : Role.User, Content = DllInspector.Redact(text) });
                }
            string prompt = PStr(root, "prompt");
            if (!string.IsNullOrEmpty(prompt))
            {
                if (prompt.Length > AF_MAX_CHARS * 2) prompt = prompt.Substring(0, AF_MAX_CHARS * 2) + "\n… (cut)";
                messages.Add(new MessageParam { Role = Role.User, Content = DllInspector.Redact(prompt) });
            }
            if (messages.Count == 0) return new { ok = false, error = "Nothing to ask (the prompt is empty)." };
            if (messages[0].Role != Role.User) messages.Insert(0, new MessageParam { Role = Role.User, Content = "(start)" });

            string model = WMSApp.FusionSql.FusionSqlStore.LoadConfig().AiModel;
            if (string.IsNullOrWhiteSpace(model)) model = "claude-opus-5";
            string want = (PStr(root, "model") ?? "").Trim();
            if (want == "fast") model = "claude-haiku-5-5";
            else if (want.Length > 0 && want != "default" && System.Text.RegularExpressions.Regex.IsMatch(want, "^claude-[a-z0-9.-]{3,60}$")) model = want;
            int maxTokens = root.TryGetProperty("maxTokens", out var mt) && mt.TryGetInt32(out var mti) ? Math.Clamp(mti, 256, 32000) : 4000;

            var sw = Stopwatch.StartNew();
            var client = new AnthropicClient { ApiKey = key };
            var p = new MessageCreateParams { Model = model, MaxTokens = maxTokens, Messages = messages };
            if (system.Length > 0) p = p with { System = system };
            var resp = await client.Messages.Create(p);
            var answer = new StringBuilder();
            foreach (ContentBlock block in resp.Content)
                if (block.TryPickText(out TextBlock t)) answer.Append(t.Text);
            long tin = resp.Usage == null ? 0 : Convert.ToInt64(resp.Usage.InputTokens), tout = resp.Usage == null ? 0 : Convert.ToInt64(resp.Usage.OutputTokens);
            double? cost = null;
            try { cost = await AiControl.CostAsync(model, tin, tout, 0, 0, user); } catch { }
            string flow = PStr(root, "flow") ?? "", node = PStr(root, "node") ?? "", purpose = PStr(root, "purpose") ?? "node";
            if (!System.Text.RegularExpressions.Regex.IsMatch(purpose, "^[a-z_]{1,30}$")) purpose = "node";
            AiControl.Audit(new AiControl.AuditEvent
            {
                User = user, Source = "AGENTFLOW", Action = "flow_ai_" + purpose, Outcome = "OK", Model = model, TokensIn = tin, TokensOut = tout, CostUsd = cost,
                DurationMs = sw.ElapsedMilliseconds, Ref = PStr(root, "runId"), Target = (flow.Length > 100 ? flow.Substring(0, 100) : flow) + (node.Length > 0 ? " · " + (node.Length > 80 ? node.Substring(0, 80) : node) : "")
            });
            return new { ok = true, text = answer.ToString(), model, tokensIn = tin, tokensOut = tout, cost, ms = sw.ElapsedMilliseconds, stop = resp.StopReason?.ToString() };
        }
    }
}
