# QI Craft 候选版中文 Owner 手工验收卡（Owner UAT Guide）

- **状态：** **`READY FOR OWNER UAT — OWNER UAT: PENDING`**（仅代表技术门禁与独立验收通过，不代表 Owner 已批准或已替换稳定版）
- **生成日期：** 2026-12-19（Asia/Shanghai）
- **候选源码提交（Frozen）：** `ebc2e4904a974cd5c6934ff152625c229c973782`（分支 `qi_craft_implementation_062`）
- **候选镜像（与独立验收完全一致）：** `rp-portfolio:0.6.2-qi-craft-ebc2e49`（`local_image_id`: `sha256:e73570d384c0329ce5145890bd92f05af3acd13d4e8c4c994a6f434fa7e3d8f3`，前端 bundle `assets/index-B1CiWGlq.js`）
- **基线 0.6.2 镜像（未改动源码）：** `rp-portfolio:0.6.2`（提交 `757150829e6ea8255fef57e9d9ec31850dcdc6a7`，`local_image_id`: `sha256:a038103b55c53380c6d62b08694e30f7dcfb3defce4e00306d48f9813e2a65b8`，前端 bundle `assets/index-BluH2sKL.js`）
- **当前活跃数据世代：** `qi-craft-uat-20261219-g2`（锚点 `as_of = 2026-12-19T02:35:00Z` / `2026-12-19 10:35 Asia/Shanghai`；3 个隔离合成项目、8 条受治理流、21 次 Launch `#23805..#23825`）
- **正常流最早自然过期时间：** **`2026-12-20T03:50:00Z`（`2026-12-20 11:50 Asia/Shanghai`）**（`margin-validation-uat` 结束于 `01:50Z` + 24h 周期 + 2h 宽限 = 26h；其余新鲜流在 `12:00–12:10` 之间自然过期）
- **双方业务配置指纹（完全一致）：** `streams.yaml` SHA-256 `2cc50733222bd17e4fa2313d71d9138333715f03ee86ebf64e3d8318f2c4d6fb`

---

## 一、四个已核对入口（请先分别登录一次）

| 用途 | 实际可点击入口 | 说明与隔离状态 |
| --- | --- | --- |
| **1. 候选版独立入口（主对比）** | http://rp-2607.localhost:18080/portfolio-craft/#/ | 隔离候选 `rp-portfolio-candidate`（Helm rev 4），加载 `qi-craft-uat-20261219-g2` |
| **2. 同数据 0.6.2 基线对照入口** | http://rp-baseline-062.localhost:18080/portfolio/#/ | 未改动 `0.6.2` 镜像独立部署（Helm rev 2），先在 http://rp-baseline-062.localhost:18080/ui/#login 用 `superadmin` 或 `nick` 登录；与候选版**完全不同 origin**，`localStorage` 天然不互串，读取同一份 `g2` 8 条流 |
| **3. 真实 ReportPortal 宿主候选入口** | http://rp-2607.localhost:18080/ui/#qi-craft-clearing/plugin/portfolio-craft <br> http://rp-2607.localhost:18080/ui/#qi-craft-clearing/plugin/project-quality-craft | 独立注册的候选 `REMOTE` 插件 `portfolio-overview-craft`（`id=9`），先在 http://rp-2607.localhost:18080/ui/#login 登录；直接嵌在真实 RP `/ui/` 侧栏中 |
| **4. 稳定生产入口（零改动参考）** | http://rp-2607.localhost:18080/portfolio/#/ | 稳定 `rp-portfolio`（Helm rev 67，原 10 条 `clearing/risk/trading` 流）及稳定插件 `portfolio-overview`（`id=8`），全程未动 |

> **登录提示：** 推荐先在 `http://rp-2607.localhost:18080/ui/#login` 与 `http://rp-baseline-062.localhost:18080/ui/#login` 分别用 `superadmin`（或 `nick`，二者均已授权访问 3 个新建合成项目；其中观察型大历史项目 `superadmin_personal` 4,071 次 Launch 仅挂载在 `superadmin` 下）登录，即可无缝打开所有卡片链接。

---

## 二、当前世代（`qi-craft-uat-20261219-g2`）真实对象速查表

