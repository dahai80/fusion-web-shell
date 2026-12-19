---
doc_id: fusion-web-shell/quality-production-acceptance
product: fusion-web-shell
class: platform
entry: service
doc_type: guide
title: { zh: "生产质量验收记录", en: "Production quality acceptance record" }
audience: engineer
status: draft
version: 0.1.0
updated: 2026-12-19
owner: "@dahai"
source_of_truth:
    - e2e/quality_gate_e2e.py
---

# Production quality acceptance record (issue #227)

## Status

Production acceptance remains open. These are single-sample evidence captures, not the required 30-sample entry reliability run. The v0.1.64 SPA asset `/assets/index-m-cwiajx.js` was deployed through both production gateways. No v0.1.65 release is claimed.

| Environment | Run | Result | Harness complete | Evidence |
|---|---|---|---|---|
| Local gateway | `20261219T063436Z` | 28/29 | Yes | `e2e/evidence/quality-baseline-20261219T063436Z.json` |
| fusion-vps | `20261219T063504Z` | 23/25 | No | `e2e/evidence/quality-baseline-20261219T063504Z.json` |
| tx-sh | `20261219T064759Z` | 25/27 | Yes | `e2e/evidence/quality-baseline-20261219T064759Z.json` |

Both production gateway binaries had SHA-256 `b69f5e971f1e6554bb3804b8a6880d7e2318fb89e8e07564c9e749d3608232b2`; their exact source revision is unknown. Browser evidence used identity ticket exchange and a disposable identity `viewer`, not password CAPTCHA automation. Unauthenticated and viewer denial checks, denied-mutation side-effect checks, and membership cleanup passed in all three captures.

## Local failures

- Composer reached `/api/v1/shell/chat/completions` and received HTTP 502. Stop control was not observed; streaming recovery, cancellation persistence, and artifact handoff remain unproven.

## fusion-vps failures

- Core browser navigation timed out through the isolated SSH tunnel.
- Entry login/reload/deep-link/logout timed out; logout was not observed and six authentication redirects occurred.
- These transport failures do not establish application health or satisfy the reliability requirement.

## tx-sh failures

- `fusion-cowork` was registered online but its entry returned 404.
- Composer received HTTP 403; stop control was not observed.
- `fusion-supervisor` was not registered. The corrected harness records this as an explicit module-coverage record, not a failed iframe integration assertion. The active iframe was absent in this sample, so no iframe integration result is claimed.

## Upstream findings

- `dahai80/fusion-gateway#890`: shell chat model-policy rejection and unavailable MLX upstream on both production hosts.
- `dahai80/fusion-gateway#885`: production registry behavior remains pending deployment.
- `dahai80/fusion-ops#39`: online/404 module-entry mismatches; one tx-sh sample recovered, so this is intermittent.

## Remaining acceptance gaps

- Reliable 30-sample entry run on each production host.
- Interactive CAPTCHA and complete portal SSO redirect.
- Exhaustive registered mutation-route and denied downstream-side-effect coverage.
- Streaming recovery, cancellation persistence, and artifact handoff.
- Exact deployed gateway source revision.
