#!/usr/bin/env python3
"""Take the screenshots for /docs and record where every explained element sits on them.

Run it against the local stack with sample data, never against the live site:
    cd web && npm run dev            (needs the demo accounts in .env.development.local)
    uv run --with playwright --with pillow python scripts/docs-shots.py [shot id ...]

It writes web/src/assets/docs/<id>.webp and updates web/src/lib/docs/shots.json. The pages number the elements
from that file and take their texts from web/src/lib/explain, so run it again when a screen changes.
DOCS_SWAP may name a JSON file with [pattern, text] pairs. They replace test names in what the page receives.
A pair without a text leaves out the list rows that have a value matching the pattern.
"""
import io
import json
import os
import re
import sys
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent / "web/src"
BASE = os.environ.get("DOCS_BASE", "http://127.0.0.1:3001")
if not re.match(r"http://(127\.0\.0\.1|localhost)[:/]", BASE):
    sys.exit("DOCS_BASE must be a local address: the live site shows real students.")
PAIRS = [(re.compile(a), b) for a, b in json.loads(Path(os.environ["DOCS_SWAP"]).read_text())] if os.environ.get("DOCS_SWAP") else []
CHROME = os.environ.get("DOCS_CHROME")
SWAP, DROP = [(a, b) for a, b in PAIRS if b is not None], [a for a, b in PAIRS if b is None]
WIDTH, SCALE = 1280, 1.5

# The explained elements inside the picture, one per explanation, each with a free place for its number.
# An element that repeats, such as a button in every row, is marked on the row where its number covers the least.
MARKS = """([x0, y0, x1, y1, only]) => {
  const SIZE = 29;
  const dialog = [...document.querySelectorAll('[role=dialog], dialog[open]')].filter(e => e.getClientRects().length).pop();
  const folded = e => { const d = e.parentElement?.closest('details:not([open])'); return d && !e.closest('summary'); };
  const inPage = e => !folded(e) && (dialog ? dialog.contains(e) : !e.closest('footer'));
  const rect = e => {
    if (e.getClientRects().length) return e.getBoundingClientRect();
    const r = document.createRange(); r.selectNodeContents(e);
    return r.getClientRects().length ? r.getBoundingClientRect() : null;
  };
  const cut = b => ({ l: Math.max(b.left, x0), t: Math.max(b.top, y0), r: Math.min(b.right, x1), d: Math.min(b.bottom, y1) });
  const places = new Map();
  for (const e of document.querySelectorAll('[data-explain]')) {
    const key = e.dataset.explain;
    if (only && !only.some(start => key.startsWith(start))) continue;
    if (!inPage(e) || getComputedStyle(e).visibility === 'hidden' || (places.get(key)?.length ?? 0) >= 6) continue;
    const b = rect(e);
    if (!b || b.width < 4 || b.height < 4) continue;
    const c = cut(b);
    // Mostly inside the picture, or a large area that starts in it.
    if (c.r - c.l < Math.min(b.width, 40) || c.d - c.t < Math.min(b.height * 0.8, 60)) continue;
    const hit = document.elementFromPoint(Math.min((c.l + c.r) / 2, innerWidth - 1), Math.min(c.t + Math.min((c.d - c.t) / 2, 20), innerHeight - 1));
    if (hit && !e.contains(hit) && !hit.contains(e) && !hit.closest('label')) continue;
    places.set(key, [...(places.get(key) ?? []), c]);
  }
  // What a number must not cover: words and icons.
  const ink = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.data.trim() || !node.parentElement || getComputedStyle(node.parentElement).visibility === 'hidden') continue;
    const r = document.createRange(); r.selectNodeContents(node);
    for (const b of r.getClientRects()) if (b.width > 1 && b.bottom > y0 && b.top < y1) ink.push(b);
  }
  for (const e of document.querySelectorAll('svg, img, input, select, textarea')) {
    const b = e.getBoundingClientRect();
    if (b.width < 60 && b.width > 1 && b.bottom > y0 && b.top < y1) ink.push(b);
  }
  const over = (x, y, b) => Math.max(0, Math.min(x + SIZE / 2, b.right) - Math.max(x - SIZE / 2, b.left)) *
    Math.max(0, Math.min(y + SIZE / 2, b.bottom) - Math.max(y - SIZE / 2, b.top));
  const taken = [];
  const area = ([, list]) => (list[0].r - list[0].l) * (list[0].d - list[0].t);
  for (const [key, list] of [...places].sort((a, b) => area(a) - area(b))) {
    let best = null;
    list.forEach((c, row) => {
      const o = SIZE * 0.42, midX = (c.l + c.r) / 2, midY = (c.t + c.d) / 2;
      const spots = [[c.l - o, c.t - o, 0], [c.l - o, midY, 1], [c.l, c.t - o, 2], [c.r + o, c.t - o, 3], [c.r + o, midY, 3], [midX, c.t - o, 5], [c.l - o, c.d + o, 6],
        [midX, c.d + o, 7], [c.r, c.d + o, 7], [c.r - SIZE, midY, 9], [c.l + (c.r - c.l) / 4, c.t - o, 6], [c.l + (c.r - c.l) * 0.75, c.t - o, 6]];
      for (const [x, y, dislike] of spots) {
        if (x < x0 + SIZE / 2 || x > x1 - SIZE / 2 || y < y0 + SIZE / 2 || y > y1 - SIZE / 2) continue;
        let cost = dislike * 4 + row * 6;
        for (const b of ink) cost += over(x, y, b);
        for (const m of taken) {
          const near = Math.hypot(m.x - x, m.y - y);
          if (near < SIZE + 3) cost += 900 + (SIZE + 3 - near) * 60;
        }
        if (!best || cost < best.cost) best = { cost, x, y, c, key };
      }
    });
    if (best) taken.push(best);
  }
  // Number them the way people read: line by line.
  const lines = [];
  for (const m of taken.sort((a, b) => a.y - b.y)) {
    const line = lines.find(l => Math.abs(l[0].y - m.y) < 18);
    if (line) line.push(m); else lines.push([m]);
  }
  return lines.flatMap(line => line.sort((a, b) => a.x - b.x))
    .map(({ key, x, y, c }) => ({ key, at: [x - x0, y - y0], box: [c.l - x0, c.t - y0, c.r - c.l, c.d - c.t] }));
}"""


