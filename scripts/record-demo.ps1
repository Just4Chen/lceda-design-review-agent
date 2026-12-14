# 板鉴演示录制控制器：ffmpeg 录屏（无声，后期配音）+ 可见终端自动演示 + 优雅停止
# 用法：powershell -ExecutionPolicy Bypass -File scripts/record-demo.ps1
# 产出：.tmp/demo-final.mp4（完整屏幕演示，无音轨，供后期配音加字幕）
$repo = Split-Path -Parent $PSScriptRoot
$tmp = Join-Path $repo '.tmp'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$out = Join-Path $tmp 'demo-final.mp4'
$log = Join-Path $tmp 'record-demo.log'
$ff = (Get-Command ffmpeg).Source
$demo = Join-Path $PSScriptRoot 'auto-demo.ps1'

# 1. 启动 ffmpeg 录屏（仅屏幕，stdin 重定向以便发 q 优雅停止）
$ffargs = @('-hide_banner','-loglevel','error','-f','gdigrab','-framerate','30','-i','desktop','-c:v','libx264','-preset','ultrafast','-crf','23','-pix_fmt','yuv420p',$out,'-y')
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $ff
$psi.Arguments = ($ffargs | ForEach-Object { if ($_ -match '\s') { '"'+$_+'"' } else { $_ } }) -join ' '
$psi.RedirectStandardInput = $true
$psi.RedirectStandardError = $true
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$ffmpeg = [System.Diagnostics.Process]::Start($psi)
"ffmpeg PID=$($ffmpeg.Id)" | Set-Content $log
Write-Host "录屏已启动 PID=$($ffmpeg.Id)，输出 $out"
Start-Sleep -Seconds 2   # 让录屏先稳定

# 2. 在可见最大化终端窗口跑自动演示
$demoProc = Start-Process powershell.exe -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',$demo -WindowStyle Maximized -PassThru
Write-Host "演示窗口已启动 PID=$($demoProc.Id)，等待演示完成…"

# 3. 等演示进程结束
$demoProc.WaitForExit()
Write-Host '演示结束，停止录屏…'
Start-Sleep -Seconds 1

# 4. 优雅停止 ffmpeg
if (-not $ffmpeg.HasExited) {
    $ffmpeg.StandardInput.Write('q'); $ffmpeg.StandardInput.Flush()
    if (-not $ffmpeg.WaitForExit(15000)) { $ffmpeg.Kill() }
}
$err = $ffmpeg.StandardError.ReadToEnd(); if ($err) { $err | Add-Content $log }
if (Test-Path $out) {
    $dur = & ffprobe -hide_banner -loglevel error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 $out
    Write-Host "录制完成：$out （时长 $dur 秒）"
} else { Write-Host "录制失败，详见 $log" }