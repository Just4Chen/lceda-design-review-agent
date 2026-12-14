# 板鉴演示录制控制器 v3：只录演示终端窗口（按标题捕获），不录桌面，杜绝隐私入镜
# 用法：powershell -ExecutionPolicy Bypass -File scripts/record-demo.ps1
# 产出：.tmp/demo-final.mp4（仅演示窗口画面，无音轨，供后期配音加字幕）
$repo = Split-Path -Parent $PSScriptRoot
$tmp = Join-Path $repo '.tmp'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$out = Join-Path $tmp 'demo-final.mp4'
$log = Join-Path $tmp 'record-demo.log'
$doneFile = Join-Path $tmp 'demo.done'
$ff = (Get-Command ffmpeg).Source
$demo = Join-Path $PSScriptRoot 'auto-demo.ps1'
$title = 'BoardReviewDemo'
Remove-Item $doneFile -ErrorAction SilentlyContinue

# 1. 先启动可见最大化演示窗口（用经典 conhost，gdigrab 才能按标题捕获；WindowsTerminal 合成渲染不可捕获）
Start-Process conhost.exe -ArgumentList 'powershell.exe','-NoProfile','-ExecutionPolicy','Bypass','-File',$demo -WindowStyle Maximized | Out-Null
Write-Host '演示窗口启动中…'

Add-Type @'
using System;
using System.Runtime.InteropServices;
public class Win32 {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowW(string cls, string title);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
}
'@

# 2. 等窗口标题出现
$found = $false
for ($i=0; $i -lt 30; $i++) {
  if (Get-Process | Where-Object { $_.MainWindowTitle -eq $title }) { $found = $true; break }
  Start-Sleep -Milliseconds 500
}
if (-not $found) { Write-Host '错误：未找到演示窗口，中止'; exit 1 }
# 最大化并前置演示窗口
$hw = [Win32]::FindWindowW($null, $title)
if ($hw -ne [IntPtr]::Zero) { [Win32]::ShowWindow($hw, 3) | Out-Null; [Win32]::SetForegroundWindow($hw) | Out-Null }
Write-Host '演示窗口已就绪（最大化），开始窗口捕获录屏'
Start-Sleep -Seconds 1

# 3. ffmpeg 按窗口标题捕获（仅该窗口，stdin 重定向以便优雅停止）
$ffargs = @('-hide_banner','-loglevel','error','-f','gdigrab','-framerate','30','-i',"title=$title",'-vf','scale=1920:1080','-c:v','libx264','-preset','ultrafast','-crf','23','-pix_fmt','yuv420p',$out,'-y')
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $ff
$psi.Arguments = ($ffargs | ForEach-Object { if ($_ -match '\s') { '"'+$_+'"' } else { $_ } }) -join ' '
$psi.RedirectStandardInput = $true; $psi.RedirectStandardError = $true
$psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
$ffmpeg = [System.Diagnostics.Process]::Start($psi)
"ffmpeg PID=$($ffmpeg.Id) title=$title" | Set-Content $log
Start-Sleep -Seconds 2
if ($ffmpeg.HasExited) { Write-Host "ffmpeg 启动失败：$($ffmpeg.StandardError.ReadToEnd())"; exit 1 }

# 4. 等哨兵文件
$waited = 0
while (-not (Test-Path $doneFile) -and $waited -lt 400) {
  Start-Sleep -Seconds 3; $waited += 3
  if ($ffmpeg.HasExited) { Write-Host 'ffmpeg 意外退出'; break }
}
Write-Host "演示结束（等待 $waited 秒），停止录屏…"
Start-Sleep -Seconds 1

# 5. 优雅停止
if (-not $ffmpeg.HasExited) { $ffmpeg.StandardInput.Write('q'); $ffmpeg.StandardInput.Flush(); if (-not $ffmpeg.WaitForExit(15000)) { $ffmpeg.Kill() } }
$err = $ffmpeg.StandardError.ReadToEnd(); if ($err) { $err | Add-Content $log }
if (Test-Path $out) {
  $dur = & ffprobe -hide_banner -loglevel error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 $out
  $wh = & ffprobe -hide_banner -loglevel error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 $out
  Write-Host "录制完成：$out （时长 $dur 秒，分辨率 $wh）"
} else { Write-Host "录制失败，详见 $log" }