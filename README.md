# IronPulse

**Live app:** https://rampalli-nikhil-sai.github.io/ironpulse/

IronPulse is a marathon-training companion for beginner runners who want to build endurance, get stronger in the gym, look after their tendons, and stay injury-free on the road to a marathon.

It combines running with the work that makes running sustainable: strength training, mobility, plyometrics, isometrics, tendon strengthening, and short, controlled speed work. Every day it suggests a session, explains why it is there, and adapts what comes next based on how the athlete actually felt.

## Why IronPulse exists

Most beginner marathon plans only count kilometres. Tendons, however, adapt more slowly than fitness. A runner can feel aerobically ready for more long before their Achilles, patellar tendon, calves, and hips are ready to absorb it.

IronPulse is built around that gap:

- **Progress gradually.** Small weekly increases, easy days kept genuinely easy, and a deload every fourth week.
- **Train the whole athlete.** Running builds the engine; strength, tendon, and mobility work build the chassis.
- **Listen to feedback.** A session rated *hard* trims what follows. A session rated *easy* earns a small progression. Soreness is data, not a badge of honour.
- **Make consistency feel like a game.** XP, levels, weekly quests, streaks, and badges reward showing up — including on recovery days.

## What it does

1. **Daily adaptive sessions** — easy runs, a long slow run, strides and hill work, two strength days, tendon/isometric work, mobility, and small plyometric doses, each with a plain-English explanation.
2. **Set-by-set workout logging** — pick exercises from a library of 50+ movements (for example, incline bench press: 12 reps × 10 kg, then 13 reps × 7.5 kg), or add a custom exercise when it is not listed. Sets can be logged as reps × weight or as timed holds.
3. **Effort feedback** — after each session the athlete rates it *easy*, *just right*, or *hard* and notes soreness. That feedback trims, holds, or progresses upcoming sessions and can swap in recovery.
4. **Game-style rewards** — XP for every log, 12 levels from *First Steps* to *Marathoner*, weekly quests, streaks, and badges for strength, tendon, plyometric, mobility, and consistency milestones.
5. **Body-mass tracking** — log body weight daily or weekly; BMI is calculated from height and graphed over time on the stats page, alongside weekly distance and training mix.

## Project status

The standalone app now lives in this repository: a dependency-free static web app (`index.html`, `css/styles.css`, `js/library.js`, `js/app.js`) with no build step and no external assets. It implements the daily adaptive schedule, set-by-set logging with a 50+ exercise library and custom exercises, easy / just right / hard feedback with soreness, XP, 12 levels, weekly quests, streaks, badges, and BMI graphing.

Data is stored in the browser's `localStorage`, shaped like the [data model](docs/data-model.md), with JSON export/import on the Stats tab so logs are never trapped. Browser-local data is separate from the earlier Muse prototype — the two do not sync.

### Run it locally

```bash
cd ironpulse
python3 -m http.server 8000
# then open http://localhost:8000
```

Any static file server works; opening `index.html` directly in a browser also works in most cases.

### Deploy to GitHub Pages

Because there is no build step, the repository root is published as-is via GitHub Pages from the `main` branch (root folder), live at https://rampalli-nikhil-sai.github.io/ironpulse/ — still storing each visitor's data in their own browser. It is installable as a progressive web app: add it to your phone's home screen and a service worker caches the app shell so it opens offline at the gym or on a run.

### Documentation

- [Product requirements](docs/product-requirements.md) — who it is for, what it must do, and what success looks like.
- [Training system](docs/training-system.md) — the weekly structure, adaptation rules, and tendon-first principles.
- [Data model](docs/data-model.md) — the entities the app stores and how they relate.
- [Roadmap](docs/roadmap.md) — the path from prototype to standalone app and beyond.

## Training philosophy in one line

Finish most sessions feeling like you could do a little more — then come back tomorrow and do it again.

## Disclaimer

IronPulse is a training aid, not medical advice. It does not diagnose or treat injuries. Persistent pain, sharp pain, or pain that changes how you run should be assessed by a qualified clinician or physiotherapist.