| 合成项目 | 测试流 | 基准 Launch → 当前 Launch | 预期状态与核心数字 |
| --- | --- | --- | --- |
| `qi-craft-clearing` | `CCD Regression · SIT` | `#23807` (1,950/2,000, 97.5%) → `#23808` (1,750/2,000, **87.5%**) | **Critical · −10.0 pp** · 250 失败（`205 TI`, `20 PB`, `15 AB`, `10 SI`）；另含排除的 `adhoc #23809` 与 `DEBUG #23810` |
| `qi-craft-clearing` | `NCD Settlement · SIT` | `#23811` (18/20) → `#23812` (`INTERRUPTED`, 12/20 执行) | **中断（未计入）** · `10` 矩阵（`8` 稳定通过 + `2` 回归）+ `2` 中断 + `8` 未观测 = **20**；正式差值禁用 |
| `qi-craft-clearing` | `Margin Validation · UAT` | 无历史基线 → `#23813` (28/30, 93.3%) | **Attention · 无基线 (`—`)** · 不可比较变化，不画成 `0.0 pp` |
| `qi-craft-risk` | `VaR Validation · SIT` | `#23815` (23/25, 92.0%) → `#23816` (23/25, 92.0%) | **Attention · 0.0 pp 持平** · 零线圆点（非未知），仍有 2 条真实失败 |
| `qi-craft-risk` | `FRTB Stress · UAT` | `#23818` (20/25, 80.0%) → `#23819` (23/25, 92.0%) | **Attention · +12.0 pp 恢复** · 3 条恢复 + 2 条持续失败 |
| `qi-craft-connectivity` | `FIX Gateway · UAT` | `#23821` (20/20) → `#23822` (20/20, 100.0%) | **Healthy · 0.0 pp** · 持续健康新鲜 |
| `qi-craft-connectivity` | `Drop Copy Reconciliation · SIT` | `#23823` → `#23824` (20/20, 100%, 38h 前) | **Stale / 逾期（未计入）** · 历史 100% 不应误导为今日正常 |
| `qi-craft-connectivity` | `Order Entry Smoke · Pre-Prod` | 仅 `#23825` (`adhoc`, 10/10) | **无有效运行（未计入）** · 不伪装成 `0%` 或 `100%` |

**组合全局计入汇总（独立对账口径）：** `5 / 8` 条流计入，`3 / 8` 未计入（1 中断 + 1 逾期 + 1 无有效运行），加权通过率 **`1,844 / 2,100 = 87.8%`**。

---

## 三、八张中文手工验收任务卡

### UAT-01 — 经理：今天先处理什么（对应 `S01` / Portfolio A）
- **比较目标：** 区分质量问题与执行/报告缺口，核对计入分母并直达来源。
- **0.6.2 基线入口：** http://rp-baseline-062.localhost:18080/portfolio/#/
- **候选版入口：** http://rp-2607.localhost:18080/portfolio-craft/#/
- **操作步骤：**
  1. 在两个窗口分别打开上述入口（推荐 `1440×900`，`zh-CN`，浅色），核对两版均显示 `5/8` 计入、`87.8%`（`1,844/2,100`）且覆盖全部 3 个合成项目。
  2. 在候选版首屏行动简报中确认：① 首要质量事项为 `CCD Regression SIT`（`87.5%`，`205` 待调查，比例分布条）；② 独立次级执行跟进行为 `NCD Settlement SIT`（中断 `12/20`，明确标为未计入）；③ 右侧覆盖概览给出 `5/8` 计入与 `3` 个未计入原因（`1` 中断、`1` 逾期、`1` 无有效运行），且下方 3 行 Projects 表在首屏可见。
  3. 点击首要行动 CTA 进入 `CCD Regression` 待调查队列（`#23808`，`205` 条 TI），再点击次级执行跟进「查看中断诊断」直达 `NCD Settlement` Compare（`#23811 → #23812`），最后返回 Portfolio。
- **预期结果：** 质量风险、执行中断与逾期/缺报清楚分离；历史 100% 通过的 `Drop Copy` 不会误导为今日健康；站内返回与浏览器 Back 均回到原来源。
- **已知基线差异：** `0.6.2` 顶部纵向堆叠 KPI + 管理关注卡片，在 3 项目 8 流数据下将 Projects 表推至 900px 首屏底缘附近（`y≈918px`），且中断跟进需展开次级列表。

