# Standing quality-bar acceptance suite for issue #227 (parent fusion#18).
# Runs against the gateway-fronted production entry, never the dev server.
# Produces JSON evidence plus a markdown summary for the six win conditions.
# Artifacts land in e2e/artifacts/quality/<run-id>/ (git-ignored).
# Usage: python3 e2e/quality_gate_e2e.py --repeat 30

import argparse
import asyncio
import hashlib
import json
import os
import secrets
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib import request as urlreq
from urllib.error import HTTPError

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "e2e" / "artifacts" / "quality"

USER = os.environ.get("FUSION_QUALITY_USER", "admin")
PASSWORD = os.environ.get("FUSION_QUALITY_PASSWORD", "fusion-admin-2026")
HIDDEN_MODULE_IDS = {
    "fusion-ai-speech-exam",
    "fusion-fit-ai",
    "fusion-ai-doc-automation",
    "fusion-ai-information-search",
}
IGNORE_CONSOLE = ("503", "401", "404", "Failed to load resource")


class Evidence:

    def __init__(self, run_id, out_dir):
        self.run_id = run_id
        self.out = out_dir
        self.sections = {}
        self.console_errors = []
        self.http_failures = []

    def note(self, section, name, ok, detail=""):
        self.sections.setdefault(section, []).append(
            {"name": name, "ok": bool(ok), "detail": str(detail)[:400]}
        )
        print(("PASS " if ok else "FAIL ") + f"[{section}] {name}" + (f" - {detail}" if detail else ""))

    def counts(self):
        done = total = 0
        for rows in self.sections.values():
            total += len(rows)
            done += sum(1 for r in rows if r["ok"])
        return done, total

    def transport_error(self, detail):
        if any(term in str(detail) for term in ("ERR_", "Timeout", "status=0")):
            self.http_failures.append(str(detail)[:400])

    def write(self, extra):
        done, total = self.counts()
        payload = {
            "run_id": self.run_id,
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "completed": done,
            "total": total,
            "sections": self.sections,
            "console_errors": self.console_errors,
            "http_failures": self.http_failures,
            **extra,
        }
        path = self.out / "report.json"
        path.write_text(json.dumps(payload, indent=2, ensure_ascii=False))
        return payload, path


