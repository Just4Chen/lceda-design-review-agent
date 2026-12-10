# 第三方组件署名

## easyeda-cli-skill（官方 CLI 探测脚本）

- 来源：https://github.com/easyeda/easyeda-cli-skill （嘉立创官方 easyeda 组织）
- 许可证：Apache-2.0（全文见本目录 `LICENSE`）
- 纳入内容：`scripts/detect-easyeda-cli.{ps1,sh,cmd}`（只读安装探测器）
- 纳入日期：2026-12-10
- 修改说明：未修改脚本内容；本项目的 `src/detect.js` 在其 JSON 输出之上叠加版本门槛判定。
- 用途：赛事要求以官方探测脚本定位客户端；本项目复用其跨平台探测能力，避免重复实现。