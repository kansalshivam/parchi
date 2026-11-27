# Parchi: say it, the OPD slip prints

**Parchi** (पर्ची, the paper OPD slip) is a voice-first registration kiosk for Indian government hospitals.
A walk-in patient, or the family member with them, presses one big button and says their name, age, village and
problem in Hindi or English. The kiosk reads it back, takes spoken corrections, suggests the department, and sends
danger signs straight to Emergency. A clerk checks the details and prints a strictly sequential token. A public queue
board and the superintendent's dashboard update live.

It is built for the patients the QR route (ABHA Scan & Share) leaves in the counter queue: elderly people, people who
cannot read or type, people without a smartphone, patients from other states.

![Kiosk on a wall tablet, asking which village](docs/screens/kiosk-tablet.png)

## Start it (one command, no keys needed)

```bash
git clone <this repo> parchi
cd parchi
docker compose up --build
```

Open **http://localhost:8090** and pick a screen. For a demo, open **/kiosk** and **/clerk** side by side in Chrome.

| Screen | URL | Who uses it |
|---|---|---|
| Kiosk | `/kiosk` | Patient or family member, by voice (touch and typing also work) |
| Clerk counter | `/clerk` | Registration clerk: check, fix, verify, print the token |
| Queue board | `/queue` | The TV in the waiting hall (press "आवाज़ चालू करें" once to allow sound) |
| Dashboard | `/dashboard` | Medical Superintendent: today's demand by department |

**Voice needs Chrome or Edge** (they include speech recognition). Allow the microphone when asked. In other
browsers the kiosk says so and the patient can touch and type instead. The app adds a few demo registrations
(marked "demo") on first start so the board and dashboard are not empty; set `SEED_DEMO=0` to turn that off.

Without Docker: Node 22.13+ (`node:sqlite`), then `npm ci`, `npm run build`, `npm start`.

## What works (end to end)

1. **Kiosk:** language (Hindi / English) → consent line → "any urgent problem?" → one sentence with name, age,
   village and problem → follow-up questions only for what is missing (3 tries, then "the clerk will ask") →
   read-back → "yes", or a spoken correction like *"naam Kamla nahi, Komal"* → village confirmed against the
   district list (two close matches: "Barhaj or Barhalganj?") → department suggestion → sent to the clerk →
   the kiosk says the token number and room when the clerk prints.
2. **Danger signs at any step** (chest pain, breathing trouble, fainting, stroke signs, heavy bleeding, pregnancy
   bleeding, seizure, poisoning or snake bite, serious injury, a child in danger) → a red "Go to Emergency now"
   screen, spoken twice, and a red alert pinned on the clerk's screen. These rules are fixed word lists, not AI, and
   the server checks again everything the patient said.
3. **Clerk:** unsure fields come first and are marked "Check" or "Ask the patient"; inline edit; department select;
   ▶ replays the patient's own voice; Enter verifies and prints an A6 or 80 mm slip with token, room, QR (token reference only) and the Patient Welfare
   Officer line.
4. **Tokens:** strictly in order per day (Asia/Kolkata), assigned only by the server inside one database
   transaction. 100 parallel verifies give 100 different, gap-free tokens (tested). Reprints give the same token.
5. **Queue board:** now calling and next three per room; a new call chimes and is spoken twice in Hindi.
   Emergency patients never appear on it.
6. **Dashboard:** registrations, median time at the kiosk, emergencies, the share where the clerk had to ask,
   registrations by department, languages, and a suggestion when one department's queue is far above the rest.
7. **Other ways in:** "Type instead" form with on-screen keys (a floor kiosk has no keyboard: number pad for age and
   mobile, letters for name and problem, village suggestions as you type; still checked for danger signs), a touch
   number pad when the kiosk asks the age, the clerk help button, and an
   "ABHA app? Scan QR" panel that points smartphone users to the hospital's existing Scan & Share route.

## Voice: what it uses, and what happens if it costs money or stops