def press(name, role="button"):
    """Press the first button (or link, tab) whose name matches."""
    return lambda page: page.get_by_role(role, name=re.compile(name)).first.click()


def explained(key, part=""):
    """Press the first element that has this explanation."""
    return lambda page: page.locator(f"[data-explain='{key}'] {part}".strip()).filter(visible=True).first.click()


def reveal(key):
    """Scroll until the element with this explanation is at the top, below the header."""
    return lambda page: page.locator(f"[data-explain='{key}']").filter(visible=True).first.evaluate(
        "e => scrollTo(0, e.getBoundingClientRect().top + scrollY - 84)")


def reveal_in_dialog(key, block="center"):
    return lambda page: page.locator(f"[role=dialog] [data-explain='{key}'], dialog [data-explain='{key}']").first.evaluate(
        f"e => e.scrollIntoView({{ block: '{block}' }})")


SEARCH = "/browse?q=SE-315"
BAR = {"header": True, "height": 90, "only": ["header.", "nav./", "focus."]}
# id: (address, steps, options). "who" is the demo account, "" for a visitor. The student account also has the staff roles,
# so "admin" is only for screens about somebody else's files.
SHOTS = {
    "home": ("/", [], {"who": "", "motion": True}),
    "header-out": ("/schools", [], {**BAR, "who": ""}),
    "schools": ("/schools", [], {"who": ""}),
    "sign-in": ("/auth", [], {"who": ""}),
    "create-account": ("/auth", [press("Create account", "tab")], {"who": ""}),
    "forgot-password": ("/auth", [press("Forgot password")], {"who": ""}),
    "header": ("/schools", [], BAR),
    "account-menu": ("/schools", [explained("header.account")], {**BAR, "height": 440}),
    "bell": ("/schools", [explained("header.notifications")], {**BAR, "height": 560}),
    "dashboard": ("/dashboard", [], {}),
    "dashboard-activity": ("/dashboard", [reveal("dashboard.downloads")], {}),
    "browse": (SEARCH, [], {}),
    "browse-filters": ("/browse?school=SEECS", [press("More filters")], {}),
    "file": (SEARCH, [explained("browse.openTitle")], {}),
    "file-report": (SEARCH, [explained("browse.openTitle"), reveal_in_dialog("drawer.report"), explained("drawer.report", "summary"), reveal_in_dialog("drawer.report", "end")], {"who": "admin"}),
    "course": (SEARCH, [explained("browse.courseLink")], {}),
    "public-profile": (SEARCH, [explained("browse.uploader")], {}),
    "upload": ("/contribute", [], {}),
    "upload-file": ("/contribute", [reveal("contribute.title")], {}),
    "upload-request": ("/contribute", [explained("request.summary"), reveal("request.form")], {}),
    "profile": ("/profile", [], {}),
    "profile-bookmarks": ("/profile?tab=bookmarks", [reveal("profile.library")], {}),
    "profile-uploads": ("/profile?tab=uploads", [reveal("profile.library")], {}),
    "upload-status": ("/profile?tab=uploads", [explained("profile.viewStatus"), reveal("profile.library")], {}),
    "profile-requests": ("/profile?tab=requests", [reveal("profile.library")], {}),
    "settings": ("/settings", [], {}),
    "settings-account": ("/settings", [reveal("settings.account")], {}),
    "notifications": ("/notifications", [], {}),
    "review-queue": ("/review", [], {}),
    "review-file": ("/review", [press("CS-107 Assignment", "link")], {}),
    "review-decision": ("/review", [press("CS-107 Assignment", "link"), reveal("review.res-waiting")], {}),
    "review-catalogue": ("/review/catalogue", [], {}),
    "review-request": ("/review/catalogue", [press("^Review ")], {}),
    "review-reports": ("/review/reports", [], {"who": "admin"}),
    "flagged-accounts": ("/review/accounts", [], {}),
    "flagged-account": ("/review/accounts", [press("^Open ")], {}),
    "admin": ("/admin", [], {}),
    "admin-campuses": ("/admin/campuses", [], {}),
    "admin-schools": ("/admin/schools", [], {}),
    "admin-programmes": ("/admin/programmes", [], {}),
    "admin-courses": ("/admin/courses", [], {}),
    "admin-course-edit": ("/admin/courses", [press("^Edit ")], {}),
    "admin-offerings": ("/admin/offerings", [], {}),
    "admin-instructors": ("/admin/instructors", [], {}),
    "admin-terms": ("/admin/terms", [], {}),
    "admin-tags": ("/admin/tags", [], {}),
    "admin-types": ("/admin/resource-types", [], {}),
    "admin-domains": ("/admin/domains", [], {}),
    "admin-users": ("/admin/users", [], {}),
    "admin-user": ("/admin/users", [press("^Manage "), lambda page: page.locator("[role=dialog] summary, dialog summary").last.click()], {}),
    "admin-roles": ("/admin/roles", [], {}),
    "admin-role": ("/admin/roles", [press("^View Moderator|^Open ")], {}),
    "admin-support": ("/admin/support", [], {}),
    "admin-support-request": ("/admin/support", [press("^(Review|View)$")], {}),
    "admin-suspensions": ("/admin/suspensions", [], {}),
    "admin-suspension": ("/admin/suspensions", [press("^Review ")], {}),
    "admin-escalated": ("/admin/escalated", [], {}),
    "admin-hidden": ("/admin/hidden", [], {}),
    "admin-settings": ("/admin/settings", [press("^Edit ")], {}),
    "admin-audit": ("/admin/audit", [], {}),
    "admin-searches": ("/admin/no-result-queries", [], {}),
}


