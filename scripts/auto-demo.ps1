# 板鉴自动演示（无需交互，定时分场景，供录屏）
# 由 record-demo.ps1 在可见终端窗口中调用。每场景跑完停留若干秒供后期配音。
$ErrorActionPreference = 'Continue'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo
# 修复中文显示：控制台与输出统一 UTF-8
chcp 65001 > $null
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$Host.UI.RawUI.WindowTitle = 'BoardReviewDemo'
$doneFile = Join-Path $repo '.tmp\demo.done'
Remove-Item $doneFile -ErrorAction SilentlyContinue

# 自动发现夹具工程
$projRoot = Join-Path $env:USERPROFILE 'Documents\LCEDA-Pro\projects'
$fx = Get-ChildItem $projRoot -Directory -Filter '板鉴夹具_*' | Sort-Object Name | Select-Object -Last 1
$fixture = Join-Path $fx.FullName ($fx.Name + '.eprj3')

function Banner($t) { Write-Host ''; Write-Host ('=' * 60) -ForegroundColor Cyan; Write-Host "  $t" -ForegroundColor Cyan; Write-Host ('=' * 60) -ForegroundColor Cyan; Start-Sleep -Seconds 3 }

Clear-Host
Write-Host '############################################################' -ForegroundColor Green
Write-Host '#   板鉴 · 嘉立创EDA 设计审查与增量改版 Agent 演示          #' -ForegroundColor Green
Write-Host '#   AI Agent 赛道  ·  #嘉立创EDA AI生态热身赛               #' -ForegroundColor Green
Write-Host '############################################################' -ForegroundColor Green
Write-Host "仓库：$repo"
Start-Sleep -Seconds 6

Banner '场景 1 · 一键在线审查（采集→规则→报告）'
Write-Host "> node scripts/review.mjs --path <工程.eprj3>" -ForegroundColor Yellow
node scripts/review.mjs --path $fixture --out .tmp/review-output
Write-Host ''; Write-Host '--- 审查报告（report.md 摘要）---' -ForegroundColor Green
Get-Content '.tmp/review-output/report.md' -TotalCount 14 -Encoding UTF8
Start-Sleep -Seconds 15

Banner '场景 2 · AI 解读层校验（模型无关，不虚构缺陷）'
Write-Host '> validateAiReview(模型输出, 真实发现项)' -ForegroundColor Yellow
node -e "const fs=require('fs');(async()=>{const {parseModelJson,validateAiReview}=await import('./src/review.js');const rep=JSON.parse(fs.readFileSync('.tmp/review-output/report.json','utf8'));const ai=parseModelJson(fs.readFileSync('docs/model-validation/qwen-review.json','utf8'));const r=validateAiReview(ai,rep.findings);console.log('校验结果:',JSON.stringify(r));console.log('发现项覆盖:',ai.prioritized.length,'/',rep.findings.length);})()"
Start-Sleep -Seconds 12

Banner '场景 3 · 增量改版闭环（核心：改前检查→精准改→复检→差异核验）'
Write-Host '> npm run test:t3  （修复 R2 缺值 → 复检消失 → 锁定 U1 保留 → 还原）' -ForegroundColor Yellow
npm run test:t3
Start-Sleep -Seconds 14

Banner '场景 4 · 异常处理与可复现（56 项单元测试）'
Write-Host '> npm test' -ForegroundColor Yellow
npm test
Start-Sleep -Seconds 12

Write-Host ''; Write-Host '############################################################' -ForegroundColor Green
Write-Host '#   演示完成 · 板鉴让 AI 硬件设计有可验证的质量闭环         #' -ForegroundColor Green
Write-Host '#   github.com/Just4Chen/lceda-design-review-agent          #' -ForegroundColor Green
Write-Host '#   #嘉立创EDA AI生态热身赛                                 #' -ForegroundColor Green
Write-Host '############################################################' -ForegroundColor Green
Start-Sleep -Seconds 6
'done' | Set-Content $doneFile