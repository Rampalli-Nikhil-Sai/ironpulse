# IronPulse

**Live app:** https://rampalli-nikhil-sai.github.io/ironpulse/

IronPulse is a marathon-training companion for beginner runners who want to build endurance, get stronger in the gym, look after their tendons, and stay injury-free on the road to a marathon.

It combines running with the work that makes running sustainable: strength training, mobility, plyometrics, isometrics, tendon strengthening, and short, controlled speed work. It suggests one session at a time — a completion-based sequence, not a calendar: each session waits until the one before it is done, so creating an account today does not start a clock and skipping days never skips sessions. Finishing a session shows it blurred under a "Logged successfully" overlay on Today until 11:59 pm that night, when the next session is revealed. It explains why each session is there and adapts what comes next based on how the athlete actually felt.

## Tests

Pure logic (scheduling, adaptation, XP, Quick Entry parsing, benchmarks, rings) lives in `js/logic.js` with no DOM/storage dependencies and is covered by the Node test suite in `tests/` — run `npm test` (no dependencies, no build step). A GitHub Actions workflow (`.github/workflows/test.yml`, added by the owner in `f78e827`) runs the same suite on every push and pull request; its first Tests run succeeded. Screens and wiring live in `js/app.js`.

## Why IronPulse exists

Most beginner marathon plans only count kilometres. Tendons, however, adapt more slowly than fitness. A runner can feel aerobically ready for more long before their Achilles, patellar tendon, calves, and hips are ready to absorb it.

IronPulse is built around that gap:

- **Progress gradually.** Small cycle-by-cycle increases, easy sessions kept genuinely easy, and a deload every fourth cycle (7 completed sessions).
- **Train the whole athlete.** Running builds the engine; strength, tendon, and mobility work build the chassis.
- **Listen to feedback.** A session rated *hard* trims what follows. A session rated *easy* earns a small progression. Soreness is data, not a badge of honour.
- **Make consistency feel like a game.** XP, levels, weekly quests, streaks, and badges reward showing up — including on recovery days.

## What it does