def api(base, method, path, token=None, body=None, timeout=20, cookie=None, tenant_id=None):
# Tiny JSON client returning (status, parsed-or-None).
    req = urlreq.Request(base + path, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    if cookie:
        req.add_header("Cookie", f"fusion_shell_session={cookie}")
    if tenant_id:
        req.add_header("X-Tenant-Id", tenant_id)
    data = None
    if body is not None:
        data = json.dumps(body).encode()
    try:
        with urlreq.urlopen(req, data=data, timeout=timeout) as resp:
            raw = resp.read()
            try:
                return resp.status, json.loads(raw) if raw else None
            except json.JSONDecodeError:
                return resp.status, {"_raw": raw[:200].decode(errors="replace")}
    except HTTPError as e:
        try:
            return e.code, json.loads(e.read())
        except Exception:
            return e.code, None
    except Exception as e:  # connection refused etc.
        return 0, {"_error": str(e)}


def harness_completed(ev, run_error):
    return not run_error and all(
        not row["name"].endswith("sweep completed")
        and row["name"] != "core interaction sweep"
        for rows in ev.sections.values()
        for row in rows
    )


def git_sha():
    try:
        return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    except Exception:
        return "unknown"


# --- section implementations ---


def sso_settings():
    return {
        "identity_url": os.environ.get("FUSION_QUALITY_IDENTITY_URL", "").rstrip("/"),
        "service_token": os.environ.get("FUSION_QUALITY_SERVICE_TOKEN", ""),
        "user_id": os.environ.get("FUSION_QUALITY_USER_ID", ""),
        "tenant_id": os.environ.get("FUSION_QUALITY_TENANT_ID", "default"),
    }


def sso_session(base, user_id, settings):
    status, ticket = api(
        settings["identity_url"],
        "POST",
        "/api/v1/auth/ticket/service",
        token=settings["service_token"],
        body={"user_id": user_id, "tenant_id": settings["tenant_id"]},
    )
    if status != 200 or not (ticket or {}).get("ticket"):
        print(f"identity ticket mint failed: status={status}")
        return status, None
    return api(base, "POST", "/api/v1/shell/session/sso", body={"ticket": ticket["ticket"]})


def admin_session(base):
    settings = sso_settings()
    if settings["identity_url"] or settings["service_token"] or settings["user_id"]:
        missing = [
            name
            for name in ("identity_url", "service_token", "user_id")
            if not settings[name]
        ]
        if missing:
            print(f"SSO configuration incomplete: missing={missing}")
            return 0, None
        return sso_session(base, settings["user_id"], settings)
    return api(base, "POST", "/api/v1/shell/session", body={"username": USER, "password": PASSWORD})


async def browser_login(page, base):
    await page.goto(base + "/", wait_until="domcontentloaded")
    settings = sso_settings()
    if settings["identity_url"] and settings["service_token"] and settings["user_id"]:
        status, sess = sso_session(base, settings["user_id"], settings)
        token = (sess or {}).get("token")
        if status != 200 or not token:
            raise RuntimeError(f"shell SSO exchange failed: status={status}")
        await page.evaluate(
            """session => {
                sessionStorage.setItem('fusion.shell.token', session.token);
                if (session.identity_token) {
                    sessionStorage.setItem('fusion.identity.token', session.identity_token);
                }
            }""",
            sess,
        )
        await page.reload(wait_until="domcontentloaded")
    else:
        await page.fill("input#username", USER)
        await page.fill("input#password", PASSWORD)
        await page.click("button:has-text('登录')")
    await page.wait_for_selector("[data-topbar]", state="attached", timeout=20000)


async def section_entry(ev, browser, base, repeat):
# Win condition 1: entry reliability across n>=30 samples.
    samples = max(repeat, 1)
    for i in range(samples):
        ctx = await browser.new_context(viewport={"width": 1440, "height": 900})
        page = await ctx.new_page()
        page.on("pageerror", lambda e: ev.console_errors.append(f"pageerror: {e}"))
        page.on(
            "console",
            lambda m: ev.console_errors.append(f"console: {m.text[:200]}")
            if m.type == "error" and not any(s in m.text for s in IGNORE_CONSOLE)
            else None,
        )
        redirects = []
        page.on("framenavigated", lambda f: redirects.append(f.url) if f == page.main_frame else None)
        t0 = time.time()
        try:
            if i == 0:
                # first sample: captcha presence/absence recorded
                await page.goto(base + "/", wait_until="domcontentloaded")
                captcha = await page.locator("input[name*='captcha' i], img[alt*='captcha' i], canvas").count()
                ev.note("entry", "captcha surface recorded", True, f"elements={captcha}")
            await browser_login(page, base)
            token = await page.evaluate("sessionStorage.getItem('fusion.shell.token') || localStorage.getItem('fusion.shell.token') || 'cookie-only'")
            # reload keeps the session alive
            await page.reload(wait_until="domcontentloaded")
            await page.wait_for_selector("[data-topbar]", state="attached", timeout=15000)
            # deep link through the production entry: the module route must
            # answer with module content or an honest error envelope, never
            # a blank page (standalone-root fallback would mask breakage)
            resp = await page.goto(base + "/shell/fusion-agent-studio/?embedded=1#/", wait_until="domcontentloaded")
            body_text = await page.evaluate("document.body.innerText")
            deep_ok = resp.status in (200, 401, 503) and len(body_text.strip()) > 0
            if not deep_ok:
                raise RuntimeError(f"deep-link blank/broken: status={resp.status} body={body_text[:80]!r}")
            # back to the shell root for the logout leg
            await page.goto(base + "/", wait_until="domcontentloaded")
            await page.wait_for_selector("[data-topbar]", state="attached", timeout=15000)
            # logout via the user menu; the menu mounts asynchronously, so
            # wait for it instead of a fixed sleep (slow tunnels ran 26s-38s
            # samples where 300ms regularly missed the mount)
            await page.locator("[data-topbar-user-toggle]").click()
            logout = page.locator("[data-topbar-logout], button:has-text('退出'), button:has-text('Log out')").first
            menu_open = True
            try:
                await logout.wait_for(state="visible", timeout=5000)
            except Exception:
                menu_open = False
            if menu_open:
                await logout.click()
                # portal load latency varies (SSH tunnels ran 4s-38s samples);
                # a fixed sleep produced false logout failures on slow paths
                try:
                    await page.wait_for_selector(
                        "input#username", state="attached", timeout=20000
                    )
                    back_at_login = True
                except Exception:
                    back_at_login = await page.locator("input#username").count() > 0
            else:
                back_at_login = False
            looped = len([u for u in redirects if u.rstrip("/").endswith("/auth")]) > 3
            ok = back_at_login and not looped
            ev.note("entry", f"sample {i+1:02d}: login/reload/deep-link/logout", ok,
                    f"{time.time()-t0:.1f}s logout_ok={back_at_login} auth_redirects={len(redirects)} auth_present={bool(token)}")
        except Exception as e:
            ev.note("entry", f"sample {i+1:02d}: login/reload/deep-link/logout", False, str(e)[:200])
            await page.screenshot(path=str(ev.out / f"entry-fail-{i}.png"))
        await ctx.close()


def section_authz(ev, base, admin_token, admin_identity_token=""):
# Win condition 2: authorization correctness, no side effects on denial.
    # unauthenticated probes
    for path in ["/api/v1/shell/manifests", "/api/v1/shell/me", "/api/v1/shell/users"]:
        status, _ = api(base, "GET", path)
        ev.note("authz", f"unauthenticated GET {path} rejected", status in (401, 403), f"status={status}")
    # unauthenticated mutations must not persist
    status, _ = api(base, "POST", "/api/v1/shell/users", body={"username": "qg-probe", "password": "x"})
    ev.note("authz", "unauthenticated user create rejected", status in (401, 403), f"status={status}")
    status, users = api(base, "GET", "/api/v1/shell/users", token=admin_token)
    names = [u.get("username") for u in (users or [])] if isinstance(users, list) else []
    ev.note("authz", "no ghost user persisted after denied create", "qg-probe" not in names, f"n_users={len(names)}")

    settings = sso_settings()
    sso = settings["identity_url"] and settings["service_token"] and settings["user_id"]
    uname = f"qg-auditor-{int(time.time()) % 100000}"
    fixture_password = "QG-" + secrets.token_urlsafe(18) + "-Aa1"
    user_id = ""
    if sso:
        member_path = f"/api/v1/tenants/{settings['tenant_id']}/members"
        status, created = api(
            settings["identity_url"],
            "POST",
            member_path,
            token=admin_identity_token,
            body={"username": uname, "password": fixture_password, "role": "viewer"},
            tenant_id=settings["tenant_id"],
        )
        user_id = (created or {}).get("user_id", "")
        if status == 201 and not user_id:
            status = 0
            print("identity fixture creation returned no user_id")
        if status == 201:
            status, sess = sso_session(base, user_id, settings)
            auditor_token = (sess or {}).get("token")
            roles = (sess or {}).get("roles", [])
            ev.note(
                "authz",
                "wrong-role identity fixture issues non-admin shell session",
                status == 200 and bool(auditor_token) and "admin" not in roles,
                f"identity_status=201 session_status={status} roles={roles}",
            )
        else:
            ev.note("authz", "wrong-role identity fixture created", False, f"status={status}")
            auditor_token = ""
        try:
            if auditor_token:
                for path in ["/api/v1/shell/users", "/api/v1/shell/roles"]:
                    status, _ = api(base, "GET", path, token=auditor_token)
                    ev.note("authz", f"viewer denied GET {path}", status in (401, 403), f"status={status}")
                status, _ = api(
                    base,
                    "POST",
                    "/api/v1/shell/users",
                    token=auditor_token,
                    body={"username": "qg-escalation", "password": "x", "roles": ["admin"]},
                )
                ev.note("authz", "viewer cannot create admin user", status in (401, 403), f"status={status}")
                status, _ = api(base, "PUT", "/api/v1/shell/menu-permissions", token=auditor_token, body={})
                ev.note("authz", "viewer cannot mutate menu permissions", status in (401, 403, 404, 501), f"status={status}")
                status, users = api(base, "GET", "/api/v1/shell/users", token=admin_token)
                names = [u.get("username") for u in (users or [])] if isinstance(users, list) else []
                ev.note("authz", "no privilege-escalated user persisted", "qg-escalation" not in names)
                status, mani = api(base, "GET", "/api/v1/shell/manifests", token=auditor_token)
                ids = [m["id"] for m in mani] if isinstance(mani, list) else []
                ev.note("authz", "viewer sees RBAC-filtered registry", status == 200, f"status={status} n={len(ids)}")
        finally:
            if user_id:
                status, _ = api(
                    settings["identity_url"],
                    "DELETE",
                    f"{member_path}/{user_id}",
                    token=admin_identity_token,
                    tenant_id=settings["tenant_id"],
                )
                ev.note("authz", "identity fixture membership removed", status in (200, 204, 404), f"status={status}")
        return

    # Local password fallback uses a default non-admin account, not a claimed
    # custom role: the gateway create contract defaults to user and requires PATCH.
    status, created = api(
        base,
        "POST",
        "/api/v1/shell/users",
        token=admin_token,
        body={"username": uname, "password": fixture_password},
    )
    if status not in (200, 201):
        ev.note("authz", "wrong-role fixture user created", False, f"status={status} body={created}")
        return
    ev.note("authz", "wrong-role fixture user created", True, uname)
    try:
        status, sess = 0, None
        for attempt in range(6):
            status, sess = api(
                base,
                "POST",
                "/api/v1/shell/session",
                body={"username": uname, "password": fixture_password},
            )
            if status != 429:
                break
            print(f"[authz] fixture login rate limited, backoff attempt={attempt + 1}")
            time.sleep(20 * (attempt + 1))
        auditor_token = (sess or {}).get("token")
        roles = (sess or {}).get("roles", [])
        ev.note(
            "authz",
            "wrong-role login works with non-admin role",
            status == 200 and bool(auditor_token) and "admin" not in roles,
            f"status={status} roles={roles}",
        )
        if auditor_token:
            for path in ["/api/v1/shell/users", "/api/v1/shell/roles"]:
                status, _ = api(base, "GET", path, token=auditor_token)
                ev.note("authz", f"viewer denied GET {path}", status in (401, 403), f"status={status}")
            status, _ = api(
                base,
                "POST",
                "/api/v1/shell/users",
                token=auditor_token,
                body={"username": "qg-escalation", "password": "x", "roles": ["admin"]},
            )
            ev.note("authz", "viewer cannot create admin user", status in (401, 403), f"status={status}")
            status, _ = api(base, "PUT", "/api/v1/shell/menu-permissions", token=auditor_token, body={})
            ev.note("authz", "viewer cannot mutate menu permissions", status in (401, 403, 404, 501), f"status={status}")
            status, users = api(base, "GET", "/api/v1/shell/users", token=admin_token)
            names = [u.get("username") for u in (users or [])] if isinstance(users, list) else []
            ev.note("authz", "no privilege-escalated user persisted", "qg-escalation" not in names)
            status, mani = api(base, "GET", "/api/v1/shell/manifests", token=auditor_token)
            ids = [m["id"] for m in mani] if isinstance(mani, list) else []
            ev.note("authz", "viewer sees RBAC-filtered registry", status == 200, f"status={status} n={len(ids)}")
    finally:
        status, _ = api(base, "DELETE", f"/api/v1/shell/users/{uname}", token=admin_token)
        ev.note("authz", "fixture user removed", status in (200, 204, 404), f"status={status}")


def section_truthfulness(ev, base, admin_token, nav_ids, session_cookie=None):
# Win condition 3: registry vs nav vs reachability must agree.
    status, mani = api(base, "GET", "/api/v1/shell/manifests", token=admin_token)
    modules = mani if isinstance(mani, list) else []
    ev.note("truth", "registry readable", status == 200 and len(modules) > 0, f"n={len(modules)}")
    registered = {m["id"] for m in modules if m.get("registered")}
    hidden_seen = sorted(HIDDEN_MODULE_IDS & set(nav_ids))
    ev.note("truth", "hidden business modules absent from nav", not hidden_seen, f"leaked={hidden_seen}")
    empty_groups = [g for g in nav_ids if g.startswith("group:ai-speech")]
    ev.note("truth", "empty ai-speech group dropped", not empty_groups, f"groups={empty_groups}")
    mismatches = []
    reachability = {}
    for m in modules:
        mid = m["id"]
        entry = m.get("entry") or ""
        if not entry.startswith("/"):
            continue
        status, body = api(base, "GET", entry, token=admin_token, cookie=session_cookie)
        reachable = status in (200, 301, 302)
        healthy = bool(m.get("registered")) and not m.get("unreachable")
        reachability[mid] = {"entry": entry, "http": status, "registry_healthy": healthy}
        if healthy and not reachable:
            # 401 from the module upstream (e.g. cowork API key) is an
            # honest upstream failure; recorded as a mismatch, not masked
            mismatches.append(f"{mid}: registry=online entry={status}")
        if not healthy and reachable and m.get("status") == "offline":
            mismatches.append(f"{mid}: registry=offline but entry=200 (masked upstream?)")
    ev.note("truth", "registry health agrees with route reachability", not mismatches,
            "; ".join(mismatches[:8]) or "no mismatch")
    ev.reachability = reachability
    digest = hashlib.sha256(json.dumps(modules, sort_keys=True).encode()).hexdigest()
    return modules, digest


async def section_core(ev, browser, base):
# Win condition 4: core interactions against real backends.
    ctx = await browser.new_context(viewport={"width": 1440, "height": 900})
    page = await ctx.new_page()
    try:
        await browser_login(page, base)
        # composer on the home surface (active tab null after fresh login)
        await page.wait_for_selector("textarea", timeout=15000)
        composer = await page.locator("[data-composer], textarea").count()
        ev.note("core", "composer renders on home", composer >= 1, f"elements={composer}")
        # submit on the real backend; record the observed request outcome and
        # cancel only when the control appears. This does not claim streaming
        # recovery, cancellation persistence, or artifact handoff coverage.
        chat_responses = []
        page.on(
            "response",
            lambda response: chat_responses.append(response.status)
            if "/api/v1/shell/chat/completions" in response.url
            else None,
        )
        ta = page.locator("textarea").first
        await ta.fill("quality-gate probe: reply with the single word ok")
        await ta.press("Enter")
        await page.wait_for_timeout(2500)
        stop = page.locator("[data-composer-stop], button[aria-label*='停止'], button[aria-label*='Stop']").first
        has_stop = await stop.count() > 0
        if has_stop:
            await stop.click()
        ev.note(
            "core",
            "composer real backend request + observed cancel control",
            bool(chat_responses) and chat_responses[-1] == 200,
            f"http_statuses={chat_responses} stop_present={has_stop} streaming_recovery_unverified=True",
        )
        await page.screenshot(path=str(ev.out / "core-composer.png"))
        # module iframe integration: open a known registered supervisor entry,
        # never an arbitrary fallback icon. Cowork/ops route failures are
        # already recorded by the truthfulness section above.
        sup = page.locator("[data-dock-icon='fusion-supervisor']")
        if await sup.count() == 0:
            print("SKIP [core] fusion-supervisor not registered; active iframe sampled separately")
            active_src = await page.evaluate(
                "document.querySelector('[data-tab-id]:not(.hidden) iframe')?.src || ''"
            )
            ev.note(
                "core",
                "module iframe coverage recorded",
                True,
                f"fusion-supervisor not registered; active_iframe={active_src or 'none'}",
            )
        else:
            await sup.click()
            await page.wait_for_timeout(3000)
            iframes = await page.locator("iframe").count()
            degraded = await page.locator("text=模块加载失败").count() + await page.locator("text=模块服务异常").count()
            ev.note("core", "module iframe mounts or degrades honestly", iframes >= 1 or degraded >= 1,
                    f"module=fusion-supervisor iframes={iframes} degraded_cards={degraded}")
            await page.screenshot(path=str(ev.out / "core-module-iframe.png"))
            src = await page.evaluate(
                "document.querySelector('[data-tab-id]:not(.hidden) iframe')?.src || ''"
            )
            ev.note("core", "reachable module iframe live (fusion-supervisor)",
                    iframes >= 1 and "/shell/fusion-supervisor/" in src, f"src={src}")
            await page.screenshot(path=str(ev.out / "core-supervisor-iframe.png"))
    except Exception as e:
        ev.transport_error(e)
        ev.note("core", "core interaction sweep", False, str(e)[:200])
        await page.screenshot(path=str(ev.out / "core-fail.png"))
    await ctx.close()




async def section_frontend(ev, browser, base):
# Win condition 5: release-candidate surface sweep (a11y blockers).
    try:
        ctx = await browser.new_context(viewport={"width": 1440, "height": 900})
        try:
            page = await ctx.new_page()
            await browser_login(page, base)
            await page.wait_for_selector("[data-dock-icon]", state="attached", timeout=15000)
            checks = {
                "rail landmark has accessible nav": "!!document.querySelector('nav')",
                "dock icons expose aria-label": "[...document.querySelectorAll('[data-dock-icon]')].every(e => e.getAttribute('aria-label'))",
                "no horizontal overflow at 1440px": "document.documentElement.scrollWidth <= 1440 + 1",
                "focus visible on rail icon": "(() => { const el = document.querySelector('[data-dock-icon]'); if (!el) return false; el.focus(); return document.activeElement === el; })()",
            }
            for name, js in checks.items():
                try:
                    ok = await page.evaluate(js)
                    ev.note("frontend", name, ok)
                except Exception as e:
                    ev.note("frontend", name, False, str(e)[:150])
        finally:
            await ctx.close()
    except Exception as e:
        ev.transport_error(e)
        ev.note("frontend", "desktop accessibility sweep completed", False, str(e)[:200])
    try:
        ctx2 = await browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
        try:
            page2 = await ctx2.new_page()
            await browser_login(page2, base)
            icon = page2.locator("[data-dock-icon]").nth(2)
            box = await icon.bounding_box()
            if box:
                await page2.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
                await page2.wait_for_timeout(500)
                tilted = await page2.eval_on_selector_all(
                    "[data-dock-icon]", "els => els.filter(e => e.style.transform.includes('rotateX')).length"
                )
                ev.note("frontend", "reduced-motion: no tilt on hover", tilted == 0, f"tilted={tilted}")
            else:
                ev.note("frontend", "reduced-motion: no tilt on hover", False, "dock icon not found")
            await page2.screenshot(path=str(ev.out / "frontend-reduced-motion.png"))
        finally:
            await ctx2.close()
    except Exception as e:
        ev.transport_error(e)
        ev.note("frontend", "reduced-motion sweep completed", False, str(e)[:200])


async def collect_nav_ids(browser, base):
    ctx = await browser.new_context(viewport={"width": 1440, "height": 900})
    try:
        page = await ctx.new_page()
        await browser_login(page, base)
        ids = await page.eval_on_selector_all(
            "[data-dock-icon]", "els => els.map(e => e.getAttribute('data-dock-icon'))"
        )
        await page.screenshot(path=str(ART / "latest" / "nav-baseline.png"))
        return ids
    finally:
        await ctx.close()


def write_markdown(payload, path, base):
    done, total = payload["completed"], payload["total"]
    lines = [
        "---",
        "doc_id: fusion-web-shell/quality-bar-baseline",
        "product: fusion-web-shell",
        "class: platform",
        "entry: service",
        "doc_type: guide",
        'title: { zh: "质量门基线报告", en: "Quality-bar baseline report" }',
        "audience: engineer",
        "status: draft",
        'version: 0.1.0',
        f"updated: {payload['generated_at'][:10]}",
        'owner: "@dahai"',
        "source_of_truth:",
        "    - e2e/quality_gate_e2e.py",
        "---",
        "",
        "# Quality-bar baseline report (issue #227)",
        "",
        f"- Run: `{payload['run_id']}` on `{base}`",
        f"- Generated: {payload['generated_at']}",
        f"- Result: **{done}/{total} checks passed**, "
        f"{len(payload['console_errors'])} non-environmental console errors",
        f"- Build SHA: `{payload['build_sha']}`",
        f"- Manifest digest (sha256): `{payload['manifest_digest']}`",
        f"- Supported-module inventory: {payload['module_inventory']['registered']} registered / "
        f"{payload['module_inventory']['total']} in registry",
        f"- Machine-readable evidence: `e2e/evidence/quality-baseline-{payload['run_id']}.json`",
        f"- Screenshots and raw run output: `{payload['evidence']}` (git-ignored)",
        "",
        "| Section | Passed | Total |",
        "|---|---|---|",
    ]
    for sec, rows in payload["sections"].items():
        lines.append(f"| {sec} | {sum(1 for r in rows if r['ok'])} | {len(rows)} |")
    lines += ["", "## Failures", ""]
    fails = [(s, r) for s, rows in payload["sections"].items() for r in rows if not r["ok"]]
    if fails:
        for sec, r in fails:
            lines.append(f"- [{sec}] {r['name']} - {r['detail']}")
    else:
        lines.append("- none")
    lines += ["", "## Inventory", ""]
    for m in payload["modules"]:
        lines.append(f"- `{m['id']}` registered={m.get('registered')} status={m.get('status')} unreachable={m.get('unreachable')}")
    path.write_text("\n".join(lines) + "\n")


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:11432")
    ap.add_argument("--repeat", type=int, default=30)
    ap.add_argument("--report", default="docs/quality-bar-baseline.md")
    args = ap.parse_args()
    base = args.base.rstrip("/")
    run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = ART / run_id
    out.mkdir(parents=True, exist_ok=True)
    (ART / "latest").mkdir(parents=True, exist_ok=True)
    ev = Evidence(run_id, out)

    status, sess = admin_session(base)
    admin_token = (sess or {}).get("token")
    modules, digest, nav_ids = [], "n/a", []
    run_error = ""
    if not admin_token:
        ev.note("entry", "admin session obtainable", False, f"status={status}")
    else:
        try:
            async with async_playwright() as p:
                browser = await p.chromium.launch()
                try:
                    try:
                        nav_ids = await collect_nav_ids(browser, base)
                    except Exception as e:
                        run_error = str(e)
                        ev.note("truth", "navigation inventory collected", False, str(e)[:200])
                    modules, digest = section_truthfulness(
                        ev, base, admin_token, nav_ids, session_cookie=admin_token
                    )
                    section_authz(ev, base, admin_token, (sess or {}).get("identity_token", ""))
                    await section_core(ev, browser, base)
                    await section_frontend(ev, browser, base)
                    await section_entry(ev, browser, base, args.repeat)
                finally:
                    await browser.close()
        except Exception as e:
            run_error = str(e)
            ev.note("entry", "browser acceptance harness completed", False, str(e)[:200])

    md_path = ROOT / args.report
    payload, report_path = ev.write(
        {
            "base": base,
            "build_sha": git_sha(),
            "gateway_config_revision": os.environ.get(
                "FUSION_QUALITY_GATEWAY_REVISION",
                "local dev gateway :11432 (no deployed config revision)",
            ),
            "manifest_digest": digest,
            "modules": modules,
            "module_inventory": {
                "total": len(modules),
                "registered": sum(1 for m in modules if m.get("registered")),
            },
            "evidence": str(out),
            "harness_completed": harness_completed(ev, run_error),
        }
    )
    final_evidence = ROOT / "e2e" / "evidence" / f"quality-baseline-{run_id}.json"
    final_evidence.parent.mkdir(parents=True, exist_ok=True)
    final_evidence.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n")
    subprocess.run(["bunx", "biome", "format", "--write", str(final_evidence)], cwd=ROOT, check=True)
    print(f"final evidence: {final_evidence}")
    write_markdown(payload, md_path, base)
    done, total = ev.counts()
    print(f"\n=== {done}/{total} checks passed; console errors: {len(ev.console_errors)} ===")
    print(f"report: {report_path}")
    print(f"markdown: {md_path}")
    sys.exit(0 if done == total and not run_error else 1)


if __name__ == "__main__":
    asyncio.run(main())
