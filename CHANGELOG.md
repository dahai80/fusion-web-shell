---
doc_id: fusion-web-shell/changelog
product: fusion-web-shell
class: platform
entry: service
doc_type: changelog
title: { zh: "fusion-web-shell 变更记录", en: "fusion-web-shell changelog" }
audience: engineer
status: draft
version: 0.1.65
updated: 2026-12-19
owner: "@dahai"
source_of_truth:
    - package.json
    - apps/shell/package.json
---

# 变更记录 / changelog

版本号跟随 workspace 包（`apps/shell/package.json` 等，当前 0.1.65；git tag 序列 v0.1.5–v0.1.62 连续，包版本 0.1.6–0.1.62 区间曾被占用，故跳至 0.1.63 避免复用）。逐项变更见 GitHub issues 与 PR 历史；本文件只记录版本与主题。

Versions follow the workspace packages (`apps/shell/package.json` etc., currently 0.1.65; the git tag sequence runs v0.1.5–v0.1.62 continuously and the package range 0.1.6–0.1.62 was historically used, so the next version jumps to 0.1.63 to avoid reuse). Per-item changes live in GitHub issues and PR history; this file records versions and themes only.

## 0.1.65 (current)

- 生产验收执行强化（#227，PR #230）：SSO service-ticket 换取会话（部分配置快速失败、不回退明文密码）、一次性 viewer 探针夹具（建/探/删全链路）、harness 完成判定不再被 sweep 失败穿透、传输错误单列；三环境证据（本地 28/29、fusion-vps 23/25、tx-sh 25/27）保持真实失败，Composer 403 根因确认为生产模型策略空 allowlist（上游 fusion-gateway#890），issue 保持开放。
- Production acceptance harness hardening (#227, PR #230): SSO service-ticket session exchange (fail-fast on partial config, no plaintext-password fallback), disposable viewer probe fixture (create/probe/delete), harness-completed no longer passes through sweep failures, transport errors tracked separately; three-environment evidence (local 28/29, fusion-vps 23/25, tx-sh 25/27) preserves real failures; Composer 403 root cause confirmed as the production model policy's empty allowlist (upstream fusion-gateway#890); issue stays open.

## 0.1.64

- 常驻质量门基线（#227，PR #228）：生产入口浏览器/API 验收套件，覆盖入口可靠性、鉴权副作用、模块健康真实性、核心交互、前端无障碍与发布证据；首次网关基线 57/58，上游故障保持可见，issue 保持开放等待持续生产证据。
- Standing quality-bar baseline (#227, PR #228): gateway-fronted browser/API acceptance suite covering entry reliability, authorization side effects, module truthfulness, core interactions, frontend accessibility, and release evidence; initial 57/58 gateway baseline keeps upstream failures visible, with the issue open for recurring production evidence.

## 0.1.63

- 工厂仪表盘面（#224，PR #225）：MemoryLeaseMonitor（租约状态徽章 + TTL 倒计时）、AdapterEvalCard（pass/waste/p95 表）、QuoteCalibrationCard，挂载于工厂运营台新 Dashboard 页签；类型化 `DashboardEventV1` SSE 流（`useDashboardStream`，指数退避重连，降级提示）。数据面发射端待上游落地：fusion-supervisor#204、fusion-eval#92、fusion-cowork#797、gateway 代理 fusion-gateway#837。
- Factory dashboard surfaces (#224, PR #225): MemoryLeaseMonitor (lease state badge + TTL countdown), AdapterEvalCard (pass/waste/p95 table), QuoteCalibrationCard, mounted as a new Dashboard tab in FactoryOps; typed `DashboardEventV1` SSE stream (`useDashboardStream`, exponential backoff reconnect, degraded note). Data-plane emitters pending upstream: fusion-supervisor#204, fusion-eval#92, fusion-cowork#797, gateway proxy fusion-gateway#837.

## 0.1.5

- 桌面端 macOS 风格 Focus Dock Rail：景深侧栏 + 玻璃 Topbar + 胶囊 TabStrip，rail/glass/motion 设计 token（PR #220）。
- Desktop macOS-style focus dock rail: depth-of-field sidebar, glass topbar, capsule tab strip, rail/glass/motion design tokens (PR #220).
- 领域工作台扩充：效率工作台（#210/#212）、软件工厂运营台与消息/审批（#179-#189）、产物文件中心（#196）、运营报表（#206/#208）、agent 总览（#137）。
- Domain workspaces: efficiency workspace (#210/#212), factory ops console with messaging/approvals (#179-#189), artifact file center (#196), ops reports (#206/#208), agent overview (#137).
- 入口与导航：三级入口模型 + landmark 分组（#213）、FCS-1 Composer 标准（#96）、⌘K 命令面板与设计中心（#24/#143）、marketplace（#174）。
- Entries & navigation: three-tier entry model with landmark grouping (#213), FCS-1 composer standard (#96), command palette + Design Hub (#24/#143), marketplace (#174).
- 平台面：模型策略面与 `sdk.model`（#114/#118）、实时载荷预算（#135）、review 模块 `apps/review`（#163）、chat 包 `packages/chat`（#157）、CLAUDE.md 刷新（PR #222）。
- Platform: model-policy plane and `sdk.model` (#114/#118), real-time payload budget (#135), review module `apps/review` (#163), chat package `packages/chat` (#157), CLAUDE.md refresh (PR #222).

## 0.1.4

- Host shell features per README「Status」: two-level sidebar with four-section taxonomy (issue #99), visibility = registration + RBAC (issue #100), honest degradation for pending gateway surfaces (issue #46), three-state product catalog (issue #116), model policy plane (issue #114).
- 统一认证门户 `apps/auth`（issue #125/#126）与云试用 SSO（issue #130）。
- Unified auth portal `apps/auth` (issues #125/#126) and cloud-try SSO (issue #130).

## 0.1.2

- business 领域应用接入基线（`docs/business-apps-shell-integration.md` 记录的基线版本）。
- Integration baseline for business domain apps (baseline version recorded in `docs/business-apps-shell-integration.md`).

## 0.1.0

- 初始 workspace 脚手架：apps/shell、packages/{design-tokens,sdk,ui}。
- Initial workspace scaffold: apps/shell, packages/{design-tokens,sdk,ui}.
