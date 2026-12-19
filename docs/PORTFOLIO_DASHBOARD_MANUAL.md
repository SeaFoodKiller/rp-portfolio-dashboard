# ReportPortal Portfolio Dashboard 配置与使用说明书

> 适用版本：**Quality Intelligence Suite V1.2（应用 `v0.6.3` · Helm Chart `0.3.3` · REMOTE 插件 `0.6.3` · 跨 Launch 执行检索在默认 Chart 中关闭；即时回滚基线 `v0.6.2`）** · 适配 **ReportPortal `26.0.7`（`service-api` / `service-ui 5.15.6`）** · 架构模式：**Option B 同源只读独立服务 + ReportPortal `REMOTE` 侧边栏双入口（Portfolio + Project Quality）**
>
> 最新权威发版、Owner UAT 批准记录、冻结运行包络、已知限制与离线部署清单请以根目录 [CURRENT_RELEASE.md](../CURRENT_RELEASE.md)、[RELEASE_MANIFEST.json](../RELEASE_MANIFEST.json)、[OWNER_RELEASE_DECISION_063.md](evidence/qi-craft-closeout-20261219/OWNER_RELEASE_DECISION_063.md) 与 [ANCHOR_FILTER_RUNBOOK.md](../output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md) 为准。

---

## 目录

