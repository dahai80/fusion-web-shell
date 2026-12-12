---
doc_id: fusion-web-shell/guide/dock-rail-plan
product: fusion-web-shell
class: platform
entry: service
doc_type: guide
title: { zh: "Focus Dock Rail 实现计划", en: "Focus dock rail implementation plan" }
audience: engineer
status: draft
version: 0.1.0
updated: 2026-12-12
owner: "@dahai"
source_of_truth:
    - docs/superpowers/plans/2026-12-09-macos-dock-rail.md
---

# macOS Focus Dock Rail 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 桌面端侧栏全替换为深翠绿景深 Dock 窄轨（取景框/景深/读数区/flyout），新建玻璃 Topbar 承接 admin 入口，TabStrip 胶囊化，全部 token 单源。

**Architecture:** `@fusion/design-tokens` 加 rail/glass/motion token；新组件 `FocusDockRail` + `DockFlyout` + `Topbar` 替换 `Sidebar` 桌面挂载；纯逻辑（最近图标计算、焦点状态机、页面分层）沉到 `lib/` 可单测；`BottomNav`/H5 不动。

**Tech Stack:** React 18 + TS + Tailwind（fusionPreset）+ Zustand + bun test + happy-dom + Playwright（GUI E2E）。

**Spec:** `docs/superpowers/specs/2026-12-09-macos-dock-rail-design.md`（含 D1–D8 决策，实现前必读）。

## Global Constraints

- 4 空格倍数缩进；无 docstring；注释/日志全英文；写代码必带日志（`console.log('[focusDock] …')` 风格）
- 颜色/阴影/圆角/动效一律走 token（tokens.ts ↔ tokens.css 配对测试强制）；组件内零硬编码色值
- z-index 只用 preset 梯子（`z-dropdown`/`z-overlay`）；elevation 用 `fs-elev-1/2`
- 暗色默认，`html.light` 切亮色；rail 色板 D1 = 两主题同值
- `bun test`（全量，基线 545+）与 `bun run lint`（biome）每任务收尾全绿
- a11y：图标为真 button + `t()` 双语 aria-label；键盘 focus-visible 复用取景框、不模糊邻位；`prefers-reduced-motion` 去 blur/缩放
- H5（`< md`）渲染路径零改动：`BottomNav`/`MobileDrawer` 不碰
- 分支自已推送的 `origin/main` 切出；不 root commit；不动其他 fusion-* 工程

## Review Focus

1. **键盘用户**：Tab 遍历 rail 时取景框必须跟焦、读数同步、邻位图标不得模糊（指针 DOF 不适用于键盘）— Task 5 测试
2. **reduced-motion 用户**：blur/scale 禁用但焦点仍可辨识（透明度 + 取景框瞬移）— Task 5 测试
3. **热插拔注册表**：模块数量增长/图标区滚动后，取景框吸附不得错位（缓存随 scroll/resize 失效）— Task 3/5 测试
4. **功能迁移零丢失**：三态点、未读气泡、not_installed 置灰、多实例、待审徽标逐项有渲染断言 — Task 4/6/7 测试
5. **亮色主题内容区**：rail 常暗但 Topbar/TabStrip 玻璃必须在 `html.light` 下可读 — Task 9 断言双主题 class 路径

---

### Task 1: design-tokens 新增 rail/glass/motion token

**Files:**
- Modify: `packages/design-tokens/src/tokens.ts`
- Modify: `packages/design-tokens/src/tokens.css`
- Modify: `packages/design-tokens/src/preset.ts`（borderRadius 加 `2xl`）
- Test: `packages/design-tokens/tests/tokens.test.ts`

**Interfaces:**
- Produces: `palette.dark/light` 新增键 `railBg` `railBgElevated` `railIcon` `railIconActive` `railText` `focusBracket` `glassBg` `glassBorder`（rail* 两主题同值；glass* 暗亮各异）；`motion = { easeSnap, durSnap, durDof }`；`radius['2xl'] = '1rem'`；CSS 变量 `--fs-rail-bg` 等 + `--fs-ease-snap`/`--fs-dur-snap`/`--fs-dur-dof`；Tailwind 类 `bg-rail-bg` `text-rail-icon` `rounded-2xl` 等

