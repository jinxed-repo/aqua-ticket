# Aqua Ticket

A one-screen web app for Mumbai Metro Line 3 (the Aqua Line). The user speaks a trip ("two tickets to CSMT", "BKC return", "चर्चगेट वरून घरी", "do log worli se cuffe parade"). The app works out the two stations, the number of tickets and single or return, and shows them on a confirm screen where each part can be corrected. The user then taps one of two pay buttons, or says "book": ixigo with the trip filled in, or the official WhatsApp ticket bot. Payment happens there, in the user's own UPI app. Each turn starts with a tap on the mic. The app can also read replies out loud and listen again after each reply, but both are off by default, because on the user's iPhone they made the mic stop hearing.

**Read `HANDOFF.md` first if it exists.** It has the user's context, what has been decided, what was tested, and the next steps. It is gitignored on purpose, so it stays out of the public repo.

## Files

- `index.html`: the whole app. Plain HTML, CSS and JS, with no build step and no dependencies.
- `manifest.webmanifest`, `icon-192.png`, `icon-512.png`: these let the app be added to a phone's home screen.
- `voice-server/worker.js`: a Cloudflare Worker that turns one reply into speech with ElevenLabs, so the ElevenLabs key never sits in the public page. See "Reply voice" below.
- `tests/engine-test.cjs`: run `node tests/engine-test.cjs`. It checks about 65 trip phrases, about 55 spoken commands, and the train-time sums, and exits 1 if any is wrong. Pass a phrase as an argument to see how that one phrase is understood. Add a check whenever a real phrase is misunderstood.

## How index.html is organised

- **`Engine`**, between `/*ENGINE-START*/` and `/*ENGINE-END*/`: the station list (ids 1–27, north to south) and all the phrase understanding. The test file loads only this block, so it must stay self-contained.
  - `interpret(text, {home, origin, dest})` returns `{ok, origin, dest, ask, said, count, over, ret, score}`.
    - `ask` is set when a name is ambiguous ("bandra", "airport").
    - `said` tells which ends of the trip the speaker named. The other end was filled in from the context.
    - `count` is the number of tickets (1–6), or null when not said. `over` means they asked for more than 6.
    - `ret` is true for a return ticket, false for an explicit single, null when not said.
    - `score` lets the UI pick the best of several speech alternatives.
  - Each station has `lat` (romanised names, landmarks and likely mishearings) and `dev` (Devanagari) aliases. Direction words decide which station is the start and which is the end: se/hun/वरून/पासून/से mean "from", la/tak/ला/पर्यंत mean "to". "home/ghar/घरी" means the user's saved home station.
  - Station names are matched in three passes, in `findMentions`: exact alias, then names that arrived in pieces or spelled out ("sid hi vinayak", "see SMT", "be kay see"), then close spelling or same sound (80% similarity, or an equal `pkey`).
  - `details` reads the ticket count and trip type from the words that are not station names. "return" counts as a ticket type in "two return tickets" and "Dadar return", but not in "return to Dadar" or "return home".
  - `command(text)` returns `{cmd}` when the whole phrase is a spoken command, otherwise null. Commands: `pay` ("book it", "बुक करा", "yes"), `wa` ("book on WhatsApp"), `trains` ("next train", "train kab hai"), `maps`, `more`/`less` ("one more"), `swap`, `pick` with `i` ("second one", for "Which one?"), `reset` ("start over"), `back` (trip back), `again` (last trip), `repeat`, `help`, `no` ("wait"), `stop`. A phrase is a command only when every word belongs to that command (or is a polite filler like "please") and at least one is a key word, so "book two tickets to Worli" stays a trip. The UI also ignores a command when the phrase names a station.
  - `ixigoUrl(o, d, pc)` and `waUrl()` build the two hand-off links.
- **`Extra`**, between `/*EXTRA-START*/` and `/*EXTRA-END*/` (the test file loads this block too):
  - station coordinates, used to pick the nearest station from GPS within 1.5 km.
  - `trains(o, d, date)` returns when trains run from the From station: which end of the line they head for, first and last train, the usual gap between trains, the ride time, and whether the metro is running now. See "Train times" below.
  - `mapsUrl(o, d)` builds a Google Maps directions link for the trip, which shows the next train.
