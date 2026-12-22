/*
 * IronPulse exercise library, levels, and badges.
 * Plain data, shared by the app; no build step required.
 */
(function (global) {
  "use strict";

  var CATEGORIES = [
    { id: "run", label: "Run" },
    { id: "strength", label: "Strength" },
    { id: "tendon", label: "Tendon" },
    { id: "isometrics", label: "Isometrics" },
    { id: "plyometrics", label: "Plyometrics" },
    { id: "mobility", label: "Mobility" },
    { id: "sprints", label: "Sprints" },
    { id: "recovery", label: "Recovery" }
  ];

  /* timed: true means the natural way to log it is seconds, not reps.
   * distance: true means a continuous run logged as minutes + kilometres
   * (with pace). Short run-category reps (strides, hill repeats) and the
   * sprints category stay in seconds/reps — kilometres make no sense for
   * a 20-second pickup. Custom exercises in the run category are treated
   * as distance runs. */
  var EXERCISES = [
    /* Run */
    { name: "Easy run (conversational)", category: "run", timed: true, distance: true, cue: "You should be able to speak in full sentences." },
    { name: "Run–walk intervals", category: "run", timed: true, distance: true, cue: "Run easy, walk before form breaks down." },
    { name: "Long slow run", category: "run", timed: true, distance: true, cue: "Slowest run of the week. Time on feet is the point." },
    { name: "Tempo run", category: "run", timed: true, distance: true, cue: "Comfortably hard — short phrases only." },
    { name: "12-minute benchmark run", category: "run", timed: true, distance: true, cue: "Test Day: brisk but controlled for 12 minutes — log the kilometres you cover." },
    { name: "Strides (20s pickups)", category: "run", timed: true, cue: "Smooth acceleration, full walk-back recovery." },
    { name: "Hill repeats", category: "run", timed: true, cue: "Strong drive up, easy jog or walk down." },
    { name: "Treadmill", category: "run", timed: true, distance: true, cue: "Set the belt easy, run tall, log minutes and kilometres." },

    /* Strength */
    { name: "Squat", category: "strength", cue: "Feet shoulder-width, sit hips down and back, drive through the whole foot." },
    { name: "Goblet squat", category: "strength", cue: "Chest tall, knees track over toes." },
    { name: "Romanian deadlift", category: "strength", cue: "Hinge with soft knees, weight close to legs." },
    { name: "Deadlift", category: "strength", cue: "Bar close, flat back, push the floor away." },
    { name: "Bulgarian split squat", category: "strength", cue: "Single-leg strength is running strength." },
    { name: "Step-up (knee height)", category: "strength", cue: "Drive through the whole foot, control the lowering." },
    { name: "Hip thrust", category: "strength", cue: "Pause at the top, ribs down." },
    { name: "Leg press", category: "strength", cue: "Full foot pressure, do not lock out hard." },
    { name: "Walking lunge", category: "strength", cue: "Long stride, torso tall." },
    { name: "Single-leg Romanian deadlift", category: "strength", cue: "Hips square, slow and balanced." },
    { name: "Incline bench press", category: "strength", cue: "Shoulder blades pinned, controlled touch." },
    { name: "Bench press", category: "strength", cue: "Feet planted, consistent bar path." },
    { name: "Chest press", category: "strength", cue: "Machine or dumbbells: shoulder blades back, press without shrugging." },
    { name: "Overhead press", category: "strength", cue: "Glutes tight, ribs down." },
    { name: "Shoulder press", category: "strength", cue: "Press up without shrugging or arching." },
    { name: "Bicep curl", category: "strength", cue: "Elbows pinned, no swinging, full stretch." },
    { name: "Lat pulldown", category: "strength", cue: "Pull elbows to ribs, full stretch at the top." },
    { name: "Seated cable row", category: "strength", cue: "Chest up, squeeze shoulder blades." },
    { name: "Pull-up / assisted pull-up", category: "strength", cue: "Full hang to chin over bar." },
    { name: "Push-up", category: "strength", cue: "One straight line from head to heels." },
    { name: "Dead bug", category: "strength", cue: "Low back glued to the floor." },
    { name: "Pallof press", category: "strength", cue: "Resist rotation, exhale on the press." },
    { name: "Farmer's carry", category: "strength", timed: true, cue: "Tall posture, heavy in both hands." },
    { name: "Copenhagen plank", category: "strength", timed: true, cue: "Groin and adductor strength for runners." },

    /* Tendon */
    { name: "Heavy slow calf raise (straight knee)", category: "tendon", cue: "3s up, 3s down, full range off a step. Achilles builder." },
    { name: "Heavy slow calf raise (bent knee)", category: "tendon", cue: "Targets the soleus — the marathon muscle." },
    { name: "Single-leg calf raise", category: "tendon", cue: "Slow tempo, no bouncing." },
    { name: "Calf raise", category: "tendon", cue: "Full range, pause at the top, slow lowering." },
    { name: "Tibialis raise", category: "tendon", cue: "Shin strength, back to a wall." },
    { name: "Spanish squat hold", category: "tendon", timed: true, cue: "Patellar tendon loading, shins vertical." },
    { name: "Isometric calf hold (mid-range)", category: "tendon", timed: true, cue: "Pain-calming Achilles isometric." },
    { name: "Nordic hamstring lower (assisted)", category: "tendon", cue: "Lower as slowly as you can control." },
    { name: "Single-leg balance reach", category: "tendon", cue: "Ankle stability in all directions." },

    /* Isometrics */
    { name: "Wall sit", category: "isometrics", timed: true, cue: "Knees around 90 degrees, steady breathing." },
    { name: "Split-squat isometric hold", category: "isometrics", timed: true, cue: "Front shin vertical, heel slightly raised." },
    { name: "Glute bridge hold", category: "isometrics", timed: true, cue: "Ribs down, squeeze at the top." },
    { name: "Side plank", category: "isometrics", timed: true, cue: "Hips stacked, one long line." },
    { name: "Plank", category: "isometrics", timed: true, cue: "Glutes and quads switched on." },

    /* Plyometrics */
    { name: "Pogo hops", category: "plyometrics", cue: "Stiff ankles, quiet landings, low height." },
    { name: "Countermovement jump", category: "plyometrics", cue: "Explode up, stick the landing." },
    { name: "Box jump (low box)", category: "plyometrics", cue: "Step down, never jump down." },
    { name: "Bounding", category: "plyometrics", cue: "Exaggerated running strides, tall posture." },
    { name: "Lateral hops", category: "plyometrics", cue: "Side to side, stick each landing." },
    { name: "Skipping for height", category: "plyometrics", cue: "Drive the knee, spring off the ankle." },

    /* Mobility */
    { name: "90/90 hip switches", category: "mobility", cue: "Slow rotations, tall chest." },
    { name: "World's greatest stretch", category: "mobility", cue: "Lunge, rotate, reach — both sides." },
    { name: "Couch stretch", category: "mobility", timed: true, cue: "Hip flexors and quads, glute squeezed." },
    { name: "Ankle rocks (knee to wall)", category: "mobility", cue: "Heel stays down." },
    { name: "Thoracic openers", category: "mobility", cue: "Rotate from the upper back." },
    { name: "Deep squat hold", category: "mobility", timed: true, cue: "Sit in it, breathe, shift weight." },
    { name: "Cat–cow", category: "mobility", cue: "Move segment by segment." },
    { name: "Leg swings (front/side)", category: "mobility", cue: "Relaxed swing, growing range." },

    /* Sprints */
    { name: "Hill sprints (10s)", category: "sprints", timed: true, cue: "Max intent, full recovery between reps." },
    { name: "Flat sprints (60m)", category: "sprints", timed: true, cue: "Fast but relaxed, walk back fully." },
    { name: "Fartlek pickups", category: "sprints", timed: true, cue: "Surge to a landmark, float back to easy." },

    /* Recovery */
    { name: "Easy walk", category: "recovery", timed: true, cue: "Blood flow without load." },
    { name: "Easy bike / swim", category: "recovery", timed: true, cue: "Zone 1, nasal breathing." },
    { name: "Cycling", category: "recovery", timed: true, cue: "Easy spinning, Zone 1, nasal breathing." },
    { name: "Foam roll / self-massage", category: "recovery", timed: true, cue: "Slow passes on sore spots." },
    { name: "Breathing + stretch routine", category: "recovery", timed: true, cue: "Downshift the nervous system." }
  ];

  /* 16 visible levels: race-distance milestones (5K, 10K, Half
   * Marathoner, 30K) build towards Marathoner at 17,200 XP — roughly
   * 6-7 months logging daily, 7-8 months at five days a week. Gaps
   * grow smoothly (250 XP early, 1,900 XP for the final step) while
   * XP per session stays constant. Beyond Marathoner sits hidden
   * prestige (Marathoner II, III, ... every +6,000 XP), computed in
   * app.js and never listed here, so it stays a surprise. */
  var LEVELS = [
    { level: 1, title: "First Steps", xp: 0 },
    { level: 2, title: "Warm-Up Act", xp: 250 },
    { level: 3, title: "Habit Builder", xp: 600 },
    { level: 4, title: "Base Builder", xp: 1100 },
    { level: 5, title: "Tendon Guardian", xp: 1800 },
    { level: 6, title: "Iron Legs", xp: 2700 },
    { level: 7, title: "5K Finisher", xp: 3700 },
    { level: 8, title: "Endurance Engine", xp: 4800 },
    { level: 9, title: "10K Finisher", xp: 6000 },
    { level: 10, title: "Tempo Tamer", xp: 7300 },
    { level: 11, title: "Half Marathoner", xp: 8700 },
    { level: 12, title: "Long-Run Local", xp: 10200 },
    { level: 13, title: "30K Finisher", xp: 11800 },
    { level: 14, title: "Marathon Material", xp: 13500 },
    { level: 15, title: "Race Ready", xp: 15300 },
    { level: 16, title: "Marathoner", xp: 17200 }
  ];

  var BADGE_XP = 50;

  global.IronPulseLibrary = {
    CATEGORIES: CATEGORIES,
    EXERCISES: EXERCISES,
    LEVELS: LEVELS,
    BADGE_XP: BADGE_XP
  };
})(typeof window !== "undefined" ? window : globalThis);
