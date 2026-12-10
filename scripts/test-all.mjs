// 在单进程内顺序加载全部测试文件（适配受限沙箱：避免 node --test 的子进程 spawn）。
// 常规环境请使用 `npm test`（node --test tests/）。
import '../tests/cli.test.js';
import '../tests/detect.test.js';
import '../tests/rules.test.js';
import '../tests/report.test.js';
import '../tests/review.test.js';
import '../tests/collect.test.js';
import '../tests/t2-review.test.js';
import '../tests/revise.test.js';