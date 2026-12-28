# IronPulse — Product Requirements

## The athlete

The first user is a beginner runner with gym access who wants to:

- improve at marathon running;
- build a solid, strong body with great endurance;
- improve tendon health;
- run injury-free.

The product should feel like a knowledgeable senior athlete in their corner: direct, encouraging, and always able to explain *why* the next session looks the way it does.

## Core requirements

### 1. Completion-based suggested workouts

- Suggest one pending session at a time from a 7-session cycle (running, strength, mobility, plyometrics, isometrics, tendon strengthening, sprints/strides, recovery). The plan advances only when the pending session is completed via "Log this session" — account age and skipped days change nothing, and extra/manual workouts never advance it. Deleting a completing log moves the pending session back.
- Scale sessions to the athlete's profile (current weekly kilometres, goal, optional race date).
- Explain each session in plain English: its focus, intensity, and why it is next. Label sessions by sequence (Session N · Cycle C), never by calendar date; every fourth cycle is deload.
- Revise the future schedule based on logged workouts and feedback (see the [training system](training-system.md)).
- Periodic **Test Days** (cycle 1 baseline at Session 4, then every deload cycle in the Easy Run + Strides slot — only reached after the sessions before it are completed): 12-minute benchmark run–walk (kilometres), single-leg calf-raise max reps per side, wall-sit max hold — beginner-safe, controlled effort, stop-if-it-hurts. Results compare with the previous test and tune the next block's long/easy run minutes and tendon/isometric targets within conservative caps; felt/soreness adaptation still overrides.

### 2. Workout logging

- Log every workout set by set. Log page order: session fields
  (date/category/title/duration/distance) → Quick Entry → exercises.
  The Exercises section is collapsed by default behind a summary
  header (Quick Entry is the main path); Add exercise, Quick Entry
  add, session prefill, Repeat, or a library suggestion expands it,
  and felt/soreness/Save stay visible so a Quick Entry workout can
  be saved without expanding.
- Exercises are chosen from dropdowns backed by a library of 68 movements, grouped by category, each with a tap-to-learn guide on Today.
- Gym days can be typed as Quick Entry shorthand (one exercise per line, live preview, exercise-name autocomplete) or spoken via the Voice mic (“Chest press 10 reps with 6 kgs” converts to shorthand lines for preview/review before adding; en-IN Web Speech API with 5 alternatives scored by parse quality, Indian-accent/Hinglish correction — “chess press dus raps chhe kilo” fills as Chest press 6kgx10 with the correction shown — where available, keyboard-dictation fallback elsewhere) and edited as compact set chips; a Sets stepper clones identical sets; Repeat last workout clones the previous session.
- If an exercise is not in the library, the athlete can add it manually; typing a custom name suggests existing library/custom exercises and exact/near duplicates are blocked, while genuine variations are allowed. Custom exercises then appear in the dropdowns.
- A set is reps × weight (e.g. incline bench press, 12 reps × 10 kg), a timed hold (e.g. wall sit, 45 s), or a continuous run as minutes + kilometres with pace; optional failure / each-side / hold flags cover gym shorthand. Overall duration/distance follow the run entries as edited: a suggested-session prefill stands only while its entries are untouched (editing 4.7 km to 3 km records 3 km), blank totals inherit run totals, and only a hand-typed overall total wins (no double counting).
- Completing the pending session advances the plan, but Today does not queue the next session immediately: until 11:59 pm local that day it shows the completed session blurred under a "Logged successfully" overlay (XP gained, next session unlocks 11:59 pm tonight), then reveals the next session. A quiet "Log another workout" path logs extras without advancing or triggering the reveal lock.
- Logs feed the adaptive schedule: completed load and effort change what is suggested next, visibly (adapted prescriptions show "was …").

### 3. Effort feedback

- After each session, ask how it felt: **easy**, **just right**, or **hard**, plus a soreness note.
- Use that feedback to optimise upcoming workouts — trim after hard days, progress after easy ones, and insert recovery when soreness accumulates.

### 4. Game-style rewards

- Award XP for logging sessions, with larger rewards for key sessions (long run, strength). Only completing the suggested sequence session earns full XP; every other workout is an extra at 25%, capped at +30 XP/day, and re-logging a completed session never earns full XP twice. Hero/Rewards read "<total> XP gained · <remaining> XP to next level" with a Session XP + Badge XP breakdown.
- 16 levels revealed in blocks of five (next block blurred, "Level not enough — Finish Level N to unlock"; current row CURRENT, finished rows ✓ ACHIEVED), shown by number only (Level 1…16, no level titles), so early progress feels fast and later levels feel earned; hidden prestige tiers continue as Level 17+.
- Weekly quests: one long or easy run of 40+ minutes and one weigh-in. Sessions-per-week and tendon goals live once as Stats weekly-goal tiles, not duplicated as quests; quests award no XP.
- Streaks for consecutive logging days.
- Badges for milestones across categories: first session, ten sessions, tendon work, strength work, plyometrics/sprints, variety, total distance, streaks, body-weight logging, and mobility/recovery.
- Recovery and mobility days must earn rewards too — rest is part of training, and the game should never punish it.

### 5. Body-mass index tracking