---

### UAT-02 — QA Lead：哪条流发生了变化（对应 `S02`、`S03` / Portfolio B & `BL062-U5`）
- **比较目标：** 用共轴百分点条区分恶化、恢复、零变化与不可比流，并验证局部筛选不改变全局分母。
- **0.6.2 基线入口：** http://rp-baseline-062.localhost:18080/portfolio/#/?view=streams
- **候选版入口：** http://rp-2607.localhost:18080/portfolio-craft/#/?view=streams
- **操作步骤：**
  1. 在首屏不滚动的情况下，查看 8 条流在同一零点（`±20 pp`）上的变化列：`CCD Regression`（`−10.0 pp`，vs `#23807 · 97.5%`）、`FRTB Stress`（`+12.0 pp`，vs `#23818 · 80.0%`）、`VaR Validation`（`0.0 pp` 零线圆点，vs `#23815 · 92.0%`）、`FIX Gateway`（`0.0 pp` 零线圆点）、`Margin Validation`（`—` 无基线斜纹）、`NCD Settlement`（中断）、`Drop Copy`（逾期）、`Order Entry`（无有效运行）。
  2. 点击表格局部筛选 **`未计入 (Not counted)`**（候选版直达：http://rp-2607.localhost:18080/portfolio-craft/#/?coverage=unavailable%2Cno-result%2Coverdue%2Cincomplete&view=streams）。
  3. 确认表格仅保留 3 条未计入流，而顶部紧凑全局汇总条分母仍保持 **`5/8` 计入、`87.8%`** 不变。
  4. 点击 `NCD Settlement` 的中断诊断入口打开 `#23811 → #23812` Compare（直达：http://rp-2607.localhost:18080/portfolio-craft/#/project/qi-craft-clearing/compare?scope=stream%3Ancd-settlement-sit&base=23811&cand=23812）。
- **预期结果：** 共轴零点严格对齐；`0.0 pp` 与无基线/逾期/中断清晰区分；NCD Compare 禁用正式通过率差值，且精确对账 **`10` 矩阵（`8` 稳定 + `2` 回归）+ `2` 中断 + `8` 未观测 = `20`**。
- **已知基线差异：** `0.6.2` 顶部摘要卡片较厚，Streams 表在 900px 视口需要向下滚动才能完整对比。

---

### UAT-03 — Tester：调查完能否接着做下一例（对应 `S04` / `ER-01` & `BL062-U4`）
- **比较目标：** 在真实 205 条 `TI` 长队列的后页中，经过完整运行 Compare 再返回列表，验证页大小、页码、排序、筛选、滚动位置与行焦点完整恢复。
- **0.6.2 基线入口（等价目标）：** http://rp-baseline-062.localhost:18080/portfolio/#/project/qi-craft-clearing/failures?scope=stream%3Accd-regression-sit&anchor=23808&defect=ti001
- **候选版入口：** http://rp-2607.localhost:18080/portfolio-craft/#/project/qi-craft-clearing/failures?scope=stream%3Accd-regression-sit&anchor=23808&defect=ti001
- **操作步骤：**
  1. **路径 A（25 条/页 · 单例回程）：** 在候选版确认筛选为 `待调查 (TI)`（205 条），将排序改为 `名称 (Name)`，页大小选 **`25 / 页`**，翻至 **第 5 页（`101–125 / 205`）**，向下滚动至中间某行（如 `ccd::case-0195` 或第 5 页任意长名称行）点击进入单例证据 → 点击「查看完整对比」进入整批 Compare（`#23807 → #23808`）→ 点击顶部横幅「返回被检查用例」→ 按 **`Esc`** 退回 Failures 列表。
  2. 核对列表是否仍为 **`25 / 页`、第 `5 / 9` 页、`名称` 排序、`TI` 筛选**，且滚动位置与焦点仍停留在刚才打开的那一行。
  3. **路径 B（100 条/页 · 双例回程）：** 将页大小切换为 **`100 / 页`**，翻至 **第 3 页（`201–205 / 205`）**，打开最后几条中的 `Case A`（`#613172`）→ 点击「固定并对比第二个失败」进入双例模式 → 从左侧点击「查看完整对比」→ 点击横幅「返回被检查用例」→ 点击「返回失败列表」。
  4. 核对列表仍为 **`100 / 页`、第 `3 / 3` 页、`TI` 筛选**，滚动与源行焦点完整保留。
