# IronPulse — Training System

## First principles

1. **Tendons adapt slower than fitness.** Cardiovascular fitness improves in weeks; tendon stiffness and capacity take months. Load must be earned gradually.
2. **Easy days easy, hard days hard.** Most running is conversational (full sentences). Speed is a small, controlled dose.
3. **Strength is injury insurance.** Heavy, slow resistance — especially for calves, soleus, quads, hamstrings, and hips — is the best-supported way to build tendon capacity.
4. **Consistency beats heroics.** A week of completed moderate sessions builds more marathon fitness than one huge day followed by a week of soreness.
5. **Feedback closes the loop.** Effort ratings and soreness adjust the plan before small problems become injuries.

## The session cycle (completion-based)

The plan is a sequence, not a calendar. Session 1 is pending from account creation until it is completed via "Log this session"; only then does Session 2 become pending. Skipping days never skips sessions, extra/manual workouts never advance the plan, and deleting a completing log moves the pending session back. A cycle is seven completed sessions rotating through:

| Session type | Purpose |
| --- | --- |
| Long slow run | The marathon builder: slow, steady time on feet, run–walk as needed. |
| Recovery + tendon top-up | Easy bike/swim/walk, calf and shin strength, mobility. |
| Strength A — runner's legs | Squat pattern, hinge, single-leg work, heavy slow calf raises (straight and bent knee), trunk. |
| Easy run + strides | Conversational aerobic work, then 20-second relaxed pickups with full walk-back recovery. |
| Mobility, isometrics & spring | Joint range, Spanish squat and split-squat holds, a small plyometric dose (low pogo hops, quiet landings). |
| Strength B — upper & posterior | Press, pull, hip thrust, single-leg hinge, carries — posture that holds up late in a marathon. |
| Rest & mobility snack | Full rest, or 15 minutes of easy mobility. |

Every fourth cycle (Sessions 22–28, 50–56, …) is a **deload**: reduced volume so adaptation can catch up with load.

## Test Days and benchmarks

In cycle 1 (baseline, Session 4 — only reached after Sessions 1–3 are completed) and every deload cycle after that (cycles 4, 8, 12, …), the **Easy Run + Strides** slot becomes **Test Day — Benchmarks**, so improvement is measured in the same sequence slot, fresh from the deload, under the same conditions. A test is never done just because time passed — the sessions before it must be completed first:

1. 5-minute warm-up walk.
2. **12-minute benchmark run** — brisk, controlled run–walk (short phrases only, never maximal); log the kilometres covered.
3. **Single-leg calf raise** — max controlled reps per side (set 1 left, set 2 right), stopping when form breaks.
4. **Wall sit** — one max hold in seconds, stopping when form slips.

Stop-if-it-hurts guidance is part of the session. Benchmarks are never deload- or adaptation-scaled (comparability is the point); hard + high soreness never swaps Test Day away — it stays pending (rest first, test fresh), and trim/progress ratings only soften the effort guidance. Result fields prefill blank so nothing is recorded that was not done. A logged test is an ordinary workout with `session_key: "test-day"` and earns full suggested-session XP.

Results feed the next block's recommendations, derived from the latest comparison only (adjustments never stack), explained by a "Benchmark update" note on Today's session / Next sessions and on the Stats Benchmarks card:

| Result vs previous test | Adjustment |
| --- | --- |
| 12-min run distance up ≥ 3% | Long run +5 min, easy runs +2 min (capped: long ≤ 125, easy ≤ 62). |
| 12-min run distance down ≥ 5% | Progression held/trimmed: long run −5 min, easy −2 min. |
| Calf-raise reps (weaker side) | Tendon target ≈ 60% of max, clamped 8–15 reps; heavy slow calf work 2 reps below that (8–12). |
| Wall-sit seconds | Isometric holds (wall sit, Spanish squat, split-squat) ≈ 50% of max, clamped 20–60s. |

Day-to-day felt/soreness adaptation and deload scaling still override these targets. Stats also derives **personal records** from the logs (longest run, fastest average pace on run sets ≥ 1 km, best 12-minute test, most distance in a Monday-start week, calf/wall/bodyweight bests, longest workout, biggest XP day, heaviest weight per exercise), each with the date achieved; ties keep the earliest date. Nothing extra is stored.

