<#
  Gray's WMS - Cancel Lines hotfix (no new release needed)

  Copies cancel-lines-hotfix.js into the installed WMS folder and adds ONE line to the pages that
  open the Order Transactions dialog:
      wms\index.html          <script src="cancel-lines-hotfix.js"></script>
      wms\picker-view.html    <script src="cancel-lines-hotfix.js"></script>
      wms2\index.html         <script src="../wms/cancel-lines-hotfix.js"></script>
  Each page is backed up first (index.html.bak-clhotfix-<time>). Running it again changes nothing.
  The exe is not touched. Reopen the WMS page (or the app) afterwards.

  Usage (normally through install-hotfix.bat / uninstall-hotfix.bat next to this file):
      powershell -ExecutionPolicy Bypass -File install-hotfix.ps1
      powershell -ExecutionPolicy Bypass -File install-hotfix.ps1 -Path "D:\Apps\graysWMSwebviewnew"
      powershell -ExecutionPolicy Bypass -File install-hotfix.ps1 -Uninstall
#>
param(
    [string[]]$Path = @(),
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$js = Join-Path $here 'cancel-lines-hotfix.js'
$marker = '<!-- cancel-lines-hotfix -->'

if (-not $Uninstall -and -not (Test-Path $js)) {
    Write-Host "cancel-lines-hotfix.js is missing next to this script ($here)." -ForegroundColor Red
    exit 1
}

# Folders that hold wms\ (the installer's folder first, then the older distribution layout)
$bases = @()
$bases += $Path
$bases += 'C:\fusion\fusionclientweb\graysWMSwebviewnew'
$bases += 'C:\fusion\fusionclientweb'
$bases = $bases | Where-Object { $_ -and (Test-Path (Join-Path $_ 'wms\index.html')) } | Select-Object -Unique

if (-not $bases -or $bases.Count -eq 0) {
    Write-Host "No installed WMS found (looked for wms\index.html under C:\fusion\fusionclientweb\graysWMSwebviewnew and C:\fusion\fusionclientweb)." -ForegroundColor Yellow
    Write-Host "Run it again with -Path ""<folder that contains wms>""." -ForegroundColor Yellow
    exit 1
}

function Read-Page([string]$file) {
    $bytes = [System.IO.File]::ReadAllBytes($file)
    $bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $start = 0
    if ($bom) { $start = 3 }
    $text = [System.Text.Encoding]::UTF8.GetString($bytes, $start, $bytes.Length - $start)
    return @{ Text = $text; Bom = $bom }
}

function Write-Page([string]$file, [string]$text, [bool]$bom) {
    $enc = New-Object System.Text.UTF8Encoding($bom)
    [System.IO.File]::WriteAllText($file, $text, $enc)
}

function Set-Page([string]$file, [string]$src) {
    if (-not (Test-Path $file)) { return 'not there' }
    $page = Read-Page $file
    $text = $page.Text
    $nl = "`n"
    if ($text.Contains("`r`n")) { $nl = "`r`n" }
    $has = $text.Contains($marker)

    if ($Uninstall) {
        if (-not $has) { return 'nothing to remove' }
        $lines = [regex]::Split($text, "\r?\n")
        $kept = $lines | Where-Object { -not $_.Contains($marker) }
        Write-Page $file ($kept -join $nl) $page.Bom
        return 'removed'
    }

    if ($has) { return 'already has the hotfix' }
    $tag = '<script src="' + $src + '"></script>' + $marker
    $i = $text.ToLower().LastIndexOf('</body>')
    if ($i -ge 0) { $text = $text.Substring(0, $i) + $tag + $nl + $text.Substring($i) }
    else { $text = $text + $nl + $tag + $nl }
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    Copy-Item $file ($file + '.bak-clhotfix-' + $stamp)
    Write-Page $file $text $page.Bom
    return 'patched'
}

$failed = $false
foreach ($base in $bases) {
    Write-Host ""
    Write-Host "WMS folder: $base" -ForegroundColor Cyan
    try {
        $wms = Join-Path $base 'wms'
        $target = Join-Path $wms 'cancel-lines-hotfix.js'
        if ($Uninstall) {
            if (Test-Path $target) { Remove-Item $target -Force; Write-Host "  cancel-lines-hotfix.js   removed" }
        } else {
            Copy-Item $js $target -Force
            Write-Host "  cancel-lines-hotfix.js   copied"
        }
        $r = Set-Page (Join-Path $wms 'index.html') 'cancel-lines-hotfix.js';            Write-Host "  wms\index.html           $r"
        $r = Set-Page (Join-Path $wms 'picker-view.html') 'cancel-lines-hotfix.js';      Write-Host "  wms\picker-view.html     $r"
        $r = Set-Page (Join-Path $base 'wms2\index.html') '../wms/cancel-lines-hotfix.js'; Write-Host "  wms2\index.html          $r"
    } catch {
        $failed = $true
        Write-Host "  FAILED: $($_.Exception.Message)" -ForegroundColor Red
        Write-Host "  (Is the folder read-only? Run it as a user who may write to $base.)" -ForegroundColor Red
    }
}

Write-Host ""
if ($failed) { Write-Host "Some folders could not be changed - see above." -ForegroundColor Red; exit 1 }
if ($Uninstall) { Write-Host "Hotfix removed. Reopen the WMS page." -ForegroundColor Green }
else { Write-Host "Hotfix installed. Close and reopen the WMS page (or the app) so it loads." -ForegroundColor Green }
exit 0
