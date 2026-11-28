# Parchi: say it, the OPD slip prints

**Parchi** (पर्ची, the paper OPD slip) is a voice-first registration kiosk for Indian government hospitals.
A walk-in patient, or the family member with them, presses one big button and says their name, age, village and
problem in Hindi or English. The kiosk reads it back, takes spoken corrections, suggests the department, and sends
danger signs straight to Emergency. A clerk checks the details and prints a strictly sequential token. A public queue
board and the superintendent's dashboard update live.

It is built for the patients the QR route (ABHA Scan & Share) leaves in the counter queue: elderly people, people who
cannot read or type, people without a smartphone, patients from other states.

![Kiosk on a wall tablet, asking which village](docs/screens/kiosk-tablet.png)

**Try it live: https://parchi-z7gb.onrender.com** (Render free plan, kept awake for judging; the first open after a
long idle can take about a minute; the database there is demo data and starts fresh after any restart).

## Start it (one command, no keys needed)

```bash
git clone https://github.com/kansalshivam/parchi.git
cd parchi
docker compose up --build
```

Open **http://localhost:8090** and pick a screen. For a demo, open **/kiosk** and **/clerk** side by side in Chrome.

**No microphone, or no Hindi? Press "Watch a 60-second demo"** on the start page (or the kiosk). A scripted patient,
Kamla Devi, 62, goes through the real kiosk flow (including a spoken name correction and a village choice) with the
browser's real voice (sound on/off), while the real clerk screen beside it receives her draft and prints the token.
It is labelled "DEMO, scripted voice" with an English caption for each step. It runs in about 55 seconds in our
browser test. All screens also work on a phone or tablet (checked at 375×812 and 768×1024).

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

