# IronPulse — Data Model

The app stores its records in one state object (`profile`, `plan_start`, `workouts`, `custom_exercises`, `body_metrics`, `updated_at`), kept in the
browser's `localStorage` (`ironpulse.v1`) for instant offline use. When
the athlete signs in, the same state object syncs to Cloud Firestore as
one private document per user (see "Cloud sync document" below). The
state also carries `updated_at`, an ISO timestamp bumped on every
change, which decides sync conflicts (newest wins, with a local backup
taken before cloud data overwrites a device).

Device-only flags live outside the synced state in localStorage:
`ironpulse.signedOutGate` (explicit sign-out returns to the welcome
gate), `ironpulse.profileSetupDismissed` (onboarding skip),
`ironpulse.deviceId` (sync echo detection), and
`ironpulse-backup-<timestamp>` pre-overwrite backups. They never
sync or export.
## Profile

One record per athlete.

| Field | Notes |
| --- | --- |
| `name` | Optional athlete name (max 40 chars, trimmed). Shown on the race-bib hero; falls back to "Athlete". A Google sign-in display name is only ever prefilled into the form — never saved without the athlete saving the profile. |
| `avatar` | Optional id of a built-in animated avatar (`distance-runner`, `sprinter`, `trail-runner`, `strength-athlete`, `medal-finisher`, `sunrise-runner`), rendered as inline SVG + CSS animation; no external images. |
| `avatar_photo` | Optional own photo instead of the animated avatar: a square JPEG data URL, centre-cropped and downscaled on-device to at most 256×256 and ~60 KB so it syncs safely inside the 1 MiB Firestore document. Removing it returns to the chosen animated avatar. |
| `height_cm` | Used to calculate BMI. |
| `goal` | Free text, e.g. "first marathon". |
| `race_date` | Optional; anchors phase timing when set. |
| `current_weekly_km` | Baseline used to scale suggested sessions. |

Identity fields live inside `profile`, so they sync and export/import
with the rest of the state and need no Firestore rules change (the
rules restrict only the top-level `state` keys). Name/avatar/photo
alone counts as meaningful data for sync decisions. Saving the profile
form never wipes avatar/photo, and choosing an avatar/photo never
wipes name or training fields. Invalid identity values from an import
are dropped on load.

## Workout

One logged session.

| Field | Notes |
| --- | --- |
| `date` | The day the session was done. |
| `title` | e.g. "Long Slow Run", "Strength A — Runner's Legs". |
| `category` | run, strength, tendon, isometrics, plyometrics, mobility, sprints, or recovery. |
| `felt` | `easy`, `just_right`, or `hard`. |
| `soreness` | Athlete-reported soreness, 0 none / 1 low / 2 moderate / 3 high. |
| `distance_km` | For runs; nullable otherwise. If left blank, it is derived from the run exercises' kilometres; a typed value always wins and run kilometres are never added on top (no double counting). |
| `duration_min` | Session length. Same rule: blank inherits the run exercises' minutes; a typed value wins. |
| `id` | `w<epoch-ms>-<random>`; also orders same-day XP awards. |
| `xp_awarded` | Base XP stored at save (sanity-capped at 150 when read). The XP actually granted is derived: full for the day's suggested session, 25% capped for extras — see Derived state. |
| `session_key` | Optional. Which suggested session this log came from (e.g. `long`, `strength-a`, `recovery-swap`, `test-day`), stamped when saved from the Today prefill. Today uses it to show that session as logged and disable re-logging it; deleting the log re-enables it. Older logs without it match by exact title. Invalid values are dropped on load/import/sync. Lives inside `workouts`, so no Firestore rules change. |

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
| `weight_kg` | Body weight. |
| `bmi` | Calculated from weight and profile height at record time. |

## Derived state (computed, not stored)

- **XP and level** — derived from workout logs and badge unlocks (never stored as a counter, so deleting/re-adding a log stays exact); only the day's suggested session (matched by `session_key`, or legacy exact title) earns full XP; every other workout that day is an extra at 25% capped at +30 XP/day, even if logged first or alone; 16 levels from *First Steps* (0 XP) to *Marathoner* (17,200 XP), then hidden prestige tiers.
- **Streak** — consecutive days with a logged session.
- **Weekly quests** — progress within the current week (sessions completed, tendon/isometric session, long/easy run, weigh-in).
- **Badges** — milestone checks over history (session counts by category, total distance, streaks, weigh-ins, variety).
- **Stats** — distance series bucketed by week (Monday-start) or calendar month for the Weekly/Monthly/6M/1Y graph, derived only from `workout.distance_km` (itself derived from run entries when blank, so set kilometres are never double-counted; future-dated workouts excluded), sessions per week, training mix by category, BMI series for the graph. The selected graph range is a device-local preference (`ironpulse.distanceRange`), not synced state.
- **Schedule** — the next seven days of suggested sessions, generated from the weekly structure, profile baseline, training week (including deload weeks), and recent feedback.
- **Benchmarks** — Test Day results are read back from logged `test-day` workouts' exercise sets (12-minute benchmark run kilometres, single-leg calf-raise reps per side, wall-sit seconds; manual logs match by "Test Day" title). Latest-vs-previous comparison derives capped recommendation adjustments (long/easy run minutes, tendon rep and isometric hold targets) and the Stats Benchmarks card. No new stored fields or top-level state keys — Firestore rules unchanged.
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