- [ ] **Step 1: 扩展失败测试** — `tokens.test.ts`：断言 `palette.dark` 与 `palette.light` 均含 8 新键且格式 `#hex`；断言 `palette.dark.railBg === palette.light.railBg`（D1）；断言 `radius['2xl'] === '1rem'`；断言 `motion.easeSnap` 含 `cubic-bezier`、`durSnap === '160ms'`、`durDof === '220ms'`
- [ ] **Step 2: 跑测试确认失败** — `cd packages/design-tokens && bun test`
- [ ] **Step 3: 实现** — tokens.ts 加键/常量（rail 翠绿初值：railBg `#0c1f1a`、railBgElevated `#12281f`、railIcon `#9fb8ad`、railIconActive `#e8fff4`、railText `#cfe8db`、focusBracket `#34d399`；glass 暗 `rgb(19 23 34 / 0.72)` 亮 `rgb(255 255 255 / 0.72)`，配 backdrop-blur 由组件加）；tokens.css 双写；preset borderRadius 加 `2xl: radius['2xl']`
- [ ] **Step 4: 测试过** + 仓根 `bun test packages/design-tokens` 过
- [ ] **Step 5: Commit** `feat(design-tokens): rail/glass/motion tokens for focus dock rail`

### Task 2: 页面树逻辑迁 lib（splitPageLayers/splitLandmarks/LandmarkRow）

**Files:**
- Create: `apps/shell/src/lib/pageTree.tsx`
- Modify: `apps/shell/src/components/Sidebar.tsx`（改为 re-export，体删除）
- Test: `apps/shell/src/tests/landmarks.test.ts` `pageLayers.test.ts` `landmarkRow.test.tsx`（import 改 `@/lib/pageTree`）

**Interfaces:**
- Produces: `splitPageLayers(pages: ModulePage[]): { dev: ModulePage[]; prod: ModulePage[] }`、`splitLandmarks(pages: ModulePage[]): { loose: ModulePage[]; groups: { name: string; pages: ModulePage[] }[] }`、`LandmarkRow` 组件 — 签名与现实现逐字节一致，纯搬家
- Consumes: `ModulePage`（`@/types/manifest` 现有类型源，搬时按 Sidebar.tsx 现 import 路径）

- [ ] **Step 1: 三测试文件 import 改指向 `@/lib/pageTree`，跑 `bun test tests/landmarks tests/pageLayers tests/landmarkRow` 确认 FAIL（模块不存在）**
- [ ] **Step 2: 搬实现**（Sidebar.tsx:898-993 一带 + LandmarkRow 及其私有 helper），Sidebar.tsx 留 `export { splitPageLayers, splitLandmarks, LandmarkRow } from '@/lib/pageTree'`
- [ ] **Step 3: 三测试 PASS + `bun test tests/commandPalette tests/menuGroups` 不回退**
- [ ] **Step 4: Commit** `refactor(shell): move page layer/landmark tree helpers to lib/pageTree`

### Task 3: 焦点几何纯逻辑 lib/focusDock.ts

**Files:**
- Create: `apps/shell/src/lib/focusDock.ts`
- Test: `apps/shell/src/tests/focusDock.test.ts`

**Interfaces:**
- Produces:
  - `type IconRect = { id: string; center: { x: number; y: number }; half: number }`
  - `measureIcons(container: HTMLElement): IconRect[]`（对 `[data-dock-icon]` 后代逐个 `getBoundingClientRect`）
  - `nearestIcon(rects: IconRect[], x: number, y: number, threshold = 24): string | null`（欧氏距最近中心；超阈值返回 null）
  - `type FocusState = { pointerId: string | null; keyboardId: string | null }`
  - `applyDof(mode: 'pointer' | 'keyboard' | 'idle', focusId: string | null, ids: string[]): Map<string, { blur: number; opacity: number; scale: number; bright: number }>` — pointer: 焦点 `{0, 1, 1.06, 1.15}` 其余 `{1.5, 0.55, 0.94, 1}`；keyboard: 全部 `{0,1,1,1}` 仅焦点 `{0,1,1.06,1.15}`；idle: 全部 `{0,1,1,1}`