## Readiness and imported health data

Readiness (base 82; 75 for a new athlete) is adjusted by last felt
effort, soreness, gap since the last session and benchmark trend.
Imported health days (Stats → Health, see
[health-import.md](health-import.md)) add one further, deliberately
small term: last night's sleep (−8…+4), resting HR and HRV versus
the athlete's own 28-day baseline median (≥3 baseline days, latest
within 3 days; −6…+3 each), total clamped to **−12…+6**. The ring
explanation itemises it. Health data tempers the score only — it
never overrides soreness, never changes the prescribed session by
itself, and unusual readings are not interpreted medically.

## Session ingredients

- **Running:** easy conversational runs, run–walk intervals, long slow runs, tempo (later phases), strides, hill repeats and short hill sprints.
- **Strength:** squat, goblet squat, Romanian deadlift, Bulgarian split squat, step-ups, hip thrust, leg press, walking lunges, single-leg Romanian deadlift, incline bench press, bench press, overhead press, lat pulldown, seated cable row, pull-ups, push-ups, dead bugs, Pallof press, farmer's carries, Copenhagen plank.
- **Tendon:** heavy slow calf raises (straight knee for gastrocnemius/Achilles, bent knee for soleus), single-leg calf raises, tibialis raises, Spanish squat holds, isometric calf holds, assisted Nordic lowers, single-leg balance reaches.
- **Isometrics:** wall sits, split-squat holds, glute bridge holds, side planks, planks.
- **Plyometrics:** pogo hops, countermovement jumps, low box jumps, bounding, lateral hops, skipping — always low volume, quiet landings, stopped while still springy.
- **Mobility:** 90/90 hip switches, world's greatest stretch, couch stretch, ankle rocks, thoracic openers, deep squat holds, cat–cow, leg swings.
- **Recovery:** easy walks, Zone 1 bike/swim, foam rolling, breathing and stretching.

Tendon work is deliberately slow: roughly 3 seconds up, 3 seconds down, full range, no bouncing. Isometric holds (30–45 seconds) are used as a pain-calming primer and on days when heavier loading is not appropriate.

## Adaptation rules

After each completed session the athlete rates it **easy**, **just right**, or **hard**, and notes soreness (none / low / moderate / high). The **next pending session** actually changes — exercise prescriptions, set numbers and the log prefill all show the adapted figures, with the original shown as "was …" and an "Adapted" chip. It applies to the pending session only (later previews stay unadapted, since their feedback does not exist yet). A gap of more than 3 days since the last completion makes soreness reports stale, so the pending session is trimmed ~25% as a gentle return instead, whatever the old feedback said:

| Feedback | Next pending session |
| --- | --- |
| **High soreness**, or **hard + moderate soreness** | Recovery: a demanding session swaps to Recovery Swap (walk, isometric calf holds, wall sit, breathing); an already-easy day is lightened ~40% (fewer sets/reps, shorter holds/runs, simpler substitutions — e.g. strides become an easy walk, single-leg calf raises become isometric holds). |
| **Hard** alone, or **moderate soreness** | Trim ~25%: reps and holds drop (e.g. 3 × 8 → 3 × 6, 4 × 40s → 4 × 30s), runs shorten by a few minutes, plyometrics swap to isometrics (pogo hops → isometric calf hold), Bulgarian split squats become step-ups, tempo becomes easy running. |
| **Easy + no/low soreness** | Small progression everywhere, not just runs: +1–2 reps, +5s holds, +2–3 run minutes, one extra stride — always capped and visibly different. |
| **Just right + low soreness** | Unchanged, no warning. Adaptation is happening. |

Rounding always guarantees a visible difference (at least 1 rep, 5 seconds, or 2 minutes) — an adaptation the athlete cannot see is a bug. Substituted exercises are always library movements with a tap-to-learn guide.

Progression is capped: running volume and long-run duration grow in small steps per completed cycle, and the fourth-cycle deload happens regardless of how good the athlete feels — an "easy" rating during a deload cycle does not cancel the deload (trim/recovery feedback still stacks on top). Deload prescriptions themselves are visibly lighter (fewer reps, shorter holds/runs), not just labelled.

