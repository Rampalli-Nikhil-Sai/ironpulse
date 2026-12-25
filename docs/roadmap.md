# IronPulse — Roadmap

## Phase 0 — Prototype (done)

- Working app inside Muse: daily adaptive sessions, set-by-set logging with exercise dropdowns and custom exercises, easy / just right / hard feedback, XP, levels, quests, streaks, badges, and BMI graphing.
- Training system and product requirements documented in this repository.

## Phase 1 — Standalone codebase in this repo (done)

- Recreated the app as a standalone, dependency-free static web app here in `ironpulse` (`index.html`, `css/`, `js/`), following the [product requirements](product-requirements.md) and [data model](data-model.md). No build step; hostable on GitHub Pages as-is.
- Browser-local storage (`localStorage`) so it runs anywhere with no backend; the data shape matches the prototype, and JSON export/import is built in.
- Matches the prototype's behaviour: session-cycle structure with deload cycles, adaptation from effort/soreness feedback, XP, levels, quests, streaks, badges, and BMI/weekly-distance/training-mix stats.

## Phase 2 — Make it a daily habit

Shipped since (2026-12-20): welcome gate with Create-account default,
profile onboarding + pencil edit sheet (no profile card on Today),
motivational splash, visible next-session adaptation, completion-based
progression (sessions wait until completed; extras never advance
the plan), Quick Entry shorthand + voice entry + autocomplete + compact set chips +
Sets stepper + Repeat last workout + custom-exercise duplicate guard,
Log reorder, XP-gained breakdown, extra-workout XP cap
(suggested-only full XP), 16 levels with hidden blocks and prestige,
classic unified theme (light deepened, dark unchanged), versioned
PWA assets, Test Days with benchmark-driven recommendations
(cycle 1 baseline at Session 4, then every deload cycle), Stats Benchmarks card
and derived Personal records. Still future:

- Athlete identity: **built** (2026-12-20) — optional athlete name,
  six animated built-in avatars, or an own photo (cropped/shrunk
  on-device), shown on the slim header and synced with the profile.
- Tap-to-learn exercise guides on Today: **built** (2026-12-20) —
  animated movement pictograms plus plain-English steps for all 68
  library exercises, Today page only, fully offline. Optional
  Watch-form link **built** (2026-12-23, roadmap step 4): inside the
  opened guide only, a quiet "Watch form (optional · YouTube search)"
  link opens a YouTube search for "<exercise> exercise form" in a new
  tab (`rel="noopener noreferrer"`) — never a guessed video, never a
  second main action on Today, and the guide itself stays offline.
- Morning session summaries and gentle reminders: **built**
  (2026-12-23, roadmap step 2) — morning summary, merged 2026-12-25 with Insight into one clearable Today briefing and athlete strip removed
  on Today (session, readiness, streak, yesterday, next unlock)
  plus an optional once-a-day reminder set in the profile sheet
  (time picker, snooze, turn off; permission only on explicit
  switch-on; device-local settings, never synced). Best-effort
  with no push server: checks on open/foreground/timer and
  periodic background sync where the browser allows it; a fully
  closed app may not notify until reopened. A server-push
  upgrade (Web Push + a small sender) remains a future option
  if athletes need guaranteed background delivery.
- NoiseFit Phase 2 tiles + consistency calendar: **built**
  (2026-12-23, roadmap step 4) on Stats (Today keeps one main
  action): compact readiness-contributor tiles (sleep from last
  night's import, soreness, last effort, recovery gap — missing
  data reads "—", never invented) and weekly-goal tiles (sessions
  /4, distance vs profile weekly km, tendon /1, future logs never
  count early), plus a last-12-weeks consistency calendar
  (filled = suggested session, ring = extra, both, pale = rest,
  dashed = upcoming, today outlined) with legend and a
  "Week by week (text)" list. All derived from existing logs —
  nothing new stored or synced, no Firestore rules change.
  Phase 3 (FAB) remains unchosen.
- Richer stats: strength progression per exercise, effort trends.

## Phase 3 — Marathon build-up

- Phase-based planning (base → build → peak → taper) anchored to a race date.
- Longer long-runs, marathon-pace segments, and fuelling practice reminders.
- Race-week checklist and post-race recovery plan.

## Phase 4 — Sync (done) and beyond

- Account and cloud sync so logs follow the athlete across devices:
  **built and activated** (2026-12-20, Firebase project
  `iron-pulse-with-muse` on the free Spark plan). Google +
  email/password sign-in and per-user Firestore sync (`users/{uid}`,
  owner-only rules) — see [firebase-setup.md](firebase-setup.md). Email verification is built
  in: new email/password accounts must tap the verification link
  before sync starts (enforced in the app and in Firestore rules).
  Free Spark plan first. Public-launch readiness (roadmap step 1)
  is built: in-app account deletion (re-auth, delete `users/{uid}`,
  then the Auth user, optional device clear), privacy policy + terms
  linked from welcome and Account & sync, backup/export reminder,
  and guarded App Check (off until the owner adds a reCAPTCHA v3
  site key). Remaining owner console actions — Blaze budget alerts
  if/when upgrading, App Check registration + enforcement, rules and
  authorized-domain checks, scheduled backups — are tracked in
  [launch-checklist.md](launch-checklist.md).
- Wearable/health-platform import: **built** (2026-12-23, roadmap step 3) as explicit JSON/CSV/paste import in Stats → Health with an iOS Shortcuts recipe for Apple Health (a PWA cannot read HealthKit/Health Connect directly): all major daily parameters (steps, sleep, weight, body fat, resting/avg/max HR, HRV, VO2 max, active energy, distance, respiratory rate, SpO2, BP, glucose), aliases/units, validation, preview-before-apply, date+source merge, Undo, optional weight→weigh-in sync, 7/28-day trends, and a bounded (−12…+6) sleep/resting-HR/HRV readiness nudge. Stored nested in `profile.health_days` — no Firestore rules change/republish. A native wrapper (Capacitor) for direct HealthKit/Health Connect remains a future option. See [health-import.md](health-import.md).
- Only consider social features once the solo experience is excellent.

## Principles that do not change

- Beginner-safe defaults and tendon-first progression.
- Every session explains why it exists.
- Feedback adapts the plan; the plan never punishes the athlete.
- Recovery earns rewards.
