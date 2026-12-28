# IronPulse — Data Model

The app stores its records in one state object (`profile`, `plan_start`, `workouts`, `custom_exercises`, `body_metrics`, `updated_at`), kept in the
browser's `localStorage` (`ironpulse.v1`) for instant offline use. When
the athlete signs in, the same state object syncs to Cloud Firestore as
one private document per user (see "Cloud sync document" below). The
state also carries `updated_at`, an ISO timestamp bumped on every
change, which decides sync conflicts (newest wins, with a local backup
taken before cloud data overwrites a device). `plan_start` is retained
as historical data only — scheduling is completion-based (see Derived
state) and no longer reads it; new accounts leave it unset.

Device-only flags live outside the synced state in localStorage:
`ironpulse.signedOutGate` (explicit sign-out returns to the welcome
gate), `ironpulse.profileSetupDismissed` (onboarding skip),
`ironpulse.deviceId` (sync echo detection), and
`ironpulse-backup-<timestamp>` pre-overwrite backups. They never
sync or export.

Daily-reminder settings are device-only too:
`ironpulse.reminderSettings` (`enabled`, `time` HH:MM,
`lastNotifiedDate`, `snoozedUntil`, `snoozeDate`, `snoozeCount`,
`updatedAt`) and `ironpulse.morningSummaryDismissed` (the date the
morning summary card was dismissed). A mirror of the settings plus
today's summary text lives in IndexedDB (`ironpulse-reminders`,
key `reminder`, with `summaryDate`/`completedDate`) so the service
worker can check due-ness on periodic background sync and record
notification snooze/turn-off; the app merges newer `updatedAt`
copies back on open. Reminder settings deliberately do **not**
live in `profile`: permission and reminder time belong to one
device/browser, so syncing them would arm notifications on devices
that never granted permission. Clearing device data removes both
the localStorage keys and the IndexedDB mirror. No Firestore rules
change. There is no push server; delivery is best-effort (open /
foreground / timer / periodic-sync checks, once a day inside a
6-hour window after the chosen time, suppressed once today's
session is completed).
## Profile

One record per athlete.

| Field | Notes |
| --- | --- |
| `name` | Optional athlete name (max 40 chars, trimmed). Shown on the slim header; falls back to "Athlete". A Google sign-in display name is only ever prefilled into the form — never saved without the athlete saving the profile. |
| `avatar` | Optional id of a built-in animated avatar (`distance-runner`, `sprinter`, `trail-runner`, `strength-athlete`, `medal-finisher`, `sunrise-runner`), rendered as inline SVG + CSS animation; no external images. |
| `avatar_photo` | Optional own photo instead of the animated avatar: a square JPEG data URL, centre-cropped and downscaled on-device to at most 256×256 and ~60 KB so it syncs safely inside the 1 MiB Firestore document. Removing it returns to the chosen animated avatar. |
| `height_cm` | Used to calculate BMI. |
| `goal` | Free text, e.g. "first marathon". |
| `race_date` | Optional; anchors phase timing when set. |
| `current_weekly_km` | Baseline used to scale suggested sessions. |
| `health_days` | Imported daily health summaries (see Health day below), nested in `profile` so the top-level state keys — and therefore the Firestore rules allow-list — are unchanged. No rules republish needed. |

Identity fields live inside `profile`, so they sync and export/import
with the rest of the state and need no Firestore rules change (the
rules restrict only the top-level `state` keys). Name/avatar/photo
alone counts as meaningful data for sync decisions. Saving the profile
form never wipes avatar/photo, and choosing an avatar/photo never
wipes name or training fields. Invalid identity values from an import
are dropped on load.

## Health day (`profile.health_days[]`)

One imported daily summary per (date, source), from Apple Health via
an iOS Shortcut or any JSON/CSV export (Stats → Health; recipe and
samples in [health-import.md](health-import.md)). All fields optional
except `date` (YYYY-MM-DD) and `source` (default `import`;
`apple-health` from the Shortcut recipe): `steps`, `sleep_min`,
`sleep_quality` (0–100), `weight_kg`, `body_fat_pct`,
`resting_hr_bpm`, `hrv_ms`, `avg_hr_bpm`, `max_hr_bpm`, `vo2max`,
`active_energy_kcal`, `distance_km`, `respiratory_rate`, `spo2_pct`,
`bp_systolic`, `bp_diastolic`, `glucose_mg_dl`. The parser accepts
aliases and units (lb, miles, kJ, mmol/L, sleep hours/"7h 32m",
"118/76", percent fractions) and validates each value against a sane
range; bad fields are reported in the preview and dropped, unknown
fields ignored. Re-imports merge field-wise by date + source (later
values win, absent fields preserved) after a preview of
new/updated/unchanged counts and errors; Apply offers Undo. Capped
at 1,200 records (newest kept). Records are re-sanitised on
load/import/cloud sync like everything else. Optional weight sync
adds a `body_metrics` weigh-in (id `m-health-<date>`) only for dates
with none — never overwriting an existing weigh-in.

