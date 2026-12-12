---
doc_id: fusion-web-shell/guide/claude-md
product: fusion-web-shell
class: platform
entry: service
doc_type: guide
title: { zh: "仓库协作指引", en: "Repo working guide" }
audience: engineer
status: draft
version: 0.1.5
updated: 2026-12-12
owner: "@dahai"
source_of_truth:
    - CLAUDE.md
---

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

Fusion unified web shell — the host of the fusion-* union web frontend. Single entry via `fusion-gateway` (:11432), unified login + RBAC, per-tab same-origin iframe modules, KeepAlive tabs, hot-pluggable manifest registry, H5 responsive.

The shell is implemented and actively developed. `README.md` is the deep, issue-by-issue feature inventory — consult it for behavior details; this file covers only what makes a new session productive. Authoritative specs:

- PRD: `~/fusion/architecture/fusion-union-web-prd-1015.md` (manifest schema is §5.1)
- UI Spec: `~/fusion/architecture/fusion-web-ui-spec-1015.md` (baseline stack §10.1)

## Commands

Bun workspaces monorepo (`apps/*`, `packages/*`):

```bash
bun install
bun run dev          # shell dev server (port 11430; proxies /api /admin /shell → gateway :11432)
bun run build        # build all workspaces
bun run typecheck    # tsc across all workspaces
bun run lint         # biome check --error-on-warnings (4-space indent, 100 line width)
bun test             # all bun tests
bun test src/tests/tabs.test.ts   # single test file (run from apps/shell)
bun run check        # typecheck + lint + build + test — full local gate before handover
```

CI (`.github/workflows/ci.yml`) runs exactly: `bun run lint`, `bun run typecheck`, `bun test`, `bun run build` after `bun install --frozen-lockfile`. Tests use `bun test` with a localStorage shim (`apps/shell/src/tests/setup.ts`); component tests use `@testing-library/react` with happy-dom.

Docs validation (PR-gated on `**.md` changes): `python3 ci/validate_docs.py --root . --product fusion-web-shell --class platform --entry service`.

## Architecture

### Workspaces

- `apps/shell` (`@fusion/shell`) — the host: React 18 + Vite + TS + Tailwind + Zustand. Dev server on 11430 (repo-wide port rule: 11400–11499 for fusion-* services, registered in `architecture/port-registry.yaml`). Most shell behavior lives as pure, testable functions in `src/lib`; `src/stores` holds Zustand stores; `src/tests` is the central test suite.
- `apps/auth` (`@fusion/auth`) — unified auth portal served by the gateway at `/auth`; site and shell redirect there and return via one-time code handoff. No per-client auth forms.
- `apps/review` (`@fusion/review`) — plan/diff review module (issue #163) round-tripping comments to agent-studio sessions.
- `packages/sdk` (`@fusion/web-sdk`) — postMessage bridge **client** (used inside module iframes) and **host** side (`sdk/host` export, used by the shell): http proxy with Bearer, toast, tab, theme/visibility/lang push, model policy (`sdk.model`), payload-budget helpers (`budget.ts` — hard byte caps on real-time channels, pinned by tests so payload growth fails CI), SSE-in-iframe reader.
- `packages/ui` (`@fusion/web-ui`) — shared components (Composer per FCS-1 spec, ChatThread, StatusBadge, …), Tailwind preset, formatters. Re-exports `@fusion/design-tokens`.
- `packages/design-tokens` (`@fusion/design-tokens`) — single-source palette/spacing/radius/type (dark + light) plus the interaction-layer contract (z-index ladder, elevation tiers, button levels). Module-private theme values are deprecated — vendor-sync this package instead.
- `packages/chat` (`@fusion/chat`) — plane-agnostic chat component, adapter-injected.
- `packages/artifacts-client` (`@fusion/artifacts-client`) — **vendored** copy of fusion-artifacts-engine's TS client (`client-rpc@0.7.x`). Drift against upstream is caught by the bundled `contract/rpc-surface.json` assertion — don't hand-edit its surface.

### Cross-cutting patterns

- **KeepAlive tabs**: tabs hide via `display:none`, never unmount. Persisted tabs rebuild after manifests load on refresh.
- **Same-origin iframes**: module bundles are served by the gateway at `/shell/<id>/`; module HTTP goes through the bridge's http-proxy message (host attaches the session Bearer) — modules never hold tokens.
- **Gateway error envelope** `{code,message,module_id,retryable}` drives toasts + transient tab-strip errors.
- **Honest degradation** (pervasive convention): a 404/501 from a not-yet-shipped gateway surface renders a bilingual gateway-pending notice and pins the pending state (sessionStorage) instead of error walls or retry loops.
- **Deep links**: single form `/shell/<id>/?embedded=1#/<route>`; module sub-pages are declared in manifest `pages`.
- **Bilingual + dual-theme** everywhere: `t()` with `title_en` support, language toggle, tokens for dark/light.
- **Manifest schema v1 ext**: optional manifest fields (`searchProviders`, `pages`, `notifications`, `home`, `permissions_policy`, `group`, …) are sanitized on load — schema doc: `docs/manifest-ext-schema.md`.

## Module Integration Contract

Any fusion-* module integrates by:

1. Shipping `web/manifest.json` (schema: PRD §5.1) in its own repo
2. Building a plain static SPA bundle; `fusion-gateway` serves it at `/shell/<id>/`
3. Optionally depending on `@fusion/web-sdk` (+ `@fusion/web-ui`)
4. Dev mode: `FUSION_DEV_MODULES=<id>:<port>` pointing at the module's Vite dev server for HMR

Module onboarding details (SSE-in-iframe constraints, user/roles): `docs/module-integration-notes.md` and `docs/guides/module-onboarding.md`.

New module UIs must use the baseline stack (React 18 + Vite + TS + Tailwind + Bun). Existing frontends may keep their stack during the transition but must migrate before P3 close-out.

## Docs Contract

Markdown docs carry a YAML frontmatter block (`doc_id`, `product`, `class`, `entry`, `doc_type`, `title`, `audience`, `status`, `version`, `updated`, `owner`, `source_of_truth`) validated by `ci/validate_docs.py` (frontmatter completeness, `source_of_truth` path existence, redline scan, zh/en pairing, line budget). When creating or editing docs, follow the existing frontmatter shape and keep `source_of_truth` paths real.

## Scope & Cross-Repo Rules (from AGENTS.md)

- Work strictly within this repository. Never modify source files of other fusion-* repos — file cross-repo issues instead.
- You may create GitHub issues for any `dahai80/fusion-*` repo; each must document source repo, reason + interface contract, and blocking relationship, and the parent issue must get a comment with the new issue number.
- Handover: after commit + local verification, comment on the assigned issue (`gh issue view <N>` to read it).

## Related Projects

- `fusion-gateway` (Go, :11432) — serves module bundles, fronts `fusion-mlx`. Never route module HTTP around the gateway.
- `fusion-studio` (SwiftUI) — the desktop client sibling; keep terminology/features aligned where the PRD specifies parity.

This repo is an independent git repository inside the `/Users/dahai/fusion` monorepo (see root `CLAUDE.md` for shared venv, sibling-project rules, and code style: 4-space multiples, no docstrings, always logging). Commit here, never at repo root.
