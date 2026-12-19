# IronPulse — Roadmap

## Phase 0 — Prototype (done)

- Working app inside Muse: daily adaptive sessions, set-by-set logging with exercise dropdowns and custom exercises, easy / just right / hard feedback, XP, levels, quests, streaks, badges, and BMI graphing.
- Training system and product requirements documented in this repository.

## Phase 1 — Standalone codebase in this repo

- Recreate the app as a standalone web codebase here in `ironpulse`, following the [product requirements](product-requirements.md) and [data model](data-model.md).
- Start with browser-local storage so it runs anywhere with no backend; keep the data shape identical to the prototype so records can be imported later.
- Match the prototype's behaviour: weekly structure, adaptation rules, rewards, and stats.

## Phase 2 — Make it a daily habit

- Morning session summaries and gentle reminders.
- Import/export of workout history (so data is never trapped).
- Richer stats: strength progression per exercise, tendon-session consistency, effort trends.

## Phase 3 — Marathon build-up

- Phase-based planning (base → build → peak → taper) anchored to a race date.
- Longer long-runs, marathon-pace segments, and fuelling practice reminders.
- Race-week checklist and post-race recovery plan.

## Phase 4 — Sync and beyond

- Optional account and cloud sync so logs follow the athlete across devices.
- Wearable/health-platform import (e.g. Apple Health) to pre-fill runs, sleep, and weight.
- Only consider social features once the solo experience is excellent.

## Principles that do not change

- Beginner-safe defaults and tendon-first progression.
- Every session explains why it exists.
- Feedback adapts the plan; the plan never punishes the athlete.
- Recovery earns rewards.
