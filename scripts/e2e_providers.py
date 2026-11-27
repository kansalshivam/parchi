"""Optional voice providers, end to end in a real browser (Sarvam, Wispr, more languages, fallback).

Run after `npm run build`:  python scripts/e2e_providers.py
A local stand-in plays Sarvam and Wispr (no keys, no network, no credit): it returns scripted transcripts, a
short silent WAV for speech, and "[ta-IN] ..." for translations. Chromium uses its fake microphone.
This proves Parchi's own code paths; it does NOT prove Sarvam's or Wispr's real accuracy.
"""
import base64, io, json, os, shutil, struct, subprocess, sys, tempfile, threading, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STUB_PORT, APP_PORT = 8096, 8097
fails = []

def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail and not ok else ""))
    if not ok: fails.append(name)

def silent_wav(ms=200, rate=16000):
    n = rate * ms // 1000
    return b"RIFF" + struct.pack("<I", 36 + n * 2) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) + b"data" + struct.pack("<I", n * 2) + b"\0" * (n * 2)

class Stub:
    transcripts: list = []
    log: list = []
    stt_status = 200

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get("content-length", 0)))
        if self.path == "/translate":
            b = json.loads(raw); Stub.log.append(("translate", b["target_language_code"]))
            return self.reply(200, {"translated_text": f"[{b['target_language_code']}] {b['input']}", "source_language_code": "en-IN"})
        if self.path == "/text-to-speech":
            b = json.loads(raw); Stub.log.append(("tts", b["language_code"]))
            return self.reply(200, {"audios": [base64.b64encode(silent_wav()).decode()]})
        if self.path == "/speech-to-text":
            text = raw.decode("latin-1")
            mode = "translate" if 'name="mode"\r\n\r\ntranslate' in text else "codemix"
            lang = text.split('name="language_code"\r\n\r\n')[1].split("\r\n")[0] if 'name="language_code"' in text else "?"
            Stub.log.append(("stt", mode, lang, len(raw)))
            if Stub.stt_status != 200: return self.reply(Stub.stt_status, {"error": {"message": "stub outage", "code": "x"}})
            return self.reply(200, {"transcript": Stub.transcripts.pop(0) if Stub.transcripts else "", "language_code": lang})
        if self.path == "/api/v1/dash/api":
            b = json.loads(raw); wav = base64.b64decode(b["audio"])
            ok = wav[:4] == b"RIFF" and struct.unpack("<I", wav[24:28])[0] == 16000 and struct.unpack("<H", wav[34:36])[0] == 16
            Stub.log.append(("wispr", ok, b.get("language"), self.headers.get("authorization")))
            return self.reply(200, {"id": "x", "text": Stub.transcripts.pop(0) if Stub.transcripts else "", "detected_language": "hi", "total_time": 1, "generated_tokens": 1})
        self.reply(404, {"detail": "no such stub"})

