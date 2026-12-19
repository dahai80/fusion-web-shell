---
doc_id: fusion-web-shell/quality-bar-baseline
product: fusion-web-shell
class: platform
entry: service
doc_type: guide
title: { zh: "质量门基线报告", en: "Quality-bar baseline report" }
audience: engineer
status: draft
version: 0.1.0
updated: 2026-12-18
owner: "@dahai"
source_of_truth:
    - e2e/quality_gate_e2e.py
---

# Quality-bar baseline report (issue #227)

- Run: `20261218T235416Z` on `http://127.0.0.1:11432`
- Generated: 2026-12-18T23:55:37.461268+00:00
- Result: **57/58 checks passed**, 0 non-environmental console errors
- Build SHA: `e789cbfe301eb2188a35de85dbc68279c0a084f7`
- Manifest digest (sha256): `4fb9fcad87eee2886bf3f9285eb4bf8f02c875511f871d8dde2601dee53e9e4b`
- Supported-module inventory: 4 registered / 23 in registry
- Machine-readable evidence: `e2e/evidence/quality-baseline-20261218T235416Z.json`
- Gateway configuration revision: local dev gateway :11432 (no deployed config revision)

| Section | Passed | Total |
|---|---|---|
| truth | 3 | 4 |
| authz | 14 | 14 |
| core | 4 | 4 |
| frontend | 5 | 5 |
| entry | 31 | 31 |

## Failures

- [truth] registry health agrees with route reachability - fusion-design: registry=online entry=404; fusion-cowork: registry=online entry=401

## Inventory

- `fusion-design` registered=True status=online unreachable=False
- `fusion-agent-studio` registered=True status=online unreachable=False
- `fusion-code` registered=False status=offline unreachable=True
- `fusion-admin` registered=True status=online unreachable=False
- `fusion-security` registered=False status=online unreachable=False
- `fusion-plugins-ecosystem` registered=False status=offline unreachable=True
- `fusion-artifacts` registered=False status=offline unreachable=True
- `fusion-doc` registered=False status=offline unreachable=True
- `fusion-ai-speech-exam` registered=False status=offline unreachable=True
- `fusion-fit-ai` registered=False status=online unreachable=False
- `fusion-gupiao` registered=False status=offline unreachable=True
- `fusion-review` registered=False status=offline unreachable=True
- `fusion-ai-doc-automation` registered=False status=offline unreachable=True
- `fusion-site` registered=False status=online unreachable=False
- `fusion-drama` registered=False status=offline unreachable=True
- `fusion-k12-teacher` registered=False status=offline unreachable=True
- `fusion-trainer` registered=False status=offline unreachable=True
- `fusion-models-hub` registered=False status=offline unreachable=True
- `fusion-multi-nodes` registered=False status=offline unreachable=True
- `fusion-supervisor` registered=False status=online unreachable=False
- `fusion-rag` registered=False status=offline unreachable=True
- `fusion-ai-information-search` registered=False status=offline unreachable=True
- `fusion-cowork` registered=True status=online unreachable=False
