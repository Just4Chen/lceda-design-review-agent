# 板鉴演示录屏控制脚本（ffmpeg 屏幕+麦克风，优雅停止）
# 用法：
#   开始录制（后台运行）：powershell -ExecutionPolicy Bypass -File scripts/record.ps1 start
#   停止录制（另开终端）：powershell -ExecutionPolicy Bypass -File scripts/record.ps1 stop
# 输出：.tmp/demo-rec.mp4（停止后自动收尾为完整 MP4）
param([string]$Mode = 'start')

$repo = Split-Path -Parent $PSScriptRoot
$tmp = Join-Path $repo '.tmp'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$out = Join-Path $tmp 'demo-rec.mp4'
$stopFile = Join-Path $tmp 'record.stop'
$log = Join-Path $tmp 'record.log'
$mic = '@device_cm_{33D9A762-90C8-11D0-BD43-00A0C911CE86}\wave_{F77E10BA-3B30-416C-A71C-127C7D15BA53}'

if ($Mode -eq 'stop') {
    New-Item -ItemType File -Force -Path $stopFile | Out-Null
    Write-Host "已发送停止信号，等待 ffmpeg 收尾…"
    return
}

# start：清理旧哨兵，启动 ffmpeg（stdin 重定向以便发 'q' 优雅停止）
Remove-Item $stopFile -ErrorAction SilentlyContinue
$ff = (Get-Command ffmpeg).Source
$args = @(
    '-hide_banner', '-loglevel', 'error',
    '-f', 'gdigrab', '-framerate', '30', '-i', 'desktop',
    '-f', 'dshow', '-i', "audio=$mic",
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k',
    $out, '-y'
)
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $ff
$psi.Arguments = ($args | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' '
$psi.RedirectStandardInput = $true
$psi.RedirectStandardError = $true
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$proc = [System.Diagnostics.Process]::Start($psi)
"ffmpeg PID=$($proc.Id) 输出=$out" | Set-Content $log
Write-Host "录制中… PID=$($proc.Id)，输出 $out"
Write-Host "停止请在另一终端运行：scripts/record.ps1 stop"

# 等待停止哨兵
while (-not (Test-Path $stopFile)) {
    Start-Sleep -Milliseconds 500
    if ($proc.HasExited) { break }
}
if (-not $proc.HasExited) {
    $proc.StandardInput.Write('q')
    $proc.StandardInput.Flush()
    if (-not $proc.WaitForExit(15000)) { $proc.Kill() }
}
$err = $proc.StandardError.ReadToEnd()
if ($err) { $err | Add-Content $log }
Remove-Item $stopFile -ErrorAction SilentlyContinue
if (Test-Path $out) {
    $dur = & ffprobe -hide_banner -loglevel error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 $out
    Write-Host "录制完成：$out （时长 $dur 秒）"
} else {
    Write-Host "录制失败，详见 $log"
}