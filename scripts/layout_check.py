"""Layout check across many real screen sizes (added 30 Nov after a laptop at 125% Windows scaling showed the
kiosk's bottom bar covering the demo button).

For every screen size x every screen/state it checks, in a real Chromium:
  1. no sideways scrolling (page width fits the window);
  2. every visible button, link and input can actually be clicked: the point at its centre (after scrolling it
     into view) hits the element itself, not something drawn on top of it;
  3. no two buttons overlap each other.

Run after `npm run build`:  python scripts/layout_check.py
Starts its own server on port 8096 with a throw-away database.
"""
import os, subprocess, sys, tempfile, time, urllib.request, json
sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8096
BASE = f"http://127.0.0.1:{PORT}"

# CSS-pixel window sizes. Laptops: Chrome window inside the screen, at 100 / 125 / 150 % Windows scaling.
SIZES = [
    (375, 667), (375, 812), (390, 844), (412, 915), (768, 1024), (820, 1180), (1024, 768), (1080, 1920),
    (1280, 585), (1280, 720), (1280, 800), (1366, 657), (1366, 768), (1440, 789), (1440, 900),
    (1536, 730), (1536, 866), (1600, 789), (1680, 950), (1920, 969), (1920, 1080), (2560, 1300),
]

HEAR = """async (texts) => {
  const wait = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await new Promise(r => setTimeout(r, 50)); } return false; };
  for (const t of texts) {
    const ok = await wait(() => window.__parchiListening && window.__parchiListening());
    if (!ok) return 'not listening before: ' + t;
    window.__parchiHear(t);
    await new Promise(r => setTimeout(r, 250));
  }
  return 'ok';
}"""

AUDIT = """() => {
  const out = [];
  const W = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > W + 1) out.push('page scrolls sideways: ' + document.documentElement.scrollWidth + ' > ' + W);
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[aria-hidden="true"]'); };
  const els = [...document.querySelectorAll('button, a[href], input, select, textarea')].filter(vis).filter(e => !e.closest('iframe'));
  const name = (e) => (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] + ' ' : '') + '"' + (e.innerText || e.value || e.getAttribute('aria-label') || '').trim().slice(0, 30).replace(/\\s+/g, ' ') + '"';
  for (const e of els) {
    e.scrollIntoView({ block: 'center', inline: 'center' });
    const r = e.getBoundingClientRect();
    const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 2), y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 2);
    const hit = document.elementFromPoint(x, y);
    if (!hit || !(hit === e || e.contains(hit) || hit.contains(e) && hit.tagName === 'LABEL')) out.push('covered: ' + name(e) + ' by ' + (hit ? (hit.className || hit.tagName) : 'nothing'));
    if (r.right > W + 1 || r.left < -1) out.push('off screen sideways: ' + name(e));
  }
  window.scrollTo(0, 0);
  const btns = els.filter(e => e.tagName === 'BUTTON' || e.tagName === 'A');
  for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
    const a = btns[i], b = btns[j];
    if (a.contains(b) || b.contains(a)) continue;
    const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
    const ix = Math.min(p.right, q.right) - Math.max(p.left, q.left), iy = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
    if (ix > 2 && iy > 2) out.push('overlap: ' + name(a) + ' and ' + name(b));
  }
  return out;
}"""


def main():
    from playwright.sync_api import sync_playwright
    data = tempfile.mkdtemp(prefix="parchi-layout-")
    env = dict(os.environ, PORT=str(PORT), DATA_DIR=data, SEED_DEMO="1", SARVAM_API_KEY="", CLERK_PIN="")
    server = subprocess.Popen(["node", "server/dist/server/src/index.js"], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    for _ in range(60):
        try:
            urllib.request.urlopen(BASE + "/api/health"); break
        except Exception:
            time.sleep(0.25)
    problems = {}
    checked = 0
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            for (w, h) in SIZES:
                ctx = b.new_context(viewport={"width": w, "height": h})
                page = ctx.new_page()

                def audit(label):
                    nonlocal checked
                    page.wait_for_function("document.querySelectorAll('button, a[href]').length > 0", timeout=8000)
                    page.wait_for_timeout(300)
                    checked += 1
                    found = page.evaluate(AUDIT)
                    if page.evaluate("document.querySelectorAll('button, a[href]').length") == 0:
                        found.append("no controls on screen (page did not render)")
                    for p in found:
                        problems.setdefault(f"{label}: {p}", []).append(f"{w}x{h}")

                def kiosk(steps, label, after=None):
                    page.goto(BASE + "/kiosk?test=1")
                    page.click(".start")
                    if steps:
                        r = page.evaluate(HEAR, steps)
                        if r != "ok":
                            problems.setdefault(f"{label}: could not reach state ({r})", []).append(f"{w}x{h}")
                            return
                    if after:
                        after()
                    audit(label)

                for path in ["/", "/clerk", "/queue", "/dashboard"]:
                    page.goto(BASE + path)
                    audit(path)
                page.goto(BASE + "/kiosk?test=1")
                audit("kiosk idle")
                page.click(".fast button >> nth=0"); audit("kiosk type form")
                page.goto(BASE + "/kiosk?test=1"); page.click(".fast button >> nth=1"); audit("kiosk ABHA panel")
                kiosk([], "kiosk language")
                kiosk(["हिंदी", "हाँ", "नहीं"], "kiosk intro")
                kiosk(["हिंदी", "हाँ", "नहीं", "मेरा नाम कमला देवी है"], "kiosk ask age (number pad)")
                kiosk(["हिंदी", "हाँ", "नहीं", "मेरा नाम कमला देवी है उम्र बासठ साल गांव बरहज तीन दिन से पेट में दर्द"], "kiosk read-back")
                kiosk(["हिंदी", "हाँ", "नहीं", "मेरा नाम कमला देवी है उम्र बासठ साल गांव पथरदेवा तीन दिन से पेट में दर्द", "हाँ"], "kiosk village choice")
                kiosk(["हिंदी", "हाँ", "हाँ"], "kiosk emergency")
                page.goto(BASE + "/kiosk?test=1"); page.click(".help"); audit("kiosk help")
                page.goto(BASE + "/kiosk?demo=1")
                page.wait_for_timeout(600)
                audit("demo")
                ctx.close()
            b.close()
    finally:
        server.terminate()
    print(f"checked {checked} screens at {len(SIZES)} sizes")
    if not problems:
        print("PASS no covered, overlapping or off-screen controls, no sideways scroll")
        return 0
    for k, v in sorted(problems.items()):
        print(f"FAIL {k}  [{', '.join(v)}]")
    return 1


if __name__ == "__main__":
    sys.exit(main())
