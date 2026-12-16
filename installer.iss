; ============================================================
; installer.iss - Gray's WMS Inno Setup Script
; Builds a professional setup.exe installer
;
; Requires: Inno Setup 6 (https://jrsoftware.org/isinfo.php)
; Run: ISCC.exe installer.iss
; Or use: build-installer.bat
;
; What it does:
;   Installs GraysWMS.exe + all web files to:
;   C:\fusion\fusionclientweb\graysWMSwebviewnew\
;   Creates desktop shortcut + Start Menu entry
; ============================================================

#define AppName "Gray's WMS"
#define AppVersion "14.1.0"
#define AppPublisher "Gray's Inc"
#define AppExeName "GraysWMS.exe"
#define InstallBase "C:\fusion\fusionclientweb\graysWMSwebviewnew"
#define DistFolder "dist"

[Setup]
AppId={{8F3A1C2D-4B5E-4F6A-9D8C-1E2F3A4B5C6D}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
AppContact=support@graysinc.com
DefaultDirName={#InstallBase}
DisableDirPage=yes
DefaultGroupName={#AppName}
OutputDir=installer-output
OutputBaseFilename=GraysWMS_Setup_v{#AppVersion}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
SetupIconFile=
UninstallDisplayName={#AppName}
UninstallDisplayIcon={app}\{#DistFolder}\{#AppExeName}
VersionInfoVersion={#AppVersion}
VersionInfoCompany={#AppPublisher}
VersionInfoDescription={#AppName} Setup

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional shortcuts:"; Flags: checked
Name: "startmenuicon"; Description: "Create a &Start Menu shortcut"; GroupDescription: "Additional shortcuts:"; Flags: checked

[Dirs]
; Ensure C:\fusion exists with proper permissions
Name: "C:\fusion"; Permissions: everyone-full
Name: "C:\fusion\fusionclientweb"; Permissions: everyone-full
Name: "{app}"; Permissions: everyone-full
Name: "{app}\{#DistFolder}"; Permissions: everyone-full

[Files]
; ── The .NET build: GraysWMS.exe and its libraries (Fusion SQL: SQLite; Fusion Model: DuckDB; MCP server) ──
Source: "{#DistFolder}\*"; DestDir: "{app}\{#DistFolder}"; Flags: ignoreversion recursesubdirs createallsubdirs

; ── Root web files ──
Source: "index.html";               DestDir: "{app}"; Flags: ignoreversion
Source: "login.html";               DestDir: "{app}"; Flags: ignoreversion
Source: "app.js";                   DestDir: "{app}"; Flags: ignoreversion
Source: "config.js";                DestDir: "{app}"; Flags: ignoreversion
Source: "styles.css";               DestDir: "{app}"; Flags: ignoreversion
Source: "printer-management-new.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "monitor-printing.js";      DestDir: "{app}"; Flags: ignoreversion
Source: "api-log.js";               DestDir: "{app}"; Flags: ignoreversion

; ── Module folders ──
Source: "wms\*";   DestDir: "{app}\wms";  Flags: ignoreversion recursesubdirs createallsubdirs
Source: "Home\*";  DestDir: "{app}\Home"; Flags: ignoreversion recursesubdirs createallsubdirs
; Admin page: User Access works on any PC (the ZIP tab needs the source repo)
Source: "admin\*"; DestDir: "{app}\admin"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "mobile\*"; DestDir: "{app}\mobile"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "ap\*";    DestDir: "{app}\ap";   Flags: ignoreversion recursesubdirs createallsubdirs
Source: "ar\*";    DestDir: "{app}\ar";   Flags: ignoreversion recursesubdirs createallsubdirs
Source: "ca\*";    DestDir: "{app}\ca";   Flags: ignoreversion recursesubdirs createallsubdirs
Source: "fa\*";    DestDir: "{app}\fa";   Flags: ignoreversion recursesubdirs createallsubdirs
Source: "gl\*";    DestDir: "{app}\gl";   Flags: ignoreversion recursesubdirs createallsubdirs
Source: "om\*";    DestDir: "{app}\om";   Flags: ignoreversion recursesubdirs createallsubdirs
Source: "pos\*";   DestDir: "{app}\pos";  Flags: ignoreversion recursesubdirs createallsubdirs
Source: "sync\*";  DestDir: "{app}\sync"; Flags: ignoreversion recursesubdirs createallsubdirs

; ── Modules (same set as package-release.bat; Fusion SQL always included) ──
Source: "Inventory\*";    DestDir: "{app}\Inventory";    Flags: ignoreversion recursesubdirs createallsubdirs
Source: "aianalysis\*";   DestDir: "{app}\aianalysis";   Flags: ignoreversion recursesubdirs createallsubdirs
Source: "fusionsql\*";    DestDir: "{app}\fusionsql";    Flags: ignoreversion recursesubdirs createallsubdirs
Source: "fscm\*";         DestDir: "{app}\fscm";         Flags: ignoreversion recursesubdirs createallsubdirs
Source: "fusionmodel\*";  DestDir: "{app}\fusionmodel";  Flags: ignoreversion recursesubdirs createallsubdirs
Source: "dataload\*";     DestDir: "{app}\dataload";     Flags: ignoreversion recursesubdirs createallsubdirs
Source: "dllexplorer\*";  DestDir: "{app}\dllexplorer";  Flags: ignoreversion recursesubdirs createallsubdirs
Source: "powerbi\*";      DestDir: "{app}\powerbi";      Flags: ignoreversion recursesubdirs createallsubdirs
Source: "aihub\*";        DestDir: "{app}\aihub";        Flags: ignoreversion recursesubdirs createallsubdirs
Source: "aiagent\*";      DestDir: "{app}\aiagent";      Flags: ignoreversion recursesubdirs createallsubdirs
Source: "teachme\*";      DestDir: "{app}\teachme";      Flags: ignoreversion recursesubdirs createallsubdirs
Source: "fieldapps\*";    DestDir: "{app}\fieldapps";    Excludes: "tests"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "academy\*";      DestDir: "{app}\academy";      Excludes: "tests"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "bip\*";          DestDir: "{app}\bip";          Excludes: "tests"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "debtors\*";      DestDir: "{app}\debtors";      Excludes: "tests"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "crm\*";          DestDir: "{app}\crm";          Excludes: "tests"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "saleslens\*";    DestDir: "{app}\saleslens";    Excludes: "tests,__pycache__,.pytest_cache,.ruff_cache"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "wms2\*";         DestDir: "{app}\wms2";         Excludes: "tests"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "finance\*";      DestDir: "{app}\finance";      Excludes: "tests"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "agentflow\*";    DestDir: "{app}\agentflow";    Excludes: "tests"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
; AI Hub service sources only - the AI Hub page installs Python and the packages on the PC
Source: "ai-hub\*"; DestDir: "{app}\ai-hub"; Excludes: ".venv,data,runtime,tests,__pycache__,.pytest_cache,*.pyc"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "formsdesigner\form-engine.js"; DestDir: "{app}\formsdesigner"; Flags: ignoreversion
; Pipeline server sources only - Fusion SQL > Pipelines > This PC installs Python, the packages and the settings on the PC
Source: "pipeline-server\*"; DestDir: "{app}\pipeline-server"; Excludes: ".venv,data,data-demo,runtime,tests,__pycache__,.pytest_cache,.nicegui,*.pyc"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "version.json";    DestDir: "{app}"; Flags: ignoreversion

[Icons]
; Desktop shortcut
Name: "{userdesktop}\{#AppName}"; Filename: "{app}\{#DistFolder}\{#AppExeName}"; \
  WorkingDir: "{app}\{#DistFolder}"; \
  Comment: "Gray's Warehouse Management System"; \
  Tasks: desktopicon

; Start Menu shortcut
Name: "{group}\{#AppName}"; Filename: "{app}\{#DistFolder}\{#AppExeName}"; \
  WorkingDir: "{app}\{#DistFolder}"; \
  Comment: "Gray's Warehouse Management System"; \
  Tasks: startmenuicon

; Start Menu uninstall
Name: "{group}\Uninstall {#AppName}"; Filename: "{uninstallexe}"

[Run]
; Option to launch app after install
Filename: "{app}\{#DistFolder}\{#AppExeName}"; \
  Description: "Launch {#AppName} now"; \
  Flags: nowait postinstall skipifsilent

[UninstallDelete]
; Clean up any files created by the app at runtime (optional)
; Note: C:\fusion\fusionclientweb\graysWMSwebviewnew is the install dir,
; but leave C:\fusion\ data (pdfs, configs) untouched on uninstall.
Type: filesandordirs; Name: "{app}\{#DistFolder}"

[Code]
// Check for WebView2 runtime before install
function IsWebView2Installed(): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(
    HKLM,
    'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'pv',
    Version
  );
  if not Result then
    Result := RegQueryStringValue(
      HKCU,
      'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
      'pv',
      Version
    );
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
  if not IsWebView2Installed() then
  begin
    if MsgBox(
      'WebView2 Runtime is not installed.' + #13#10 + #13#10 +
      'Gray''s WMS requires the Microsoft Edge WebView2 Runtime.' + #13#10 +
      'It is usually pre-installed on Windows 10/11.' + #13#10 + #13#10 +
      'You can download it from:' + #13#10 +
      'https://developer.microsoft.com/microsoft-edge/webview2/' + #13#10 + #13#10 +
      'Continue installation anyway?',
      mbConfirmation, MB_YESNO) = IDNO then
      Result := False;
  end;
end;