| Part | Default (free, no key) | Optional | If it fails or costs too much |
|---|---|---|---|
| Speech to text | Chrome / Edge Web Speech API (hi-IN, en-IN) | Sarvam Saaras v4, `codemix`, with the district's village names as `keyterms` | Any Sarvam error switches the kiosk to browser speech for the session; touch and typing always work; the clerk is the final check |
| Text to speech | Browser `speechSynthesis` | Sarvam Bulbul v3 (lines cached, so fixed prompts are paid for once) | Falls back to browser voice |
| Understanding | Rule-based parser in the browser (Hindi numbers, Hinglish, family speakers) | none needed | Works offline; read-back and the clerk catch mistakes |
| Danger signs | Fixed rules, checked twice (kiosk + server) | never AI | Always on |

Sarvam is used only when `SARVAM_API_KEY` is set on the server (the key never reaches the browser). Without it the
voice routes answer `501 KEY_NOT_SET` and the kiosk shows "Chrome आवाज़". A daily cap (`SARVAM_DAILY_CAP`) stops a
stuck kiosk from using up the credit.

| Setting | Default | What it does |
|---|---|---|
| `SARVAM_API_KEY` | empty | Turns on Sarvam speech |
| `SARVAM_TTS_MODEL` / `SARVAM_TTS_SPEAKER` | `bulbul:v3` / `shubh` | Sarvam voice (a speaker must belong to its model) |
| `SARVAM_DAILY_CAP` | 1500 | Sarvam calls per day |
| `SEED_DEMO` | 1 | Demo registrations on first start each day |
| `HOSPITAL_NAME`, `HOSPITAL_NAME_HI` | District Hospital, Deoria | Shown on every screen and slip |
| `PORT` (or `PARCHI_PORT` for Docker) | 8090 | Port |

## How well it understands (honest numbers)

- The parser was built against 20 test sentences (all fields right on that set; that set is not proof).
- It was then checked on sentences it had never seen, written in three rounds. First scores, before any change:
  set A 37/50 fields, set B 42/50, set C **49/52 (94%)**. Sets A and B were then used to fix general rules, so
  only set C's first score counts as unseen. Run it: `npx tsx scripts/parser-unseen.ts`.
- Danger signs: 20/20 danger sentences flagged, 0/20 normal sentences flagged, negations ("seene mein dard nahi")
  respected. The rules still need review by a doctor before any real use.
- These are typed test sentences, not recordings. Real speech, accents and hall noise have not been measured yet.

## Built with

React 19 + Vite, Express 5, Node's built-in SQLite (`node:sqlite`), Server-Sent Events, plain CSS with design
tokens, self-hosted Anek Devanagari + Mukta fonts (OFL), `qrcode`. About 3,450 lines of app code and 630 lines of
tests, written for this hackathon. `npm test` runs 180 tests (parser, danger signs, routing, villages, the kiosk
conversation, the API, token order under load, the Sarvam proxy with a stub). `npm run e2e` (after `npm run build`,
needs Python Playwright) drives the built app in a real browser with scripted speech: 17 checks from kiosk to clerk
to queue board, plus both Emergency paths.

## Privacy and safety

- **Audio is never written to disk.** Each spoken answer is kept in the kiosk tab's memory, then in the server's
  memory only, so the clerk can press ▶ and hear what the patient said. It is deleted when the clerk prints or rejects,
  after 30 minutes, or when the server restarts (at most 8 clips of 1 MB per patient). The database keeps only the
  text the patient confirmed and the transcript lines.
- Never asks for Aadhaar, OTP or a phone. Phone number is optional.
- Department suggestions are routing from a hospital-editable table, never a diagnosis.
- The kiosk clears itself after each patient (20 s after the token, 2 min if waiting).

## Not in this prototype (roadmap)

ABHA number / OTP lookup and creation, a camera, more Indian languages (Sarvam supports them; the prompts and
parser are Hindi and English today), the full LGD village list (a 16-village demo list for one district is bundled),
integration with the hospital's own system (the record is already shaped like a Scan & Share registration).

## Screens

| Kiosk (portrait) | Clerk | Queue board | Dashboard |
|---|---|---|---|
| ![Kiosk portrait](docs/screens/kiosk-portrait.png) | ![Clerk](docs/screens/clerk.png) | ![Queue board](docs/screens/queue-board.png) | ![Dashboard](docs/screens/dashboard.png) |
