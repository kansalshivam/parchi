"""End-to-end check (T031): the built app in a real browser, voice replaced by scripted transcripts.

Run after `npm run build`:  python scripts/e2e.py
Needs Python Playwright (`pip install playwright && playwright install chromium`).
It starts its own server on port 8095 with a throw-away database, so it never touches real data.
"""
import os, subprocess, sys, tempfile, time, urllib.request, urllib.error, json, shutil
sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8095
BASE = f"http://127.0.0.1:{PORT}"
fails = []

def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail and not ok else ""))
    if not ok:
        fails.append(name)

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

def api(path):
    with urllib.request.urlopen(BASE + "/api" + path) as r:
        return json.loads(r.read())

def main():
    from playwright.sync_api import sync_playwright
    data = tempfile.mkdtemp(prefix="parchi-e2e-")
    env = dict(os.environ, PORT=str(PORT), DATA_DIR=data, SEED_DEMO="0", SARVAM_API_KEY="")
    def start():
        p = subprocess.Popen(["node", "server/dist/server/src/index.js"], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
        for _ in range(60):
            try:
                urllib.request.urlopen(BASE + "/api/health"); break
            except Exception:
                time.sleep(0.25)
        return p
    def stop(p):
        p.terminate()
        try: p.wait(5)
        except Exception: p.kill()
    server = start()
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            kiosk = b.new_page(viewport={"width": 1080, "height": 1920})
            clerk = b.new_page(viewport={"width": 1440, "height": 900})
            board = b.new_page(viewport={"width": 1920, "height": 1080})
            clerk.add_init_script("window.print = () => { window.__printed = (window.__printed || 0) + 1; };")
            clerk.goto(BASE + "/clerk"); board.goto(BASE + "/queue")
            kiosk.goto(BASE + "/kiosk?test=1")
            kiosk.click(".start")

            # 1. Happy path with a spoken correction and a village choice
            r = kiosk.evaluate(HEAR, ["हिंदी", "हाँ", "नहीं", "मेरा नाम कमला देवी है उम्र बासठ साल गांव पथरदेवा तीन दिन से पेट में दर्द और उल्टी", "नाम कमला नहीं, कोमल"])
            check("kiosk listens at every step", r == "ok", r)
            h2 = kiosk.text_content(".sign h2") or ""
            check("read-back after correction", "सही है" in h2, h2)
            check("corrected name on the slip", "कोमल" in (kiosk.text_content(".slip") or ""))
            r = kiosk.evaluate(HEAR, ["हाँ सही है"])
            kiosk.wait_for_selector(".choice")
            choices = kiosk.locator(".choice b").all_text_contents()
            check("sound-alike places offered (town Pathardeva, LGD village Pathardewa)", choices[0] == "पथरदेवा" and len(choices) == 3, ascii(choices))
            kiosk.evaluate(HEAR, ["पहला"])
            kiosk.wait_for_function("document.querySelector('.sign h2')?.textContent.includes('क्लर्क')", timeout=8000)
            drafts = api("/drafts")
            mine = [d for d in drafts if d["fields"]["name"] == "कोमल"]
            check("draft reached the server", len(mine) == 1 and mine[0]["fields"]["village"] == "पथरदेवा" and mine[0]["departmentId"] == "medicine", json.dumps(mine)[:200])

            # 2. Clerk sees it live, can replay the patient's voice, and verifies with Enter
            did = mine[0]["id"] if mine else ""
            for _ in range(40):
                if api(f"/drafts/{did}")["audioClips"] >= 5: break
                time.sleep(0.1)
            clips = api(f"/drafts/{did}")["audioClips"]
            check("answers' audio reached the clerk (memory store)", clips >= 5, str(clips))
            clerk.wait_for_selector(".item:has-text('कोमल')", timeout=8000)
            clerk.click(".item:has-text('कोमल')")
            clerk.click("summary:has-text('What the patient said')")
            check("clerk has a replay button", clerk.locator("button.replay").count() == 1)
            clerk.click(".item:has-text('कोमल')")
            clerk.wait_for_timeout(200)
            focused = clerk.evaluate("document.activeElement?.id || document.activeElement?.tagName")
            clerk.keyboard.press("Enter")
            try:
                clerk.wait_for_selector(".printed", timeout=8000)
            except Exception:
                print("DEBUG focused:", focused, "error shown:", clerk.locator(".err").all_text_contents())
                raise
            check("print called once", clerk.evaluate("window.__printed") == 1)
            href = clerk.get_attribute(".printed a[href*='/fhir']", "href") or ""
            with urllib.request.urlopen(BASE + href) as resp:
                fb = json.loads(resp.read())
            check("clerk can download the record as a FHIR R4-shaped Bundle", fb["resourceType"] == "Bundle" and [e["resource"]["resourceType"] for e in fb["entry"]] == ["Organization", "Patient", "Encounter"] and fb["entry"][1]["resource"]["name"][0]["text"] == "कोमल", href)
            token = int(clerk.text_content(".printed .num"))
            try:
                urllib.request.urlopen(f"{BASE}/api/drafts/{did}/audio/0"); gone = False
            except Exception:
                gone = True
            check("audio deleted once the slip is printed", gone)
            check("first token of the day is 1", token == 1, str(token))
            kiosk.wait_for_selector(".token-big", timeout=8000)
            check("kiosk shows the token", kiosk.text_content(".token-big").strip() == str(token))
            said = kiosk.evaluate("window.__parchiSaid.slice(-1)[0]")
            check("kiosk says the token and room", f"{token}" in said and "12" in said, said)

            # 3. Board: call next → shows the token
            clerk.click("summary:has-text('Doctor rooms')")
            clerk.click(".room:has-text('General Medicine') button")
            board.wait_for_selector(".tile.fresh", timeout=8000)
            check("board highlights the called token", str(token) in board.text_content(".tile.fresh"))

            # 4. Emergency by voice at the danger question
            kiosk.click(".btn.primary")  # next patient
            kiosk.click(".start")
            kiosk.evaluate(HEAR, ["हिंदी", "हाँ", "मेरे पिताजी को सीने में बहुत दर्द है"])
            kiosk.wait_for_selector(".kiosk.emergency", timeout=8000)
            check("emergency screen", "इमरजेंसी" in kiosk.text_content(".emergency .big"))
            clerk.wait_for_selector(".item.urgent", timeout=8000)
            check("clerk sees the red alert", clerk.locator(".item.urgent").count() >= 1)
            q = api("/queue")
            check("emergency never on the board", all(d["nowCalling"] in (None, token) for d in q))

            # 5. Typed path with a danger sign still goes to Emergency
            kiosk.click(".emergency .btn")
            kiosk.click(".fast button >> nth=0")
            kiosk.fill("form label:has-text('नाम') input", "Ram Prasad")
            kiosk.fill("form label:has-text('तकलीफ़') input", "chest pain since morning")
            kiosk.click("form .btn.primary")
            kiosk.wait_for_selector(".kiosk.emergency", timeout=8000)
            check("typed danger sign goes to Emergency", True)

            # 6. Judge demo: a scripted patient through the real kiosk, the real clerk screen beside it
            dctx = b.new_context(viewport={"width": 1600, "height": 1000})
            dctx.add_init_script("window.print = () => { window.__printed = (window.__printed || 0) + 1; };")
            demo = dctx.new_page()
            demo.goto(BASE + "/kiosk?demo=1")
            demo.wait_for_selector(".demo-btn, .demo-tag")
            # opened after a click (launcher) the demo starts by itself; opened cold it waits for the button
            if demo.locator(".demo-tag").count() == 0:
                demo.click(".demo-btn")
            t0 = time.time()
            demo.wait_for_selector(".demo-tag", timeout=5000)
            check("demo is labelled as a demo", "DEMO" in demo.text_content(".demo-tag") and "Scripted voice" in demo.text_content(".demo-bar"))
            demo.wait_for_function("document.querySelector('.heard q')?.textContent.includes('कमल देवी नहीं')", timeout=60000)
            check("demo shows the scripted words as heard (incl. the spoken correction)", True)
            demo.wait_for_selector(".token-big", timeout=90000)
            secs = time.time() - t0
            dtok = demo.text_content(".token-big").strip()
            check(f"demo reaches the token through the real flow ({secs:.0f} s)", dtok.isdigit() and secs < 100, f"{dtok} {secs:.0f}s")
            frame = demo.frame_locator("iframe")
            check("clerk panel showed the demo note and printed the token", dtok in (frame.locator(".printed").text_content(timeout=5000) or ""))
            check("no print dialog in the demo", demo.frames[1].evaluate("window.__printed || 0") == 0)
            said = demo.evaluate("window.__parchiSaid.slice(-1)[0]")
            check("demo speaks the token", dtok in said, said)
            dctx.close()

            # 7. Network drop (PRD rule 8): server stopped while the kiosk sends; draft kept, resent once, token arrives
            nctx = b.new_context(viewport={"width": 1080, "height": 1920})
            net = nctx.new_page()
            net.goto(BASE + "/kiosk?test=1")
            net.click(".start")
            r = net.evaluate(HEAR, ["हिंदी", "हाँ", "नहीं", "मेरा नाम सुनीता देवी है उम्र चालीस साल गांव पथरदेवा दो दिन से बुखार", "हाँ सही है"])
            net.wait_for_selector(".choice")
            stop(server)
            net.evaluate(HEAR, ["पहला"])
            net.wait_for_selector(".heard.offline", timeout=15000)
            box = net.evaluate("JSON.parse(localStorage.getItem('parchi.outbox.v1') || '[]')")
            check("server down: kiosk keeps the draft (text only) and says the clerk will call", len(box) == 1 and box[0]["body"]["fields"]["name"] == "सुनीता देवी" and "audio" not in json.dumps(box), json.dumps(box)[:200])
            check("server down: spoken line is honest (saved, not 'sent')", "नेटवर्क" in net.evaluate("window.__parchiSaid.slice(-1)[0]"))
            time.sleep(6)  # at least one failed retry while the server is down
            server = start()
            mine = []
            for _ in range(60):
                mine = [d for d in api("/drafts") if d["fields"]["name"] == "सुनीता देवी"]
                if mine: break
                time.sleep(0.25)
            check("server back: the kept draft arrives by itself", len(mine) == 1, str(len(mine)))
            time.sleep(6)  # another retry round must not create a second copy
            check("resent with the same clientId: exactly one copy", len([d for d in api("/drafts") if d["fields"]["name"] == "सुनीता देवी"]) == 1 and mine[0]["clientId"] == box[0]["clientId"])
            check("outbox emptied once it arrived", net.evaluate("localStorage.getItem('parchi.outbox.v1')") is None)
            req = urllib.request.Request(f"{BASE}/api/drafts/{mine[0]['id']}/verify", data=b"{}", headers={"content-type": "application/json"}, method="POST")
            with urllib.request.urlopen(req) as resp:
                ntok = json.loads(resp.read())["token"]
            net.wait_for_selector(".token-big", timeout=20000)
            check("token reaches the kiosk after reconnecting", net.text_content(".token-big").strip() == str(ntok))
            nctx.close()

            # 8. Optional clerk PIN: same data, server restarted with CLERK_PIN
            stop(server)
            env["CLERK_PIN"] = "4826"
            server = start()
            pctx = b.new_context(viewport={"width": 1440, "height": 900})
            pc = pctx.new_page()
            pc.goto(BASE + "/clerk")
            pc.wait_for_selector(".pin-gate", timeout=8000)
            check("PIN set: the counter asks for the PIN, no patient shown", pc.locator(".item").count() == 0)
            pc.fill("#pin", "1111"); pc.click(".pin-gate button")
            pc.wait_for_selector(".pin-gate .err", timeout=5000)
            check("wrong PIN is refused", "Wrong PIN" in pc.text_content(".pin-gate .err"))
            pc.fill("#pin", "4826"); pc.click(".pin-gate button")
            pc.wait_for_selector(".clerk-grid", timeout=8000)
            check("right PIN opens the counter", pc.locator(".pin-gate").count() == 0)
            pb = pctx.new_page(); pb.goto(BASE + "/queue")
            pb.wait_for_selector(".tile", timeout=8000)
            check("queue board still open without the PIN", pb.locator(".tile").count() > 0)
            try:
                urllib.request.urlopen(BASE + "/api/drafts"); locked = False
            except urllib.error.HTTPError as e:
                locked = e.code == 401
            check("patient list API locked without the PIN", locked)
            pctx.close()
            b.close()
    finally:
        stop(server)
        shutil.rmtree(data, ignore_errors=True)
    print(f"\n{'ALL PASS' if not fails else str(len(fails)) + ' FAILED: ' + ', '.join(fails)}")
    sys.exit(1 if fails else 0)

if __name__ == "__main__":
    main()