- **预期结果：** 两条路径均恢复完整工作位置（自动化已覆盖全部 4 组 `25/100 × single/dual`，实测滚动偏差 `0px`）。
- **已知基线差异：** `0.6.2` 仅有右侧抽屉且无双例模式及「返回被检查用例」横幅，只能以等价目标核对列表抽屉翻页与进入 Compare。

---

### UAT-04 — Developer：这两个失败真的是同一个问题吗（对应 `S05`、`S06` / Project A & Project B）
- **比较目标：** 对比摘要完全相同但原因不同的 **Case A vs Case B**，阅读长名称/长堆栈样本及不可达源码降级，并在 **Case C** 确认“证据不足时保留不确定性”。
- **0.6.2 基线入口（逐例对比等价目标）：** http://rp-baseline-062.localhost:18080/portfolio/#/project/qi-craft-clearing/failures?scope=stream%3Accd-regression-sit&anchor=23808&defect=ti001
- **候选版入口：** http://rp-2607.localhost:18080/portfolio-craft/#/project/qi-craft-clearing/failures?scope=stream%3Accd-regression-sit&anchor=23808&defect=ti001
- **具体样本与操作步骤：**
  1. **打开 Case A（`#613172`）：** 在全局搜索框输入 `case-A`（或 `obligation-current-day`），点击打开 `ccd::reconcile::obligation-current-day-omnibus-hkd`。核对：完整场景名、原生 `testCaseId` + 复制按钮、错误摘要 `AssertionError: Net settlement obligation reconciliation delta exceeded tolerance (0.01 HKD)`、源码位置 `fixtures/synthetic/clearing/ccd_netting_reconcile.feature:142`、日志中清晰算式（`25,000,000 − 10,250,000 − 500,000 = 14,250,000` vs 实测 `14,218,500`，差额 `-31,500.00 HKD`，haircut 费率偏差）、以及 4 次历史（`P → P → P → F`）。
  2. **主动进入双例对比 Case B（`#613173`）：** 清空搜索词保留 `TI` 筛选，点击「固定并对比第二个失败」，在右侧选择 `case-B`（`#613173`，`ccd::reconcile::obligation-prior-day-segregated-hkd`）。核对：顶栏中立提示（明确声明**相同报错摘要不能直接认定同一根因**），右侧源码为 `fixtures/synthetic/clearing/ccd_cutoff_loader.feature:142`，输入为 `batch_prior_day_stale_cutoff.csv`（读取旧截止批次导致实测 `13,890,000`，差额 `-360,000.00 HKD`）。可尝试「交换两侧」与「单独阅读」。
  3. **阅读长证据样本（`#613192`）与不可达源码降级（`#613193`）：** 搜索 `S05-long-sample` 打开 `#613192`（`378` 字符长名称 + `6,147` 字符 / 61 行舍入堆栈），点击「展开完整日志」确认完整可读、可复制且无横向溢出；再搜索 `S05-degrade-sample` 打开 `#613193`，确认 `synthetic-unreachable://clearing/external_settlement_adapter.rb:412` 按降级展示、未伪造可点击外链。
  4. **查看证据不足的 Case C（`#613207`）：** 搜索 `case-C` 打开 `ccd::diagnostics::missing-payload-trace-c`。核对无源码引用、仅有一条缺下游 payload 的精简日志；正确调查结论应为**“当前证据不足，需继续补采日志”**。
- **已知基线差异：** `0.6.2` 仅提供约 520px 右侧抽屉，长日志/基线与历史需纵向长滚，且对比 A/B 需反复切换抽屉凭记忆核对。

---

