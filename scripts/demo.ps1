# 板鉴演示一键脚本（配合必剪录屏 + 口播稿使用）
# 用法：在仓库目录右键"使用 PowerShell 运行"，或终端执行：
#   powershell -ExecutionPolicy Bypass -File scripts/demo.ps1
# 每个场景跑完会暂停，等您念完旁白按回车进入下一幕。
# 录屏时把本终端窗口最大化、字号调大（16pt+）。

$ErrorActionPreference = 'Continue'
$repo = Split-Path -Parent $PSScriptRoot   # 仓库根目录（scripts 的上一级）
Set-Location $repo
$fixture = 'C:/Users/mecal/Documents/LCEDA-Pro/projects/板鉴夹具_1796881064380/板鉴夹具_1796881064380.eprj3'

function Pause-Scene($msg) {
    Write-Host ''
    Write-Host "==== $msg ====" -ForegroundColor Cyan
    Read-Host '念完旁白后按回车继续'
}

Clear-Host
Write-Host '######## 板鉴 · 演示录制 ########' -ForegroundColor Green
Write-Host "仓库目录：$repo"
Write-Host '请确认必剪已开始录屏（录终端画面+麦克风），然后按回车开始。'
Read-Host '按回车开始场景1'

# 场景1 一键审查
Write-Host '`n【场景1】一键在线审查' -ForegroundColor Yellow
node scripts/review.mjs --path $fixture --out .tmp/review-output
Write-Host '`n>> 特写：结论 fail / 错误1 警告20。可打开 .tmp/review-output/report.md 展示发现项。' -ForegroundColor Green
Pause-Scene '场景1 结束'

# 场景2 AI解读校验
Write-Host '`n【场景2】AI 解读层校验' -ForegroundColor Yellow
node -e "const fs=require('fs');(async()=>{const {parseModelJson,validateAiReview}=await import('./src/review.js');const rep=JSON.parse(fs.readFileSync('.tmp/review-output/report.json','utf8'));const ai=parseModelJson(fs.readFileSync('docs/model-validation/qwen-review.json','utf8'));console.log(validateAiReview(ai,rep.findings));})()"
Write-Host '`n>> 特写：{ ok: true, errors: [] }，21/21 覆盖。' -ForegroundColor Green
Pause-Scene '场景2 结束'

# 场景3 增量改版闭环
Write-Host '`n【场景3】增量改版闭环（核心）' -ForegroundColor Yellow
npm run test:t3
Write-Host '`n>> 特写：T3.3 差异核验通过、锁定U1一致、6/6。' -ForegroundColor Green
Pause-Scene '场景3 结束'

# 场景4 全部单测
Write-Host '`n【场景4】异常处理与可复现' -ForegroundColor Yellow
npm test
Write-Host '`n>> 特写：# pass 56  # fail 0。' -ForegroundColor Green
Pause-Scene '场景4 结束'

Write-Host '`n######## 演示完成，可停止录屏 ########' -ForegroundColor Green
Write-Host '结尾口播 + 展示验收表/仓库地址。记得简介含 #嘉立创EDA AI生态热身赛'
Read-Host '按回车退出'