- Record body weight daily or weekly, at the athlete's choice, to two decimal places (e.g. 72.45 kg); more precise entries round to the nearest hundredth.
- Calculate BMI from the profile height.
- Show a BMI graph over time on the stats page, with the healthy-range reference band.
- The stats page also shows a Benchmarks card (latest Test Day results, change vs previous test with %, history, next Test Day by session number, and the recommendation adjustment it caused) and Personal records derived from logs (longest run, fastest average pace on sets ≥ 1 km, best 12-minute test, biggest week, calf/wall/bodyweight bests, longest workout, biggest XP day, heaviest weight per exercise — each with date achieved, ties keep earliest).
- The stats page opens with compact readiness-contributor tiles (sleep from last night's import, soreness, last effort, recovery gap; missing data shows "—") and weekly-goal tiles (sessions /4, distance vs profile weekly km or 10 km, tendon /1; future-dated logs never count early), then a last-12-weeks consistency calendar (suggested session / extra / both / rest / upcoming dots, today outlined, legend, and a week-by-week text list). Derived from logs only — nothing new stored.
- Inside an opened Today exercise guide, an optional "Watch form" link opens a YouTube search for "<exercise> exercise form" in a new tab (`rel="noopener noreferrer"`), clearly labelled optional; guides themselves stay offline and Today keeps one main action.
- The stats page also shows a distance graph with a Weekly (last 8 weeks) / Monthly (last 6 months) / 6M (last 26 weeks) / 1Y (last 12 months) toggle, per-range metrics (total, average per period, best period, runs, longest run, average pace), the current period highlighted, and the training mix by category. The chosen range is remembered on the device.

### 6. Account, onboarding, and sync

- First-time visitors meet a welcome gate (splash → welcome → profile → Today): Create account is selected by default, Sign in after an explicit sign-out; no guest mode. Existing local-data athletes who never signed out are grandfathered inside; sign-out returns to the gate without deleting device data.
- New athletes build their profile in a dedicated onboarding step (skippable, remembered per device); afterwards editing lives behind the pencil badge on the hero avatar on every page — no profile card on Today.
- Google or email/password sign-in; email verification gates cloud sync only, never entry or local use. State syncs to one owner-only Firestore document per user; localStorage keeps the app instant and offline, with JSON export/import as the bridge.
- Installable PWA with versioned, atomically precached assets so updates never mix old and new files.
- One morning-only Today briefing (merged morning summary + insight: one sentence, yesterday, Why; clearable per day; no readiness/streak chips or workout detail — session card is the only workout detail, no athlete strip) and an optional daily reminder in the profile sheet (time picker, snooze, turn off). At most one notification a day, never after today's session is done, permission asked only on explicit switch-on, settings device-local and never synced. Delivery is honestly best-effort with no push server: open/foreground/timer checks plus periodic background sync where the browser allows it; a fully closed app may not notify until reopened.
### 7. Health import

- Stats → Health (also profile sheet → Health import) imports daily health summaries from a JSON/CSV file or pasted text — on iPhone via a user-run Apple Health Shortcut (step-by-step recipe + samples in-app and in docs/health-import.md), since a PWA cannot read HealthKit directly. Nothing imports automatically.
- All major parameters: steps, sleep duration/quality, weight, body fat, resting/average/max HR, HRV, VO2 max, active energy, distance, respiratory rate, SpO2, blood pressure, glucose; aliases and units (lb, miles, kJ, mmol/L) understood.
- Preview before apply: new/updated/unchanged counts, skipped rows and per-field errors; validation ranges; date+source field-wise merge (re-imports never duplicate); Undo after applying; optional weight→weigh-in sync that never overwrites an existing weigh-in.
- Health card shows latest values and 7/28-day averages; sleep/resting-HR/HRV temper Readiness within fixed bounds (−12…+6), explained, never overriding soreness. Stored in `profile.health_days` — no Firestore rules change. Privacy policy covers health import explicitly.

## Design principles

- **Beginner-safe by default.** When the profile is incomplete, suggest less, not more. Run–walk is always an acceptable way to complete a run.
- **Explain, don't just prescribe.** Every session carries its reasoning.
- **Feedback is the coach.** The plan is a hypothesis; the athlete's effort ratings are the evidence.
- **One-thumb logging.** Recording a session in the gym should take seconds per set.
- **No guilt mechanics.** The plan waits: missed days change nothing, sessions are never skipped by the calendar, and a return after 3+ days trims the pending session gently.

- **One classic theme.** A single timeless design system across every screen (see design-system.md); no per-screen trend themes. The light scheme is permanently white/blue/red (very pale blue canvas, white cards, navy text, blue rings/nav, cranberry-red accent). One seasonal exception: Dec 20–Jan 1 local time a Christmas layer (wreath-pulse logo, light snow, pine/cranberry/gold in dark mode only) applies to every screen at once; on Jan 2 snow/logo retire and dark returns to classic navy, while light stays white/blue/red; layout, copy, tour and navigation are unchanged.

## Out of scope for now

- Social feeds, leaderboards, and sharing.
- GPS tracking and route maps (runs are logged by time/distance).
- Nutrition planning.
- Medical diagnosis or injury treatment.

## Success looks like

- The athlete logs most days and trusts the daily suggestion.
- Weekly distance grows gradually without tendon pain forcing time off.
- Strength numbers creep up alongside running volume.
- The athlete reaches marathon readiness feeling durable, not just fit.