def start_app(env_extra):
    data = tempfile.mkdtemp(prefix="parchi-prov-")
    env = dict(os.environ, PORT=str(APP_PORT), DATA_DIR=data, SEED_DEMO="0", SARVAM_API_KEY="", WISPR_API_KEY="",
               SARVAM_BASE_URL=f"http://127.0.0.1:{STUB_PORT}", WISPR_BASE_URL=f"http://127.0.0.1:{STUB_PORT}")
    env.update(env_extra)
    p = subprocess.Popen(["node", "server/dist/server/src/index.js"], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    for _ in range(80):
        try: urllib.request.urlopen(f"http://127.0.0.1:{APP_PORT}/api/health"); break
        except Exception: time.sleep(0.25)
    return p, data

def stop_app(p, data):
    p.terminate()
    try: p.wait(5)
    except Exception: p.kill()
    shutil.rmtree(data, ignore_errors=True)

def drafts():
    with urllib.request.urlopen(f"http://127.0.0.1:{APP_PORT}/api/drafts") as r: return json.loads(r.read())

def answer_turns(page, n, timeout=20):
    """Each turn: wait until the kiosk listens, let the fake mic record briefly, tap the speak button to finish."""
    for i in range(n):
        page.wait_for_function("document.querySelector('.speak b')?.textContent.match(/सुन रही|Listening/)", timeout=timeout * 1000)
        page.wait_for_timeout(700)
        page.click(".speak")
        page.wait_for_function("!document.querySelector('.speak b')?.textContent.match(/सुन रही|Listening/)", timeout=timeout * 1000)

def run(pw, title, env_extra, script, body):
    Stub.transcripts, Stub.log, Stub.stt_status = list(script), [], 200
    app, data = start_app(env_extra)
    b = pw.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context(permissions=["microphone"], viewport={"width": 1080, "height": 1920})
    page = ctx.new_page()
    try:
        page.goto(f"http://127.0.0.1:{APP_PORT}/kiosk")
        page.wait_for_selector(".start")
        body(page)
    except Exception as e:
        check(f"{title}: ran without error", False, repr(e)[:300])
    finally:
        b.close(); stop_app(app, data)

def main():
    from playwright.sync_api import sync_playwright
    stub = ThreadingHTTPServer(("127.0.0.1", STUB_PORT), Handler)
    threading.Thread(target=stub.serve_forever, daemon=True).start()
    with sync_playwright() as pw:

        def sarvam_hindi(page):
            page.wait_for_selector(".pill:has-text('Sarvam')")
            check("Sarvam: badge shows Sarvam", True)
            page.click(".start")
            answer_turns(page, 5)
            page.wait_for_function("document.querySelector('.sign h2')?.textContent.includes('क्लर्क')", timeout=20000)
            d = drafts()
            check("Sarvam: Hindi flow reaches the clerk", len(d) == 1 and d[0]["fields"]["name"] == "कमला देवी" and d[0]["fields"]["village"] == "भटनी", json.dumps(d)[:200])
            stt = [x for x in Stub.log if x[0] == "stt"]
            check("Sarvam: speech-to-text in codemix mode, Hindi", stt and all(x[1] == "codemix" and x[2] == "hi-IN" and x[3] > 1000 for x in stt), str(stt[:3]))
            check("Sarvam: kiosk spoke through Bulbul", any(x[0] == "tts" for x in Stub.log))
        run(pw, "Sarvam", {"SARVAM_API_KEY": "stub"}, ["हिंदी", "हाँ", "नहीं", "मेरा नाम कमला देवी है उम्र बासठ साल गांव भटनी पेट में दर्द", "हाँ सही है"], sarvam_hindi)

        def wispr(page):
            page.wait_for_selector(".pill:has-text('Wispr')")
            check("Wispr: badge shows Wispr Flow", True)
            page.click(".start")
            answer_turns(page, 5)
            page.wait_for_function("document.querySelector('.sign h2')?.textContent.includes('क्लर्क')", timeout=20000)
            d = drafts()
            check("Wispr: Hindi flow reaches the clerk", len(d) == 1 and d[0]["fields"]["name"] == "रमेश कुमार", json.dumps(d)[:200])
            w = [x for x in Stub.log if x[0] == "wispr"]
            check("Wispr: every clip sent as 16 kHz PCM16 WAV with bearer key and language", w and all(x[1] and x[2] == ["hi"] and x[3] == "Bearer stub" for x in w), str(w[:2]))
        run(pw, "Wispr", {"WISPR_API_KEY": "stub"}, ["हिंदी", "हाँ", "नहीं", "मेरा नाम रमेश कुमार है उम्र 45 साल गांव सलेमपुर बुखार", "हाँ सही है"], wispr)

        def tamil(page):
            page.click(".start")
            page.wait_for_selector(".lang-chip:has-text('தமிழ்')")
            page.click(".lang-chip:has-text('தமிழ்')")
            answer_turns(page, 5)
            page.wait_for_function("document.querySelector('.sign h2')?.textContent.includes('[ta-IN]')", timeout=20000)
            check("Tamil: questions shown and spoken in Tamil (translated)", any(x == ("tts", "ta-IN") for x in Stub.log) and any(x == ("translate", "ta-IN") for x in Stub.log))
            stt = [x for x in Stub.log if x[0] == "stt"]
            check("Tamil: speech turned into English (translate mode, ta-IN)", stt and all(x[1] == "translate" and x[2] == "ta-IN" for x in stt), str(stt[:2]))
            time.sleep(2)
            d = drafts()
            check("Tamil: English parser filled the draft", len(d) == 1 and d[0]["fields"]["name"] == "Murugan" and d[0]["fields"]["age"] == 54, json.dumps(d)[:200])
        run(pw, "Tamil", {"SARVAM_API_KEY": "stub"}, ["yes", "no", "My name is Murugan, age 54, village Bhatni, stomach pain", "man", "yes"], tamil)

        def fallback(page):
            Stub.stt_status = 500
            page.click(".start")
            page.wait_for_function("document.querySelector('.speak b')?.textContent.match(/सुन रही|Listening/)", timeout=20000)
            page.wait_for_timeout(700)
            page.click(".speak")
            page.wait_for_selector(".pill:has-text('बैकअप')", timeout=20000)
            check("Fallback: Sarvam outage switches the kiosk to Chrome speech", True)
        run(pw, "Fallback", {"SARVAM_API_KEY": "stub"}, [], fallback)

    stub.shutdown()
    print(f"\n{'ALL PASS' if not fails else str(len(fails)) + ' FAILED: ' + ', '.join(fails)}")
    sys.exit(1 if fails else 0)

if __name__ == "__main__":
    main()