### UAT-05 — 现有用户：在 ReportPortal 里面继续工作（对应 `ER-02`）
- **比较目标：** 在真实 ReportPortal `/ui/` 宿主侧栏中操作候选版，核验嵌入 bundle、跨项目切换隔离、返回及保留模块。
- **真实 RP 宿主候选入口（必测）：**
  - Portfolio：http://rp-2607.localhost:18080/ui/#qi-craft-clearing/plugin/portfolio-craft
  - Project Quality：http://rp-2607.localhost:18080/ui/#qi-craft-clearing/plugin/project-quality-craft
- **操作步骤：**
  1. 在 RP `/ui/` 左侧导航栏确认稳定入口（`Portfolio` / `Project Quality`）与独立候选入口（`Portfolio (Craft)` / `Project Quality (Craft)`）共存。
  2. 从 `Project Quality (Craft)` 进入 `qi-craft-clearing`，打开 Failures 中 Case A / Case B 双例对比。
  3. 使用 **ReportPortal 顶部/侧栏真实项目选择器** 切换至 `qi-craft-risk`：确认双例 iframe 干净卸载并跳至 `qi-craft-risk`（无 `qi-craft-clearing` 残留证据）；重新点击 `Project Quality (Craft)` 确认进入 `qi-craft-risk`。
  4. 在 iframe 内试用应用内项目切换器、`返回 Portfolio` 链接及浏览器后退，并依次点开 `Compare`、`Stability` 与 `Execution Explorer`（放大镜下拉按钮）确认均正常可用。
- **预期结果：** 嵌入子帧明确加载候选 bundle（`index-B1CiWGlq.js`），切项目不串证、不误跳稳定 `project-quality` 插件；保留模块均可用。
- **已知 RP 5.15.6 宿主边界：** ReportPortal 5.15.6 为 `REMOTE` 插件 iframe 设置 `sandbox="allow-same-origin allow-scripts allow-popups"`（不含 `allow-top-navigation`），因此从应用内切换项目时会干净切换 iframe 内容，但父页地址栏 URL 仍保留当前候选插件路径，这是 RP 宿主固有沙箱机制。

---

### UAT-06 — 视图偏好：控件是否稳定、含义是否明确（对应 `ER-03` / `CQ-T-048`）
- **比较目标：** 验证表格密度（紧凑/舒适）与 Overview `摘要/历史矩阵`、`显示数值` 的真实交互、刷新持久化及恢复默认。
- **0.6.2 基线入口：** http://rp-baseline-062.localhost:18080/portfolio/#/project/qi-craft-clearing/failures?scope=stream%3Accd-regression-sit&anchor=23808
- **候选版入口：** http://rp-2607.localhost:18080/portfolio-craft/#/project/qi-craft-clearing/failures?scope=stream%3Accd-regression-sit&anchor=23808
- **操作步骤：**
  1. 点击工具栏右上角 **`视图 (View)`** 按钮，将表格密度从 `紧凑 (Compact)` 切换为 `舒适 (Comfortable)`，观察表格行高明显拉宽（约 `58px → 88px`）。
  2. 刷新页面（`Cmd+R`），确认保持在 `舒适` 档位；再次打开 `视图` 点击 **`恢复默认 (Reset to defaults)`**，确认恢复为 `紧凑`。
  3. 切换到 **`总览 (Overview)`**（http://rp-2607.localhost:18080/portfolio-craft/#/project/qi-craft-clearing/overview?scope=stream%3Accd-regression-sit），点击分组视图的 **`历史矩阵 (History)`**，再勾选 **`显示数值 (Show numbers)`**，观察热力单元格切换出具体百分比数值，并可流畅切回 `摘要 (Summary)`。
- **提示：** 因基线对照使用独立主机 `rp-baseline-062.localhost`，与 `rp-2607.localhost` 的 `localStorage` 完全隔离，无需手工切换浏览器档案即可公平比较默认值与持久化。

---

### UAT-07 — 可选：规模与等待体验（对应 `S08` / `ER-04`）
- **比较目标：** 体验 2,000 用例大运行与真实 4,071 次 Launch 的观察型（observed-only）历史项目，核查窗口边界披露与等待中可退出性。
- **2,000 用例入口：**
  - 基线：http://rp-baseline-062.localhost:18080/portfolio/#/project/qi-craft-clearing/failures?scope=stream%3Accd-regression-sit&anchor=23808
  - 候选：http://rp-2607.localhost:18080/portfolio-craft/#/project/qi-craft-clearing/failures?scope=stream%3Accd-regression-sit&anchor=23808