def without_test_rows(value):
    if isinstance(value, dict):
        return {key: without_test_rows(item) for key, item in value.items()}
    if not isinstance(value, list):
        return value
    names = lambda row: [str(row[key]) for key in ("name", "code", "abbreviation", "domain", "title") if row.get(key)] if isinstance(row, dict) else []
    return [without_test_rows(row) for row in value if not any(drop.match(name) for drop in DROP for name in names(row))]


def swap(route):
    try:
        response = route.fetch()
    except Exception:  # the page moved on
        return
    if "json" not in response.headers.get("content-type", ""):
        return route.fulfill(response=response)
    text = response.text()
    if DROP:
        text = json.dumps(without_test_rows(json.loads(text)), ensure_ascii=False)
    for pattern, new in SWAP:
        text = pattern.sub(new, text)
    route.fulfill(response=response, body=text)


def loaded(page):
    """Wait until no placeholder for loading data is left."""
    page.wait_for_load_state("networkidle")
    page.wait_for_function("() => ![...document.querySelectorAll('main .skeleton, [role=dialog] .skeleton')].some(e => e.getClientRects().length)", timeout=45000)
    page.wait_for_timeout(500)


def take(page, name, address, steps, options):
    page.goto(BASE + address, timeout=90000)
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(1800)
    loaded(page)
    for step in steps:
        step(page)
        page.wait_for_timeout(1400)
        loaded(page)
    page.mouse.move(2, 2)
    dialog = page.evaluate("[...document.querySelectorAll('[role=dialog], dialog[open]')].some(e => e.getClientRects().length)")
    top = 0 if options.get("header") or dialog else 65
    bottom = page.evaluate("""() => { const f = document.querySelector('footer'); const d = document.querySelector('[role=dialog], dialog[open]');
      return d && d.getClientRects().length ? innerHeight : Math.min(innerHeight, f ? f.getBoundingClientRect().top : innerHeight); }""")
    bottom = min(bottom, top + options.get("height", 10000))
    clip = [0, top, WIDTH, round(bottom), options.get("only")]
    marks = page.evaluate(MARKS, clip)
    png = page.screenshot(clip={"x": 0, "y": top, "width": WIDTH, "height": clip[3] - top})
    image = Image.open(io.BytesIO(png)).convert("RGB")
    if not marks:
        raise RuntimeError("nothing explained on the picture")
    data = io.BytesIO()
    image.save(data, "webp", quality=78, method=6)
    height = clip[3] - top
    percent = lambda value, whole: round(100 * value / whole, 2)
    print(f"{name}: {len(marks)} elements, {WIDTH}x{height}", flush=True)
    place = lambda x, y: [percent(x, WIDTH), percent(y, height)]
    return data.getvalue(), [{"key": m["key"], "at": place(*m["at"]), "box": place(*m["box"][:2]) + place(*m["box"][2:])} for m in marks]


