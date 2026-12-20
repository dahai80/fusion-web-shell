---
doc_id: fusion-web-shell/quality-production-acceptance
product: fusion-web-shell
class: platform
entry: service
doc_type: guide
title: { zh: "生产质量验收记录", en: "Production quality acceptance record" }
audience: engineer
status: draft
version: 0.1.1
updated: 2026-12-20
owner: "@dahai"
source_of_truth:
    - e2e/quality_gate_e2e.py
---

# Production quality acceptance record (issue #227)

## Status

Production acceptance remains open. These are single-sample evidence captures, not the required 30-sample entry reliability run per host. The v0.1.65 SPA asset `/assets/index-m-cwiajx.js` was deployed through both production gateways (both now report `fusion-gateway 0.9.259, commit 7a66ab0`). Browser evidence used identity ticket exchange for user `usr_admin`, plus a disposable identity `viewer` fixture, not password CAPTCHA automation.

| Environment | Run | Result | Harness complete | Evidence |
|---|---|---|---|---|
| Local gateway | `20261219T063436Z` | 28/29 | Yes | `e2e/evidence/quality-baseline-20261219T063436Z.json` |
| fusion-vps | `20261219T063504Z` | 23/25 | No | `e2e/evidence/quality-baseline-20261219T063504Z.json` |
| tx-sh | `20261219T064759Z` | 25/27 | Yes | `e2e/evidence/quality-baseline-20261219T064759Z.json` |
| tx-sh (post-fix) | `20261220T022241Z` | 55/56 | Yes | `e2e/evidence/quality-baseline-20261220T022241Z.json` |
| fusion-vps (post-fix) | `20261220T023751Z` | 48/55 | No | `e2e/evidence/quality-baseline-20261220T023751Z.json` |

Post-fix captures (2026-12-20) follow the gateway-side reconciliation in `dahai80/fusion-gateway#890`: model policy allowlist restored (chat with `glm-5.3-flash`/`glm-5.3` returns 200 via shell sessions), cowork service route enabled, and gateway#885 plus fusion-ops#39 closed. Truth, authz (14 checks incl. disposable-viewer denials and cleanup), and frontend sections pass on both hosts; tx-sh entry reliability passes 30/30.

## Local failures

- Composer reached `/api/v1/shell/chat/completions` and received HTTP 502. Stop control was not observed; streaming recovery, cancellation persistence, and artifact handoff remain unproven.

## Post-fix failures (2026-12-20)

- Composer (both hosts): the shell session resolves its model from `GET /v1/model-policy`, which returns `{"policy":{}}` for tenant `default` because the GET path does not apply the tenant→global-namespace fallback that enforcement uses. The shell then sends an empty `model` field and the enforcement path denies it (direct probes: `glm-5.3-flash` → 200, `""` → 403). Remedy tracked on `dahai80/fusion-gateway#890`; this is the last red shell-side check.
- fusion-vps entry reliability 26/31: failing samples all ran at 37–47 s through the SSH tunnel (tx-sh passes 30/30 with the same SPA build at 3–7 s samples, and fusion-vps API-level authz passes 14/14). Two additional sections hit `Page.goto` 30 s timeouts mid-run, so the harness is marked incomplete. Classified as transport latency, not application failure, but the run does not satisfy the reliability requirement.
- The harness logout probe was hardened against fixed-sleep flakiness (menu-mount wait + 20 s portal wait) during this cycle; earlier fusion-vps runs failed 28/30 entry samples purely on the 800 ms fixed sleep.

## Upstream findings

- `dahai80/fusion-gateway#890` (open): model-policy reconciliation landed and verified in production; residual item is the `GET /v1/model-policy` tenant→global fallback so shell sessions can resolve an allowed model.
- `dahai80/fusion-gateway#885`: closed — both hosts verified active on `fusion-gateway 0.9.259 (commit 7a66ab0)`.
- `dahai80/fusion-ops#39`: closed — cowork service route enabled on both hosts; `/svc/cowork/` returns 200 with the cowork SPA.

## Remaining acceptance gaps

- Reliable 30-sample entry run on fusion-vps over a stable path (tx-sh done).
- Composer 200 end-to-end through the shell UI once gateway#890 model-policy GET fallback lands, with observed stop control.
- Interactive CAPTCHA and complete portal SSO redirect.
- Exhaustive registered mutation-route and denied downstream-side-effect coverage.
- Streaming recovery, cancellation persistence, and artifact handoff.
