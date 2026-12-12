---
doc_id: fusion-web-shell/guide/dock-rail-design
product: fusion-web-shell
class: platform
entry: service
doc_type: guide
title: { zh: "Focus Dock Rail 设计文档", en: "Focus dock rail design" }
audience: engineer
status: draft
version: 0.1.0
updated: 2026-12-12
owner: "@dahai"
source_of_truth:
    - docs/superpowers/specs/2026-12-09-macos-dock-rail-design.md
---

# macOS 风格 Focus Dock Rail — 设计文档

日期：2026-12-09
仓库：fusion-web-shell
状态：待批准

## 意图与动机

fusion-web-shell 桌面端从「实心贴边侧栏 + 平面标签条」升级为一套 macOS 风格 GUI。
核心交互是左侧「光学景深工具栏」（Focus Dock Rail）：深翠绿暗底、无框悬浮窄轨，
指针划过时四角取景对焦框平滑吸附最近图标并微幅放大提亮，其余图标同步柔焦模糊、
降透明度、微缩，顶部读数实时显示当前焦点名。

为什么：现侧栏（`Sidebar.tsx`，w-56 实心列）功能密度高但形态是传统文档列表，
与 PRD 中「union shell」的桌面客户端定位不符；macOS Dock 形态提供更强的空间层级
与指针反馈，同时压缩横向占用（224px → ~64px），把宽度还给内容区。

## 目标 / 非目标 / 反目标

**目标**
- 桌面端（md+）侧栏全替换为 Dock 式窄轨，含取景框、景深、读数区、flyout 菜单
- 顶栏 / TabStrip / 内容区 chrome 整体 macOS 化（玻璃材质、胶囊标签、统一大圆角）
- token 单源：所有新颜色/材质/圆角/动效进 `@fusion/design-tokens`，组件只用语义类
- 现有侧栏功能零丢失（见「功能迁移表」）
- a11y 不回退：键盘导航、aria、reduced-motion 全覆盖

**非目标**
- 不动 H5 移动端（`BottomNav` / `MobileDrawer` 保持现状）
- 不动 iframe 模块内部 UI、不动 gateway / manifest 契约
- 不引入 shadcn/ui 或新组件库

**反目标（出现即失败）**
- 景深效果破坏键盘可达性（键盘 focus 必须有独立高亮，不依赖指针）
- 功能在迁移中静默丢失（每项迁移需测试覆盖）
- token 硬编码绕过 design-tokens 单源

## 约束

- 仓库规则：4 空格倍数缩进、无 docstring、全英文注释与日志、bun test/biome 全绿
- token 测试强制 tokens.ts ↔ tokens.css 配对（`packages/design-tokens`）
- issue #56 交互契约：z-index 梯子、elevation 分层必须沿用既有类
- 现有暗色为默认主题，`html.light` 切亮色；rail 不随主题切换（见决策 D1）
- `Sidebar.tsx` 54K 是全仓功能最密组件，迁移必须可分步验证

## 方案取舍

- **A. token 扩展 + 新组件全替换（选定）**：新 token 进 design-tokens；新建
  `FocusDockRail.tsx` 桌面替换 `Sidebar`；TabStrip/顶栏玻璃化重样式。单源干净、
  形态不受旧 DOM 约束，代价是迁移工作量大。
- B. CSS 层重样式现有 Sidebar — 行列表结构做不出图标轨 + 取景框形态，排除。
- C. 引入 shadcn/ui 重写 — 违反 surgical 原则，既有 preset 已覆盖需求，排除。

## 已定决策

- **D1 主题**：rail 常态翠绿暗底，不随 `html.light` 切换（macOS Dock 常暗类比）；
  内容区照常随主题。
- **D2 分组页面**：landmark/多页组用 macOS Dock 菜单式 hover flyout（无需点击
  展开折叠）；点击图标 = 打开该组默认路由。

## 已定决策（builder check 补充）

- **D3 admin 入口承接**：新建玻璃 `Topbar`（`Main.tsx` 顶部、TabStrip 之上）承接
  现侧栏 14 个一级入口：左 = 新对话 + ⌘K 搜索按钮；右 = 待审批徽标 + 「应用菜单」
  聚合 dropdown（Agent Overview / Office / Software Factory / Factory Ops /
  Ops Console / Ops Reports / Business Ops / Efficiency / Files / Messages /
  Marketplace）+ 用户菜单（Settings / Users / Audit）。