- **UI**: a talk button, then a ticket card (`#confirm`).
  - It uses the browser's speech recognition (`webkitSpeechRecognition`) when available. Otherwise it shows a text box.
  - `?q=<text>` in the URL skips listening and handles that text directly. The iPhone Shortcut uses this.
  - The first phrase creates the trip. Anything said or typed while the card is showing changes only the parts that were said ("three tickets", "from Dadar", "make it return"). An answer to "Which one?" fills the end that was asked about.
  - **Each listening turn** (`listen`) has its own timers, because a phone can start the mic and then never deliver words or never end: nothing heard 9 s after the tap ends the turn ("Didn't hear anything"); unfinished words are used once they stop changing for 2 s; if the recogniser ignores `stop()`, the turn is ended by the app 1.5 s later. A tap while listening stops; any other tap starts a fresh turn. `pageshow` from the back/forward cache resets the mic state.
  - **The assistant loop** (only with the settings "Read replies out loud" = `aqt.talkBack` and "Hands-free" = `aqt.handsFree`, both off by default since 22 Dec 2026): listen → `handle` → speak a reply (`speak`, the browser's `speechSynthesis`, Indian English voice when there is one) → wait 0.7 s → listen again. On Jinx's iPhone, with these on, the mic said "Listening…" but heard nothing until the app was restarted, and replies were silent. The old keys `aqt.speak`/`aqt.keep` are no longer read, so phones that had them on start with them off. It stops when the trip is handed off, the user says "stop", taps the mic, the page is hidden, nothing is heard twice in a row, or three phrases in a row are not understood. Speaking and listening never overlap, so the mic does not hear the reply.
  - "book" (and the other `pay` phrases) hands off by voice: the trip is saved as `aqt.last`, the reply is spoken, then `go()` tries `window.open` in a new tab so the app stays open. Browsers refuse a new tab that no tap opened, so then it uses `location.assign` in the same tab. If nothing has opened after 4 seconds, the pay button is outlined and the status asks for a tap. This opens a page only. It never pays.
  - The pay buttons have `target="_blank"`, so a tap opens ixigo or WhatsApp in a new tab and the app stays behind it.
  - ixigo's pages send `x-frame-options: sameorigin` (checked 22 Dec 2026), so they cannot be shown inside this page in a frame.
  - iPhones only let a page speak after a tap, so the first tap on the mic also unlocks speech. Every reply is also shown on screen. Settings has a "Test the voice" button that speaks one sentence straight from a tap and shows what the phone reported (started, finished, or an error).
  - On Jinx's iPhone (22 Dec 2026) the replies were silent, the mic did not restart by itself, and later the mic got stuck on "Listening…". The exact cause is not proven. The likely one is speaking (including the silent unlock sound) and restarting the mic without a tap, which is why both are now off by default. "Test the voice" was added to check the voice on its own.
  - Testing the loop without a microphone: a local server can inject a fake `SpeechRecognition` and `speechSynthesis` that play a scripted list of phrases and log what the app says. The last one used was `serve.cjs` plus `fake.js` in the session scratchpad, which is not kept.
  - On the card, From and To are native pickers hidden under the station name, tickets is a stepper, and trip is Single or Return. Nothing opens until the user taps a pay button.
  - Under the stations, a Trains block shows the direction, how often trains come, the last train from that station, and a "See the next train in Google Maps" link. It refreshes every 30 seconds.
  - After a pay button is tapped, the trip is saved as `aqt.last`, and the start screen offers "Trip back" and "Again" chips.
  - Settings (home station, voice language, auto-listen, read replies out loud, hands-free, use GPS) are kept in `localStorage` under keys starting `aqt.`.

## Hand-off links

### ixigo (found by testing, not officially documented)

`https://www.ixigo.com/book-metro-ticket/?cCode=std:022&rb=preFill&origin=<name>&dest=<name>&pc=<1-6>`

- `rb=preFill` is required.
- `origin` and `dest` are search text that ixigo matches against its station names and aliases. The station *codes* (`oc`/`dc`) are unreliable: Aqua Line codes 1–27 clash with Line 1/2A/7 codes, and ixigo resolves a code to the first station it finds with that code, which is often wrong.
- Every Aqua station was tested in Oct 2026 and resolves correctly using the `q` value in `Engine.S`, except **Marol Naka**. Its name also exists on Line 1, and ixigo picks the wrong one, so the app leaves it blank and shows a note telling the user to pick it.
- ixigo sells single-journey tickets only, and it needs a logged-in account at the payment step. Its servers refuse calls that do not come from its own site, so the app can only open the page, never call ixigo in the background.

### Official WhatsApp bot

`https://wa.me/919873016836?text=Hi` opens the chat with "Hi" typed. The bot replies with a Buy Ticket link to a page on `transit.pelocal.net`. That link is issued per session and expires, and the page takes no trip details from its address, so the user picks the stations again there. It needs no login.

## Reply voice

- The phone's own voice (`speechSynthesis`) sounds robotic. On iPhone, web pages only get a fixed set of basic built-in voices; WebKit bug reports (2023–2025) say downloaded Enhanced/Premium voices often don't show up. Claude's API documents no voice output.
- So replies can be spoken by **ElevenLabs** (chosen by Jinx on 23 Dec 2026). In `index.html`, `VOICE_SERVER` holds the Worker's address, `https://aqua-voice.ajjinxed.workers.dev/` (on Jinx's Cloudflare account). When it is empty, the app uses the phone voice as before. The Worker accepts only the GitHub Pages origin, so a local preview always falls back to the phone voice.
  - `speak` → `cloudAudio(text)` posts `{"text": …}` as `text/plain`, so there is no CORS preflight, and gets an MP3. The MP3 goes through `playClip` on one reused `Audio` element. If anything fails, the phone voice (`phoneSay`) is used.
  - Recordings are kept in the browser's Cache Storage (`aqt-voice-1`; bump the number when the voice changes), so a repeated reply costs no credits.
  - iPhones need a tap before a page plays sound, so the mic tap (when "Read replies out loud" is on) and "Test the voice" first play 50 ms of silence on that element (`unlockPlayer`).
  - "Test the voice" reports the server's reason when ElevenLabs refuses, for example `401: detected_unusual_activity`.
