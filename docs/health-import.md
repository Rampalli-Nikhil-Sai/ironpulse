# IronPulse — Health import (Apple Health via iOS Shortcuts)

Roadmap step 3, built 2026-12-23. IronPulse is a web app (PWA), so iOS
will not let it read Apple Health / HealthKit directly, and Android
Health Connect is likewise native-only. Instead the athlete explicitly
exports a daily summary — on iPhone with a Shortcut they run
themselves — and imports it in **Stats → Health** (also reachable from
the profile sheet → Health import). Nothing is ever imported
automatically: file or paste → **preview** (counts + errors) →
**Apply** → **Undo import** if needed.

## What can be imported

One record per day per source. Every field is optional except `date`:

| Field | Canonical name | Also accepted (aliases / units) |
| --- | --- | --- |
| Date | `date` | `day`, ISO timestamp, `23/12/2026` (day-first) |
| Source | `source` | `source_name`, `device`; `Apple Health` → `apple-health` |
| Steps | `steps` | `step_count` |
| Sleep duration | `sleep_min` | `sleep_hours`, `sleep: "7h 32m"` / `"7:32"` / bare hours |
| Sleep quality | `sleep_quality` (0–100) | `sleep_score`, fraction `0.86` |
| Weight | `weight_kg` | `weight` (`"72.5 kg"` / `"160 lb"`), `weight_lb` |
| Body fat | `body_fat_pct` | `body_fat`, fraction `0.18` |
| Resting heart rate | `resting_hr_bpm` | `resting_hr`, `rhr` |
| HRV (SDNN) | `hrv_ms` | `hrv`, `sdnn` |
| Average heart rate | `avg_hr_bpm` | `avg_hr`, `heart_rate` |
| Max heart rate | `max_hr_bpm` | `max_hr` |
| VO2 max | `vo2max` | `cardio_fitness` |
| Active energy | `active_energy_kcal` | `active_calories`, `active_energy_kj` |
| Distance | `distance_km` | `distance` (`"3.1 mi"`), `distance_mi`, `distance_m` |
| Respiratory rate | `respiratory_rate` | `breathing_rate` |
| SpO2 | `spo2_pct` | `spo2`, `blood_oxygen`, fraction `0.98` |
| Blood pressure | `bp_systolic` + `bp_diastolic` | `systolic`/`diastolic`, `blood_pressure: "118/76"` |
| Glucose | `glucose_mg_dl` | `glucose`, `blood_sugar`, `glucose_mmol_l` |

Validation: every value is checked against a sane range (e.g. SpO2
50–100%, resting HR 25–130 bpm, weight 25–350 kg). A bad field is
reported in the preview and skipped; the rest of the row still
imports. Rows with a missing/invalid/future date, or no recognised
values, are skipped with an explanation. Unrecognised fields are
listed as ignored, never stored. At most 2,000 rows are read per
import and 1,200 days are kept (newest first) so the synced document
stays well inside Firestore's 1 MiB cap.

Merging: records are keyed by **date + source** and merged
field-wise — re-running the Shortcut, or importing a steps-only file
over a day that already has sleep, updates what changed and preserves
the rest instead of duplicating. The preview shows new / updated /
already-up-to-date counts before anything is saved.

Weight sync (optional checkbox, on by default): imported weight also
becomes a weigh-in (`body_metrics`, feeding BMI) **only for dates
with no weigh-in yet** — an existing weigh-in is never overwritten,
and re-imports dedupe.

## Build the iPhone Shortcut (once, ~5 minutes)

The same recipe is in the app under Stats → Health → "iPhone: build
the Apple Health Shortcut".

1. Open **Shortcuts** → **+** → name it **IronPulse Health**.
2. Add **Find Health Samples** for each metric you want, filtered to
   **Start Date is Today** (sleep: Start Date is Yesterday, type
   *Sleep Analysis* — or enter sleep by hand in the dictionary).
   Useful types: Steps, Sleep Analysis, Weight, Body Fat Percentage,
   Resting Heart Rate, Heart Rate Variability, Heart Rate, VO2 Max,
   Active Energy, Walking + Running Distance, Respiratory Rate, Blood
   Oxygen Saturation, Blood Pressure, Blood Glucose. Only add what
   you actually have — every field is optional.
