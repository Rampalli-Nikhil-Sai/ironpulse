# IronPulse — Product Requirements

## The athlete

The first user is a beginner runner with gym access who wants to:

- improve at marathon running;
- build a solid, strong body with great endurance;
- improve tendon health;
- run injury-free.

The product should feel like a knowledgeable senior athlete in their corner: direct, encouraging, and always able to explain *why* today's session looks the way it does.

## Core requirements

### 1. Daily suggested workouts

- Suggest one session per day across these categories: running, strength, mobility, plyometrics, isometrics, tendon strengthening, sprints/strides, and recovery.
- Scale sessions to the athlete's profile (current weekly kilometres, goal, optional race date).
- Explain each session in plain English: its focus, intensity, and why it is scheduled today.
- Revise the future schedule based on logged workouts and feedback (see the [training system](training-system.md)).

### 2. Workout logging

- Log every workout set by set.
- Exercises are chosen from dropdowns backed by a library of 50+ movements, grouped by category.
- If an exercise is not in the library, the athlete can add it manually; custom exercises then appear in the dropdowns.
- A set is either reps × weight (e.g. incline bench press, 12 reps × 10 kg) or a timed hold (e.g. wall sit, 45 s).
- Logs feed the adaptive schedule: completed load and effort change what is suggested next.

### 3. Effort feedback

- After each session, ask how it felt: **easy**, **just right**, or **hard**, plus a soreness note.
- Use that feedback to optimise upcoming workouts — trim after hard days, progress after easy ones, and insert recovery when soreness accumulates.

### 4. Game-style rewards

- Award XP for logging sessions, with larger rewards for key sessions (long run, strength).
- 16 levels, from *First Steps* through race-distance milestones (*5K Finisher*, *10K Finisher*, *Half Marathoner*, *30K Finisher*) to *Marathoner*, so early progress feels fast and later levels feel earned; hidden prestige tiers continue beyond Marathoner.
- Weekly quests (e.g. complete four sessions, one tendon/isometric session, one long or easy run, log body weight once).
- Streaks for consecutive logging days.
- Badges for milestones across categories: first session, ten sessions, tendon work, strength work, plyometrics/sprints, variety, total distance, streaks, body-weight logging, and mobility/recovery.
- Recovery and mobility days must earn rewards too — rest is part of training, and the game should never punish it.

### 5. Body-mass index tracking

- Record body weight daily or weekly, at the athlete's choice.
- Calculate BMI from the profile height.
- Show a BMI graph over time on the stats page, with the healthy-range reference band.
- The stats page also shows weekly distance and the training mix by category.

## Design principles

- **Beginner-safe by default.** When the profile is incomplete, suggest less, not more. Run–walk is always an acceptable way to complete a run.
- **Explain, don't just prescribe.** Every session carries its reasoning.
- **Feedback is the coach.** The plan is a hypothesis; the athlete's effort ratings are the evidence.
- **One-thumb logging.** Recording a session in the gym should take seconds per set.
- **No guilt mechanics.** Missed days reschedule; they do not break the athlete's spirit or erase progress.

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