## Workout

One logged session.

| Field | Notes |
| --- | --- |
| `date` | The day the session was done. |
| `title` | e.g. "Long Slow Run", "Strength A — Runner's Legs". |
| `category` | run, strength, tendon, isometrics, plyometrics, mobility, sprints, or recovery. |
| `felt` | `easy`, `just_right`, or `hard`. |
| `soreness` | Athlete-reported soreness, 0 none / 1 low / 2 moderate / 3 high. |
| `distance_km` | For runs; nullable otherwise. Follows the run exercises' kilometres as edited (a suggested-session prefill stands only while its entries are untouched); only a hand-typed value (`distance_hand: true`) wins. Run kilometres are never added on top (no double counting). Legacy logs without the flag heal to their run sets on load. |
| `duration_min` | Session length. Blank inherits the run exercises' minutes; an untouched prefill stands, editing the run minutes makes them the total (`duration_derived: true`), and a hand-typed value (`duration_hand: true`) wins. |
| `id` | `w<epoch-ms>-<random>`; also orders same-day XP awards. |
| `xp_awarded` | Base XP stored at save (sanity-capped at 150 when read). The XP actually granted is derived: full for completing a suggested sequence session, 25% capped for extras — see Derived state. |
| `session_key` | Optional. Which suggested session this log came from (e.g. `long`, `strength-a`, `recovery-swap`, `test-day`), stamped when saved from the "Log this session" prefill. Invalid values are dropped on load/import/sync. Lives inside `workouts`, so no Firestore rules change. |
| `session_index` | Plan sequence position this log completes (1-based), stamped with `session_key` by the prefill; completing it is the only thing that advances the plan. `0` marks a manual/extra workout, which never advances the plan whatever its title. Absent on legacy logs, which claim the earliest unclaimed slot matching their `session_key` / exact title in chronological order. Sanitised on load/import/sync; inside `workouts`, so no Firestore rules change. |

## Workout exercise (set log)

The set-by-set detail inside a workout.

| Field | Notes |
| --- | --- |
| `workout_id` | Parent workout. |
| `exercise_name` | From the library or a custom exercise. |
| `category` | Category of the exercise. |
| `sets` | Ordered list of sets. Each set is reps × weight in kg (`reps`, `weight_kg`), a duration in seconds for holds/short reps (`duration_sec`), or — for continuous runs — minutes + kilometres (`duration_min`, `distance_km`), from which pace (min/km) is derived for display. Example: incline bench press — 12 × 10 kg, 13 × 7.5 kg; long slow run — 32 min, 4.6 km (6:57/km). Optional boolean flags: `failure` (taken to failure, reps may be unknown — history shows "7.5 kg × F"), `each_side` (weight is per side), `hold` (isometric hold, duration may be unknown). Only a literal `true` survives sanitising. All inside `workouts`, so no Firestore rules change. |

## Custom exercise

Movements the athlete adds when the library does not have them.

| Field | Notes |
| --- | --- |
| `name` | Display name; appears in log dropdowns. |
| `category` | Chosen at creation. A custom exercise in the `run` category logs as minutes + kilometres, like the built-in continuous runs (easy, run–walk, long slow, tempo). Short run reps (strides, hill repeats) and sprints stay in seconds. |
| `cue` | Optional short form cue. |

Sets are sanitised on load/import/cloud-sync: unknown fields are dropped,
values must be positive and within sane caps (e.g. run minutes ≤ 1440,
kilometres ≤ 300), and legacy run sets stored as `duration_sec` still
display (as minutes) and count toward derived totals. Weekly distance,
the 100 km badge, XP, and the long-run quest all read the workout-level
`distance_km` / `duration_min`, which the derivation above keeps correct
whether the athlete typed them or only filled in the run rows.

## Body metric

One weigh-in.

| Field | Notes |
| --- | --- |
| `date` | Day of measurement. |
| `weight_kg` | Body weight in kg, stored to at most two decimal places (e.g. 72.45); typed, imported and synced values are rounded to the nearest hundredth on entry/load. |
| `bmi` | Calculated from the two-decimal weight and profile height, rounded to one decimal; rebuilt on load/import/sync when height is known. |

