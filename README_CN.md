---
doc_id: fusion-web-shell/readme-cn
product: fusion-web-shell
class: platform
entry: service
doc_type: readme
title: { zh: "fusion-web-shell 说明（中文）", en: "fusion-web-shell readme (CN)" }
audience: engineer
status: draft
version: 0.1.4
updated: 2026-11-07
owner: "@dahai"
source_of_truth:
    - README_CN.md
---

# fusion-web-shell

Fusion 统一前端宿主（union-web host）—— fusion-* 系列模块的统一 Web 入口。

单端口入口（`fusion-gateway` :11432）、统一登录 + RBAC、Per-Tab 同源 iframe 模块、KeepAlive 多 Tab、Manifest 热插拔注册、H5 响应式。

## 状态

宿主 Shell 已实现（issue #1-#7 + PRD/UI 规范差距项）：

- 宿主桥接线（TabView ↔ SDK）：http 代理自动带 Bearer、toast/tab 事件、theme/visibility/lang 推送、30s 心跳（仅对应答过 ping 的 SDK 模块判定失联，避免误杀未接入模块）
- 刷新恢复：持久化标签页在 manifests 加载后重建，活跃流式任务标记"已中断可重试"（PRD §6.1）
- 网关错误信封 `{code,message,module_id,retryable}`：retryable/5xx 弹 toast + 活动标签页错误条（A5）
- 菜单/标签页/登录页双语（`t()`，`title_en` 支持，语言切换按钮）
- 桌面 TabStrip：崩溃/中断/错误徽标 + 活跃任务关闭确认（forceClose）；移动抽屉可关标签
- 侧边栏 "+" 多实例打开；manifests 加载指数退避自动重试（"第 N 次重试中"）；/users 路由懒加载
- 两级侧边栏（issue #46）：一级 = 模块手风琴行（点击开默认页），二级 = manifest `pages` 页面列表，同时只展开一个模块；活跃模块随标签聚焦自动展开；移动抽屉同款嵌套树
- 侧栏四组分类法（issue #99，MT-1/2/3）：固定分区 主场景 Core → 能力与治理 Governance → 领域应用 Domain → 平台 Platform（shell 侧 `sectionOf` 将产品线钉入 core，待 gateway #455 扩枚举后收敛），11px 大写分组头、32px 行高 + 精选 16px lucide 图标、三态状态点（绿=健康 / 琥珀=有未读运行·任务·引擎事件 / 灰=离线，带 tooltip）、每模块未读通知计数气泡、分区折叠记忆（领域组默认折叠）
- 可见性 = 注册 + RBAC（issue #100，MT-D）：心跳过期的模块保留菜单项并显示灰点，点入展示优雅的模块不可用页（重试会重新探测网关健康并在恢复后就地挂载 iframe），不再整项消失；⌘K 导航同样索引不可达但已授权的模块
- 诚实降级（issue #46）：未上线网关面（adapters/connectors/roles/menu-permissions/audit/config）首次 404/501 即标记本会话待定（sessionStorage），只显示一个静默徽标、不再重复请求；通知源 502/503 将模块标记为不可达，停止对过期注册的 30 秒轮询
- dev server 端口 11430（符合全仓 11400-11499 段规则，已登记 `architecture/port-registry.yaml`）

网关侧 API（登录/RBAC/Manifest 注册中心/静态托管）在 `fusion-gateway` 仓内实现（PRD R-1），端到端联调依赖其就绪。

## 常驻质量门（issue #227，父 issue fusion#18）

- 生产入口验收套件：`e2e/quality_gate_e2e.py`（标准库 HTTP + Playwright；直连网关 `:11432`，不以 dev server 代替）
- 六类检查：30 次登录/CAPTCHA/SSO 返回/刷新/退出/深链样本；未登录/已登录/错误角色鉴权及副作用；注册中心/导航/实际路由一致性；Composer、流式停止、iframe 挂载与诚实降级；UI 规范/无障碍；构建 SHA、manifest 摘要与机器可读证据
- 运行：`python3 e2e/quality_gate_e2e.py --repeat 30`。输出 `docs/quality-bar-baseline.md` 和 git 忽略的 `e2e/artifacts/quality/<run-id>/report.json` 及截图；有失败时非零退出
- 该 issue 是常驻门禁：每次可发布候选都要重跑并附上最新证据，不是一次性回归报告

生产环境在密码校验前要求 CAPTCHA，禁止识别或绕过。自动化验收通过独立 SSH 隧道使用 identity 一次性 ticket 链，以下值仅从进程环境注入，不写入命令、报告、issue 或仓库：

- `FUSION_QUALITY_IDENTITY_URL`：隧道内可达的 identity 地址
- `FUSION_QUALITY_SERVICE_TOKEN`：`/api/v1/auth/ticket/service` 使用的原始 service token，不是 service-account JWT
- `FUSION_QUALITY_USER_ID`：已存在的 identity 管理员 subject，例如 `usr_admin`
- `FUSION_QUALITY_TENANT_ID`：租户，通常为 `default`
- `FUSION_QUALITY_GATEWAY_REVISION`：准确部署源码版本；无法确认时记录二进制 SHA-256 并明确源码版本未知