1. **Kiosk:** "नमस्ते जी", language (Hindi / English; nine more with a Sarvam key) → consent line → "any urgent problem?" → one sentence with name, age,
   village and problem → follow-up questions only for what is missing (3 tries, then "the clerk will ask") →
   read-back → "yes", or a spoken correction like *"naam Kamla nahi, Komal"* → village confirmed against the
   official village list of the district (2,198 LGD villages of Deoria; two sound-alikes are asked:
   "Pathardeva or Pathardewa?") → department suggestion ("only a suggestion") → sent to the clerk →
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
   the **wrong-department rate** (printed tokens where the clerk changed the kiosk's suggested department),
   registrations by department, languages, and a suggestion when one department's queue is far above the rest.
7. **Other ways in:** "Type instead" form with on-screen keys (a floor kiosk has no keyboard: number pad for age and
   mobile, letters for name and problem, village suggestions as you type; still checked for danger signs), a touch
   number pad when the kiosk asks the age, the clerk help button, and an
   "ABHA app? Scan QR" panel that points smartphone users to the hospital's existing Scan & Share route.
8. **When the network drops:** if the kiosk cannot reach the server, it keeps the patient's details on the kiosk
   (text only, never audio; deleted once delivered or after 12 hours), says so honestly ("saved, the clerk will call
   you"), and sends them again every few seconds with the same ID, so the server never makes a second copy. Tested by
   stopping and restarting the server in the middle of a registration.
9. **Hospital-system export:** after printing, the clerk can download the registration as a **FHIR R4-shaped Bundle**
   (`GET /api/encounters/:id/fhir`: Organization + Patient + Encounter with the day's token, status from the queue,
   stated age, language, danger-sign priority). It follows the R4 resource structure; it has not been run through an
   official FHIR validator or an ABDM sandbox yet.
10. **Clerk screen in Hindi and English** (Hindi first, for contract clerks), and an optional **clerk PIN**
   (`CLERK_PIN`). Unset, the counter is open (fine for a demo). Set, the clerk's screen and every route that shows or
   changes patient details need the PIN once per shift (an HttpOnly cookie; login limited to 10 tries a minute), and
   the live feed sends patient details only to the clerk. The kiosk, queue board and dashboard stay open.

## Voice: free by default, premium when a hospital wants it

A government hospital should not need a subscription, so the **free default is the browser's own speech**
(Chrome / Edge). Two optional upgrades switch on with a server key, and any failure falls back to the free path
for the rest of that patient's session. The mode badge on every screen shows which one is in use.

| Provider | What it does in Parchi | Key | If it fails, gets costly or stops |
|---|---|---|---|
| **Chrome / Edge speech** (default, free) | Listens (hi-IN, en-IN) and speaks | none | Touch, the on-screen keys and the clerk always work |
| **Wispr Flow** (optional, premium listening) | Listens through the Wispr Voice Interface API: each answer is sent as 16 kHz WAV with Hindi/English and the district's place names as `dictionary_context` | `WISPR_API_KEY` | Falls back to Chrome speech; daily cap |
| **Sarvam AI** (optional) | Listens (Saaras v4, `codemix`, village `keyterms`), speaks (Bulbul v3, cached), and adds **Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Odia**: lines are translated and spoken in that language, and the patient's speech comes back as English so the same parser and danger rules apply | `SARVAM_API_KEY` | Falls back to Chrome speech in Hindi/English; daily cap (`SARVAM_DAILY_CAP`) |
| Understanding | Rule-based parser in the browser (Hindi numbers, Hinglish, family speakers) | none | Works offline; read-back and the clerk catch mistakes |
| Danger signs | Fixed word rules, checked on the kiosk and again on the server | never AI | Always on |

Keys stay on the server and never reach the browser. Without a key the voice routes answer `501 KEY_NOT_SET`.
**Wispr Flow the desktop app** also works today with no code: on the kiosk PC or the clerk's laptop it dictates into
the "Type instead" form and every clerk field.

How these paths are tested: `npm run e2e:providers` runs the real server and a real browser (fake microphone) against
a local stand-in for Sarvam and Wispr (11 checks: Sarvam Hindi, Wispr, Tamil, an outage falling back to Chrome).
That proves Parchi's side; the real services' accuracy has not been measured yet.

| Setting | Default | What it does |
|---|---|---|
| `WISPR_API_KEY` | empty | Turns on Wispr Flow listening |
| `SARVAM_API_KEY` | empty | Turns on Sarvam speech and the nine extra languages |
| `SARVAM_TTS_MODEL` / `SARVAM_TTS_SPEAKER` | `bulbul:v3` / `shubh` | Sarvam voice (a speaker must belong to its model) |
| `SARVAM_DAILY_CAP` | 1500 | Sarvam calls per day |
| `SEED_DEMO` | 1 | Demo registrations on first start each day |
| `CLERK_PIN` | empty | Optional PIN for the clerk counter and patient details (empty = open demo) |
| `COUNTER_BASELINE_SECONDS` | empty | The hospital's own measured counter time, shown next to the kiosk time on the dashboard |
| `HOSPITAL_NAME`, `HOSPITAL_NAME_HI` | District Hospital, Deoria | Shown on every screen and slip |
| `PORT` (or `PARCHI_PORT` for Docker) | 8090 | Port |

## Built with Wispr Flow

Parchi was built by voice. Every instruction to the AI coding assistant was dictated with Wispr Flow on the desktop;
the planning call with a friend and the Wispr hackathon guidelines were recorded and transcribed with Wispr Flow on a
phone; the Round 1 answers were dictated with it too. The same habit is in the product: on the kiosk PC or the
clerk's laptop, Wispr Flow can dictate into the "Type instead" form and every clerk field today.

## How well it understands (honest numbers)

- The parser was built against 20 test sentences (all fields right on that set; that set is not proof).
- It was then checked on sentences it had never seen, written in three rounds. First scores, before any change:
  set A 37/50 fields, set B 42/50, set C **49/52 (94%)**. Sets A and B were then used to fix general rules, so
  only set C's first score counts as unseen. Run it: `npx tsx scripts/parser-unseen.ts`.
- Danger signs: 20/20 danger sentences flagged, 0/20 normal sentences flagged, negations ("seene mein dard nahi")
  respected. The rules still need review by a doctor before any real use.
- Places: the bundled list is the **official LGD list of District Deoria (2,198 villages, 5 tehsils)** plus a few towns.
  LGD gives a Hindi name for only 92 villages; Hindi speech still matches the English names because both are compared
  as sounds. Two places that really sound alike are asked, never guessed.
- These are typed test sentences, not recordings. Real speech, accents and hall noise have not been measured yet.

## Built with

React 19 + Vite, Express 5, Node's built-in SQLite (`node:sqlite`), Server-Sent Events, plain CSS with design
tokens, self-hosted Anek Devanagari + Mukta fonts (OFL), `qrcode`. About 4,630 lines of app code (TypeScript) and
1,600 lines of tests and test scripts, written for this hackathon. `npm test` runs 205 tests (parser, danger signs,
routing, villages, the kiosk conversation, the API, token order under load, audio store, the Sarvam and Wispr proxies
with stubs, the offline outbox, the FHIR export, the wrong-department rate, the clerk PIN and the filtered live feed).
`npm run e2e` (after `npm run build`, needs Python Playwright) drives the built app in a real browser with scripted
speech: 35 checks from kiosk to clerk to queue board, audio replay, both Emergency paths, the FHIR download, the judge
demo, the server stopped and restarted mid-registration, and the clerk PIN. `npm run e2e:providers` adds 11 checks of
the optional voice providers.

## Privacy and safety

- **Audio is never written to disk.** Each spoken answer is kept in the kiosk tab's memory, then in the server's
  memory only, so the clerk can press ▶ and hear what the patient said. It is deleted when the clerk prints or rejects,
  after 30 minutes, or when the server restarts (at most 8 clips of 1 MB per patient). The database keeps only the
  text the patient confirmed and the transcript lines.
- Never asks for Aadhaar, OTP or a phone. Phone number is optional.
- The consent line is spoken and shown, and the time the patient agreed is stored with the registration.
- Department suggestions are routing from a hospital-editable table, never a diagnosis.
- The kiosk clears itself after each patient (20 s after the token, 2 min if waiting).
- With `CLERK_PIN` set, names and details are visible only at the counter; the public board never shows names.

## Not in this prototype (roadmap, by choice)

ABHA number / OTP lookup and creation and a camera (both left out on purpose: the patients Parchi serves often have
neither a phone nor an ABHA), a live connection to the hospital's own system (the FHIR-shaped export is the first step; no HMIS or ABDM sandbox
has been tested), village lists for other districts (same LGD source, one file per district).

## Screens

| Kiosk (portrait) | Clerk | Queue board | Dashboard |
|---|---|---|---|
| ![Kiosk portrait](docs/screens/kiosk-portrait.png) | ![Clerk](docs/screens/clerk.png) | ![Queue board](docs/screens/queue-board.png) | ![Dashboard](docs/screens/dashboard.png) |

| Judge demo: scripted patient + live clerk (Hindi / English clerk labels) | Kiosk on a phone (test voice) |
|---|---|
| ![Judge demo](docs/screens/demo.png) | ![Kiosk on a phone](docs/screens/kiosk-phone.png) |
