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

  /* Progressive disclosure + first-run guidance (declutter pass).
   * Pure helpers so the markup/decision can be unit-tested in Node.
   * Open state lives in openDisclosures (browser section) so a
   * re-render never slams a panel the athlete opened. */
  var FIRST_RUN_KEY = "ironpulse.firstRunSeen";
  var FIRST_RUN_STEPS = [
    { title: "Your session waits.",
      text: "Complete it to unlock the next — skipping days never skips sessions." },
    { title: "Log in shorthand.",
      text: "Quick Entry reads lines like Squat 60x8x3." },
    { title: "Earn XP.",
      text: "Suggested sessions earn full XP; extras earn 25%." }
  ];

  /* Show the 3-step card once, to athletes who have not logged yet.
   * Existing athletes (workouts on record) never see it. The flag is
   * device-local only — never synced, no new top-level state. */
  function shouldShowFirstRun(seen, workoutCount) {
    return !seen && !(Number(workoutCount) > 0);
  }

  function disclosureHtml(id, label, bodyHtml, open) {
    return '<div class="disclosure">' +
      '<button type="button" class="disclosure-btn" data-disclosure-btn ' +
      'aria-expanded="' + (open ? "true" : "false") +
      '" aria-controls="' + escapeHtml(id) + '">' +
      escapeHtml(label) +
      '<span class="disclosure-chevron" aria-hidden="true">▾</span></button>' +
      '<div class="disclosure-panel" id="' + escapeHtml(id) + '"' +
      (open ? "" : " hidden") + ">" + bodyHtml + "</div></div>";
  }

  function firstRunStepsHtml() {
    return '<ol class="first-run-steps">' + FIRST_RUN_STEPS.map(
      function (step) {
        return "<li><strong>" + escapeHtml(step.title) + "</strong> " +
          escapeHtml(step.text) + "</li>";
      }).join("") + "</ol>";
  }

  function categoryLabel(id) {
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i].id === id) return CATEGORIES[i].label;
    }
    return id;
  }

  /* ---------------- athlete identity (name + avatar) ---------------- */

  var MAX_ATHLETE_NAME = 40;
  var PHOTO_MAX_DIM = 256;
  /* ~60 KB cap: the photo rides inside the synced state document, which
   * Firestore caps at 1 MiB, so it must stay small. */
  var PHOTO_MAX_BYTES = 60 * 1024;

  var AVATARS = [
    { id: "distance-runner", label: "Distance runner" },
    { id: "sprinter", label: "Sprinter" },
    { id: "trail-runner", label: "Trail runner" },
    { id: "strength-athlete", label: "Strength athlete" },
    { id: "medal-finisher", label: "Medal finisher" },
    { id: "sunrise-runner", label: "Sunrise runner" }
  ];
  var DEFAULT_AVATAR_ID = AVATARS[0].id;

  function cleanAthleteName(name) {
    if (typeof name !== "string") return "";
    return name.trim().replace(/\s+/g, " ").slice(0, MAX_ATHLETE_NAME);
  }

  function avatarById(id) {
    for (var i = 0; i < AVATARS.length; i++) {
      if (AVATARS[i].id === id) return AVATARS[i];
    }
    return AVATARS[0];
  }

  function isValidAvatarId(id) {
    return AVATARS.some(function (a) { return a.id === id; });
  }

  /* Estimated decoded size of a base64 data URL, in bytes. */
  function photoDataUrlBytes(dataUrl) {
    if (typeof dataUrl !== "string") return Infinity;
    var comma = dataUrl.indexOf(",");
    if (comma < 0) return Infinity;
    var b64 = dataUrl.slice(comma + 1);
    var padding = b64.endsWith("==") ? 2 : (b64.endsWith("=") ? 1 : 0);
    return Math.floor(b64.length * 3 / 4) - padding;
  }

  function isValidAvatarPhoto(dataUrl) {
    return typeof dataUrl === "string" &&
      dataUrl.indexOf("data:image/jpeg;base64,") === 0 &&
      photoDataUrlBytes(dataUrl) <= PHOTO_MAX_BYTES;
  }

  /*
   * Copy a profile, cleaning the identity fields. Unknown fields are
   * preserved for forward compatibility; an invalid name/avatar/photo
   * (e.g. from a hand-edited import) is dropped rather than rendered.
   */
  function sanitiseProfile(profile) {
    if (!profile || typeof profile !== "object") return null;
    var out = Object.assign({}, profile);
    var name = cleanAthleteName(out.name);
    if (name) out.name = name; else delete out.name;
    if (!isValidAvatarId(out.avatar)) delete out.avatar;
    if (!isValidAvatarPhoto(out.avatar_photo)) delete out.avatar_photo;
    return out;
  }

  /*
   * Merge form/identity fields into the existing profile without wiping
   * the rest: saving height/goal keeps avatar + photo, and choosing an
   * avatar or photo keeps name/height/goal.
   */
  function mergeProfileFields(existing, fields) {
    var merged = Object.assign({}, sanitiseProfile(existing) || {}, fields || {});
    return sanitiseProfile(merged) || {};
  }

  function profileHasIdentity(profile) {
    if (!profile || typeof profile !== "object") return false;
    return !!(cleanAthleteName(profile.name) ||
      isValidAvatarId(profile.avatar) ||
      isValidAvatarPhoto(profile.avatar_photo));
  }

  /*
   * "Essentially empty" for profile onboarding: none of the
   * fields an athlete sets once and rarely revisits. A chosen avatar
   * or race date alone does not count — a brand-new athlete should
   * still be greeted with the open setup form.
   */
  function profileIsEmpty(profile) {
    if (!profile || typeof profile !== "object") return true;
    return !(cleanAthleteName(profile.name) ||
      Number(profile.height_cm) > 0 ||
      Number(profile.current_weekly_km) > 0 ||
      (typeof profile.goal === "string" && profile.goal.trim()));
  }

  /* Compact summary shown on the collapsed profile row. Plain strings;
   * callers render with textContent, never innerHTML. */
  function profileSummary(profile) {
    profile = (profile && typeof profile === "object") ? profile : {};
    var name = cleanAthleteName(profile.name);
    if (profileIsEmpty(profile)) {
      return {
        title: name || "Athlete profile",
        note: "Set up your athlete profile — it scales your sessions"
      };
    }
    var parts = [];
    if (typeof profile.goal === "string" && profile.goal.trim()) {
      parts.push(profile.goal.trim());
    }
    if (Number(profile.current_weekly_km) > 0) {
      parts.push(profile.current_weekly_km + " km/week");
    }
    if (profile.race_date) parts.push("Race " + profile.race_date);
    if (!parts.length && Number(profile.height_cm) > 0) {
      parts.push(profile.height_cm + " cm");
    }
    return {
      title: name || "Athlete profile",
      note: parts.join(" · ") || "Athlete profile"
    };
  }

  /*
   * Built-in animated avatars: inline SVG, no external images. Limbs
   * swing via CSS classes (see styles.css); prefers-reduced-motion
   * freezes them. Each scene is drawn in a 100x100 viewBox and shown
   * inside a circular badge.
   */
  function runnerFigure(o) {
    var lean = o.lean ? ' transform="rotate(' + o.lean + ' 48 56)"' : "";
    var hair = "";
    if (o.hairStyle === "ponytail") {
      hair = '<path d="M52 18 Q40 22 38 36" stroke="' + o.hair + '" stroke-width="6" fill="none" stroke-linecap="round"/>';
    } else if (o.hairStyle === "bun") {
      hair = '<circle cx="51" cy="15" r="5" fill="' + o.hair + '"/>';
    } else if (o.hairStyle === "hijab") {
      hair = '<path d="M46 30 a13 13 0 1 1 24 -6 l3 16 q-14 7 -26 2 z" fill="' + o.hair + '"/>';
    } else {
      hair = '<path d="M50 24 a9.5 9.5 0 0 1 17 -5 l-3 6 a8 8 0 0 0 -12 3 z" fill="' + o.hair + '"/>';
    }
    var accessory = "";
    if (o.accessory === "headband") {
      accessory = '<path d="M51 21 Q59 15 68 20" stroke="' + o.accent + '" stroke-width="4.5" fill="none" stroke-linecap="round"/>';
    } else if (o.accessory === "cap") {
      accessory = '<path d="M50 22 a10 10 0 0 1 19 -3 l9 2 -1 4 -27 1 z" fill="' + o.accent + '"/>';
    } else if (o.accessory === "backpack") {
      accessory = '<rect x="34" y="36" width="11" height="17" rx="5" fill="' + o.accent + '" transform="rotate(14 40 44)"/>';
    }
    function limb(cls, origin, d, colour, width, extra) {
      return '<g class="' + cls + '" style="transform-origin:' + origin + '">' +
        '<path d="' + d + '" stroke="' + colour + '" stroke-width="' + width +
        '" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' + (extra || "") + "</g>";
    }
    return '<g class="av-bob"><g' + lean + ">" +
      limb("av-swing-b", "46px 56px", "M46 56 L33 67 L24 61", o.skin, 7,
        '<path d="M24 61 l-6 2" stroke="' + o.accent + '" stroke-width="5" stroke-linecap="round"/>') +
      limb("av-swing-a", "52px 40px", "M52 40 L41 50 L47 60", o.skin, 6) +
      '<path d="M55 33 L46 56" stroke="' + o.kit + '" stroke-width="11" stroke-linecap="round"/>' +
      '<path d="M46 56 L52 50" stroke="' + o.shorts + '" stroke-width="10" stroke-linecap="round"/>' +
      hair +
      '<circle cx="59" cy="25" r="9" fill="' + o.skin + '"/>' +
      accessory +
      limb("av-swing-a", "46px 56px", "M46 56 L61 65 L57 82", o.skin, 7,
        '<path d="M57 82 l8 1" stroke="' + o.accent + '" stroke-width="5" stroke-linecap="round"/>') +
      limb("av-swing-b", "52px 40px", "M52 40 L65 47 L59 58", o.skin, 6) +
      "</g></g>";
  }

  function strengthFigure() {
    return '<g class="av-press">' +
      '<path d="M18 24 H82" stroke="#e9a13b" stroke-width="5" stroke-linecap="round"/>' +
      '<rect x="10" y="13" width="9" height="22" rx="3" fill="#f2622e"/>' +
      '<rect x="81" y="13" width="9" height="22" rx="3" fill="#f2622e"/>' +
      '<rect x="21" y="16" width="7" height="16" rx="3" fill="#ffc9a8"/>' +
      '<rect x="72" y="16" width="7" height="16" rx="3" fill="#ffc9a8"/>' +
      '<path d="M44 46 L34 28 M56 46 L66 28" stroke="#8d5a3b" stroke-width="7" stroke-linecap="round"/>' +
      "</g>" +
      '<g class="av-bob">' +
      '<path d="M46 64 L38 84 M54 64 L62 84" stroke="#8d5a3b" stroke-width="8" stroke-linecap="round"/>' +
      '<path d="M38 84 h-6 M62 84 h6" stroke="#f2622e" stroke-width="5" stroke-linecap="round"/>' +
      '<path d="M50 44 L50 65" stroke="#0e7c6b" stroke-width="13" stroke-linecap="round"/>' +
      '<circle cx="50" cy="34" r="9.5" fill="#8d5a3b"/>' +
      '<circle cx="50" cy="23" r="5" fill="#1d1712"/>' +
      '<path d="M41 32 a9.5 9.5 0 0 1 18 -3 l-2 5 a8 8 0 0 0 -14 2 z" fill="#1d1712"/>' +
      "</g>";
  }

  function finisherFigure() {
    return '<g class="av-bob av-bob-big">' +
      '<path d="M46 58 L36 74 L28 70 M46 58 L58 70 L54 84" stroke="#f1c6a0" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M54 84 l8 1 M28 70 l-7 2" stroke="#14264c" stroke-width="5" stroke-linecap="round"/>' +
      '<path d="M52 36 L46 58" stroke="#f2622e" stroke-width="11" stroke-linecap="round"/>' +
      '<path d="M51 40 L36 26 M52 39 L68 24" stroke="#f1c6a0" stroke-width="6.5" stroke-linecap="round"/>' +
      '<circle cx="57" cy="27" r="9" fill="#f1c6a0"/>' +
      '<path d="M48 25 a9.5 9.5 0 0 1 17 -5 l-3 6 a8 8 0 0 0 -12 3 z" fill="#7a4a21"/>' +
      '<g class="av-medal" style="transform-origin:51px 40px">' +
      '<path d="M47 38 L51 49 L55 37" stroke="#14264c" stroke-width="3.5" fill="none"/>' +
      '<circle cx="51" cy="53" r="6" fill="#e9a13b" stroke="#c94a1d" stroke-width="2"/>' +
      '<path d="M51 49.5 l1.2 2.4 2.6.4 -1.9 1.8.5 2.6 -2.4-1.3 -2.4 1.3.5-2.6 -1.9-1.8 2.6-.4z" fill="#fff3d6"/>' +
      "</g></g>";
  }

  function avatarSvg(id) {
    var scene = "";
    var figure = "";
    switch (avatarById(id).id) {
      case "sprinter":
        scene = '<rect width="100" height="100" fill="#0e7c6b"/>' +
          '<g class="av-speed" stroke="#bfe8dd" stroke-width="4" stroke-linecap="round">' +
          '<path d="M4 34 H26 M0 48 H20 M6 62 H24"/></g>' +
          '<path d="M0 90 H100" stroke="#0a5c4f" stroke-width="10"/>';
        figure = runnerFigure({ skin: "#6b4226", hair: "#14100c", hairStyle: "ponytail",
          kit: "#e9a13b", shorts: "#14264c", accent: "#ffffff", lean: 10 });
        break;
      case "trail-runner":
        scene = '<rect width="100" height="100" fill="#2e6b4f"/>' +
          '<circle cx="82" cy="18" r="9" fill="#f7d774"/>' +
          '<path d="M0 78 Q26 62 48 74 T100 70 V100 H0z" fill="#1e4d36"/>' +
          '<path d="M10 70 l6 -16 6 16z M84 72 l6 -18 6 18z" fill="#173d2a"/>';
        figure = runnerFigure({ skin: "#e0ac82", hair: "#4a2f1d", hairStyle: "short",
          kit: "#ffffff", shorts: "#0e7c6b", accent: "#f2622e", accessory: "cap" });
        break;
      case "strength-athlete":
        scene = '<rect width="100" height="100" fill="#14264c"/>' +
          '<circle cx="50" cy="52" r="38" fill="#1d3a73"/>' +
          '<path d="M0 92 H100" stroke="#0d1a36" stroke-width="10"/>';
        figure = strengthFigure();
        break;
      case "medal-finisher":
        scene = '<rect width="100" height="100" fill="#f7c948"/>' +
          '<g class="av-confetti"><circle cx="16" cy="18" r="3" fill="#f2622e"/>' +
          '<circle cx="84" cy="14" r="3" fill="#0e7c6b"/><circle cx="70" cy="30" r="2.5" fill="#14264c"/>' +
          '<circle cx="26" cy="36" r="2.5" fill="#0e7c6b"/><circle cx="90" cy="44" r="3" fill="#f2622e"/></g>' +
          '<path d="M0 92 H100" stroke="#e9a13b" stroke-width="10"/>';
        figure = finisherFigure();
        break;
      case "sunrise-runner":
        scene = '<rect width="100" height="100" fill="#fdeadd"/>' +
          '<circle class="av-sun" cx="72" cy="42" r="17" fill="#f2622e"/>' +
          '<path d="M0 76 Q30 62 58 72 T100 68 V100 H0z" fill="#14264c"/>';
        figure = runnerFigure({ skin: "#7a4a2b", hair: "#0e7c6b", hairStyle: "hijab",
          kit: "#14264c", shorts: "#f2622e", accent: "#e9a13b" });
        break;
      default: /* distance-runner */
        scene = '<rect width="100" height="100" fill="#1d3a73"/>' +
          '<circle cx="18" cy="16" r="3" fill="#ffc9a8"/><circle cx="86" cy="12" r="2.5" fill="#ffc9a8"/>' +
          '<path d="M0 90 H100" stroke="#14264c" stroke-width="12"/>' +
          '<path d="M4 90 H28 M42 90 H66 M80 90 H98" stroke="#f2622e" stroke-width="3.5" stroke-linecap="round"/>';
        figure = runnerFigure({ skin: "#b07a4f", hair: "#2b2118", hairStyle: "short",
          kit: "#f2622e", shorts: "#ffffff", accent: "#e9a13b", accessory: "headband" });
    }
    return '<svg class="avatar-svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false">' +
      scene + figure + "</svg>";
  }

  function exerciseByName(state, name) {
    var all = EXERCISES.concat(state.custom_exercises || []);
    for (var i = 0; i < all.length; i++) {
      if (all[i].name === name) return all[i];
    }
    return null;
  }

  /* ---------------- run logging (minutes + kilometres) ---------------- */

  /*
   * Continuous runs log as minutes + kilometres; everything else logs as
   * reps × kg and/or seconds. Library runs carry `distance: true` except
   * short reps (strides, hill repeats), which stay in seconds. A custom
   * exercise in the run category counts as a distance run, since the
   * athlete created it to log a run.
   */
  function isDistanceRun(exercise) {
    if (!exercise) return false;
    if (typeof exercise.distance === "boolean") return exercise.distance;
    var name = exercise.name || exercise.exercise_name;
    for (var i = 0; i < EXERCISES.length; i++) {
      if (EXERCISES[i].name === name) return !!EXERCISES[i].distance;
    }
    return exercise.category === "run";
  }

  var SET_CAPS = {
    reps: 1000, weight_kg: 500, duration_sec: 86400,
    duration_min: 1440, distance_km: 300
  };

  function cleanSetNumber(value, cap, decimals) {
    var n = Number(value);
    if (!isFinite(n) || n <= 0) return null;
    n = Math.min(n, cap);
    var factor = Math.pow(10, decimals);
    return Math.round(n * factor) / factor;
  }

  /* Keep only known, sane set fields. Empty/invalid values are dropped,
   * so a half-filled row never stores junk. Legacy {duration_sec} sets
   * survive untouched for history display. */
  function sanitiseSet(set) {
    var out = {};
    if (!set || typeof set !== "object") return out;
    var reps = cleanSetNumber(set.reps, SET_CAPS.reps, 0);
    if (reps != null) out.reps = reps;
    var weight = cleanSetNumber(set.weight_kg, SET_CAPS.weight_kg, 2);
    if (weight != null) out.weight_kg = weight;
    var sec = cleanSetNumber(set.duration_sec, SET_CAPS.duration_sec, 0);
    if (sec != null) out.duration_sec = sec;
    var min = cleanSetNumber(set.duration_min, SET_CAPS.duration_min, 1);
    if (min != null) out.duration_min = min;
    var km = cleanSetNumber(set.distance_km, SET_CAPS.distance_km, 2);
    if (km != null) out.distance_km = km;
    /* Boolean set flags (Quick Entry): failure = taken to failure
     * (reps may be unknown), each_side = weight is per side,
     * hold = an isometric hold (duration may be unknown). Only a
     * literal true survives sanitising. */
    if (set.failure === true) out.failure = true;
    if (set.each_side === true) out.each_side = true;
    if (set.hold === true) out.hold = true;
    return out;
  }

  /* Minutes/kilometres contributed by distance-run exercises in a list.
   * Legacy run sets stored as duration_sec convert to minutes. */
  function runTotals(exercises) {
    var minutes = 0, km = 0;
    (exercises || []).forEach(function (ex) {
      if (!isDistanceRun(ex)) return;
      (ex.sets || []).forEach(function (set) {
        if (set.duration_min != null) minutes += Number(set.duration_min) || 0;
        else if (set.duration_sec != null) minutes += (Number(set.duration_sec) || 0) / 60;
        if (set.distance_km != null) km += Number(set.distance_km) || 0;
      });
    });
    return { durationMin: round1(minutes), distanceKm: Math.round(km * 100) / 100 };
  }

  /*
   * Fill blank overall duration/distance from the run entries. Values the
   * athlete typed into the overall fields always win, and run entries are
   * never added on top of them — so totals can never double-count.
   */
  function deriveWorkoutTotals(workout) {
    var totals = runTotals(workout.exercises);
    if (workout.duration_min == null && totals.durationMin > 0) {
      workout.duration_min = totals.durationMin;
    }
    if (workout.distance_km == null && totals.distanceKm > 0) {
      workout.distance_km = totals.distanceKm;
    }
    return workout;
  }

  /* Suggested-session keys (templates + recovery swap) and the
   * completion-based sequence index. A workout saved from the
   * "Log this session" prefill records session_key + session_index
   * (1-based position in the plan sequence); completing it is the
   * ONLY thing that advances the plan. Manual/extra workouts saved
   * after this change carry session_index 0 so they can never be
   * mistaken for a plan completion, whatever their title. Legacy
   * logs (no session_index) are matched by session_key / exact
   * title in chronological order — see completedSessions(). All of
   * this lives inside state.workouts, so sync/export carry it and
   * the Firestore rules (top-level state keys only) need no change. */
  var SESSION_KEYS = ["long", "recovery-tendon", "strength-a",
    "easy-strides", "mobility-spring", "strength-b", "rest",
    "recovery-swap", "test-day"];

  function cleanSessionKey(key) {
    return SESSION_KEYS.indexOf(key) !== -1 ? key : null;
  }

  /* 0 = explicitly an extra/manual workout; >= 1 = plan sequence
   * position; null = legacy log saved before session_index existed. */
  function cleanSessionIndex(value) {
    if (value == null || value === "") return null;
    var n = Math.round(Number(value));
    if (!isFinite(n) || n < 0 || n > 100000) return null;
    return n;
  }

  /*
   * Does this workout complete the given sequence session? New logs
   * match by session_index (session_index 0 = extra, never matches).
   * Legacy logs match by session_key / exact title. The calendar
   * date is irrelevant: sessions wait until they are completed.
   */
  function workoutMatchesSession(workout, session) {
    if (!workout || !session) return false;
    var index = cleanSessionIndex(workout.session_index);
    if (index != null) {
      return index > 0 && session.sessionIndex != null &&
        index === session.sessionIndex;
    }
    var key = cleanSessionKey(workout.session_key);
    if (key) return key === session.key;
    return !!session.title && workout.title === session.title;
  }

  function sessionLogged(state, session) {
    if (!session || session.sessionIndex == null) return false;
    return !!completedSessions(state).claimed[session.sessionIndex];
  }

  function sanitiseWorkout(workout) {
    if (!workout || typeof workout !== "object") return null;
    var out = Object.assign({}, workout);
    var sessionKey = cleanSessionKey(workout.session_key);
    if (sessionKey) out.session_key = sessionKey;
    else delete out.session_key;
    var sessionIndex = cleanSessionIndex(workout.session_index);
    if (sessionIndex != null) out.session_index = sessionIndex;
    else delete out.session_index;
    out.duration_min = cleanSetNumber(workout.duration_min, 1440, 1);
    out.distance_km = cleanSetNumber(workout.distance_km, 500, 2);
    out.exercises = (Array.isArray(workout.exercises) ? workout.exercises : [])
      .map(function (ex) {
        if (!ex || typeof ex !== "object") return null;
        var sets = (Array.isArray(ex.sets) ? ex.sets : [])
          .map(sanitiseSet)
          .filter(function (set) { return Object.keys(set).length > 0; });
        if (!sets.length) return null;
        return {
          exercise_name: String(ex.exercise_name || ex.name || ""),
          category: ex.category || "run",
          sets: sets
        };
      })
      .filter(Boolean);
    return deriveWorkoutTotals(out);
  }

  function formatPace(durationMin, distanceKm) {
    var min = Number(durationMin), km = Number(distanceKm);
    if (!isFinite(min) || !isFinite(km) || min <= 0 || km <= 0) return null;
    var paceSec = Math.round(min * 60 / km);
    return Math.floor(paceSec / 60) + ":" + pad2(paceSec % 60) + "/km";
  }

  /* ---------------- Quick Entry parser ----------------
   * One line per exercise, typed the way athletes write a gym day:
   *   T-bar row 10x15, 15x15, 15x10        (weight x reps per set)
   *   Squat 60x8x3                         (weight x reps x sets)
   *   Bicep curl 7.5xF x3                  (F = to failure)
   *   Bicep curl 7.5kg 3 sets failure
   *   Lat pulldown 40,45,50                (weights; reps editable)
   *   Seated pull 20 each side 10,8,8      (weight per side, reps list)
   *   Reverse pull 20,20,30 each side 15,10,5
   *   Push-up 15,12,10                     (bodyweight reps)
   *   Easy run 30min 4.6km                 (run minutes + kilometres)
   *   Plank 40s x3                         (timed holds)
   *   Back isolation empty hold, 10kg hold, 10kg hold
   * Names fuzzy-match the library/custom exercises; no confident match
   * keeps the typed name as a new custom exercise — never a silent
   * rename. Unparseable lines are reported, never dropped.
   */

  function normaliseExerciseName(name) {
    return String(name || "").toLowerCase()
      .replace(/[’']/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim().split(/\s+/).filter(Boolean)
      .map(function (w) {
        if (w.length > 4 && w.slice(-3) === "ies") return w.slice(0, -3) + "y";
        if (/(?:s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
        return w.length > 3 && w.slice(-1) === "s" &&
          w.slice(-2) !== "ss" ? w.slice(0, -1) : w;
      }).join(" ");
  }

  function titleCaseName(name) {
    return String(name || "").trim().replace(/\s+/g, " ")
      .replace(/^t[\s-]+bar\b/i, "T-bar")
      .replace(/[-:]+$/, "").trim()
      .split(" ").map(function (w) {
        if (/^t-bar$/i.test(w)) return "T-bar";
        return w.charAt(0).toUpperCase() + w.slice(1);
      }).join(" ");
  }

  /* Confident fuzzy match: exact, one name containing the other's
   * words ("easy run" -> Easy run (conversational), "lat pulldown
   * wide grip" -> Lat pulldown). Anything weaker stays custom. */
  function matchExerciseName(typed, customExercises) {
    var all = EXERCISES.concat(customExercises || []);
    var typedNorm = normaliseExerciseName(typed);
    var typedTokens = typedNorm.split(" ").filter(Boolean);
    var best = null, bestScore = 0;
    all.forEach(function (ex) {
      var norm = normaliseExerciseName(ex.name);
      var tokens = norm.split(" ").filter(Boolean);
      var score = 0;
      if (norm === typedNorm) score = 100;
      else if (tokens.every(function (t) { return typedTokens.indexOf(t) !== -1; })) {
        score = 92 - (typedTokens.length - tokens.length) * 2;
      } else if (typedTokens.length >= 2 &&
          typedTokens.every(function (t) { return tokens.indexOf(t) !== -1; })) {
        score = 88 - (tokens.length - typedTokens.length) * 2;
      }
      if (score > bestScore) { bestScore = score; best = ex; }
    });
    return bestScore >= 80 ? best : null;
  }

  /* Autocomplete for Quick Entry: rank library + custom exercises for
   * the partial name being typed. Exact-prefix first ("squ" -> Squat),
   * then word-prefix (Goblet squat), substring, then fuzzy subsequence. */
  function quickSuggestions(query, customExercises, limit) {
    var q = normaliseExerciseName(query);
    if (!q) return [];
    var qCompact = q.replace(/ /g, "");
    var seen = {};
    var scored = [];
    EXERCISES.concat(customExercises || []).forEach(function (ex, idx) {
      var norm = normaliseExerciseName(ex.name);
      if (!norm || seen[norm]) return;
      seen[norm] = true;
      var words = norm.split(" ");
      var score = 0;
      if (norm === q) score = 110;
      else if (norm.indexOf(q) === 0) {
        score = 100 - Math.min(9, norm.length - q.length) +
          (norm.charAt(q.length) === " " ? 5 : 0); /* "lat" -> Lat pulldown */
      }
      else if (words.some(function (w) { return w.indexOf(q) === 0; })) score = 88;
      else if (words.some(function (w) {
        return q.split(" ").every(function (t) { return w.indexOf(t) === 0; });
      })) score = 84;
      else if (words.every(function (t) {
        return q.split(" ").indexOf(t) !== -1;
      })) score = 90; /* "squat pause" still suggests Squat */
      else if (norm.indexOf(q) !== -1) score = 76;
      else {
        /* Fuzzy: query letters appear in order ("sqat" -> Squat). */
        var compact = norm.replace(/ /g, "");
        var pos = 0;
        for (var i = 0; i < compact.length && pos < qCompact.length; i++) {
          if (compact[i] === qCompact[pos]) pos++;
        }
        if (pos === qCompact.length && qCompact.length >= 3) score = 58;
      }
      if (score > 0) {
        scored.push({ name: ex.name, category: ex.category,
          custom: idx >= EXERCISES.length, score: score, order: idx });
      }
    });
    scored.sort(function (a, b) {
      return b.score - a.score || a.name.length - b.name.length ||
        a.order - b.order;
    });
    return scored.slice(0, limit || 6);
  }

  /* Exact/near duplicate for the custom-exercise form: same name
   * ignoring case, punctuation and plurals ("Squats!" duplicates
   * Squat), while a real variation ("Squat (pause)") does not. */
  function duplicateExercise(name, customExercises) {
    var norm = normaliseExerciseName(name);
    if (!norm) return null;
    var all = EXERCISES.concat(customExercises || []);
    for (var i = 0; i < all.length; i++) {
      if (normaliseExerciseName(all[i].name) === norm) return all[i];
    }
    return null;
  }

  /* Where is the cursor, and what exercise name is being typed on that
   * line? The name portion runs up to the first digit (sets) or the
   * end of the line; anything after the digits is kept on accept. */
  function quickLineContext(text, cursor) {
    var value = String(text || "");
    var pos = clamp(cursor == null ? value.length : cursor, 0, value.length);
    var lineStart = value.lastIndexOf("\n", pos - 1) + 1;
    var lineEnd = value.indexOf("\n", pos);
    if (lineEnd === -1) lineEnd = value.length;
    var line = value.slice(lineStart, lineEnd);
    var digitAt = line.search(/\d/);
    var nameEnd = digitAt === -1 ? line.length : digitAt;
    var namePart = line.slice(0, nameEnd).replace(/[\s\-:]+$/, "");
    var rest = digitAt === -1 ? "" : line.slice(digitAt).trim();
    return {
      lineStart: lineStart, lineEnd: lineEnd, line: line,
      cursorInLine: pos - lineStart,
      nameEnd: nameEnd, query: namePart.trim(), rest: rest,
      /* Still typing the name: cursor has not moved into the sets. */
      inName: pos - lineStart <= nameEnd,
      nameOnly: digitAt === -1 && !!line.trim()
    };
  }

  /* Replace the current line's name portion with the chosen exercise,
   * keeping any sets already typed. Returns { text, cursor }. */
  function applyQuickSuggestion(text, cursor, name) {
    var value = String(text || "");
    var ctx = quickLineContext(value, cursor);
    var indent = (ctx.line.match(/^\s*/) || [""])[0];
    var newLine = indent + name + " " + ctx.rest;
    var newText = value.slice(0, ctx.lineStart) +
      newLine.replace(/\s+$/, ctx.rest ? "" : " ") +
      value.slice(ctx.lineEnd);
    return { text: newText,
      cursor: ctx.lineStart + indent.length + name.length + 1 };
  }

  /* A line that is only a partial exercise name ("squ") is still being
   * typed, not an error — suggestions replace the warning for it. */
  function isPartialQuickName(line, customExercises) {
    var ctx = quickLineContext(line, String(line || "").length);
    if (!ctx.nameOnly || !ctx.query) return false;
    return quickSuggestions(ctx.query, customExercises, 1).length > 0 ||
      !!matchExerciseName(ctx.query, customExercises);
  }

  var BODYWEIGHT_HINTS = ["push up", "pushup", "pull up", "pullup", "chin up",
    "dip", "crunch", "sit up", "burpee", "bodyweight", "bw"];

  function cloneSets(set, count) {
    var out = [];
    for (var i = 0; i < count; i++) out.push(Object.assign({}, set));
    return out;
  }

  /* Zip a weights list with a reps list; the shorter list's last
   * value repeats (10,15 each side + reps 15,15,10 -> the 15kg
   * weight carries into the third set). */
  function zipWeightReps(weights, reps, eachSide) {
    var count = Math.max(weights.length, reps.length);
    var sets = [];
    for (var i = 0; i < count; i++) {
      var set = {};
      var w = weights[Math.min(i, weights.length - 1)];
      var r = reps[Math.min(i, reps.length - 1)];
      if (w != null) set.weight_kg = w;
      if (r != null) set.reps = r;
      if (eachSide && w != null) set.each_side = true;
      sets.push(set);
    }
    return sets;
  }

  function parseNumberList(text) {
    var parts = String(text).split(/[,\s]+/).filter(Boolean);
    var nums = parts.map(Number);
    return nums.every(isFinite) && nums.length ? nums : null;
  }

  /*
   * Parse the sets segment of one Quick Entry line. Returns an array
   * of set objects, or null when the segment is not understood.
   * `info` = { name, category, matched } for bare-number heuristics.
   */
  function parseQuickSets(segment, info) {
    var seg = " " + String(segment || "").toLowerCase()
      .replace(/[×✕]/g, "x").replace(/[–—]/g, "-")
      .replace(/\s+/g, " ").trim() + " ";
    if (!seg.trim()) return null;
    var eachSide = /\b(each side|per side|a side)\b/.test(seg);
    seg = seg.replace(/\b(each side|per side|a side)\b/g, " ");
    var m, sets, i;

    /* Runs: 30min 4.6km (either order), optional xN repeat. */
    var minM = seg.match(/(\d+(?:\.\d+)?)\s*(?:min|mins|minutes)\b/);
    var kmM = seg.match(/(\d+(?:\.\d+)?)\s*(?:km|kms|kilometres|kilometers)\b/);
    if (kmM || (minM && (info.category === "run" || info.category === "recovery"))) {
      var runSet = {};
      if (minM) runSet.duration_min = Number(minM[1]);
      if (kmM) runSet.distance_km = Number(kmM[1]);
      var rest = seg.replace(/(\d+(?:\.\d+)?)\s*(?:min|mins|minutes|km|kms|kilometres|kilometers)\b/g, " ")
        .replace(/\s+/g, " ").trim();
      var repeat = rest.match(/^x\s*(\d+)$/);
      if (rest && !repeat) return null;
      return cloneSets(runSet, repeat ? Number(repeat[1]) : 1);
    }

    /* weight x reps x sets: 60x8x3, 7.5xFx3 */
    m = seg.match(/^\s*(\d+(?:\.\d+)?)\s*(?:kg)?\s*x\s*(\d+|f)\s*x\s*(\d+)\s*$/);
    if (m) {
      var base = { weight_kg: Number(m[1]) };
      if (m[2] === "f") base.failure = true; else base.reps = Number(m[2]);
      if (eachSide) base.each_side = true;
      return cloneSets(base, Number(m[3]));
    }

    /* "7.5kg 3 sets failure" / "7.5 3 sets till failure" /
     * "3 sets failure" (bodyweight) */
    m = seg.match(/^\s*(?:(\d+(?:\.\d+)?)\s*(?:kg)?\s+)?(\d+)\s*sets?\s+(?:till\s+|to\s+)?failure\s*$/);
    if (m) {
      var failSet = { failure: true };
      if (m[1]) failSet.weight_kg = Number(m[1]);
      if (eachSide && m[1]) failSet.each_side = true;
      return cloneSets(failSet, Number(m[2]));
    }

    /* "40,45 3 sets 7-8 reps" / "20kg 3 sets 7-8 reps":
     * weights list (last repeats), reps range records the top. */
    m = seg.match(/^\s*([\d.,\s]+?)\s*(?:kg)?\s+(\d+)\s*sets?\s+(\d+)\s*-\s*(\d+)\s*reps?\s*$/);
    if (m) {
      var rangeWeights = parseNumberList(m[1]);
      if (rangeWeights) {
        return zipWeightReps(rangeWeights,
          cloneSets({ reps: Number(m[4]) }, Number(m[2]))
            .map(function (s) { return s.reps; }), eachSide)
          .slice(0, Number(m[2]));
      }
    }

    /* "20kg 3 sets of 15" / "3 sets 15 reps" / "3 sets of 15 reps" */
    m = seg.match(/^\s*(?:(\d+(?:\.\d+)?)\s*(?:kg)?\s+)?(\d+)\s*sets?\s+(?:of\s+)?(\d+)\s*(?:reps?)?\s*$/);
    if (m) {
      var ofSet = { reps: Number(m[3]) };
      if (m[1]) ofSet.weight_kg = Number(m[1]);
      if (eachSide && m[1]) ofSet.each_side = true;
      return cloneSets(ofSet, Number(m[2]));
    }

    /* Weights list + reps list, split by "reps", a dash, or the
     * each-side phrase (already stripped, so re-check the raw seg):
     * "15,25,25 reps 10,8,6", "20,20,30 15,10,5" via dash,
     * "20 10,8,8" single weight + reps list. */
    m = seg.match(/^\s*([\d.,\s]+?)\s*(?:kg)?\s*(?:reps?\s+|-\s+)([\d,\s]+?)\s*(?:reps?)?\s*$/);
    if (!m && eachSide) {
      m = seg.match(/^\s*([\d.,\s]+?)\s*(?:kg)?\s+([\d,\s]+?)\s*(?:reps?)?\s*$/);
    }
    if (m) {
      var wList = parseNumberList(m[1]);
      var rList = parseNumberList(m[2]);
      if (wList && rList) return zipWeightReps(wList, rList, eachSide);
    }
    /* Single weight then reps list: "20kg 10,8,8" (no each-side). */
    m = seg.match(/^\s*(\d+(?:\.\d+)?)\s*kg\s+([\d,\s]+?)\s*(?:reps?)?\s*$/);
    if (m) {
      var singleReps = parseNumberList(m[2]);
      if (singleReps) return zipWeightReps([Number(m[1])], singleReps, eachSide);
    }

    /* Comma-separated set tokens:
     * 10x15 | 7.5xF | 40s | 10kg hold | empty hold | 15 reps | bare */
    var tokens = seg.split(",").map(function (t) { return t.trim(); })
      .filter(Boolean);
    if (tokens.length) {
      sets = [];
      var bare = [];
      var ok = true;
      for (i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        var tm;
        if ((tm = t.match(/^(\d+(?:\.\d+)?)\s*(?:kg)?\s*x\s*(\d+|f)(?:\s*x\s*(\d+))?$/))) {
          /* "3x15" with a small first number is sets x reps, not
           * 3kg x 15 — unless kg was typed. */
          if (!/kg/.test(t) && Number(tm[1]) <= 6 && tm[2] !== "f" && !tm[3]) {
            sets = sets.concat(cloneSets({ reps: Number(tm[2]) }, Number(tm[1])));
          } else {
            var wxr = { weight_kg: Number(tm[1]) };
            if (tm[2] === "f") wxr.failure = true; else wxr.reps = Number(tm[2]);
            if (eachSide) wxr.each_side = true;
            sets = sets.concat(cloneSets(wxr, tm[3] ? Number(tm[3]) : 1));
          }
        } else if ((tm = t.match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds)(?:\s*x\s*(\d+))?$/))) {
          sets = sets.concat(cloneSets(
            { duration_sec: Number(tm[1]) }, tm[2] ? Number(tm[2]) : 1));
        } else if ((tm = t.match(/^(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds)$/))) {
          sets = sets.concat(cloneSets(
            { duration_sec: Number(tm[2]) }, Number(tm[1])));
        } else if ((tm = t.match(/^(?:(\d+(?:\.\d+)?)\s*(?:kg)?\s+)?hold(?:\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds))?$/)) ||
                   (tm = t.match(/^(empty|bodyweight|bw)\s+hold$/))) {
          var holdSet = { hold: true };
          if (tm[1] && isFinite(Number(tm[1]))) holdSet.weight_kg = Number(tm[1]);
          if (tm[2]) holdSet.duration_sec = Number(tm[2]);
          if (eachSide && holdSet.weight_kg) holdSet.each_side = true;
          sets.push(holdSet);
        } else if ((tm = t.match(/^(\d+(?:\.\d+)?)\s*kg\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds)(?:\s*x\s*(\d+))?$/))) {
          var weightedHold = { weight_kg: Number(tm[1]), duration_sec: Number(tm[2]), hold: true };
          if (eachSide) weightedHold.each_side = true;
          sets = sets.concat(cloneSets(weightedHold, tm[3] ? Number(tm[3]) : 1));
        } else if ((tm = t.match(/^(\d+)\s*reps?$/))) {
          sets.push({ reps: Number(tm[1]) });
        } else if ((tm = t.match(/^(\d+(?:\.\d+)?)\s*kg$/))) {
          var kgSet = { weight_kg: Number(tm[1]) };
          if (eachSide) kgSet.each_side = true;
          sets.push(kgSet);
        } else if (/^\d+(?:\.\d+)?$/.test(t)) {
          bare.push(Number(t));
          sets.push(null); /* placeholder, resolved below */
        } else {
          ok = false;
          break;
        }
      }
      if (ok && sets.length) {
        if (bare.length) {
          if (bare.length !== sets.length) return null; /* mixed bare+typed */
          var nameNorm = normaliseExerciseName(info.name);
          var bodyweight = BODYWEIGHT_HINTS.some(function (h) {
            return nameNorm.indexOf(h) !== -1;
          }) || info.category === "plyometrics" || info.category === "mobility";
          /* Bare numbers: reps for bodyweight movements, weights
           * otherwise (Lat pulldown 40,45,50). The preview shows
           * which was chosen, and chips make it one tap to fix. */
          sets = bare.map(function (n) {
            if (bodyweight) return { reps: n };
            var s = { weight_kg: n };
            if (eachSide) s.each_side = true;
            return s;
          });
        }
        return sets;
      }
    }
    return null;
  }

  /*
   * Parse a whole Quick Entry box. Returns { entries, errors } where
   * each entry is { name, category, custom, sets, line } and each
   * error is { line, reason } — unparsed lines stay in the box.
   */
  function parseQuickEntry(text, customExercises) {
    var entries = [], errors = [];
    String(text || "").split(/\n+/).forEach(function (rawLine) {
      var line = rawLine.trim();
      if (!line) return;
      /* Longest library/custom name that prefixes the line wins
       * (handles "90/90 hip switches 10,10"). */
      var all = EXERCISES.concat(customExercises || []);
      var prefixMatch = null;
      all.forEach(function (ex) {
        var norm = normaliseExerciseName(ex.name);
        var lineNorm = normaliseExerciseName(line);
        if (lineNorm === norm || lineNorm.indexOf(norm + " ") === 0) {
          if (!prefixMatch ||
              norm.length > normaliseExerciseName(prefixMatch.name).length) {
            prefixMatch = ex;
          }
        }
      });
      var typedName, segment;
      if (prefixMatch) {
        typedName = prefixMatch.name;
        /* Strip the matched name from the line start, allowing any
         * punctuation between its words ("Push-up", "90/90 ...") and
         * trailing name words the athlete didn't type
         * ("Easy run" for Easy run (conversational)). */
        var nameTokens = normaliseExerciseName(prefixMatch.name).split(" ");
        segment = line;
        for (var take = nameTokens.length; take >= 1; take--) {
          var nameRe = new RegExp("^" + nameTokens.slice(0, take)
            .map(function (t) { return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); })
            .join("[^a-z0-9]+") + "(?![a-z0-9])", "i");
          var nameHit = line.match(nameRe);
          if (nameHit) { segment = line.slice(nameHit[0].length); break; }
        }
        segment = segment.replace(/^\s*[-:]\s*/, " ").replace(/^['’]s\s+/i, " ");
        /* "lat pulldown wide grip 40,45,50": descriptors before the
         * numbers belong to the name, not the sets. */
        var desc = segment.match(/^\s*([a-zA-Z][a-zA-Z\s-]*?)(?=\d)/);
        if (desc && !/^\s*(sets?|reps?|failure|hold)\b/i.test(desc[1])) {
          segment = segment.slice(desc[0].length);
        }
      } else {
        var split = line.match(/^([A-Za-z][A-Za-z0-9'’\-/ ]*?)(?:\s*[-:]\s*|\s+)(?=\d|empty\b|bodyweight\b|bw\b)/i);
        if (!split) {
          errors.push({ line: line, reason: "no sets found — try “Squat 60x8x3”" });
          return;
        }
        typedName = split[1].trim();
        segment = line.slice(split[0].length);
      }
      var matched = prefixMatch || matchExerciseName(typedName, customExercises);
      var info = {
        name: matched ? matched.name : titleCaseName(typedName),
        category: matched ? matched.category : "strength",
        matched: !!matched
      };
      var sets = parseQuickSets(segment, info);
      if (!sets || !sets.length) {
        errors.push({ line: line, reason: "couldn't read the sets — try “10x15, 15x12” or “60x8x3”" });
        return;
      }
      if (sets.length > 10) {
        errors.push({ line: line, reason: "more than 10 sets — split it into two lines" });
        return;
      }
      sets = sets.map(sanitiseSet)
        .filter(function (s) { return Object.keys(s).length > 0; });
      if (!sets.length) {
        errors.push({ line: line, reason: "sets were empty" });
        return;
      }
      /* A run-shaped line for an unknown exercise is a custom run. */
      if (!matched && sets[0].distance_km != null) info.category = "run";
      entries.push({
        name: info.name,
        category: info.category,
        custom: !matched,
        sets: sets,
        line: line
      });
    });
    return { entries: entries, errors: errors };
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
    if (raw.profile && typeof raw.profile === "object") {
      state.profile = sanitiseProfile(raw.profile);
    }
    if (typeof raw.plan_start === "string") state.plan_start = raw.plan_start;
    if (Array.isArray(raw.workouts)) {
      /* Sanitise sets (incl. run minutes/km) and backfill blank overall
       * totals from run entries, whatever the source: local, import, cloud. */
      state.workouts = raw.workouts.map(sanitiseWorkout).filter(Boolean);
    }
    if (Array.isArray(raw.custom_exercises)) state.custom_exercises = raw.custom_exercises;
    if (Array.isArray(raw.body_metrics)) state.body_metrics = raw.body_metrics;
    if (typeof raw.updated_at === "string") state.updated_at = raw.updated_at;
    return state;
  }

  function stateHasData(state) {
    if (!state) return false;
    var profile = state.profile || {};
    return !!(profile.height_cm || profile.current_weekly_km ||
      profile.goal || profile.race_date || profileHasIdentity(profile) ||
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
   * {reps}, {duration_sec}, or {duration_min, distance_km} for runs.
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
      focus: "Slow, steady time on feet.",
      why: "Builds aerobic endurance and tendon tolerance — the core marathon skill.",
      coachTip: "Start slower than feels necessary; run–walk (4 min / 1 min) is fine.",
      build: function (ctx) {
        return {
          durationMin: ctx.longRunMin,
          distanceKm: round1(ctx.longRunMin / 7),
          xp: 95,
          exercises: [
            { name: "Long slow run", prescription: ctx.longRunMin + " min very easy, run–walk as needed", sets: [{ duration_min: ctx.longRunMin, distance_km: round1(ctx.longRunMin / 7) }] },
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
      focus: "Flush the legs; top up calf and shin strength.",
      why: "Frequent moderate loading is injury insurance for tendons.",
      coachTip: "Genuinely easy — finish fresher than you started.",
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
      focus: "Heavy-ish legs + Achilles/soleus loading.",
      why: "Strong legs and capable tendons let volume grow safely.",
      coachTip: "Leave ~2 reps in reserve; tendon work slow, 3s up / 3s down.",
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
      focus: "Easy aerobic work + smooth speed touches.",
      why: "Easy volume builds the engine; strides keep leg speed.",
      coachTip: "Full sentences or slow down. Strides: fast, relaxed, never a sprint.",
      build: function (ctx) {
        return {
          durationMin: ctx.easyRunMin + 10,
          distanceKm: round1(ctx.easyRunMin / 7),
          xp: 90,
          exercises: [
            { name: "Easy run (conversational)", prescription: ctx.easyRunMin + " min easy, run–walk as needed", sets: [{ duration_min: ctx.easyRunMin, distance_km: round1(ctx.easyRunMin / 7) }] },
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
      focus: "Mobility, isometrics, small plyometric dose.",
      why: "Isometrics strengthen tendons; tiny hops teach springy landings.",
      coachTip: "Low, quiet hops; stop while springy. Skip hops if anything hurts.",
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
      focus: "Press, pull, hinge, trunk — form that holds late.",
      why: "Posterior strength keeps posture tall under fatigue.",
      coachTip: "Small weekly weight jumps beat personal records.",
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
      focus: "Full rest, or 15 min easy mobility.",
      why: "Adaptation happens between sessions.",
      coachTip: "Rest is training — log it, earn the XP.",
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
      focus: "Feedback asked for recovery — gentle session instead.",
      why: "Tissues need another day; gentle isometrics, no added load.",
      coachTip: "Blood flow, breathing, patience.",
      durationMin: 25, distanceKm: null, xp: 60,
      exercises: [
        { name: "Easy walk", prescription: "15 min relaxed", sets: [{ duration_sec: 900 }] },
        { name: "Isometric calf hold (mid-range)", prescription: "3 × 40s / side", sets: setsOf(3, { duration_sec: 40 }) },
        { name: "Wall sit", prescription: "3 × 40s", sets: setsOf(3, { duration_sec: 40 }) },
        { name: "Breathing + stretch routine", prescription: "5 min", sets: [{ duration_sec: 300 }] }
      ]
    };
  }

  /*
   * Test Day — Benchmarks. Replaces Easy Run + Strides in cycle 1
   * (baseline, Session 4 — only reached after Sessions 1-3 are
   * completed) and every deload cycle after that (cycles 4, 8, 12,
   * ...), so improvement is measured in the same sequence slot.
   * Beginner-safe and deliberately NOT a max-effort race: a brisk,
   * controlled 12-minute run–walk (log the kilometres), single-leg
   * calf raises to form failure per side, and a wall-sit hold.
   * Result fields prefill blank (expandFirst) so nothing is recorded
   * that the athlete did not actually do. Results live in the logged
   * workout's exercise sets under session_key "test-day" — no new
   * top-level state, so Firestore rules need no change.
   */
  function isTestWeek(week) {
    return week === 1 || week % 4 === 0;
  }

  function testDaySession(week) {
    var baseline = week === 1;
    return {
      key: "test-day",
      title: "Test Day — Benchmarks",
      category: "run",
      demanding: true,
      testDay: true,
      baseline: baseline,
      intensity: "Controlled effort",
      focus: baseline
        ? "Baseline: three benchmarks, re-tested every fourth cycle."
        : "Same three benchmarks, same conditions — see what improved.",
      why: "Results tune your long run, easy runs, and tendon work.",
      coachTip: "Brisk, not maximal. Stop if anything hurts; same flat route each time.",
      durationMin: 35, distanceKm: null, xp: 100,
      exercises: [
        { name: "Easy walk", prescription: "5 min warm-up walk + gentle leg swings", sets: [{ duration_sec: 300 }] },
        { name: "12-minute benchmark run", prescription: "12 min brisk run–walk — log the km you cover", sets: [{ duration_min: 12 }], expandFirst: true },
        { name: "Single-leg calf raise", prescription: "Max controlled reps / side — set 1 left, set 2 right", sets: [{}, {}], expandFirst: true },
        { name: "Wall sit", prescription: "1 × max hold — log seconds, stop when form slips", sets: [{}], expandFirst: true }
      ]
    };
  }

  /* ---------------- completion-based sequence ----------------
   *
   * The plan is a sequence, not a calendar. Session 1 is pending
   * from account creation until it is completed via "Log this
   * session"; only then does Session 2 become pending, and so on.
   * Skipping days never skips sessions, extra/manual workouts never
   * advance the plan, and deleting a completing log moves the
   * pending session back. A cycle is 7 completed sessions; every
   * 4th cycle (Sessions 22-28, 50-56, ...) is deload, and the
   * Test Day slot (4th in cycle 1 and every deload cycle) is only
   * reached after the sessions before it are completed.
   * plan_start is retained as historical data only — nothing in
   * scheduling reads it any more.
   */
  function scheduledSessionInfo(sessionIndex) {
    var index = Math.max(1, Math.round(Number(sessionIndex) || 1));
    var cycle = Math.floor((index - 1) / 7) + 1;
    var slot = (index - 1) % 7;
    var template = TEMPLATES[slot];
    var testDay = template.key === "easy-strides" && isTestWeek(cycle);
    return {
      sessionIndex: index,
      cycle: cycle,
      slot: slot,
      template: template,
      key: testDay ? "test-day" : template.key,
      title: testDay ? "Test Day — Benchmarks" : template.title,
      demanding: testDay ? true : template.demanding,
      testDay: testDay,
      baseline: testDay && cycle === 1,
      deload: cycle % 4 === 0
    };
  }

  var SESSION_TITLE_TO_KEY = null;
  function sessionKeyForTitle(title) {
    if (!SESSION_TITLE_TO_KEY) {
      SESSION_TITLE_TO_KEY = { "Recovery Swap — Mobility & Isometrics": "recovery-swap" };
      TEMPLATES.forEach(function (t) { SESSION_TITLE_TO_KEY[t.title] = t.key; });
      SESSION_TITLE_TO_KEY["Test Day — Benchmarks"] = "test-day";
    }
    if (/^Test Day\b/.test(String(title || ""))) return "test-day";
    return SESSION_TITLE_TO_KEY[title] || null;
  }

  /* Which sequence sessions are completed, derived from the logs.
   * Returns { claimed: {sessionIndex: {workout, index}},
   *           assignments: [sessionIndex|null per workout],
   *           completedCount, pendingIndex }.
   * Explicit session_index claims that exact slot (first log wins;
   * duplicates are extras). Legacy logs without an index claim the
   * earliest unclaimed slot matching their session_key / exact
   * title, in chronological order, so pre-sequence history keeps
   * its completions and full XP. session_index 0 (manual/extra)
   * and unmatched workouts claim nothing. */
  function completedSessions(state) {
    var workouts = (state && state.workouts) || [];
    var claimed = {};
    var assignments = workouts.map(function () { return null; });
    var entries = workouts.map(function (w, index) {
      return { workout: w, index: index };
    }).sort(function (a, b) {
      var da = a.workout.date || "", db = b.workout.date || "";
      if (da !== db) return da < db ? -1 : 1;
      return workoutOrderKey(a.workout, a.index) -
        workoutOrderKey(b.workout, b.index) || a.index - b.index;
    });
    entries.forEach(function (entry) {
      var w = entry.workout;
      var explicit = cleanSessionIndex(w.session_index);
      var claim = null;
      if (explicit != null) {
        if (explicit > 0 && !claimed[explicit]) {
          var info = scheduledSessionInfo(explicit);
          var key = cleanSessionKey(w.session_key);
          var compatible = !key || key === info.key ||
            (key === "recovery-swap" && info.demanding);
          if (compatible) claim = explicit;
        }
      } else {
        var desired = cleanSessionKey(w.session_key) ||
          sessionKeyForTitle(w.title);
        if (desired) {
          for (var i = 1; i <= 100000 && claim == null; i++) {
            if (claimed[i]) continue;
            var slotInfo = scheduledSessionInfo(i);
            if (desired === "recovery-swap"
              ? slotInfo.demanding
              : slotInfo.key === desired) claim = i;
          }
        }
      }
      if (claim != null) {
        claimed[claim] = entry;
        assignments[entry.index] = claim;
      }
    });
    var pendingIndex = 1;
    while (claimed[pendingIndex]) pendingIndex++;
    return {
      claimed: claimed,
      assignments: assignments,
      completedCount: Object.keys(claimed).length,
      pendingIndex: pendingIndex
    };
  }

  function pendingSessionIndex(state) {
    return completedSessions(state).pendingIndex;
  }

  /* Most recent workout by date/order (any kind), for banners. */
  function latestWorkoutBefore(state, isoDate) {
    var latest = null;
    (state.workouts || []).forEach(function (w, index) {
      if (!w || !w.date || w.date >= isoDate) return;
      if (!latest || w.date > latest.workout.date ||
          (w.date === latest.workout.date &&
            workoutOrderKey(w, index) >
              workoutOrderKey(latest.workout, latest.index))) {
        latest = { workout: w, index: index };
      }
    });
    return latest ? latest.workout : null;
  }

  /*
   * Adaptation for the pending session, from the feedback on the
   * session completed immediately before it in the sequence
   * (pendingIndex - 1). The next session ACTUALLY changes —
   * prescriptions, sets and prefill numbers, not just a warning:
   *  - high soreness (3), or hard + moderate soreness -> "recover"
   *  - hard alone, or moderate soreness (2) -> "trim" (~25% less)
   *  - easy with soreness <= 1 -> "progress" (small, capped)
   *  - just right with low soreness -> unchanged, no note
   * A gap of more than 3 days since that completion makes the
   * soreness report stale and detraining real, so the pending
   * session is trimmed as a gentle return instead — whatever the
   * old feedback said. No previous completed session (Session 1
   * pending, however old the account) means no adaptation: the
   * beginner-safe starting session simply waits.
   */
  function adaptationForPending(state, pendingIndex, todayIso) {
    var prev = completedSessions(state).claimed[pendingIndex - 1];
    if (!prev) return { type: "none" };
    var latest = prev.workout;
    var gap = latest.date && todayIso
      ? diffDays(latest.date, todayIso) : 0;
    var soreness = Number(latest.soreness || 0);
    var when = formatDate(latest.date) + ", rated " +
      feltLabel(latest.felt).toLowerCase() +
      (soreness >= 3 ? ", high soreness" :
        soreness === 2 ? ", moderate soreness" : "");
    if (gap > 3) {
      return {
        type: "trim",
        returning: true,
        gapDays: gap,
        label: "Adapted ↓ returning gently",
        shortNote: "Trimmed ~25% — gentle return after " + gap + " days away.",
        note: "Last completed session was " + gap + " days ago (" +
          when + "). Trimmed ~25% for a gentle return; full volume " +
          "resumes next session."
      };
    }
    if (soreness >= 3 || (latest.felt === "hard" && soreness >= 2)) {
      return {
        type: "recover",
        label: "Adapted ↓ recovery",
        shortNote: "Recovery-focused — lighter numbers below.",
        note: "From your last session (" + when + "): recovery-focused " +
          "so you recover properly. Prescriptions show the lighter numbers."
      };
    }
    if (latest.felt === "hard" || soreness === 2) {
      return {
        type: "trim",
        label: "Adapted ↓ trimmed",
        shortNote: "Trimmed ~25% — fewer reps, shorter holds.",
        note: "From your last session (" + when + "): volume trimmed " +
          "~25% — fewer reps, shorter holds, simpler swaps where shown."
      };
    }
    if (latest.felt === "easy" && soreness <= 1) {
      return {
        type: "progress",
        label: "Adapted ↑ progressed",
        shortNote: "Small progression — last session felt easy.",
        note: "Last session felt easy (" + when + "): +1–2 reps, " +
          "slightly longer holds/runs. Same relaxed effort."
      };
    }
    return { type: "none" };
  }

  /* Back-compat name: adaptation for whatever session is pending. */
  function adaptationFor(state, todayIso) {
    return adaptationForPending(state, pendingSessionIndex(state),
      todayIso);
  }

  /* Simpler alternatives when trimming/recovering. Every substitute
   * is a library exercise with a specific guide in guides.js. */
  var SUBSTITUTIONS = {
    recover: {
      "Pogo hops": { name: "Isometric calf hold (mid-range)", sets: setsOf(3, { duration_sec: 30 }), prescription: "3 × 30s / side" },
      "Strides (20s pickups)": { name: "Easy walk", sets: [{ duration_sec: 600 }], prescription: "10 min relaxed" },
      "Hill repeats": { name: "Easy walk", sets: [{ duration_sec: 900 }], prescription: "15 min relaxed" },
      "Tempo run": { name: "Easy run (conversational)", prescriptionSuffix: "very easy, run–walk as needed" },
      "Bulgarian split squat": { name: "Step-up (knee height)" },
      "Single-leg Romanian deadlift": { name: "Glute bridge hold", sets: setsOf(2, { duration_sec: 30 }), prescription: "2 × 30s" },
      "Heavy slow calf raise (straight knee)": { name: "Isometric calf hold (mid-range)", sets: setsOf(3, { duration_sec: 30 }), prescription: "3 × 30s / side" },
      "Heavy slow calf raise (bent knee)": { name: "Isometric calf hold (mid-range)", sets: setsOf(3, { duration_sec: 30 }), prescription: "3 × 30s / side" },
      "Spanish squat hold": { name: "Wall sit" },
      "Split-squat isometric hold": { name: "Wall sit" },
      "Copenhagen plank": { name: "Side plank" },
      "Single-leg calf raise": { name: "Isometric calf hold (mid-range)", sets: setsOf(3, { duration_sec: 30 }), prescription: "3 × 30s / side" }
    },
    trim: {
      "Pogo hops": { name: "Isometric calf hold (mid-range)", sets: setsOf(3, { duration_sec: 30 }), prescription: "3 × 30s / side" },
      "Bulgarian split squat": { name: "Step-up (knee height)" },
      "Tempo run": { name: "Easy run (conversational)", prescriptionSuffix: "very easy, run–walk as needed" },
      "Copenhagen plank": { name: "Side plank" }
    }
  };

  function round5(n) { return Math.round(n / 5) * 5; }

  /* Guaranteed-visible scaling for one number. mode:
   * recover | trim | deload | progress. kind: reps|hold|minutes */
  function scaleValue(value, mode, kind) {
    if (mode === "progress") {
      if (kind === "reps") return value + (value >= 15 ? 2 : 1);
      if (kind === "hold") return Math.min(90, value + 5);
      return value + (value >= 40 ? 3 : 2); /* run/long minutes */
    }
    var factor = mode === "recover" ? 0.6 : mode === "deload" ? 0.7 : 0.75;
    if (kind === "reps") {
      var reps = Math.max(4, Math.floor(value * factor));
      return value > 4 ? Math.min(reps, value - 1) : reps;
    }
    if (kind === "hold") {
      var hold = Math.max(15, round5(value * factor));
      return value > 15 ? Math.min(hold, value - 5) : hold;
    }
    var mins = Math.max(5, Math.round(value * factor));
    return value > 7 ? Math.min(mins, value - 2) : mins;
  }

  function prescriptionSuffix(prescription) {
    var m = /^\d+\s*×\s*\d+s?(.*)$/.exec(prescription || "");
    return m ? m[1] : "";
  }

  /* Rebuild the prescription string from the (possibly scaled) sets
   * so what the athlete reads always matches the prefill numbers. */
  function prescriptionFor(exercise, mode) {
    var sets = exercise.sets;
    var first = sets[0] || {};
    var suffix = prescriptionSuffix(exercise.originalPrescription || exercise.prescription);
    if (first.reps != null) {
      return sets.length + " × " + first.reps + suffix;
    }
    if (first.duration_min != null) {
      var runSuffix = (exercise.originalPrescription || "")
        .replace(/^\d+\s*min/, "");
      return first.duration_min + " min" + runSuffix;
    }
    if (first.duration_sec != null && first.duration_sec >= 300 &&
        sets.length === 1) {
      var mins = Math.round(first.duration_sec / 60);
      var orig = exercise.originalPrescription || "";
      if (/^Optional \d+ min/.test(orig)) return "Optional " + mins + " min";
      return mins + " min" + orig.replace(/^\d+\s*min/, "");
    }
    if (first.duration_sec != null) {
      return sets.length + " × " + first.duration_sec + "s" + suffix;
    }
    return exercise.prescription;
  }

  var SPEED_WORK = {
    "Strides (20s pickups)": true, "Hill repeats": true,
    "Hill sprints (10s)": true, "Flat sprints (60m)": true
  };

  function adaptExercise(exercise, mode) {
    var ex = Object.assign({}, exercise);
    ex.sets = exercise.sets.map(function (set) { return Object.assign({}, set); });
    ex.originalPrescription = exercise.prescription;
    ex.originalName = exercise.name;

    var sub = SUBSTITUTIONS[mode] && SUBSTITUTIONS[mode][exercise.name];
    if (sub) {
      ex.name = sub.name;
      ex.substitutedFrom = exercise.name;
      if (sub.sets) ex.sets = sub.sets.map(function (set) { return Object.assign({}, set); });
      if (sub.prescription) {
        ex.prescription = sub.prescription;
        return ex;
      }
      if (sub.prescriptionSuffix) {
        ex.originalPrescription = (ex.sets[0].duration_min || 0) +
          " min " + sub.prescriptionSuffix;
      }
      /* fall through: scaled numbers under the simpler name */
    }

    var first = ex.sets[0] || {};
    if (SPEED_WORK[exercise.name] && !sub) {
      /* Speed work: change the count, never stretch the rep. */
      if (mode === "progress") {
        ex.sets.push(Object.assign({}, first));
      } else if (ex.sets.length > 2) {
        ex.sets = ex.sets.slice(0, ex.sets.length - 1);
      } else if (first.duration_sec) {
        ex.sets = ex.sets.map(function (set) {
          set.duration_sec = scaleValue(set.duration_sec, mode, "hold");
          return set;
        });
      }
    } else {
      if (mode === "recover" && ex.sets.length > 2 &&
          first.duration_min == null) {
        ex.sets = ex.sets.slice(0, ex.sets.length - 1);
      }
      ex.sets = ex.sets.map(function (set) {
        if (set.reps != null) set.reps = scaleValue(set.reps, mode, "reps");
        if (set.duration_min != null) {
          var before = set.duration_min;
          set.duration_min = scaleValue(set.duration_min, mode, "minutes");
          if (set.distance_km) {
            set.distance_km = round1(set.distance_km *
              set.duration_min / before);
          }
        } else if (set.duration_sec != null && set.duration_sec >= 300) {
          set.duration_sec =
            scaleValue(Math.round(set.duration_sec / 60), mode, "minutes") * 60;
        } else if (set.duration_sec != null) {
          set.duration_sec = scaleValue(set.duration_sec, mode, "hold");
        }
        return set;
      });
    }
    ex.prescription = prescriptionFor(ex, mode);
    return ex;
  }

  /* Apply a mode to a whole session: exercises, duration, distance.
   * showWas=false for deload (the deload chip already explains it). */
  function adaptSession(session, mode, showWas) {
    session.exercises = session.exercises.map(function (ex) {
      var adapted = adaptExercise(ex, mode);
      if (!showWas) {
        delete adapted.originalPrescription;
        delete adapted.originalName;
        delete adapted.substitutedFrom;
      }
      return adapted;
    });
    var factor = mode === "progress" ? 1.1 :
      mode === "recover" ? 0.65 : mode === "deload" ? 0.75 : 0.8;
    var duration = Math.max(10, Math.round(session.durationMin * factor));
    if (mode === "progress") duration = Math.max(duration, session.durationMin + 2);
    else duration = Math.min(duration, session.durationMin - 2);
    session.durationMin = duration;
    if (session.distanceKm) {
      var km = round1(session.distanceKm * factor);
      if (km === session.distanceKm) {
        km = round1(km + (mode === "progress" ? 0.2 : -0.2));
      }
      session.distanceKm = Math.max(0.5, km);
    }
    return session;
  }

  /* Back-compat wrapper (deload scaling). */
  function scaleSession(session, factor) {
    return adaptSession(session, factor >= 1 ? "progress" : "deload", false);
  }

  /* ---------------- benchmarks (Test Day results) ----------------
   *
   * A logged Test Day is an ordinary workout with session_key
   * "test-day" (title match covers manual logs). Results are read
   * back out of its exercise sets, compared with the previous test,
   * and turned into conservative recommendation adjustments for the
   * next block:
   *  - 12-min run distance up >= 3%  -> long run +5 min, easy +2 min
   *  - run distance down >= 5%       -> long run -5 min, easy -2 min
   *    (hold/trim progression while the cause is sorted out)
   *  - calf-raise reps set the tendon target: ~60% of the weaker
   *    side's max, clamped 8-15 (heavy slow work 2 reps below that)
   *  - wall-sit seconds set isometric holds: ~50% of max, 20-60s
   * Adjustments are derived from the latest comparison only, so
   * they never stack cycle over cycle, and hard/high-soreness
   * adaptation still overrides them day to day. Nothing new is
   * stored: benchmarks live inside state.workouts.
   */
  function isTestWorkout(workout) {
    if (!workout) return false;
    if (cleanSessionKey(workout.session_key) === "test-day") return true;
    return /^Test Day\b/.test(String(workout.title || ""));
  }

  function extractBenchmark(workout) {
    if (!isTestWorkout(workout)) return null;
    var runKm = null, calfReps = [], wallSec = null;
    (workout.exercises || []).forEach(function (ex) {
      var name = ex.exercise_name || ex.name || "";
      (ex.sets || []).forEach(function (set) {
        if (name === "12-minute benchmark run" &&
            Number(set.distance_km) > 0) {
          /* Normalise to 12 minutes if the logged time differed. */
          var mins = Number(set.duration_min) > 0
            ? Number(set.duration_min) : 12;
          var km = Number(set.distance_km) * 12 / mins;
          runKm = Math.round(Math.min(km, 6) * 100) / 100;
        } else if (name === "Single-leg calf raise" &&
            Number(set.reps) > 0) {
          calfReps.push(Math.min(Math.round(Number(set.reps)), 100));
        } else if (name === "Wall sit" &&
            Number(set.duration_sec) > 0) {
          wallSec = Math.max(wallSec || 0,
            Math.min(Math.round(Number(set.duration_sec)), 600));
        }
      });
    });
    if (runKm == null && !calfReps.length && wallSec == null) return null;
    return {
      date: workout.date,
      runKm: runKm,
      calfLeft: calfReps.length > 0 ? calfReps[0] : null,
      calfRight: calfReps.length > 1 ? calfReps[1] : null,
      calfMin: calfReps.length ? Math.min.apply(null, calfReps) : null,
      wallSec: wallSec
    };
  }

  /* All benchmark results, oldest first. beforeIso (exclusive)
   * keeps a session from being adjusted by its own test result. */
  function benchmarkTests(state, beforeIso) {
    return ((state && state.workouts) || [])
      .map(extractBenchmark)
      .filter(function (b) {
        return b && b.date && (!beforeIso || b.date < beforeIso);
      })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }

  function pctChange(latest, previous) {
    if (latest == null || previous == null || previous <= 0) return null;
    return Math.round((latest - previous) / previous * 1000) / 10;
  }

  function benchmarkComparison(state, beforeIso) {
    var tests = benchmarkTests(state, beforeIso);
    if (!tests.length) return null;
    var latest = tests[tests.length - 1];
    var previous = tests.length > 1 ? tests[tests.length - 2] : null;
    return {
      tests: tests,
      latest: latest,
      previous: previous,
      runDeltaKm: previous && latest.runKm != null &&
          previous.runKm != null
        ? Math.round((latest.runKm - previous.runKm) * 100) / 100 : null,
      runPct: previous ? pctChange(latest.runKm, previous.runKm) : null,
      calfDelta: previous && latest.calfMin != null &&
          previous.calfMin != null
        ? latest.calfMin - previous.calfMin : null,
      calfPct: previous ? pctChange(latest.calfMin, previous.calfMin) : null,
      wallDeltaSec: previous && latest.wallSec != null &&
          previous.wallSec != null
        ? latest.wallSec - previous.wallSec : null,
      wallPct: previous ? pctChange(latest.wallSec, previous.wallSec) : null
    };
  }

  function signed(n, unit) {
    return (n > 0 ? "+" : "") + n + (unit || "");
  }

  /*
   * Recommendation adjustments from the latest benchmark comparison.
   * noteForIso controls the explanation window: the note shows for
   * 28 days after the latest test (one block), while the numeric
   * adjustments hold until the next test replaces them.
   */
  function benchmarkAdjustment(state, beforeIso, noteForIso) {
    var cmp = benchmarkComparison(state, beforeIso);
    if (!cmp) return null;
    var latest = cmp.latest;
    var adj = {
      latest: latest,
      previous: cmp.previous,
      comparison: cmp,
      longRunDeltaMin: 0,
      easyRunDeltaMin: 0,
      calfRepsTarget: latest.calfMin != null
        ? clamp(Math.round(latest.calfMin * 0.6), 8, 15) : null,
      wallHoldTargetSec: latest.wallSec != null
        ? clamp(round5(latest.wallSec * 0.5), 20, 60) : null,
      label: "Benchmark update",
      shortNote: null,
      note: null
    };
    var parts = [];
    if (!cmp.previous) {
      parts.push("Baseline set on " + formatDate(latest.date) +
        (latest.runKm != null ? ": " + latest.runKm + " km in 12 minutes" : "") +
        (latest.calfMin != null ? ", calf " + latest.calfMin + " reps (weaker side)" : "") +
        (latest.wallSec != null ? ", wall sit " + latest.wallSec + "s" : "") +
        ". Tendon and hold targets tuned from it.");
    } else {
      if (cmp.runPct != null && cmp.runPct >= 3) {
        adj.longRunDeltaMin = 5;
        adj.easyRunDeltaMin = 2;
        parts.push("12-minute run " + signed(cmp.runDeltaKm, " km") +
          " (" + signed(cmp.runPct, "%") + ") since " +
          formatDate(cmp.previous.date) +
          " — long run +5 min, easy +2 min.");
      } else if (cmp.runPct != null && cmp.runPct <= -5) {
        adj.longRunDeltaMin = -5;
        adj.easyRunDeltaMin = -2;
        parts.push("12-minute run " + signed(cmp.runDeltaKm, " km") +
          " (" + signed(cmp.runPct, "%") + ") since " +
          formatDate(cmp.previous.date) +
          " — progression held: long -5 min, easy -2 min. Check sleep, fuel, soreness.");
      } else if (cmp.runPct != null) {
        parts.push("12-minute run " + signed(cmp.runDeltaKm, " km") +
          " (" + signed(cmp.runPct, "%") + ") — holding progression steady.");
      }
      if (cmp.calfDelta != null && cmp.calfDelta !== 0) {
        parts.push("Calf raises " + signed(cmp.calfDelta, " reps") +
          " (weaker side) — tendon target now " +
          adj.calfRepsTarget + " reps.");
      }
      if (cmp.wallDeltaSec != null && cmp.wallDeltaSec !== 0) {
        parts.push("Wall sit " + signed(cmp.wallDeltaSec, "s") +
          " — isometric holds tuned to " + adj.wallHoldTargetSec + "s.");
      }
      if ((cmp.calfPct != null && cmp.calfPct <= -10) ||
          (cmp.wallPct != null && cmp.wallPct <= -10)) {
        parts.push("Strength dipped — tendon targets follow the latest test.");
      }
    }
    var noteDate = noteForIso || beforeIso;
    if (parts.length && noteDate &&
        diffDays(latest.date, noteDate) >= 0 &&
        diffDays(latest.date, noteDate) <= 28) {
      adj.note = "Benchmark update: " + parts.join(" ");
      adj.shortNote = "Benchmark update — plan tuned from your test.";
    }
    return adj;
  }

  /* Tune tendon/isometric prescriptions from benchmark targets.
   * Runs before deload/adaptation scaling, which still override. */
  function applyBenchmarkToSession(session, adj) {
    if (!adj || session.testDay) return session;
    session.exercises = session.exercises.map(function (ex) {
      var out = Object.assign({}, ex);
      out.sets = ex.sets.map(function (set) {
        return Object.assign({}, set);
      });
      if (adj.calfRepsTarget != null &&
          ex.name === "Single-leg calf raise" &&
          out.sets[0] && out.sets[0].reps != null) {
        out.sets = out.sets.map(function (set) {
          set.reps = adj.calfRepsTarget;
          return set;
        });
        out.prescription = out.sets.length + " × " +
          adj.calfRepsTarget + " slow (benchmark-tuned)";
      } else if (adj.calfRepsTarget != null &&
          /^Heavy slow calf raise/.test(ex.name) &&
          out.sets[0] && out.sets[0].reps != null) {
        var reps = clamp(adj.calfRepsTarget - 2, 8, 12);
        out.sets = out.sets.map(function (set) {
          set.reps = reps;
          return set;
        });
        out.prescription = out.sets.length + " × " + reps +
          ", 3s up / 3s down (benchmark-tuned)";
      } else if (adj.wallHoldTargetSec != null &&
          (ex.name === "Wall sit" || ex.name === "Spanish squat hold" ||
           ex.name === "Split-squat isometric hold") &&
          out.sets[0] && out.sets[0].duration_sec != null) {
        out.sets = out.sets.map(function (set) {
          set.duration_sec = adj.wallHoldTargetSec;
          return set;
        });
        out.prescription = out.sets.length + " × " +
          adj.wallHoldTargetSec + "s (benchmark-tuned)";
      }
      return out;
    });
    return session;
  }

  /* Next uncompleted Test Day in the sequence (for Stats). It has
   * no calendar date: it arrives when the sessions before it are
   * completed. sessionsAway counts completions still needed,
   * including the Test Day itself as the last one. */
  function nextTestSession(state) {
    var progress = completedSessions(state);
    for (var i = progress.pendingIndex; i < progress.pendingIndex + 200; i++) {
      if (progress.claimed[i]) continue;
      var info = scheduledSessionInfo(i);
      if (info.testDay) {
        return {
          sessionIndex: i,
          cycle: info.cycle,
          baseline: info.baseline,
          sessionsAway: i - progress.pendingIndex + 1,
          isNext: i === progress.pendingIndex
        };
      }
    }
    return null;
  }

  /* Back-compat: Test Days no longer have a calendar date. */
  function nextTestDate() { return null; }

  /*
   * Build one sequence session by index. Adaptation applies only
   * to the pending session (options.adapt); upcoming sessions are
   * previews, since their feedback does not exist yet.
   */
  function sessionForIndex(state, sessionIndex, todayIso, options) {
    options = options || {};
    var info = scheduledSessionInfo(sessionIndex);
    var template = info.template;
    var cycle = info.cycle;
    var deload = info.deload;
    var isTest = info.testDay;

    var weeklyKm = state.profile && state.profile.current_weekly_km
      ? Number(state.profile.current_weekly_km) : 0;
    /* Beginner-safe defaults when the profile is missing: suggest less. */
    var baseLong = weeklyKm > 0 ? clamp(Math.round(weeklyKm * 2.2), 25, 120) : 30;
    var baseEasy = weeklyKm > 0 ? clamp(Math.round(weeklyKm * 1.4), 20, 60) : 20;
    var progression = 1 + Math.min(0.4, (cycle - 1) * 0.05);
    /* Benchmark adjustments from tests already completed. Capped so
     * a great test cannot spike volume: long run stays within
     * 25-125 min, easy runs within 15-62 min. */
    var benchmark = benchmarkAdjustment(state,
      todayIso ? addDays(todayIso, 1) : null, todayIso);
    var ctx = {
      longRunMin: clamp(Math.round(baseLong * progression) +
        (benchmark ? benchmark.longRunDeltaMin : 0), 25, 125),
      easyRunMin: clamp(Math.round(baseEasy * progression) +
        (benchmark ? benchmark.easyRunDeltaMin : 0), 15, 62)
    };

    var built = isTest ? testDaySession(cycle) : template.build(ctx);
    var session = {
      sessionIndex: info.sessionIndex,
      cycle: cycle,
      week: cycle,
      slot: info.slot,
      date: options.adapt ? todayIso : null,
      deload: deload,
      key: info.key,
      scheduledKey: info.key,
      title: isTest ? built.title : template.title,
      category: isTest ? built.category : template.category,
      demanding: info.demanding,
      testDay: isTest,
      baseline: info.baseline,
      intensity: isTest ? built.intensity : template.intensity,
      focus: isTest ? built.focus : template.focus,
      why: isTest ? built.why : template.why,
      coachTip: isTest ? built.coachTip : template.coachTip,
      durationMin: built.durationMin,
      distanceKm: built.distanceKm,
      xp: built.xp,
      exercises: built.exercises,
      adaptationNote: null,
      adaptationShort: null,
      adaptationLabel: null,
      adaptationType: null,
      benchmarkNote: benchmark ? benchmark.note : null,
      benchmarkShort: benchmark ? benchmark.shortNote : null,
      benchmarkLabel: benchmark && benchmark.note
        ? benchmark.label : null
    };

    if (!isTest) applyBenchmarkToSession(session, benchmark);

    if (deload && !isTest) {
      scaleSession(session, 0.7);
      session.why += " Deload cycle: volume reduced while adaptation catches up.";
    } else if (deload && isTest) {
      /* Benchmarks are never deload-scaled: same test every time,
       * or the numbers stop being comparable. */
      session.why += " In deload on purpose — you test fresh.";
    }

    if (options.adapt) {
      var adaptation = adaptationForPending(state, sessionIndex, todayIso);
      if (adaptation.type !== "none") {
        session.adaptationNote = adaptation.note;
        session.adaptationShort = adaptation.shortNote || null;
        session.adaptationLabel = adaptation.label;
        session.adaptationType = adaptation.type;
        if (isTest) {
          /* The test is never swapped away or scaled: it stays
           * pending until completed, so rest first if needed and
           * test fresh. Comparability is the point. */
          session.adaptationShort = adaptation.type === "recover"
            ? "Rest until fresh — Test Day waits for you."
            : "Controlled effort — brisk, not maximal.";
          session.adaptationNote = adaptation.type === "recover"
            ? "Last session asked for recovery: rest until fresh. " +
              "This Test Day stays pending. Test controlled, not maximal."
            : adaptation.returning
              ? "Welcome back — warm up well, effort controlled " +
                "and repeatable, not maximal."
              : adaptation.type === "trim"
                ? "Last session was demanding — keep this test " +
                  "controlled: brisk, not maximal."
                : "Feeling good — perfect test conditions. " +
                  "Controlled and repeatable, not maximal.";
        } else if (adaptation.type === "recover" && session.demanding) {
          var swap = recoverySwapSession();
          swap.sessionIndex = info.sessionIndex;
          swap.cycle = cycle;
          swap.week = cycle;
          swap.slot = info.slot;
          swap.date = todayIso;
          swap.deload = deload;
          swap.scheduledKey = info.key;
          swap.testDay = false;
          swap.baseline = false;
          swap.adaptationNote = adaptation.note;
          swap.adaptationShort = adaptation.shortNote || null;
          swap.adaptationLabel = adaptation.label;
          swap.adaptationType = adaptation.type;
          swap.swappedFrom = session.title;
          swap.benchmarkNote = session.benchmarkNote;
          swap.benchmarkShort = session.benchmarkShort;
          swap.benchmarkLabel = session.benchmarkLabel;
          return swap;
        } else if (adaptation.type === "progress" && deload) {
          /* Deload wins: feeling great does not cancel recovery. */
          session.adaptationShort = "Deload holds — progression resumes next cycle.";
          session.adaptationNote = "Last session felt easy, but " +
            "deload holds. Progression resumes next cycle.";
          session.adaptationLabel = "Deload holds";
        } else {
          adaptSession(session, adaptation.type, true);
        }
      }
    }
    return session;
  }

  /* The pending session: the smallest uncompleted sequence index.
   * It waits indefinitely — account age and skipped days change
   * nothing. */
  function pendingSession(state, todayIso) {
    return sessionForIndex(state, pendingSessionIndex(state),
      todayIso, { adapt: true });
  }

  /* Upcoming sequence: pending session first (adapted), then the
   * following sessions as previews. No calendar dates. */
  function schedule(state, todayIso, count) {
    var pending = pendingSessionIndex(state);
    var out = [];
    for (var i = 0; i < (count || 7); i++) {
      out.push(sessionForIndex(state, pending + i, todayIso,
        { adapt: i === 0 }));
    }
    return out;
  }

  /* Back-compat name: there is no session "for a date" any more;
   * the pending session is the only suggested session. */
  function sessionForDate(state, isoDate, todayIso) {
    return pendingSession(state, todayIso || isoDate);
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

  /* Dominant exercise category, used to correct an untouched default
   * session category (e.g. a strength gym day logged while the form
   * still said Run). A clear plurality is required: at least two
   * exercises and more than the workout's stated category. */
  function dominantExerciseCategory(workout) {
    var counts = {};
    ((workout && workout.exercises) || []).forEach(function (ex) {
      if (ex && ex.category) counts[ex.category] = (counts[ex.category] || 0) + 1;
    });
    var best = null;
    Object.keys(counts).forEach(function (cat) {
      if (!best || counts[cat] > counts[best]) best = cat;
    });
    return best ? { category: best, count: counts[best], counts: counts } : null;
  }

  function effectiveWorkoutCategory(workout) {
    if (!workout) return null;
    var dominant = dominantExerciseCategory(workout);
    if (dominant && dominant.category !== workout.category &&
        dominant.count >= 2 &&
        dominant.count > (dominant.counts[workout.category] || 0)) {
      return dominant.category;
    }
    return workout.category;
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
      { id: "tendon", icon: "🛡️", name: "Tendon Guardian", desc: "5 tendon/isometric sessions", progress: countSessionsWith(state, ["tendon", "isometrics"]), target: 5 },
      { id: "iron", icon: "🏋️", name: "Iron Legs", desc: "Complete 5 strength sessions", progress: countSessionsWith(state, ["strength"]), target: 5 },
      { id: "spring", icon: "⚡", name: "Spring Loaded", desc: "4 plyometric/sprint sessions", progress: countSessionsWith(state, ["plyometrics", "sprints"]), target: 4 },
      { id: "variety", icon: "🔀", name: "Variety Pack", desc: "Train in 5 categories", progress: Object.keys(variety).length, target: 5 },
      { id: "distance", icon: "🛣️", name: "Century Club", desc: "Run 100 km in total", progress: Math.floor(totalDistanceKm(state)), target: 100 },
      { id: "streak", icon: "🔥", name: "On a Roll", desc: "5-day logging streak", progress: longestStreak(state), target: 5 },
      { id: "data", icon: "📈", name: "Data Driven", desc: "Record body weight 4 times", progress: state.body_metrics.length, target: 4 },
      { id: "mobility", icon: "🍃", name: "Supple Leopard", desc: "5 mobility/recovery sessions", progress: countSessionsWith(state, ["mobility", "recovery"]), target: 5 }
    ];
    return defs.map(function (badge) {
      badge.progress = Math.min(badge.progress, badge.target);
      badge.unlocked = badge.progress >= badge.target;
      badge.xp = BADGE_XP;
      return badge;
    });
  }

  /* Extra-workout XP cap: only completing a suggested sequence
   * session earns full XP (matched by session_index, or legacy
   * session_key / exact title claiming that slot — see
   * completedSessions). Every other workout is an extra earning
   * 25% of its base XP, capped at +30 XP of extras per calendar
   * day, so genuine double sessions still count but logging ten
   * extra sessions in a day cannot farm levels. Re-logging an
   * already-completed session_index is an extra, never a second
   * full award. Awards are derived from the current logs every
   * render — delete a completing log and its XP goes with it (and
   * the pending session moves back); re-add it and both return
   * exactly once. Stored xp_awarded is the base; it is
   * sanity-capped so an edited import cannot inflate it. */
  var EXTRA_XP_RATE = 0.25;
  var EXTRA_XP_DAILY_CAP = 30;
  var MAX_BASE_XP = 150;
  var PRESTIGE_XP_STEP = 6000;

  function baseXpForWorkout(workout) {
    var stored = Number(workout.xp_awarded);
    var base = stored > 0 ? stored : xpForWorkout(workout);
    return Math.min(Math.round(base), MAX_BASE_XP);
  }

  function workoutOrderKey(workout, index) {
    /* Ids are "w<epoch-ms>-<random>"; fall back to log order. */
    var match = /^w(\d+)-/.exec(String(workout.id || ""));
    return match ? Number(match[1]) : index;
  }

  /* The pending suggested session (back-compat name). */
  function suggestedSessionForDate(state, isoDate) {
    var safeState = Object.assign({}, state, {
      workouts: (state && state.workouts) || [],
      profile: (state && state.profile) || {}
    });
    return pendingSession(safeState, isoDate);
  }

  function xpBreakdown(state) {
    var workouts = (state && state.workouts) || [];
    var assignments = completedSessions(state).assignments;
    var awards = workouts.map(function () { return null; });
    var sessionXp = 0;
    var extraUsedByDate = {};
    /* Extras consume the daily cap in chronological order. */
    var order = workouts.map(function (w, index) {
      return { workout: w, index: index };
    }).sort(function (a, b) {
      var da = a.workout.date || "", db = b.workout.date || "";
      if (da !== db) return da < db ? -1 : 1;
      return workoutOrderKey(a.workout, a.index) -
        workoutOrderKey(b.workout, b.index) || a.index - b.index;
    });
    order.forEach(function (entry) {
      var base = baseXpForWorkout(entry.workout);
      var sessionIndex = assignments[entry.index];
      var award;
      if (sessionIndex != null) {
        award = { xp: base, baseXp: base, extra: false,
          suggested: true, sessionIndex: sessionIndex, capped: false };
      } else {
        var date = entry.workout.date || "";
        var used = extraUsedByDate[date] || 0;
        var reduced = Math.round(base * EXTRA_XP_RATE);
        var granted = Math.max(0,
          Math.min(reduced, EXTRA_XP_DAILY_CAP - used));
        extraUsedByDate[date] = used + granted;
        award = { xp: granted, baseXp: base, extra: true,
          suggested: false, sessionIndex: null,
          capped: granted < reduced };
      }
      awards[entry.index] = award;
      sessionXp += award.xp;
    });
    var unlocked = badges(state).filter(function (b) { return b.unlocked; });
    var badgeXp = unlocked.length * BADGE_XP;
    return {
      awards: awards,
      sessionXp: sessionXp,
      badgeXp: badgeXp,
      unlockedBadges: unlocked,
      totalXp: sessionXp + badgeXp
    };
  }

  function totalXp(state) {
    return xpBreakdown(state).totalXp;
  }

  function romanNumeral(n) {
    var table = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"],
      [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"],
      [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
    var out = "";
    table.forEach(function (pair) {
      while (n >= pair[0]) { out += pair[1]; n -= pair[0]; }
    });
    return out;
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
    var top = LEVELS[LEVELS.length - 1];
    /* Hidden prestige: Marathoner II, III, ... every +6,000 XP past
     * Marathoner. Until the first prestige tier is earned there is no
     * visible next target — Marathoner reads as the top level. Once
     * earned, the next prestige tier becomes the progress target. */
    var prestige = xp >= top.xp + PRESTIGE_XP_STEP
      ? Math.floor((xp - top.xp) / PRESTIGE_XP_STEP) : 0;
    if (prestige > 0) {
      var tierStart = top.xp + prestige * PRESTIGE_XP_STEP;
      return {
        level: top.level,
        title: top.title + " " + romanNumeral(prestige + 1),
        prestige: prestige,
        xp: xp,
        nextLevel: top.level,
        nextTitle: top.title + " " + romanNumeral(prestige + 2),
        xpIntoLevel: xp - tierStart,
        xpForNextLevel: tierStart + PRESTIGE_XP_STEP - xp,
        percent: clamp(Math.round((xp - tierStart) / PRESTIGE_XP_STEP * 100), 0, 100)
      };
    }
    var into = xp - current.xp;
    var span = next ? next.xp - current.xp : 0;
    return {
      level: current.level,
      title: current.title,
      prestige: 0,
      xp: xp,
      nextLevel: next ? next.level : null,
      nextTitle: next ? next.title : null,
      xpIntoLevel: into,
      xpForNextLevel: next ? next.xp - xp : 0,
      percent: next ? clamp(Math.round(into / span * 100), 0, 100) : 100
    };
  }

  /* Level reveal blocks: levels are revealed five at a time.
   * The athlete sees their current
   * block in full; the next block is present but blurred behind a
   * "Level not enough" lock; anything beyond is not rendered at all.
   * Finishing a block (reaching its first next level, e.g. Level 6)
   * reveals that block and blurs the one after. Prestige stays hidden
   * until earned, exactly as before. */
  var LEVEL_BLOCK_SIZE = 5;

  function levelReveal(level) {
    var topLevel = LEVELS[LEVELS.length - 1].level;
    if (level.prestige > 0) {
      return { visibleThrough: topLevel, lockedFrom: null, lockedTo: null };
    }
    var block = Math.ceil(level.level / LEVEL_BLOCK_SIZE);
    var visibleThrough = Math.min(topLevel, block * LEVEL_BLOCK_SIZE);
    var lockedFrom = visibleThrough < topLevel ? visibleThrough + 1 : null;
    return {
      visibleThrough: visibleThrough,
      lockedFrom: lockedFrom,
      lockedTo: lockedFrom
        ? Math.min(topLevel, visibleThrough + LEVEL_BLOCK_SIZE) : null
    };
  }

  /* "<total> XP gained · <remaining> XP to Level <n> · <Title>".
   * When the next level sits in the blurred block its title stays a
   * mystery ("???") so the lock is not spoiled by the hero. */
  function xpGainedLabel(level) {
    if (level.prestige > 0) {
      return level.xp + " XP gained · " + level.xpForNextLevel +
        " XP to " + level.nextTitle;
    }
    if (level.nextTitle) {
      var reveal = levelReveal(level);
      var nextTitle = level.nextLevel > reveal.visibleThrough
        ? "???" : level.nextTitle;
      return level.xp + " XP gained · " + level.xpForNextLevel +
        " XP to Level " + level.nextLevel + " · " + nextTitle;
    }
    return level.xp + " XP gained · " + level.title +
      " — top level reached";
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

  /* Distance graph ranges (Stats): Weekly = last 8 Monday-start
   * weeks, Monthly = last 6 calendar months, 6M = last 26 weeks,
   * 1Y = last 12 calendar months. Distance comes only from
   * workout.distance_km, which is derived from run entries at save /
   * sanitise time when blank (hand-typed totals win), so a run logged
   * with both set kilometres and an overall distance is never counted
   * twice. Future-dated workouts are excluded. */
  var DISTANCE_RANGES = [
    { id: "weekly", label: "Weekly", bucket: "week", count: 8 },
    { id: "monthly", label: "Monthly", bucket: "month", count: 6 },
    { id: "6m", label: "6M", bucket: "week", count: 26 },
    { id: "1y", label: "1Y", bucket: "month", count: 12 }
  ];

  function distanceRangeById(id) {
    for (var i = 0; i < DISTANCE_RANGES.length; i++) {
      if (DISTANCE_RANGES[i].id === id) return DISTANCE_RANGES[i];
    }
    return DISTANCE_RANGES[0];
  }

  function monthStartOf(iso) { return iso.slice(0, 8) + "01"; }

  function addMonths(iso, months) {
    var d = parseISODate(monthStartOf(iso));
    d.setMonth(d.getMonth() + months);
    return toISODate(d);
  }

  function monthLabel(iso, withYear) {
    return parseISODate(iso).toLocaleDateString("en-GB",
      withYear ? { month: "short", year: "numeric" } : { month: "short" });
  }

  function dayMonthLabel(iso) {
    return parseISODate(iso).toLocaleDateString("en-GB",
      { day: "numeric", month: "short" });
  }

  function distanceSeries(state, todayIso, rangeId) {
    var range = distanceRangeById(rangeId);
    var buckets = [];
    var i, start, end;
    for (i = range.count - 1; i >= 0; i--) {
      if (range.bucket === "week") {
        start = addDays(mondayOf(todayIso), -7 * i);
        end = addDays(start, 6);
      } else {
        start = addMonths(todayIso, -i);
        end = addDays(addMonths(start, 1), -1);
      }
      buckets.push({
        start: start,
        end: end,
        current: i === 0,
        km: 0,
        runs: 0,
        label: range.bucket === "week"
          ? "Week of " + formatDate(start)
          : monthLabel(start, true),
        shortLabel: range.bucket === "week"
          ? dayMonthLabel(start)
          : monthLabel(start, start.slice(5, 7) === "01")
      });
    }
    var rangeStart = buckets[0].start;
    var totalKm = 0, runs = 0, longestKm = 0, longestDate = null;
    var paceMin = 0, paceKm = 0;
    (state.workouts || []).forEach(function (w) {
      var km = Number(w.distance_km) || 0;
      if (!w.date || w.date < rangeStart || w.date > todayIso || km <= 0) return;
      for (var b = 0; b < buckets.length; b++) {
        if (w.date >= buckets[b].start && w.date <= buckets[b].end) {
          buckets[b].km += km;
          buckets[b].runs++;
          break;
        }
      }
      totalKm += km;
      runs++;
      if (km > longestKm) { longestKm = km; longestDate = w.date; }
      var dur = Number(w.duration_min) || 0;
      if (dur > 0) { paceMin += dur; paceKm += km; }
    });
    buckets.forEach(function (b) { b.km = round1(b.km); });
    var best = buckets.reduce(function (top, b) {
      return b.km > top.km ? b : top;
    }, buckets[0]);
    return {
      range: range,
      buckets: buckets,
      metrics: {
        totalKm: round1(totalKm),
        avgPerBucket: round1(totalKm / range.count),
        bestKm: best.km,
        bestLabel: best.shortLabel,
        runs: runs,
        longestKm: round1(longestKm),
        longestDate: longestDate,
        avgPace: formatPace(paceMin, paceKm)
      }
    };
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


  /* ---------------- Today rings (Phase 1) ----------------
   * Three headline scores answer "how am I?" at a glance; tapping a
   * ring explains its formula. All derived from existing logs —
   * nothing new is stored.
   *  Readiness 0-100: base 82, adjusted by last felt/soreness, gap
   *    since last workout, and latest benchmark trend.
   *  Effort 0-100: this Mon-Sun week, 60% sessions vs target 4 +
   *    40% distance vs weekly-km target (profile, else 10 km).
   *  Progress 0-100: XP percent through the current level. */
  function latestWorkout(state) {
    var best = null;
    ((state && state.workouts) || []).forEach(function (w, index) {
      if (!w || !w.date) return;
      if (!best || w.date > best.workout.date ||
          (w.date === best.workout.date &&
            workoutOrderKey(w, index) >
              workoutOrderKey(best.workout, best.index))) {
        best = { workout: w, index: index };
      }
    });
    return best ? best.workout : null;
  }

  function readinessRing(state, todayIso) {
    var last = latestWorkout(state);
    if (!last) {
      return { id: "readiness", label: "Readiness", score: 75,
        verdict: "Fresh start",
        detail: "No sessions logged yet, so readiness starts at a " +
          "neutral 75. Log how sessions feel (easy / just right / " +
          "hard) plus soreness and this score learns from you." };
    }
    var score = 82;
    var parts = ["Base 82"];
    var feltDelta = last.felt === "easy" ? 8 :
      last.felt === "hard" ? -14 : 2;
    score += feltDelta;
    parts.push("last session felt " +
      feltLabel(last.felt).toLowerCase() + " (" + signed(feltDelta) + ")");
    var soreness = clamp(Math.round(Number(last.soreness || 0)), 0, 3);
    var soreDelta = [4, 0, -14, -28][soreness];
    score += soreDelta;
    parts.push("soreness " +
      ["none", "low", "moderate", "high"][soreness] +
      " (" + signed(soreDelta) + ")");
    var gap = Math.max(0, diffDays(last.date, todayIso));
    var gapDelta = gap === 0 ? -6 : gap === 1 ? 0 :
      gap === 2 ? 3 : gap === 3 ? 5 : -8;
    score += gapDelta;
    parts.push(gap === 0 ? "trained today (" + signed(gapDelta) + ")" :
      gap + (gap === 1 ? " day" : " days") + " since last session (" +
      signed(gapDelta) + ")");
    var cmp = benchmarkComparison(state, addDays(todayIso, 1));
    if (cmp && cmp.runPct != null) {
      var benchDelta = cmp.runPct >= 3 ? 4 : cmp.runPct <= -5 ? -6 : 0;
      if (benchDelta) {
        score += benchDelta;
        parts.push("benchmark run " + signed(cmp.runPct, "%") +
          " (" + signed(benchDelta) + ")");
      }
    }
    if (cmp && ((cmp.calfPct != null && cmp.calfPct <= -10) ||
        (cmp.wallPct != null && cmp.wallPct <= -10))) {
      score -= 3;
      parts.push("strength benchmark dipped (-3)");
    }
    score = clamp(Math.round(score), 5, 98);
    return { id: "readiness", label: "Readiness", score: score,
      verdict: score >= 85 ? "Primed" : score >= 70 ? "Ready" :
        score >= 55 ? "Steady" : score >= 40 ? "Ease in" : "Recover",
      detail: parts.join(" · ") + ". Capped 5–98. Hard sessions and " +
        "high soreness pull it down; rest days and improving " +
        "benchmarks lift it." };
  }

  function effortRing(state, todayIso) {
    var monday = mondayOf(todayIso);
    var sunday = addDays(monday, 6);
    var week = ((state && state.workouts) || []).filter(function (w) {
      return w.date >= monday && w.date <= sunday && w.date <= todayIso;
    });
    var km = round1(week.reduce(function (sum, w) {
      return sum + (Number(w.distance_km) || 0);
    }, 0));
    var profileKm = Number(state && state.profile &&
      state.profile.current_weekly_km) || 0;
    var kmTarget = profileKm > 0 ? profileKm : 10;
    var sessionTarget = 4;
    var score = Math.round(
      60 * Math.min(week.length / sessionTarget, 1) +
      40 * Math.min(km / kmTarget, 1));
    return { id: "effort", label: "Effort", score: clamp(score, 0, 100),
      verdict: score >= 100 ? "Target hit" : score >= 75 ? "Strong" :
        score >= 40 ? "On track" : score > 0 ? "Building" : "Fresh week",
      sessions: week.length, sessionTarget: sessionTarget,
      km: km, kmTarget: kmTarget,
      detail: "This week (Mon–Sun): " + week.length + " of " +
        sessionTarget + " sessions (60% of the ring) and " + km +
        " of " + kmTarget + " km (40%). " +
        (profileKm > 0 ? "Distance target is your profile weekly km."
          : "Set weekly km in your profile to personalise the " +
            "distance target (10 km until then).") };
  }

  function progressRing(state) {
    var level = levelForXp(totalXp(state));
    return { id: "progress", label: "Progress", score: level.percent,
      verdict: "Level " + level.level,
      detail: xpGainedLabel(level) + ". The ring fills as you earn " +
        "XP through Level " + level.level + " (" + level.title + "); " +
        "suggested sessions earn full XP, extras earn 25%." };
  }

  function todayRings(state, todayIso) {
    return [readinessRing(state, todayIso),
      effortRing(state, todayIso), progressRing(state)];
  }

  function athleteStrip(state, todayIso) {
    var week = weeklyDistance(state, todayIso, 1)[0] || { km: 0 };
    var level = levelForXp(totalXp(state));
    var metrics = ((state && state.body_metrics) || []).slice()
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var latest = metrics[metrics.length - 1];
    var bmi = latest
      ? (latest.bmi != null ? latest.bmi
        : computeBmi(latest.weight_kg,
            state.profile && state.profile.height_cm))
      : null;
    var next = nextTestSession(state);
    return [
      { icon: "🔥", value: String(currentStreak(state, todayIso)),
        label: "Streak" },
      { icon: "◎", value: week.km + " km", label: "Week" },
      { icon: "★", value: "L" + level.level, label: "Level" },
      { icon: "◐", value: bmi != null ? String(bmi) : "—", label: "BMI" },
      { icon: "✓", value: next ? "S" + next.sessionIndex : "—",
        label: "Next test" }
    ];
  }

  function todayInsight(state, todayIso, session, rings) {
    var readiness = rings[0], effort = rings[1];
    var cmp = benchmarkComparison(state, addDays(todayIso, 1));
    var sentence, why;
    if (!state.workouts.length) {
      sentence = "Your first session is waiting — start easy and " +
        "let IronPulse learn from how it feels.";
      why = "Readiness starts neutral until you log felt effort " +
        "and soreness. Session 1 never expires: complete it " +
        "whenever you are ready.";
    } else if (session && session.testDay) {
      sentence = "Test Day is next — same benchmarks, same " +
        "conditions, so improvement is measurable.";
      why = "Controlled effort, stop if it hurts. Results tune " +
        "your long run, tendon targets, and isometric holds.";
    } else if (readiness.score < 40) {
      sentence = "Recovery is the training today — keep it gentle " +
        "and let readiness rebuild.";
      why = readiness.detail;
    } else if (cmp && cmp.runPct != null && cmp.runPct >= 3) {
      sentence = "Your benchmark run improved " +
        signed(cmp.runPct, "%") + " — the plan has earned a " +
        "small step up.";
      why = "Long run +5 min and easy run +2 min until the next " +
        "Test Day, unless soreness says otherwise.";
    } else if (effort.score >= 75) {
      sentence = "Strong week already — protect the streak by " +
        "keeping the next session honest and easy.";
      why = effort.detail;
    } else if (readiness.score >= 85) {
      sentence = "Readiness is high — a good day for " +
        (session ? session.title : "your next session") + ".";
      why = readiness.detail;
    } else {
      sentence = "Steady does it — " +
        (session ? session.title : "your next session") +
        " is sized for where you are.";
      why = readiness.detail + " " + effort.detail;
    }
    return { sentence: sentence, why: why };
  }

  /* ---------------- browser app ---------------- */

  var state = emptyState();
  var todayIso = toISODate(new Date());
  /* Name suggested by the sync layer (e.g. Google displayName). Only
   * ever fills an empty name field; never saved without the athlete
   * pressing Save profile, and never overwrites a saved name. */
  var nameSuggestion = "";
  /* Profile flow: new athletes (essentially empty profile, no skip on
   * record) build their profile in a full-screen step before Today;
   * afterwards the pencil on the hero avatar opens the same form in an
   * edit sheet from any page. One form node, two hosts. */
  var PROFILE_SETUP_DISMISSED_KEY = "ironpulse.profileSetupDismissed";
  var profileOnboardingActive = false;
  var profileSheetOpen = false;
  var profileSheetReturnFocus = null;
  /* Exercise guide accordion on Today: name of the open guide, kept
   * across re-renders (e.g. sync updates) so it never slams shut. */
  var openGuideName = null;
  /* Disclosure panels the athlete opened, by panel id — preserved
   * across re-renders (sync, save) so nothing slams shut. */
  var openDisclosures = {};
  function disclosureOpen(id) { return !!openDisclosures[id]; }
  function firstRunSeen() {
    try {
      return global.localStorage.getItem(FIRST_RUN_KEY) === "1";
    } catch (err) { return false; }
  }
  function markFirstRunSeen() {
    try { global.localStorage.setItem(FIRST_RUN_KEY, "1"); }
    catch (err) { /* in-session only */ }
  }
  /* Suggested session the log form was prefilled from, if any.
   * Key + sequence index are stamped onto the workout at save time
   * — that stamp is what completes the session and advances the
   * plan. A blank/manual form stamps session_index 0 (extra), so
   * it can never advance the plan. */
  var pendingLogSessionKey = null;
  var pendingLogSessionIndex = 0;
  /* True once the athlete manually picks a session category. While
   * untouched, Quick Entry / save may correct the default (Run) to
   * the dominant exercise category; an explicit choice always wins. */
  var logCategoryTouched = false;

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
      toast: toast,
      closeProfileSheet: function () { closeProfileSheet(); },
      suggestAthleteName: function (name) {
        var cleaned = cleanAthleteName(name);
        if (!cleaned) return false;
        if (state.profile && cleanAthleteName(state.profile.name)) return false;
        nameSuggestion = cleaned;
        if (typeof document !== "undefined") {
          var input = $("profile-name");
          if (input && !input.value.trim()) {
            input.value = cleaned;
            renderIdentity();
          }
        }
        return true;
      }
    };
  }

  function $(id) { return document.getElementById(id); }

  function toast(message, durationMs) {
    var el = $("toast");
    el.textContent = message;
    el.classList.remove("hidden");
    global.clearTimeout(toast._timer);
    toast._timer = global.setTimeout(function () {
      el.classList.add("hidden");
    }, durationMs || 4200);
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

  /* Exercise rows. Guides (animated pictogram + tap-to-learn panel)
   * render on the Today page only; Week passes withGuides=false and
   * stays a plain list. */
  function sessionExercisesHtml(session, withGuides) {
    return '<ul class="exercise-list">' + session.exercises.map(function (ex, index) {
      var known = exerciseByName(state, ex.name);
      var cue = known && known.cue
        ? '<span class="exercise-cue">' + escapeHtml(known.cue) + "</span>" : "";
      var nameHtml = '<span class="exercise-name">' + escapeHtml(ex.name) + cue + "</span>";
      var wasHtml = "";
      if (ex.substitutedFrom) {
        wasHtml = '<span class="prescription-was">simpler swap for ' +
          escapeHtml(ex.substitutedFrom) + " (" +
          escapeHtml(ex.originalPrescription || "") + ")</span>";
      } else if (ex.originalPrescription &&
          ex.originalPrescription !== ex.prescription) {
        wasHtml = '<span class="prescription-was">was ' +
          escapeHtml(ex.originalPrescription) + "</span>";
      }
      var prescriptionHtml = '<span class="prescription">' +
        escapeHtml(ex.prescription) + wasHtml + "</span>";
      if (!withGuides || !global.IronPulseGuides) {
        return "<li>" + nameHtml + prescriptionHtml + "</li>";
      }
      var guide = global.IronPulseGuides.guideFor(
        ex.name, known ? known.category : session.category);
      var svg = global.IronPulseGuides.patternSvg(guide.pattern);
      var open = openGuideName === ex.name;
      var panelId = "guide-panel-" + index;
      var steps = guide.steps.map(function (step) {
        return "<li>" + escapeHtml(step) + "</li>";
      }).join("");
      return '<li class="exercise-item">' +
        '<button type="button" class="exercise-row" data-guide="' +
          escapeHtml(ex.name) + '" aria-expanded="' + open +
          '" aria-controls="' + panelId + '">' +
          '<span class="exercise-thumb" aria-hidden="true">' + svg + "</span>" +
          nameHtml + prescriptionHtml +
          '<span class="exercise-howto">How to' +
            '<span class="exercise-chevron" aria-hidden="true">▾</span></span>' +
        "</button>" +
        '<div class="guide-panel' + (open ? " open" : "") + '" id="' + panelId +
          '" role="region" aria-label="How to do ' + escapeHtml(ex.name) + '"' +
          (open ? "" : " hidden") + ">" +
          '<div class="guide-panel-inner"><div class="guide-body">' +
            '<div class="guide-figure" aria-hidden="true">' + svg + "</div>" +
            '<div class="guide-text">' +
              '<ol class="guide-steps">' + steps + "</ol>" +
              '<p class="guide-feel"><strong>You should feel:</strong> ' +
                escapeHtml(guide.feel) + "</p>" +
              '<p class="guide-avoid"><strong>Avoid:</strong> ' +
                escapeHtml(guide.avoid) + "</p>" +
            "</div>" +
          "</div></div>" +
        "</div></li>";
    }).join("") + "</ul>";
  }

  /* Accordion: one guide open at a time on Today. */
  function wireExerciseGuides() {
    var rows = document.querySelectorAll("#today-session .exercise-row");
    Array.prototype.forEach.call(rows, function (row) {
      row.addEventListener("click", function () {
        var name = row.getAttribute("data-guide");
        var opening = openGuideName !== name;
        openGuideName = opening ? name : null;
        Array.prototype.forEach.call(rows, function (other) {
          var isThis = other === row;
          var panel = document.getElementById(
            other.getAttribute("aria-controls"));
          var shouldOpen = isThis && opening;
          other.setAttribute("aria-expanded", String(shouldOpen));
          if (panel) {
            if (shouldOpen) {
              panel.hidden = false;
              /* Force reflow so the grid-rows transition runs. */
              void panel.offsetHeight;
              panel.classList.add("open");
            } else {
              panel.classList.remove("open");
              panel.hidden = true;
            }
          }
        });
      });
    });
  }

  function sessionMetaHtml(session) {
    var chips = [];
    if (session.sessionIndex) {
      chips.push('<span class="chip">Session ' + session.sessionIndex +
        " · Cycle " + session.cycle + "</span>");
    }
    chips.push(
      '<span class="chip">' + escapeHtml(categoryLabel(session.category)) + "</span>",
      '<span class="chip">' + escapeHtml(session.intensity) + "</span>",
      '<span class="chip">' + session.durationMin + " min</span>");
    if (session.distanceKm) chips.push('<span class="chip">≈ ' + session.distanceKm + " km</span>");
    chips.push('<span class="chip chip-xp">+' + session.xp + " XP</span>");
    if (session.testDay) {
      chips.push('<span class="chip chip-test">Test Day' +
        (session.baseline ? " · Baseline" : "") + "</span>");
    }
    if (session.deload) chips.push('<span class="chip chip-deload">Deload cycle</span>');
    if (session.adaptationLabel) {
      chips.push('<span class="chip chip-adapted">' +
        escapeHtml(session.adaptationLabel) + "</span>");
    }
    return '<div class="session-meta">' + chips.join("") + "</div>";
  }

  /* ---------- athlete identity UI ---------- */

  function identityProfile() {
    return state.profile || {};
  }

  function currentAvatarId() {
    var id = identityProfile().avatar;
    return isValidAvatarId(id) ? id : DEFAULT_AVATAR_ID;
  }

  function avatarDisplayHtml(profile) {
    if (profile && isValidAvatarPhoto(profile.avatar_photo)) {
      return '<img class="avatar-photo" src="' + escapeHtml(profile.avatar_photo) +
        '" alt="">';
    }
    return avatarSvg(profile ? profile.avatar : null);
  }

  function buildAvatarPicker() {
    $("avatar-picker").innerHTML = AVATARS.map(function (avatar) {
      return '<button type="button" class="avatar-choice" data-avatar="' +
        avatar.id + '" aria-pressed="false" aria-label="Choose ' +
        escapeHtml(avatar.label) + ' avatar">' +
        '<span class="avatar-thumb">' + avatarSvg(avatar.id) + "</span>" +
        '<span class="avatar-choice-label">' + escapeHtml(avatar.label) +
        "</span></button>";
    }).join("");
    document.querySelectorAll(".avatar-choice").forEach(function (btn) {
      btn.addEventListener("click", function () {
        selectAvatar(btn.getAttribute("data-avatar"));
      });
    });
  }

  function selectAvatar(id) {
    if (!isValidAvatarId(id)) return;
    state.profile = mergeProfileFields(state.profile, { avatar: id });
    saveState();
    renderIdentity();
    toast(identityProfile().avatar_photo
      ? avatarById(id).label + " avatar saved — it will show when you remove your photo."
      : avatarById(id).label + " avatar saved.");
  }

  function profileSetupDismissed() {
    try {
      return global.localStorage.getItem(PROFILE_SETUP_DISMISSED_KEY) === "1";
    } catch (err) { return false; }
  }

  function setProfileSetupDismissed(dismissed) {
    try {
      if (dismissed) {
        global.localStorage.setItem(PROFILE_SETUP_DISMISSED_KEY, "1");
      } else {
        global.localStorage.removeItem(PROFILE_SETUP_DISMISSED_KEY);
      }
    } catch (err) { /* storage unavailable; flow still works in-session */ }
  }

  /* Pure decision, exported for tests: onboarding shows only for an
   * essentially empty profile with no skip on record. */
  function shouldShowProfileOnboarding(profile, dismissed) {
    return profileIsEmpty(profile) && !dismissed;
  }

  function fillProfileForm() {
    var profile = state.profile || {};
    /* Never clobber a name being typed or suggested from sign-in. */
    if (cleanAthleteName(profile.name)) {
      $("profile-name").value = profile.name;
    } else if (!$("profile-name").value.trim() && nameSuggestion) {
      $("profile-name").value = nameSuggestion;
    }
    $("profile-height").value = profile.height_cm || "";
    $("profile-weekly-km").value = profile.current_weekly_km || "";
    $("profile-goal").value = profile.goal || "";
    $("profile-race-date").value = profile.race_date || "";
  }

  /* Move the one shared form node into the active host. Reparenting
   * keeps every listener and id intact — no duplicated form. */
  function hostProfileForm(hostId) {
    var wrap = $("profile-form-wrap");
    var host = $(hostId);
    if (wrap && host && wrap.parentNode !== host) host.appendChild(wrap);
  }

  function showProfileOnboarding() {
    if (profileOnboardingActive) return;
    profileOnboardingActive = true;
    hostProfileForm("profile-onboarding-host");
    fillProfileForm();
    document.documentElement.classList.add("profile-pending");
    renderIdentity();
  }

  function hideProfileOnboarding() {
    profileOnboardingActive = false;
    document.documentElement.classList.remove("profile-pending");
  }

  /*
   * Reconcile onboarding with current state. Called on init and after
   * every renderAll (so a profile arriving via cloud sync dismisses
   * the step automatically). Never fights the edit sheet, and never
   * refills the form while the athlete is typing in onboarding.
   */
  function evaluateProfileFlow() {
    if (typeof document === "undefined" || profileSheetOpen) return;
    if (shouldShowProfileOnboarding(state.profile, profileSetupDismissed())) {
      showProfileOnboarding();
    } else if (profileOnboardingActive) {
      hideProfileOnboarding();
    } else {
      /* Inline hint may have set profile-pending pre-paint; if state
       * says otherwise (e.g. profile present), reveal the shell. */
      document.documentElement.classList.remove("profile-pending");
    }
  }

  function finishProfileOnboarding(message) {
    hideProfileOnboarding();
    var heading = $("today-heading");
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    }
    global.scrollTo({ top: 0 });
    if (message) toast(message);
  }

  function skipProfileOnboarding() {
    setProfileSetupDismissed(true);
    finishProfileOnboarding(
      "Skipped — pencil on your picture when ready. Sessions stay gentle.");
  }

  function openProfileSheet(section) {
    if (profileSheetOpen) {
      if (section === "account") scrollToProfileAccount();
      return;
    }
    profileSheetOpen = true;
    profileSheetReturnFocus = document.activeElement;
    hostProfileForm("profile-sheet-host");
    fillProfileForm();
    renderIdentity();
    $("profile-sheet-backdrop").classList.remove("hidden");
    document.body.classList.add("sheet-open");
    if (section === "account") {
      scrollToProfileAccount();
    } else {
      var heading = $("profile-sheet-heading");
      if (heading) heading.focus({ preventScroll: true });
    }
  }

  function scrollToProfileAccount() {
    var section = $("profile-account");
    if (!section) return;
    section.scrollIntoView({ behavior: "smooth", block: "start" });
    var heading = $("account-heading");
    if (heading) heading.focus({ preventScroll: true });
  }

  function closeProfileSheet() {
    if (!profileSheetOpen) return;
    profileSheetOpen = false;
    $("profile-sheet-backdrop").classList.add("hidden");
    document.body.classList.remove("sheet-open");
    var target = (profileSheetReturnFocus &&
        document.contains(profileSheetReturnFocus))
      ? profileSheetReturnFocus : $("profile-edit-btn");
    profileSheetReturnFocus = null;
    if (target) target.focus({ preventScroll: true });
    evaluateProfileFlow();
  }

  /* Keep Tab inside the sheet while it is open (focus trap-lite). */
  function trapProfileSheetTab(event) {
    if (!profileSheetOpen || event.key !== "Tab") return;
    var sheet = $("profile-sheet");
    var focusable = sheet.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select, ' +
      'textarea, [tabindex]:not([tabindex="-1"])');
    var visible = Array.prototype.filter.call(focusable, function (el) {
      return el.offsetParent !== null || el === document.activeElement;
    });
    if (!visible.length) return;
    var first = visible[0];
    var last = visible[visible.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function renderIdentity() {
    var profile = identityProfile();
    var savedName = cleanAthleteName(profile.name);
    $("bib-avatar").innerHTML = avatarDisplayHtml(profile);
    $("bib-name").textContent = savedName || "Athlete";

    var nameInput = $("profile-name");
    var previewName = cleanAthleteName(nameInput ? nameInput.value : "") ||
      savedName || "Athlete";
    $("profile-avatar-preview").innerHTML = avatarDisplayHtml(profile);
    $("profile-preview-name").textContent = previewName;
    $("profile-preview-note").textContent = profile.avatar_photo
      ? "Your photo is showing. Remove it to go back to your animated avatar."
      : avatarById(currentAvatarId()).label + " avatar" +
        (savedName ? "" : " — add your name and save to make it yours.");
    $("remove-photo-btn").classList.toggle("hidden", !profile.avatar_photo);

    document.querySelectorAll(".avatar-choice").forEach(function (btn) {
      var selected = btn.getAttribute("data-avatar") === currentAvatarId() &&
        isValidAvatarId(profile.avatar);
      btn.classList.toggle("selected", selected);
      btn.setAttribute("aria-pressed", selected ? "true" : "false");
    });
  }

  function showPhotoError(message) {
    var el = $("photo-error");
    el.textContent = message || "";
    el.classList.toggle("hidden", !message);
    if (message) toast(message);
  }

  /*
   * Downscale/crop an uploaded photo to a square JPEG data URL that
   * fits PHOTO_MAX_BYTES, so it can sync inside the state document
   * without threatening Firestore's 1 MiB document cap.
   */
  function processPhotoFile(file) {
    showPhotoError("");
    if (!file) return;
    if (file.type && file.type.indexOf("image/") !== 0) {
      showPhotoError("That file is not an image — choose a photo (JPG, PNG, …).");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showPhotoError("That photo is very large — choose one under 15 MB.");
      return;
    }
    var load = (typeof createImageBitmap === "function")
      ? createImageBitmap(file, { imageOrientation: "from-image" })
          .catch(function () { return createImageBitmap(file); })
      : Promise.reject(new Error("no createImageBitmap"));
    load.catch(function () {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = function () {
          URL.revokeObjectURL(url);
          reject(new Error("decode failed"));
        };
        img.src = url;
      });
    }).then(function (bitmap) {
      var srcW = bitmap.width;
      var srcH = bitmap.height;
      if (!srcW || !srcH) throw new Error("empty image");
      var side = Math.min(srcW, srcH);
      var sx = Math.floor((srcW - side) / 2);
      var sy = Math.floor((srcH - side) / 2);
      var sizes = [PHOTO_MAX_DIM, 224, 192, 160, 128];
      var qualities = [0.82, 0.72, 0.62, 0.52];
      var dataUrl = null;
      for (var s = 0; s < sizes.length && !dataUrl; s++) {
        var canvas = document.createElement("canvas");
        canvas.width = sizes[s];
        canvas.height = sizes[s];
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, sizes[s], sizes[s]);
        ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, sizes[s], sizes[s]);
        for (var q = 0; q < qualities.length; q++) {
          var candidate = canvas.toDataURL("image/jpeg", qualities[q]);
          if (isValidAvatarPhoto(candidate)) { dataUrl = candidate; break; }
        }
      }
      if (bitmap.close) bitmap.close();
      if (!dataUrl) {
        showPhotoError("That photo could not be shrunk enough to sync — try a simpler image.");
        return;
      }
      state.profile = mergeProfileFields(state.profile, { avatar_photo: dataUrl });
      saveState();
      renderIdentity();
      toast("Photo saved — it syncs with your account.");
    }).catch(function () {
      showPhotoError("That photo could not be read — try a JPG or PNG image.");
    });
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
    $("xp-label").textContent = xpGainedLabel(level);
  }

  /* Concise note: one summary line + expandable detail. */
  function noteHtml(kind, shortText, fullText, panelId) {
    if (!fullText) return "";
    var cls = kind === "benchmark" ? "benchmark-note" : "adaptation-note";
    if (!shortText || shortText === fullText) {
      return '<p class="' + cls + '">' + escapeHtml(fullText) + "</p>";
    }
    return '<div class="' + cls + '"><p class="note-summary">' +
      escapeHtml(shortText) + "</p>" +
      disclosureHtml(panelId, "Details",
        "<p>" + escapeHtml(fullText) + "</p>",
        disclosureOpen(panelId)) + "</div>";
  }

  function renderFirstRun() {
    var host = $("first-run");
    if (!host) return;
    if (!shouldShowFirstRun(firstRunSeen(), state.workouts.length)) {
      host.innerHTML = "";
      return;
    }
    host.innerHTML = '<article class="card first-run-card">' +
      "<h3>How IronPulse works</h3>" + firstRunStepsHtml() +
      '<button type="button" class="btn btn-primary" id="first-run-btn">' +
      "Got it</button></article>";
    $("first-run-btn").addEventListener("click", function () {
      markFirstRunSeen();
      host.innerHTML = "";
    });
  }


  /* Today dashboard: three rings, athlete strip, one insight.
   * Ring = SVG circle, stroke-dasharray from score; tapping a ring
   * toggles its explanation panel below. */
  var openRingId = null;
  function ringHtml(ring) {
    var r = 34, c = 2 * Math.PI * r;
    var filled = c * clamp(ring.score, 0, 100) / 100;
    var open = openRingId === ring.id;
    return '<button type="button" class="ring ring-' + ring.id +
      '" data-ring="' + ring.id + '" aria-expanded="' +
      (open ? "true" : "false") + '" aria-controls="ring-detail" ' +
      'aria-label="' + escapeHtml(ring.label) + " " + ring.score +
      " of 100, " + escapeHtml(ring.verdict) +
      '. Tap for how it is worked out.">' +
      '<span class="ring-svg-wrap"><svg class="ring-svg" ' +
      'viewBox="0 0 84 84" aria-hidden="true">' +
      '<circle class="ring-track" cx="42" cy="42" r="' + r + '"/>' +
      '<circle class="ring-arc" cx="42" cy="42" r="' + r +
      '" stroke-dasharray="' + filled.toFixed(1) + " " + c.toFixed(1) +
      '"/></svg>' +
      '<span class="ring-score">' + ring.score + "</span></span>" +
      '<span class="ring-label">' + escapeHtml(ring.label) + "</span>" +
      '<span class="ring-verdict">' + escapeHtml(ring.verdict) +
      "</span></button>";
  }

  function todayDashboardHtml(session) {
    var rings = todayRings(state, todayIso);
    var insight = todayInsight(state, todayIso, session, rings);
    var open = rings.filter(function (r) {
      return r.id === openRingId;
    })[0];
    var html = '<section class="today-dashboard" ' +
      'aria-label="Today at a glance">' +
      '<div class="rings" role="group" aria-label="Headline scores">' +
      rings.map(ringHtml).join("") + "</div>" +
      '<div class="ring-detail" id="ring-detail"' +
      (open ? "" : " hidden") + ">" +
      (open ? "<strong>" + escapeHtml(open.label) + " " + open.score +
        " · " + escapeHtml(open.verdict) + "</strong><p>" +
        escapeHtml(open.detail) + "</p>" : "") + "</div>" +
      '<div class="athlete-strip" aria-label="Athlete summary">' +
      athleteStrip(state, todayIso).map(function (chip) {
        return '<span class="athlete-chip">' +
          '<span class="athlete-chip-icon" aria-hidden="true">' +
          chip.icon + "</span>" +
          '<span class="athlete-chip-value">' +
          escapeHtml(chip.value) + "</span>" +
          '<span class="athlete-chip-label">' +
          escapeHtml(chip.label) + "</span></span>";
      }).join("") + "</div>" +
      '<article class="insight-card"><p class="insight-kicker">' +
      "✦ Insight</p><p class=\"insight-sentence\">" +
      escapeHtml(insight.sentence) + "</p>" +
      disclosureHtml("today-insight-why", "Why?",
        "<p>" + escapeHtml(insight.why) + "</p>",
        disclosureOpen("today-insight-why")) +
      "</article></section>";
    return html;
  }

  function renderToday() {
    var session = pendingSession(state, todayIso);
    var progress = completedSessions(state);
    var loggedToday = state.workouts.some(function (w) { return w.date === todayIso; });
    /* Just-completed banner: the highest completed session logged
     * today, so finishing a session visibly advances the plan. */
    var justCompleted = null;
    Object.keys(progress.claimed).forEach(function (idx) {
      var entry = progress.claimed[idx];
      if (entry.workout.date === todayIso &&
          (!justCompleted || Number(idx) > justCompleted)) {
        justCompleted = Number(idx);
      }
    });
    renderFirstRun();
    var html = todayDashboardHtml(session) +
      '<article class="card session-card">' +
      '<h3 class="session-title">' + escapeHtml(session.title) + "</h3>" +
      '<p class="session-focus">' + escapeHtml(session.focus) + "</p>" +
      sessionMetaHtml(session);
    html += noteHtml("adaptation", session.adaptationShort,
      session.adaptationNote
        ? session.adaptationNote +
          (session.swappedFrom
            ? " Swapped from: " + session.swappedFrom + "." : "")
        : null, "today-adaptation-detail");
    html += noteHtml("benchmark", session.benchmarkShort,
      session.benchmarkNote, "today-benchmark-detail");
    html += disclosureHtml("today-why", "Why this session?",
      "<p>" + escapeHtml(session.why) + "</p>",
      disclosureOpen("today-why")) +
      sessionExercisesHtml(session, true) +
      '<p class="coach-tip"><strong>Coach tip:</strong> ' +
      escapeHtml(session.coachTip) + "</p>";
    if (justCompleted != null) {
      html += '<p class="logged-banner">Session ' + justCompleted +
        " logged ✓ — Session " + session.sessionIndex +
        " is next, whenever you're ready.</p>";
    } else if (loggedToday) {
      html += '<p class="logged-banner">Extra workout logged today — ' +
        "Session " + session.sessionIndex + " is still next.</p>";
    }
    html += '<button type="button" class="btn btn-primary btn-wide" id="log-today-btn">Log this session</button>' +
      '<button type="button" class="log-another-btn" id="log-another-btn">Log another workout</button>';
    html += "</article>";
    $("today-session").innerHTML = html;
    $("log-today-btn").addEventListener("click", function () {
      buildLogForm(session);
      switchView("log");
      toast("Prefilled — adjust to what you did. Saving completes Session " +
        session.sessionIndex + ".");
    });
    $("log-another-btn").addEventListener("click", function () {
      buildLogForm(null);
      switchView("log");
      toast("Blank log — extra workout, plan unchanged.");
    });

    document.querySelectorAll("[data-ring]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-ring");
        openRingId = openRingId === id ? null : id;
        renderToday();
        var again = document.querySelector(
          '[data-ring="' + id + '"]');
        if (again) again.focus();
      });
    });
    wireExerciseGuides();
  }

  function renderWeek() {
    var sessions = schedule(state, todayIso, 7);
    $("week-list").innerHTML = sessions.map(function (session, index) {
      return '<article class="card day-card">' +
        '<div class="day-head"><span class="day-date">' +
        (index === 0 ? "Next up" : "Session " + session.sessionIndex) +
        "</span>" +
        '<span class="chip chip-xp">+' + session.xp + " XP</span></div>" +
        "<h3>" + escapeHtml(session.title) + "</h3>" +
        '<p class="session-focus">' + escapeHtml(session.focus) + "</p>" +
        sessionMetaHtml(session) +
        (session.adaptationShort || session.adaptationNote
          ? '<p class="adaptation-note">' +
            escapeHtml(session.adaptationShort || session.adaptationNote) +
            "</p>" : "") +
        (session.benchmarkShort || session.benchmarkNote
          ? '<p class="benchmark-note">' +
            escapeHtml(session.benchmarkShort || session.benchmarkNote) +
            "</p>" : "") +
        "<details><summary>Why + exercises</summary>" +
        "<p><strong>Why:</strong> " + escapeHtml(session.why) + "</p>" +
        (session.adaptationNote && session.adaptationShort
          ? "<p>" + escapeHtml(session.adaptationNote) +
            (session.swappedFrom
              ? " Swapped from: " + escapeHtml(session.swappedFrom) + "."
              : "") + "</p>" : "") +
        (session.benchmarkNote && session.benchmarkShort
          ? "<p>" + escapeHtml(session.benchmarkNote) + "</p>" : "") +
        sessionExercisesHtml(session, false) +
        '<p class="coach-tip"><strong>Coach tip:</strong> ' + escapeHtml(session.coachTip) + "</p>" +
        "</details></article>";
    }).join("");
  }

  /* ---------- log form ---------- */

  var setEditorUid = 0;

  /*
   * One set = one compact chip ("15 × 10kg", "30min · 4.6km").
   * Tapping the chip expands the full field editor inline; tapping
   * another chip (or the same one) collapses it. A nine-exercise
   * gym day stays about two screens instead of twenty-seven rows
   * of fields. Values live in the editor inputs either way, so
   * collect/save/totals read them exactly as before.
   */
  function setRowHtml(set, index, isRun, expanded) {
    set = set || {};
    var editorId = "set-editor-" + (++setEditorUid);
    var chip = '<button type="button" class="set-chip" aria-expanded="' +
      (expanded ? "true" : "false") + '" aria-controls="' + editorId +
      '" aria-label="Edit set ' + (index + 1) + '">' +
      '<span class="set-chip-num">' + (index + 1) + "</span>" +
      '<span class="set-chip-label">' +
      escapeHtml(setChipLabel(set, isRun)) + "</span></button>";
    var editor;
    if (isRun) {
      /* Prefill minutes from a legacy/template duration_sec if needed. */
      var minutes = set.duration_min != null ? set.duration_min
        : (set.duration_sec != null ? round1(set.duration_sec / 60) : "");
      var pace = formatPace(minutes, set.distance_km);
      editor = '<div class="set-editor set-editor-run" id="' + editorId + '"' +
        (expanded ? "" : " hidden") + ">" +
        '<label>Minutes<input type="number" data-field="duration_min" min="0" max="1440" step="1" inputmode="decimal" placeholder="e.g. 32" value="' +
          minutes + '"></label>' +
        '<label>Kilometres<input type="number" data-field="distance_km" min="0" max="300" step="0.01" inputmode="decimal" placeholder="e.g. 4.6" value="' +
          (set.distance_km != null ? set.distance_km : "") + '"></label>' +
        '<span class="set-pace" aria-label="Pace">' + (pace || "— /km") + "</span>" +
        '<button type="button" class="btn btn-danger btn-small remove-set" aria-label="Remove set">✕</button>' +
        "</div>";
    } else {
      var seconds = set.duration_sec != null ? set.duration_sec
        : (set.duration_min != null ? Math.round(set.duration_min * 60) : "");
      editor = '<div class="set-editor" id="' + editorId + '"' +
        (expanded ? "" : " hidden") + ">" +
        '<label>Reps<input type="number" data-field="reps" min="0" max="1000" step="1" inputmode="numeric" value="' +
          (set.reps != null ? set.reps : "") + '"></label>' +
        '<label>Weight (kg)<input type="number" data-field="weight_kg" min="0" max="500" step="0.5" inputmode="decimal" value="' +
          (set.weight_kg != null ? set.weight_kg : "") + '"></label>' +
        '<label>Seconds<input type="number" data-field="duration_sec" min="0" max="86400" step="1" inputmode="numeric" value="' +
          seconds + '"></label>' +
        '<label class="set-flag"><input type="checkbox" data-flag="failure"' +
          (set.failure ? " checked" : "") + "> To failure</label>" +
        '<label class="set-flag"><input type="checkbox" data-flag="each_side"' +
          (set.each_side ? " checked" : "") + "> Weight each side</label>" +
        '<button type="button" class="btn btn-danger btn-small remove-set" aria-label="Remove set">✕</button>' +
        "</div>";
    }
    return '<div class="set-row' + (isRun ? " set-row-run" : "") + '">' +
      chip + editor + "</div>";
  }

  function blockIsRun(block) {
    var name = block.querySelector(".exercise-select").value;
    return isDistanceRun(exerciseByName(state, name) || { name: name });
  }

  /* Read the raw set values currently typed into a block, so switching
   * exercise can re-render rows in the other shape without losing them. */
  function readBlockSets(block) {
    var sets = [];
    block.querySelectorAll(".set-row").forEach(function (row) {
      var set = {};
      row.querySelectorAll("input[data-field]").forEach(function (input) {
        if (input.value !== "") {
          set[input.getAttribute("data-field")] = Number(input.value);
        }
      });
      row.querySelectorAll("input[data-flag]").forEach(function (input) {
        if (input.checked) set[input.getAttribute("data-flag")] = true;
      });
      sets.push(set);
    });
    return sets.length ? sets : [{}];
  }

  var MAX_SETS = 10;

  /* Sets-count input: clamp typed/stepped counts to 1..10. */
  function clampSetCount(value) {
    var n = Math.round(Number(value));
    if (!isFinite(n)) return 1;
    return Math.min(MAX_SETS, Math.max(1, n));
  }

  /*
   * Resize a sets array to the requested count. Growing clones the
   * last set's values (enter 15 reps x 10 kg once, set Sets = 3, get
   * three identical rows to tweak individually); shrinking drops rows
   * from the end and preserves the rest exactly.
   */
  function setsForCount(sets, target) {
    var count = clampSetCount(target);
    var out = (sets && sets.length ? sets : [{}]).slice(0, count)
      .map(function (set) { return Object.assign({}, set); });
    var last = out[out.length - 1] || {};
    while (out.length < count) out.push(Object.assign({}, last));
    return out;
  }

  function setHasValues(set) {
    return !!set && Object.keys(set).some(function (key) {
      return set[key] !== "" && set[key] != null && set[key] !== false;
    });
  }

  function exerciseBlockHtml(exercise) {
    exercise = exercise || {};
    /* A blank block (first paint, Add exercise, reset after save) has no
     * name, but the <select> still defaults to its first option — Easy
     * run. Resolve the block to that same default exercise so the set
     * fields match the dropdown immediately (minutes + kilometres for
     * the run), instead of reps/kg/seconds until the athlete switches
     * away and back. Unknown names fall back the same way. */
    var known = exercise.name ? exerciseByName(state, exercise.name) : null;
    if (!known) known = EXERCISES[0];
    var isRun = isDistanceRun(known);
    var sets = exercise.sets && exercise.sets.length ? exercise.sets : [{}];
    return '<div class="log-exercise">' +
      '<div class="log-exercise-head"><label>Exercise' +
      '<select class="exercise-select">' + exerciseOptionsHtml(known.name) + "</select></label>" +
      '<button type="button" class="btn btn-danger btn-small remove-exercise" aria-label="Remove exercise">✕</button></div>' +
      '<p class="muted exercise-cue-text">' + escapeHtml(known && known.cue ? known.cue : "") + "</p>" +
      '<div class="sets-count"><span class="sets-count-label" aria-hidden="true">Sets</span>' +
      '<div class="sets-stepper">' +
      '<button type="button" class="sets-dec" aria-label="One fewer set">−</button>' +
      '<input type="number" class="sets-count-input" min="1" max="' + MAX_SETS +
        '" step="1" inputmode="numeric" aria-label="Number of sets" value="' +
        sets.length + '">' +
      '<button type="button" class="sets-inc" aria-label="One more set">+</button>' +
      "</div>" +
      '<span class="muted sets-count-hint">new sets copy the last row</span></div>' +
      '<div class="sets">' + sets.map(function (set, i) {
        /* A blank block opens its first editor so Minutes/Kilometres
         * (or Reps/Weight/Seconds + toggles) are visible immediately,
         * not hidden behind a lone "Tap to add" chip. Blocks with
         * values (prefill, Quick Entry, repeat) stay compact chips. */
        var expandFirst = i === 0 &&
          (!exercise.name || exercise.expandFirst ||
           !sets.some(setHasValues));
        return setRowHtml(set, i, isRun, expandFirst);
      }).join("") + "</div>" +
      '<button type="button" class="btn btn-ghost btn-small add-set">+ Add set</button>' +
      "</div>";
  }

  function renumberSets(block) {
    var rows = block.querySelectorAll(".set-row");
    rows.forEach(function (row, i) {
      var num = row.querySelector(".set-chip-num");
      if (num) num.textContent = i + 1;
      var chip = row.querySelector(".set-chip");
      if (chip) chip.setAttribute("aria-label", "Edit set " + (i + 1));
    });
  }

  /* Keep the Sets input and stepper buttons in step with the rows. */
  function syncSetsCount(block) {
    var count = block.querySelectorAll(".set-row").length;
    var input = block.querySelector(".sets-count-input");
    if (input) input.value = count;
    var dec = block.querySelector(".sets-dec");
    var inc = block.querySelector(".sets-inc");
    if (dec) dec.disabled = count <= 1;
    if (inc) inc.disabled = count >= MAX_SETS;
    var add = block.querySelector(".add-set");
    if (add) add.disabled = count >= MAX_SETS;
    updateExercisesSummary();
  }

  /* Apply a Sets count: clone last row when growing, trim the end
   * when shrinking, then refresh run totals (minutes/km multiply). */
  function setBlockSetCount(block, target) {
    var sets = setsForCount(readBlockSets(block), target);
    var isRun = blockIsRun(block);
    var expandedIndex = -1;
    block.querySelectorAll(".set-row").forEach(function (row, i) {
      var editor = row.querySelector(".set-editor");
      if (editor && !editor.hidden) expandedIndex = i;
    });
    if (expandedIndex < 0 && !sets.some(setHasValues)) expandedIndex = 0;
    block.querySelector(".sets").innerHTML = sets.map(function (set, i) {
      return setRowHtml(set, i, isRun, i === expandedIndex);
    }).join("");
    block.querySelectorAll(".set-row").forEach(function (row) {
      wireSetRow(block, row);
    });
    syncSetsCount(block);
    refreshAutoTotals();
  }

  /*
   * Live overall totals: while the overall Duration/Distance fields are
   * blank or were auto-filled from run entries (data-auto), keep them in
   * step with the run minutes/kilometres typed below. The moment the
   * athlete edits an overall field by hand it stops auto-updating and
   * their value wins at save time (see deriveWorkoutTotals).
   */
  function refreshAutoTotals() {
    var exercises = [];
    document.querySelectorAll("#log-exercises .log-exercise").forEach(function (block) {
      var name = block.querySelector(".exercise-select").value;
      var known = exerciseByName(state, name);
      exercises.push({
        exercise_name: name,
        category: known ? known.category : null,
        distance: known ? known.distance : undefined,
        sets: readBlockSets(block)
      });
    });
    var totals = runTotals(exercises);
    [["log-duration", totals.durationMin], ["log-distance", totals.distanceKm]]
      .forEach(function (pair) {
        var input = $(pair[0]);
        if (!input) return;
        if (input.value === "" || input.getAttribute("data-auto") === "1") {
          input.value = pair[1] > 0 ? pair[1] : "";
          input.setAttribute("data-auto", "1");
        }
      });
  }

  function wireExerciseBlock(block) {
    block.querySelector(".remove-exercise").addEventListener("click", function () {
      block.remove();
      updateExercisesSummary();
      refreshAutoTotals();
    });
    block.querySelector(".add-set").addEventListener("click", function () {
      var setsEl = block.querySelector(".sets");
      if (setsEl.children.length >= MAX_SETS) return;
      var wrapper = document.createElement("div");
      wrapper.innerHTML = setRowHtml({}, setsEl.children.length, blockIsRun(block), true);
      var row = wrapper.firstChild;
      document.querySelectorAll("#log-exercises .set-editor")
        .forEach(function (other) { other.hidden = true; });
      document.querySelectorAll("#log-exercises .set-chip")
        .forEach(function (other) {
          other.setAttribute("aria-expanded", "false");
        });
      setsEl.appendChild(row);
      wireSetRow(block, row);
      renumberSets(block);
      syncSetsCount(block);
    });
    block.querySelector(".sets-inc").addEventListener("click", function () {
      setBlockSetCount(block, block.querySelectorAll(".set-row").length + 1);
    });
    block.querySelector(".sets-dec").addEventListener("click", function () {
      setBlockSetCount(block, block.querySelectorAll(".set-row").length - 1);
    });
    block.querySelector(".sets-count-input")
      .addEventListener("change", function (event) {
        setBlockSetCount(block, event.target.value);
      });
    block.querySelector(".exercise-select").addEventListener("change", function (event) {
      var known = exerciseByName(state, event.target.value);
      block.querySelector(".exercise-cue-text").textContent =
        known && known.cue ? known.cue : "";
      /* Re-render this block's rows in the new exercise's shape
       * (minutes+km for runs, reps/kg/seconds otherwise), converting
       * durations so typed values carry across. Other blocks untouched. */
      var isRun = isDistanceRun(known || { name: event.target.value });
      var sets = readBlockSets(block);
      var expandFirst = !sets.some(setHasValues);
      block.querySelector(".sets").innerHTML = sets.map(function (set, i) {
        return setRowHtml(set, i, isRun, expandFirst && i === 0);
      }).join("");
      block.querySelectorAll(".set-row").forEach(function (row) {
        wireSetRow(block, row);
      });
      refreshAutoTotals();
    });
    block.querySelectorAll(".set-row").forEach(function (row) {
      wireSetRow(block, row);
    });
    syncSetsCount(block);
  }

  /* Refresh a chip's label from its editor values. */
  function updateSetChip(block, row) {
    var label = row.querySelector(".set-chip-label");
    if (!label) return;
    var set = {};
    row.querySelectorAll("input[data-field]").forEach(function (input) {
      if (input.value !== "") {
        set[input.getAttribute("data-field")] = Number(input.value);
      }
    });
    row.querySelectorAll("input[data-flag]").forEach(function (input) {
      if (input.checked) set[input.getAttribute("data-flag")] = true;
    });
    label.textContent = setChipLabel(set, blockIsRun(block));
  }

  function wireSetRow(block, row) {
    var chip = row.querySelector(".set-chip");
    var editor = row.querySelector(".set-editor");
    if (chip && editor) {
      chip.addEventListener("click", function () {
        var willOpen = editor.hidden;
        /* One editor open at a time across the whole log form. */
        document.querySelectorAll("#log-exercises .set-editor")
          .forEach(function (other) { other.hidden = true; });
        document.querySelectorAll("#log-exercises .set-chip")
          .forEach(function (other) {
            other.setAttribute("aria-expanded", "false");
          });
        editor.hidden = !willOpen;
        chip.setAttribute("aria-expanded", willOpen ? "true" : "false");
        if (willOpen) {
          var first = editor.querySelector("input[data-field]");
          if (first) first.focus({ preventScroll: true });
        }
      });
    }
    row.querySelector(".remove-set").addEventListener("click", function () {
      if (block.querySelectorAll(".set-row").length > 1) row.remove();
      renumberSets(block);
      syncSetsCount(block);
      refreshAutoTotals();
    });
    row.querySelectorAll("input[data-field], input[data-flag]")
      .forEach(function (input) {
        input.addEventListener("input", function () {
          var paceEl = row.querySelector(".set-pace");
          if (paceEl) {
            var min = row.querySelector('input[data-field="duration_min"]');
            var km = row.querySelector('input[data-field="distance_km"]');
            paceEl.textContent =
              formatPace(min && min.value, km && km.value) || "— /km";
          }
          updateSetChip(block, row);
          refreshAutoTotals();
        });
      });
  }

  /*
   * Exercises section collapse: Quick Entry is the main logging path,
   * so the exercise blocks stay hidden behind a summary header until
   * the athlete asks for them (Add exercise, Quick Entry add, session
   * prefill, repeat, library suggestion). Collapsing only hides the
   * blocks — values stay in the DOM, so save/totals read them exactly
   * as before and a Quick Entry workout saves without expanding.
   * Felt/soreness/Save live outside the collapsible body.
   */
  var exercisesExpanded = false;

  function exercisesSummaryLabel(exerciseCount, setCount) {
    if (!exerciseCount) return "No exercises yet";
    return exerciseCount + (exerciseCount === 1 ? " exercise" : " exercises") +
      " · " + setCount + (setCount === 1 ? " set" : " sets");
  }

  function updateExercisesSummary() {
    var el = $("exercises-summary");
    if (!el) return;
    var blocks = document.querySelectorAll("#log-exercises .log-exercise");
    var sets = document.querySelectorAll("#log-exercises .set-row").length;
    el.textContent = exercisesSummaryLabel(blocks.length, sets);
  }

  function setExercisesExpanded(expanded) {
    exercisesExpanded = !!expanded;
    var body = $("exercises-body");
    if (body) body.hidden = !exercisesExpanded;
    var toggle = $("exercises-toggle");
    if (toggle) {
      toggle.setAttribute("aria-expanded",
        exercisesExpanded ? "true" : "false");
      toggle.setAttribute("aria-label",
        exercisesExpanded ? "Hide exercises" : "Show exercises");
    }
    updateExercisesSummary();
  }

  function addExerciseBlock(exercise) {
    var wrapper = document.createElement("div");
    wrapper.innerHTML = exerciseBlockHtml(exercise);
    var block = wrapper.firstChild;
    $("log-exercises").appendChild(block);
    wireExerciseBlock(block);
    /* Any block arriving means the athlete is working with exercises:
     * show the section (prefill, Quick Entry, repeat, suggestion). */
    setExercisesExpanded(true);
    return block;
  }

  function buildLogForm(session) {
    pendingLogSessionKey = session ? cleanSessionKey(session.key) : null;
    pendingLogSessionIndex = session && session.sessionIndex != null
      ? session.sessionIndex : 0;
    logCategoryTouched = false;
    $("log-date").value = todayIso;
    $("log-title").value = session ? session.title : "";
    $("log-category").innerHTML = categoryOptionsHtml(session ? session.category : "run");
    $("log-duration").value = session ? session.durationMin : "";
    $("log-distance").value = session && session.distanceKm ? session.distanceKm : "";
    /* Session-prefilled overall values count as the athlete's own: run
     * entries below must not overwrite them (no double counting). */
    $("log-duration").removeAttribute("data-auto");
    $("log-distance").removeAttribute("data-auto");
    $("log-soreness").value = "0";
    var felt = document.querySelector('input[name="felt"][value="just_right"]');
    if (felt) felt.checked = true;
    $("log-exercises").innerHTML = "";
    if ($("quick-entry")) {
      $("quick-entry").value = "";
      renderQuickPreview();
    }
    if (session && session.exercises.length) {
      session.exercises.forEach(function (ex) {
        /* Prefill the run's kilometres from the session estimate when
         * the template set does not already carry it. */
        var copy = ex;
        if (session.distanceKm && isDistanceRun(exerciseByName(state, ex.name) || ex) &&
            ex.sets && ex.sets.length && ex.sets[0].distance_km == null) {
          copy = Object.assign({}, ex, {
            sets: ex.sets.map(function (set, i) {
              return i === 0
                ? Object.assign({}, set, { distance_km: session.distanceKm })
                : set;
            })
          });
        }
        addExerciseBlock(copy);
      });
    } else {
      /* Blank log: no phantom default block. The Exercises section
       * stays collapsed until Add exercise / Quick Entry creates one. */
      setExercisesExpanded(false);
    }
  }

  /* ---------- Quick Entry + Repeat last workout ---------- */

  /* Quick Entry names with no library match become custom exercises
   * (typed name kept), so they appear in every dropdown from then on. */
  function ensureCustomExercise(name, category) {
    if (exerciseByName(state, name) ||
        duplicateExercise(name, state.custom_exercises)) return false;
    state.custom_exercises.push({ name: name, category: category, cue: "" });
    return true;
  }

  function refreshExerciseSelects() {
    document.querySelectorAll(".exercise-select").forEach(function (select) {
      var current = select.value;
      select.innerHTML = exerciseOptionsHtml(current);
      select.value = current;
    });
  }

  function quickPreviewHtml(result) {
    if (!result.entries.length && !result.errors.length) return "";
    var items = result.entries.map(function (entry) {
      return "<li><strong>" + escapeHtml(entry.name) + "</strong>" +
        (entry.custom ? ' <span class="muted">(new custom exercise)</span>' : "") +
        ": " + entry.sets.map(function (set) {
          return escapeHtml(setChipLabel(set, entry.category === "run"));
        }).join(", ") + "</li>";
    }).concat(result.errors.map(function (error) {
      return '<li class="quick-error">⚠ ' + escapeHtml(error.line) +
        " — " + escapeHtml(error.reason) + "</li>";
    })).join("");
    return "<ul>" + items + "</ul>";
  }

  /* --- Quick Entry autocomplete --- */
  var quickSuggestItems = [];
  var quickSuggestIndex = 0;
  var quickSuggestDismissedFor = null;

  function hideQuickSuggestions() {
    quickSuggestItems = [];
    var box = $("quick-suggestions");
    if (box) { box.innerHTML = ""; box.classList.add("hidden"); }
    var input = $("quick-entry");
    if (input) {
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
    }
  }

  function renderQuickSuggestions() {
    var input = $("quick-entry");
    var box = $("quick-suggestions");
    if (!input || !box) return;
    var cursor = input.selectionStart == null
      ? input.value.length : input.selectionStart;
    var ctx = quickLineContext(input.value, cursor);
    var key = input.value + "|" + cursor;
    if (!ctx.inName || !ctx.query || quickSuggestDismissedFor === key) {
      hideQuickSuggestions();
      return;
    }
    /* A complete name with sets already typed needs no suggestions. */
    if (ctx.rest && matchExerciseName(ctx.query, state.custom_exercises) &&
        normaliseExerciseName(ctx.query) ===
          normaliseExerciseName(
            matchExerciseName(ctx.query, state.custom_exercises).name)) {
      hideQuickSuggestions();
      return;
    }
    quickSuggestItems = quickSuggestions(ctx.query, state.custom_exercises, 6);
    if (!quickSuggestItems.length) { hideQuickSuggestions(); return; }
    quickSuggestIndex = clamp(quickSuggestIndex, 0, quickSuggestItems.length - 1);
    box.innerHTML = quickSuggestItems.map(function (item, i) {
      return '<button type="button" role="option" id="quick-suggest-' + i +
        '" aria-selected="' + (i === quickSuggestIndex) +
        '" class="quick-suggest' + (i === quickSuggestIndex ? " active" : "") +
        '" data-index="' + i + '"><span>' + escapeHtml(item.name) +
        '</span><small>' + escapeHtml(categoryLabel(item.category)) +
        (item.custom ? " · custom" : "") + "</small></button>";
    }).join("");
    box.classList.remove("hidden");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-activedescendant",
      "quick-suggest-" + quickSuggestIndex);
  }

  function acceptQuickSuggestion(index) {
    var input = $("quick-entry");
    var item = quickSuggestItems[index == null ? quickSuggestIndex : index];
    if (!input || !item) return false;
    var cursor = input.selectionStart == null
      ? input.value.length : input.selectionStart;
    var applied = applyQuickSuggestion(input.value, cursor, item.name);
    input.value = applied.text;
    quickSuggestDismissedFor = null;
    hideQuickSuggestions();
    input.focus();
    try { input.setSelectionRange(applied.cursor, applied.cursor); } catch (e) {}
    renderQuickPreview();
    return true;
  }

  function renderQuickPreview() {
    var box = $("quick-entry");
    if (!box) return null;
    var result = parseQuickEntry(box.value, state.custom_exercises);
    /* The line being typed, if it is only a partial exercise name,
     * shows suggestions instead of a "no sets found" warning. */
    var cursor = box.selectionStart == null
      ? box.value.length : box.selectionStart;
    var ctx = quickLineContext(box.value, cursor);
    if (ctx.nameOnly && isPartialQuickName(ctx.line, state.custom_exercises)) {
      var suppressed = false;
      result = { entries: result.entries,
        errors: result.errors.filter(function (error) {
          if (!suppressed && error.line === ctx.line.trim()) {
            suppressed = true;
            return false;
          }
          return true;
        }) };
    }
    $("quick-preview").innerHTML = quickPreviewHtml(result);
    $("quick-add").disabled = !result.entries.length;
    renderQuickSuggestions();
    return result;
  }

  function addQuickEntry() {
    var result = renderQuickPreview();
    if (!result || !result.entries.length) return;
    var createdCustom = false;
    result.entries.forEach(function (entry) {
      if (entry.custom) {
        createdCustom = ensureCustomExercise(entry.name, entry.category) ||
          createdCustom;
      }
    });
    if (createdCustom) {
      saveState();
      refreshExerciseSelects();
    }
    /* Replace the untouched blank default block instead of leaving
     * an empty Easy run above the real workout. */
    var blocks = document.querySelectorAll("#log-exercises .log-exercise");
    if (blocks.length === 1) {
      var onlySets = readBlockSets(blocks[0]).map(sanitiseSet)
        .filter(function (set) { return Object.keys(set).length > 0; });
      if (!onlySets.length && !$("log-title").value.trim()) {
        blocks[0].remove();
      }
    }
    result.entries.forEach(function (entry) {
      addExerciseBlock({ name: entry.name, sets: entry.sets });
    });
    /* Correct an untouched default category to what was actually
     * trained (e.g. a strength gym day while the form said Run).
     * An explicit category choice or a suggested-session prefill
     * is never overridden. */
    if (!pendingLogSessionKey && !logCategoryTouched) {
      var formExercises = [];
      document.querySelectorAll("#log-exercises .log-exercise")
        .forEach(function (block) {
          var name = block.querySelector(".exercise-select").value;
          var known = exerciseByName(state, name);
          if (known) formExercises.push({ category: known.category });
        });
      var effective = effectiveWorkoutCategory({
        category: $("log-category").value, exercises: formExercises
      });
      if (effective && effective !== $("log-category").value) {
        $("log-category").innerHTML = categoryOptionsHtml(effective);
      }
    }
    /* Parsed lines leave the box; unparsed lines stay for fixing. */
    $("quick-entry").value = result.errors.map(function (e) {
      return e.line;
    }).join("\n");
    hideQuickSuggestions();
    renderQuickPreview();
    refreshAutoTotals();
    toast("Added " + result.entries.length +
      (result.entries.length === 1 ? " exercise" : " exercises") +
      " — tap a set chip to adjust, then save.");
  }

  /* --- Custom exercise duplicate prevention ---
   * Typing a new custom name suggests existing library/custom
   * exercises (same ranking as Quick Entry) so an overlooked
   * exercise is reused instead of duplicated. Tapping a suggestion
   * adds that exercise to the workout; an exact/near duplicate
   * (case/punctuation/plural-insensitive) blocks creation, while a
   * genuine variation can still be added. */
  var customSuggestItems = [];
  var customSuggestIndex = -1;
  var customSuggestDismissedFor = null;

  function hideCustomSuggestions() {
    customSuggestItems = [];
    customSuggestIndex = -1;
    var box = $("custom-suggestions");
    if (box) { box.innerHTML = ""; box.classList.add("hidden"); }
    var input = $("custom-name");
    if (input) {
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
    }
  }

  function renderCustomSuggestions() {
    var input = $("custom-name");
    var box = $("custom-suggestions");
    var warn = $("custom-duplicate");
    var submit = $("custom-submit");
    if (!input || !box) return;
    var query = input.value.trim();
    var duplicate = duplicateExercise(query, state.custom_exercises);
    if (warn) {
      if (duplicate) {
        warn.textContent = "\u201c" + duplicate.name +
          "\u201d already exists in your library \u2014 use it below " +
          "instead of adding a duplicate.";
        warn.classList.remove("hidden");
      } else {
        warn.textContent = "";
        warn.classList.add("hidden");
      }
    }
    if (submit) submit.disabled = !!duplicate;
    if (!query || customSuggestDismissedFor === input.value) {
      hideCustomSuggestions();
      return;
    }
    customSuggestItems = quickSuggestions(query, state.custom_exercises, 6);
    if (!customSuggestItems.length) { hideCustomSuggestions(); return; }
    if (customSuggestIndex >= customSuggestItems.length) {
      customSuggestIndex = customSuggestItems.length - 1;
    }
    box.innerHTML =
      '<p class="custom-suggestions-title">Already in your library?</p>' +
      '<div class="custom-suggestions-list" role="listbox" ' +
      'aria-label="Existing exercise suggestions">' +
      customSuggestItems.map(function (item, i) {
        return '<button type="button" role="option" id="custom-suggest-' + i +
          '" aria-selected="' + (i === customSuggestIndex) +
          '" class="quick-suggest' +
          (i === customSuggestIndex ? " active" : "") +
          '" data-index="' + i + '"><span>' + escapeHtml(item.name) +
          '</span><small>' + escapeHtml(categoryLabel(item.category)) +
          (item.custom ? " \u00b7 custom" : "") + "</small></button>";
      }).join("") + "</div>" +
      '<p class="muted custom-suggestions-hint">Tap one to add it to ' +
      "this workout instead of creating a duplicate.</p>";
    box.classList.remove("hidden");
    input.setAttribute("aria-expanded", "true");
    if (customSuggestIndex >= 0) {
      input.setAttribute("aria-activedescendant",
        "custom-suggest-" + customSuggestIndex);
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function useExistingExercise(index) {
    var item = customSuggestItems[index == null ? customSuggestIndex : index];
    if (!item) return false;
    /* Replace the untouched blank default block, like Quick Entry. */
    var blocks = document.querySelectorAll("#log-exercises .log-exercise");
    if (blocks.length === 1) {
      var onlySets = readBlockSets(blocks[0]).map(sanitiseSet)
        .filter(function (set) { return Object.keys(set).length > 0; });
      if (!onlySets.length && !$("log-title").value.trim()) blocks[0].remove();
    }
    var block = addExerciseBlock({ name: item.name });
    var form = $("custom-form");
    if (form) form.reset();
    $("custom-category").innerHTML = categoryOptionsHtml("strength");
    customSuggestDismissedFor = null;
    hideCustomSuggestions();
    var warn = $("custom-duplicate");
    if (warn) { warn.textContent = ""; warn.classList.add("hidden"); }
    var submit = $("custom-submit");
    if (submit) submit.disabled = false;
    refreshAutoTotals();
    toast("Added " + item.name + " from your library to this workout.");
    if (block && block.scrollIntoView) {
      var reduced = window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      block.scrollIntoView({ behavior: reduced ? "auto" : "smooth",
        block: "center" });
    }
    return true;
  }

  function lastWorkout() {
    var best = null;
    (state.workouts || []).forEach(function (w) {
      if (!best || w.date >= best.date) best = w;
    });
    return best;
  }

  function updateRepeatButton() {
    var btn = $("repeat-last");
    if (!btn) return;
    var last = lastWorkout();
    btn.disabled = !last;
    btn.textContent = last
      ? "Repeat last workout (" + last.title + ")"
      : "Repeat last workout";
  }

  /* Clone the most recent workout into the form for today: same
   * exercises and sets, editable chips, fresh date. Overall
   * duration/distance stay blank so run entries derive them. */
  function repeatLastWorkout() {
    var last = lastWorkout();
    if (!last) return;
    pendingLogSessionKey = null;
    pendingLogSessionIndex = 0;
    logCategoryTouched = false;
    var createdCustom = false;
    (last.exercises || []).forEach(function (ex) {
      createdCustom = ensureCustomExercise(
        ex.exercise_name, ex.category || "strength") || createdCustom;
    });
    if (createdCustom) saveState();
    $("log-date").value = todayIso;
    $("log-title").value = last.title || "";
    $("log-category").innerHTML = categoryOptionsHtml(last.category || "strength");
    $("log-duration").value = "";
    $("log-distance").value = "";
    $("log-duration").setAttribute("data-auto", "1");
    $("log-distance").setAttribute("data-auto", "1");
    $("log-soreness").value = "0";
    var felt = document.querySelector('input[name="felt"][value="just_right"]');
    if (felt) felt.checked = true;
    $("log-exercises").innerHTML = "";
    if (last.exercises && last.exercises.length) {
      last.exercises.forEach(function (ex) {
        addExerciseBlock({
          name: ex.exercise_name,
          sets: (ex.sets || []).map(function (set) {
            return Object.assign({}, set);
          })
        });
      });
    } else {
      setExercisesExpanded(false);
    }
    refreshAutoTotals();
    toast("Cloned “" + last.title + "” — edit what changed, then save.");
  }

  function gatherLogForm() {
    var exercises = [];
    document.querySelectorAll("#log-exercises .log-exercise").forEach(function (block) {
      var name = block.querySelector(".exercise-select").value;
      var known = exerciseByName(state, name);
      var sets = readBlockSets(block)
        .map(sanitiseSet)
        .filter(function (set) { return Object.keys(set).length > 0; });
      if (name && sets.length) {
        exercises.push({
          exercise_name: name,
          category: known ? known.category : $("log-category").value,
          sets: sets
        });
      }
    });
    var feltEl = document.querySelector('input[name="felt"]:checked');
    /* Untouched default category follows the exercises actually
     * logged; an explicit pick or suggested prefill wins. A title
     * that is just the old default ("Run session") follows too. */
    var selectedCategory = $("log-category").value;
    var finalCategory = (!pendingLogSessionKey && !logCategoryTouched)
      ? effectiveWorkoutCategory({
          category: selectedCategory, exercises: exercises
        })
      : selectedCategory;
    var typedTitle = $("log-title").value.trim();
    if (finalCategory !== selectedCategory &&
        typedTitle === categoryLabel(selectedCategory) + " session") {
      typedTitle = "";
    }
    var workout = {
      id: "w" + Date.now() + "-" + Math.floor(Math.random() * 100000),
      date: $("log-date").value || todayIso,
      title: typedTitle || categoryLabel(finalCategory) + " session",
      category: finalCategory,
      felt: feltEl ? feltEl.value : "just_right",
      soreness: Number($("log-soreness").value),
      distance_km: cleanSetNumber($("log-distance").value, 500, 2),
      duration_min: cleanSetNumber($("log-duration").value, 1440, 1),
      exercises: exercises
    };
    /* Blank overall fields inherit the run minutes/kilometres; typed
     * overall values win and are never added to (no double counting). */
    deriveWorkoutTotals(workout);
    if (pendingLogSessionKey) workout.session_key = pendingLogSessionKey;
    workout.session_index = pendingLogSessionIndex;
    workout.xp_awarded = xpForWorkout(workout);
    return workout;
  }

  function setSummary(set) {
    /* Run set: "32 min · 4.6 km · 6:57/km" (pace only when both known). */
    if (set.duration_min != null || set.distance_km != null) {
      var runParts = [];
      if (set.duration_min != null) runParts.push(set.duration_min + " min");
      if (set.distance_km != null) runParts.push(set.distance_km + " km");
      var pace = formatPace(set.duration_min, set.distance_km);
      if (pace) runParts.push(pace);
      return runParts.join(" · ");
    }
    var parts = [];
    if (set.failure) {
      /* "7.5 kg × F" — taken to failure, reps unknown. */
      if (set.weight_kg != null) parts.push(set.weight_kg + " kg");
      if (set.reps != null) parts.push(set.reps + " reps");
      parts.push("F");
    } else {
      if (set.reps != null) parts.push(set.reps + " reps");
      if (set.weight_kg != null) parts.push(set.weight_kg + " kg");
      if (set.duration_sec != null) {
        parts.push(set.duration_sec >= 120
          ? Math.round(set.duration_sec / 60) + " min"
          : set.duration_sec + "s");
      } else if (set.hold) {
        parts.push("hold");
      }
    }
    var summary = parts.join(" × ") || "—";
    if (set.each_side && set.weight_kg != null) summary += " each side";
    return summary;
  }

  /* Compact chip label for one set in the Log form:
   * "15 × 10kg" · "7.5kg × F" · "30min · 4.6km" · "40s" · "10kg".
   * Empty sets invite a tap. */
  function setChipLabel(set, isRun) {
    set = set || {};
    if (isRun) {
      var runParts = [];
      var minutes = set.duration_min != null ? set.duration_min
        : (set.duration_sec != null ? round1(set.duration_sec / 60) : null);
      if (minutes != null) runParts.push(minutes + "min");
      if (set.distance_km != null) runParts.push(set.distance_km + "km");
      return runParts.length ? runParts.join(" · ") : "Tap to add run";
    }
    if (set.failure) {
      return (set.weight_kg != null ? set.weight_kg + "kg × F" : "To failure") +
        (set.each_side ? " /side" : "");
    }
    var parts = [];
    if (set.reps != null) parts.push(String(set.reps));
    if (set.weight_kg != null) {
      parts.push(set.weight_kg + "kg" + (set.each_side ? "/side" : ""));
    }
    if (set.duration_sec != null) parts.push(set.duration_sec + "s");
    else if (set.hold) parts.push("hold");
    return parts.length ? parts.join(" × ") : "Tap to add set";
  }

  function renderHistory() {
    updateRepeatButton();
    var breakdown = xpBreakdown(state);
    var sorted = state.workouts.map(function (w, index) {
      return { workout: w, award: breakdown.awards[index] };
    }).sort(function (a, b) {
      return a.workout.date < b.workout.date ? 1 : -1;
    });
    if (!sorted.length) {
      $("history-list").innerHTML =
        '<div class="empty">No workouts yet — your first log earns XP.</div>';
      return;
    }
    $("history-list").innerHTML = sorted.map(function (entry) {
      var w = entry.workout;
      var award = entry.award || { xp: baseXpForWorkout(w), extra: false, capped: false };
      var meta = [formatDate(w.date),
        categoryLabel(effectiveWorkoutCategory(w)), feltLabel(w.felt)];
      if (w.duration_min) meta.push(w.duration_min + " min");
      if (w.distance_km) meta.push(w.distance_km + " km");
      meta.push("+" + award.xp + " XP" + (award.extra
        ? " · extra session (25% XP" +
          (award.capped ? ", daily extra cap reached" : "") + ")"
        : " · suggested session" +
          (award.sessionIndex != null
            ? " " + award.sessionIndex : "")));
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
      return '<div class="empty">No BMI yet — add height, log a weigh-in.</div>';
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
      '" fill="var(--success-soft)"></rect>' +
      '<text x="' + (width - pad.right - 4) + '" y="' + (y(24.9) + 14) +
      '" text-anchor="end" font-size="11" fill="var(--success)">healthy range 18.5–24.9</text>';
    var grid = [minY + 1, 18.5, 24.9, maxY - 1].map(function (value) {
      return '<line x1="' + pad.left + '" x2="' + (width - pad.right) + '" y1="' + y(value) +
        '" y2="' + y(value) + '" stroke="var(--line)"></line>' +
        '<text x="' + (pad.left - 6) + '" y="' + (y(value) + 4) +
        '" text-anchor="end" font-size="11" fill="var(--ink-soft)">' + round1(value) + "</text>";
    }).join("");
    var line = points.length > 1
      ? '<polyline fill="none" stroke="#f2622e" stroke-width="3" stroke-linejoin="round" points="' +
        points.map(function (p, i) { return x(i) + "," + y(p.bmi); }).join(" ") + '"></polyline>'
      : "";
    var dots = points.map(function (p, i) {
      return '<circle cx="' + x(i) + '" cy="' + y(p.bmi) + '" r="5" fill="var(--pulse-deep)">' +
        "<title>" + escapeHtml(formatDate(p.date)) + ": BMI " + p.bmi +
        " (" + p.weight_kg + " kg)</title></circle>";
    }).join("");
    var labels = '<text x="' + x(0) + '" y="' + (height - 10) +
      '" text-anchor="middle" font-size="11" fill="var(--ink-soft)">' + escapeHtml(formatDate(points[0].date)) + "</text>";
    if (points.length > 1) {
      labels += '<text x="' + x(points.length - 1) + '" y="' + (height - 10) +
        '" text-anchor="middle" font-size="11" fill="var(--ink-soft)">' +
        escapeHtml(formatDate(points[points.length - 1].date)) + "</text>";
    }
    var latest = points[points.length - 1];
    return '<p class="muted">Latest BMI <strong>' + latest.bmi + "</strong> (" +
      latest.weight_kg + " kg, " + escapeHtml(formatDate(latest.date)) + ").</p>" +
      '<svg class="chart" viewBox="0 0 ' + width + " " + height +
      '" role="img" aria-label="BMI graph over time with healthy range band">' +
      band + grid + line + dots + labels + "</svg>";
  }

  var DISTANCE_RANGE_KEY = "ironpulse.distanceRange";
  var distanceRange = "weekly";
  try {
    var savedRange = global.localStorage.getItem(DISTANCE_RANGE_KEY);
    if (savedRange) distanceRange = distanceRangeById(savedRange).id;
  } catch (err) { /* private mode: keep the default */ }

  function renderDistanceChart() {
    var series = distanceSeries(state, todayIso, distanceRange);
    var range = series.range;
    var m = series.metrics;
    var unit = range.bucket === "week" ? "week" : "month";

    document.querySelectorAll("[data-distance-range]").forEach(function (btn) {
      var active = btn.getAttribute("data-distance-range") === range.id;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    var tiles = [
      { value: m.totalKm + " km", label: "Total" },
      { value: m.avgPerBucket + " km", label: "Avg / " + unit },
      { value: m.bestKm + " km", label: "Best " + unit + " · " + m.bestLabel },
      { value: String(m.runs), label: m.runs === 1 ? "Run" : "Runs" },
      { value: m.longestKm > 0 ? m.longestKm + " km" : "—",
        label: "Longest run" + (m.longestDate ? " · " + dayMonthLabel(m.longestDate) : "") },
      { value: m.avgPace || "—", label: "Avg pace" }
    ];
    $("distance-metrics").innerHTML = tiles.map(function (tile) {
      return '<div class="dist-metric"><strong>' + escapeHtml(tile.value) +
        "</strong><span>" + escapeHtml(tile.label) + "</span></div>";
    }).join("");

    if (m.totalKm <= 0) {
      $("distance-chart").innerHTML =
        '<div class="empty">No distance in this range yet.</div>';
      return;
    }

    var maxKm = Math.max.apply(null,
      series.buckets.map(function (b) { return b.km; }).concat([1]));
    var labelStep = range.id === "6m" ? 4 : range.id === "1y" ? 2 : 1;
    var showValues = series.buckets.length <= 8;
    var cols = series.buckets.map(function (b, idx) {
      var isLast = idx === series.buckets.length - 1;
      var showLabel = idx % labelStep === 0 || isLast;
      var showValue = b.km > 0 &&
        (showValues || b.current || b.km === m.bestKm);
      var tip = b.label + ": " + b.km + " km" +
        (b.runs ? " · " + b.runs + (b.runs === 1 ? " run" : " runs") : "") +
        (b.current ? " (current " + unit + ")" : "");
      return '<div class="dist-col' + (b.current ? " current" : "") +
        '" title="' + escapeHtml(tip) + '">' +
        '<span class="dist-value">' + (showValue ? b.km : "") + "</span>" +
        '<div class="dist-bar-wrap"><div class="dist-bar" style="height:' +
        Math.max(b.km > 0 ? 4 : 0, Math.round(b.km / maxKm * 100)) +
        '%"></div></div>' +
        '<span class="dist-label">' +
        (showLabel ? escapeHtml(b.shortLabel) : "") + "</span></div>";
    }).join("");
    var srList = series.buckets.map(function (b) {
      return "<li>" + escapeHtml(b.label) + ": " + b.km + " km</li>";
    }).join("");
    $("distance-chart").innerHTML =
      '<div class="dist-chart" role="img" aria-label="' +
      escapeHtml("Distance per " + unit + ", " + range.label +
        " view. Total " + m.totalKm + " km, best " + unit + " " +
        m.bestKm + " km.") + '">' + cols + "</div>" +
      '<ul class="visually-hidden">' + srList + "</ul>" +
      '<p class="muted dist-note">Orange = current ' + unit + ".</p>";
  }

  /* ---------- benchmarks card (Stats) ---------- */

  function benchmarkTilesHtml(cmp) {
    var latest = cmp.latest;
    var tiles = [
      { value: latest.runKm != null ? latest.runKm + " km" : "—",
        label: "12-min run" + (cmp.runDeltaKm != null
          ? " · " + signed(cmp.runDeltaKm, " km") +
            " (" + signed(cmp.runPct, "%") + ")" : "") },
      { value: latest.calfMin != null ? latest.calfMin + " reps" : "—",
        label: "Calf raise weaker side" +
          (latest.calfLeft != null && latest.calfRight != null
            ? " · L" + latest.calfLeft + "/R" + latest.calfRight : "") +
          (cmp.calfDelta != null
            ? " · " + signed(cmp.calfDelta) : "") },
      { value: latest.wallSec != null ? latest.wallSec + "s" : "—",
        label: "Wall sit" + (cmp.wallDeltaSec != null
          ? " · " + signed(cmp.wallDeltaSec, "s") : "") }
    ];
    return '<div class="dist-metrics benchmark-metrics">' + tiles.map(
      function (tile) {
        return '<div class="dist-metric"><strong>' +
          escapeHtml(tile.value) + "</strong><span>" +
          escapeHtml(tile.label) + "</span></div>";
      }).join("") + "</div>";
  }

  function renderBenchmarks() {
    var el = $("benchmark-chart");
    if (!el) return;
    /* Include a test logged today: bound is tomorrow. */
    var cmp = benchmarkComparison(state, addDays(todayIso, 1));
    var next = nextTestSession(state);
    var nextHtml = next
      ? '<p class="muted">Next Test Day: <strong>Session ' +
        next.sessionIndex + "</strong> — " +
        (next.isNext
          ? "your next session."
          : "after " + (next.sessionsAway - 1) + " more session" +
            (next.sessionsAway - 1 === 1 ? "" : "s") + ".") + "</p>"
      : "";
    var summaryEl = $("benchmark-summary");
    if (summaryEl) {
      summaryEl.textContent = cmp
        ? [cmp.latest.runKm != null ? cmp.latest.runKm + " km" : null,
           cmp.latest.calfMin != null ? "calf " + cmp.latest.calfMin : null,
           cmp.latest.wallSec != null ? "wall " + cmp.latest.wallSec + "s" : null]
          .filter(Boolean).join(" · ")
        : (next ? "Next: Session " + next.sessionIndex : "No test yet");
    }
    if (!cmp) {
      el.innerHTML = '<div class="empty">No Test Day yet — baseline ' +
        "sets your tuning numbers.</div>" + nextHtml;
      return;
    }
    var adj = benchmarkAdjustment(state, addDays(todayIso, 1), todayIso);
    var history = cmp.tests.slice(-6).reverse().map(function (b) {
      var bits = [];
      if (b.runKm != null) bits.push(b.runKm + " km");
      if (b.calfMin != null) bits.push("calf " + b.calfMin);
      if (b.wallSec != null) bits.push("wall " + b.wallSec + "s");
      return '<div class="benchmark-row"><span>' +
        escapeHtml(formatDate(b.date)) + '</span><strong>' +
        escapeHtml(bits.join(" · ")) + "</strong></div>";
    }).join("");
    el.innerHTML =
      '<p class="muted">Latest test · ' +
        escapeHtml(formatDate(cmp.latest.date)) +
        (cmp.previous
          ? " · change vs " + escapeHtml(formatDate(cmp.previous.date))
          : " · baseline") + "</p>" +
      benchmarkTilesHtml(cmp) +
      (adj && adj.note
        ? noteHtml("benchmark", adj.shortNote, adj.note,
            "stats-benchmark-detail")
        : "") +
      '<div class="benchmark-history">' + history + "</div>" +
      nextHtml;
  }

  /* ---------- personal records (Stats) ----------
   *
   * Derived from the logs on every render — nothing stored, no new
   * state keys, Firestore rules untouched. Ties keep the earliest
   * date the record was achieved. Fastest pace only counts run
   * sets of at least 1 km so a 200 m dash cannot claim it.
   */
  function personalRecords(state) {
    var workouts = ((state && state.workouts) || []).slice()
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var records = [];
    function consider(id, label, value, display, date, detail) {
      if (value == null || !isFinite(value) || value <= 0) return;
      var existing = null;
      records.forEach(function (r) { if (r.id === id) existing = r; });
      if (!existing) {
        records.push({ id: id, label: label, value: value,
          display: display, date: date, detail: detail || "" });
      } else if (value > existing.value) {
        existing.value = value;
        existing.display = display;
        existing.date = date;
        existing.detail = detail || "";
      }
      /* Equal value: earliest date stands. */
    }

    var weekKm = {};
    var heaviest = {}; /* exercise name -> {kg, date} */
    var bestPace = null; /* {secPerKm, date, exercise, km} */

    workouts.forEach(function (w) {
      consider("longest-run", "Longest run", Number(w.distance_km) || 0,
        (Number(w.distance_km) || 0) + " km", w.date, w.title);
      consider("longest-workout", "Longest workout",
        Number(w.duration_min) || 0,
        (Number(w.duration_min) || 0) + " min", w.date, w.title);
      if (Number(w.distance_km) > 0) {
        var monday = mondayOf(w.date);
        weekKm[monday] = (weekKm[monday] || 0) + Number(w.distance_km);
      }
      (w.exercises || []).forEach(function (ex) {
        var name = ex.exercise_name || ex.name || "";
        (ex.sets || []).forEach(function (set) {
          if (Number(set.weight_kg) > 0 &&
              (!heaviest[name] ||
               Number(set.weight_kg) > heaviest[name].kg)) {
            heaviest[name] = { kg: Number(set.weight_kg), date: w.date };
          }
          if (name === "Single-leg calf raise" &&
              Number(set.reps) > 0) {
            consider("calf-reps", "Single-leg calf raise",
              Number(set.reps), Number(set.reps) + " reps", w.date,
              "one side, controlled");
          }
          if (name === "Wall sit" && Number(set.duration_sec) > 0) {
            consider("wall-sit", "Longest wall sit",
              Number(set.duration_sec),
              Number(set.duration_sec) + "s", w.date, "");
          }
          if (Number(set.reps) > 0 && !(Number(set.weight_kg) > 0) &&
              name !== "Single-leg calf raise") {
            consider("bodyweight-reps", "Most bodyweight reps",
              Number(set.reps), Number(set.reps) + " reps", w.date, name);
          }
          var km = Number(set.distance_km) || 0;
          var mins = Number(set.duration_min) > 0
            ? Number(set.duration_min)
            : (Number(set.duration_sec) > 0
              ? Number(set.duration_sec) / 60 : 0);
          if (km >= 1 && mins > 0 &&
              isDistanceRun(exerciseByName(state, name) ||
                { name: name, category: ex.category })) {
            var pace = mins * 60 / km;
            if (!bestPace || pace < bestPace.secPerKm) {
              bestPace = { secPerKm: pace, date: w.date,
                exercise: name, km: km };
            }
          }
        });
      });
    });

    if (bestPace) {
      var paceSec = Math.round(bestPace.secPerKm);
      records.push({ id: "fastest-pace", label: "Fastest average pace",
        value: Math.round(10000 / bestPace.secPerKm) / 10,
        display: Math.floor(paceSec / 60) + ":" + pad2(paceSec % 60) +
          "/km",
        date: bestPace.date,
        detail: bestPace.exercise + " · " + bestPace.km +
          " km (sets ≥ 1 km)" });
    }

    var tests = benchmarkTests(state, null);
    tests.forEach(function (b) {
      consider("best-test", "Best 12-minute test", b.runKm || 0,
        (b.runKm || 0) + " km", b.date, "Test Day benchmark");
    });

    Object.keys(weekKm).sort().forEach(function (monday) {
      var km = Math.round(weekKm[monday] * 100) / 100;
      consider("best-week", "Most distance in a week", km,
        km + " km", monday, "week of " + formatDate(monday));
    });

    /* Biggest XP day: derived awards (suggested full, extras
     * capped), summed per date. */
    var breakdown = xpBreakdown(state);
    var xpByDate = {};
    workouts.forEach(function (w) {
      var idx = (state.workouts || []).indexOf(w);
      var award = breakdown.awards[idx];
      if (award) xpByDate[w.date] = (xpByDate[w.date] || 0) + award.xp;
    });
    Object.keys(xpByDate).sort().forEach(function (date) {
      consider("best-xp-day", "Biggest XP day", xpByDate[date],
        xpByDate[date] + " XP", date, "");
    });

    var strength = Object.keys(heaviest).map(function (name) {
      return { exercise: name, kg: heaviest[name].kg,
        date: heaviest[name].date };
    }).sort(function (a, b) { return b.kg - a.kg; });

    var order = ["longest-run", "fastest-pace", "best-test",
      "best-week", "calf-reps", "wall-sit", "bodyweight-reps",
      "longest-workout", "best-xp-day"];
    records.sort(function (a, b) {
      return order.indexOf(a.id) - order.indexOf(b.id);
    });
    return { records: records, strength: strength };
  }

  function renderPersonalRecords() {
    var el = $("pr-chart");
    if (!el) return;
    var pr = personalRecords(state);
    var prSummary = $("pr-summary");
    if (prSummary) {
      var prCount = pr.records.length + pr.strength.length;
      prSummary.textContent = prCount
        ? prCount + (prCount === 1 ? " record" : " records")
        : "No records yet";
    }
    if (!pr.records.length && !pr.strength.length) {
      el.innerHTML = '<div class="empty">No records yet — log a session.</div>';
      return;
    }
    var tiles = pr.records.map(function (r) {
      return '<div class="dist-metric pr-tile"><strong>' +
        escapeHtml(r.display) + "</strong><span>" +
        escapeHtml(r.label) + "<br>" +
        escapeHtml(formatDate(r.date)) +
        (r.detail ? "<br>" + escapeHtml(r.detail) : "") +
        "</span></div>";
    }).join("");
    var strengthHtml = "";
    if (pr.strength.length) {
      var row = function (entry) {
        return '<div class="benchmark-row"><span>' +
          escapeHtml(entry.exercise) + '</span><strong>' +
          entry.kg + ' kg</strong><span class="muted">' +
          escapeHtml(formatDate(entry.date)) + "</span></div>";
      };
      strengthHtml = '<h4 class="pr-subhead">Heaviest weight</h4>' +
        '<div class="benchmark-history">' +
        pr.strength.slice(0, 5).map(row).join("") + "</div>";
      if (pr.strength.length > 5) {
        strengthHtml += "<details><summary>All " +
          pr.strength.length + " exercises</summary>" +
          '<div class="benchmark-history">' +
          pr.strength.slice(5).map(row).join("") +
          "</div></details>";
      }
    }
    el.innerHTML = '<div class="dist-metrics pr-grid">' + tiles +
      "</div>" + strengthHtml;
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

    renderDistanceChart();
    renderBenchmarks();
    renderPersonalRecords();

    var mix = trainingMix(state);
    var mixSummary = $("mix-summary");
    if (mixSummary) {
      mixSummary.textContent = mix.length
        ? mix[0].label + " · " + mix[0].sessions +
          (mix[0].sessions === 1 ? " session" : " sessions")
        : "No sessions yet";
    }
    if (!mix.length) {
      $("mix-chart").innerHTML = '<div class="empty">Log a session to see your mix.</div>';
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

  /* Classic IronPulse level ladder — one theme across the whole app
   * (2026-12-20): a standard card on the shared design tokens.
   * Locked rows are placeholders only — real titles and XP thresholds
   * of the blurred block never enter the DOM, so they cannot be read,
   * selected, or announced. */
  var lastVisibleThrough = null;

  function renderLevelLadder(level) {
    var reveal = levelReveal(level);
    var justUnlocked = lastVisibleThrough !== null &&
      reveal.visibleThrough > lastVisibleThrough;
    var previousVisibleThrough = lastVisibleThrough;
    lastVisibleThrough = reveal.visibleThrough;

    var rows = LEVELS.filter(function (entry) {
      return entry.level <= reveal.visibleThrough;
    }).map(function (entry) {
      var isCurrent = entry.level === level.level && !level.prestige;
      var cls = isCurrent ? " current"
        : entry.level < level.level || level.prestige ? " reached" : " upcoming";
      if (justUnlocked && entry.level > previousVisibleThrough) {
        cls += " just-unlocked";
      }
      var isAchieved = !isCurrent &&
        (entry.level < level.level || level.prestige > 0);
      var status = isCurrent ? "Current"
        : isAchieved ? "✓ Achieved"
        : entry.level === level.nextLevel ? "Next" : "Ahead";
      /* Current and achieved rows show the status alone; the XP
       * threshold only matters for levels still to come. */
      var xpHtml = isCurrent || isAchieved ? ""
        : '<span class="level-xp">' + entry.xp + " XP</span>";
      return '<div class="level-row' + cls + '">' +
        '<span class="level-row-main"><span class="level-row-no">Level ' +
        entry.level + '</span><span class="level-row-title">' +
        escapeHtml(entry.title) + '</span></span>' +
        '<span class="level-row-meta"><span class="level-status">' + status +
        "</span>" + xpHtml + "</span></div>";
    });

    if (level.prestige > 0) {
      var top = LEVELS[LEVELS.length - 1];
      rows.push('<div class="level-row current">' +
        '<span class="level-row-main"><span class="level-row-no">Level ' +
        top.level + '</span><span class="level-row-title">' +
        escapeHtml(level.title) + " (prestige)</span></span>" +
        '<span class="level-row-meta"><span class="level-status">Current</span>' +
        "</span></div>");
    }

    var lockedHtml = "";
    if (reveal.lockedFrom) {
      var placeholders = "";
      for (var n = reveal.lockedFrom; n <= reveal.lockedTo; n++) {
        placeholders += '<div class="level-row locked-row" aria-hidden="true">' +
          '<span class="level-row-main"><span class="level-row-no">Level ??</span>' +
          '<span class="level-row-title">????????????</span></span>' +
          '<span class="level-row-meta"><span class="level-status">Locked</span>' +
          '<span class="level-xp">???? XP</span></span></div>';
      }
      var rangeLabel = reveal.lockedFrom === reveal.lockedTo
        ? "Level " + reveal.lockedFrom
        : "Levels " + reveal.lockedFrom + " to " + reveal.lockedTo;
      lockedHtml =
        '<div class="level-locked-block">' +
        '<p class="visually-hidden">' + rangeLabel +
        " locked. Finish Level " + reveal.visibleThrough + " to unlock.</p>" +
        '<div class="level-locked-rows" aria-hidden="true">' + placeholders +
        "</div>" +
        '<div class="level-lock-overlay" aria-hidden="true">' +
        '<span class="level-lock-note">' +
        '<span class="level-lock-icon">🔒</span>' +
        '<span class="level-lock-title">Level not enough</span>' +
        '<span class="level-lock-sub">Finish Level ' + reveal.visibleThrough +
        " to unlock</span></span></div></div>";
    }

    $("level-list").innerHTML =
      '<div class="level-ladder-head" aria-hidden="true">' +
      '<span class="level-ladder-current">Level ' + level.level + " · " +
      escapeHtml(level.title) + "</span>" +
      '<span class="level-ladder-xp">' + escapeHtml(xpGainedLabel(level)) +
      "</span></div>" +
      '<div class="progress-track" aria-hidden="true">' +
      '<div class="progress-fill" style="width:' + level.percent +
      '%"></div></div>' +
      rows.join("") + lockedHtml;
  }

  function renderRewards() {
    var breakdown = xpBreakdown(state);
    var level = levelForXp(breakdown.totalXp);
    var badgeNames = breakdown.unlockedBadges.map(function (b) {
      return escapeHtml(b.name) + " +" + BADGE_XP;
    }).join(", ");
    var xpBody =
      '<div class="xp-row"><span>Session XP</span><span>' + breakdown.sessionXp + " XP</span></div>" +
      '<div class="xp-row"><span>Badge XP' +
      (breakdown.unlockedBadges.length
        ? " (" + badgeNames + ")" : " (none yet)") +
      "</span><span>" + breakdown.badgeXp + " XP</span></div>" +
      '<div class="xp-row xp-total"><span>Total</span><span>' +
      breakdown.totalXp + " XP gained</span></div>" +
      '<p class="muted">Suggested session: full XP. Extras: 25%, ' +
      "max +" + EXTRA_XP_DAILY_CAP + " XP/day. Rest days earn XP too.</p>";
    $("rewards-summary").innerHTML =
      '<article class="card"><h3>Level ' + level.level + " · " + escapeHtml(level.title) + "</h3>" +
      '<div class="session-meta"><span class="chip chip-xp">' +
      escapeHtml(xpGainedLabel(level)) + '</span><span class="chip">' +
      currentStreak(state, todayIso) + "-day streak</span></div>" +
      '<div class="progress-track"><div class="progress-fill" style="width:' +
      level.percent + '%"></div></div></article>' +
      '<article class="card xp-breakdown">' +
      disclosureHtml("xp-how", "How XP works · " + breakdown.totalXp +
        " XP gained", xpBody, disclosureOpen("xp-how")) +
      "</article>";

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

    renderLevelLadder(level);
  }

  function renderAll() {
    renderHero();
    renderToday();
    renderIdentity();
    renderWeek();
    renderHistory();
    renderStats();
    renderRewards();
    evaluateProfileFlow();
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
    /* One delegated handler for every disclosure / help / card
     * toggle, static or re-rendered. */
    document.addEventListener("click", function (event) {
      var btn = event.target.closest
        ? event.target.closest("[data-disclosure-btn]") : null;
      if (!btn) return;
      var panel = document.getElementById(
        btn.getAttribute("aria-controls"));
      if (!panel) return;
      var opening = panel.hidden;
      panel.hidden = !opening;
      btn.setAttribute("aria-expanded", String(opening));
      if (panel.id) openDisclosures[panel.id] = opening;
    });
    buildAvatarPicker();
    /* New athlete? Build-your-profile step before Today (the inline
     * hint already hid the shell pre-paint; this reconciles). */
    evaluateProfileFlow();
    var whisper = $("account-status-line");
    if (whisper) whisper.addEventListener("click", function () {
      openProfileSheet("account");
    });
    $("profile-skip-btn").addEventListener("click", skipProfileOnboarding);
    $("profile-edit-btn").addEventListener("click", openProfileSheet);
    $("profile-sheet-close").addEventListener("click", closeProfileSheet);
    $("profile-sheet-backdrop").addEventListener("click", function (event) {
      if (event.target === event.currentTarget) closeProfileSheet();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && profileSheetOpen) closeProfileSheet();
      trapProfileSheetTab(event);
    });
    $("custom-category").innerHTML = categoryOptionsHtml("strength");
    buildLogForm(null);
    renderAll();
    /* Welcome gate: an athlete with meaningful local data who has not
     * explicitly signed out is grandfathered straight inside — resolve
     * the gate now so the splash never waits on Firebase for them.
     * Everyone else is decided by the sync module once auth resolves. */
    try {
      var signedOutGate = false;
      try {
        signedOutGate =
          global.localStorage.getItem("ironpulse.signedOutGate") === "1";
      } catch (err) { /* storage unavailable */ }
      if (stateHasData(state) && !signedOutGate &&
          typeof global.__ironpulseGateResolve === "function") {
        global.__ironpulseGateResolve();
      }
    } catch (e) { /* sync module / splash fallback still decide */ }
    /* First render done: let the loading splash fade (it enforces its own
       minimum display and an independent fallback if this never runs). */
    try {
      if (typeof global.__ironpulseSplashReady === "function") {
        global.__ironpulseSplashReady();
      }
    } catch (e) { /* splash fallback timer still removes it */ }

    /* Date rollover while the app stays open (e.g. left open past
     * midnight): re-render so "today" — and the logged-session state —
     * move to the new day. Skipped while typing in the log form. */
    function refreshTodayIfRolledOver() {
      var nowIso = toISODate(new Date());
      if (nowIso === todayIso) return;
      todayIso = nowIso;
      var logView = $("view-log");
      if (logView && !logView.classList.contains("hidden")) return;
      renderAll();
    }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) refreshTodayIfRolledOver();
    });
    global.addEventListener("focus", refreshTodayIfRolledOver);
    global.setInterval(refreshTodayIfRolledOver, 60000);

    document.querySelectorAll(".nav-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchView(btn.getAttribute("data-view"));
      });
    });

    $("add-exercise").addEventListener("click", function () {
      var block = addExerciseBlock(null);
      var select = block.querySelector(".exercise-select");
      if (select) select.focus({ preventScroll: true });
      if (block.scrollIntoView) {
        var reduced = window.matchMedia &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        block.scrollIntoView({ behavior: reduced ? "auto" : "smooth",
          block: "center" });
      }
    });
    $("exercises-toggle").addEventListener("click", function () {
      setExercisesExpanded(!exercisesExpanded);
    });
    $("quick-entry").addEventListener("input", function () {
      quickSuggestIndex = 0;
      quickSuggestDismissedFor = null;
      renderQuickPreview();
    });
    $("quick-entry").addEventListener("click", renderQuickSuggestions);
    $("quick-entry").addEventListener("keydown", function (event) {
      if (!quickSuggestItems.length) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        quickSuggestIndex = (quickSuggestIndex +
          (event.key === "ArrowDown" ? 1 : -1) +
          quickSuggestItems.length) % quickSuggestItems.length;
        renderQuickSuggestions();
      } else if (event.key === "Enter" || event.key === "Tab") {
        if (acceptQuickSuggestion()) event.preventDefault();
      } else if (event.key === "Escape") {
        quickSuggestDismissedFor = $("quick-entry").value + "|" +
          $("quick-entry").selectionStart;
        hideQuickSuggestions();
      }
    });
    $("quick-entry").addEventListener("blur", function () {
      /* Delay so a tap on a suggestion lands first. */
      setTimeout(hideQuickSuggestions, 150);
    });
    $("quick-suggestions").addEventListener("mousedown", function (event) {
      var btn = event.target.closest(".quick-suggest");
      if (!btn) return;
      event.preventDefault();
      acceptQuickSuggestion(Number(btn.getAttribute("data-index")));
    });
    $("log-category").addEventListener("change", function () {
      logCategoryTouched = true;
    });
    $("quick-add").addEventListener("click", addQuickEntry);
    $("repeat-last").addEventListener("click", repeatLastWorkout);
    updateRepeatButton();

    /* Hand-editing an overall total stops it auto-following run entries. */
    ["log-duration", "log-distance"].forEach(function (id) {
      $(id).addEventListener("input", function (event) {
        event.target.removeAttribute("data-auto");
      });
    });

    $("profile-name").addEventListener("input", renderIdentity);

    $("profile-photo").addEventListener("change", function (event) {
      processPhotoFile(event.target.files[0]);
      event.target.value = "";
    });

    $("remove-photo-btn").addEventListener("click", function () {
      var profile = mergeProfileFields(state.profile, {});
      delete profile.avatar_photo;
      state.profile = profile;
      saveState();
      renderIdentity();
      toast("Photo removed — your animated avatar is back.");
    });

    $("profile-form").addEventListener("submit", function (event) {
      event.preventDefault();
      /* Merge, so saving the form never wipes avatar or photo. */
      state.profile = mergeProfileFields(state.profile, {
        name: cleanAthleteName($("profile-name").value),
        height_cm: numberOrNull($("profile-height").value),
        current_weekly_km: numberOrNull($("profile-weekly-km").value),
        goal: $("profile-goal").value.trim(),
        race_date: $("profile-race-date").value || null
      });
      nameSuggestion = ""; /* the saved form wins over any suggestion */
      /* plan_start is historical only; scheduling is completion-based. */
      /* Recompute BMI for past weigh-ins now height may be known. */
      if (state.profile.height_cm) {
        state.body_metrics.forEach(function (m) {
          m.bmi = computeBmi(m.weight_kg, state.profile.height_cm);
        });
      }
      var wasOnboarding = profileOnboardingActive;
      var wasSheet = profileSheetOpen;
      saveState();
      renderAll();
      if (wasOnboarding) {
        if (profileIsEmpty(state.profile)) {
          toast("Add at least your name, height, weekly km, or goal — " +
            "or skip for now and add it later with the pencil.");
          return;
        }
        setProfileSetupDismissed(false);
        finishProfileOnboarding(
          "Profile saved — sessions now scale to you. Welcome aboard.");
      } else if (wasSheet) {
        /* Editing via the pencil is a deliberate choice; do not bounce
         * them into onboarding if they cleared fields. */
        setProfileSetupDismissed(true);
        closeProfileSheet();
        toast("Profile saved — sessions now scale to you.");
      } else {
        toast("Profile saved — sessions now scale to you.");
      }
    });

    $("log-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var workout = gatherLogForm();
      if (!workout.exercises.length && !workout.duration_min && !workout.distance_km) {
        toast("Add at least one exercise set, a duration, or a distance first.");
        return;
      }
      var badgeIdsBefore = badges(state).filter(function (b) { return b.unlocked; })
        .map(function (b) { return b.id; });
      state.workouts.push(workout);
      saveState();
      var newBadges = badges(state).filter(function (b) {
        return b.unlocked && badgeIdsBefore.indexOf(b.id) === -1;
      });
      var award = xpBreakdown(state).awards[state.workouts.length - 1];
      buildLogForm(null);
      renderAll();
      var message = "Logged: +" + award.xp + " XP" + (award.extra
        ? " (extra workout — only completing your suggested session " +
          "earns full XP; extras earn 25%, capped at +" +
          EXTRA_XP_DAILY_CAP + " XP/day, and do not advance your plan)"
        : " (Session " + award.sessionIndex +
          " complete — full XP. Session " +
          (award.sessionIndex + 1) + " is next whenever you are ready)") + ".";
      newBadges.forEach(function (badge) {
        message += " New badge unlocked: " + badge.name +
          " (+" + BADGE_XP + " XP) — see Rewards.";
      });
      if (workout.soreness >= 3 ||
          (workout.felt === "hard" && workout.soreness >= 2)) {
        message += " Your next session is adapted to recovery — check Next sessions.";
      } else if (workout.felt === "hard" || workout.soreness === 2) {
        message += " Your next session is trimmed by about 25% — check Next sessions.";
      } else if (workout.felt === "easy" && workout.soreness <= 1) {
        message += " Felt easy — your next session earns a small progression.";
      }
      toast(message);
      switchView("today");
    });

    $("custom-name").addEventListener("input", function () {
      customSuggestIndex = -1;
      customSuggestDismissedFor = null;
      renderCustomSuggestions();
    });
    $("custom-name").addEventListener("click", renderCustomSuggestions);
    $("custom-name").addEventListener("keydown", function (event) {
      if (!customSuggestItems.length) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        var dir = event.key === "ArrowDown" ? 1 : -1;
        customSuggestIndex = customSuggestIndex < 0
          ? (dir > 0 ? 0 : customSuggestItems.length - 1)
          : (customSuggestIndex + dir + customSuggestItems.length) %
            customSuggestItems.length;
        renderCustomSuggestions();
      } else if ((event.key === "Enter" || event.key === "Tab") &&
          customSuggestIndex >= 0) {
        /* Only an arrow-selected suggestion is accepted, so Enter on
         * a genuine variation still submits the custom form. */
        if (useExistingExercise()) event.preventDefault();
      } else if (event.key === "Escape") {
        customSuggestDismissedFor = $("custom-name").value;
        hideCustomSuggestions();
      }
    });
    $("custom-name").addEventListener("blur", function () {
      setTimeout(hideCustomSuggestions, 150);
    });
    $("custom-suggestions").addEventListener("mousedown", function (event) {
      var btn = event.target.closest(".quick-suggest");
      if (!btn) return;
      event.preventDefault();
      useExistingExercise(Number(btn.getAttribute("data-index")));
    });

    $("custom-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var name = $("custom-name").value.trim();
      if (!name) return;
      var duplicate = duplicateExercise(name, state.custom_exercises);
      if (duplicate) {
        renderCustomSuggestions();
        toast("\u201c" + duplicate.name +
          "\u201d already exists \u2014 tap it below to use it instead.");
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
      hideCustomSuggestions();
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

    document.querySelectorAll("[data-distance-range]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        distanceRange = distanceRangeById(
          btn.getAttribute("data-distance-range")).id;
        try {
          global.localStorage.setItem(DISTANCE_RANGE_KEY, distanceRange);
        } catch (err) { /* private mode: choice lasts this session */ }
        renderDistanceChart();
      });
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
    AVATARS: AVATARS,
    PHOTO_MAX_BYTES: PHOTO_MAX_BYTES,
    PHOTO_MAX_DIM: PHOTO_MAX_DIM,
    escapeHtml: escapeHtml,
    cleanAthleteName: cleanAthleteName,
    avatarById: avatarById,
    isValidAvatarId: isValidAvatarId,
    avatarSvg: avatarSvg,
    photoDataUrlBytes: photoDataUrlBytes,
    isValidAvatarPhoto: isValidAvatarPhoto,
    sanitiseProfile: sanitiseProfile,
    mergeProfileFields: mergeProfileFields,
    profileHasIdentity: profileHasIdentity,
    profileIsEmpty: profileIsEmpty,
    profileSummary: profileSummary,
    shouldShowProfileOnboarding: shouldShowProfileOnboarding,
    computeBmi: computeBmi,
    emptyState: emptyState,
    normaliseState: normaliseState,
    stateHasData: stateHasData,
    schedule: schedule,
    sessionForDate: sessionForDate,
    sessionForIndex: sessionForIndex,
    pendingSession: pendingSession,
    pendingSessionIndex: pendingSessionIndex,
    completedSessions: completedSessions,
    scheduledSessionInfo: scheduledSessionInfo,
    cleanSessionIndex: cleanSessionIndex,
    adaptationFor: adaptationFor,
    adaptationForPending: adaptationForPending,
    adaptSession: adaptSession,
    SUBSTITUTIONS: SUBSTITUTIONS,
    xpForWorkout: xpForWorkout,
    dominantExerciseCategory: dominantExerciseCategory,
    effectiveWorkoutCategory: effectiveWorkoutCategory,
    suggestedSessionForDate: suggestedSessionForDate,
    baseXpForWorkout: baseXpForWorkout,
    xpBreakdown: xpBreakdown,
    xpGainedLabel: xpGainedLabel,
    levelReveal: levelReveal,
    LEVEL_BLOCK_SIZE: LEVEL_BLOCK_SIZE,
    totalXp: totalXp,
    levelForXp: levelForXp,
    badges: badges,
    weeklyQuests: weeklyQuests,
    currentStreak: currentStreak,
    weeklyDistance: weeklyDistance,
    distanceSeries: distanceSeries,
    isTestWeek: isTestWeek,
    testDaySession: testDaySession,
    isTestWorkout: isTestWorkout,
    extractBenchmark: extractBenchmark,
    benchmarkTests: benchmarkTests,
    benchmarkComparison: benchmarkComparison,
    benchmarkAdjustment: benchmarkAdjustment,
    nextTestDate: nextTestDate,
    nextTestSession: nextTestSession,
    personalRecords: personalRecords,
    DISTANCE_RANGES: DISTANCE_RANGES,
    trainingMix: trainingMix,
    todayRings: todayRings,
    readinessRing: readinessRing,
    effortRing: effortRing,
    progressRing: progressRing,
    athleteStrip: athleteStrip,
    todayInsight: todayInsight,
    totalDistanceKm: totalDistanceKm,
    isDistanceRun: isDistanceRun,
    sanitiseSet: sanitiseSet,
    sanitiseWorkout: sanitiseWorkout,
    cleanSessionKey: cleanSessionKey,
    workoutMatchesSession: workoutMatchesSession,
    sessionLogged: sessionLogged,
    runTotals: runTotals,
    deriveWorkoutTotals: deriveWorkoutTotals,
    formatPace: formatPace,
    setSummary: setSummary,
    clampSetCount: clampSetCount,
    setsForCount: setsForCount,
    MAX_SETS: MAX_SETS,
    exerciseBlockHtml: exerciseBlockHtml,
    parseQuickEntry: parseQuickEntry,
    parseQuickSets: parseQuickSets,
    matchExerciseName: matchExerciseName,
    quickSuggestions: quickSuggestions,
    duplicateExercise: duplicateExercise,
    quickLineContext: quickLineContext,
    applyQuickSuggestion: applyQuickSuggestion,
    isPartialQuickName: isPartialQuickName,
    setChipLabel: setChipLabel,
    exercisesSummaryLabel: exercisesSummaryLabel,
    disclosureHtml: disclosureHtml,
    firstRunStepsHtml: firstRunStepsHtml,
    shouldShowFirstRun: shouldShowFirstRun,
    FIRST_RUN_KEY: FIRST_RUN_KEY,
    FIRST_RUN_STEPS: FIRST_RUN_STEPS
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