导出变量后示例：`python3 e2e/quality_gate_e2e.py --base http://127.0.0.1:12532 --repeat 1 --report /tmp/quality-production.md`。SSO 模式下套件创建真实 `viewer` 身份成员，换取非管理员 shell 会话，执行拒绝操作及副作用检查，最后删除成员关系。SSO 配置不完整时立即失败，不再退回会被 CAPTCHA 拒绝的密码登录。此路径覆盖 ticket 交换和浏览器会话恢复，不等于交互式 CAPTCHA 或完整门户跳转验收。单次运行完整生成报告后再执行 `--repeat 30`。配置回归测试：`python3 -m unittest e2e.test_quality_gate -v`。

默认报告路径是已提交的本地基线。生产验收必须指定独立 `--report`，保留对应 `e2e/evidence/quality-baseline-<run-id>.json`，禁止把本地证据标成生产证据。报告未覆盖时，流式恢复/取消持久化、产物交接、每个变更路由及交互式 CAPTCHA/门户 SSO 仍是未关闭的验收项。

## 宿主 GUI 升级（issue #24，fusion-all-gui-1020 §5）

- **⌘K 命令面板（G4/C1）** — 全局浮层（`⌘K` / `Ctrl+K`），三源聚合：导航（模块 + 子页深链）、快速执行（新建工作流 / 运行图 / 加载模型，仅对已授权模块显示）、跨模块搜索（manifest `searchProviders`，`GET <endpoint>?q=<query>` → `{items:[{title, route?}]}`，防抖、单 provider 失败隔离）。
- **@fusion/design-tokens（G5/C7）** — 单一来源的设计 token（色板/间距/圆角/字号，暗+亮双色），以 workspace 包发布（`packages/design-tokens`）；`@fusion/web-ui` 从它 re-export tokens.css 与 Tailwind preset。模块私有主题值废弃 —— 通过 vendor 同步消费本包。
- **通知中心（G11/C3）** — 侧边栏（及移动抽屉）铃铛，聚合审批待办 / 运行终态 / 引擎事件，数据来自 manifest `notifications` 声明的源，走既有网关面轮询（不新增后端）。已读集合持久化；点击条目深链进入模块 tab。
- **深链与子页 IA（C8）** — 唯一深链形 `/shell/<id>/?embedded=1#/<route>`（tab src = `${entry}#${route}`）。模块通过 manifest `pages`（`{route, title, title_en?}`）声明子页即可从宿主菜单与面板直达；同路由再开仅激活 tab 不重载（KeepAlive 保持）。

Manifest schema v1 扩展字段（全部可选，加载时清洗；网关透传该字段为上游事项）：

```json
{
    "searchProviders": [{ "id": "workflows", "label": "工作流", "label_en": "Workflows", "endpoint": "/api/cowork/search" }],
    "pages": [{ "route": "/runs", "title": "运行", "title_en": "Runs" }],
    "notifications": [{ "id": "approvals", "label": "审批", "endpoint": "/api/cowork/approvals?status=pending", "kind": "approvals" }]
}
```

`notifications[].kind` 取值 `approvals | runs | engine`；轮询响应为 `{items: [{id, title, route?, level?, ts?}]}`，`level` 取值 `info | warning | error`。

完整 schema addendum（复制即用 manifest 示例 + 双侧校验词表）：[`docs/manifest-ext-schema.md`](docs/manifest-ext-schema.md)（#26）。

- PRD：`~/fusion/architecture/fusion-union-web-prd-1015.md`
- 前端统一规范：`~/fusion/architecture/fusion-web-ui-spec-1015.md`

## macOS 3D 空间转向工具栏（桌面 chrome 一轮）

桌面侧栏已被 macOS 风格的**3D 转向 Dock 胶囊**替换（设计文档：`docs/superpowers/specs/2026-12-09-macos-dock-rail-design.md`）：深靛紫夜色玻璃**胶囊形**轨道 + 透视景深，两段式 —— 读数区（品牌/当前标签名）与四分区图标区（core / governance / domain / platform 分隔线、内部滚动、状态点 + 未读气泡 + 未安装目录置灰图标）。通知、主题、语言、登出移至顶栏左侧工具簇。移动端（< md）不渲染该轨道，仍走底部导航 + 抽屉。