- Consumes: 无（纯标准库 + DOM）

- [ ] **Step 1: 失败测试** — `nearestIcon`：命中最近中心/超阈值 null/空集 null；`applyDof` 三模式数值表断言；`measureIcons` 用 happy-dom stub（`getBoundingClientRect` 返回伪值，沿用 #122 守卫模式）
- [ ] **Step 2: FAIL 确认** → **Step 3: 实现** → **Step 4: PASS**
- [ ] **Step 5: Commit** `feat(shell): focus dock geometry + dof state helpers`

### Task 4: FocusDockRail 静态渲染

**Files:**
- Create: `apps/shell/src/components/FocusDockRail.tsx`
- Test: `apps/shell/src/tests/focusDockRail.test.tsx`

**Interfaces:**
- Produces: `export function FocusDockRail({ onOpen, onLogout }: { onOpen?: () => void; onLogout: () => void })` — 数据面全部来自现有 store 钩子（`useManifests`/`useAuth`/`useTabs`/`useTasks`/`useNotifications`/`useCatalog`/`useTheme`/`useLang`），props 形状对齐现 `Sidebar`
- Consumes: `menuGroups`/`sectionLabel`（manifests.ts）、`iconFor` 逻辑（NAMED_ICONS/MODULE_ICONS 随迁至本文件或 lib，Task 内自决但保持行为）、`groupedCatalogRows`（catalog 树）、Task 2 `splitLandmarks`
- DOM 契约（后续 Task/E2E 依赖）：rail 根 `data-dock-rail`；图标按钮 `data-dock-icon="<manifestId|admin-name>"` `aria-label=t(名)`；读数区 `data-dock-readout`；分区分隔 `data-dock-sep="<section>"`；状态点/未读气泡复用现有配色语义 class；not_installed 图标加 `data-dock-catalog` + 置灰

- [ ] **Step 1: 失败测试**（happy-dom）：给定 2 模块 manifest fixture（1 组 2 成员 unreachable）+ catalog fixture — 断言：rail 根渲染；四分区顺序 core→governance→domain→platform 且有分隔；每模块 1 个 `data-dock-icon` 按钮；unreachable 模块有点位、reachable 活跃 tab 有气泡（fixture 对应）；catalog not_installed 置灰行出现；底区铃/主题/语言/登出 4 按钮且 aria-label 正确双语；读数区默认显示品牌/当前 tab 名
- [ ] **Step 2: FAIL** → **Step 3: 实现**（结构按 spec §2 三区；本 Task 不做取景框/DOF，图标区 `overflow-y-auto scrollbar-hidden`）→ **Step 4: PASS + biome**
- [ ] **Step 5: Commit** `feat(shell): FocusDockRail static zones render`

### Task 5: 取景框 + 景深 + 键盘/reduced-motion

**Files:**
- Modify: `apps/shell/src/components/FocusDockRail.tsx`
- Test: `apps/shell/src/tests/focusDockRail.test.tsx`（追加）

**Interfaces:**
- Consumes: Task 3 `measureIcons/nearestIcon/applyDof`；CSS 变量 Task 1
- Produces: overlay 根 `data-dock-bracket`（跟随焦点图标 transform 定位，四角 L 形）；指针 mousemove（rAF 节流）→ `nearestIcon` → 焦点态；`focus-visible`/`onFocus` → keyboard 模式（复用同一 overlay）；`prefers-reduced-motion` 分支禁 blur/scale；读数区随焦点名更新、离开 rail 复位默认

