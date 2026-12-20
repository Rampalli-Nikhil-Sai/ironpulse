/*
 * IronPulse standalone app.
 * Local-first: data lives in browser localStorage, shaped like
 * docs/data-model.md, and optionally syncs across devices through
 * Firebase when js/firebase-config.js is filled in (js/firebase-sync.js).
 * Pure logic (schedule, adaptation, XP, BMI) is kept separate from DOM
 * rendering so it can be unit-tested in Node.
 */
(function (global) {
  "use strict";

  var Lib = global.IronPulseLibrary;
  if (!Lib && typeof require === "function") {
    require("./library.js");
    Lib = global.IronPulseLibrary;
  }
  var CATEGORIES = Lib.CATEGORIES;
  var EXERCISES = Lib.EXERCISES;
  var LEVELS = Lib.LEVELS;
  var BADGE_XP = Lib.BADGE_XP;
  var STORAGE_KEY = "ironpulse.v1";

  /* ---------------- small utilities ---------------- */

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  /* Local-date ISO string (yyyy-mm-dd), avoiding UTC day drift. */
  function toISODate(date) {
    return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate());
  }

  function parseISODate(iso) {
    var parts = String(iso).split("-");
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }

  function addDays(iso, days) {
    var d = parseISODate(iso);
    d.setDate(d.getDate() + days);
    return toISODate(d);
  }

  function diffDays(fromIso, toIso) {
    var ms = parseISODate(toIso) - parseISODate(fromIso);
    return Math.round(ms / 86400000);
  }

  function mondayOf(iso) {
    var d = parseISODate(iso);
    var shift = (d.getDay() + 6) % 7; /* Monday = 0 */
    d.setDate(d.getDate() - shift);
    return toISODate(d);
  }

  function formatDate(iso) {
    return parseISODate(iso).toLocaleDateString("en-GB", {
      weekday: "short", day: "numeric", month: "short"
    });
  }

  function escapeHtml(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function categoryLabel(id) {
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i].id === id) return CATEGORIES[i].label;
    }
    return id;
  }

  function exerciseByName(state, name) {
    var all = EXERCISES.concat(state.custom_exercises || []);
    for (var i = 0; i < all.length; i++) {
      if (all[i].name === name) return all[i];
    }
    return null;
  }

  /* ---------------- state ---------------- */

  function emptyState() {
    return {
      profile: null,
      plan_start: null,
      workouts: [],
      custom_exercises: [],
      body_metrics: [],
      /* ISO timestamp of the last change; drives cloud-sync conflicts. */
      updated_at: null
    };
  }

  function normaliseState(raw) {
    var state = emptyState();
    if (!raw || typeof raw !== "object") return state;
    if (raw.profile && typeof raw.profile === "object") state.profile = raw.profile;
    if (typeof raw.plan_start === "string") state.plan_start = raw.plan_start;
    if (Array.isArray(raw.workouts)) state.workouts = raw.workouts;
    if (Array.isArray(raw.custom_exercises)) state.custom_exercises = raw.custom_exercises;
    if (Array.isArray(raw.body_metrics)) state.body_metrics = raw.body_metrics;
    if (typeof raw.updated_at === "string") state.updated_at = raw.updated_at;
    return state;
  }

  function stateHasData(state) {
    if (!state) return false;
    var profile = state.profile || {};
    return !!(profile.height_cm || profile.current_weekly_km ||
      profile.goal || profile.race_date ||
      (state.workouts && state.workouts.length) ||
      (state.body_metrics && state.body_metrics.length) ||
      (state.custom_exercises && state.custom_exercises.length));
  }

  /* ---------------- BMI ---------------- */

  function computeBmi(weightKg, heightCm) {
    if (!weightKg || !heightCm) return null;
    var heightM = heightCm / 100;
    return round1(weightKg / (heightM * heightM));
  }

  /* ---------------- weekly structure & schedule ---------------- */

  /*
   * Session templates in rotation order. Durations are functions of the
   * scaled context so beginner-safe defaults stay gentle.
   * Each exercise: [name, prescription, sets] where a set is
   * {reps} or {duration_sec}.
   */
  function setsOf(count, set) {
    var out = [];
    for (var i = 0; i < count; i++) out.push(Object.assign({}, set));
    return out;
  }

  var TEMPLATES = [
    {
      key: "long",
      title: "Long Slow Run",
      category: "run",
      demanding: true,
      intensity: "Easy (Zone 2)",
      focus: "The marathon builder: slow, steady time on feet.",
      why: "The long run grows aerobic endurance and teaches tendons to tolerate duration — the core marathon skill.",
      coachTip: "Start slower than feels necessary. Run–walk (for example 4 min run / 1 min walk) keeps form clean and tendons happy.",
      build: function (ctx) {
        return {
          durationMin: ctx.longRunMin,
          distanceKm: round1(ctx.longRunMin / 7),
          xp: 95,
          exercises: [
            { name: "Long slow run", prescription: ctx.longRunMin + " min very easy, run–walk as needed", sets: [{ duration_sec: ctx.longRunMin * 60 }] },
            { name: "Single-leg balance reach", prescription: "2 × 6 / side afterwards", sets: setsOf(2, { reps: 6 }) }
          ]
        };
      }
    },
    {
      key: "recovery-tendon",
      title: "Recovery + Tendon Top-Up",
      category: "tendon",
      demanding: false,
      intensity: "Easy",
      focus: "Flush the legs, top up calf, soleus, and shin strength.",
      why: "Tendons love frequent, moderate loading. This short session is injury insurance for the week ahead.",
      coachTip: "Keep it genuinely easy. Slow calf work, no bouncing, finish fresher than you started.",
      build: function () {
        return {
          durationMin: 35, distanceKm: null, xp: 80,
          exercises: [
            { name: "Easy bike / swim", prescription: "20 min Zone 1 (or walk)", sets: [{ duration_sec: 1200 }] },
            { name: "Single-leg calf raise", prescription: "3 × 12 slow", sets: setsOf(3, { reps: 12 }) },
            { name: "Tibialis raise", prescription: "2 × 15", sets: setsOf(2, { reps: 15 }) },
            { name: "Thoracic openers", prescription: "2 × 8 / side", sets: setsOf(2, { reps: 8 }) }
          ]
        };
      }
    },
    {
      key: "strength-a",
      title: "Strength A — Runner's Legs",
      category: "strength",
      demanding: true,
      intensity: "Moderate–hard",
      focus: "Heavy-ish legs plus Achilles and soleus tendon loading.",
      why: "Strong legs and stiff, capable tendons are what let running volume grow without breaking down.",
      coachTip: "Leave about two reps in reserve on every set. Tendon work is slow: 3 seconds up, 3 seconds down, full range.",
      build: function () {
        return {
          durationMin: 55, distanceKm: null, xp: 105,
          exercises: [
            { name: "Goblet squat", prescription: "3 × 8", sets: setsOf(3, { reps: 8 }) },
            { name: "Romanian deadlift", prescription: "3 × 8", sets: setsOf(3, { reps: 8 }) },
            { name: "Bulgarian split squat", prescription: "2 × 8 / side", sets: setsOf(2, { reps: 8 }) },
            { name: "Heavy slow calf raise (straight knee)", prescription: "3 × 10, 3s up / 3s down", sets: setsOf(3, { reps: 10 }) },
            { name: "Heavy slow calf raise (bent knee)", prescription: "3 × 10, 3s up / 3s down", sets: setsOf(3, { reps: 10 }) },
            { name: "Dead bug", prescription: "2 × 10", sets: setsOf(2, { reps: 10 }) }
          ]
        };
      }
    },
    {
      key: "easy-strides",
      title: "Easy Run + Strides",
      category: "run",
      demanding: false,
      intensity: "Easy (Zone 2)",
      focus: "Conversational aerobic work, then smooth speed touches.",
      why: "Easy volume builds the engine; short relaxed strides keep leg speed and coordination without much fatigue cost.",
      coachTip: "If you cannot speak in full sentences, slow down. Strides are fast and relaxed, never a sprint.",
      build: function (ctx) {
        return {
          durationMin: ctx.easyRunMin + 10,
          distanceKm: round1(ctx.easyRunMin / 7),
          xp: 90,
          exercises: [
            { name: "Easy run (conversational)", prescription: ctx.easyRunMin + " min easy, run–walk as needed", sets: [{ duration_sec: ctx.easyRunMin * 60 }] },
            { name: "Strides (20s pickups)", prescription: "4 × 20s, walk back fully", sets: setsOf(4, { duration_sec: 20 }) }
          ]
        };
      }
    },
    {
      key: "mobility-spring",
      title: "Mobility, Isometrics & Spring",
      category: "isometrics",
      demanding: true,
      intensity: "Moderate",
      focus: "Joint range, tendon-friendly isometrics, and a small plyometric dose.",
      why: "Isometrics calm and strengthen tendons; tiny plyometric doses teach springy, economical landings.",
      coachTip: "Plyometrics are a spice, not a meal — low hops, quiet landings, stop while it still feels springy. Skip hops entirely if anything hurts.",
      build: function () {
        return {
          durationMin: 40, distanceKm: null, xp: 75,
          exercises: [
            { name: "World's greatest stretch", prescription: "2 × 5 / side", sets: setsOf(2, { reps: 5 }) },
            { name: "Ankle rocks (knee to wall)", prescription: "2 × 10 / side", sets: setsOf(2, { reps: 10 }) },
            { name: "Spanish squat hold", prescription: "4 × 40s", sets: setsOf(4, { duration_sec: 40 }) },
            { name: "Split-squat isometric hold", prescription: "3 × 30s / side", sets: setsOf(3, { duration_sec: 30 }) },
            { name: "Pogo hops", prescription: "3 × 15 low and quiet", sets: setsOf(3, { reps: 15 }) },
            { name: "Copenhagen plank", prescription: "2 × 20s / side", sets: setsOf(2, { duration_sec: 20 }) }
          ]
        };
      }
    },
    {
      key: "strength-b",
      title: "Strength B — Upper & Posterior",
      category: "strength",
      demanding: true,
      intensity: "Moderate–hard",
      focus: "Press, pull, hinge, and trunk — a solid body that holds form late in a marathon.",
      why: "Upper-body and posterior-chain strength keep posture tall when marathon fatigue tries to fold you in half.",
      coachTip: "Log every set. Small weight jumps week to week are the goal, not personal records.",
      build: function () {
        return {
          durationMin: 55, distanceKm: null, xp: 105,
          exercises: [
            { name: "Incline bench press", prescription: "3 × 10", sets: setsOf(3, { reps: 10 }) },
            { name: "Lat pulldown", prescription: "3 × 10", sets: setsOf(3, { reps: 10 }) },
            { name: "Hip thrust", prescription: "3 × 10", sets: setsOf(3, { reps: 10 }) },
            { name: "Seated cable row", prescription: "2 × 12", sets: setsOf(2, { reps: 12 }) },
            { name: "Single-leg Romanian deadlift", prescription: "2 × 8 / side", sets: setsOf(2, { reps: 8 }) },
            { name: "Farmer's carry", prescription: "3 × 40s heavy", sets: setsOf(3, { duration_sec: 40 }) }
          ]
        };
      }
    },
    {
      key: "rest",
      title: "Rest & Mobility Snack",
      category: "recovery",
      demanding: false,
      intensity: "Very easy",
      focus: "Full rest, or 15 minutes of easy mobility if you feel stiff.",
      why: "Adaptation happens between sessions. Arrive at the next long run fresh.",
      coachTip: "Rest is training. Log it, earn the XP, and let the tendons remodel.",
      build: function () {
        return {
          durationMin: 15, distanceKm: null, xp: 50,
          exercises: [
            { name: "Couch stretch", prescription: "2 × 60s / side", sets: setsOf(2, { duration_sec: 60 }) },
            { name: "90/90 hip switches", prescription: "2 × 8", sets: setsOf(2, { reps: 8 }) },
            { name: "Deep squat hold", prescription: "2 × 60s", sets: setsOf(2, { duration_sec: 60 }) },
            { name: "Easy walk", prescription: "Optional 15 min", sets: [{ duration_sec: 900 }] }
          ]
        };
      }
    }
  ];

  function recoverySwapSession() {
    return {
      key: "recovery-swap",
      title: "Recovery Swap — Mobility & Isometrics",
      category: "recovery",
      demanding: false,
      intensity: "Very easy",
      focus: "Your feedback asked for recovery, so the demanding session moves aside today.",
      why: "High soreness or a hard rating means tissues need another day. Gentle isometrics keep tendons happy without adding load.",
      coachTip: "Blood flow, breathing, and patience. Tomorrow's plan will reassess from how you feel.",
      durationMin: 25, distanceKm: null, xp: 60,
      exercises: [
        { name: "Easy walk", prescription: "15 min relaxed", sets: [{ duration_sec: 900 }] },
        { name: "Isometric calf hold (mid-range)", prescription: "3 × 40s / side", sets: setsOf(3, { duration_sec: 40 }) },
        { name: "Wall sit", prescription: "3 × 40s", sets: setsOf(3, { duration_sec: 40 }) },
        { name: "Breathing + stretch routine", prescription: "5 min", sets: [{ duration_sec: 300 }] }
      ]
    };
  }

  function planAnchor(state, todayIso) {
    if (state.plan_start) return state.plan_start;
    if (state.workouts.length) {
      var dates = state.workouts.map(function (w) { return w.date; }).sort();
      return dates[0];
    }
    return todayIso;
  }

  function latestWorkoutBefore(state, isoDate) {
    var sorted = state.workouts.slice().sort(function (a, b) {
      return a.date < b.date ? 1 : -1;
    });
    for (var i = 0; i < sorted.length; i++) {
      if (sorted[i].date < isoDate) return sorted[i];
    }
    return null;
  }

  /*
   * Adaptation from the most recent feedback:
   *  - hard rating or high soreness (3) within 2 days -> swap the next
   *    demanding session for recovery;
   *  - hard rating or moderate soreness (2) -> trim load by about 20%;
   *  - easy rating with low soreness -> small progression (+10%);
   *  - just right -> hold.
   * `adaptationUsed` ensures a swap/trim applies once, not all week.
   */
  function adaptationFor(state, isoDate) {
    var latest = latestWorkoutBefore(state, isoDate);
    if (!latest) return { type: "none" };
    var gap = diffDays(latest.date, isoDate);
    if (gap < 1 || gap > 2) return { type: "none" };
    var soreness = Number(latest.soreness || 0);
    if (latest.felt === "hard" || soreness >= 3) {
      return {
        type: "swap-or-trim",
        note: "Adapted from your last session (" + formatDate(latest.date) + ", rated " +
          feltLabel(latest.felt).toLowerCase() +
          (soreness >= 3 ? ", high soreness" : "") +
          "): demanding work is swapped or trimmed so you recover properly."
      };
    }
    if (soreness === 2) {
      return {
        type: "trim",
        note: "Adapted from your last session (" + formatDate(latest.date) +
          ", moderate soreness): today's load is trimmed by about 20%."
      };
    }
    if (latest.felt === "easy" && soreness <= 1) {
      return {
        type: "progress",
        note: "Your last session felt easy, so today earns a small progression. Keep the same relaxed effort."
      };
    }
    return { type: "none" };
  }

  function scaleSession(session, factor, noteSuffix) {
    session.durationMin = Math.max(10, Math.round(session.durationMin * factor));
    if (session.distanceKm) session.distanceKm = round1(session.distanceKm * factor);
    session.exercises = session.exercises.map(function (ex) {
      var copy = Object.assign({}, ex);
      copy.sets = ex.sets.map(function (set) {
        var s = Object.assign({}, set);
        if (s.duration_sec && s.duration_sec >= 300) {
          s.duration_sec = Math.round(s.duration_sec * factor / 60) * 60;
        }
        return s;
      });
      return copy;
    });
    if (noteSuffix) session.prescriptionNote = noteSuffix;
    return session;
  }

  function sessionForDate(state, isoDate, todayIso, adaptationState) {
    var anchor = planAnchor(state, todayIso);
    var dayIndex = diffDays(anchor, isoDate);
    var week = dayIndex >= 0 ? Math.floor(dayIndex / 7) + 1 : 1;
    var templateIndex = ((dayIndex % 7) + 7) % 7;
    var template = TEMPLATES[templateIndex];
    var deload = week % 4 === 0;

    var weeklyKm = state.profile && state.profile.current_weekly_km
      ? Number(state.profile.current_weekly_km) : 0;
    /* Beginner-safe defaults when the profile is missing: suggest less. */
    var baseLong = weeklyKm > 0 ? clamp(Math.round(weeklyKm * 2.2), 25, 120) : 30;
    var baseEasy = weeklyKm > 0 ? clamp(Math.round(weeklyKm * 1.4), 20, 60) : 20;
    var progression = 1 + Math.min(0.4, (week - 1) * 0.05);
    var ctx = {
      longRunMin: Math.round(baseLong * progression),
      easyRunMin: Math.round(baseEasy * progression)
    };

    var built = template.build(ctx);
    var session = {
      date: isoDate,
      week: week,
      deload: deload,
      key: template.key,
      title: template.title,
      category: template.category,
      demanding: template.demanding,
      intensity: template.intensity,
      focus: template.focus,
      why: template.why,
      coachTip: template.coachTip,
      durationMin: built.durationMin,
      distanceKm: built.distanceKm,
      xp: built.xp,
      exercises: built.exercises,
      adaptationNote: null
    };

    if (deload) {
      scaleSession(session, 0.7);
      session.why += " This is a deload week (every fourth week), so volume is reduced while adaptation catches up.";
    }

    var adaptation = adaptationFor(state, isoDate);
    var alreadyUsed = adaptationState && adaptationState.used;
    if (!alreadyUsed && adaptation.type === "swap-or-trim" && session.demanding) {
      var swap = recoverySwapSession();
      swap.date = isoDate;
      swap.week = week;
      swap.deload = deload;
      swap.adaptationNote = adaptation.note;
      swap.swappedFrom = session.title;
      if (adaptationState) adaptationState.used = true;
      return swap;
    }
    if (!alreadyUsed && (adaptation.type === "trim" || adaptation.type === "swap-or-trim")) {
      scaleSession(session, 0.8);
      session.adaptationNote = adaptation.note;
      if (adaptationState) adaptationState.used = true;
    } else if (!alreadyUsed && adaptation.type === "progress" && session.category === "run") {
      scaleSession(session, 1.1);
      session.adaptationNote = adaptation.note;
      if (adaptationState) adaptationState.used = true;
    }
    return session;
  }

  function schedule(state, todayIso, days) {
    var adaptationState = { used: false };
    var out = [];
    for (var i = 0; i < days; i++) {
      out.push(sessionForDate(state, addDays(todayIso, i), todayIso, adaptationState));
    }
    return out;
  }

  /* ---------------- rewards ---------------- */

  function feltLabel(felt) {
    if (felt === "easy") return "Easy";
    if (felt === "hard") return "Hard";
    return "Just right";
  }

  function xpForWorkout(workout) {
    var base = {
      run: 80, strength: 100, tendon: 70, isometrics: 70,
      plyometrics: 70, mobility: 50, sprints: 70, recovery: 50
    }[workout.category] || 60;
    if (workout.category === "run" && Number(workout.duration_min || 0) >= 40) base = 95;
    var exerciseBonus = Math.min(25, (workout.exercises || []).length * 5);
    return base + exerciseBonus;
  }

  function sessionCategories(workout) {
    var cats = {};
    if (workout.category) cats[workout.category] = true;
    (workout.exercises || []).forEach(function (ex) {
      if (ex.category) cats[ex.category] = true;
    });
    return Object.keys(cats);
  }

  function countSessionsWith(state, categories) {
    return state.workouts.filter(function (w) {
      var cats = sessionCategories(w);
      return categories.some(function (c) { return cats.indexOf(c) !== -1; });
    }).length;
  }

  function totalDistanceKm(state) {
    return round1(state.workouts.reduce(function (sum, w) {
      return sum + (Number(w.distance_km) || 0);
    }, 0));
  }

  function currentStreak(state, todayIso) {
    var days = {};
    state.workouts.forEach(function (w) { days[w.date] = true; });
    var cursor = days[todayIso] ? todayIso : addDays(todayIso, -1);
    var streak = 0;
    while (days[cursor]) {
      streak++;
      cursor = addDays(cursor, -1);
    }
    return streak;
  }

  function longestStreak(state) {
    var dates = Object.keys(state.workouts.reduce(function (acc, w) {
      acc[w.date] = true;
      return acc;
    }, {})).sort();
    var best = 0, run = 0, prev = null;
    dates.forEach(function (date) {
      run = prev && diffDays(prev, date) === 1 ? run + 1 : 1;
      best = Math.max(best, run);
      prev = date;
    });
    return best;
  }

  function badges(state) {
    var variety = {};
    state.workouts.forEach(function (w) {
      sessionCategories(w).forEach(function (c) { variety[c] = true; });
    });
    var defs = [
      { id: "first", icon: "👣", name: "First Steps", desc: "Log your first session", progress: state.workouts.length, target: 1 },
      { id: "ten", icon: "🧱", name: "Ten Sessions Deep", desc: "Log 10 sessions", progress: state.workouts.length, target: 10 },
      { id: "tendon", icon: "🛡️", name: "Tendon Guardian", desc: "Complete 5 tendon or isometric sessions", progress: countSessionsWith(state, ["tendon", "isometrics"]), target: 5 },
      { id: "iron", icon: "🏋️", name: "Iron Legs", desc: "Complete 5 strength sessions", progress: countSessionsWith(state, ["strength"]), target: 5 },
      { id: "spring", icon: "⚡", name: "Spring Loaded", desc: "Complete 4 plyometric or sprint sessions", progress: countSessionsWith(state, ["plyometrics", "sprints"]), target: 4 },
      { id: "variety", icon: "🔀", name: "Variety Pack", desc: "Train in 5 different categories", progress: Object.keys(variety).length, target: 5 },
      { id: "distance", icon: "🛣️", name: "Century Club", desc: "Run 100 km in total", progress: Math.floor(totalDistanceKm(state)), target: 100 },
      { id: "streak", icon: "🔥", name: "On a Roll", desc: "Reach a 5-day logging streak", progress: longestStreak(state), target: 5 },
      { id: "data", icon: "📈", name: "Data Driven", desc: "Record body weight 4 times", progress: state.body_metrics.length, target: 4 },
      { id: "mobility", icon: "🍃", name: "Supple Leopard", desc: "Complete 5 mobility or recovery sessions", progress: countSessionsWith(state, ["mobility", "recovery"]), target: 5 }
    ];
    return defs.map(function (badge) {
      badge.progress = Math.min(badge.progress, badge.target);
      badge.unlocked = badge.progress >= badge.target;
      badge.xp = BADGE_XP;
      return badge;
    });
  }

  function totalXp(state) {
    var workoutXp = state.workouts.reduce(function (sum, w) {
      return sum + (Number(w.xp_awarded) || xpForWorkout(w));
    }, 0);
    var badgeXp = badges(state).filter(function (b) { return b.unlocked; }).length * BADGE_XP;
    return workoutXp + badgeXp;
  }

  function levelForXp(xp) {
    var current = LEVELS[0];
    var next = null;
    for (var i = 0; i < LEVELS.length; i++) {
      if (xp >= LEVELS[i].xp) {
        current = LEVELS[i];
        next = LEVELS[i + 1] || null;
      }
    }
    var into = xp - current.xp;
    var span = next ? next.xp - current.xp : 0;
    return {
      level: current.level,
      title: current.title,
      xp: xp,
      nextTitle: next ? next.title : null,
      xpIntoLevel: into,
      xpForNextLevel: next ? next.xp - xp : 0,
      percent: next ? clamp(Math.round(into / span * 100), 0, 100) : 100
    };
  }

  function weeklyQuests(state, todayIso) {
    var monday = mondayOf(todayIso);
    var sunday = addDays(monday, 6);
    var thisWeek = state.workouts.filter(function (w) {
      return w.date >= monday && w.date <= sunday;
    });
    var tendon = thisWeek.filter(function (w) {
      var cats = sessionCategories(w);
      return cats.indexOf("tendon") !== -1 || cats.indexOf("isometrics") !== -1;
    }).length;
    var longRun = thisWeek.filter(function (w) {
      return w.category === "run" && Number(w.duration_min || 0) >= 40;
    }).length;
    var weighIns = state.body_metrics.filter(function (m) {
      return m.date >= monday && m.date <= sunday;
    }).length;
    var quests = [
      { id: "sessions", name: "Complete 4 sessions this week", progress: thisWeek.length, target: 4 },
      { id: "tendon", name: "1 tendon / isometric session", progress: tendon, target: 1 },
      { id: "long", name: "1 long or easy run of 40+ minutes", progress: longRun, target: 1 },
      { id: "weigh", name: "Log body weight once", progress: weighIns, target: 1 }
    ];
    return quests.map(function (q) {
      q.progress = Math.min(q.progress, q.target);
      q.done = q.progress >= q.target;
      return q;
    });
  }

  /* ---------------- stats ---------------- */

  function weeklyDistance(state, todayIso, weeks) {
    var out = [];
    var thisMonday = mondayOf(todayIso);
    for (var i = weeks - 1; i >= 0; i--) {
      var start = addDays(thisMonday, -7 * i);
      var end = addDays(start, 6);
      var inWeek = state.workouts.filter(function (w) {
        return w.date >= start && w.date <= end;
      });
      out.push({
        weekStart: start,
        km: round1(inWeek.reduce(function (sum, w) {
          return sum + (Number(w.distance_km) || 0);
        }, 0)),
        sessions: inWeek.length
      });
    }
    return out;
  }

  function trainingMix(state) {
    var counts = {};
    state.workouts.forEach(function (w) {
      counts[w.category] = (counts[w.category] || 0) + 1;
    });
    return CATEGORIES.map(function (cat) {
      return { category: cat.id, label: cat.label, sessions: counts[cat.id] || 0 };
    }).filter(function (row) { return row.sessions > 0; })
      .sort(function (a, b) { return b.sessions - a.sessions; });
  }

  /* ---------------- browser app ---------------- */

  var state = emptyState();
  var todayIso = toISODate(new Date());

  function loadState() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      state = normaliseState(raw ? JSON.parse(raw) : null);
    } catch (err) {
      state = emptyState();
    }
    /*
     * Backfill updated_at for states saved before cloud sync existed.
     * Use an old timestamp (plan start, else epoch) rather than "now",
     * so real cloud data from another device wins the first comparison
     * instead of stale local data looking brand new. The local copy is
     * backed up before any cloud overwrite (see applyRemoteState).
     */
    if (stateHasData(state) && !state.updated_at) {
      state.updated_at = state.plan_start
        ? state.plan_start + "T00:00:00.000Z"
        : "1970-01-01T00:00:00.000Z";
      try {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (err) { /* storage unavailable; app still runs in memory */ }
    }
  }

  /*
   * Persist state. Every local mutation bumps updated_at and notifies
   * the sync layer; saves that apply cloud data pass
   * { keepTimestamp: true, fromSync: true } so they neither look like
   * new local edits nor echo back to the cloud.
   */
  function saveState(options) {
    options = options || {};
    if (!options.keepTimestamp) {
      state.updated_at = new Date().toISOString();
    }
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) { /* storage full/blocked; keep running in memory */ }
    if (!options.fromSync && global.IronPulseSync &&
        typeof global.IronPulseSync.onLocalSave === "function") {
      global.IronPulseSync.onLocalSave();
    }
  }

  /* Bridge used by js/firebase-sync.js (and only by it). */
  function syncBridge() {
    return {
      getState: function () {
        return JSON.parse(JSON.stringify(state));
      },
      hasData: function () { return stateHasData(state); },
      touchState: function () {
        state.updated_at = new Date().toISOString();
        try {
          global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (err) { /* ignore */ }
      },
      applyRemoteState: function (remoteState, options) {
        options = options || {};
        var backupKey = null;
        if (options.backup && stateHasData(state)) {
          backupKey = "ironpulse-backup-" +
            new Date().toISOString().replace(/[:.]/g, "-");
          try {
            global.localStorage.setItem(backupKey, JSON.stringify({
              app: "ironpulse",
              version: 1,
              backed_up_at: new Date().toISOString(),
              reason: "replaced by newer cloud data during sync",
              data: state
            }));
          } catch (err) { backupKey = null; }
        }
        state = normaliseState(remoteState);
        saveState({ keepTimestamp: true, fromSync: true });
        if (typeof document !== "undefined") {
          buildLogForm(null);
          renderAll();
        }
        return { backupKey: backupKey };
      },
      toast: toast
    };
  }

  function $(id) { return document.getElementById(id); }

  function toast(message) {
    var el = $("toast");
    el.textContent = message;
    el.classList.remove("hidden");
    global.clearTimeout(toast._timer);
    toast._timer = global.setTimeout(function () {
      el.classList.add("hidden");
    }, 4200);
  }

  function allExercises() {
    return EXERCISES.concat(state.custom_exercises);
  }

  function exerciseOptionsHtml(selectedName) {
    return CATEGORIES.map(function (cat) {
      var options = allExercises()
        .filter(function (ex) { return ex.category === cat.id; })
        .map(function (ex) {
          var selected = ex.name === selectedName ? " selected" : "";
          return '<option value="' + escapeHtml(ex.name) + '"' + selected + ">" +
            escapeHtml(ex.name) + "</option>";
        }).join("");
      return options ? '<optgroup label="' + escapeHtml(cat.label) + '">' + options + "</optgroup>" : "";
    }).join("");
  }

  function categoryOptionsHtml(selectedId) {
    return CATEGORIES.map(function (cat) {
      return '<option value="' + cat.id + '"' +
        (cat.id === selectedId ? " selected" : "") + ">" + cat.label + "</option>";
    }).join("");
  }

  function sessionExercisesHtml(session) {
    return '<ul class="exercise-list">' + session.exercises.map(function (ex) {
      var known = exerciseByName(state, ex.name);
      var cue = known && known.cue
        ? '<span class="exercise-cue">' + escapeHtml(known.cue) + "</span>" : "";
      return "<li><span class=\"exercise-name\">" + escapeHtml(ex.name) + cue +
        '</span><span class="prescription">' + escapeHtml(ex.prescription) + "</span></li>";
    }).join("") + "</ul>";
  }

  function sessionMetaHtml(session) {
    var chips = [
      '<span class="chip">' + escapeHtml(categoryLabel(session.category)) + "</span>",
      '<span class="chip">' + escapeHtml(session.intensity) + "</span>",
      '<span class="chip">' + session.durationMin + " min</span>"
    ];
    if (session.distanceKm) chips.push('<span class="chip">≈ ' + session.distanceKm + " km</span>");
    chips.push('<span class="chip chip-xp">+' + session.xp + " XP</span>");
    if (session.deload) chips.push('<span class="chip chip-deload">Deload week</span>');
    return '<div class="session-meta">' + chips.join("") + "</div>";
  }

  function renderHero() {
    var level = levelForXp(totalXp(state));
    var streak = currentStreak(state, todayIso);
    $("bib-date").textContent = formatDate(todayIso);
    $("bib-level").textContent = "Level " + level.level + " · " + level.title;
    $("bib-streak").textContent = streak;
    $("bib-sub").textContent = state.workouts.length
      ? state.workouts.length + (state.workouts.length === 1 ? " session" : " sessions") +
        " logged · " + totalDistanceKm(state) + " km total"
      : "Log your first session to start earning XP.";
    $("xp-fill").style.width = level.percent + "%";
    $("xp-track").setAttribute("aria-valuenow", level.percent);
    $("xp-label").textContent = level.nextTitle
      ? level.xp + " XP · " + level.xpForNextLevel + " XP to " + level.nextTitle
      : level.xp + " XP · highest level reached. Marathoner.";
  }

  function renderToday() {
    var session = schedule(state, todayIso, 1)[0];
    var loggedToday = state.workouts.some(function (w) { return w.date === todayIso; });
    var html = '<article class="card session-card">' +
      '<p class="day-date">Week ' + session.week + " · " + formatDate(session.date) + "</p>" +
      '<h3 class="session-title">' + escapeHtml(session.title) + "</h3>" +
      '<p class="session-focus">' + escapeHtml(session.focus) + "</p>" +
      sessionMetaHtml(session);
    if (session.adaptationNote) {
      html += '<p class="adaptation-note">' + escapeHtml(session.adaptationNote) +
        (session.swappedFrom ? " Swapped from: " + escapeHtml(session.swappedFrom) + "." : "") + "</p>";
    }
    html += "<p><strong>Why today:</strong> " + escapeHtml(session.why) + "</p>" +
      sessionExercisesHtml(session) +
      '<p class="coach-tip"><strong>Coach tip:</strong> ' + escapeHtml(session.coachTip) + "</p>";
    if (loggedToday) {
      html += '<p class="logged-banner">Logged today — nicely done. Tomorrow adapts to how it felt.</p>';
    }
    html += '<button type="button" class="btn btn-primary btn-wide" id="log-today-btn">Log this session</button>' +
      "</article>";
    $("today-session").innerHTML = html;
    $("log-today-btn").addEventListener("click", function () {
      buildLogForm(session);
      switchView("log");
      toast("Prefilled from today's suggestion — adjust the sets to what you actually did.");
    });

    var profile = state.profile || {};
    $("profile-height").value = profile.height_cm || "";
    $("profile-weekly-km").value = profile.current_weekly_km || "";
    $("profile-goal").value = profile.goal || "";
    $("profile-race-date").value = profile.race_date || "";
  }

  function renderWeek() {
    var days = schedule(state, todayIso, 7);
    $("week-list").innerHTML = days.map(function (session, index) {
      var logged = state.workouts.some(function (w) { return w.date === session.date; });
      return '<article class="card day-card">' +
        '<div class="day-head"><span class="day-date">' +
        (index === 0 ? "Today · " : "") + formatDate(session.date) + "</span>" +
        '<span class="chip chip-xp">+' + session.xp + " XP</span></div>" +
        "<h3>" + escapeHtml(session.title) + "</h3>" +
        '<p class="session-focus">' + escapeHtml(session.focus) + "</p>" +
        sessionMetaHtml(session) +
        (session.adaptationNote
          ? '<p class="adaptation-note">' + escapeHtml(session.adaptationNote) + "</p>" : "") +
        (logged ? '<p class="logged-banner">Logged ✓</p>' : "") +
        "<details><summary>Session details</summary>" +
        "<p><strong>Why:</strong> " + escapeHtml(session.why) + "</p>" +
        sessionExercisesHtml(session) +
        '<p class="coach-tip"><strong>Coach tip:</strong> ' + escapeHtml(session.coachTip) + "</p>" +
        "</details></article>";
    }).join("");
  }

  /* ---------- log form ---------- */

  function setRowHtml(set, index) {
    set = set || {};
    return '<div class="set-row">' +
      '<span class="set-label">' + (index + 1) + "</span>" +
      '<label>Reps<input type="number" data-field="reps" min="0" max="1000" step="1" inputmode="numeric" value="' +
        (set.reps != null ? set.reps : "") + '"></label>' +
      '<label>Weight (kg)<input type="number" data-field="weight_kg" min="0" max="500" step="0.5" inputmode="decimal" value="' +
        (set.weight_kg != null ? set.weight_kg : "") + '"></label>' +
      '<label>Seconds<input type="number" data-field="duration_sec" min="0" max="86400" step="1" inputmode="numeric" value="' +
        (set.duration_sec != null ? set.duration_sec : "") + '"></label>' +
      '<button type="button" class="btn btn-danger btn-small remove-set" aria-label="Remove set">✕</button>' +
      "</div>";
  }

  function exerciseBlockHtml(exercise) {
    exercise = exercise || {};
    var known = exercise.name ? exerciseByName(state, exercise.name) : null;
    var sets = exercise.sets && exercise.sets.length ? exercise.sets : [{}];
    return '<div class="log-exercise">' +
      '<div class="log-exercise-head"><label>Exercise' +
      '<select class="exercise-select">' + exerciseOptionsHtml(exercise.name) + "</select></label>" +
      '<button type="button" class="btn btn-danger btn-small remove-exercise" aria-label="Remove exercise">✕</button></div>' +
      '<p class="muted exercise-cue-text">' + escapeHtml(known && known.cue ? known.cue : "") + "</p>" +
      '<div class="sets">' + sets.map(setRowHtml).join("") + "</div>" +
      '<button type="button" class="btn btn-ghost btn-small add-set">+ Add set</button>' +
      "</div>";
  }

  function renumberSets(block) {
    var rows = block.querySelectorAll(".set-row");
    rows.forEach(function (row, i) {
      row.querySelector(".set-label").textContent = i + 1;
    });
  }

  function wireExerciseBlock(block) {
    block.querySelector(".remove-exercise").addEventListener("click", function () {
      block.remove();
    });
    block.querySelector(".add-set").addEventListener("click", function () {
      var setsEl = block.querySelector(".sets");
      var wrapper = document.createElement("div");
      wrapper.innerHTML = setRowHtml({}, setsEl.children.length);
      var row = wrapper.firstChild;
      setsEl.appendChild(row);
      wireSetRow(block, row);
      renumberSets(block);
    });
    block.querySelector(".exercise-select").addEventListener("change", function (event) {
      var known = exerciseByName(state, event.target.value);
      block.querySelector(".exercise-cue-text").textContent =
        known && known.cue ? known.cue : "";
    });
    block.querySelectorAll(".set-row").forEach(function (row) {
      wireSetRow(block, row);
    });
  }

  function wireSetRow(block, row) {
    row.querySelector(".remove-set").addEventListener("click", function () {
      if (block.querySelectorAll(".set-row").length > 1) row.remove();
      renumberSets(block);
    });
  }

  function addExerciseBlock(exercise) {
    var wrapper = document.createElement("div");
    wrapper.innerHTML = exerciseBlockHtml(exercise);
    var block = wrapper.firstChild;
    $("log-exercises").appendChild(block);
    wireExerciseBlock(block);
    return block;
  }

  function buildLogForm(session) {
    $("log-date").value = session ? session.date : todayIso;
    $("log-title").value = session ? session.title : "";
    $("log-category").innerHTML = categoryOptionsHtml(session ? session.category : "run");
    $("log-duration").value = session ? session.durationMin : "";
    $("log-distance").value = session && session.distanceKm ? session.distanceKm : "";
    $("log-soreness").value = "0";
    var felt = document.querySelector('input[name="felt"][value="just_right"]');
    if (felt) felt.checked = true;
    $("log-exercises").innerHTML = "";
    if (session && session.exercises.length) {
      session.exercises.forEach(function (ex) { addExerciseBlock(ex); });
    } else {
      addExerciseBlock(null);
    }
  }

  function gatherLogForm() {
    var exercises = [];
    document.querySelectorAll("#log-exercises .log-exercise").forEach(function (block) {
      var name = block.querySelector(".exercise-select").value;
      var known = exerciseByName(state, name);
      var sets = [];
      block.querySelectorAll(".set-row").forEach(function (row) {
        var set = {};
        row.querySelectorAll("input[data-field]").forEach(function (input) {
          var value = input.value === "" ? null : Number(input.value);
          if (value != null && value > 0) set[input.getAttribute("data-field")] = value;
        });
        if (Object.keys(set).length) sets.push(set);
      });
      if (name && sets.length) {
        exercises.push({
          exercise_name: name,
          category: known ? known.category : $("log-category").value,
          sets: sets
        });
      }
    });
    var feltEl = document.querySelector('input[name="felt"]:checked');
    var workout = {
      id: "w" + Date.now() + "-" + Math.floor(Math.random() * 100000),
      date: $("log-date").value || todayIso,
      title: $("log-title").value.trim() || categoryLabel($("log-category").value) + " session",
      category: $("log-category").value,
      felt: feltEl ? feltEl.value : "just_right",
      soreness: Number($("log-soreness").value),
      distance_km: $("log-distance").value === "" ? null : Number($("log-distance").value),
      duration_min: $("log-duration").value === "" ? null : Number($("log-duration").value),
      exercises: exercises
    };
    workout.xp_awarded = xpForWorkout(workout);
    return workout;
  }

  function setSummary(set) {
    var parts = [];
    if (set.reps != null) parts.push(set.reps + " reps");
    if (set.weight_kg != null) parts.push(set.weight_kg + " kg");
    if (set.duration_sec != null) {
      parts.push(set.duration_sec >= 120
        ? Math.round(set.duration_sec / 60) + " min"
        : set.duration_sec + "s");
    }
    return parts.join(" × ") || "—";
  }

  function renderHistory() {
    var sorted = state.workouts.slice().sort(function (a, b) {
      return a.date < b.date ? 1 : -1;
    });
    if (!sorted.length) {
      $("history-list").innerHTML =
        '<div class="empty">No workouts logged yet. Your first log earns XP and the First Steps badge.</div>';
      return;
    }
    $("history-list").innerHTML = sorted.map(function (w) {
      var meta = [formatDate(w.date), categoryLabel(w.category), feltLabel(w.felt)];
      if (w.duration_min) meta.push(w.duration_min + " min");
      if (w.distance_km) meta.push(w.distance_km + " km");
      meta.push("+" + (w.xp_awarded || xpForWorkout(w)) + " XP");
      var sets = (w.exercises || []).map(function (ex) {
        return "<li>" + escapeHtml(ex.exercise_name) + ": " +
          ex.sets.map(setSummary).join(", ") + "</li>";
      }).join("");
      return '<article class="history-item"><div class="history-head"><div>' +
        "<h4>" + escapeHtml(w.title) + "</h4>" +
        '<p class="muted">' + escapeHtml(meta.join(" · ")) + "</p></div>" +
        '<button type="button" class="btn btn-danger btn-small" data-delete-workout="' +
        escapeHtml(w.id) + '">Delete</button></div>' +
        (sets ? '<ul class="history-sets">' + sets + "</ul>" : "") +
        "</article>";
    }).join("");
    document.querySelectorAll("[data-delete-workout]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (!global.confirm("Delete this workout log?")) return;
        state.workouts = state.workouts.filter(function (w) {
          return w.id !== btn.getAttribute("data-delete-workout");
        });
        saveState();
        renderAll();
        toast("Workout deleted.");
      });
    });
  }

  /* ---------- stats ---------- */

  function bmiChartHtml() {
    var points = state.body_metrics
      .filter(function (m) { return m.bmi != null; })
      .slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (!points.length) {
      return '<div class="empty">No BMI data yet. Save your height in the profile, then log a weigh-in below.</div>';
    }
    var width = 640, height = 260;
    var pad = { left: 44, right: 16, top: 16, bottom: 34 };
    var values = points.map(function (p) { return p.bmi; });
    var minY = Math.min.apply(null, values.concat([18.5])) - 1;
    var maxY = Math.max.apply(null, values.concat([24.9])) + 1;
    function x(i) {
      if (points.length === 1) return (pad.left + width - pad.right) / 2;
      return pad.left + i * (width - pad.left - pad.right) / (points.length - 1);
    }
    function y(value) {
      return pad.top + (maxY - value) / (maxY - minY) * (height - pad.top - pad.bottom);
    }
    var band = '<rect x="' + pad.left + '" y="' + y(24.9) + '" width="' +
      (width - pad.left - pad.right) + '" height="' + (y(18.5) - y(24.9)) +
      '" fill="#dcefe8"></rect>' +
      '<text x="' + (width - pad.right - 4) + '" y="' + (y(24.9) + 14) +
      '" text-anchor="end" font-size="11" fill="#0e7c6b">healthy range 18.5–24.9</text>';
    var grid = [minY + 1, 18.5, 24.9, maxY - 1].map(function (value) {
      return '<line x1="' + pad.left + '" x2="' + (width - pad.right) + '" y1="' + y(value) +
        '" y2="' + y(value) + '" stroke="#e3ddcf"></line>' +
        '<text x="' + (pad.left - 6) + '" y="' + (y(value) + 4) +
        '" text-anchor="end" font-size="11" fill="#44506b">' + round1(value) + "</text>";
    }).join("");
    var line = points.length > 1
      ? '<polyline fill="none" stroke="#f2622e" stroke-width="3" stroke-linejoin="round" points="' +
        points.map(function (p, i) { return x(i) + "," + y(p.bmi); }).join(" ") + '"></polyline>'
      : "";
    var dots = points.map(function (p, i) {
      return '<circle cx="' + x(i) + '" cy="' + y(p.bmi) + '" r="5" fill="#14264c">' +
        "<title>" + escapeHtml(formatDate(p.date)) + ": BMI " + p.bmi +
        " (" + p.weight_kg + " kg)</title></circle>";
    }).join("");
    var labels = '<text x="' + x(0) + '" y="' + (height - 10) +
      '" text-anchor="middle" font-size="11" fill="#44506b">' + escapeHtml(formatDate(points[0].date)) + "</text>";
    if (points.length > 1) {
      labels += '<text x="' + x(points.length - 1) + '" y="' + (height - 10) +
        '" text-anchor="middle" font-size="11" fill="#44506b">' +
        escapeHtml(formatDate(points[points.length - 1].date)) + "</text>";
    }
    var latest = points[points.length - 1];
    return '<p class="muted">Latest BMI <strong>' + latest.bmi + "</strong> (" +
      latest.weight_kg + " kg, " + escapeHtml(formatDate(latest.date)) + ").</p>" +
      '<svg class="chart" viewBox="0 0 ' + width + " " + height +
      '" role="img" aria-label="BMI graph over time with healthy range band">' +
      band + grid + line + dots + labels + "</svg>";
  }

  function renderStats() {
    var level = levelForXp(totalXp(state));
    var tiles = [
      { value: state.workouts.length, label: "Sessions" },
      { value: totalDistanceKm(state) + " km", label: "Total distance" },
      { value: currentStreak(state, todayIso), label: "Day streak" },
      { value: "Lv " + level.level, label: level.title }
    ];
    $("stat-totals").innerHTML = tiles.map(function (tile) {
      return '<div class="stat-tile"><strong>' + escapeHtml(tile.value) +
        "</strong><span>" + escapeHtml(tile.label) + "</span></div>";
    }).join("");

    $("bmi-chart").innerHTML = bmiChartHtml();
    $("weigh-date").value = todayIso;

    var sortedMetrics = state.body_metrics.slice().sort(function (a, b) {
      return a.date < b.date ? 1 : -1;
    });
    $("weigh-list").innerHTML = sortedMetrics.slice(0, 8).map(function (m) {
      return '<div class="weigh-item"><span>' + escapeHtml(formatDate(m.date)) +
        " · <strong>" + m.weight_kg + " kg</strong>" +
        (m.bmi != null ? " · BMI " + m.bmi : " · BMI needs height") + "</span>" +
        '<button type="button" class="btn btn-danger btn-small" data-delete-metric="' +
        escapeHtml(m.id) + '">Delete</button></div>';
    }).join("");
    document.querySelectorAll("[data-delete-metric]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (!global.confirm("Delete this weigh-in?")) return;
        state.body_metrics = state.body_metrics.filter(function (m) {
          return m.id !== btn.getAttribute("data-delete-metric");
        });
        saveState();
        renderAll();
        toast("Weigh-in deleted.");
      });
    });

    var weeks = weeklyDistance(state, todayIso, 8);
    var maxKm = Math.max.apply(null, weeks.map(function (w) { return w.km; }).concat([1]));
    $("weekly-chart").innerHTML = weeks.map(function (week) {
      return '<div class="bar-row"><span>' + escapeHtml(formatDate(week.weekStart)) +
        '</span><div class="bar-track"><div class="bar-fill" style="width:' +
        Math.round(week.km / maxKm * 100) + '%"></div></div>' +
        '<span class="bar-value">' + week.km + " km</span></div>";
    }).join("") + '<p class="muted">Week starting each Monday; distance from logged runs.</p>';

    var mix = trainingMix(state);
    if (!mix.length) {
      $("mix-chart").innerHTML = '<div class="empty">Log a session and your training mix will appear here.</div>';
    } else {
      var maxSessions = mix[0].sessions;
      $("mix-chart").innerHTML = mix.map(function (row) {
        return '<div class="bar-row"><span>' + escapeHtml(row.label) +
          '</span><div class="bar-track"><div class="bar-fill" style="width:' +
          Math.round(row.sessions / maxSessions * 100) + '%"></div></div>' +
          '<span class="bar-value">' + row.sessions +
          (row.sessions === 1 ? " session" : " sessions") + "</span></div>";
      }).join("");
    }
  }

  /* ---------- rewards ---------- */

  function renderRewards() {
    var level = levelForXp(totalXp(state));
    $("rewards-summary").innerHTML =
      '<article class="card"><h3>Level ' + level.level + " · " + escapeHtml(level.title) + "</h3>" +
      '<p class="muted">' + level.xp + " XP total" +
      (level.nextTitle
        ? " · " + level.xpForNextLevel + " XP to " + escapeHtml(level.nextTitle)
        : " · highest level reached") +
      " · " + currentStreak(state, todayIso) + "-day streak. Recovery and mobility days earn XP too — rest is part of training.</p>" +
      '<div class="progress-track"><div class="progress-fill" style="width:' +
      level.percent + '%"></div></div></article>';

    $("quest-list").innerHTML = weeklyQuests(state, todayIso).map(function (quest) {
      var percent = Math.round(quest.progress / quest.target * 100);
      return '<article class="quest' + (quest.done ? " done" : "") + '">' +
        '<div class="quest-head"><span>' + (quest.done ? "✓ " : "") + escapeHtml(quest.name) +
        "</span><span>" + quest.progress + " / " + quest.target + "</span></div>" +
        '<div class="progress-track"><div class="progress-fill" style="width:' +
        percent + '%"></div></div></article>';
    }).join("");

    $("badge-list").innerHTML = badges(state).map(function (badge) {
      return '<article class="badge' + (badge.unlocked ? " unlocked" : "") + '">' +
        '<div class="badge-icon" aria-hidden="true">' + badge.icon + "</div>" +
        "<h4>" + escapeHtml(badge.name) + "</h4><p>" + escapeHtml(badge.desc) + "</p>" +
        '<p class="badge-progress">' +
        (badge.unlocked ? "Unlocked · +" + badge.xp + " XP"
          : badge.progress + " / " + badge.target) + "</p></article>";
    }).join("");

    $("level-list").innerHTML = LEVELS.map(function (entry) {
      var cls = entry.level === level.level ? " current"
        : entry.level < level.level ? " reached" : "";
      return '<div class="level-row' + cls + '"><span>Level ' + entry.level +
        " · " + escapeHtml(entry.title) + "</span><span>" + entry.xp + " XP</span></div>";
    }).join("");
  }

  function renderAll() {
    renderHero();
    renderToday();
    renderWeek();
    renderHistory();
    renderStats();
    renderRewards();
  }

  /* ---------- navigation & events ---------- */

  function switchView(view) {
    ["today", "week", "log", "stats", "rewards"].forEach(function (name) {
      $("view-" + name).classList.toggle("hidden", name !== view);
    });
    document.querySelectorAll(".nav-btn").forEach(function (btn) {
      var active = btn.getAttribute("data-view") === view;
      btn.classList.toggle("active", active);
      if (active) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
    global.scrollTo({ top: 0, behavior: "smooth" });
  }

  function numberOrNull(value) {
    return value === "" || value == null ? null : Number(value);
  }

  function init() {
    loadState();
    $("custom-category").innerHTML = categoryOptionsHtml("strength");
    buildLogForm(null);
    renderAll();

    document.querySelectorAll(".nav-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchView(btn.getAttribute("data-view"));
      });
    });

    $("add-exercise").addEventListener("click", function () {
      addExerciseBlock(null);
    });

    $("profile-form").addEventListener("submit", function (event) {
      event.preventDefault();
      state.profile = {
        height_cm: numberOrNull($("profile-height").value),
        current_weekly_km: numberOrNull($("profile-weekly-km").value),
        goal: $("profile-goal").value.trim(),
        race_date: $("profile-race-date").value || null
      };
      if (!state.plan_start) state.plan_start = todayIso;
      /* Recompute BMI for past weigh-ins now height may be known. */
      if (state.profile.height_cm) {
        state.body_metrics.forEach(function (m) {
          m.bmi = computeBmi(m.weight_kg, state.profile.height_cm);
        });
      }
      saveState();
      renderAll();
      toast("Profile saved — sessions now scale to you.");
    });

    $("log-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var workout = gatherLogForm();
      if (!workout.exercises.length && !workout.duration_min && !workout.distance_km) {
        toast("Add at least one exercise set, a duration, or a distance first.");
        return;
      }
      var badgesBefore = badges(state).filter(function (b) { return b.unlocked; }).length;
      state.workouts.push(workout);
      if (!state.plan_start) state.plan_start = workout.date;
      saveState();
      var badgesAfter = badges(state).filter(function (b) { return b.unlocked; }).length;
      buildLogForm(null);
      renderAll();
      var message = "Logged: +" + workout.xp_awarded + " XP.";
      if (badgesAfter > badgesBefore) {
        message += " New badge unlocked (+" + BADGE_XP + " XP) — see Rewards.";
      }
      if (workout.felt === "hard" || workout.soreness >= 3) {
        message += " Tomorrow's demanding work will be swapped or trimmed for recovery.";
      } else if (workout.felt === "easy") {
        message += " Felt easy — the next run earns a small progression.";
      }
      toast(message);
      switchView("today");
    });

    $("custom-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var name = $("custom-name").value.trim();
      if (!name) return;
      if (exerciseByName(state, name)) {
        toast("That exercise is already in the library.");
        return;
      }
      state.custom_exercises.push({
        name: name,
        category: $("custom-category").value,
        cue: $("custom-cue").value.trim()
      });
      saveState();
      document.querySelectorAll(".exercise-select").forEach(function (select) {
        var current = select.value;
        select.innerHTML = exerciseOptionsHtml(current);
      });
      event.target.reset();
      $("custom-category").innerHTML = categoryOptionsHtml("strength");
      toast("“" + name + "” added to the library dropdowns.");
    });

    $("weigh-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var weight = Number($("weigh-kg").value);
      if (!weight) return;
      var height = state.profile ? state.profile.height_cm : null;
      var metric = {
        id: "m" + Date.now() + "-" + Math.floor(Math.random() * 100000),
        date: $("weigh-date").value || todayIso,
        weight_kg: weight,
        bmi: computeBmi(weight, height)
      };
      state.body_metrics.push(metric);
      saveState();
      renderAll();
      toast(metric.bmi != null
        ? "Weigh-in logged: BMI " + metric.bmi + "."
        : "Weigh-in logged. Add your height in the profile to see BMI.");
    });

    $("export-btn").addEventListener("click", function () {
      var payload = JSON.stringify({
        app: "ironpulse",
        version: 1,
        exported_at: new Date().toISOString(),
        data: state
      }, null, 2);
      var blob = new Blob([payload], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var link = document.createElement("a");
      link.href = url;
      link.download = "ironpulse-export-" + todayIso + ".json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast("Export downloaded — keep it somewhere safe.");
    });

    $("import-file").addEventListener("change", function (event) {
      var file = event.target.files[0];
      if (!file) return;
      file.text().then(function (text) {
        var parsed = JSON.parse(text);
        var incoming = normaliseState(parsed.data || parsed);
        if (!global.confirm(
          "Replace current IronPulse data with this import? (" +
          incoming.workouts.length + " workouts, " +
          incoming.body_metrics.length + " weigh-ins)"
        )) return;
        state = incoming;
        saveState();
        buildLogForm(null);
        renderAll();
        toast("Import complete.");
      }).catch(function () {
        toast("That file could not be read as an IronPulse export.");
      }).finally(function () {
        event.target.value = "";
      });
    });
  }

  var api = {
    computeBmi: computeBmi,
    emptyState: emptyState,
    normaliseState: normaliseState,
    stateHasData: stateHasData,
    schedule: schedule,
    sessionForDate: sessionForDate,
    adaptationFor: adaptationFor,
    xpForWorkout: xpForWorkout,
    totalXp: totalXp,
    levelForXp: levelForXp,
    badges: badges,
    weeklyQuests: weeklyQuests,
    currentStreak: currentStreak,
    weeklyDistance: weeklyDistance,
    trainingMix: trainingMix,
    totalDistanceKm: totalDistanceKm
  };

  global.IronPulse = api;
  global.IronPulseApp = syncBridge();
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