1. **Completion-based adaptive sessions** — a 7-session cycle (long slow run, recovery + tendon, strength A, easy run + strides, mobility/isometrics/spring, strength B, rest) that advances only when the pending session is logged via "Log this session". Extra/manual workouts earn XP but never advance the plan; deleting a completing log moves the pending session back. "Today's session" shows the pending session (Session N · Cycle C) and "Next sessions" (Week) previews the seven sessions after today's pending one, the first labelled "Next up" (during the 11:59 pm reveal lock, Next up is the session revealing that night) — no calendar dates.
2. **Set-by-set workout logging** — **Quick Entry** types a whole gym day as shorthand (`T-bar row 10x15, 15x15, 15x10`, `Bicep curl 7.5xF x3`, `Easy run 30min 4.6km`) with a live preview and exercise-name autocomplete as you type, or tap **Voice** and speak it (“Chest press 10 reps with 6 kgs” fills in as `Chest Press 6kgx10` for review before adding; en-IN recognition asks for 5 alternatives and fills from the best-parsing one, correcting common Indian-accent mishearings — “chess press”, “squad”, “dus raps, chhe kilo” — with the correction shown in the status line; unsupported browsers fall back to keyboard dictation); unknown names become custom exercises, and voice corrections are always shown, never silent. Sets are compact chips (`15 × 10kg`) that tap open to edit — blank sets open with their fields showing — a Sets stepper clones/trims identical sets, custom-exercise entry suggests existing library movements to prevent duplicates, and **Repeat last workout** clones the previous session. Log order is session fields → Quick Entry → exercises; the Exercises section stays collapsed behind a summary ("No exercises yet" / "N exercises · M sets") until Add exercise, Quick Entry, a session prefill, or Repeat opens it, with felt/soreness/Save always visible and Save sticking above the bottom nav in thumb reach; the half-typed log autosaves as a device-local draft and restores after an interruption or reload (clear it from the draft status line). Library of 68 movements plus custom exercises; runs log as minutes + kilometres with pace, and overall totals follow the run entries as edited — a session prefill stands only while its entries are untouched, and only a hand-typed overall total overrides them.
3. **Effort feedback** — after each session the athlete rates it *easy*, *just right*, or *hard* and notes soreness. That feedback trims, holds, or progresses upcoming sessions and can swap in recovery.
4. **Game-style rewards** — XP for every log (only completing the suggested sequence session earns full XP; every other workout is an extra at 25%, capped at +30 XP/day; re-logging a completed session is an extra, never a second full award), 16 levels revealed five at a time in the classic level ladder (next block blurred: "Level not enough — Finish Level N to unlock"; shown as Level N only, no level titles) up to Level 16 at 17,200 XP (roughly 6–8 months), weekly quests, streaks, CURRENT/✓ ACHIEVED ladder labels, and badges for strength, tendon, plyometric, mobility, and consistency milestones.
5. **Test Days, benchmarks & personal records** — in cycle 1 (baseline, Session 4 — only reached after Sessions 1–3 are completed) and every deload cycle (4, 8, 12, …) the Easy Run + Strides slot becomes **Test Day — Benchmarks**: a brisk, controlled 12-minute run–walk (log the kilometres), single-leg calf raises to form failure per side, and a wall-sit hold, with stop-if-it-hurts guidance. Results are compared with the previous test and tune the next block (run distance up ≥3% → long run +5 min, easy +2; down ≥5% → progression held/trimmed; calf reps and wall-sit seconds set tendon/isometric targets, all capped; hard/high-soreness adaptation still overrides, and a Test Day is never swapped away — it stays pending until completed). Stats shows a Benchmarks card (latest, change, history, next Test Day) and **Personal records** derived from logs — longest run, fastest average pace (sets ≥1 km), best 12-minute test, biggest week, calf/wall/bodyweight bests, longest workout, biggest XP day, and heaviest weight per exercise — each with the date achieved. Body weight (to two decimals, e.g. 72.45 kg)/BMI graphing, the distance graph (Weekly / Monthly / 6M / 1Y with metrics), and training mix live on Stats too.
6. **Athlete identity & profile onboarding** — new athletes build their profile (name, height, current weekly km, goal, optional race date) in a dedicated step right after sign-in, before Today, so sessions scale to them from day one; a subtle skip is available and is remembered on that device. Afterwards there is no profile card on Today — the pencil badge on the header profile picture (visible on every page) opens the same form in an edit sheet. Identity includes an optional athlete name in the slim header (shown completely on one line at any length — it auto-shrinks inside the left header column so the Level/XP segment always stays at screen centre, with the XP details under Level N always on one auto-shrunk line; no logo sits beside the profile), a choice of six built-in animated avatars (distance runner, sprinter, trail runner, strength athlete, medal finisher, sunrise runner; inline SVG, reduced-motion friendly), or your own photo, cropped and shrunk on-device so it syncs with your account.
7. **Motivational loading splash** — an animated pulse-line loader with a rotating endurance slogan (personalised with the athlete's name when saved) that fades once the app renders, can be tapped to skip, respects reduced-motion, and always clears itself within 2.5 seconds even offline.
8. **Timeless athletic design** — a research-backed design system (deep ink-navy ambience with a soft blue glow, permanent white/blue/red light scheme (very pale blue canvas, white cards, navy text, blue rings/nav, cranberry-red accent), classic dark scheme, self-hosted Inter type, tabular stats, purposeful 150–320ms motion, light + dark schemes; Dec 20–Jan 1 a Christmas layer — wreath-pulse logo with Santa hat in splash/welcome/favicon, light snow, and deep pine/cranberry/gold in dark mode — applies automatically; on Jan 2 snow/logo retire and dark returns to classic, while the light white/blue/red scheme stays year-round) distilled from how Nike, adidas, PUMA, ASICS, On, and Strava build interfaces that last. Progressive disclosure keeps it calm: chips over sentences, "Why this session?" and "How XP works" folded, Stats detail cards collapsed behind summaries, help behind `?` buttons, and a guided 6-step quick tour (profile → Today → Week → Log → Stats → Rewards; bottom menu stays on screen throughout, no exercise detail) for newly signed-up athletes (replayable from the `?` help); tabs are hash routes so the phone Back button walks tabs instead of leaving the app. See [Design system](docs/design-system.md).
9. **Today at a glance** — three headline rings (Readiness from felt/soreness/gap/benchmark trend, Effort = weekly sessions + distance vs target, Progress = XP through the current level), each tap-to-explain, over a circular athlete strip (streak, week km, level, BMI, next test) and a one-sentence insight with expandable why and a × clear button (that day’s insight stays cleared on the device; a new day or changed insight returns). Sync is a whisper under the Today title (“Synced · just now”, fading; offline/error/verify states persist and tap through to Account & sync in the profile sheet (pencil); manual Sync now confirms with a 2-second “Sync successful ✓” popup, auto-sync stays whisper-only).
10. **Tap-to-learn exercise guides (Today only)** — every exercise in today's session carries an animated movement pictogram; tap it for a plain-English guide (set-up, movement, breathing/tempo, what you should feel, and the common mistake to avoid) for all 68 library exercises. Original inline SVG, offline-safe, reduced-motion friendly; Week/Log/Stats stay clean.
11. **Welcome gate, account & cross-device sync** — first-time visitors meet a welcome screen (Create account selected by default; Sign in after an explicit sign-out) and sign in or create an account (Google or email/password), then build their athlete profile, before entering Today (splash → welcome → profile → Today); there is no guest mode. Athletes with existing local data who never signed out are grandfathered straight inside so nobody is locked out of their training, and an explicit sign-out returns to the welcome screen (data stays safe on the device). Signed-in athletes go straight inside; new email accounts receive a verification link and cloud sync switches on once the address is verified, with the app fully local-only until then. Profile, workouts, and weigh-ins then follow you between phone, tablet, and computer (Firebase Authentication + Firestore, owner-only security rules), live on the owner's project `iron-pulse-with-muse`. See [Firebase setup](docs/firebase-setup.md).

## Project status

The standalone app now lives in this repository: a static web app (`index.html`, `css/styles.css`, `js/library.js`, `js/logic.js`, `js/guides.js`, `js/app.js`) with no build step. It implements the completion-based adaptive schedule, set-by-set logging with a 68-exercise library and custom exercises, easy / just right / hard feedback with soreness, XP, 16 levels, weekly quests, streaks, badges, and BMI graphing. Optional Firebase sign-in and cross-device sync live in `js/firebase-sync.js` (SDK loaded from Google's CDN only when configured).

Data is stored in the browser's `localStorage` for instant, offline use, shaped like the [data model](docs/data-model.md), with JSON export/import on the Stats tab so logs are never trapped. When signed in with a verified email address, the same state syncs to a private per-user Firestore document (`users/{uid}`, owner-only rules in [`firestore.rules`](firestore.rules)); conflicts resolve by newest change, with a local backup taken before cloud data overwrites a device. Browser-local data is separate from the earlier Muse prototype — the two do not sync.

### Account & sync setup (owner)

Sync is **activated**: [`js/firebase-config.js`](js/firebase-config.js) points at the owner's free Firebase project `iron-pulse-with-muse`, so the Account card offers Google and email/password sign-in. Athletes never need a Firebase account of their own — they just sign up in the app. Owner setup/maintenance steps are in [docs/firebase-setup.md](docs/firebase-setup.md). The Firebase web `apiKey` is a public identifier, not a secret; data is protected by Authentication, owner-only Firestore rules, and authorized domains.

### Run it locally

```bash
cd ironpulse
python3 -m http.server 8000
# then open http://localhost:8000
```

Any static file server works; opening `index.html` directly in a browser also works in most cases.

### Deploy to GitHub Pages

Because there is no build step, the repository root is published as-is via GitHub Pages from the `main` branch (root folder), live at https://rampalli-nikhil-sai.github.io/ironpulse/ — still storing each visitor's data in their own browser. It is installable as a progressive web app: add it to your phone's home screen and a service worker caches the app shell so it opens offline at the gym or on a run. Release assets are versioned (`?v=N`, cache `ironpulse-vN`; the current N is in `sw.js`) and precached atomically, so a page can never pair a new shell with stale scripts; bump the version in `sw.js`, `index.html` asset URLs, and the firebase-config import together on every cached-file change. Docs are not cached and need no version bump.

### Documentation

- [Product requirements](docs/product-requirements.md) — who it is for, what it must do, and what success looks like.
- [Training system](docs/training-system.md) — the weekly structure, adaptation rules, and tendon-first principles.
- [Data model](docs/data-model.md) — the entities the app stores and how they relate.
- [Firebase setup](docs/firebase-setup.md) — how the owner enables sign-in and cross-device sync on the free plan, and how the data stays secure.
- [Design system](docs/design-system.md) — brand research, colour rationale, palette/contrast, type, and motion tokens.
- [Roadmap](docs/roadmap.md) — the path from prototype to standalone app and beyond.

## Training philosophy in one line

Finish most sessions feeling like you could do a little more — then come back tomorrow and do it again.

## Disclaimer

IronPulse is a training aid, not medical advice. It does not diagnose or treat injuries. Persistent pain, sharp pain, or pain that changes how you run should be assessed by a qualified clinician or physiotherapist.
