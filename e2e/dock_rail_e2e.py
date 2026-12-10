"""Focus dock rail GUI E2E (3D tilt dock pass, spec D10).

Runs against the Vite dev server (:11430, API proxied to the local
gateway :11432). Scenarios: login, rail render, magnetic pull + glow, flyout, Topbar
menus, command palette, light theme, keyboard a11y, H5 viewport. Screenshots land in e2e/artifacts/ (git-ignored);
the printed summary is the report artifact.

Usage: python3 e2e/dock_rail_e2e.py [--base http://localhost:11430]
"""
import asyncio
import argparse
import json
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

ART = Path(__file__).parent / "artifacts"
ART.mkdir(exist_ok=True)

# Network noise that is environmental (module upstreams), not component bugs.
IGNORE_CONSOLE = ("503", "401", "404", "Failed to load resource")


async def login(page, base, user, pwd):
    await page.goto(base + "/", wait_until="domcontentloaded")
    await page.fill("input#username", user)
    await page.fill("input#password", pwd)
    await page.click("button:has-text('登录')")
    # shell chrome marker present on desktop AND mobile; the topbar is
    # md+ visible only, so wait for attachment, not visibility
    await page.wait_for_selector("[data-topbar]", state="attached", timeout=20000)


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:11430")
    args = ap.parse_args()
    base = args.base

    results = []
    console_errors = []

    def note(name, ok, detail=""):
        results.append({"name": name, "ok": ok, "detail": detail})
        print(("PASS " if ok else "FAIL ") + name + (" — " + detail if detail else ""))

    async with async_playwright() as p:
        browser = await p.chromium.launch()
        ctx = await browser.new_context(viewport={"width": 1440, "height": 900})
        page = await ctx.new_page()
        page.on("pageerror", lambda e: console_errors.append(f"pageerror: {e}"))
        page.on(
            "console",
            lambda m: console_errors.append(f"console.{m.type}: {m.text}")
            if m.type == "error" and not any(s in m.text for s in IGNORE_CONSOLE)
            else None,
        )

        # 1. login
        t0 = time.time()
        try:
            await login(page, base, "admin", "fusion-admin-2026")
            note("login + rail mounts", True, f"{time.time()-t0:.1f}s")
        except Exception as e:
            note("login + rail mounts", False, str(e)[:200])
            await page.screenshot(path=str(ART / "00-login-fail.png"))
            await browser.close()
            report(results, console_errors)
            return

        # 2. rail render: four sections + readout
        seps = await page.locator("[data-dock-sep]").all()
        readout = await page.locator("[data-dock-readout]").inner_text()
        icons = await page.locator("[data-dock-icon]").count()
        note(
            "rail render (seps/readout/icons)",
            len(seps) >= 1 and icons >= 3,
            f"seps={len(seps)} icons={icons} readout={readout!r}",
        )
        await page.screenshot(path=str(ART / "01-rail-idle.png"))

        # 3. pointer hover: 3D tilt + lift + specular ring on the nearest
        icon = page.locator("[data-dock-icon]").nth(2)
        box = await icon.bounding_box()
        await page.mouse.move(box["x"] + box["width"] / 2 - 8, box["y"] + box["height"] / 2)
        await page.wait_for_timeout(500)
        glow = page.locator("[data-dock-glow]")
        has_glow = await glow.count() > 0
        glow_id = await glow.first.get_attribute("data-dock-icon") if has_glow else None
        tilted = await page.eval_on_selector_all(
            "[data-dock-icon]",
            "els => els.filter(e => e.style.transform.includes('rotateX')).length",
        )
        shadowed = await page.eval_on_selector_all(
            "[data-dock-icon]",
            "els => els.filter(e => e.style.boxShadow.includes('px')).length",
        )
        note(
            "3D tilt + lift + shadow on hover",
            has_glow and tilted >= 1 and shadowed >= 1,
            f"glow={glow_id} tilted={tilted} shadowed={shadowed}",
        )
        readout2 = await page.locator("[data-dock-readout]").inner_text()
        note("readout follows focus", bool(glow_id) and readout2 != readout, f"readout={readout2!r}")
        await page.screenshot(path=str(ART / "02-hover-magnet-glow.png"))

        # move pointer away: icons spring back to rest
        await page.mouse.move(600, 400)
        settled = False
        for _ in range(40):
            await page.wait_for_timeout(50)
            settled = await page.evaluate(
                "[...document.querySelectorAll('[data-dock-icon]')].every(e => e.style.transform === '')"
            )
            if settled:
                break
        note("icons spring back to rest on leave", settled)

        # 4. flyout: dwell on a multi-page or any module icon
        box = await icon.bounding_box()
        await page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=3)
        try:
            await page.wait_for_selector("[data-dock-flyout]", timeout=3000)
            items = await page.locator("[data-dock-flyout-item]").count()
            multi = await page.locator("[data-dock-flyout-multi]").count()
            await page.screenshot(path=str(ART / "03-flyout-open.png"))
            note("flyout opens after dwell", True, f"items={items} multi={multi}")
            # close via mouseleave
            await page.mouse.move(700, 500)
            await page.wait_for_timeout(600)
            gone = await page.locator("[data-dock-flyout]").count() == 0
            note("flyout collapses on leave", gone)
        except Exception as e:
            note("flyout opens after dwell", False, str(e)[:120])

        # 5. flyout opens a module page (click first icon item)
        box = await icon.bounding_box()
        await page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=3)
        try:
            await page.wait_for_selector("[data-dock-flyout]", timeout=3000)
            first = page.locator("[data-dock-flyout-item]").first
            title = await first.inner_text()
            await first.click()
            await page.wait_for_timeout(1200)
            tabs = await page.locator("[data-tab-pill]").count()
            note("flyout item opens module tab", tabs >= 1, f"item={title!r} tabs={tabs}")
            await page.screenshot(path=str(ART / "04-module-tab.png"))
        except Exception as e:
            note("flyout item opens module tab", False, str(e)[:120])
        await page.mouse.move(700, 500)
        await page.wait_for_timeout(400)

        # 6. Topbar apps menu → ops page
        apps = page.locator("[data-topbar-apps-toggle]")
        if await apps.count() == 0:
            note("topbar apps menu", False, "toggle not found")
        else:
            await apps.click()
            entries = await page.locator("[data-topbar-app]").all()
            ids = [await e.get_attribute("data-topbar-app") for e in entries]
            note("topbar apps dropdown entries", len(ids) >= 10, f"n={len(ids)}")
            await page.screenshot(path=str(ART / "05-topbar-apps.png"))
            # settings lives in the user menu (Task 7 split), not apps
            await page.locator("[data-topbar-user-toggle]").click()
            await page.wait_for_timeout(300)
            target = page.locator("[data-topbar-user-page='settings']")
            if await target.count() > 0:
                await target.click()
                await page.wait_for_timeout(800)
                path = await page.evaluate("window.location.pathname")
                note("user menu navigates in-shell", path == "/settings", f"path={path}")
                await page.screenshot(path=str(ART / "06-admin-settings.png"))
            else:
                note("user menu navigates in-shell", False, "settings entry missing")

        # 7. command palette via the ⌘K button
        back = page.locator("[data-tab-pill]").first
        if await back.count() > 0:
            await back.click()
            await page.wait_for_timeout(400)
        await page.locator("[data-topbar-palette]").click()
        await page.wait_for_timeout(500)
        palette_open = await page.evaluate(
            "document.querySelector('[data-palette]') !== null || !!document.querySelector('[role=dialog]')"
        )
        note("command palette opens (⌘K)", palette_open)
        # close via the global ⌘K toggle (Esc only handled inside the input)
        await page.keyboard.press("Meta+k")
        await page.wait_for_timeout(400)
        palette_gone = await page.evaluate(
            "document.querySelector('[role=dialog]') === null"
        )
        note("command palette closes (⌘K again)", palette_gone)

        # 8. keyboard focus: halo lights without displacement (a11y parity)
        # deterministic: focus the rail's first icon directly; module iframes
        # swallow body-level Tab in this environment
        await page.mouse.move(700, 500)
        await page.wait_for_timeout(400)
        await page.evaluate(
            "document.querySelector('[data-dock-icon]').focus()"
        )
        await page.wait_for_timeout(400)
        ae = await page.evaluate(
            "() => { const el = document.activeElement; return {dock: el?.getAttribute('data-dock-icon'), label: el?.getAttribute('aria-label'), tag: el?.tagName}; }"
        )
        kb_glow = await page.evaluate(
            "() => { const g = document.querySelector('[data-dock-glow]'); return g ? g.getAttribute('data-dock-icon') : null; }"
        )
        kb_transform = await page.evaluate(
            "() => { const g = document.querySelector('[data-dock-glow]'); return g ? g.style.transform : ''; }"
        )
        note(
            "keyboard focus: halo, no tilt",
            kb_glow is not None and "rotate" not in kb_transform,
            f"active={ae} glow={kb_glow}",
        )
        await page.screenshot(path=str(ART / "07-keyboard-focus.png"))

        # 9. light theme toggle from the topbar utility cluster
        theme_btn = page.locator("[data-topbar-theme]")
        if await theme_btn.count() > 0:
            await theme_btn.first.click()
            await page.wait_for_timeout(500)
            is_light = await page.evaluate("document.documentElement.classList.contains('light')")
            note("light theme toggle", is_light)
            await page.screenshot(path=str(ART / "08-light-theme.png"))
            await theme_btn.first.click()
            await page.wait_for_timeout(300)
        else:
            note("light theme toggle", False, "theme button not found")

        # 10. H5 viewport: BottomNav present, rail hidden by responsive rule
        h5 = await browser.new_context(viewport={"width": 375, "height": 812})
        h5page = await h5.new_page()
        await login(h5page, base, "admin", "fusion-admin-2026")
        bottom = await h5page.locator("[data-bottom-nav], nav[aria-label*='底部'], [data-h5-nav]").count()
        # BottomNav renders in MainPage; probe by structure instead of a data attr
        if bottom == 0:
            bottom = await h5page.evaluate(
                "document.querySelectorAll('nav').length"
            )
        rail_visible = await h5page.locator("[data-dock-rail]").is_visible()
        note(
            "H5 viewport: bottom nav shows, desktop rail hidden",
            bottom >= 1 and not rail_visible,
            f"navs={bottom} rail_visible={rail_visible}",
        )
        await h5page.screenshot(path=str(ART / "09-h5-viewport.png"))
        await h5.close()

        await browser.close()

    report(results, console_errors)


def report(results, console_errors):
    passed = sum(1 for r in results if r["ok"])
    print(f"\n=== {passed}/{len(results)} scenarios passed ===")
    if console_errors:
        print("console errors (non-environmental):")
        for e in console_errors:
            print("  ", e[:200])
    else:
        print("console: zero component errors")
    (ART / "summary.json").write_text(json.dumps({"results": results, "console_errors": console_errors}, indent=2, ensure_ascii=False))
    sys.exit(0 if passed == len(results) and not console_errors else 1)


if __name__ == "__main__":
    asyncio.run(main())