## Derived state (computed, not stored)

- **XP and level** — derived from workout logs and badge unlocks (never stored as a counter, so deleting/re-adding a log stays exact); only completing a suggested sequence session (matched by `session_index`, or legacy `session_key` / exact title claiming that slot) earns full XP; every other workout is an extra at 25% capped at +30 XP/day, and duplicate completions of one session are extras; 16 levels from Level 1 (0 XP) to Level 16 (17,200 XP), shown by number only (no level titles in the UI), then hidden prestige tiers continuing as Level 17+.
- **Streak** — consecutive days with a logged session.
- **Weekly quests** — progress within the current week for the two quest-only goals (long/easy run 40+ min, weigh-in); sessions/week and tendon goals are Stats weekly-goal tiles only, tracked once. Quests award no XP.
- **Badges** — milestone checks over history (session counts by category, total distance, streaks, weigh-ins, variety).
- **Stats** — distance series bucketed by week (Monday-start) or calendar month for the Weekly/Monthly/6M/1Y graph, derived only from `workout.distance_km` (itself following the edited run entries unless hand-typed, so set kilometres are never double-counted; future-dated workouts excluded), sessions per week, training mix by category, BMI series for the graph. The selected graph range is a device-local preference (`ironpulse.distanceRange`), not synced state.
- **Schedule / pending session** — completion-based, never calendar-based: the pending session is the smallest uncompleted sequence index (Session 1 until first completed; account age, `plan_start`, and skipped days are irrelevant — `plan_start` is retained as historical data only). A cycle is 7 completed sessions; every 4th cycle is deload; Test Day sits in the Easy Run + Strides slot of cycle 1 (Session 4) and deload cycles, reached only after prior sessions complete. Adaptation derives from the feedback on the session completed immediately before the pending one (gap > 3 days trims as a gentle return). Extra/manual workouts (`session_index: 0`) never advance the plan; deleting a completing log moves the pending session back. Weekly quests and streaks remain calendar-based.
- **Benchmarks** — Test Day results are read back from logged `test-day` workouts' exercise sets (12-minute benchmark run kilometres, single-leg calf-raise reps per side, wall-sit seconds; manual logs match by "Test Day" title). Latest-vs-previous comparison derives capped recommendation adjustments (long/easy run minutes, tendon rep and isometric hold targets) and the Stats Benchmarks card. No new stored fields or top-level state keys — Firestore rules unchanged.
- **Health trends / readiness nudge** — Stats Health card derives latest-per-metric plus 7/28-day averages and 7-day vs prior-7-day change from `profile.health_days`. Readiness adds a bounded health adjustment (sleep last night −8…+4; resting HR and HRV vs 28-day baseline median, ≥3 baseline days, −6…+3 each; total clamped −12…+6), explained in the ring detail; it never overrides soreness or changes the session.
- **Personal records** — derived from logs on every render: longest run, fastest average pace (run sets ≥ 1 km only), best 12-minute test, most distance in a Monday-start week, max calf-raise reps, longest wall sit, most bodyweight reps in a set, longest workout, biggest XP day (derived awards summed per date), and heaviest weight per exercise. Each carries the date achieved; ties keep the earliest date.

## Cloud sync document

With Firebase configured (project `iron-pulse-with-muse`; see [firebase-setup.md](firebase-setup.md)),
each signed-in athlete has exactly one Firestore document,
`users/{uid}`, readable and writable only by that athlete under
[`firestore.rules`](../firestore.rules):

| Field | Notes |
| --- | --- |
| `schemaVersion` | Integer, currently `1`; lets future versions migrate state safely. |
| `updatedAt` | ISO timestamp of the state's last change (mirrors `state.updated_at`). |
| `deviceId` | Random per-browser id, used to ignore echoes of a device's own writes. |
| `state` | The entire app state object: `profile`, `plan_start`, `workouts`, `custom_exercises`, `body_metrics`, `updated_at`. |

Local backups taken before a cloud overwrite live in the browser as
`ironpulse-backup-<timestamp>` and can be restored through the normal
JSON import on the Stats tab.

Account deletion (Account & sync) deletes this document first, then
the Firebase Auth user; with the default option it also clears every
`ironpulse*` localStorage key on that device (state, drafts, backups,
flags, device id) without triggering a sync upload. Other devices
keep their local copy until cleared there.
