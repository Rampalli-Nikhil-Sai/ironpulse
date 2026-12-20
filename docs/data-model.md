# IronPulse — Data Model

The app stores five kinds of records in one state object, kept in the
browser's `localStorage` (`ironpulse.v1`) for instant offline use. When
the athlete signs in, the same state object syncs to Cloud Firestore as
one private document per user (see "Cloud sync document" below). The
state also carries `updated_at`, an ISO timestamp bumped on every
change, which decides sync conflicts (newest wins, with a local backup
taken before cloud data overwrites a device).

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
| `soreness` | Athlete-reported soreness note/score. |
| `distance_km` | For runs; nullable otherwise. |
| `duration_min` | Session length. |
| `xp_awarded` | XP granted for this log. |

## Workout exercise (set log)

The set-by-set detail inside a workout.

| Field | Notes |
| --- | --- |
| `workout_id` | Parent workout. |
| `exercise_name` | From the library or a custom exercise. |
| `category` | Category of the exercise. |
| `sets` | Ordered list of sets. Each set is either reps × weight in kg, or a duration in seconds for holds. Example: incline bench press — 12 × 10 kg, 13 × 7.5 kg. |

## Custom exercise

Movements the athlete adds when the library does not have them.

| Field | Notes |
| --- | --- |
| `name` | Display name; appears in log dropdowns. |
| `category` | Chosen at creation. |
| `cue` | Optional short form cue. |

## Body metric

One weigh-in.

| Field | Notes |
| --- | --- |
| `date` | Day of measurement. |
| `weight_kg` | Body weight. |
| `bmi` | Calculated from weight and profile height at record time. |

## Derived state (computed, not stored)

- **XP and level** — summed from workout logs and badge unlocks; 12 levels from *First Steps* (0 XP) to *Marathoner*.
- **Streak** — consecutive days with a logged session.
- **Weekly quests** — progress within the current week (sessions completed, tendon/isometric session, long/easy run, weigh-in).
- **Badges** — milestone checks over history (session counts by category, total distance, streaks, weigh-ins, variety).
- **Stats** — weekly distance, sessions per week, training mix by category, BMI series for the graph.
- **Schedule** — the next seven days of suggested sessions, generated from the weekly structure, profile baseline, training week (including deload weeks), and recent feedback.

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