- [ ] **Step 1: 失败测试**：stub rect 后模拟 mousemove 坐标 — 断言 bracket `data-focus-id` 指向最近图标；坐标超阈值 bracket 隐藏；焦点图标 class 含 `brightness` 提亮、其余含 blur；键盘 `fireEvent.focus` 后其余图标无 blur 类；图标区触发 scroll 事件后再 mousemove，bracket 命中按重测后 rect（缓存失效断言）；`matchMedia('(prefers-reduced-motion: reduce)')` stub true 时无 blur/scale 类；读数区文本随焦点变、mouseleave 复位
- [ ] **Step 2: FAIL** → **Step 3: 实现**（transition 全 CSS：`transition-[filter,opacity,transform] duration-[var(--fs-dur-dof)]`；bracket `duration-[var(--fs-dur-snap)] ease-[var(--fs-ease-snap)]`；缓存 rect 于 state，scroll/resize 置脏重测）→ **Step 4: PASS**
- [ ] **Step 5: Commit** `feat(shell): focus bracket snap + depth-of-field with a11y modes`

### Task 6: DockFlyout

**Files:**
- Create: `apps/shell/src/components/DockFlyout.tsx`
- Modify: `apps/shell/src/components/FocusDockRail.tsx`（挂接）
- Test: `apps/shell/src/tests/dockFlyout.test.tsx`

**Interfaces:**
- Produces: `export function DockFlyout({ anchorRect, module, onOpenPage, onOpenNewInstance, onClose })` — hover/键盘 focus 300ms 触发（rail 内计时），移出即收；玻璃底 `fs-elev-2` + `z-dropdown`，定位图标右侧、视口夹紧
- Consumes: Task 2 `splitPageLayers`/`splitLandmarks`（flyout 内保留 landmark 分组标题 + dev/prod 层分隔，D7）；`useTabs().openTab`
- 行为：单页模块 flyout 仅默认路由项 + footer「新开实例」（`openTab(m, { multi: true })`，D5）；组模块列出成员 + 各自 landmark 子页；点击项 = 打开对应 tab 并收起

- [ ] **Step 1: 失败测试**：fixture 模块（3 页，2 landmark 1 settings）— 断言：300ms（fake timer）后 flyout 渲染；landmark 分组标题出现；settings 页不出现（palette 索引，不在侧栏面）；dev/prod 分隔文案出现；footer「新开实例」点击回调带 `multi: true` 语义；点击页面项回调 route 正确；mouseleave 收起
- [ ] **Step 2: FAIL** → **Step 3: 实现** → **Step 4: PASS + 全量 `bun test`（现有 545+ 不回退）**
- [ ] **Step 5: Commit** `feat(shell): dock flyout with landmark/layer structure + multi-instance`

### Task 7: Topbar（D3/D8）+ Main.tsx 接线

**Files:**
- Create: `apps/shell/src/components/Topbar.tsx`
- Modify: `apps/shell/src/pages/Main.tsx`（Topbar 插在内容列顶部、TabStrip 之上）
- Test: `apps/shell/src/tests/topbar.test.tsx`

**Interfaces:**
- Produces: `export function Topbar({ onLogout }: { onLogout: () => void })` — 玻璃 sticky 头（`glassBg` + `backdrop-blur` + `rounded-2xl` 浮动卡或通栏，实现者按 §4 定）
- Consumes: `navigateShell`/`pathForAdminPage`（adminRoute）、`useTasks` 待审数、`usePalette` ⌘K、`goHome`（新对话语义同 Sidebar 现 startNewChat 逻辑，随迁）
- 布局：左 = 新对话按钮 + ⌘K 搜索按钮；右 = 待审批徽标（>0 显示）+「应用菜单」dropdown（11 个 admin/ops 入口，`pathForAdminPage` 全集）+ 用户菜单（Settings/Users/Audit + 用户名展示）