- **D4 图标区溢出**：内部滚动（隐藏滚动条），取景框 rect 缓存随 scroll/resize 失效。
- **D5 多实例**：每个模块图标统一配 flyout，footer 项「新开实例」
  （`openTab(m, { multi: true })`），替代现 ModuleMenuRow 的 "+" 按钮。
- **D6 圆角**：preset 加 `borderRadius['2xl']: '1rem'`（与 Tailwind 内建同值，
  零回归）；不动 `xl`（现网 50 处调用点保持 0.75rem）。
- **D7 flyout 结构**：保留 landmark 分组与 dev/prod 层分隔；`splitLandmarks` /
  `splitPageLayers` / landmark 行组件从 Sidebar.tsx 迁入 `lib/`（测试同步迁移）。
- **D8 顶栏定性**：§4 的「顶栏」= 新建组件（D3），非仅 TabStrip 重样式。

## 设计

### 1. Token 层（`@fusion/design-tokens`）

新增 token（tokens.ts + tokens.css 双写，测试同步）：

- `railBg` / `railBgElevated`：深翠绿底（如 #0c1f1a / #12281f，最终值实现时校准对比度）
- `railIcon` / `railIconActive` / `railText`：轨内图标与读数文字色
- `focusBracket`：取景框描边色（翠绿提亮档）
- `glassBg` / `glassBorder`：顶栏/TabStrip 玻璃材质（半透明 + backdrop-blur 配套）
- `radius-xl`（1rem）供 rail/胶囊标签用
- motion：`--fs-ease-snap`（取景框吸附曲线）、`--fs-dur-snap` / `--fs-dur-dof`

### 2. `FocusDockRail.tsx`（新组件，桌面 md+ 替换 Sidebar）

**布局**：固定左缘浮动，宽 64px，圆角 2xl（右缘三面圆角或全浮 circle 方案实现时
二选一），`fs-elev-1` 阴影，深翠绿底。自上而下三区：

1. **读数区**：固定高，默认显示品牌字/当前激活 tab 名；指针进入 rail 后实时显示
   焦点图标名（中英随 lang）。
2. **图标区**：四分区（Core/Governance/Domain/Platform）以细分隔线分组；每模块
   一个 40px 图标按钮（lucide，`iconFor` 既有映射复用）；模块右下角三态状态点、
   右上角未读气泡（沿用现有配色语义）；not_installed catalog 行以置灰图标进对应
   分组尾部。
3. **底区**：通知铃、主题切换、语言切换、登出。

**取景框（focus bracket）**：绝对定位 overlay（单元素，四角 L 形用
`clip-path` 或四个 border 伪元素），跟随指针 `mousemove`（rAF 节流）计算最近
图标中心（`getBoundingClientRect` 批量测量，图标区 mounted 时缓存、resize 失效），
吸附阈值 ~24px；无命中时框淡出。移动 = transform 过渡（`--fs-dur-snap` +
`--fs-ease-snap`），微幅放大 = scale(1.06)（作用在 overlay + 图标本体）。

**景深（DOF）**：指针进入图标区时，非焦点图标统一
`filter: blur(1.5px) + opacity .55 + scale .94`，焦点图标 `brightness(1.15) +
scale 1.06`；全部 transition 驱动，无逐帧 JS。指针离开 rail 全部复原。
`prefers-reduced-motion` 下：blur/缩放禁用，仅保留透明度与取景框瞬移。

**键盘 / a11y**：图标为真 button，Tab 序遍历；`:focus-visible` 时取景框吸附到该
图标（复用同一 overlay，状态源从指针改为键盘）、读数同步更新、邻位图标不模糊
（键盘模式无 DOF）。aria-label 用现有 `t()` 双语。

**Flyout（D2）**：hover/键盘 focus 带 `pages.length > 1` 的模块时，图标右侧弹出
Dock 菜单式 flyout（`fs-elev-2`、玻璃底、列出组内页面 + landmark 行内子页），
点击项走既有 `openTab` / `navigateShell` 逻辑。300ms 停留触发，移出即收。

### 3. 功能迁移表（Sidebar.tsx → FocusDockRail）

| 现有功能 | 去向 |
| --- | --- |
| 四分区 + 折叠记忆 | 分区分隔线（折叠概念移除，组由 flyout 承接） |
| #213 landmark 分组 | flyout 内分组标题行 |
| 三态状态点 / 未读气泡 | 图标角标 |
| catalog not_installed 置灰行 | 分组尾置灰图标 |
| 通知铃 / 主题 / 语言 / 登出 | 底区 |
| 品牌区 | 读数区默认态 |
| `syncGroupsWithActive` 等激活同步 | 保留复用（lib 层不动） |