3. After each Find action, add **Calculate Statistics** (Sum for
   Steps / Active Energy / Distance; Average for heart rate, HRV,
   respiratory rate, SpO2, glucose; Maximum for max heart rate) so
   each metric becomes one number. For Weight, Body Fat, Resting
   Heart Rate and VO2 Max, **Get Item from List → Last Item** is
   usually right.
4. Add a **Dictionary** action for the day: `date` = Current Date
   formatted `yyyy-MM-dd` (Format Date action first), `source` =
   `apple-health`, then one key per metric using the canonical names
   above, each value set to the matching variable. Delete keys for
   skipped metrics. Sleep: `sleep_min` (minutes) or `sleep_hours`.
5. Wrap it: a second **Dictionary** with `source` = `apple-health`
   and `days` = a list containing the day dictionary. (A single day
   dictionary on its own also imports.)
6. Add **Copy to Clipboard** → open IronPulse → Stats → Health →
   paste → Preview → Apply. Or **Save File** / **Share** as
   `ironpulse-health.json` and use "Choose JSON/CSV file".
7. Optional automation: Shortcuts → Automation → Time of Day (e.g.
   07:30) → Run Shortcut. You still paste/apply in IronPulse
   yourself — nothing uploads automatically.
8. First run, iOS asks permission per Health type. Allow only what
   you want to share; revoke later in Settings → Health → Data
   Access & Devices.

### Sample JSON

```json
{
  "source": "apple-health",
  "days": [{
    "date": "2026-12-23",
    "steps": 8432,
    "sleep_min": 452,
    "sleep_quality": 86,
    "weight_kg": 72.45,
    "body_fat_pct": 18.2,
    "resting_hr_bpm": 58,
    "hrv_ms": 62,
    "avg_hr_bpm": 72,
    "max_hr_bpm": 151,
    "vo2max": 38.2,
    "active_energy_kcal": 450,
    "distance_km": 6.4,
    "respiratory_rate": 14.2,
    "spo2_pct": 98,
    "bp_systolic": 118,
    "bp_diastolic": 76,
    "glucose_mg_dl": 97
  }]
}
```

Also accepted: a bare array of day objects, `{days|health_days|
records|data: [...]}`, a single day object, or a full IronPulse
export (its `profile.health_days` are read).

### Sample CSV

Header row required; comma, semicolon or tab delimited; quoted cells
supported; aliases/units from the table apply.

```csv
date,steps,sleep_min,resting_hr_bpm,hrv_ms,weight_kg
2026-12-22,9104,465,57,66,72.6
2026-12-23,8432,452,58,62,72.45
```

## Where it is stored, and privacy

Imported days live in **`profile.health_days`**, nested inside the
existing top-level `profile` state key. That is deliberate: the
Firestore rules allow-list only the existing top-level keys
(`profile`, `plan_start`, `workouts`, `custom_exercises`,
`body_metrics`, `updated_at`), so health import needs **no rules
change and no owner republish**. The data syncs, exports and imports
with the rest of the state, inside the same owner-only
`users/{uid}` document when signed in with a verified email, and
stays on-device otherwise. Account deletion deletes it with
everything else. It is never sold, shared, or used for advertising.

Only import data that is yours, and check the preview — anyone who
can hand you a file can put numbers in it.

## How it is used

- **Stats → Health card**: latest value per metric plus 7-day and
  28-day averages and the 7-day change versus the prior 7 days.
- **Readiness**: sleep (last night), resting HR and HRV versus your
  own 28-day baseline median (needs ≥ 3 baseline days, latest within
  3 days) temper the score within fixed bounds — sleep −8…+4,
  resting HR / HRV −6…+3 each, **total clamped to −12…+6**. The
  Readiness ring explanation shows the exact contribution. Health
  data never overrides felt effort/soreness and never changes the
  session by itself.
- Nothing else: no XP, no adaptation input, no medical claims.
  Unusual readings (SpO2, blood pressure, glucose…) are shown back
  to you, not interpreted — discuss them with a clinician.

## Android / other sources

Any JSON/CSV in the shapes above imports the same way (e.g. a manual
export from Samsung Health / Health Connect companion apps, or a
spreadsheet). There is no direct Health Connect bridge in a PWA; a
native wrapper remains a future option (see roadmap).