- [ ] **Step 1: 失败测试**：断言 11 入口齐全（`data-topbar-app="<page>"`）点击后 `window.location.pathname` 变为对应 path；待审徽标数量渲染；⌘K 按钮开 palette；Settings/Users/Audit 在用户菜单内
- [ ] **Step 2: FAIL** → **Step 3: 实现** → **Step 4: PASS**
- [ ] **Step 5: Commit** `feat(shell): glass topbar absorbing admin entries (D3)`

### Task 8: 桌面挂载替换 + 删 Sidebar

**Files:**
- Modify: `apps/shell/src/pages/Main.tsx`（`<Sidebar>` → `<FocusDockRail>`）
- Delete: `apps/shell/src/components/Sidebar.tsx`
- Test: `apps/shell/src/tests/componentContract.test.tsx` 等 Sidebar 消费测试更新

**Interfaces:**
- Consumes: Task 4–7 全部
- 注意：Sidebar 内随迁清单逐项核对 — `startNewChat`（→Topbar）、admin 路径 active 高亮（→Topbar dropdown 当前项标记）、`UserRow`（→Topbar 用户菜单）、factory intake 逻辑（Sidebar.tsx:354 一带 → flyout/Topbar 对应入口，不得丢）

- [ ] **Step 1: 跑 `bun test` 收集 Sidebar 消费失败面 → 逐个改到新组件契约**
- [ ] **Step 2: 换挂载、删文件、`grep -rn "components/Sidebar" apps/` 清零**
- [ ] **Step 3: 全量 `bun test` + `bun run lint` + `bun run build` 三绿**
- [ ] **Step 4: Commit** `feat(shell): desktop sidebar replaced by focus dock rail`

### Task 9: TabStrip 胶囊化 + 玻璃

**Files:**
- Modify: `apps/shell/src/components/TabStrip.tsx`（纯样式）
- Test: 既有 `componentContract`/TabStrip 相关测试保持绿；追加断言 active tab 有 `rounded-full` + glass class

- [ ] **Step 1: 失败断言**（active 胶囊 class、`html.light` 下 glass 类路径仍存在）
- [ ] **Step 2: FAIL** → **Step 3: 样式实现（不动逻辑/handler）** → **Step 4: PASS**
- [ ] **Step 5: Commit** `style(shell): capsule tabs + glass strip`

### Task 10: Playwright GUI E2E + 报告

**Files:**
- Create: `e2e/`（playwright 脚本 + 截图输出目录，gitignore 截图产物）
- 无单测（GUI 级）

**Interfaces:**
- Consumes: 本地 gateway `:11432`（若未起：`fusion-gateway` 启动 + shell SPA 发布/或 `bun run dev` + `FUSION_DEV_MODULES`，按仓内既有 dev 流程）；登录走 `POST /api/v1/shell/session`（既有契约）
- 场景：登录 → rail 渲染（四分区/角标/读数）→ 指针 hover 截图（取景框吸附 + 邻位 blur）→ flyout 开合 → flyout 打开模块页 → Topbar 应用菜单进 ops 页 → ⌘K → 亮色主题切换内容区 → 键盘 Tab 焦点走查 → H5 视口 BottomNav 不受影响

- [ ] **Step 1: 起环境并确认 200**
- [ ] **Step 2: 跑脚本，失败即修（含组件 bug 回 Task 4–9 修）**
- [ ] **Step 3: 全绿后留存截图 + 控制台零 error 清单；清理过程数据（登录态/临时文件），只留报告件**
- [ ] **Step 4: Commit** `test(e2e): focus dock rail GUI scenarios`

### Task 11: 收尾 — 全门禁 + 文档 + 交付

- [ ] `bun test` 全量 / `bun run lint` / `bun run build` 三绿记录
- [ ] 更新 `docs/manifest-ext-schema.md`?（无 manifest 契约变更则不动）；`README.md`（EN）/`README_CN.md`（若存在）补 GUI 一节
- [ ] 分支 `feat/macos-dock-rail` 推送 + PR（英文 body，含截图），CI 绿
- [ ] **不合并、不发版、不部署** — 交用户验收；验收通过后再走 squash merge + tag + 三网关发布