- **3D 空间转向（spec D10）** — 按指针相对每个图标中心的偏移实时计算 X/Y 轴倾角（上限 14°，余弦衰减，96px 响应半径）与 Z 轴浮起（上限 8px），图标转向指针；动态阴影沿倾角反方向偏移（模糊随浮起增大），镜面高光（`--fs-specular`）跟随指针在图标表面的位置。阻尼弹簧（`k=0.18, damp=0.74`）平滑各通道；rAF 循环直写 DOM 样式、静止自停；`prefers-reduced-motion` 跳过倾角/浮起/阴影，保留光圈与渐变静态呈现。
- **镜面光圈 + 靛紫渐变选中** — 半径内最近图标亮起镜面光圈（`--fs-spec-glow`）；键盘聚焦同样亮圈但零倾角（无障碍）。激活标签对应模块图标（若标签属组，则该组图标）持续保持靛紫渐变填充（`--fs-rail-accent-from` → `--fs-rail-accent-to`）作为选中态。
- **Dock flyout** — 指针悬停或键盘聚焦模块/组图标 300ms 后，图标右侧弹出玻璃菜单面板：landmark 分组标题 + dev/prod 层分隔，settings 页不出现；单页模块只有默认路由项，底部「新开实例」开第二个标签（`openTab` `multi`）。移出面板或轨道即收起。
- **玻璃顶栏** — 原侧栏承载的 admin/ops 入口整体移入顶栏：左 = 工具簇（通知、主题、语言、登出）+ 新对话 + ⌘K 命令面板按钮；右 = 待审批徽标、应用菜单（10 个 admin/ops 入口，沿用原侧栏逐行 RBAC 门控 + 当前路由高亮 + 软件工厂入口）与用户菜单（设置 / 用户 / 审计 + 用户名）。
- **胶囊标签条** — 激活标签为玻璃胶囊；标签条本体走主题 token 的玻璃底 + 背景模糊（深浅色同路径）。
- Token：rail 色板（`rail-*`，靛紫夜色调色板）、`rail-accent-from/to`、`specular`、`spec-glow`、玻璃材质与动效统一在 `@fusion/design-tokens`。GUI 场景见 `e2e/dock_rail_e2e.py`（Playwright，15 个场景，截图不入库）。

## 开发

需要 Bun >= 1.1。

```bash
bun install
bun run dev         # Shell dev server :11430，/api 代理到网关 :11432
bun run build       # 各 workspace typecheck + build
bun run test        # bun test 全仓测试
bun run lint        # biome check
bun run typecheck   # tsc 全仓类型检查
bun run check       # typecheck + lint + build + test 全量门禁
```

模块 iframe Dev HMR：`VITE_SHELL_ENV=dev FUSION_DEV_MODULES=<id>:<port> bun run dev`，指定模块的 iframe src 覆写为本地 dev server。

CI 门禁：每个 PR 上 lint + typecheck + test + build 三绿/四绿（`.github/workflows/ci.yml`）。

## 发布（网关同源托管）

配置 `web_shell.spa_dir` 后，`fusion-gateway` 在根路径同源托管 Shell SPA（网关 v0.9.46，`/#247`）：`"/"` 兜底路由 + `index.html` 回退位于所有 API 命名空间之下，`index.html` 以 `no-store` 下发，`assets/*` 带 vite hash 命名、immutable 缓存。

```bash
bun run publish        # 构建 apps/shell + 校验 + 同步到 ~/.fusion-gateway/shell-spa
# 自定义目标：FUSION_SHELL_SPA_DIR=/some/dir bun run publish
```

脚本在 `index.html` 出现相对资源路径或哈希资源缺失时立即报错退出。网关侧配置配对：

```yaml
web_shell:
    spa_dir: ~/.fusion-gateway/shell-spa
```

SPA 路由按设计不鉴权 — 首屏保持 Shell 登录页（见 issue #23）。

## Monorepo 结构（Bun workspaces）

```
apps/shell        # 宿主 Shell：React 18 + Vite + TS + Tailwind + Zustand
                  #   Tab Manager（display:none KeepAlive）、Per-Tab 同源 iframe
                  #   加载器（/shell/<id>/）、Manifest 客户端、宿主 ErrorBoundary、
                  #   统一 HTTP 客户端、Dev HMR 切换、⌘K 命令面板、通知中心、
                  #   桌面侧边栏/移动底部导航双形态
packages/design-tokens # @fusion/design-tokens — 单一来源设计 token
                  #   （色板/间距/圆角/字号，暗+亮）：TS + CSS 变量 + 生成的
                  #   Tailwind preset
packages/sdk      # @fusion/web-sdk — postMessage 桥客户端：
                  #   http 代理（自动带宿主 token）、toast、tab API、theme、devices 探测
packages/ui       # @fusion/web-ui — 从 @fusion/design-tokens re-export token/preset，
                  #   公共组件（StatusBadge/LogStream/MetricChart/DataTable/
                  #   TaskProgress/EmptyState/ErrorState/Skeleton）、格式化工具、
                  #   H5 布局原语
docs/             # 架构笔记与 ADR
```

## 模块接入（任意 fusion-* 模块）

1. 仓内提供 `web/manifest.json`（Schema 见 PRD §5.1）
2. 构建普通静态 SPA 包，`fusion-gateway` 托管在 `/shell/<id>/`
3. 可选依赖 `@fusion/web-sdk`（+ `@fusion/web-ui`）获得宿主 API 与公共组件
4. Dev 模式：`FUSION_DEV_MODULES=<id>:<port>` 指向本地 Vite dev server 即 HMR

新建模块 UI 必须使用统一技术栈基线（React 18 + Vite + TS + Tailwind + Bun），见规范 §10.1；存量前端可在过渡期以现有栈接入，P3 收口前迁移基线。

## 许可

见 LICENSE。