命令面板（⌘K）、admin 路由页侧栏入口（/agents 等由 Topbar/admin 页头承接）照旧。

### 4. 顶栏 / TabStrip / 内容区 macOS 化

- TabStrip：胶囊标签（active = 玻璃底 + `radius-full`），状态徽标沿用
- 顶栏（MainPage 内容区头部）：`glassBg` + backdrop-blur，sticky
- 全局：卡片/弹层统一走 `radius-lg/xl` + elev 分层；不做 iOS 拟物、不换字体栈

### 5. 测试

- token 配对测试扩展（新字段）
- `FocusDockRail` 渲染测试：分区、角标、flyout 触发/收回、aria-label
- 交互逻辑单测：最近图标计算（含阈值/边界）、读数状态机、reduced-motion 分支
- 现有 sidebarTree/commandPalette 测试不回退
- happy-dom 下 `getBoundingClientRect` stub（沿用 #122 守卫模式）

### 6. 留给实现者

- 翠绿具体色值与对比度校准（WCAG AA on railIcon/railText）
- rail 悬浮贴边 vs 全浮动的最终视觉（两者 token/结构相同，纯样式决策）
- flyout 定位细节（翻转/夹紧）
- 读数区空态文案

## D9 磁吸牵引交互(2026-12-10 迭代,替换取景框+景深)

用户迭代指令:左侧菜单改为「磁吸牵引工具栏」,取景对焦框 + 柔焦景深(DOF)完全移除;flyout、读数区、四分区、徽标结构保留。

- **胶囊形态**:深色玻璃胶囊(D1 常暗不变),左右端全圆角(rounded-full),离边缘留白。
- **磁吸物理**(纯函数 `lib/magnetDock.ts`,单测锁定):
  - 吸附半径 `radius=88px`,超出无牵引;
  - 单图标位移上限 `cap=10px`,平滑余弦衰减 `pull = cap * (cos(π·d/radius)+1)/2`;
  - 最小安全间距 `minGap=44px`:自上而下顺序约束投影中心距,永不重叠(安全约束优先于 cap);
  - 弹簧回阻尼归位:半隐式欧拉 `vel=(vel+(target-pos)*k)*damp`,k=0.16,damp=0.72(轻微回弹),无指针时目标为 0;
  - rAF 循环直接写 DOM transform(setState 不进帧循环),静止后自停;`prefers-reduced-motion` 跳过位移与底座跟随,保留光晕/填充静态呈现。
- **底座跟随**:胶囊本体向指针微幅位移,上限 6px,同一弹簧阻尼,移开归位。
- **暖橙光晕**:半径内最近图标亮起 `--fs-magnet-glow`(rgb(255 159 10 / 0.55))box-shadow + 提亮;同时仅一项;键盘聚焦图标同样点亮(无障碍对齐)。
- **琥珀填充态**:跟随当前激活标签 — 激活 tab 的 manifestId 对应图标(含组内成员命中)填充 `--fs-rail-amber`(#f59e0b),点击打开模块后填充随激活标签移动。

## D10 — 3D spatial tilt toolbar (user acceptance rework of D9)

D9 magnetic attraction is fully replaced. Flyout, readout, four sections, catalog icons, keyboard a11y and reduced-motion degrade all carry over.

- **Rail**: deep indigo-purple night glass capsule (`rail-bg` token re-pointed to the indigo palette). The icon zone carries `perspective` so transforms read as true 3D.
- **Tilt**: pointer offset from each icon center drives per-icon `rotateX`/`rotateY` (max 14deg, cosine falloff, 96px radius) and `translateZ` lift (max 8px). Icons turn to face the pointer.
- **Linked shadow + sheen**: a dynamic shadow offsets opposite the tilt direction (gain 6px, blur grows with lift); a specular sheen (`radial-gradient`, `--fs-specular`) tracks the pointer position across the icon surface, opacity = lift falloff.
- **Selected state**: the active tab's module icon (and its group, when the tab is a group member) carries an indigo→purple gradient fill (`--fs-rail-accent-from` → `--fs-rail-accent-to`).
- **A11y**: keyboard focus lights the specular ring + sheen with zero tilt; `prefers-reduced-motion` skips tilt/lift/shadow animation, keeping the ring and gradient static.
- **Engine**: same rAF discipline as D9 — springs per channel (rx/ry/z), transforms written straight to the DOM, self-stop when settled, no per-frame setState.
