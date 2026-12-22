# 在 GitHub 的 Windows 机器上像人一样操作安装包和护肝宝：截图、点按、看进程和文件夹。由 windows-install-check.yml 用。
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Desk {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, int d, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int t, bool r);
  [DllImport("user32.dll")] static extern bool EnumWindows(Cb c, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  delegate bool Cb(IntPtr h, IntPtr p);
  public class Win { public IntPtr Handle; public uint Pid; public string Title; }
  public static List<Win> Windows() { var l = new List<Win>(); EnumWindows((h, p) => { if (IsWindowVisible(h)) { var s = new StringBuilder(300); GetWindowText(h, s, 300); uint q; GetWindowThreadProcessId(h, out q); if (s.Length > 0) l.Add(new Win { Handle = h, Pid = q, Title = s.ToString() }); } return true; }, IntPtr.Zero); return l; }
}
'@
[void][Desk]::SetProcessDPIAware()
$script:shot = 0
$ShotFolder = Join-Path $env:RUNNER_TEMP 'shots'; New-Item -ItemType Directory -Force $ShotFolder | Out-Null
$Install = Join-Path $env:LOCALAPPDATA 'Hgb'; $Data = Join-Path $env:LOCALAPPDATA 'HgbData'
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'

function Say($text) { Write-Host ("[{0:HH:mm:ss}] {1}" -f (Get-Date), $text) }
function Shot($name) {
  $script:shot++; $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $image = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($image)
  $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $g.Dispose()
  $image.Save((Join-Path $ShotFolder ('{0:00}-{1}.png' -f $script:shot, $name))); $image.Dispose()
}
function Click($x, $y) { [void][Desk]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 300; [Desk]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 80; [Desk]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 500 }
function Wheel($x, $y, $notches) { [void][Desk]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 200; 1..[math]::Abs($notches) | ForEach-Object { [Desk]::mouse_event(0x800, 0, 0, 120 * [math]::Sign($notches), [UIntPtr]::Zero); Start-Sleep -Milliseconds 60 }; Start-Sleep -Milliseconds 700 }
function Hgb-Processes { @(Get-CimInstance Win32_Process -Filter "Name='Hgb.exe'") }
function Hgb-Window { [Desk]::Windows() | Where-Object { $_.Title -eq '护肝宝' } | Select-Object -First 1 }
# 窗口固定放在 (0,0)、1280x860，点按坐标才对得上。
function Place-Hgb($seconds = 60) {
  $until = (Get-Date).AddSeconds($seconds)
  while (-not ($w = Hgb-Window)) { if ((Get-Date) -gt $until) { return $false }; Start-Sleep 1 }
  Start-Sleep 5; [void][Desk]::MoveWindow($w.Handle, 0, 0, 1280, 860, $true); [void][Desk]::SetForegroundWindow($w.Handle); Start-Sleep 3; return $true
}
function Installed { @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'Hgb' }) }
function Look($what) {
  Say "== $what"
  Say ("  装着的版本：" + ((Installed | ForEach-Object { "$($_.DisplayVersion) $($_.PSChildName)" }) -join '; '))
  Hgb-Processes | ForEach-Object { Say "  进程 $($_.ProcessId) 父 $($_.ParentProcessId) $($_.CommandLine)" }
  Get-Process msiexec, powershell -ErrorAction SilentlyContinue | ForEach-Object { Say "  进程 $($_.Name) $($_.Id)" }
  [Desk]::Windows() | ForEach-Object { Say "  窗口「$($_.Title)」pid $($_.Pid)" }
  foreach ($f in $Install, $Data) { if (Test-Path $f) { Say ("  $f：" + ((Get-ChildItem $f -Force | ForEach-Object Name) -join ', ')) } else { Say "  $f：没有" } }
}
