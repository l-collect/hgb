# 一条路走到底并核对结果；有一条不对就以非 0 结束。
#   upgrade    装 -Old → 打开、放数据、开自启 → 退出 → 手动装 -New → 再打开：版本换了，数据还在
#   update     装 -Old → 在设置里检查更新、下载、安装并重开（从公开 Release 拿最新版）→ 自己重开，数据还在
#   failed     同 update，但下载好后把安装包换成一个必定失败的程序：旧版自己重开，数据还在（-Old 要比线上旧，手动跑）
#   uninstall  装 -Old → 在设置里卸载（-Drop 连数据一起删）
param([ValidateSet('upgrade', 'update', 'failed', 'uninstall')][string]$Do, [string]$Old, [string]$New, [string]$Expect, [switch]$Drop, [switch]$OldData)
. "$PSScriptRoot/windows-desk.ps1"
$script:bad = 0
function Check($what, $ok) { if ($ok) { Say "通过：$what" } else { $script:bad++; Say "失败：$what" } }
function Until($seconds, [scriptblock]$that) { $until = (Get-Date).AddSeconds($seconds); while (-not (& $that)) { if ((Get-Date) -gt $until) { return $false }; Start-Sleep -Milliseconds 500 }; return $true }
function Version { (Installed | Select-Object -First 1).DisplayVersion }
function Settings-Page { Click 78 468; Start-Sleep 2 }
$Settings = 78, 468; $AutoStart = 691, 276; $Update = 1175, 540; $Quit = 1097, 636; $Uninstall = 1189, 636; $DropSwitch = 1195, 745; $Confirm = 1160, 835

Set-DisplayResolution -Width 1920 -Height 1080 -Force
$folder = if ($OldData) { $Install } else { $Data }
Follow-Wizard (Start-Process (Resolve-Path $Old).Path -PassThru) 'install'
Check "装好了 $(Version)" ((Test-Path "$Install\Hgb.exe") -and (Installed).Count -eq 1)
Start-Process "$Install\Hgb.exe"; Check '打得开' (Place-Hgb)
[void](Until 40 { Test-Path "$folder\bundle\task-bundle.json" })
Set-Content "$folder\keep-me.txt" '数据' -Encoding utf8
Click @Settings; Start-Sleep 2
if ($Do -ne 'upgrade' -or -not $OldData) { Click @AutoStart; Start-Sleep 1; $value = (Get-ItemProperty $RunKey -ErrorAction SilentlyContinue).Hgb; Say "  自启：$value"; Check '开机自启写对了' ($value -eq "`"$Install\Hgb.exe`"") }
Shot 'settings'

if ($Do -eq 'upgrade') {
  if ($OldData) { Hgb-Processes | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } } else { Click @Quit }
  Check '退得掉' (Until 30 { (Hgb-Processes).Count -eq 0 })
  Look '退出后'
  Follow-Wizard (Start-Process (Resolve-Path $New).Path -PassThru) 'upgrade'
  Look '装新版后'
  Check "换成了 $Expect（$(Version)）" ((Version) -eq $Expect -and (Installed).Count -eq 1)
  Start-Process "$Install\Hgb.exe"; Check '新版打得开' (Place-Hgb); Click @Settings; Shot 'new'
  Check '数据还在' (Test-Path "$Data\keep-me.txt")
}
if ($Do -in 'update', 'failed') {
  Click @Update; Start-Sleep 6; Shot 'checked'
  Click @Update; $got = Until 90 { Get-ChildItem "$Data\updates\*.exe" -ErrorAction SilentlyContinue }; Start-Sleep 3; Shot 'downloaded'; Check '下载好了' $got
  if ($Do -eq 'failed') { Copy-Item "$env:SystemRoot\System32\where.exe" (Get-ChildItem "$Data\updates\*.exe").FullName -Force; $Expect = Version }
  $before = (Hgb-Processes).ProcessId; Click @Update
  $asked = $false
  foreach ($i in 1..4) { Start-Sleep 2; Shot "installing-$i"; if ([Desk]::Windows() | Where-Object { $_.Title -eq 'Hgb Setup' }) { $asked = $true; break } }
  # 0.1.5 自己更新时还会弹安装向导，要人点；之后的版本只有进度条。
  if ($asked) { Say '  弹了安装向导'; $setup = Get-Process hgb-win-* -ErrorAction SilentlyContinue | Select-Object -First 1; if ($setup) { Follow-Wizard $setup 'update-wizard' } }
  if ($Old -notmatch '0\.1\.5') { Check '没弹向导' (-not $asked) }
  Check "装着的是 $Expect" (Until 90 { (Version) -eq $Expect })
  Check '自己重开了' (Until 60 { @(Hgb-Processes | Where-Object { $_.ProcessId -notin $before }).Count -gt 0 -and (Hgb-Window) })
  [void](Place-Hgb); Click @Settings; Start-Sleep 3; Shot 'updated'; Look '更新后'
  Check '只装着一份' ((Installed).Count -eq 1); Check '数据还在' (Test-Path "$Data\keep-me.txt")
  Check '脚本自己清掉了' (@(Get-ChildItem "$env:TEMP\hgb-update-*.ps1" -ErrorAction SilentlyContinue).Count -eq 0)
}
if ($Do -eq 'uninstall') {
  Click @Uninstall; Start-Sleep 1; Shot 'asking'
  if (-not $Drop) { Click @DropSwitch; Shot 'keep-data' }
  Click @Confirm
  foreach ($i in 1..5) { Start-Sleep 2; Shot "uninstalling-$i" }
  Check '卸掉了' (Until 60 { (Installed).Count -eq 0 })
  Start-Sleep 5; Look '卸载后'
  Check '程序文件夹没了' (-not (Test-Path $Install)); Check '自启没了' (-not (Get-ItemProperty $RunKey -ErrorAction SilentlyContinue).Hgb)
  Check '进程没了' ((Hgb-Processes).Count -eq 0)
  if ($Drop) { Check '数据删了' (-not (Test-Path $Data)) } else { Check '数据留着' (Test-Path "$Data\keep-me.txt") }
}
if ($script:bad) { Look '最后'; Get-Content "$Data\log.txt" -Encoding utf8 -ErrorAction SilentlyContinue -Tail 30; Say "$($script:bad) 条不对"; exit 1 }
Say '全对'
exit 0