def main():
    wanted = sys.argv[1:] or list(SHOTS)
    target = ROOT / "lib/docs/shots.json"
    shots = json.loads(target.read_text()) if target.exists() else {}
    failed, pictures = [], {}
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
        for who, motion in (("", True), ("", False), ("student", False), ("admin", False)):
            names = [name for name in wanted if (SHOTS[name][2].get("who", "student"), bool(SHOTS[name][2].get("motion"))) == (who, motion)]
            if not names:
                continue
            context = browser.new_context(viewport={"width": WIDTH, "height": 900}, device_scale_factor=SCALE,
                                          reduced_motion="no-preference" if motion else "reduce")
            # The development badge of Next.js is not part of the site.
            context.add_init_script("addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = 'nextjs-portal{display:none!important}'; document.head.append(s); })")
            if PAIRS:
                context.route("**/api/v1/**", swap)
            page = context.new_page()
            if who:
                page.goto(f"{BASE}/dashboard?demo={who}", timeout=90000)
                page.wait_for_timeout(9000)
            else:
                page.goto(BASE, timeout=90000)
                page.evaluate("localStorage.setItem('nustverse.devDemoAs', 'off')")
            for name in names:
                try:
                    pictures[name], shots[name] = take(page, name, *SHOTS[name])
                except Exception as error:
                    failed.append(name)
                    print(f"{name}: FAILED {str(error)[:200]}", flush=True)
            context.close()
        browser.close()
    # Written at the end: a file that changes during the run makes the development server rebuild the open page.
    (ROOT / "assets/docs").mkdir(exist_ok=True)
    for name, picture in pictures.items():
        (ROOT / f"assets/docs/{name}.webp").write_bytes(picture)
    lines = ",\n".join(f'  "{name}": [\n' + ",\n".join(f"    {json.dumps(mark)}" for mark in shots[name]) + "\n  ]"
                       for name in SHOTS if name in shots)
    target.write_text("{\n" + lines + "\n}\n")
    if failed:
        sys.exit("Not taken: " + ", ".join(failed))


main()