- **4,071 次 Launch 真实观察型项目入口（需 `superadmin` 账号）：**
  - 基线：http://rp-baseline-062.localhost:18080/portfolio/#/project/superadmin_personal/overview
  - 候选：http://rp-2607.localhost:18080/portfolio-craft/#/project/superadmin_personal/overview
- **操作步骤：**
  1. 打开 `ccd-regression-sit` (`#23808`) 并快速点击几条失败或在证据加载中按 `Esc` 退出，确认界面随时可退出且无旧响应覆盖新标题。
  2. 打开 `superadmin_personal`，核对顶部 Scope 明确标注 **`All observed runs (400 / 4,071)`** 及边界扫描截断说明（实测扫描最新 4 页 = 400 条，不虚构扫描了全部 4,071 条），并可正常切窗口/进入具体失败 Launch 深查。

---

### UAT-08 — 可选：管理边界状态（对应 `S07` / 无需切换配置）
以下 3 个状态均直接复用当前活跃的 `qi-craft-uat-20261219-g2` 世代，通过既有全局范围筛选即可在线查看，点击清空范围或返回 `#/` 即回到主混合视图：

| 边界状态 | 候选版直达入口 | 预期观察 |
| --- | --- | --- |
| **全正常（All-Healthy）** | http://rp-2607.localhost:18080/portfolio-craft/#/?team=Connectivity&env=UAT | 仅含 `FIX Gateway UAT`（`1/1` 计入、`100.0%`、`20/20`），显示绿色平稳简报、无虚假紧迫事项 |
| **零计入（Zero-Counted）** | http://rp-2607.localhost:18080/portfolio-craft/#/?env=Pre-Prod <br> 或 http://rp-2607.localhost:18080/portfolio-craft/#/?team=Connectivity&env=SIT | `0/1` 计入，通过率显示 `—`（绝不显示 `0%` 或 `100%`），明确给出缺报/逾期原因及查看未计入入口 |
| **同级风险（Tied-Priority）** | http://rp-2607.localhost:18080/portfolio-craft/#/?q=Validation | `qi-craft-clearing`（`Margin Validation`，2 失败）与 `qi-craft-risk`（`VaR Validation`，2 失败，`0.0 pp`）同级平铺展示（`共有 2 个同级优先级项目`），不强行只推唯一赢家 |

---

## 四、数据过期后的一键刷新命令（已实测通过）

当正常流超过 **`2026-12-20 11:50 Asia/Shanghai`** 自然变为逾期时，在仓库 worktree 根目录执行以下已验证命令即可生成全新世代、自动独立核验原始 RP API，并同步切换候选版与 0.6.2 对照版（绝不触碰稳定 `/portfolio/`）：

```bash
# 1. 加载本地凭据（不入库）
set -a && source ~/.rp2607-closeout.env && set +a

# 2. （可选）无写入预览新世代计划
python3 seeder/qi_craft_scenario.py preview --as-of now

# 3. 一键生成新世代 + 独立原始 API 核验 + 原子切换候选与 0.6.2 对照 ConfigMap
python3 seeder/qi_craft_scenario.py refresh --apply-k8s
```

> 若核验失败，脚本会立即中止且不改动任何 K8s ConfigMap，原有世代保持可用。刷新成功后终端会直接输出新世代名称、最新有效截止时间与更新后的 manifest 路径。

---

## 五、Owner 简短验收反馈记录模板（5 项）

- [ ] 1. 信息是否更清楚，计入与未计入范围是否可解释：
- [ ] 2. 证据（单例/双例/长日志/来源）是否更容易阅读和核对：
- [ ] 3. 调查、Compare 回程、列表恢复与 RP 宿主切项目是否连续可信：
- [ ] 4. 加载等待与视图偏好控件位置是否可以接受：
- [ ] 5. 最终决定：`[ ] 接受候选进入下一步` / `[ ] 需要小修` / `[ ] 暂不接受`（附具体样本 ID）：

**当前状态：`Owner UAT: PENDING`**
