using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;

namespace WMSApp
{
    /// <summary>
    /// Admin module (admin/index.html) — "Create ZIP file" runs release.bat in a visible
    /// PowerShell console (unattended: RELEASE_AUTO=1) and tees its output to a log the page
    /// polls, so the page can show the build stages while the console shows every line.
    /// Replies: { action: "adminResponse", requestId, data }.
    /// </summary>
    public partial class Form1
    {
        // Instance fields only — a failing static initializer takes the whole Form1 down.
        private Process _adminReleaseProc;
        private string _adminReleaseLog;
        private DateTime _adminReleaseStarted;
        private int? _adminReleaseExit;
        private string _adminReleaseRepo;

        private static string AdminSettingsFile => Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "GraysWMS", "admin.json");

        private static bool IsAdminAction(string action) =>
            action != null && action.StartsWith("admin", StringComparison.Ordinal);

        private async Task HandleAdminAction(WebView2 wv, string action, JsonElement root, string requestId)
        {
            object data;
            try
            {
                switch (action)
                {
                    case "adminReleaseInfo":
                        data = AdminReleaseInfo();
                        break;
                    case "adminPickRepo":
                        {
                            using var dlg = new FolderBrowserDialog { Description = "Select the graysWMSwebviewnew repository folder (the one with release.bat)", UseDescriptionForTitle = true };
                            var cur = AdminRepoRoot();
                            if (cur != null) dlg.SelectedPath = cur;
                            if (await ShowDialogLaterAsync(dlg) == DialogResult.OK)   // never inside the WebView2 handler (crash)
                            {
                                if (!IsReleaseRepo(dlg.SelectedPath)) { data = new { ok = false, error = "That folder has no release.bat / WMSApp.csproj." }; break; }
                                Directory.CreateDirectory(Path.GetDirectoryName(AdminSettingsFile));
                                File.WriteAllText(AdminSettingsFile, JsonSerializer.Serialize(new { repoRoot = dlg.SelectedPath }));
                            }
                            data = AdminReleaseInfo();
                            break;
                        }
                    case "adminCreateZip":
                        data = AdminStartRelease(
                            root.TryGetProperty("includeRag", out var r) && r.ValueKind == JsonValueKind.True,
                            root.TryGetProperty("comment", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString() : "",
                            root.TryGetProperty("modules", out var mods) && mods.ValueKind == JsonValueKind.Array
                                ? mods.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()).ToList()
                                : null);
                        break;
                    case "adminReleaseStatus":
                        data = AdminReleaseStatus();
                        break;
                    case "adminOpenFolder":
                        {
                            var repo = AdminRepoRoot();
                            string zip = repo == null ? null : Path.Combine(repo, "fusionclientweb.zip");
                            if (zip != null && File.Exists(zip)) Process.Start(new ProcessStartInfo("explorer.exe", "/select,\"" + zip + "\"") { UseShellExecute = true });
                            else if (repo != null) Process.Start(new ProcessStartInfo("explorer.exe", "\"" + repo + "\"") { UseShellExecute = true });
                            data = new { ok = repo != null };
                            break;
                        }
                    case "adminOpenLog":
                        if (_adminReleaseLog != null && File.Exists(_adminReleaseLog)) Process.Start(new ProcessStartInfo("notepad.exe", "\"" + _adminReleaseLog + "\"") { UseShellExecute = true });
                        data = new { ok = _adminReleaseLog != null };
                        break;
                    default:
                        data = new { ok = false, error = "Unknown admin action: " + action };
                        break;
                }
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"[Admin] {action} failed: {ex}");
                data = new { ok = false, error = ex.Message };
            }
            PostWebViewMessage(wv, JsonSerializer.Serialize(new { action = "adminResponse", requestId, data }));
        }

        private static bool IsReleaseRepo(string dir) =>
            !string.IsNullOrEmpty(dir) && File.Exists(Path.Combine(dir, "release.bat")) && File.Exists(Path.Combine(dir, "WMSApp.csproj"));

        /// <summary>Saved choice first, then the usual repo locations, then up from the exe.</summary>
        private string AdminRepoRoot()
        {
            try
            {
                if (File.Exists(AdminSettingsFile))
                {
                    using var doc = JsonDocument.Parse(File.ReadAllText(AdminSettingsFile));
                    if (doc.RootElement.TryGetProperty("repoRoot", out var p) && IsReleaseRepo(p.GetString())) return p.GetString();
                }
            }
            catch (Exception ex) { Debug.WriteLine("[Admin] settings: " + ex.Message); }

            var candidates = new[]
            {
                @"C:\fusion\fusionclientweb\graysWMSwebviewnew",
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "source", "repos", "javeedin", "graysWMSwebviewnew"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "source", "repos", "graysWMSwebviewnew"),
            };
            foreach (var c in candidates) if (IsReleaseRepo(c)) return c;
            for (var d = Path.GetDirectoryName(Application.ExecutablePath); !string.IsNullOrEmpty(d); d = Path.GetDirectoryName(d))
                if (IsReleaseRepo(d)) return d;
            // Visual Studio / git clones: <profile>\source\repos\**\graysWMSwebviewnew* (two levels deep)
            try
            {
                string repos = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "source", "repos");
                if (Directory.Exists(repos))
                    foreach (var d1 in Directory.EnumerateDirectories(repos))
                    {
                        if (IsReleaseRepo(d1)) return d1;
                        foreach (var d2 in Directory.EnumerateDirectories(d1)) if (IsReleaseRepo(d2)) return d2;
                    }
            }
            catch (Exception ex) { Debug.WriteLine("[Admin] repo scan: " + ex.Message); }
            return null;
        }

        private static string AdminVersion(string repo)
        {
            try
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(repo, "version.json")));
                return doc.RootElement.TryGetProperty("version", out var v) ? v.GetString() : null;
            }
            catch { return null; }
        }

        private static object AdminZipInfo(string repo)
        {
            var f = new FileInfo(Path.Combine(repo, "fusionclientweb.zip"));
            return f.Exists ? new { path = f.FullName, sizeMb = Math.Round(f.Length / 1048576.0, 1), modified = f.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss") } : null;
        }

        private object AdminReleaseInfo()
        {
            var repo = AdminRepoRoot();
            bool dotnet = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')
                .Any(p => { try { return File.Exists(Path.Combine(p.Trim(), "dotnet.exe")); } catch { return false; } });
            return new
            {
                ok = true,
                repoRoot = repo,
                version = repo == null ? null : AdminVersion(repo),
                zip = repo == null ? null : AdminZipInfo(repo),
                dotnet,
                ragExe = repo != null && File.Exists(Path.Combine(repo, "rag", "dist", "rag_service", "rag_service.exe")),
                modules = repo == null ? null : AdminModuleFolders(repo),
                running = _adminReleaseProc != null && !_adminReleaseProc.HasExited,
                exe = Application.ExecutablePath
            };
        }

        // Modules the ZIP can carry besides wms (always in) — the Home tiles. Fusion SQL is part of every release.
        // (rag is the separate "Include RAG service" option.) Built per call: no static initializers in Form1.
        private static string[] AdminModuleKeys() => new[]
        {
            "Inventory", "om", "fscm", "fusionsql", "dataload", "dllexplorer", "fusionmodel", "powerbi",
            "aihub", "aiagent", "finance", "wms2", "teachme", "fieldapps", "bip", "debtors", "crm", "saleslens", "academy", "aianalysis", "formsdesigner", "agentflow", "internetsearch"
        };

        /// <summary>The Home page's tiles grouped by the folder they open: every module-card link "../folder/page.html".
        /// A new module = a new Home tile, so the Create ZIP list finds it without a code change.</summary>
        private static System.Collections.Generic.Dictionary<string, System.Collections.Generic.List<(string title, string page, string desc)>> AdminHomeTiles(string repo)
        {
            var map = new System.Collections.Generic.Dictionary<string, System.Collections.Generic.List<(string, string, string)>>(StringComparer.OrdinalIgnoreCase);
            try
            {
                string html = File.ReadAllText(Path.Combine(repo, "Home", "index.html"));
                string Text(string block, string cls)
                {
                    var m = System.Text.RegularExpressions.Regex.Match(block, "class=\"" + cls + "\"[^>]*>(.*?)</div>", System.Text.RegularExpressions.RegexOptions.Singleline);
                    return m.Success ? System.Net.WebUtility.HtmlDecode(System.Text.RegularExpressions.Regex.Replace(m.Groups[1].Value, "<[^>]+>", "")).Trim() : null;
                }
                foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(html,
                    "<a\\s+href=\"\\.\\./([A-Za-z0-9_-]+)/([^\"]+)\"[^>]*class=\"module-card\"[^>]*>(.*?)</a>", System.Text.RegularExpressions.RegexOptions.Singleline))
                {
                    string folder = m.Groups[1].Value;
                    if (!map.TryGetValue(folder, out var list)) map[folder] = list = new System.Collections.Generic.List<(string, string, string)>();
                    list.Add((Text(m.Groups[3].Value, "card-title") ?? folder, m.Groups[2].Value, Text(m.Groups[3].Value, "card-desc")));
                }
            }
            catch (Exception ex) { Debug.WriteLine("[Admin] Home tiles: " + ex.Message); }
            return map;
        }

        /// <summary>Every module the ZIP can carry: the known list plus every other folder a Home tile opens.</summary>
        private static string[] AdminAllModuleKeys(string repo)
        {
            var keys = AdminModuleKeys().ToList();
            // never a release module of their own: wms is always in, rag is the separate option (no static field: Form1 rule)
            var notModules = new[] { "wms", "admin", "home", "rag" };
            if (repo != null)
                foreach (var f in AdminHomeTiles(repo).Keys)
                    if (!notModules.Contains(f, StringComparer.OrdinalIgnoreCase) && !keys.Contains(f, StringComparer.OrdinalIgnoreCase)
                        && System.Text.RegularExpressions.Regex.IsMatch(f, "^[A-Za-z0-9_-]{1,40}$"))
                        keys.Add(f);
            return keys.ToArray();
        }

        private static object AdminModuleFolders(string repo)
        {
            var tiles = AdminHomeTiles(repo);
            string iss = null;
            try { iss = File.ReadAllText(Path.Combine(repo, "installer.iss")); } catch { }
            var known = AdminModuleKeys();
            return AdminAllModuleKeys(repo).Select(k =>
            {
                var d = new DirectoryInfo(Path.Combine(repo, k));
                bool ok = d.Exists && File.Exists(Path.Combine(d.FullName, "index.html"));
                double mb = 0;
                if (ok) try { mb = Math.Round(d.EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length) / 1048576.0, 1); } catch { }
                tiles.TryGetValue(k, out var t);
                return new
                {
                    key = k, exists = ok, sizeMb = mb,
                    discovered = !known.Contains(k, StringComparer.OrdinalIgnoreCase),
                    inInstaller = iss == null ? (bool?)null : iss.IndexOf("\"" + k + "\\*\"", StringComparison.OrdinalIgnoreCase) >= 0,
                    tiles = (t ?? new System.Collections.Generic.List<(string title, string page, string desc)>()).Select(x => new { title = x.title, page = x.page, desc = x.desc }).ToList()
                };
            }).ToList();
        }

        private object AdminStartRelease(bool includeRag, string comment, List<string> modules)
        {
            if (_adminReleaseProc != null && !_adminReleaseProc.HasExited) return new { ok = false, error = "A build is already running — see its console window." };
            var repo = AdminRepoRoot();
            if (repo == null) return new { ok = false, error = "Repository folder not found. Use 'Change folder' to pick the folder with release.bat." };

            // Chosen modules → MODULES for release.bat / package-release.bat. Only known folders that exist in the repo
            // (the names end up in a batch file); null = the scripts' default list.
            string moduleList = null;
            if (modules != null)
            {
                var known = AdminAllModuleKeys(repo);
                var bad = modules.Where(m => !known.Contains(m, StringComparer.OrdinalIgnoreCase)).ToList();
                if (bad.Count > 0) return new { ok = false, error = "Unknown module: " + string.Join(", ", bad) };
                var pick = known.Where(k => k == "fusionsql" || modules.Contains(k, StringComparer.OrdinalIgnoreCase)).ToList();
                var missing = pick.Where(k => !File.Exists(Path.Combine(repo, k, "index.html"))).ToList();
                if (missing.Count > 0) return new { ok = false, error = "Module folder not found in the repository: " + string.Join(", ", missing) };
                moduleList = string.Join(" ", pick);
            }

            string dir = Path.Combine(Path.GetTempPath(), "GraysWMS", "release");
            Directory.CreateDirectory(dir);
            string stamp = DateTime.Now.ToString("yyyyMMdd_HHmmss");
            _adminReleaseLog = Path.Combine(dir, "release_" + stamp + ".log");
            string script = Path.Combine(dir, "create_zip_" + stamp + ".ps1");
            string ps(string s) => "'" + (s ?? "").Replace("'", "''") + "'";
            comment = string.IsNullOrWhiteSpace(comment) ? "Release " + (AdminVersion(repo) ?? "") : comment.Replace("\r", " ").Replace("\n", " ");

            // The console the user watches. release.bat runs unattended and builds into dist-release\
            // (the running app locks its own dist\); cmd does the 2>&1 so PowerShell shows plain lines.
            var sb = new StringBuilder();
            sb.AppendLine("$Host.UI.RawUI.WindowTitle = \"Gray's WMS - Create ZIP file\"");
            sb.AppendLine("Set-Location -LiteralPath " + ps(repo));
            sb.AppendLine("$env:RELEASE_AUTO = '1'");
            sb.AppendLine("$env:INCLUDE_RAG = " + ps(includeRag ? "Y" : "N"));
            sb.AppendLine("$env:VERSION_COMMENT = " + ps(comment));
            sb.AppendLine("$env:DIST_OUT = 'dist-release'");
            if (moduleList != null) sb.AppendLine("$env:MODULES = " + ps(moduleList));
            sb.AppendLine("Write-Host ''; Write-Host '  Gray''s WMS - Create ZIP file' -ForegroundColor Cyan; Write-Host ('  Repository: ' + (Get-Location)) -ForegroundColor DarkGray; Write-Host ''");
            sb.AppendLine("cmd.exe /c \"release.bat 2>&1\" | Tee-Object -FilePath " + ps(_adminReleaseLog));
            sb.AppendLine("$rc = $LASTEXITCODE");
            sb.AppendLine("Set-Content -LiteralPath " + ps(_adminReleaseLog + ".exit") + " -Value $rc");   // page learns the result before Enter
            sb.AppendLine("Write-Host ''");
            sb.AppendLine("if ($rc -eq 0) { Write-Host '  ==== DONE - fusionclientweb.zip is ready ====' -ForegroundColor Green } else { Write-Host ('  ==== FAILED (exit code ' + $rc + ') - see the messages above ====') -ForegroundColor Red }");
            sb.AppendLine("Write-Host ''; Read-Host '  Press Enter to close this window' | Out-Null");
            sb.AppendLine("exit $rc");
            File.WriteAllText(script, sb.ToString(), new UTF8Encoding(true));

            _adminReleaseRepo = repo;
            _adminReleaseExit = null;
            _adminReleaseStarted = DateTime.Now;
            _adminReleaseProc = Process.Start(new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -File \"" + script + "\"")
            {
                UseShellExecute = true,               // own, visible console window
                WorkingDirectory = repo
            });
            if (_adminReleaseProc == null) return new { ok = false, error = "Could not start PowerShell." };
            _adminReleaseProc.EnableRaisingEvents = true;
            _adminReleaseProc.Exited += (s, e) => { try { _adminReleaseExit = _adminReleaseProc.ExitCode; } catch { _adminReleaseExit = -1; } };
            return new { ok = true, log = _adminReleaseLog, repoRoot = repo, startedAt = _adminReleaseStarted.ToString("HH:mm:ss") };
        }

        private object AdminReleaseStatus()
        {
            if (_adminReleaseLog == null) return new { ok = true, state = "idle" };
            string text = "";
            try
            {
                if (File.Exists(_adminReleaseLog))
                    using (var fs = new FileStream(_adminReleaseLog, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                    using (var rd = new StreamReader(fs, Encoding.UTF8, detectEncodingFromByteOrderMarks: true))
                        text = rd.ReadToEnd();
            }
            catch (Exception ex) { Debug.WriteLine("[Admin] log read: " + ex.Message); }

            var lines = text.Replace("\r", "").Split('\n').Where(l => l.Trim().Length > 0).ToList();
            bool running = _adminReleaseProc != null && !_adminReleaseProc.HasExited;
            // The console stays open ("Press Enter") after release.bat ends, so "done" is read from the log
            if (!_adminReleaseExit.HasValue && File.Exists(_adminReleaseLog + ".exit")
                && int.TryParse(File.ReadAllText(_adminReleaseLog + ".exit").Trim(), out var rcFile)) _adminReleaseExit = rcFile;
            string state = _adminReleaseExit.HasValue ? (_adminReleaseExit == 0 ? "done" : "failed")
                         : text.Contains("DONE - fusionclientweb.zip is ready") ? "done"
                         : running ? "running" : "failed";
            return new
            {
                ok = true,
                state,
                exitCode = _adminReleaseExit,
                elapsedSec = (int)(DateTime.Now - _adminReleaseStarted).TotalSeconds,
                consoleOpen = running,
                tail = lines.Skip(Math.Max(0, lines.Count - 14)).ToArray(),
                errors = lines.Where(l => l.Contains("ERROR") || l.Contains(" error ")).Take(8).ToArray(),
                marks = new
                {
                    rag = text.Contains("STEP 1 - Building RAG"),
                    build = text.Contains("Building distribution folder") || text.Contains("Publishing project"),
                    published = text.Contains("Publish completed successfully"),
                    verified = text.Contains("Verified: GraysWMS"),
                    package = text.Contains("Packaging into fusionclientweb.zip"),
                    zipped = text.Contains("SUCCESS: fusionclientweb.zip created"),
                    done = text.Contains("DONE - fusionclientweb.zip is ready")
                },
                zip = _adminReleaseRepo == null ? null : AdminZipInfo(_adminReleaseRepo),
                log = _adminReleaseLog
            };
        }
    }
}