1. [产品定位与系统架构](#1-产品定位与系统架构)
2. [使用说明书（面向部门经理 / QA / 项目经理）](#2-使用说明书面向部门经理--qa--项目经理)
3. [CI 接入与数据契约规范（面向自动化 / CI 工程师）](#3-ci-接入与数据契约规范面向自动化--ci-工程师)
4. [服务配置、部署与插件运维手册（面向平台 / DevOps 工程师）](#4-服务配置部署与插件运维手册面向平台--devops-工程师)
5. [权限隔离与安全设计说明](#5-权限隔离与安全设计说明)
6. [常见问题与故障排查（FAQ）](#6-常见问题与故障排查faq)

---

## 1. 产品定位与系统架构

### 1.1 解决什么问题
原生 ReportPortal 聚焦于**单个项目、单次 Launch、单条用例日志**的研发排障，不提供跨项目、按报告流聚合的部门级管理视角。**Portfolio Dashboard** 在不修改 ReportPortal 任何核心代码、数据库与上报链路的前提下，为高级经理与 QA 负责人提供：
- **10 秒掌握全局健康**：跨项目聚合测试质量、执行可靠性与报告可信度。
- **精准管理动作排序**：自动识别最需管理层介入的项目与具体行动建议。
- **直达原生证据**：每一项指标均可一键钻取到 ReportPortal 原生 Launch 与失败用例日志，不重复造第二套测试平台。

### 1.2 系统拓扑（Option B + `REMOTE` 侧边栏薄入口）

```text
浏览器（已登录 ReportPortal 同源会话）
  ├── /ui/          ──▶ ReportPortal 原生 UI（左侧栏 #1 挂接 REMOTE 插件 "Portfolio"）
  │                       └── 同源 iframe 加载 /portfolio/?embed=rp
  ├── /portfolio/   ──▶ Portfolio 独立服务（React 前端 + 只读 BFF，独立命名空间 rp-portfolio）
  │                       ├── /portfolio/api/overview      （只读聚合 API，透传用户 Bearer Token）
  │                       ├── /portfolio/rp-plugin-manifest.json（RP REMOTE 插件清单）
  │                       └── /portfolio/healthz           （健康探针）
  │                              │ 集群内网 GET-only（无写入、无 DB 直连）
  └── /api/         ◀────────────┘ ReportPortal service-api:8585（/api/info, /api/users, /api/v1/{project}/launch）
```

---

## 2. 使用说明书（面向部门经理 / QA / 项目经理）

### 2.1 进入方式

支持两种无断点入口，均直接复用 ReportPortal 本人登录态，无需额外账号密码：

1. **方式一：从 ReportPortal 内部一键进入（推荐日常使用）**
   - 正常登录 ReportPortal（例如 `http://rp-2607.localhost:18080/ui/`）。
   - 在任意项目页面，点击**左侧导航栏最顶部第 1 个柱状图图标（Portfolio）**，即可直接在当前窗口打开部门总览。
   - 如需更宽视野，点击总览右上角 **全屏视图 / Full view ↗**，会在新标签页以独立全屏模式打开并保留当前已选面板或筛选条件。
2. **方式二：从企业门户 / 浏览器书签直达**
   - 门户链接配置为：`http://<rp-host>/portfolio/?entry=portal`（可附带默认落点项目如 `&project=clearing`）。
   - **已登录状态**：直接秒开独立全屏大盘。
   - **未登录状态**：自动跳转到 ReportPortal 官方登录页 `/ui/#login`；输入账号密码登录成功后，ReportPortal 会**自动回跳到 Portfolio 页面**，无需手动再次输入网址。
   - 若直接打开 `http://<rp-host>/portfolio/` 且未登录，页面会显示清晰的 **“登录 ReportPortal”** 引导卡片，不会静默回退到虚假演示数据。

### 2.2 顶部高管摘要与风险分层（Portfolio A）

进入总览后，顶部行动优先的高管简报严格区分**质量风险**与**执行/报告缺口**两类完全不同的信号，并以统一五桶合格符号和有界分布条展示：

| 栏目 | 展示内容 | 管理解读要点 |
| :--- | :--- | :--- |
| **项目健康（Project Health）** | `X / N` 个项目需管理层处理（或处于报告待跟进 / 状态良好） | 按每个项目下**最紧急的报告流**归类，点击数字可直接过滤下方列表。 |
| **测试质量（Test Quality）** | 聚合用例通过率（如 `89.4%`）、覆盖口径（`已计入 7/10 条适用报告流 · 160 个用例`）、同口径变化（`▼ −5.6 pp`） | **仅统计现时且完整的合格运行**；逾期（Stale）、中断（Interrupted）、无合格运行绝不混入分母。失败用例≠已确认产品缺陷，须结合缺陷分流判断。 |
| **执行可靠性（Execution Reliability）** | 最新运行中发生执行异常的数量（如 `1 中断 · 1 运行中`） | 单独暴露 `INTERRUPTED` 中断、前置/钩子异常、0 用例空运行等环境/框架问题，避免把基建故障误判为业务质量下降。 |
| **报告可信度（Reporting Confidence）** | `7/10` 条报告流现时且完整，及未计入明细（`无合格运行`、`逾期`、`未完成运行`、`数据源不可用`） | 告诉管理层“当前的 89.4% 有多大比例的证据支撑”，杜绝用过期绿灯掩盖真实盲区。 |

> 提示：点击摘要卡片右下角 **显示明细（Show breakdown）** 可展开各状态精确计数；点击任意带下划线的指标（如 `4 streams with failed test cases`、`1 interrupted`、`1 overdue`）均可直接联动筛选下方大盘，并自动写入 URL（刷新浏览器或复制链接发给同事后筛选条件保持不变）。

### 2.3 管理关注（Management Attention）与侧滑详情（ProjectPanel）

- **管理关注列表**：按风险紧急度自动排序（`Critical` > `Attention` > `Reporting follow-up`），每行一眼可见：**项目与负责团队**、**主要风险维度（测试质量 / 执行 / 报告）**、**量化影响（失败数与涨跌幅）**、**明确建议动作**（如“排查 2 个未调查失败”）以及**附加风险提示**（如 `+2 more`）。
- **侧滑项目面板（`ProjectPanel`）**：
  - 点击任意项目行（支持键盘 `Enter` / `Space`），右侧滑出 `ProjectPanel`，桌面宽屏下左侧组合列表仍保持可见；按 `Esc` 或点击关闭自动将焦点还原至原触发行。
  - 面板内按 **测试质量 / 执行 / 报告** 清晰拆解该项目全部问题，列出每条报告流的**最新有效运行**、**上次可比运行**、**变化幅度**与**时效进度条**。
  - 点击黑色主按钮（如 **在 ReportPortal 中打开运行 #4121 ↗**），在新标签页直达 ReportPortal 原生 Launch 页面查看具体用例和错误堆栈。

### 2.4 组合筛选、视图切换（Portfolio B）与多语言

- **双视图切换**：可在 **项目（Projects）** 视图与 **报告流（Streams / Portfolio B）** 视图间切换。Streams 视图提供紧凑水平摘要条、共享零轴的百分点变化柱（区分不可比纹理）以及仅作用于表格的 **未计入（Not counted）** 筛选（不篡改顶部全局计入分母）。
- **项目级单用例与双用例调查（Project A / B）**：进入 **Project Quality Intelligence**（`/portfolio/?app=project` 或侧边栏 **Project Quality**）后，点击失败列表中的任意用例进入全宽单用例证据优先工作区（支持跨页 `J`/`K` 导航、`Esc` 焦点/滚动恢复与事件时刻本地时间/UTC 提示）；需要对比两条失败证据时，可由用户主动点击进入**双用例并排对比（Project B）**，展示中立词法差异横幅并隔离单侧错误重试。从单/双用例工作区跳入 **Full Compare** 后返回失败列表时，自动恢复原每页条数、页码、筛选、排序、来源行焦点与滚动位置；表格密度（`Compact`/`Comfortable`）与 Overview 显示偏好支持持久化与重置。
- **多维筛选**：支持全文搜索（按 `/` 快速聚焦搜索框），以及按 **团队、项目、环境、报告流、时效、状态（需管理层处理 / 报告待跟进 / 状态良好）** 组合过滤与排序。
- **顶栏工具**：
  - **Live / 实时 / 實時** 绿色徽标与快照采集时间（悬停查看精确采集时刻与 ReportPortal 版本号）。
  - **语言切换**：支持 `English`、`简体中文`、`繁體中文（香港）` 三语实时切换，所有数字、百分比、百分点（`pp`）、相对时间与建议文案均本地化格式化。
  - **刷新按钮（↻）**：触发 `GET /portfolio/api/overview?refresh=1`，强制向 ReportPortal 重新拉取最新快照。
  - **浅色 / 深色主题切换**。

### 2.5 报告流详情页（Stream Detail）

点击 `ProjectPanel` 中的 **打开报告流详情** 或在报告流视图中点击某条流，进入详情页（URL 形如 `#/p/{project}/{streamId}`）：
- **原因解释卡（Why）**：用自然语言明确说明为何被判为 `Critical / Attention / Stale / Healthy`（例如低于 90% 阈值、较上次下降超 2.0 pp、尚有未调查失败等），并显示预期运行频率、宽限期与下次截止时间。
- **双卡对比**：并排展示 **最新有效运行** 与 **上次可比运行** 的精确通过率（两位小数）、`Passed / Failed / Skipped / Total`、耗时、数字 Launch 链接与同口径变化。
- **合格运行历史趋势图**：展示跨多日的完整走势与红色临界阈值虚线；开启 **显示已排除的运行（Show excluded launches）** 开关，可透明核查被规则过滤掉的 `adhoc` / `debug` 运行（虚线空心点）及其排除原因，防止漏看或误解。
- **最新运行缺陷分流（Failure Triage）**：直观展示 `To investigate`、`Product bug`、`Automation bug`、`System issue`、`No defect` 五类占比，明确提示**仅 `Product bug` 代表已确认产品缺陷**，并提供一键链接跳转 ReportPortal 处理未调查失败。

### 2.6 特殊运行与异常态说明

| 场景 | 页面表现 |
| :--- | :--- |
| **有新测试正在执行（`IN_PROGRESS`）** | 报告流旁显示蓝色脉冲 **Running** 标记，**不会覆盖**已完成的有效结果与通过率；待运行结束后点击刷新自动晋升为最新结果。 |
| **ReportPortal 某项目接口 5xx / 超时** | 仅故障项目标记为 **Source unavailable（数据源不可用）**，**不影响其他健康项目展示**；若有历史快照，明确加注“历史快照时间”标签，**不计入当前通过率**，且执行可靠性诚实标注为 **Unknown（未知）**。 |
| **当前用户无任何已配置项目的权限** | 展示清晰的 **“您的可见范围内暂无项目”** 空状态页，严格遵循本人 ReportPortal 权限，不暴露其他项目名称。 |
| **登录会话过期（HTTP 401）** | 立即清空页面上之前缓存的数据，并切回登录引导页，避免敏感数据残留。 |

### 2.7 跨 Launch 用例执行检索（Find Test Executions MVP — 默认关闭、按项目白名单开启）

在 **Project Quality Intelligence** 顶部工具栏中，当目标项目已显式开启 `search.enabled=true` 且纳入 `search.allowedProjects` 白名单时，将出现 **Find Test Executions（检索执行记录）** 入口（未开启时前端零额外加载，API 返回 `404 search_feature_disabled`）。该能力基于 ReportPortal Community REST API 构建，定位为轻量级、有界执行排查工具（非 Premium Test Executions 全量替代）：

- **适用场景**：跨最近多次 Launch 按场景名 / 精确 `testCaseId` / Launch 级属性（`lattr`）与 Case 级属性（`iattr`）发现并排查失败记录；在分栏检查器中按精确物理身份 `(project, launchId, itemId)` 连续调查多条执行记录（含最新 20 条有界日志预览与原生 ReportPortal 直达链接）；同时支持独立仪器 Launch 与密集共享 System Test Launch（`1,440–2,000` 用例/Launch）下的低并发日常排查。
- **冻结运行边界**：单副本 BFF、全局昂贵查询并发 `1`（`queueMax=0`）、Strategy A+ 最多覆盖 `50` 次 Launch 且累计估算用例数上限 `8,000`（单次 Launch 若本身超过 `8,000` 例外仍保留最新 `1` 次 Launch，后续更旧 Launch 自动裁剪并标注 `estimated_item_budget_exceeded`）、无锚点过滤器时自动回退至 Path D（最多 `18` 次 Launch）、最大查询时间窗口 `90` 天、请求截止时间 `12 s`（多页重填触发预算或时间上限时诚实返回 `200 partial_coverage` 与续页游标 `nextCursor`）。
- **低并发定位说明**：该初版以**低并发交互使用**为验收场景；在 3 名用户同时高频查询（`10–15 s` 间隔）下实测 `429 search_busy` 拒绝率为 `11.11%`（高于原 `< 5%` 多用户阈值，不视为满足通用多用户高并发验收，用户可按提示倒计时重试）。详细限制与调优请见 [CURRENT_RELEASE.md](../CURRENT_RELEASE.md) 与 [ANCHOR_FILTER_RUNBOOK.md](../output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md)。

---

## 3. CI 接入与数据契约规范（面向自动化 / CI 工程师）

Portfolio 通过 Launch 级属性识别“哪次运行属于哪条正式报告流”，**无需修改任何测试用例代码，也不用改动 ReportPortal 后端**。

### 3.1 Launch 级属性规范（`pf.*`）

| 属性 Key | 必填 | 示例值 | 用途与规则 |
| :--- | :---: | :--- | :--- |
| `pf.stream` | **是** | `ccd-regression` | 报告流标识，须与 `streams.yaml` 中 `match.pf.stream` 完全一致。 |
| `pf.env` | **是** | `sit` / `uat` / `preprod` | 环境标识，须与 `match.pf.env` 完全一致。 |
| `pf.run_type` | **是** | `regression` / `smoke` | 运行类型，**必须命中白名单 `allowedRunTypes`** 才算合格；设为 `adhoc` / `debug` / `rerun`、缺失、未知或存在多个冲突值均自动排除。 |
| `pf.scope` | 建议 | `full` / `core` | 同口径对比分组键（由 `scopeKey` 指定）。仅当两次运行 `pf.scope` 一致且用例总数偏差在 `scopeTolerance`（默认 ±10%）以内时，才计算正常可信度的涨跌幅。 |
| `pf.business_date` | 可选 | `2026-11-26` | 业务日期（`YYYY-MM-DD`），用于跨零点批处理准确归属营业日。 |
| `pf.cycle` | 可选 | `CCD-EOD` / `NCD-EOD` | 业务批次/周期标识，展示在运行元信息中。 |

> **重要约束**：
> - 属性 Key/Value 中**不可包含英文逗号 `,`**（逗号是 `RP_ATTRIBUTES` 分隔符与 ReportPortal 复合属性查询分隔符）。
> - 同一 Launch 上不要重复设置同一个 `pf.*` Key 的不同值——出现冲突值将直接被判为不合格。
> - Launch 名称保持自由格式（如带时间戳、Git SHA 或构建号），系统不依赖 Launch 名称做匹配。

### 3.2 Ruby Cucumber SDK 2.0.2 接入示例

在 CI 流水线中组装完整 `RP_ATTRIBUTES`（注意在 SDK 2.0.2 中，环境变量 `RP_ATTRIBUTES` 会覆盖 YAML 中的整个 `launch_attributes` 列表，请把业务已有属性一起拼入）：

```bash
# 正式回归流水线（将计入 Portfolio 大盘）
export RP_ENDPOINT="http://rp-2607.localhost:18080"
export RP_PROJECT="clearing"
export RP_API_KEY="<由 CI Secret 注入>"
export RP_LAUNCH_MODE="DEFAULT"
export RP_ATTRIBUTES="pf.stream:ccd-regression,pf.env:sit,pf.run_type:regression,pf.scope:full,pf.business_date:2026-11-26,pf.cycle:CCD-EOD"

bundle exec cucumber
```

开发者本地调试或临时验证运行（**绝不污染正式大盘**，二选一即可，推荐方式 1）：

```bash
# 方式 1（推荐）：使用 ReportPortal 原生 DEBUG 模式
export RP_LAUNCH_MODE="DEBUG"
export RP_ATTRIBUTES="pf.stream:ccd-regression,pf.env:sit,pf.run_type:debug"

# 方式 2：DEFAULT 模式下显式标记 adhoc（仍可在详情页勾选“显示已排除运行”查看）
export RP_LAUNCH_MODE="DEFAULT"
export RP_ATTRIBUTES="pf.stream:ccd-regression,pf.env:sit,pf.run_type:adhoc,pf.scope:full"
```

### 3.3 合格判定与核心计算规则（遵循 `05_DATA_CONTRACT_AND_LATEST_RULES.md`）

1. **只看 Launch 级最终统计**：SDK 2.0.x 每个 Cucumber Scenario 为一条 `has_stats: true` 的 `STEP`，重试场景在 Launch 级按最终结果计 1 次，避免嵌套步骤虚增总数。
2. **合格条件（正白名单）**：同时满足 `project` 匹配 + `match` 中所有属性精确匹配 + `mode == DEFAULT` + `pf.run_type` 在 `allowedRunTypes` 内 + 无冲突保留属性 + 状态为已完成（非 `IN_PROGRESS`）。
3. **时间排序**：严格按 `endTime DESC` → `startTime DESC` → `id DESC` 排序（解决晚启动先结束与同秒结束冲突）。
4. **健康等级判定**：
   - `Critical`：最新合格运行为 `INTERRUPTED`、用例总数为 `0`、或通过率低于 `criticalPassRate`（默认 `< 90.0%`）。
   - `Attention`：通过率 `≥ 90.0%` 但存在失败用例，或较上次同口径运行下降达到/超过 `attentionDropPp`（默认 `≥ 2.0 pp`）。
   - `Stale`：距最新合格运行结束时间已超过 `cadenceMinutes + graceMinutes`（默认 `24h + 2h`）。
   - `Unknown`：扫描完成但无合格运行（`NoResult`）、扫描触达边界无法证明最新/基线（`ScanIncomplete`）、或上游接口不可用（`Unavailable`）。
   - `Healthy`：现时、完整、通过且无显著下跌。

---

## 4. 服务配置、部署与插件运维手册（面向平台 / DevOps 工程师）

### 4.1 报告流配置 `streams.yaml` 字段参考

BFF 启动时由 [bff/src/config.ts](../bff/src/config.ts) 严格校验，任何非法配置或占位符都会导致启动失败（fail-fast）：

```yaml
department: Post-Trade & Risk Technology   # 必填：大盘顶部显示的部门名称
streams:
  - id: ccd-regression-sit                 # 必填：项目内唯一 ID（与 project 组合不可重复）
    project: clearing                      # 必填：ReportPortal 精确项目键（仅限 [a-zA-Z0-9_.-]）
    team: Clearing                         # 必填：归属团队名（用于分组、筛选和建议动作）
    name: CCD regression                   # 必填：报告流展示名称
    environment: SIT                       # 必填：环境标签（如 SIT / UAT / Staging / Pre-Prod）
    description: Continuous clearing cycle # 可选：流说明，显示在详情页标题下
    match:                                 # 必填：至少包含 pf.stream 与 pf.env，值中不可含逗号
      pf.stream: ccd-regression
      pf.env: sit
    allowedRunTypes:                       # 必填且非空：允许计入大盘的 pf.run_type 正白名单
      - regression
    excludeRunTypes:                       # 可选：默认 [debug, adhoc, rerun]
      - debug
      - adhoc
      - rerun
    scopeKey: pf.scope                     # 可选：同口径属性名，默认 pf.scope
    cadenceMinutes: 1440                   # 可选：预期运行周期（分钟），默认 1440（24小时）
    graceMinutes: 120                      # 可选：宽限时间（分钟），默认 120（2小时）
    criticalPassRate: 0.90                 # 可选：严重阈值（0~1），默认 0.90（90%）
    attentionDropPp: 2.0                   # 可选：跌幅关注阈值（百分点），默认 2.0 pp
    scopeTolerance: 0.10                   # 可选：同口径用例总数容差（0~1），默认 0.10（±10%）
```

可参考仓库中现成的多项目样例：[deploy/helm/rp-portfolio/values.executive.yaml](../deploy/helm/rp-portfolio/values.executive.yaml)。

### 4.2 Helm Values 与 BFF 环境变量对照

Chart 路径：[deploy/helm/rp-portfolio/](../deploy/helm/rp-portfolio/Chart.yaml)（仅创建独立 `ConfigMap`、`Service`、`Deployment`、`Ingress` 4 个资源，不触碰 ReportPortal 原有资源）：

| Helm Value | 容器环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `image.repository` / `tag` | — | `rp-portfolio` / `0.6.3` | 独立容器镜像（含 React 静态资源 + Node 22 BFF）；生产/离线环境请替换为私有镜像仓库 |
| `ingress.className` | — | `traefik` | 须与 ReportPortal 所在 Ingress Controller 一致 |
| `ingress.host` | — | `rp-2607.localhost` | 须与 ReportPortal UI **完全同源（同域名、同端口、同协议）** |
| `ingress.path` | `PORTFOLIO_BASE_PATH` | `/portfolio` | Prefix 路径前缀；服务自动处理 `/portfolio` → `302 /portfolio/` |
| `upstream.url` | `RP_UPSTREAM_URL` | `http://reportportal-api.reportportal.svc.cluster.local:8585` | 固定上游 ReportPortal API 集群内网地址 |
| `upstream.apiBasePath` | `RP_API_BASE_PATH` | `/api` | 上游 API 上下文路径（对应 RP `SERVER_SERVLET_CONTEXT_PATH`） |
| `upstream.publicUiUrl` | `RP_PUBLIC_UI_URL` | `http://rp-2607.localhost:18080/ui/` | 对外可访问的同源 RP UI 基地址，用于拼装原生 Launch 链接与插件清单 |
| `upstream.timeoutMs` | `RP_TIMEOUT_MS` | `8000` | 单次上游 HTTP GET 超时（毫秒） |
| `bff.cacheTtlMs` | `CACHE_TTL_MS` | `0` | 进程内按鉴权上下文隔离的快照缓存 TTL（毫秒）；`0` 为禁用缓存每次实查 |
| `bff.scanPageSize` | `SCAN_PAGE_SIZE` | `100`（最大 `300`） | 单页拉取 Launch 数量 |
| `bff.scanMaxPages` | `SCAN_MAX_PAGES` | `10` | 单条流单次最大翻页上限 |
| `bff.scanMaxMs` | `SCAN_MAX_MS` | `12000` | 单条流扫描总时间预算（毫秒） |
| `bff.adminSeeAllProjects` | `ADMIN_SEE_ALL_PROJECTS` | `false` | `false` 表示管理员也按 `assignedProjects` 显式交集展示；`true` 则管理员可见全部已配置项目 |
| `search.enabled` / `allowedProjects` | `ENABLE_CROSS_LAUNCH_SEARCH` / `SEARCH_ALLOWED_PROJECTS` | `false` / `""` | **默认关闭且空列表 fail-closed**；启用前须确保 `reportportal-api >= 2 CPU / 2 GiB` 且 `reportportal-postgresql >= 2 CPU / 1 GiB`（建议 `2 GiB`），单副本 `Recreate` |
| `search.maxLaunches` / `maxEstimatedItems` | `SEARCH_MAX_LAUNCHES` / `SEARCH_MAX_ESTIMATED_ITEMS` | `50` / `8000` | 冻结运行包络双预算（Path D 回退上限 `18`；中止排空等待 `abortDrainHoldHeavyMs: 8000`；终止宽限 `40s` + `preStop: sleep 5`） |
| `search.expectedAnchorProjects` | `SEARCH_EXPECTED_ANCHOR_PROJECTS` | `""` | 声明已配置 `qi-all-default-launches` 锚点过滤器的项目，重启后仍可准确区分 `409 deleted` 与未配置 |

> **严禁在 `values.yaml` 或 ConfigMap 中填写任何 `RP_API_KEY`、密码或 Token。**

### 4.3 构建、部署、更新配置与回滚命令

```bash
# 1. 构建镜像（仓库根目录执行；离线/私有镜像仓库可通过 --build-arg NODE_IMAGE=... 覆盖基础镜像）
git checkout v0.6.3
docker build -f deploy/Dockerfile -t rp-portfolio:0.6.3 .

# 2. 本地 kind 集群导入镜像（若无私有仓库）
docker save rp-portfolio:0.6.3 \
  | docker exec -i rp2607-control-plane ctr -n k8s.io images import -

# 3. 校验并安装 / 升级独立 Helm Release（默认 Chart 关闭跨 Launch 检索；现有环境保留配置可用 --reuse-values --set-string image.tag=0.6.3）
export KUBECONFIG="$HOME/.kube/rp2607.config"
helm lint deploy/helm/rp-portfolio -f deploy/helm/rp-portfolio/values.executive.yaml
helm upgrade --install rp-portfolio deploy/helm/rp-portfolio \
  --namespace rp-portfolio \
  --create-namespace \
  -f deploy/helm/rp-portfolio/values.executive.yaml \
  --history-max 20 \
  --wait --timeout 3m

# 4. 验证部署健康
kubectl -n rp-portfolio get deploy,svc,ingress,pods
curl -sS http://rp-2607.localhost:18080/portfolio/healthz   # 期望 {"status":"ok"}

# 5. 紧急关闭跨 Launch 检索（<30s 生效、零 504）或即时回滚至保留的 v0.6.2 基线
helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio --reuse-values --set search.enabled=false --wait
# 本地 rp-2607 保留了 Rev 67（0.6.2）与镜像 rp-portfolio:0.6.2，可直接即时回滚：
helm rollback rp-portfolio 67 -n rp-portfolio --wait --timeout 120s
# 若旧修订已被清理，可从 v0.6.2 标签部署 Chart 0.3.2 与镜像 rp-portfolio:0.6.2：
mkdir -p /tmp/rp-v062 && git archive v0.6.2 deploy/helm/rp-portfolio | tar -x -C /tmp/rp-v062
helm upgrade rp-portfolio /tmp/rp-v062/deploy/helm/rp-portfolio -n rp-portfolio --reuse-values --set-string image.tag=0.6.2 --wait
```

### 4.4 注册与卸载 ReportPortal 左侧栏 `REMOTE` 插件

- **获取清单**：优先从已部署环境动态下载 `GET http://<rp-host>/portfolio/rp-plugin-manifest.json`（自动匹配当前域名端口且版本为 `0.6.3`），或修改仓库模板 [deploy/rp-plugin/portfolio-remote-manifest.json](../deploy/rp-plugin/portfolio-remote-manifest.json) 中的 `baseUrl`。
- **注册方式 A（Admin UI）**：用 ReportPortal `ADMINISTRATOR` 账号登录 → 左下角 **Administrate → Plugins → Upload** → 选择清单 JSON 文件上传，立即生效（同时注册 **Portfolio** 与 **Project Quality** 两个侧边栏入口）。
- **注册方式 B（API）**：
  ```bash
  curl -sS -X POST "http://<rp-host>/api/v1/plugin" \
    -H "Authorization: Bearer <RP_ADMIN_TOKEN>" \
    -F "file=@deploy/rp-plugin/portfolio-remote-manifest.json;type=application/json"
  ```
- **卸载插件**：在 ReportPortal **Administrate → Plugins** 找到 `Quality Intelligence`（`id: portfolio-overview`）卸载（或 `DELETE /api/v1/plugin/{id}`），不影响独立访问 `/portfolio/`。

### 4.5 可选：离线/测试环境一键构造演示数据

仓库内置两个基于 Ruby SDK `2.0.2` 的安全造数脚本（默认 dry-run，绝不回显或保存密钥）：
- 单流冒烟造数器：[seeder/seed_pilot_stream.rb](../seeder/seed_pilot_stream.rb)
- 多项目多流高管大盘造数器：[seeder/seed_executive_demo.rb](../seeder/seed_executive_demo.rb)

```bash
export RP_ENDPOINT="http://rp-2607.localhost:18080"
# export RP_API_KEY="<仅进程内注入>"

# 先 dry-run 预览计划（零写入）
/opt/homebrew/opt/ruby/bin/ruby seeder/seed_executive_demo.rb --projects=clearing,risk,trading

# 确认授权项目后执行写入
/opt/homebrew/opt/ruby/bin/ruby seeder/seed_executive_demo.rb \
  --execute --allow-projects=clearing,risk,trading --projects=clearing,risk,trading
```

> **合成业务场景造数器说明（`seeder/qi_craft_scenario.py`，可选测试/演示用途）：**
> - `docs/evidence/qi-craft-closeout-20261219/` 中记录的 `qi-craft-uat-20261219-g2` Launch ID、过期时间及临时 `/portfolio-craft/` 链接属于历史 UAT 记录，不用于正式 `/portfolio/` 配置。
> - **Owner 接受的运维边界（未做自动化恢复改造）：**
>   1. 临时双环境刷新辅助选项（`refresh --apply-k8s`）为顺序更新临时隔离环境 ConfigMap 的非原子操作，不会触碰正式 `/portfolio/`。
>   2. 若造数过程在中途意外中断，不提供自动中断续跑恢复；请由 Owner 在 ReportPortal 中手动删除残留的不完整合成 Launch 后重新执行造数命令。

---

## 5. 权限隔离与安全设计说明

| 控制项 | 实现机制 |
| :--- | :--- |
| **零特权只读转发** | BFF 仅开放 `GET`/`HEAD`（POST/PUT/DELETE 一律返回 `405`），对上游只发 `GET` 请求，固定上游源地址，禁用 3xx 重定向防止凭据外泄。 |
| **逐请求实名鉴权** | 每次调用 `/portfolio/api/overview` 均将当前用户的 Bearer Token 发往 ReportPortal `GET /api/users` 实时校验身份与 `assignedProjects`，不缓存原始 Token。 |
| **最小可见范围与防越权** | 只查询并返回 `assignedProjects ∩ streams.yaml` 交集内的项目；上游返回 `403` 时立即丢弃缓存、绝不回退旧数据；不透传上游原始 `403`/`404` 避免项目存在性探测。 |
| **防缓存泄露** | 所有 `/portfolio/api/*` 响应强制附带 `Cache-Control: private, no-store`、`Vary: Authorization`、`X-Frame-Options: DENY`。 |
| **防点击劫持与 XSS** | UI HTML 响应强制附带 `X-Frame-Options: SAMEORIGIN` 与严格 `Content-Security-Policy`（`default-src 'self'; script-src 'self'; frame-ancestors 'self'`），仅允许同源 ReportPortal 嵌入，阻断一切跨站嵌入。 |
| **零密钥日志** | 结构化 JSON 日志仅记录路径、状态码、耗时与报告流数量，绝不记录 `Authorization` 头、Bearer Token 或 API Key。 |
| **容器最小权限** | Pod 以非 root 用户（UID 1000）、只读根文件系统（`readOnlyRootFilesystem: true`）、禁用 ServiceAccount 挂载、`capabilities.drop: [ALL]` 运行。 |

---

## 6. 常见问题与故障排查（FAQ）

| 现象 | 常见原因 | 排查与解决方法 |
| :--- | :--- | :--- |
| **登录后看不到某个已配置的项目（如 `trading`）** | 当前用户在 ReportPortal 中尚未分配到该项目；或该用户为管理员且 `adminSeeAllProjects: false` 未手动分配该项目。 | 在 ReportPortal **Project Members** 中将用户加入该项目后点击大盘右上角刷新按钮；或核对 `GET /api/users` 的 `assignedProjects`。 |
| **项目能看到，但报告流一直显示“无合格运行（No qualified run）”** | Launch 缺少 `pf.stream` / `pf.env` / `pf.run_type` 属性、属性值大小写/拼写与 `streams.yaml` 不一致、`mode` 为 `DEBUG`、或 `pf.run_type` 不在 `allowedRunTypes` 白名单中。 | 在 ReportPortal Launch 列表中核对属性键值；在流详情页开启 **显示已排除的运行** 查看具体排除原因。 |
| **最新运行已完成，但大盘通过率未计入它** | 属于逾期（超过 `cadenceMinutes + graceMinutes`）、中断（`INTERRUPTED`）、0 用例空运行，或超过有界扫描页数上限（`scanIncomplete`）。 | 查看顶部 **报告可信度** 提示或流详情页 **Why** 卡片；若是历史干扰 Launch 过多导致扫描超界，可在 Helm values 调大 `bff.scanPageSize`（最高 300）或 `scanMaxPages`。 |
| **ReportPortal 左侧栏看不到 Portfolio 图标** | `REMOTE` 插件未上传/被禁用，或浏览器未刷新拉取最新 `/api/v1/plugin`。 | 用管理员在 **Administrate → Plugins** 确认 `Portfolio Overview` 已启用，并强刷浏览器。 |
| **点击侧边栏 Portfolio 后 iframe 空白或被拦截** | 使用旧版镜像（`0.1.0` 返回 `X-Frame-Options: DENY`），或 `manifest.json` 中的 `baseUrl` 与当前访问域名/端口不一致。 | 确认集群运行镜像 `>= 0.2.0`（检查 `curl -I /portfolio/` 含 `X-Frame-Options: SAMEORIGIN`）；核对清单中 `baseUrl` 与浏览器地址栏源地址完全一致（且末尾无 `/`）。 |
| **Helm 升级后 Pod 无法启动（CrashLoopBackOff）** | `streams.yaml` 校验失败（常见：未替换占位项目名、缺少 `allowedRunTypes`、`match` 缺少 `pf.stream`/`pf.env`、值里含逗号或重复流 ID）。 | 执行 `kubectl -n rp-portfolio logs deploy/rp-portfolio` 查看精确的 `ConfigValidationError` 字段提示并修正。 |
| **门户未登录访问 `?entry=portal` 没自动跳回 Portfolio** | 浏览器首次访问且门户 URL 未带 `&project=<项目名>`，RP 不知道默认落点项目；或 15 秒内触发了防循环保护。 | 门户链接建议附带任一常用项目提示（如 `?entry=portal&project=clearing`）；首次成功访问后系统会自动记住 `pf.lastProject`，后续重登均自动回跳。 |