Completing the pending session advances the plan, but Today
reveals Session N+1 only at 11:59 pm local that day: until then
the completed session sits blurred under a "Logged successfully"
overlay (XP gained, unlock time), rings and insight (clearable with × for that day) still above,
with a quiet "Log another workout" link for extras (which never
advance the plan or trigger the lock). A log saved at/after
11:59 pm unlocks the following night; a backdated completion
unlocks at 11:59 pm on its log date, so the next session simply
shows. Week ("Next sessions") never repeats today's pending
session: it lists the seven sessions after it, the first labelled
"Next up" immediately, as an unadapted preview that may adapt once
today is logged. During the reveal lock, Next up is instead the
session revealing at 11:59 pm that night, carrying its real
adaptation. Deleting the completing log moves the pending session
back.
## Rewards: XP, levels, prestige

XP per session does not shrink as levels rise — the thresholds grow
instead, so the same effort carries the athlete further early and the
road lengthens later. The header centres "Level <n>" with
"<total> XP / <threshold> XP to Level <n+1>" beneath it (no level
titles anywhere), and
Rewards shows the arithmetic: Session XP + Badge XP (each unlocked
badge named, +50 XP) = total XP gained.

- **Extra-workout cap.** Only completing a suggested sequence
  session earns full XP — matched by `session_index` (stamped by
  the "Log this session" prefill), or by `session_key` / exact
  title claiming that slot for legacy logs. Every other workout
  is an extra earning 25% XP, capped at +30 XP of extras per
  calendar day; re-logging an already-completed session is an
  extra, never a second full award. Double-session athletes still gain; farming
  ten logs in a day does not. Awards are derived from current logs,
  so deleting and re-adding a session keeps totals exact. An
  untouched default session category also follows the dominant
  exercise category at save (a strength gym day no longer saves as
  Run); an explicit category choice always wins.
- **16 visible levels**, shown by number only (Level 1 at 0 XP,
  Level 2 at 250, then 600 / 1,100 / 1,800 / 2,700 / 3,700 / 4,800 /
  6,000 / 7,300 / 8,700 / 10,200 / 11,800 / 13,500 / 15,300, and
  Level 16 at 17,200 XP; no level titles in the UI). At roughly
  600 XP for a full suggested week that is about 6–7 months logging
  daily, 7–8 months at five days a week. Existing athletes keep
  their XP; their level simply remaps onto the new ladder.
- **Levels reveal in blocks of five** in the classic IronPulse
  level ladder on Rewards: the current block is fully visible, the
  next block is blurred behind a "Level not enough — Finish Level N
  to unlock" lock note (locked
  thresholds never enter the DOM), and later blocks are not
  rendered at all. Reaching Level 6 reveals 6–10 and blurs 11–15, and
  so on; the current row reads CURRENT, finished rows ✓ ACHIEVED, and
  rows show Level N only (no level titles).
- **Hidden prestige.** Beyond Level 16, Level 17, 18, … every
  +6,000 XP. Prestige is never listed or hinted at before it is
  earned — Level 16 reads as the top level — then it appears in the
  header and Rewards with progress towards the next level.

## Safety rails

- Walk breaks are part of the plan, not a failure.
- Plyometrics and sprints are skipped entirely if anything hurts.
- Sharp pain, pain that worsens during a session, or pain that changes running form means stop and reassess — the app suggests recovery and, if it persists, seeing a clinician.
- Strength sets stop with about two reps in reserve; form failure is not the goal for a marathon runner.

## Logging: Quick Entry, set chips, repeat

A real gym day is nine exercises and ~27 sets; three fields per set
is too much typing between sets. Three logging aids fix that:

- **Quick Entry** (Log order: session fields → Quick Entry → exercises): one exercise per line, typed as
  shorthand — `T-bar row 10x15, 15x15, 15x10` (weight × reps),
  `Squat 60x8x3` (weight × reps × sets), `Bicep curl 7.5xF x3` or
  `7.5kg 3 sets failure` (F = to failure), `Lat pulldown 40,45,50`
  (weights only, reps editable after), `Seated pull 20 each side
  10,8,8` and `Reverse pull 20,20,30 each side 15,10,5` (weight
  per side zipped with the reps list), `Push-up 15,12,10`
  (bodyweight reps), `Easy run 30min 4.6km`, `Plank 40s x3`,
  `Back isolation empty hold, 10kg hold, 10kg hold`. Names
  fuzzy-match the library; no confident match keeps the typed name
  as a new custom exercise — never a silent rename. A live preview
  shows exactly what was understood; unparseable lines are flagged
  and stay in the box, never silently dropped. While typing an
  exercise name, autocomplete suggests library/custom exercises
  (exact-prefix first: `squ` → Squat, Goblet squat, …); tap or
  arrow-keys + Enter/Tab completes the name, keeping any sets
  already typed, and a partial name shows suggestions instead of a
  parse warning. **Voice entry** sits beside Add to workout:
  tap the mic, speak exercises naturally (“Chest press 10 reps
  with 6 kgs”, “squat 60 kilos 8 reps 3 sets”, number words and
  “then” between exercises included), tap again to stop; final
  transcripts convert to the same shorthand lines in the box for
  preview/review, interim words show in a status line, and
  unheard/unparsed speech stays verbatim flagged by the preview.
  Recognition uses the browser's Web Speech API (en-IN) where
  available — support is checked at runtime — with mic-permission
  and unsupported-browser fallbacks pointing at keyboard
  dictation into the box. Because Indian accents often fool the
  recogniser's top guess, it requests 5 alternatives and fills
  from the one that parses best (known exercise, complete sets,
  numbers), then corrects common mishearings through an alias
  dictionary plus phonetic/edit-distance matching ("chess press"
  → Chest press, "squad" → Squat, "plan 40 seconds" → Plank),
  Hinglish numbers in numeric context ("dus raps, chhe kilo,
  teen sits" → 10 reps, 6 kg, 3 sets; "saat point paanch kilo",
  "aadha kilo", "half dozen reps", "chest press ten ten"), and
  filler ("please add karo…"). Corrections only apply when they
  improve the parse, are named in the heard → filled status line,
  and still pass through preview/review before adding.
- **Compact set chips**: each set is one chip (`15 × 10kg`,
  `7.5kg × F`, `30min · 4.6km`, `40s`); tap to expand its editor,
  tap another to collapse. Blank sets open with fields showing;
  filled prefill/Quick Entry sets stay compact. The Sets stepper
  (compact `− [n] +`, hint never overlapping) clones the last row
  when growing and trims from the end when shrinking.
- **Repeat last workout**: clones the most recent session's
  exercises and sets into the form for today — edit what changed.
- **Custom exercise duplicate prevention**: typing a new custom
  name suggests existing library/custom exercises ("Already in
  your library?"); tapping one adds it to the workout instead.
  Exact/near duplicates (case/punctuation/plural-insensitive, e.g.
  "Squats!") are blocked with a warning, while genuine variations
  ("Squat (pause)") can still be created.

The Exercises section itself is collapsed by default — a summary
header ("No exercises yet" / "N exercises · M sets") plus Add
exercise — since most logging goes through Quick Entry. It expands
on Add exercise, Quick Entry add, session prefill, Repeat last
workout, or a library suggestion, and can be re-collapsed with the
chevron without losing typed values; felt/soreness/Save remain
visible outside the collapse.

Save, history, XP, and totals are unchanged; failure/each-side/hold
are optional boolean set flags (see data-model.md).

## Exercise guides

Beginners should not need a search engine open next to the app. On the
Today page only, each exercise shows an animated movement pictogram
(original inline SVG, 18 movement patterns in `js/guides.js`) and expands
into a short guide: set-up, movement, breathing/tempo, what the athlete
should feel, and the one common mistake to avoid. All 68 library
exercises have specific guides; custom exercises fall back to a
category guide. Coaching language stays tendon-safe and makes no medical
claims. Inside the opened guide only, a quiet optional "Watch form"
link opens a YouTube search for "<exercise> exercise form" in a new
tab (`rel="noopener noreferrer"`) for athletes who want to see the
movement; it is a search, never a guessed video, and the guide
itself stays fully offline.