- `voice-server/worker.js` settings, set in Cloudflare:
  - `ELEVENLABS_API_KEY` (secret).
  - `VOICE_ID` (optional; a stock voice is the default).
  - `ALLOWED_ORIGINS` (optional; default `https://jinxed-repo.github.io`).
  - It allows only those origins and texts of 300 characters or fewer, and uses `eleven_flash_v2_5` at `mp3_44100_64`. The Origin check stops other websites but not a script that fakes the header, which is why the key should have its own credit limit in ElevenLabs.
- ElevenLabs facts, checked 23 Dec 2026:
  - Free plan: 10,000 credits a month, for non-commercial use with attribution. The Settings panel shows "Replies are spoken by an ElevenLabs voice".
  - Flash models cost 0.5–1 credit per character over the API.
  - The free plan can be blocked with `detected_unusual_activity` when requests come from a shared or flagged IP address. Paid plans are not affected. On 23 Dec 2026 the first real request from the Worker worked on the free plan (200, about 9 s of MP3 in 2 s), but a block could still come later; "Test the voice" would show it.
  - Starter is listed at $6 a month.
  - The free plan has 3 Voice Design slots, so a custom Indian-English voice can be made there.
- Testing without ElevenLabs: a local server can stand in for the Worker (return a WAV, or a 502 refusal). A copy of `worker.js` can be run in Node against a fake ElevenLabs `fetch`.

## Train times

Checked on 12 Nov 2026. **The metro publishes no train-by-train timetable**, so the app cannot show an exact departure time for a station in the middle of the line.

- Published: the first train leaves each end of the line (Aarey JVLR and Cuffe Parade) at 5:55 AM and the last at 10:30 PM. At weekday peak a train runs every 4 min 25 s (MMRC, from 2 Nov 2026).
- Estimated in `Extra`: times at other stations (the end-of-line time plus a share of the 54-minute end-to-end run, by distance), the ride time, and the gap between trains outside weekday peak (4–7 min on weekdays, 6–10 on Saturdays, 10 on Sundays). The card says "about" for every estimate. The last-train estimate deliberately errs early.
- The official site (`mmrcl.com`, data from `portal.mmrcl.com`) has a first-and-last-train slot on each station page, but it is empty, and its trip planner returns no times. Its code names an "upcoming trains" feed that does not exist yet (404). If that feed goes live, it would be the source for real times.
- Google Maps has a next-train time for Line 3 ("6:18 PM from Jagannath Shankar Sheth Metro · every 5 min"). The app links to it and does not copy its data.
- Update `FIRST`, `LAST`, `RUN` and the `GAP` values in `Extra` when MMRC changes the timetable. Festival days (for example Ganeshotsav) run later than usual, and the app does not know about them.

## Constraints

- The app cannot pay and must never try to. Payment happens in ixigo or on the official WhatsApp page, in the user's UPI app, with the user's UPI PIN (the PIN for India's bank-to-bank payment system).
- Do not call ixigo's or the WhatsApp page's private booking or payment systems from the app. Open their pages for the user instead. Booking through our own back end is only possible for a registered ticket seller on ONDC (the government's open network for ticket sellers).
- Hosting must be https, otherwise the microphone and GPS are blocked. claude.ai artifact pages block the microphone, which is why the app lives on GitHub Pages at `https://jinxed-repo.github.io/aqua-ticket/`.
- Keep it to a single file with no build step, so it stays easy to edit and host. (The voice server is separate and optional; the app works without it.)
- Never put the ElevenLabs key, or any other key, in `index.html` or anywhere in this public repo. Jinx enters it in Cloudflare personally.
