/*
 * IronPulse pure logic: scheduling/progression, adaptation, XP and
 * levels, Quick Entry parsing/matching, benchmarks, personal
 * records, distance series, Today rings, profile/state sanitising
 * and the sync-size guard. No DOM, no storage, no network — every
 * function takes plain state in and returns plain data out, so the
 * whole module is unit-tested in Node (tests/, `npm test`).
 * Screens and wiring live in js/app.js, which consumes this module
 * as global.IronPulseLogic (browser) — load order in index.html:
 * library.js, logic.js, guides.js, app.js.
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

  function round2(value) {
    /* Round on the decimal digits, not the binary float: 72.455 is
     * stored as 72.454999... and toFixed would round it down. */
    var text = String(Number(value));
    var match = text.match(/^(-?)(\d+)(?:\.(\d+))?$/);
    if (!match) return Number(Number(value).toFixed(2));
    var sign = match[1] === "-" ? -1 : 1;
    var whole = Number(match[2]);
    var frac = (match[3] || "") + "000";
    var hundredths = Number(frac.slice(0, 2));
    if (Number(frac.charAt(2)) >= 5) hundredths += 1;
    if (hundredths === 100) { whole += 1; hundredths = 0; }
    return sign * (whole + hundredths / 100);
  }

  /* Body weight is recorded to at most two decimal places (72.45 kg).
   * Anything more precise — typed, imported or synced — rounds to the
   * nearest hundredth rather than being rejected or stored raw. */
  var BODY_WEIGHT_MIN_KG = 25;
  var BODY_WEIGHT_MAX_KG = 350;

  function cleanBodyWeight(value) {
    if (value == null || value === "") return null;
    var n = Number(value);
    if (!isFinite(n) || n <= 0 || n > 500) return null;
    return round2(n);
  }

  /* "72.45", "72.5", "72" — up to two decimals, no trailing zeros. */
  function formatBodyWeight(value) {
    var weight = cleanBodyWeight(value);
    if (weight == null) return "—";
    return String(weight);
  }

  function sanitiseBodyMetric(metric, heightCm, index) {
    if (!metric || typeof metric !== "object") return null;
    var weight = cleanBodyWeight(metric.weight_kg);
    var date = typeof metric.date === "string" ? metric.date : "";
    if (weight == null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    var bmi = computeBmi(weight, heightCm);
    if (bmi == null) {
      var storedBmi = Number(metric.bmi);
      bmi = isFinite(storedBmi) && storedBmi > 0 && storedBmi <= 100
        ? round1(storedBmi) : null;
    }
    return {
      id: metric.id != null && String(metric.id)
        ? String(metric.id) : "m-imported-" + (index || 0),
      date: date,
      weight_kg: weight,
      bmi: bmi
    };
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

  /* ---------------- health import (roadmap step 3) ----------------
   * Daily health summaries imported from Apple Health via an iOS
   * Shortcut (or any JSON/CSV export) — the PWA cannot read HealthKit
   * directly, so the athlete explicitly exports/shares a file or
   * pastes text and previews it before anything is applied.
   *
   * Storage: profile.health_days, nested inside the existing
   * top-level `profile` key, so the Firestore rules' top-level
   * allow-list (profile, plan_start, workouts, custom_exercises,
   * body_metrics, updated_at) is unchanged and NO rules republish is
   * needed. Records sync/export/import with the rest of the state.
   * One record per (date, source); re-importing merges field-wise,
   * so a Shortcut that only sends today's steps never wipes last
   * night's sleep. Capped at HEALTH_MAX_DAYS records (newest kept)
   * so years of daily imports stay well inside the 1 MiB sync doc.
   *
   * Canonical fields (all optional except date):
   *   steps, sleep_min, sleep_quality (0-100), weight_kg,
   *   body_fat_pct, resting_hr_bpm, hrv_ms, avg_hr_bpm, max_hr_bpm,
   *   vo2max, active_energy_kcal, distance_km, respiratory_rate,
   *   spo2_pct, bp_systolic, bp_diastolic, glucose_mg_dl, source.
   * The parser accepts many aliases and units (lb, miles, kJ,
   * mmol/L, sleep hours, "7h 32m", "120/80", fractions for % fields)
   * and validates every value against a sane range; a bad field is
   * reported and dropped, never silently stored. */
  var HEALTH_MAX_DAYS = 1200;
  var HEALTH_MAX_IMPORT_ROWS = 2000;
  var HEALTH_FIELDS = [
    { id: "steps", label: "Steps", unit: "", decimals: 0,
      min: 0, max: 200000 },
    { id: "sleep_min", label: "Sleep", unit: "h", decimals: 1,
      min: 1, max: 1440, displayHours: true },
    { id: "sleep_quality", label: "Sleep quality", unit: "%",
      decimals: 0, min: 0, max: 100 },
    { id: "weight_kg", label: "Weight", unit: "kg", decimals: 2,
      min: BODY_WEIGHT_MIN_KG, max: BODY_WEIGHT_MAX_KG },
    { id: "body_fat_pct", label: "Body fat", unit: "%", decimals: 1,
      min: 2, max: 70 },
    { id: "resting_hr_bpm", label: "Resting HR", unit: "bpm",
      decimals: 0, min: 25, max: 130 },
    { id: "hrv_ms", label: "HRV (SDNN)", unit: "ms", decimals: 0,
      min: 5, max: 300 },
    { id: "avg_hr_bpm", label: "Average HR", unit: "bpm",
      decimals: 0, min: 30, max: 220 },
    { id: "max_hr_bpm", label: "Max HR", unit: "bpm", decimals: 0,
      min: 50, max: 250 },
    { id: "vo2max", label: "VO2 max", unit: "ml/kg/min", decimals: 1,
      min: 10, max: 90 },
    { id: "active_energy_kcal", label: "Active energy", unit: "kcal",
      decimals: 0, min: 0, max: 10000 },
    { id: "distance_km", label: "Distance", unit: "km", decimals: 2,
      min: 0, max: 300 },
    { id: "respiratory_rate", label: "Respiratory rate", unit: "/min",
      decimals: 1, min: 4, max: 60 },
    { id: "spo2_pct", label: "SpO2", unit: "%", decimals: 0,
      min: 50, max: 100 },
    { id: "bp_systolic", label: "BP systolic", unit: "mmHg",
      decimals: 0, min: 60, max: 260 },
    { id: "bp_diastolic", label: "BP diastolic", unit: "mmHg",
      decimals: 0, min: 30, max: 180 },
    { id: "glucose_mg_dl", label: "Glucose", unit: "mg/dL",
      decimals: 0, min: 20, max: 600 }
  ];
  var HEALTH_FIELD_BY_ID = {};
  HEALTH_FIELDS.forEach(function (f) { HEALTH_FIELD_BY_ID[f.id] = f; });

  /* Alias -> {field, factor} after normalising the key (lowercase,
   * non-alphanumerics removed). factor converts to canonical units. */
  var HEALTH_ALIASES = {
    steps: ["steps", 1], stepcount: ["steps", 1],
    dailysteps: ["steps", 1], stepstoday: ["steps", 1],
    sleepmin: ["sleep_min", 1], sleepminutes: ["sleep_min", 1],
    sleepdurationmin: ["sleep_min", 1], asleepmin: ["sleep_min", 1],
    timeasleepmin: ["sleep_min", 1], sleepdurationminutes: ["sleep_min", 1],
    sleephours: ["sleep_min", 60], sleephrs: ["sleep_min", 60],
    sleepdurationhours: ["sleep_min", 60], asleephours: ["sleep_min", 60],
    sleep: ["sleep_min", "sleep"], sleepduration: ["sleep_min", "sleep"],
    timeasleep: ["sleep_min", "sleep"],
    sleepquality: ["sleep_quality", 1],
    sleepqualitypct: ["sleep_quality", 1],
    sleepscore: ["sleep_quality", 1],
    weightkg: ["weight_kg", 1], weight: ["weight_kg", "weight"],
    bodymass: ["weight_kg", "weight"], masskg: ["weight_kg", 1],
    bodyweightkg: ["weight_kg", 1],
    weightlb: ["weight_kg", 0.45359237],
    weightlbs: ["weight_kg", 0.45359237],
    weightpounds: ["weight_kg", 0.45359237],
    bodyfatpct: ["body_fat_pct", 1], bodyfat: ["body_fat_pct", 1],
    bodyfatpercentage: ["body_fat_pct", 1], fatpct: ["body_fat_pct", 1],
    restinghrbpm: ["resting_hr_bpm", 1], restinghr: ["resting_hr_bpm", 1],
    restingheartrate: ["resting_hr_bpm", 1], rhr: ["resting_hr_bpm", 1],
    hrvms: ["hrv_ms", 1], hrv: ["hrv_ms", 1],
    hrvsdnn: ["hrv_ms", 1], sdnn: ["hrv_ms", 1],
    avghrbpm: ["avg_hr_bpm", 1], avghr: ["avg_hr_bpm", 1],
    averageheartrate: ["avg_hr_bpm", 1], hravg: ["avg_hr_bpm", 1],
    heartrateavg: ["avg_hr_bpm", 1], heartrate: ["avg_hr_bpm", 1],
    hr: ["avg_hr_bpm", 1],
    maxhrbpm: ["max_hr_bpm", 1], maxhr: ["max_hr_bpm", 1],
    maxheartrate: ["max_hr_bpm", 1], hrmax: ["max_hr_bpm", 1],
    vo2max: ["vo2max", 1], cardiofitness: ["vo2max", 1],
    activeenergykcal: ["active_energy_kcal", 1],
    activeenergy: ["active_energy_kcal", 1],
    activecalories: ["active_energy_kcal", 1],
    activecalorieskcal: ["active_energy_kcal", 1],
    calorieskcal: ["active_energy_kcal", 1],
    energykcal: ["active_energy_kcal", 1],
    activeenergykj: ["active_energy_kcal", 1 / 4.184],
    distancekm: ["distance_km", 1], distance: ["distance_km", "distance"],
    walkingrunningdistancekm: ["distance_km", 1],
    walkingrunningdistance: ["distance_km", "distance"],
    distancemi: ["distance_km", 1.609344],
    distancemiles: ["distance_km", 1.609344],
    distancem: ["distance_km", 0.001],
    distancemeters: ["distance_km", 0.001],
    distancemetres: ["distance_km", 0.001],
    respiratoryrate: ["respiratory_rate", 1],
    respirationrate: ["respiratory_rate", 1],
    breathingrate: ["respiratory_rate", 1],
    spo2pct: ["spo2_pct", 1], spo2: ["spo2_pct", 1],
    oxygensaturation: ["spo2_pct", 1], bloodoxygen: ["spo2_pct", 1],
    bloodoxygenpct: ["spo2_pct", 1],
    bpsystolic: ["bp_systolic", 1], systolic: ["bp_systolic", 1],
    bloodpressuresystolic: ["bp_systolic", 1], sbp: ["bp_systolic", 1],
    bpdiastolic: ["bp_diastolic", 1], diastolic: ["bp_diastolic", 1],
    bloodpressurediastolic: ["bp_diastolic", 1], dbp: ["bp_diastolic", 1],
    glucosemgdl: ["glucose_mg_dl", 1], glucose: ["glucose_mg_dl", 1],
    bloodglucose: ["glucose_mg_dl", 1], bloodsugar: ["glucose_mg_dl", 1],
    glucosemmol: ["glucose_mg_dl", 18.01559],
    glucosemmoll: ["glucose_mg_dl", 18.01559],
    bloodglucosemmoll: ["glucose_mg_dl", 18.01559]
  };

  function healthKeyNorm(key) {
    return String(key == null ? "" : key).toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }

  function cleanHealthSource(value) {
    var text = String(value == null ? "" : value).trim()
      .replace(/\s+/g, " ").slice(0, 40);
    if (!text) return "import";
    var norm = healthKeyNorm(text);
    if (norm === "applehealth" || norm === "healthkit" ||
        norm === "iosshortcut" || norm === "shortcut") {
      return "apple-health";
    }
    return text;
  }

  /* Accept 2026-12-23, 2026/12/23, an ISO timestamp (date part), and
   * 23/12/2026 (day-first, as written in India). Reject impossible
   * calendar dates instead of letting Date roll them over. */
  function parseHealthDate(value) {
    if (value == null) return null;
    var text = String(value).trim();
    var m = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    var y, mo, d;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else {
      m = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
      if (!m) return null;
      d = +m[1]; mo = +m[2]; y = +m[3];
    }
    if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) {
      return null;
    }
    var date = new Date(y, mo - 1, d);
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 ||
        date.getDate() !== d) return null;
    return y + "-" + pad2(mo) + "-" + pad2(d);
  }

  /* Parse a raw value into a number, honouring unit suffixes in
   * strings ("72.5 kg", "160 lb", "3.1 mi", "450 kcal", "98%") and
   * the special sleep forms ("7h 32m", "7:32", bare hours <= 16). */
  function healthRawNumber(raw, mode) {
    if (typeof raw === "number") {
      if (!isFinite(raw)) return null;
      if (mode === "sleep") return raw <= 16 ? raw * 60 : raw;
      return raw;
    }
    if (typeof raw !== "string") return null;
    var text = raw.trim().replace(/,/g, "");
    if (!text) return null;
    if (mode === "sleep") {
      var hm = text.match(/^(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:utes?)?)?)?$/i);
      if (hm) return Number(hm[1]) * 60 + Number(hm[2] || 0);
      var colon = text.match(/^(\d{1,2}):(\d{2})$/);
      if (colon) return Number(colon[1]) * 60 + Number(colon[2]);
      var mins = text.match(/^(\d+(?:\.\d+)?)\s*m(?:in(?:utes?)?)?$/i);
      if (mins) return Number(mins[1]);
    }
    var m = text.match(/^(-?\d+(?:\.\d+)?)\s*([a-zA-Z%/]*)$/);
    if (!m) return null;
    var n = Number(m[1]);
    var unit = m[2].toLowerCase();
    if (mode === "sleep" && !unit) return n <= 16 ? n * 60 : n;
    if (mode === "weight") {
      if (unit === "lb" || unit === "lbs" || unit === "pounds") {
        return n * 0.45359237;
      }
      if (unit && unit !== "kg") return null;
      return n;
    }
    if (mode === "distance") {
      if (unit === "mi" || unit === "mile" || unit === "miles") {
        return n * 1.609344;
      }
      if (unit === "m" || unit === "meters" || unit === "metres") {
        return n * 0.001;
      }
      if (unit && unit !== "km") return null;
      return n;
    }
    return n;
  }

  function roundHealthValue(field, value) {
    if (field.id === "weight_kg") return round2(value);
    var factor = Math.pow(10, field.decimals);
    return Math.round(value * factor) / factor;
  }

  /* Validate one canonical value; returns the cleaned number or
   * null. Percent fields accept fractions (0.98 -> 98, 0.18 -> 18). */
  function cleanHealthValue(fieldId, value) {
    var field = HEALTH_FIELD_BY_ID[fieldId];
    if (!field || typeof value !== "number" || !isFinite(value)) {
      return null;
    }
    var n = value;
    if ((fieldId === "sleep_quality" || fieldId === "body_fat_pct" ||
         fieldId === "spo2_pct") && n > 0 && n <= 1) {
      n = n * 100;
    }
    if (n < field.min || n > field.max) return null;
    return roundHealthValue(field, n);
  }

  /* Normalise one raw record object. Returns {record} or pushes
   * human-readable problems into errors and returns null when the
   * row has no usable date or no usable metric at all. A single bad
   * field is dropped with an error; the rest of the row survives. */
  function normaliseHealthRecord(raw, rowLabel, errors, ignored,
      defaultSource, todayIso) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      errors.push(rowLabel + ": not an object — row skipped.");
      return null;
    }
    var record = {};
    var dateRaw = null, sourceRaw = null, bpRaw = null;
    Object.keys(raw).forEach(function (key) {
      var norm = healthKeyNorm(key);
      var value = raw[key];
      if (value == null || value === "") return;
      if (norm === "date" || norm === "day" || norm === "startdate" ||
          norm === "datetime" || norm === "timestamp") {
        if (dateRaw == null) dateRaw = value;
        return;
      }
      if (norm === "source" || norm === "sourcename" ||
          norm === "device") {
        if (sourceRaw == null) sourceRaw = value;
        return;
      }
      if (norm === "bloodpressure" || norm === "bp") {
        bpRaw = value;
        return;
      }
      var alias = HEALTH_ALIASES[norm];
      if (!alias) {
        if (ignored && ignored.indexOf(key) < 0 && ignored.length < 12) {
          ignored.push(key);
        }
        return;
      }
      var fieldId = alias[0], factor = alias[1];
      var parsed = healthRawNumber(value,
        typeof factor === "string" ? factor : null);
      if (parsed == null) {
        errors.push(rowLabel + ": " + key + " value " +
          JSON.stringify(String(value).slice(0, 30)) +
          " could not be read — field skipped.");
        return;
      }
      if (typeof factor === "number") parsed = parsed * factor;
      var cleaned = cleanHealthValue(fieldId, parsed);
      if (cleaned == null) {
        var field = HEALTH_FIELD_BY_ID[fieldId];
        var shown = fieldId === "sleep_min"
          ? (Math.round(parsed / 6) / 10) + " h (range up to 24 h)"
          : (Math.round(parsed * 100) / 100) +
            " is outside the sane range " + field.min + "–" +
            field.max + (field.unit ? " " + field.unit : "");
        errors.push(rowLabel + ": " + field.label + " " + shown +
          " — field skipped." +
          (fieldId === "glucose_mg_dl" && parsed < 20
            ? " Use glucose_mmol_l for mmol/L readings." : ""));
        return;
      }
      record[fieldId] = cleaned;
    });
    if (bpRaw != null) {
      var bp = String(bpRaw).match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
      if (bp) {
        var sys = cleanHealthValue("bp_systolic", Number(bp[1]));
        var dia = cleanHealthValue("bp_diastolic", Number(bp[2]));
        if (sys != null && record.bp_systolic == null) {
          record.bp_systolic = sys;
        }
        if (dia != null && record.bp_diastolic == null) {
          record.bp_diastolic = dia;
        }
      } else {
        errors.push(rowLabel + ": blood pressure " +
          JSON.stringify(String(bpRaw).slice(0, 30)) +
          " is not in 120/80 form — field skipped.");
      }
    }
    if (record.bp_systolic != null && record.bp_diastolic != null &&
        record.bp_systolic <= record.bp_diastolic) {
      errors.push(rowLabel + ": BP systolic " + record.bp_systolic +
        " is not above diastolic " + record.bp_diastolic +
        " — both skipped.");
      delete record.bp_systolic;
      delete record.bp_diastolic;
    }
    if (record.avg_hr_bpm != null && record.max_hr_bpm != null &&
        record.max_hr_bpm < record.avg_hr_bpm) {
      errors.push(rowLabel + ": max HR " + record.max_hr_bpm +
        " is below average HR " + record.avg_hr_bpm +
        " — max HR skipped.");
      delete record.max_hr_bpm;
    }
    var date = parseHealthDate(dateRaw);
    if (!date) {
      errors.push(rowLabel + ": missing or invalid date" +
        (dateRaw != null
          ? " " + JSON.stringify(String(dateRaw).slice(0, 30)) : "") +
        " — row skipped. Use YYYY-MM-DD.");
      return null;
    }
    if (todayIso && date > todayIso) {
      errors.push(rowLabel + ": date " + date +
        " is in the future — row skipped.");
      return null;
    }
    var metricCount = HEALTH_FIELDS.filter(function (f) {
      return record[f.id] != null;
    }).length;
    if (!metricCount) {
      errors.push(rowLabel + " (" + date +
        "): no recognised health values — row skipped.");
      return null;
    }
    record.date = date;
    record.source = cleanHealthSource(
      sourceRaw != null ? sourceRaw : defaultSource);
    return record;
  }

  function healthRecordKey(record) {
    return record.date + "|" +
      String(record.source || "import").toLowerCase();
  }

  /* Merge incoming records into existing days, field-wise by
   * (date, source). Later values win per field; fields absent from
   * the import keep their stored value. Returns the merged, sorted,
   * capped list plus added/updated/unchanged counts (counted per
   * unique incoming key) — this is also the import preview. */
  function mergeHealthDays(existing, incoming) {
    var byKey = {};
    (existing || []).forEach(function (day) {
      if (day && day.date) byKey[healthRecordKey(day)] =
        Object.assign({}, day);
    });
    /* Collapse duplicates inside the incoming set first (later
     * fields win), so counts are per unique (date, source). */
    var incomingByKey = {}, duplicates = 0;
    (incoming || []).forEach(function (record) {
      if (!record || !record.date) return;
      var key = healthRecordKey(record);
      if (incomingByKey[key]) {
        duplicates += 1;
        HEALTH_FIELDS.forEach(function (f) {
          if (record[f.id] != null) incomingByKey[key][f.id] = record[f.id];
        });
      } else {
        incomingByKey[key] = Object.assign({}, record);
      }
    });
    var added = 0, updated = 0, unchanged = 0;
    Object.keys(incomingByKey).forEach(function (key) {
      var record = incomingByKey[key];
      var current = byKey[key];
      if (!current) {
        byKey[key] = Object.assign({}, record);
        added += 1;
        return;
      }
      var changed = false;
      HEALTH_FIELDS.forEach(function (f) {
        if (record[f.id] != null && current[f.id] !== record[f.id]) {
          current[f.id] = record[f.id];
          changed = true;
        }
      });
      if (changed) updated += 1; else unchanged += 1;
    });
    var days = Object.keys(byKey).map(function (k) { return byKey[k]; })
      .sort(function (a, b) {
        return a.date < b.date ? -1 : a.date > b.date ? 1 :
          (a.source < b.source ? -1 : 1);
      });
    var droppedOld = 0;
    if (days.length > HEALTH_MAX_DAYS) {
      droppedOld = days.length - HEALTH_MAX_DAYS;
      days = days.slice(droppedOld);
    }
    return { days: days, added: added, updated: updated,
      unchanged: unchanged, duplicates: duplicates,
      droppedOld: droppedOld };
  }

  /* Sanitise stored health days (local/import/cloud): every record
   * re-validated, duplicates merged, sorted, capped. */
  function sanitiseHealthDays(raw) {
    if (!Array.isArray(raw)) return [];
    var errors = [], ignored = [];
    var records = raw.slice(0, HEALTH_MAX_DAYS * 2).map(function (r, i) {
      return normaliseHealthRecord(r, "Stored day " + (i + 1),
        errors, ignored, null, null);
    }).filter(Boolean);
    return mergeHealthDays([], records).days;
  }

  function healthDaysOf(state) {
    var days = state && state.profile && state.profile.health_days;
    return Array.isArray(days) ? days : [];
  }

  /* Minimal CSV/TSV parser: quoted fields, embedded commas/newlines,
   * comma/semicolon/tab delimiter sniffed from the header line. */
  function parseHealthCsvRows(text) {
    var firstLine = text.split(/\r?\n/)[0] || "";
    var delimiter = ",";
    ["\t", ";", ","].forEach(function (candidate) {
      if (firstLine.split(candidate).length >
          firstLine.split(delimiter).length) delimiter = candidate;
    });
    var rows = [], row = [], cell = "", inQuotes = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i += 1; }
          else inQuotes = false;
        } else cell += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell); cell = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i += 1;
        row.push(cell); cell = "";
        rows.push(row); row = [];
      } else cell += ch;
    }
    row.push(cell);
    rows.push(row);
    return rows.filter(function (r) {
      return r.some(function (c) { return String(c).trim() !== ""; });
    });
  }

  /* Parse pasted/file health data (JSON or CSV/TSV) into canonical
   * records plus a preview report. Accepted JSON shapes: an array of
   * day objects; {days|health_days|records|data: [...]} with an
   * optional top-level source; a single day object; or an IronPulse
   * export ({data:{profile:{health_days:[...]}}}). CSV needs a
   * header row naming the columns (aliases apply). */
  function parseHealthImport(text, options) {
    options = options || {};
    var errors = [], ignored = [];
    var result = { format: null, records: [], errors: errors,
      ignoredFields: ignored, totalRows: 0, skippedRows: 0 };
    var trimmed = String(text == null ? "" : text)
      .replace(/^\uFEFF/, "").trim();
    if (!trimmed) {
      errors.push("Nothing to import — paste JSON/CSV or choose a file.");
      return result;
    }
    var rawRows = null, defaultSource = options.defaultSource || null;
    if (trimmed[0] === "{" || trimmed[0] === "[") {
      result.format = "JSON";
      var parsed;
      try { parsed = JSON.parse(trimmed); } catch (err) {
        errors.push("That is not valid JSON (" + err.message +
          "). Fix it, or paste CSV with a header row instead.");
        return result;
      }
      if (Array.isArray(parsed)) {
        rawRows = parsed;
      } else if (parsed && typeof parsed === "object") {
        if (parsed.source) defaultSource = parsed.source;
        var list = parsed.days || parsed.health_days ||
          parsed.records || parsed.data;
        if (Array.isArray(list)) {
          rawRows = list;
        } else if (parsed.data && parsed.data.profile &&
            Array.isArray(parsed.data.profile.health_days)) {
          rawRows = parsed.data.profile.health_days;
        } else if (parsed.profile &&
            Array.isArray(parsed.profile.health_days)) {
          rawRows = parsed.profile.health_days;
        } else {
          rawRows = [parsed];
        }
      }
    } else {
      result.format = "CSV";
      var rows = parseHealthCsvRows(trimmed);
      if (rows.length < 2) {
        errors.push("CSV needs a header row plus at least one data " +
          "row, e.g. date,steps,sleep_min,resting_hr_bpm.");
        return result;
      }
      var headers = rows[0].map(function (h) { return String(h).trim(); });
      if (!headers.some(function (h) {
        return ["date", "day", "startdate"].indexOf(healthKeyNorm(h)) >= 0;
      })) {
        errors.push("CSV header has no date column — first row must " +
          "name the columns, e.g. date,steps,sleep_min.");
        return result;
      }
      rawRows = rows.slice(1).map(function (cells) {
        var obj = {};
        headers.forEach(function (header, idx) {
          if (header) obj[header] = cells[idx];
        });
        return obj;
      });
    }
    if (!rawRows || !rawRows.length) {
      errors.push("No health rows found in that " + result.format + ".");
      return result;
    }
    result.totalRows = rawRows.length;
    if (rawRows.length > HEALTH_MAX_IMPORT_ROWS) {
      errors.push("Only the first " + HEALTH_MAX_IMPORT_ROWS +
        " rows were read (" + rawRows.length +
        " supplied) — import the rest separately.");
      rawRows = rawRows.slice(0, HEALTH_MAX_IMPORT_ROWS);
    }
    var records = [];
    rawRows.forEach(function (raw, idx) {
      var record = normaliseHealthRecord(raw, "Row " + (idx + 1),
        errors, ignored, defaultSource, options.todayIso || null);
      if (record) records.push(record);
      else result.skippedRows += 1;
    });
    /* Collapse duplicates inside the import itself (later fields
     * win) so preview counts match what apply will do. */
    var merged = mergeHealthDays([], records);
    result.records = merged.days;
    result.duplicateRows = merged.duplicates;
    if (result.records.length) {
      result.dateFrom = result.records[0].date;
      result.dateTo = result.records[result.records.length - 1].date;
    }
    return result;
  }

  /* Preview/apply shared core. With syncWeight, imported weights
   * also become weigh-ins (body_metrics) for dates that have none —
   * an existing weigh-in is never overwritten, and the deterministic
   * id makes re-imports dedupe. Returns fresh profile/body_metrics
   * copies plus counts; the caller decides whether to save (preview)
   * or save + offer Undo (apply). */
  function applyHealthImport(state, records, options) {
    options = options || {};
    var profile = Object.assign({}, (state && state.profile) || {});
    var merged = mergeHealthDays(healthDaysOf(state), records || []);
    if (merged.days.length) profile.health_days = merged.days;
    else delete profile.health_days;
    var bodyMetrics = ((state && state.body_metrics) || [])
      .map(function (m) { return Object.assign({}, m); });
    var weightAdded = 0, weightSkipped = 0;
    if (options.syncWeight) {
      var weighDates = {};
      bodyMetrics.forEach(function (m) { weighDates[m.date] = true; });
      /* One candidate weigh-in per date (last imported value wins),
       * so two sources for the same day cannot double-count. */
      var weightByDate = {};
      (records || []).forEach(function (r) {
        if (r && r.date && r.weight_kg != null) {
          weightByDate[r.date] = r.weight_kg;
        }
      });
      Object.keys(weightByDate).sort().forEach(function (date) {
        if (weighDates[date]) { weightSkipped += 1; return; }
        weighDates[date] = true;
        bodyMetrics.push({
          id: "m-health-" + date,
          date: date,
          weight_kg: round2(weightByDate[date]),
          bmi: computeBmi(weightByDate[date], profile.height_cm)
        });
        weightAdded += 1;
      });
      bodyMetrics.sort(function (a, b) {
        return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
      });
    }
    return { profile: profile, body_metrics: bodyMetrics,
      added: merged.added, updated: merged.updated,
      unchanged: merged.unchanged, duplicates: merged.duplicates,
      droppedOld: merged.droppedOld,
      weightAdded: weightAdded, weightSkipped: weightSkipped,
      totalDays: merged.days.length };
  }

  function healthAverage(days, fieldId, fromIso, toIso) {
    var values = days.filter(function (d) {
      return d.date >= fromIso && d.date <= toIso && d[fieldId] != null;
    }).map(function (d) { return d[fieldId]; });
    if (!values.length) return null;
    var sum = values.reduce(function (a, b) { return a + b; }, 0);
    return { avg: sum / values.length, count: values.length };
  }

  function formatHealthValue(fieldId, value) {
    var field = HEALTH_FIELD_BY_ID[fieldId];
    if (!field || value == null) return "—";
    if (field.displayHours) {
      return (Math.round(value / 6) / 10) + " h";
    }
    var text = Number(value).toFixed(field.decimals);
    if (text.indexOf(".") >= 0) text = text.replace(/\.?0+$/, "");
    if (fieldId === "steps") {
      text = String(Math.round(value))
        .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    }
    return text + (field.unit ? " " + field.unit : "");
  }

  /* Latest value per metric + 7/28-day averages and the 7-day vs
   * prior-7-day change, for the Stats Health card. Windows end at
   * todayIso inclusive; future-dated records never count. */
  function healthSummary(state, todayIso) {
    var days = healthDaysOf(state).filter(function (d) {
      return d.date <= todayIso;
    });
    var metrics = HEALTH_FIELDS.map(function (field) {
      var withValue = days.filter(function (d) {
        return d[field.id] != null;
      });
      if (!withValue.length) return null;
      var latest = withValue[withValue.length - 1];
      var avg7 = healthAverage(days, field.id,
        addDays(todayIso, -6), todayIso);
      var avg28 = healthAverage(days, field.id,
        addDays(todayIso, -27), todayIso);
      var prior7 = healthAverage(days, field.id,
        addDays(todayIso, -13), addDays(todayIso, -7));
      var changePct = (avg7 && prior7 && prior7.avg !== 0)
        ? Math.round((avg7.avg - prior7.avg) / Math.abs(prior7.avg) *
            1000) / 10
        : null;
      return { id: field.id, label: field.label, unit: field.unit,
        latest: latest[field.id], latestDate: latest.date,
        latestText: formatHealthValue(field.id, latest[field.id]),
        avg7: avg7 ? avg7.avg : null, avg7Count: avg7 ? avg7.count : 0,
        avg7Text: avg7 ? formatHealthValue(field.id, avg7.avg) : "—",
        avg28: avg28 ? avg28.avg : null,
        avg28Count: avg28 ? avg28.count : 0,
        avg28Text: avg28 ? formatHealthValue(field.id, avg28.avg) : "—",
        changePct: changePct };
    }).filter(Boolean);
    return { dayCount: days.length,
      latestDate: days.length ? days[days.length - 1].date : null,
      metrics: metrics };
  }

  function healthMedian(values) {
    if (!values.length) return null;
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2
      ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /* Cautious, bounded readiness nudge from imported health data.
   * Sleep (last night: today/yesterday) -8..+4; resting HR and HRV
   * vs their own 28-day baseline median (needs >= 3 baseline days,
   * latest within 3 days) -6..+3 each; total clamped to -12..+6 so
   * health data can temper readiness but never dominate felt effort
   * and soreness, and never overrides the session adaptation. */
  function healthReadinessAdjustment(state, todayIso) {
    var days = healthDaysOf(state).filter(function (d) {
      return d.date <= todayIso;
    });
    var parts = [], total = 0;
    function latestWith(fieldId, maxAgeDays) {
      for (var i = days.length - 1; i >= 0; i--) {
        if (days[i][fieldId] != null &&
            diffDays(days[i].date, todayIso) <= maxAgeDays) {
          return days[i];
        }
      }
      return null;
    }
    var sleepDay = latestWith("sleep_min", 1);
    if (sleepDay) {
      var hours = sleepDay.sleep_min / 60;
      var sleepDelta = hours >= 8 ? 3 : hours >= 7 ? 2 :
        hours >= 6.5 ? 0 : hours >= 6 ? -3 : hours >= 5 ? -5 : -8;
      if (sleepDay.sleep_quality != null) {
        if (sleepDay.sleep_quality < 50) sleepDelta -= 2;
        else if (sleepDay.sleep_quality >= 85) sleepDelta += 1;
      }
      sleepDelta = clamp(sleepDelta, -8, 4);
      total += sleepDelta;
      parts.push("sleep " + (Math.round(hours * 10) / 10) + "h" +
        (sleepDay.sleep_quality != null
          ? " (quality " + sleepDay.sleep_quality + "%)" : "") +
        " (" + signed(sleepDelta) + ")");
    }
    [["resting_hr_bpm", "resting HR", true],
     ["hrv_ms", "HRV", false]].forEach(function (spec) {
      var fieldId = spec[0], label = spec[1], higherIsWorse = spec[2];
      var latest = latestWith(fieldId, 3);
      if (!latest) return;
      var baseline = days.filter(function (d) {
        return d[fieldId] != null && d.date < latest.date &&
          diffDays(d.date, latest.date) <= 28;
      }).map(function (d) { return d[fieldId]; });
      if (baseline.length < 3) return;
      var median = healthMedian(baseline);
      if (!median) return;
      var pct = (latest[fieldId] - median) / median * 100;
      var delta;
      if (higherIsWorse) {
        delta = pct <= -3 ? 2 : pct <= 3 ? 0 : pct <= 7 ? -3 : -6;
      } else {
        delta = pct >= 10 ? 3 : pct >= -10 ? 0 : pct >= -20 ? -3 : -6;
      }
      total += delta;
      parts.push(label + " " + latest[fieldId] + " vs 28-day " +
        "baseline " + Math.round(median * 10) / 10 + " (" +
        signed(Math.round(pct * 10) / 10, "%") + ", " +
        signed(delta) + ")");
    });
    var bounded = clamp(total, -12, 6);
    return { delta: bounded, rawDelta: total, parts: parts,
      used: parts.length > 0 };
  }

  /* Christmas season: Dec 20-Jan 1 local time. The screens layer
   * toggles html.christmas from this (logo, snow, pine dark scheme);
   * the light white/blue/red scheme is permanent year-round. */
  function isChristmasSeason(date) {
    var d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return false;
    var month = d.getMonth(), day = d.getDate();
    return (month === 11 && day >= 20) || (month === 0 && day === 1);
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


  /* Mobile navigation: the five bottom-bar destinations are also
   * hash routes (#today … #rewards), so the platform Back button
   * walks tabs instead of leaving the app. Unknown hashes (e.g. the
   * skip link's #main) never change the tab. */
  var APP_VIEWS = ["today", "week", "log", "stats", "rewards"];
  function viewFromHash(hash) {
    var name = String(hash || "").replace(/^#\/?/, "").toLowerCase();
    return APP_VIEWS.indexOf(name) >= 0 ? name : null;
  }
  function hashForView(view) {
    return "#" + (APP_VIEWS.indexOf(view) >= 0 ? view : "today");
  }

  /* Log draft autosave (mobile interruptions: a call, a reload, a
   * dead battery mid-workout must not lose the half-typed log).
   * Device-local only, never synced, never part of state — the
   * screens layer stores it under LOG_DRAFT_KEY and restores it on
   * load. Sanitising here keeps a corrupt/old draft from breaking
   * the form; drafts older than two weeks are stale and dropped. */
  var LOG_DRAFT_KEY = "ironpulse.logDraft";
  var LOG_DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
  function draftText(value, max) {
    return typeof value === "string" ? value.slice(0, max) : "";
  }
  function sanitiseLogDraft(raw, nowMs) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var savedAt = Number(raw.saved_at) || 0;
    var now = Number(nowMs) || Date.now();
    if (!savedAt || savedAt > now + 60000 ||
        now - savedAt > LOG_DRAFT_MAX_AGE_MS) return null;
    var categoryIds = CATEGORIES.map(function (c) { return c.id; });
    var felt = ["easy", "just_right", "hard"].indexOf(raw.felt) >= 0
      ? raw.felt : "just_right";
    var sources = ["hand", "auto", "prefill"];
    var exercises = (Array.isArray(raw.exercises) ? raw.exercises : [])
      .slice(0, 30).map(function (ex) {
        if (!ex || typeof ex !== "object") return null;
        var name = draftText(ex.name, 70).trim();
        if (!name) return null;
        var sets = (Array.isArray(ex.sets) ? ex.sets : [])
          .slice(0, MAX_SETS).map(sanitiseSet);
        return {
          name: name,
          category: categoryIds.indexOf(ex.category) >= 0
            ? ex.category : "strength",
          sets: sets.length ? sets : [{}]
        };
      }).filter(Boolean);
    var totals = raw.prefill_run_totals &&
      typeof raw.prefill_run_totals === "object"
      ? {
          durationMin: Number(raw.prefill_run_totals.durationMin) || 0,
          distanceKm: Number(raw.prefill_run_totals.distanceKm) || 0
        } : null;
    return {
      version: 1,
      saved_at: savedAt,
      dirty: raw.dirty === true,
      date: /^\d{4}-\d{2}-\d{2}$/.test(raw.date || "") ? raw.date : "",
      title: draftText(raw.title, 90),
      category: categoryIds.indexOf(raw.category) >= 0
        ? raw.category : "run",
      category_touched: raw.category_touched === true,
      duration: draftText(String(raw.duration == null ? "" : raw.duration), 12),
      distance: draftText(String(raw.distance == null ? "" : raw.distance), 12),
      duration_source: sources.indexOf(raw.duration_source) >= 0
        ? raw.duration_source : "hand",
      distance_source: sources.indexOf(raw.distance_source) >= 0
        ? raw.distance_source : "hand",
      prefill_run_totals: totals,
      pending_session_key: cleanSessionKey(raw.pending_session_key),
      pending_session_index: cleanSessionIndex(raw.pending_session_index) || 0,
      quick_entry: draftText(raw.quick_entry, 4000),
      felt: felt,
      soreness: clamp(Math.round(Number(raw.soreness) || 0), 0, 3),
      exercises_expanded: raw.exercises_expanded === true,
      exercises: exercises
    };
  }
  /* A pristine blank form is not a draft: only athlete-entered (or
   * prefilled/repeated) content is worth restoring. */
  function logDraftHasContent(draft) {
    if (!draft) return false;
    if (draft.dirty || draft.pending_session_key ||
        draft.pending_session_index > 0) return true;
    if ((draft.title || "").trim() || (draft.quick_entry || "").trim() ||
        draft.duration || draft.distance) return true;
    return (draft.exercises || []).some(function (ex) {
      return (ex.sets || []).some(function (set) {
        return Object.keys(set || {}).length > 0;
      });
    });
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

  /* Guided quick tour for newly signed-up athletes landing on Today.
   * Six spotlight steps, one per area: profile, then each tab in
   * order. Each step names the view to switch to and the selector
   * the screens layer highlights. Device-local seen flag, never
   * synced. */
  var TOUR_KEY = "ironpulse.tourSeen";
  var INSIGHT_DISMISSED_KEY = "ironpulse.insightDismissed";
  var TOUR_STEPS = [
    { id: "profile", view: "today", target: ".bib-identity",
      title: "Profile",
      text: "Tap the pencil to edit your profile, account and sync." },
    { id: "today", view: "today", target: "#log-today-btn",
      title: "Today's session",
      text: "It waits for you. Complete it to unlock the next; skipping days never skips sessions." },
    { id: "week", view: "week", target: "#week-list",
      title: "Week",
      text: "What comes after today, in order, including Test Days and deload weeks." },
    { id: "log", view: "log", target: ".quick-entry",
      title: "Log",
      text: "Quick Entry logs a workout in shorthand, one line at a time." },
    { id: "stats", view: "stats",
      target: '[aria-labelledby="distance-heading"]',
      title: "Stats",
      text: "Distance, benchmark results and Personal Records — proof you are improving." },
    { id: "rewards", view: "rewards", target: "#level-list",
      title: "Rewards",
      text: "Earn XP, climb levels, and reveal hidden blocks of five." }
  ];

  /* Auto-start only for genuinely new athletes: no workouts yet, tour
   * not seen, and the old first-run card not already dismissed (that
   * would be double guidance). Existing athletes never auto-see it;
   * anyone can replay it from the ? help. */
  function shouldShowTour(tourSeen, firstRunSeen, workoutCount) {
    return !tourSeen && !firstRunSeen && !(Number(workoutCount) > 0);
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

  /* Header name auto-fit plan. The DOM layer measures the real text
   * and shrinks until the full name fits on one line inside the left
   * header column; this pure estimate mirrors that policy for tests:
   * start at 12px, shrink in half-pixel steps, never expand across
   * the header (the Level/XP segment must stay at screen centre),
   * and go below the readable range only so a 40-character name is
   * still shown completely rather than truncated. */
  function headerNameFit(name, availableWidth) {
    var text = cleanAthleteName(name) || "Athlete";
    function estimatedWidth(fontSize) {
      var units = 0;
      for (var i = 0; i < text.length; i++) {
        var ch = text[i];
        if (ch === " ") units += 0.32;
        else if (ch >= "A" && ch <= "Z") units += ch === "W" || ch === "M" ? 0.92 : 0.68;
        else if (ch >= "0" && ch <= "9") units += 0.6;
        else if ("iljtf.,'|-".indexOf(ch) >= 0) units += 0.34;
        else units += 0.56;
      }
      return units * fontSize;
    }
    var width = Math.max(0, Number(availableWidth) || 0);
    for (var size = 12; size >= 3; size -= 0.5) {
      if (estimatedWidth(size) <= width) {
        return { fontSize: size, expanded: false };
      }
    }
    return { fontSize: 3, expanded: false };
  }

  /* Header XP-line auto-fit plan: the XP details under Level N are
   * always one line. The DOM layer measures the real text inside the
   * capped centre segment and shrinks font size (tightening letter
   * spacing as it goes) until it fits; this pure estimate mirrors
   * that policy for tests. The centre segment never widens past its
   * cap, so exact screen centre and the full name are preserved. */
  function headerXpFit(label, availableWidth) {
    var text = String(label || "");
    function estimatedWidth(fontSize, letterSpacingEm) {
      var units = 0;
      for (var i = 0; i < text.length; i++) {
        var ch = text[i];
        if (ch === " ") units += 0.3;
        else if (ch >= "0" && ch <= "9") units += 0.6;
        else if (ch >= "A" && ch <= "Z") units += 0.66;
        else if ("/,.'|-".indexOf(ch) >= 0) units += 0.34;
        else units += 0.54;
      }
      return (units + letterSpacingEm * text.length) * fontSize;
    }
    var width = Math.max(0, Number(availableWidth) || 0);
    for (var size = 11; size >= 6; size -= 0.5) {
      var spacing = size >= 11 ? 0 : -0.01 - (11 - size) * 0.005;
      if (estimatedWidth(size, spacing) <= width) {
        return { fontSize: size, letterSpacingEm: spacing };
      }
    }
    return { fontSize: 6, letterSpacingEm: -0.03 };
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
    /* Imported health days live nested in profile (no new top-level
     * state key, so Firestore rules need no republish); re-validate
     * every record whatever the source: local, import or cloud. */
    if (out.health_days != null) {
      var healthDays = sanitiseHealthDays(out.health_days);
      if (healthDays.length) out.health_days = healthDays;
      else delete out.health_days;
    }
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
   * Resolve overall duration/distance against the run entries, which are
   * the source of truth once edited. Source per field (options):
   *   "hand"    — athlete actually typed the overall field: it wins.
   *   "auto"    — overall field auto-filled from run entries: follow them.
   *   "prefill" — suggested-session estimate: keep it while the run
   *               entries are untouched, but the moment their total
   *               moves away from the prefill baseline, the edited
   *               entries win (editing 4.7 km to 3 km records 3 km).
   * No source (legacy/import): blank fields inherit run totals only.
   * Run entries are never added on top of an overall value, so totals
   * can never double-count.
   */
  function deriveWorkoutTotals(workout, options) {
    var opts = options || {};
    var totals = runTotals(workout.exercises);
    [["duration_min", totals.durationMin, opts.durationSource,
      opts.baselineDurationMin],
     ["distance_km", totals.distanceKm, opts.distanceSource,
      opts.baselineDistanceKm]].forEach(function (field) {
      var key = field[0], total = field[1], source = field[2],
        baseline = field[3];
      if (source === "auto" ||
          (source === "prefill" &&
           Math.abs(total - (Number(baseline) || 0)) > 0.001)) {
        workout[key] = total > 0 ? total : null;
      } else if (workout[key] == null && total > 0) {
        workout[key] = total;
      }
    });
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
    /* How the overall totals were set. Only a literal true survives:
     * *_hand = athlete typed the overall field (it wins over the run
     * entries); duration_derived = overall duration follows the run
     * entries. Legacy logs carry neither flag. */
    if (workout.duration_hand === true) out.duration_hand = true;
    else delete out.duration_hand;
    if (workout.distance_hand === true) out.distance_hand = true;
    else delete out.distance_hand;
    if (workout.duration_derived === true) out.duration_derived = true;
    else delete out.duration_derived;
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
    deriveWorkoutTotals(out);
    /* Edited run entries are the source of truth for distance: unless
     * the athlete hand-typed the overall distance, it always equals
     * the run sets' kilometres. This also heals logs saved before the
     * prefill fix, where an edited set (3 km) was recorded under the
     * untouched prefilled total (4.7 km). Duration keeps the session
     * total (warm-up etc. included) unless it was derived from the
     * run entries, in which case it follows them. */
    var totals = runTotals(out.exercises);
    if (!out.distance_hand && totals.distanceKm > 0) {
      out.distance_km = totals.distanceKm;
    }
    if (out.duration_derived && totals.durationMin > 0 &&
        out.duration_min !== totals.durationMin) {
      out.duration_min = totals.durationMin;
      if (out.xp_awarded != null) out.xp_awarded = xpForWorkout(out);
    }
    return out;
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

  /* ---------------- voice entry ----------------
   * Spoken exercises ("Chest press 10 reps with 6 kgs") become the
   * same Quick Entry shorthand typing produces ("Chest press 6x10"),
   * so the live preview, autocomplete and Add-to-workout review all
   * apply unchanged. Anything not understood is kept verbatim as a
   * line, where the preview flags it — never silently dropped. */

  var VOICE_ONES = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
    seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
    seventeen: 17, eighteen: 18, nineteen: 19
  };
  var VOICE_TENS = {
    twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
    seventy: 70, eighty: 80, ninety: 90
  };


  /* Indian-English / Hinglish voice layer. Speech recognisers often
   * return a near-miss ("chess press", "squad", "dus raps, chhe kilo")
   * even with en-IN. We therefore (a) normalise common mishearings and
   * Hinglish numbers only in numeric context, (b) correct exercise
   * names through an alias dictionary plus phonetic/edit-distance
   * matching against library/custom names, and (c) score every
   * recognition alternative by how well it parses. The athlete still
   * reviews the preview before anything is added. */
  var VOICE_HINGLISH_NUMBERS = {
    ek: 1, do: 2, teen: 3, chaar: 4, char: 4, paanch: 5, panch: 5,
    chhe: 6, chhah: 6, che: 6, saat: 7, aath: 8, nau: 9, dus: 10,
    das: 10, gyarah: 11, barah: 12, terah: 13, chaudah: 14,
    pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19,
    bees: 20, tees: 30, chalis: 40, pachaas: 50, pachas: 50,
    saath: 60, sattar: 70, assi: 80, nabbe: 90, sau: 100
  };
  var VOICE_UNIT_WORDS = {
    rep: 1, reps: 1, raps: 1, wraps: 1, set: 1, sets: 1, sits: 1,
    sex: 1, kg: 1, kgs: 1, kilo: 1, kilos: 1, kilogram: 1,
    kilograms: 1, keji: 1, min: 1, mins: 1, minute: 1, minutes: 1,
    sec: 1, secs: 1, second: 1, seconds: 1, km: 1, kms: 1,
    kilometre: 1, kilometres: 1, kilometer: 1, kilometers: 1,
    point: 1, by: 1, times: 1, x: 1, failure: 1, hold: 1
  };

  function voicePreprocess(text) {
    var s = " " + String(text || "").toLowerCase()
      .replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim() + " ";
    /* Fillers / Hinglish commands that are never part of a name. */
    s = s.replace(/\b(?:please|kindly|actually|basically|matlab|arre|bhai)\b/g, " ")
      .replace(/\b(?:add|log|note|likh|daal|dal)\s+(?:kar\s+do|karo|kar)\b/g, " ")
      .replace(/\bkar\s+do\b/g, " ")
      .replace(/\bkaro\b/g, " ")
      .replace(/\bdono\s+side\b/g, " each side ")
      .replace(/\b(?:till|to)\s+fail\b/g, " to failure ");
    /* Compound equipment words recognisers love to split. */
    s = s.replace(/\bdumb\s*bell\b/g, "dumbbell")
      .replace(/\b(?:dumble|dumbel|dumbells)\b/g, "dumbbell")
      .replace(/\bkettle\s*bell\b/g, "kettlebell")
      .replace(/\btread\s*mill\b/g, "treadmill")
      .replace(/\bpush\s*ups?\b/g, "push-up")
      .replace(/\bpull\s*ups?\b/g, "pull-up")
      .replace(/\bsit\s*ups?\b/g, "sit-up");
    /* Dozen / half-kilo family, common in Indian gyms. */
    s = s.replace(/\bhalf\s+dozen\b/g, "6")
      .replace(/\b(?:one\s+|a\s+)?dozen\b/g, "12")
      .replace(/\b(?:aadha|adha|half)\s+(?:kilo|kilos|kg|kgs)\b/g, "0.5 kg")
      .replace(/\bdedh\s+(?:kilo|kilos|kg|kgs)\b/g, "1.5 kg")
      .replace(/\bdhai\s+(?:kilo|kilos|kg|kgs)\b/g, "2.5 kg")
      .replace(/(\d+(?:\.\d+)?)\s+(?:and\s+)?half\s+(?:kilo|kilos|kg|kgs)\b/g,
        function (_, n) { return (Number(n) + 0.5) + " kg"; })
      .replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s+(?:and\s+)?half\s+(?:kilo|kilos|kg|kgs)\b/g,
        "$1 point five kg")
      .replace(/\b(?:ek|one|1)\s+sau\b/g, "100")
      .replace(/\b(?:do|two|2)\s+sau\b/g, "200");
    /* Misheard units, only directly after a number (digit, English or
     * Hinglish) so ordinary words are never rewritten. */
    var numTok = "(?:\\d+(?:\\.\\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|ek|do|teen|chaar|char|paanch|panch|chhe|chhah|che|saat|aath|nau|dus|das|gyarah|barah|bees|tees)";
    s = s.replace(new RegExp("\\b(" + numTok + ")\\s+(?:raps|wraps|repz)\\b", "g"), "$1 reps")
      .replace(new RegExp("\\b(" + numTok + ")\\s+(?:sits|sex|setz|sats)\\b", "g"), "$1 sets")
      .replace(new RegExp("\\b(" + numTok + ")\\s+(?:keji|kay\\s*ji|k\\s+g)\\b", "g"), "$1 kg")
      .replace(/\b(?:minuts|minit)\b/g, "minutes")
      .replace(/\bsekonds?\b/g, "seconds");
    /* Hinglish numbers, only in numeric context: before a unit/point,
     * after "point", or in a repeated pair ("dus dus" = 10 10). This
     * keeps "do chest press" (English verb) untouched. */
    var tokens = s.trim().split(/\s+/).filter(Boolean);
    var out = tokens.map(function (tok, i) {
      var core = tok.replace(/,$/, "");
      if (!(core in VOICE_HINGLISH_NUMBERS)) return tok;
      var next = (tokens[i + 1] || "").replace(/,$/, "");
      var prev = (tokens[i - 1] || "").replace(/,$/, "");
      var numeric = VOICE_UNIT_WORDS[next] || prev === "point" ||
        next === core || prev === core ||
        ((/^\d/.test(prev) || prev in VOICE_HINGLISH_NUMBERS) &&
          (!next || VOICE_UNIT_WORDS[next]));
      return numeric
        ? String(VOICE_HINGLISH_NUMBERS[core]) + (/,$/.test(tok) ? "," : "")
        : tok;
    });
    return out.join(" ")
      .replace(/(\d+)\s+point\s+(\d)/g, "$1.$2")
      .replace(/(\d+)\s+point\s+(zero|one|two|three|four|five|six|seven|eight|nine)\b/g,
        function (_, whole, digit) {
          return whole + "." + VOICE_ONES[digit];
        });
  }

  /* Alias dictionary: normalised mishearing -> canonical name. Keys
   * are compared after normaliseExerciseName (plurals folded), so
   * "calf raises" and "biceps curl" land on their keys below. */
  var VOICE_EXERCISE_ALIASES = {
    "chess press": "Chest press", "chest dress": "Chest press",
    "chest fresh": "Chest press", "chest machine press": "Chest press",
    "squad": "Squat", "squads": "Squat", "sqaut": "Squat",
    "goblet squad": "Goblet squat", "goblet squads": "Goblet squat",
    "dead lift": "Deadlift", "deadlift": "Deadlift",
    "romanian dead lift": "Romanian deadlift",
    "banch press": "Bench press", "bench dress": "Bench press",
    "bench fresh": "Bench press", "flat bench press": "Bench press",
    "incline chest press": "Incline bench press",
    "incline banch press": "Incline bench press",
    "bicep curl": "Bicep curl", "biceps": "Bicep curl",
    "dumbbell curl": "Dumbbell curl",
    "tricep pushdown": "Tricep pushdown",
    "triceps pushdown": "Tricep pushdown",
    "tricep extension": "Tricep extension",
    "triceps extension": "Tricep extension",
    "tricep curl": "Tricep extension",
    "hammer curl": "Hammer curl", "preacher curl": "Preacher curl",
    "lat pull down": "Lat pulldown", "lad pulldown": "Lat pulldown",
    "lat pull": "Lat pulldown", "wide grip lat pulldown": "Lat pulldown",
    "seated row": "Seated cable row", "cable row": "Seated cable row",
    "solder press": "Shoulder press", "shoulder dress": "Shoulder press",
    "shoulder fresh": "Shoulder press",
    "lag press": "Leg press", "leg dress": "Leg press",
    "leg extension": "Leg extension", "leg curl": "Leg curl",
    "calf raise": "Calf raise", "calf race": "Calf raise",
    "calf machine": "Calf raise",
    "single leg calf raise": "Single-leg calf raise",
    "tibialis raise": "Tibialis raise",
    "side plan": "Side plank", "copenhagen plan": "Copenhagen plank",
    "push up": "Push-up", "pull up": "Pull-up", "chin up": "Pull-up",
    "kettlebell swing": "Kettlebell swing",
    "treadmill run": "Treadmill", "stationary bike": "Cycling",
    "cycle": "Cycling", "cycling bike": "Cycling",
    "eazy run": "Easy run", "long run": "Long slow run",
    "wall seat": "Wall sit", "hip trust": "Hip thrust",
    "lunge": "Walking lunge", "walking lunge": "Walking lunge",
    "burpee": "Burpee", "jumping jack": "Jumping jacks",
    "mountain climber": "Mountain climbers",
    "russian twist": "Russian twist", "crunch": "Crunch",
    "sit up": "Sit-up", "leg raise": "Leg raise",
    "face pull": "Face pull", "cable fly": "Cable fly",
    "chest fly": "Chest fly", "pec deck": "Pec deck",
    "hack squad": "Hack squat", "smith machine squad": "Smith machine squat"
  };

  /* Rough Indian-English phonetic key: v/w and ph/f merge, aspirated
   * consonants (kh/gh/bh/dh/th) collapse, sh/ch soften, doubled
   * letters and non-initial vowels drop. "chess"/"chest" and
   * "squad"/"squat" end up close without being identical. */
  function voicePhoneticKey(word) {
    return String(word || "").toLowerCase()
      .replace(/ph/g, "f").replace(/wh/g, "w").replace(/v/g, "w")
      .replace(/sh/g, "s").replace(/ch/g, "c").replace(/z/g, "s")
      .replace(/kh/g, "k").replace(/gh/g, "g").replace(/bh/g, "b")
      .replace(/dh/g, "d").replace(/th/g, "t").replace(/jh/g, "j")
      .replace(/h/g, "")
      .replace(/(.)\1+/g, "$1")
      .replace(/^(.?)[aeiou]+/g, "$1")
      .replace(/[aeiou]/g, "");
  }

  function voiceEditDistance(a, b) {
    var rows = [];
    for (var i = 0; i <= b.length; i++) rows[i] = [i];
    for (var j = 0; j <= a.length; j++) rows[0][j] = j;
    for (i = 1; i <= b.length; i++) {
      for (j = 1; j <= a.length; j++) {
        rows[i][j] = Math.min(
          rows[i - 1][j] + 1, rows[i][j - 1] + 1,
          rows[i - 1][j - 1] + (b.charAt(i - 1) === a.charAt(j - 1) ? 0 : 1));
      }
    }
    return rows[b.length][a.length];
  }

  function voiceTokenSimilarity(a, b) {
    if (a === b) return 1;
    var edit = 1 - voiceEditDistance(a, b) / Math.max(a.length, b.length);
    var ka = voicePhoneticKey(a), kb = voicePhoneticKey(b);
    var phon = ka && kb
      ? 1 - voiceEditDistance(ka, kb) / Math.max(ka.length, kb.length)
      : 0;
    if (ka && ka === kb) phon = Math.max(phon, 0.92);
    return Math.max(edit, phon * 0.96);
  }

  function voiceNameSimilarity(a, b) {
    var at = normaliseExerciseName(a).split(" ").filter(Boolean);
    var bt = normaliseExerciseName(b).split(" ").filter(Boolean);
    if (!at.length || !bt.length) return 0;
    if (at.length === bt.length) {
      var sum = 0;
      for (var i = 0; i < at.length; i++) {
        sum += voiceTokenSimilarity(at[i], bt[i]);
      }
      return sum / at.length;
    }
    var ac = at.join(""), bc = bt.join("");
    return voiceTokenSimilarity(ac, bc) *
      (1 - Math.abs(at.length - bt.length) * 0.08);
  }

  /* Correct a spoken exercise name, or return null to keep it as
   * spoken. Exact alias hits always correct; fuzzy hits need high
   * similarity with a clear margin, and names that already match the
   * library/custom list confidently are never renamed. `context`
   * carries {timed} so "plan 40 seconds" can become Plank while
   * "plan 10 reps" cannot. */
  function voiceCorrectExerciseName(name, customExercises, context) {
    var norm = normaliseExerciseName(name);
    if (!norm) return null;
    if (norm === "plan") {
      return context && context.timed
        ? { name: "Plank", from: titleCaseName(name), via: "alias", score: 1 }
        : null;
    }
    var aliasKeys = Object.keys(VOICE_EXERCISE_ALIASES);
    for (var i = 0; i < aliasKeys.length; i++) {
      if (normaliseExerciseName(aliasKeys[i]) === norm) {
        var canonical = VOICE_EXERCISE_ALIASES[aliasKeys[i]];
        return normaliseExerciseName(canonical) === norm ? null
          : { name: canonical, from: titleCaseName(name),
              via: "alias", score: 1 };
      }
    }
    if (matchExerciseName(name, customExercises)) return null;
    var seen = {}, candidates = [];
    EXERCISES.concat(customExercises || []).forEach(function (ex) {
      var key = normaliseExerciseName(ex.name);
      if (key && !seen[key]) { seen[key] = true; candidates.push(ex.name); }
    });
    aliasKeys.forEach(function (key) {
      var canonical = VOICE_EXERCISE_ALIASES[key];
      var normKey = normaliseExerciseName(canonical);
      if (!seen[normKey]) { seen[normKey] = true; candidates.push(canonical); }
    });
    var scored = candidates.map(function (candidate) {
      return { name: candidate, score: voiceNameSimilarity(name, candidate) };
    }).sort(function (a, b) { return b.score - a.score; });
    var best = scored[0], second = scored[1];
    if (best && best.score >= 0.8 &&
        (!second || best.score - second.score >= 0.04) &&
        normaliseExerciseName(best.name) !== norm) {
      return { name: best.name, from: titleCaseName(name),
        via: "fuzzy", score: best.score };
    }
    return null;
  }

  /* "sixty", "forty five", "seven point five", "one hundred twenty",
   * "seven and a half" -> digits. Other words pass through. */
  function voiceNumberWords(text) {
    var tokens = String(text || "").split(/\s+/).filter(Boolean);
    var out = [];
    function core(tok) { return tok.replace(/,$/, ""); }
    for (var i = 0; i < tokens.length; i++) {
      var word = core(tokens[i]);
      if (!(word in VOICE_ONES) && !(word in VOICE_TENS)) {
        out.push(tokens[i]);
        continue;
      }
      var total = 0, current = 0, last = i, lastKind = "";
      while (i < tokens.length) {
        var w = core(tokens[i]);
        /* "forty five" is one number; "ten ten" is two (weight x
         * reps in gym shorthand), so a ones word never follows a
         * ones word and a tens word never follows a tens word. */
        if (w in VOICE_ONES && lastKind !== "ones") {
          current += VOICE_ONES[w]; last = i; i++; lastKind = "ones";
        } else if (w in VOICE_TENS && lastKind !== "tens" &&
            lastKind !== "ones") {
          current += VOICE_TENS[w]; last = i; i++; lastKind = "tens";
        }
        else if (w === "hundred") {
          current = (current || 1) * 100; last = i; i++; lastKind = "hundred";
        } else if (w === "and" && current >= 100 && i + 1 < tokens.length &&
            (core(tokens[i + 1]) in VOICE_ONES ||
             core(tokens[i + 1]) in VOICE_TENS)) {
          i++; /* "one hundred and twenty" */
        } else break;
      }
      total += current;
      /* Decimal part: "point five" / "point 5" / "point five five". */
      if (i < tokens.length && core(tokens[i]) === "point") {
        var digits = "";
        var j = i + 1;
        while (j < tokens.length) {
          var dw = core(tokens[j]);
          if (dw in VOICE_ONES && VOICE_ONES[dw] < 10) {
            digits += String(VOICE_ONES[dw]); last = j; j++;
          } else if (/^\d$/.test(dw)) {
            digits += dw; last = j; j++;
          } else break;
        }
        if (digits) { total = Number(total + "." + digits); i = j; }
      }
      /* "seven and a half" -> 7.5 */
      if (core(tokens[i] || "") === "and" &&
          core(tokens[i + 1] || "") === "a" &&
          core(tokens[i + 2] || "") === "half") {
        total += 0.5; last = i + 2; i += 3;
      }
      i--; /* outer loop re-advances */
      out.push(String(total) + (/,$/.test(tokens[last]) ? "," : ""));
    }
    return out.join(" ");
  }

  /* Split a transcript into one spoken exercise per segment:
   * sentence breaks, "then / next / after that", "and" between two
   * complete exercises, and comma pauses before a new exercise.
   * Commas inside a set list ("15, 12, 10 reps") stay put. */
  var VOICE_NUMBER_RE = /(?:\d|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|dozen|ek|teen|chaar|char|paanch|panch|chhe|chhah|che|saat|aath|nau|dus|das|gyarah|barah|bees|tees|chalis|pachaas|saath|sattar|assi|nabbe|sau)\b/i;
  var VOICE_UNIT_RE = /\b(reps?|raps|wraps|sets?|sits|sex|kg|kgs|kilos?|kilograms?|keji|seconds?|secs?|minutes?|mins?|km|kilometres?|kilometers?|failure|hold)\b/i;

  function voiceSegments(text) {
    var rough = String(text || "")
      .replace(/[’‘]/g, "'")
      /* Protect decimal points ("7.5 kg") from the sentence split. */
      .replace(/(\d)\.(\d)/g, "$1\u0001$2")
      .split(/[\n;.]+/)
      .reduce(function (acc, part) {
        return acc.concat(part.split(
          /\b(?:and then|then|next|after that|followed by|uske baad|phir)\b/i));
      }, []);
    var segments = [];
    rough.forEach(function (part) {
      var pieces = [part];
      if (VOICE_NUMBER_RE.test(part)) {
        pieces = part.split(/\s+(?:and|aur)\s+/i).reduce(function (acc, piece) {
          var prev = acc[acc.length - 1];
          /* "seven and a half kilo" is one number, not two exercises. */
          var halfContinuation = /^\s*(?:a\s+)?half\b/i.test(piece);
          if (prev && !halfContinuation &&
              VOICE_NUMBER_RE.test(prev) && VOICE_NUMBER_RE.test(piece) &&
              /^[a-z]/i.test(piece.trim()) && VOICE_UNIT_RE.test(piece)) {
            acc.push(piece);
          } else if (prev) {
            acc[acc.length - 1] = prev + " and " + piece;
          } else acc.push(piece);
          return acc;
        }, []);
      }
      pieces.forEach(function (piece) {
        var merged = [];
        piece.split(",").forEach(function (chunk) {
          var prev = merged[merged.length - 1];
          var startsNew = prev && VOICE_NUMBER_RE.test(prev) &&
            VOICE_NUMBER_RE.test(chunk) &&
            /^[a-z]/i.test(chunk.trim()) &&
            !/^\s*(reps?|raps|wraps|sets?|sits|sex|kg|kgs|kilos?|seconds?|secs?|minutes?|mins?|km|failure|hold)\b/i
              .test(chunk);
          if (startsNew) merged.push(chunk);
          else if (prev) merged[merged.length - 1] = prev + "," + chunk;
          else merged.push(chunk);
        });
        merged.forEach(function (seg) {
          if (seg.trim()) {
            segments.push(seg.trim().replace(/\u0001/g, "."));
          }
        });
      });
    });
    return segments;
  }

  function voiceSegmentToLine(segment, customExercises) {
    var original = String(segment || "").trim();
    var s = " " + voiceNumberWords(voicePreprocess(original))
      .replace(/(\d)\s*(?:by|times)\s*(\d)/g, "$1x$2")
      .replace(/\b(kilogrammes?|kilograms?|kilos?|kgs)\b/g, "kg")
      .replace(/\b(kilometres?|kilometers?|kms)\b/g, "km")
      .replace(/\b(minutes?|mins)\b/g, "min")
      .replace(/\b(seconds?|secs)\b/g, "sec")
      .replace(/\b(repetitions?)\b/g, "reps")
      .replace(/\s+/g, " ").trim() + " ";

    var eachSide = /\b(each side|per side|a side)\b/.test(s);
    var failure = /\bfailure\b/.test(s);
    var hold = /\bhold\b/.test(s);
    var setsMatch = s.match(/(\d+)\s*sets?\b/);
    var setCount = setsMatch ? Number(setsMatch[1]) : 1;
    var minMatch = s.match(/(\d+(?:\.\d+)?)\s*min\b/);
    var kmMatch = s.match(/(\d+(?:\.\d+)?)\s*km\b/);
    var secMatch = s.match(/(\d+(?:\.\d+)?)\s*sec\b/);
    var weights = [];
    var reps = [];
    var m;
    var weightRe = /(\d+(?:\.\d+)?)\s*kg\b/g;
    while ((m = weightRe.exec(s))) weights.push(Number(m[1]));
    var repsRe = /(\d+)\s*reps?\b/g;
    while ((m = repsRe.exec(s))) reps.push(Number(m[1]));
    /* Reps list spoken as "15, 12, 10 reps": bare numbers before the
     * reps word belong to the list. */
    if (reps.length === 1) {
      var listMatch = s.match(/((?:\d+\s*,\s*)+)(\d+)\s*reps?\b/);
      if (listMatch) {
        reps = listMatch[1].split(",")
          .map(function (n) { return n.trim(); })
          .filter(Boolean)
          .map(Number).filter(isFinite).concat(reps);
      }
    }
    /* "for 10" / "10 times" with a weight and no reps word. */
    if (!reps.length && weights.length && !minMatch && !kmMatch && !secMatch) {
      var forMatch = s.match(/\bfor\s+(\d+)\b(?!\s*sets?\b)/);
      if (forMatch) reps = [Number(forMatch[1])];
    }

    /* The name is whatever is left once the numbers, units and
     * filler are stripped. */
    var name = s
      .replace(/(\d+(?:\.\d+)?)\s*(kg|km|min|sec)\b/g, " ")
      .replace(/\d+\s*(reps?|sets?)\b/g, " ")
      .replace(/\b(each side|per side|a side)\b/g, " ")
      .replace(/\b(to|till|until)?\s*failure\b/g, " ")
      .replace(/\d+(?:\.\d+)?\s*x\s*(?:\d+|f)(?:\s*x\s*\d+)?/g, " ")
      .replace(/[\d.,]+/g, " ")
      .replace(/\b(i|did|do|done|completed|complete|performed|perform|with|at|for|of|the|a|an|exercise|workout|today|please|add|log|hold|x|by|times|and)\b/g, " ")
      .replace(/[^a-z' -]/g, " ")
      .replace(/\s+/g, " ").trim();
    if (!name) return null;
    /* Keep the spoken name ("Easy run", not the library's
     * "Easy run (conversational)"): Quick Entry fuzzy-matches it to
     * the library entry in the preview, and unknown names stay
     * custom exactly as spoken. */
    var displayName = titleCaseName(name);

    /* Bare spoken numbers with no unit words: "chest press ten ten"
     * and "squat 60 8" are weight x reps in gym shorthand; a lone
     * number is a weight (or reps for bodyweight movements). An
     * explicit "60x8" / "3x15" from "by" phrasing lands here too. */
    if (!weights.length && !reps.length && !minMatch && !kmMatch &&
        !secMatch && !failure) {
      var xMatch = s.match(/(\d+(?:\.\d+)?)\s*x\s*(\d+)(?:\s*x\s*(\d+))?/);
      var bare = (s.match(/\d+(?:\.\d+)?/g) || []).map(Number);
      var bodyweightName = BODYWEIGHT_HINTS.some(function (h) {
        return normaliseExerciseName(name).indexOf(
          normaliseExerciseName(h)) !== -1;
      });
      if (xMatch && Number(xMatch[1]) <= 6 && !xMatch[3] &&
          !/\bkg\b/.test(s)) {
        setCount = Number(xMatch[1]); reps = [Number(xMatch[2])];
      } else if (xMatch) {
        weights = [Number(xMatch[1])]; reps = [Number(xMatch[2])];
        if (xMatch[3]) setCount = Number(xMatch[3]);
      } else if (bare.length === 2 && setCount === 1) {
        if (bodyweightName) reps = bare;
        else { weights = [bare[0]]; reps = [bare[1]]; }
      } else if (bare.length === 1) {
        if (bodyweightName) reps = bare; else weights = bare;
      } else if (bare.length > 2 && bodyweightName) {
        reps = bare;
      }
    } else if (weights.length === 1 && !reps.length && !failure &&
        !minMatch && !kmMatch && !secMatch) {
      /* "chest press 6 kilo 10" — leftover bare number is the reps. */
      var leftover = s.replace(/\d+(?:\.\d+)?\s*(kg|km|min|sec|reps?|sets?)\b/g, " ")
        .match(/\d+(?:\.\d+)?/g);
      if (leftover && leftover.length === 1) reps = [Number(leftover[0])];
    } else if (reps.length === 1 && !weights.length &&
        !minMatch && !kmMatch && !secMatch) {
      /* "chest press 10 reps 6" — leftover bare number is the weight. */
      var leftoverW = s.replace(/\d+(?:\.\d+)?\s*(kg|km|min|sec|reps?|sets?)\b/g, " ")
        .match(/\d+(?:\.\d+)?/g);
      if (leftoverW && leftoverW.length === 1) {
        weights = [Number(leftoverW[0])];
      }
    }

    var shorthand = null;
    if (minMatch || kmMatch) {
      shorthand = displayName +
        (minMatch ? " " + minMatch[1] + "min" : "") +
        (kmMatch ? " " + kmMatch[1] + "km" : "") +
        (setCount > 1 ? " x" + setCount : "");
    } else if (secMatch) {
      shorthand = displayName + " " +
        (weights.length ? weights[0] + "kg " : "") +
        secMatch[1] + "s" + (setCount > 1 ? " x" + setCount : "");
    } else if (weights.length && (reps.length || failure)) {
      var pairs = [];
      var count = Math.max(weights.length, reps.length);
      for (var i = 0; i < count; i++) {
        var w = weights[Math.min(i, weights.length - 1)];
        /* A light weight ("6x10") would read as sets x reps in
         * shorthand, so spell the kg out to keep it weight x reps. */
        pairs.push(failure && !reps.length
          ? w + "xF"
          : (w <= 6 ? w + "kg" : w) + "x" +
            reps[Math.min(i, reps.length - 1)]);
      }
      shorthand = displayName + " " + pairs.join(", ") +
        (pairs.length === 1 && setCount > 1 ? "x" + setCount : "");
    } else if (reps.length) {
      var repList = reps.length === 1 && setCount > 1
        ? cloneSets({ reps: reps[0] }, setCount)
            .map(function (set) { return set.reps; })
        : reps;
      /* Spell "reps" out: bare numbers read as weights for
       * non-bodyweight movements ("Calf raise 12,12,12"). */
      shorthand = displayName + " " + repList.map(function (r) {
        return r + " reps";
      }).join(", ");
    } else if (weights.length) {
      var weightList = weights.length === 1 && setCount > 1
        ? cloneSets({ weight_kg: weights[0] }, setCount)
            .map(function (set) { return set.weight_kg; })
        : weights;
      shorthand = displayName + " " + weightList.join(",");
    } else if (failure) {
      shorthand = displayName + " " + setCount + " sets failure";
    } else if (hold) {
      shorthand = displayName + " hold";
    }
    if (!shorthand) return null;
    if (eachSide) shorthand += " each side";
    /* Only hand back shorthand the Quick Entry parser itself reads;
     * anything else stays as the spoken words for the athlete to fix. */
    var check = parseQuickEntry(shorthand, customExercises);
    if (!check.entries.length || check.errors.length) return null;
    /* Accent correction: swap in the canonical name only when it
     * demonstrably improves the parse — an exact alias-dictionary
     * hit, or a fuzzy hit that turns a custom guess into a known
     * library/custom exercise. The correction is reported so the
     * status line can show heard -> filled; preview still reviews. */
    var correction = voiceCorrectExerciseName(name, customExercises, {
      timed: !!(secMatch || minMatch || hold)
    });
    if (correction) {
      var corrected = correction.name +
        shorthand.slice(displayName.length);
      var correctedCheck = parseQuickEntry(corrected, customExercises);
      var improves = correction.via === "alias" ||
        (correctedCheck.entries.length &&
         !correctedCheck.entries[0].custom && check.entries[0].custom);
      if (improves && correctedCheck.entries.length &&
          !correctedCheck.errors.length) {
        return { line: corrected, correction: correction };
      }
    }
    return { line: shorthand, correction: null };
  }

  /* Transcript -> Quick Entry lines. Returns { lines, text,
   * unparsed, corrections } where unparsed holds the spoken segments
   * kept verbatim because they could not be read as an exercise, and
   * corrections lists accent fixes applied ({from, name, via}). */
  function voiceToQuickEntry(transcript, customExercises) {
    var lines = [], unparsed = [], corrections = [];
    voiceSegments(transcript).forEach(function (segment) {
      var result = voiceSegmentToLine(segment, customExercises);
      if (result) {
        lines.push(result.line);
        if (result.correction) corrections.push(result.correction);
      } else { lines.push(segment); unparsed.push(segment); }
    });
    return { lines: lines, text: lines.join("\n"),
      unparsed: unparsed, corrections: corrections };
  }

  /* Score one recognition alternative by how well it parses: known
   * exercises and complete sets score high, unparsed speech and
   * parse errors score low, recogniser confidence is a tiebreak.
   * This is what lets alternative #3 ("chest press…") beat #1
   * ("chess press…") when the accent fooled the top guess — and
   * lets a corrected #1 win when every alternative is a near-miss. */
  function voiceScoreConverted(converted, customExercises) {
    if (!converted || !converted.lines.length) return -1000;
    var parsed = parseQuickEntry(converted.text, customExercises);
    var score = 0;
    parsed.entries.forEach(function (entry) {
      score += entry.custom ? 45 : 90;
      entry.sets.forEach(function (set) {
        score += 6;
        if (set.weight_kg != null) score += 18;
        if (set.reps != null) score += 12;
        if (set.duration_min != null || set.duration_sec != null) score += 12;
        if (set.distance_km != null) score += 12;
        if (set.failure || set.hold || set.each_side) score += 2;
      });
    });
    score -= parsed.errors.length * 70;
    score -= (converted.unparsed || []).length * 60;
    score += (converted.corrections || []).length * 4;
    return score;
  }

  /* Pick the best of up to N recognition alternatives. Each item is
   * a transcript string or {transcript, confidence}. Returns
   * { transcript, converted, score, index } for the winner. */
  function voiceBestAlternative(alternatives, customExercises) {
    var best = null;
    (alternatives || []).forEach(function (alt, index) {
      var transcript = typeof alt === "string" ? alt
        : (alt && alt.transcript) || "";
      if (!transcript.trim()) return;
      var converted = voiceToQuickEntry(transcript, customExercises);
      var confidence = alt && typeof alt.confidence === "number"
        ? alt.confidence : 0;
      var score = voiceScoreConverted(converted, customExercises) +
        confidence * 5 - index * 2;
      if (!best || score > best.score) {
        best = { transcript: transcript, converted: converted,
          score: score, index: index };
      }
    });
    return best;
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
    if (Array.isArray(raw.body_metrics)) {
      /* Weigh-ins from local storage, JSON import or cloud sync all
       * pass through the same two-decimal cleaning, with BMI rebuilt
       * from the cleaned weight whenever height is known. */
      var heightCm = state.profile && state.profile.height_cm;
      state.body_metrics = raw.body_metrics
        .map(function (metric, i) {
          return sanitiseBodyMetric(metric, heightCm, i);
        })
        .filter(Boolean);
    }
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
      healthDaysOf(state).length ||
      (state.custom_exercises && state.custom_exercises.length));
  }

  /* ---------------- BMI ---------------- */

  function computeBmi(weightKg, heightCm) {
    var weight = cleanBodyWeight(weightKg);
    var height = Number(heightCm);
    if (weight == null || !isFinite(height) || height <= 0) return null;
    var heightM = height / 100;
    /* Full two-decimal weight feeds the calculation; only the BMI
     * result itself is rounded, to the usual one decimal. */
    return round1(weight / (heightM * heightM));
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

  /*
   * Today reveal timing: finishing the pending session does not
   * immediately put the next session on Today — that reads as
   * "train again now". Until 11:59 pm local on the completion day,
   * Today shows the completed session blurred under a "Logged
   * successfully" overlay; the next session appears at/after
   * 23:59. The unlock is the next 23:59 strictly after completion,
   * so a log saved at/after 23:59 unlocks the following night
   * rather than instantly. Completion moment comes from the log
   * date, refined by the save timestamp embedded in the workout id
   * when it falls on that same local date; a backdated log unlocks
   * at 23:59 on its (past) log date, so the next session simply
   * shows. Extra workouts never trigger this (only the claimed
   * session immediately before the pending one counts), and
   * deleting the completing log restores that session as pending.
   * Week labels this pending session "Next up" during the lock
   * (see weekSchedule); adaptation is unchanged. `now` may be a
   * Date or epoch ms.
   */
  function todayReveal(state, now) {
    var nowMs = now instanceof Date ? now.getTime()
      : (now != null ? Number(now) : Date.now());
    var progress = completedSessions(state);
    var pendingIndex = progress.pendingIndex;
    var entry = progress.claimed[pendingIndex - 1];
    if (!entry || !entry.workout.date) {
      return { locked: false, pendingIndex: pendingIndex,
        completedIndex: null, workout: null, workoutIndex: null,
        unlockAt: null };
    }
    var workout = entry.workout;
    var unlock = parseISODate(workout.date);
    unlock.setHours(23, 59, 0, 0);
    var savedMs = workoutOrderKey(workout, entry.index);
    var saved = savedMs > 100000000000 ? new Date(savedMs) : null;
    if (saved && toISODate(saved) === workout.date &&
        saved.getTime() >= unlock.getTime()) {
      unlock.setDate(unlock.getDate() + 1);
    }
    return {
      locked: nowMs < unlock.getTime(),
      pendingIndex: pendingIndex,
      completedIndex: pendingIndex - 1,
      workout: workout,
      workoutIndex: entry.index,
      unlockAt: unlock.getTime()
    };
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

  /*
   * Week tab ("Next sessions"): today's pending session belongs on
   * Today, not here, so Week starts with the session after it and
   * labels that one "Next up" immediately, followed by six more.
   * The one exception is the 11:59 pm reveal lock: today's session
   * is already completed and blurred on Today, so the pending
   * session is the one revealing tonight and is genuinely next up.
   * While today is still pending, its feedback does not exist yet,
   * so the next-up card is an unadapted preview that may adapt
   * once today is logged — never falsely pre-adapted. During the
   * lock the completing feedback is known, so that card carries
   * the real adaptation it will reveal with.
   */
  function weekSchedule(state, todayIso, now, count) {
    var reveal = todayReveal(state, now);
    var pending = reveal.pendingIndex;
    var start = reveal.locked ? pending : pending + 1;
    var out = [];
    for (var i = 0; i < (count || 7); i++) {
      var session = sessionForIndex(state, start + i, todayIso,
        { adapt: reveal.locked && i === 0 });
      session.weekLabel = i === 0 ? "Next up" : null;
      session.previewMayAdapt = i === 0 && !reveal.locked;
      session.unlocksAt = i === 0 && reveal.locked
        ? reveal.unlockAt : null;
      out.push(session);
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
        displayLevel: top.level + prestige,
        nextDisplayLevel: top.level + prestige + 1,
        nextThreshold: tierStart + PRESTIGE_XP_STEP,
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
      displayLevel: current.level,
      nextDisplayLevel: next ? next.level : null,
      nextThreshold: next ? next.xp : null,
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

  /* "<current> XP / <next threshold> XP to Level <n>" — numbers only,
   * no level titles anywhere in the UI. */
  function xpGainedLabel(level) {
    if (level.nextThreshold) {
      return level.xp + " XP / " + level.nextThreshold +
        " XP to Level " + level.nextDisplayLevel;
    }
    return level.xp + " XP · Top level";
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
   * workout.distance_km, which follows the (edited) run entries at
   * save / sanitise time unless hand-typed, so a run logged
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
    var health = healthReadinessAdjustment(state, todayIso);
    if (!last) {
      var freshScore = clamp(75 + health.delta, 5, 98);
      return { id: "readiness", label: "Readiness", score: freshScore,
        verdict: health.used
          ? (freshScore >= 85 ? "Primed" : freshScore >= 70 ? "Ready" :
             freshScore >= 55 ? "Steady" : freshScore >= 40 ? "Ease in" :
             "Recover")
          : "Fresh start",
        detail: "No sessions logged yet, so readiness starts at a " +
          "neutral 75" +
          (health.used
            ? ", adjusted by imported health data (bounded " +
              "-12 to +6): " + health.parts.join(" · ") +
              " (" + signed(health.delta) + " total)"
            : "") +
          ". Log how sessions feel (easy / just right / " +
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
    if (health.used) {
      score += health.delta;
      parts.push("imported health, bounded -12 to +6: " +
        health.parts.join(" · ") + " (" + signed(health.delta) +
        " total)");
    }
    score = clamp(Math.round(score), 5, 98);
    return { id: "readiness", label: "Readiness", score: score,
      verdict: score >= 85 ? "Primed" : score >= 70 ? "Ready" :
        score >= 55 ? "Steady" : score >= 40 ? "Ease in" : "Recover",
      detail: parts.join(" · ") + ". Capped 5–98. Hard sessions and " +
        "high soreness pull it down; rest days and improving " +
        "benchmarks lift it." +
        (health.used
          ? " Health data only tempers this score — it never " +
            "overrides soreness or changes the session by itself."
          : "") };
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
      verdict: "Level " + level.displayLevel,
      detail: xpGainedLabel(level) + ". The ring fills as you earn " +
        "XP through Level " + level.displayLevel + "; " +
        "suggested sessions earn full XP, extras earn 25%." };
  }

  function todayRings(state, todayIso) {
    return [readinessRing(state, todayIso),
      effortRing(state, todayIso), progressRing(state)];
  }


  /* ---------------- small polish (roadmap step 4) ----------------
   * Optional Watch-form search, NoiseFit Phase 2 contributor/goal
   * tiles, and the 12-week consistency calendar. All derived from
   * existing logs/health days — nothing new is stored or synced. */

  /* YouTube *search* (never a guessed video id) for an exercise's
   * form. The guide itself stays offline; this link is optional and
   * only rendered inside an opened Today guide. */
  function exerciseFormSearchUrl(name) {
    var clean = String(name == null ? "" : name)
      .replace(/\s+/g, " ").trim();
    if (!clean) return null;
    return "https://www.youtube.com/results?search_query=" +
      encodeURIComponent(clean + " exercise form");
  }

  /* Readiness contributors, one compact tile each: sleep (imported,
   * last night only — same window the readiness nudge uses),
   * soreness and felt effort from the latest log, and recovery gap.
   * Missing data reads as missing ("—"), never as a made-up value. */
  function readinessContributors(state, todayIso) {
    var last = latestWorkoutBefore(state, addDays(todayIso, 1));
    var sleepDay = null;
    healthDaysOf(state).forEach(function (d) {
      if (d && d.sleep_min != null && d.date <= todayIso &&
          diffDays(d.date, todayIso) <= 1 &&
          (!sleepDay || d.date >= sleepDay.date)) {
        sleepDay = d;
      }
    });
    var sleep;
    if (sleepDay) {
      var hours = sleepDay.sleep_min / 60;
      sleep = {
        id: "sleep", label: "Sleep",
        value: (Math.round(hours * 10) / 10) + " h",
        detail: sleepDay.sleep_quality != null
          ? "Quality " + sleepDay.sleep_quality + "% · last night"
          : "Last night, imported",
        tone: hours >= 7 ? "good" : hours >= 6 ? "steady" : "watch"
      };
    } else {
      sleep = { id: "sleep", label: "Sleep", value: "—",
        detail: "No sleep import yet", tone: "neutral" };
    }
    var soreness, effort, recovery;
    if (!last) {
      soreness = { id: "soreness", label: "Soreness", value: "—",
        detail: "Log a session to learn", tone: "neutral" };
      effort = { id: "effort", label: "Last effort", value: "—",
        detail: "No session logged yet", tone: "neutral" };
      recovery = { id: "recovery", label: "Recovery", value: "Fresh",
        detail: "Nothing to recover from", tone: "neutral" };
    } else {
      var sore = clamp(Math.round(Number(last.soreness || 0)), 0, 3);
      soreness = { id: "soreness", label: "Soreness",
        value: ["None", "Low", "Moderate", "High"][sore],
        detail: "After " + formatDate(last.date),
        tone: sore === 0 ? "good" : sore === 1 ? "steady" : "watch" };
      effort = { id: "effort", label: "Last effort",
        value: feltLabel(last.felt),
        detail: formatDate(last.date),
        tone: last.felt === "easy" ? "good" :
          last.felt === "hard" ? "watch" : "steady" };
      var gap = Math.max(0, diffDays(last.date, todayIso));
      recovery = { id: "recovery", label: "Recovery",
        value: gap === 0 ? "Today" :
          gap + (gap === 1 ? " day" : " days"),
        detail: gap === 0 ? "Trained today" :
          gap <= 3 ? "Since last session" :
            "Long gap — return gently",
        tone: gap === 0 ? "steady" : gap <= 3 ? "good" : "watch" };
    }
    return [sleep, soreness, effort, recovery];
  }

  /* Weekly goals (Mon–Sun, future-dated logs never count early):
   * sessions vs 4, distance vs profile weekly km (10 km until set,
   * matching the Effort ring), tendon/isometric vs 1. */
  function weeklyGoalTiles(state, todayIso) {
    var monday = mondayOf(todayIso);
    var week = ((state && state.workouts) || []).filter(function (w) {
      return w && w.date >= monday && w.date <= todayIso;
    });
    var km = round1(week.reduce(function (sum, w) {
      return sum + (Number(w.distance_km) || 0);
    }, 0));
    var profileKm = Number(state && state.profile &&
      state.profile.current_weekly_km) || 0;
    var kmTarget = profileKm > 0 ? profileKm : 10;
    var tendon = week.filter(function (w) {
      var cats = sessionCategories(w);
      return cats.indexOf("tendon") !== -1 ||
        cats.indexOf("isometrics") !== -1;
    }).length;
    function tile(id, label, value, target, unit, detail) {
      return { id: id, label: label, value: value, target: target,
        unit: unit, detail: detail,
        percent: target > 0
          ? clamp(Math.round(value / target * 100), 0, 100) : 0,
        done: value >= target };
    }
    return [
      tile("sessions", "Sessions", week.length, 4, "",
        "Mon–Sun, extras included"),
      tile("distance", "Distance", km, kmTarget, "km",
        profileKm > 0 ? "Your profile weekly km"
          : "Set weekly km in profile"),
      tile("tendon", "Tendon", tendon, 1, "",
        tendon >= 1 ? "Tendon work done" : "One session this week")
    ];
  }

  /* Consistency calendar: the last N Monday-start weeks (default
   * 12), one cell per day. A day is a suggested "session" day when
   * a log claimed a sequence slot (completedSessions assignments,
   * so legacy logs count too), an "extra" day when only extra/
   * manual work was logged, "both" when the two share a day, and
   * "rest" when nothing was logged. Days after today are "future",
   * never rest. Week summaries give the same story as text. */
  function consistencyCalendar(state, todayIso, weeks) {
    var count = clamp(Math.round(Number(weeks) || 12), 1, 26);
    var assignments = completedSessions(state).assignments;
    var byDate = {};
    ((state && state.workouts) || []).forEach(function (w, index) {
      if (!w || !w.date) return;
      var day = byDate[w.date] ||
        (byDate[w.date] = { sessions: 0, extras: 0 });
      if (assignments[index] != null) day.sessions += 1;
      else day.extras += 1;
    });
    var firstMonday = addDays(mondayOf(todayIso), -7 * (count - 1));
    var outWeeks = [];
    var totals = { sessionDays: 0, extraDays: 0, bothDays: 0,
      activeDays: 0, restDays: 0 };
    for (var wi = 0; wi < count; wi++) {
      var weekStart = addDays(firstMonday, 7 * wi);
      var days = [];
      var summary = { sessions: 0, extras: 0, rest: 0 };
      for (var di = 0; di < 7; di++) {
        var date = addDays(weekStart, di);
        var logged = byDate[date] || { sessions: 0, extras: 0 };
        var kind, label;
        if (date > todayIso) {
          kind = "future"; label = "Upcoming";
        } else if (logged.sessions > 0 && logged.extras > 0) {
          kind = "both"; label = "Session + extra";
          summary.sessions += 1; summary.extras += 1;
          totals.bothDays += 1; totals.activeDays += 1;
        } else if (logged.sessions > 0) {
          kind = "session"; label = "Session";
          summary.sessions += 1;
          totals.sessionDays += 1; totals.activeDays += 1;
        } else if (logged.extras > 0) {
          kind = "extra"; label = "Extra workout";
          summary.extras += 1;
          totals.extraDays += 1; totals.activeDays += 1;
        } else {
          kind = "rest";
          label = date === todayIso ? "No log yet today" : "Rest";
          summary.rest += 1; totals.restDays += 1;
        }
        days.push({ date: date, kind: kind, label: label,
          sessions: logged.sessions, extras: logged.extras,
          today: date === todayIso });
      }
      outWeeks.push({ weekStart: weekStart, days: days,
        summary: summary,
        summaryLabel: "Week of " + dayMonthLabel(weekStart) + ": " +
          summary.sessions + (summary.sessions === 1
            ? " session day, " : " session days, ") +
          summary.extras + (summary.extras === 1
            ? " extra day, " : " extra days, ") +
          summary.rest + (summary.rest === 1
            ? " rest day" : " rest days") });
    }
    return { weeks: outWeeks, totals: totals,
      start: firstMonday, end: addDays(firstMonday, 7 * count - 1) };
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

  /* Insight dismissal identity: date + exact insight copy. Clearing
   * hides that insight on this device across reloads; a new day or
   * changed insight has a different identity and returns. A small
   * deterministic hash keeps the device-local value compact. */
  function insightIdentity(todayIso, insight) {
    var text = String(todayIso || "") + "|" +
      String(insight && insight.sentence || "") + "|" +
      String(insight && insight.why || "");
    var hash = 5381;
    for (var i = 0; i < text.length; i++) {
      hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
    }
    return String(todayIso || "") + ":" + hash.toString(36);
  }

  function shouldShowInsight(dismissedIdentity, identity) {
    return !identity || dismissedIdentity !== identity;
  }

  /* ---------------- reminders + morning summary ----------------
   * Roadmap step 2. Settings are DEVICE-LOCAL only (never in synced
   * state, never exported): a reminder time/permission belongs to
   * this phone/browser, not the account, so another device signing
   * in must not inherit a notification it never granted. The
   * screens layer stores them under REMINDER_SETTINGS_KEY and
   * mirrors a copy to IndexedDB so the service worker's periodic
   * sync (where the browser offers it) can check due-ness while
   * the app is closed; sw.js mirrors reminderDue's rules.
   *
   * Honest limits, by design: there is no push server, so nothing
   * here can guarantee a background notification. Checks run when
   * the app opens/returns to the foreground, on a timer while it
   * is open, and on periodic background sync where available
   * (browser-controlled timing). Anti-spam: at most one reminder
   * per day (an explicit snooze may re-arm one, capped), only
   * inside a window after the chosen time so a late-night open
   * never fires a stale morning nag, and never after today's
   * suggested session is already completed. */
  var REMINDER_SETTINGS_KEY = "ironpulse.reminderSettings";
  var MORNING_SUMMARY_DISMISSED_KEY =
    "ironpulse.morningSummaryDismissed";
  var REMINDER_DEFAULT_TIME = "07:00";
  var REMINDER_WINDOW_MINUTES = 360; /* 6h catch-up window */
  var REMINDER_MAX_SNOOZES_PER_DAY = 2;

  function cleanReminderTime(value) {
    var match = /^([01]\d|2[0-3]):([0-5]\d)$/
      .exec(String(value == null ? "" : value).trim());
    return match ? match[1] + ":" + match[2] : null;
  }

  function cleanIsoDay(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))
      ? String(value) : null;
  }

  function sanitiseReminderSettings(raw) {
    raw = raw && typeof raw === "object" && !Array.isArray(raw)
      ? raw : {};
    var snoozedUntil = Number(raw.snoozedUntil) || 0;
    var updatedAt = Number(raw.updatedAt) || 0;
    return {
      enabled: raw.enabled === true,
      time: cleanReminderTime(raw.time) || REMINDER_DEFAULT_TIME,
      lastNotifiedDate: cleanIsoDay(raw.lastNotifiedDate),
      snoozedUntil: snoozedUntil > 0 ? snoozedUntil : null,
      snoozeDate: cleanIsoDay(raw.snoozeDate),
      snoozeCount: clamp(Math.round(Number(raw.snoozeCount) || 0),
        0, REMINDER_MAX_SNOOZES_PER_DAY),
      updatedAt: updatedAt > 0 ? updatedAt : 0
    };
  }

  function reminderDueAt(settings, isoDay) {
    var parts = settings.time.split(":");
    var due = parseISODate(isoDay);
    due.setHours(Number(parts[0]), Number(parts[1]), 0, 0);
    return due.getTime();
  }

  /* Pure due decision. `now` is a Date or epoch ms; options may
   * carry completedToday (today's suggested session already done —
   * the reveal lock — so a reminder would only nag). */
  function reminderDue(rawSettings, now, options) {
    var settings = sanitiseReminderSettings(rawSettings);
    var nowMs = now instanceof Date ? now.getTime()
      : (now != null ? Number(now) : Date.now());
    var date = toISODate(new Date(nowMs));
    var dueAt = reminderDueAt(settings, date);
    var endOfDay = parseISODate(date);
    endOfDay.setHours(23, 59, 59, 999);
    var windowEndsAt = Math.min(
      dueAt + REMINDER_WINDOW_MINUTES * 60000, endOfDay.getTime());
    /* An explicit same-day snooze extends the window a little past
     * its end, so snoozing near the window edge still re-reminds
     * once instead of silently expiring. */
    if (settings.snoozeDate === date && settings.snoozedUntil) {
      windowEndsAt = Math.max(windowEndsAt, Math.min(
        settings.snoozedUntil + 30 * 60000, endOfDay.getTime()));
    }
    function verdict(due, reason) {
      return { due: due, reason: reason, date: date, dueAt: dueAt,
        windowEndsAt: windowEndsAt };
    }
    if (!settings.enabled) return verdict(false, "disabled");
    if (settings.lastNotifiedDate === date) {
      return verdict(false, "already-notified");
    }
    if (options && options.completedToday) {
      return verdict(false, "completed");
    }
    if (settings.snoozedUntil && settings.snoozedUntil > nowMs) {
      return verdict(false, "snoozed");
    }
    if (nowMs < dueAt) return verdict(false, "before-time");
    if (nowMs > windowEndsAt) return verdict(false, "window-passed");
    return verdict(true, "due");
  }

  /* Next moment a check could fire, for the in-app timer and the
   * settings status line. Null when reminders are off. */
  function nextReminderAt(rawSettings, now, options) {
    var settings = sanitiseReminderSettings(rawSettings);
    if (!settings.enabled) return null;
    var nowMs = now instanceof Date ? now.getTime()
      : (now != null ? Number(now) : Date.now());
    var check = reminderDue(settings, nowMs, options);
    if (check.due) return nowMs;
    var candidate = Math.max(check.dueAt, settings.snoozedUntil || 0);
    if (candidate > nowMs && check.reason !== "already-notified" &&
        check.reason !== "completed" &&
        check.reason !== "window-passed") {
      return candidate;
    }
    var tomorrow = reminderDueAt(settings, addDays(check.date, 1));
    return Math.max(tomorrow, settings.snoozedUntil || 0);
  }

  /* Explicit snooze. Re-arms today's reminder once after the delay
   * (clearing lastNotifiedDate) — the athlete asked, so this is
   * not spam — but capped per day: past the cap, snooze means
   * "not again today" and parks until tomorrow's reminder time. */
  function snoozeReminder(rawSettings, now, minutes) {
    var settings = sanitiseReminderSettings(rawSettings);
    var nowMs = now instanceof Date ? now.getTime()
      : (now != null ? Number(now) : Date.now());
    var date = toISODate(new Date(nowMs));
    var delay = clamp(Math.round(Number(minutes) || 60), 5, 1440);
    var count = settings.snoozeDate === date ? settings.snoozeCount : 0;
    settings.updatedAt = nowMs;
    settings.snoozeDate = date;
    if (count >= REMINDER_MAX_SNOOZES_PER_DAY) {
      settings.snoozeCount = count;
      settings.lastNotifiedDate = date;
      settings.snoozedUntil =
        reminderDueAt(settings, addDays(date, 1));
      return settings;
    }
    settings.snoozeCount = count + 1;
    settings.snoozedUntil = nowMs + delay * 60000;
    if (settings.lastNotifiedDate === date) {
      settings.lastNotifiedDate = null;
    }
    return settings;
  }

  function shouldShowMorningSummary(dismissedDate, todayIso) {
    return dismissedDate !== todayIso;
  }

  /* Concise morning summary, derived only from existing state:
   * today's session (or the completed one during the reveal
   * lock), readiness, streak, yesterday, and the next unlock.
   * Also carries the notification title/body so the card and the
   * reminder always say the same thing. */
  function morningSummary(state, todayIso, now) {
    var reveal = todayReveal(state, now);
    var session = pendingSession(state, todayIso);
    var readiness = readinessRing(state, todayIso);
    var streak = currentStreak(state, todayIso);
    var yesterdayIso = addDays(todayIso, -1);
    var yesterdayWorkouts = ((state && state.workouts) || [])
      .filter(function (w) { return w.date === yesterdayIso; });
    var yesterday;
    if (yesterdayWorkouts.length === 1) {
      var only = yesterdayWorkouts[0];
      yesterday = only.title || "Workout logged";
      if (Number(only.distance_km) > 0) {
        yesterday += " · " + round1(Number(only.distance_km)) + " km";
      } else if (Number(only.duration_min) > 0) {
        yesterday += " · " + Math.round(Number(only.duration_min)) +
          " min";
      }
    } else if (yesterdayWorkouts.length > 1) {
      var km = round1(yesterdayWorkouts.reduce(function (sum, w) {
        return sum + (Number(w.distance_km) || 0);
      }, 0));
      var mins = Math.round(yesterdayWorkouts.reduce(function (sum, w) {
        return sum + (Number(w.duration_min) || 0);
      }, 0));
      yesterday = yesterdayWorkouts.length + " workouts" +
        (km > 0 ? " · " + km + " km"
          : mins > 0 ? " · " + mins + " min" : "");
    } else {
      yesterday = (state && state.workouts && state.workouts.length)
        ? "No log — your session waited"
        : "No log yet — Session 1 waits";
    }
    var locked = !!reveal.locked;
    var sessionLabel = locked
      ? "Session " + reveal.completedIndex + " complete"
      : "Session " + session.sessionIndex + " · Cycle " + session.cycle;
    var sessionTitle = locked
      ? (reveal.workout.title || session.title)
      : session.title;
    var nextUnlock = locked
      ? "Session " + reveal.pendingIndex +
        " unlocks 11:59 pm tonight"
      : "Session " + (session.sessionIndex + 1) +
        " reveals 11:59 pm after you log Session " +
        session.sessionIndex;
    var streakLabel = streak > 0 ? streak + "-day streak" : "No streak yet";
    return {
      date: todayIso,
      locked: locked,
      sessionLabel: sessionLabel,
      sessionTitle: sessionTitle,
      readinessScore: readiness.score,
      readinessVerdict: readiness.verdict,
      streak: streak,
      streakLabel: streakLabel,
      yesterday: yesterday,
      nextUnlock: nextUnlock,
      notificationTitle: locked
        ? "IronPulse · Session " + reveal.completedIndex + " done"
        : "IronPulse · Session " + session.sessionIndex,
      notificationBody: sessionTitle + " · Readiness " +
        readiness.score + " (" + readiness.verdict + ") · " +
        streakLabel + ". Yesterday: " + yesterday + "."
    };
  }

  /* One Today briefing merges the old morning summary + insight:
   * a single sentence, yesterday line and optional Why. It never
   * repeats readiness/streak chips (rings/header own those) or
   * workout detail (session card owns exercises/duration). */
  function todayBriefing(state, todayIso, session, rings, reveal, now) {
    var summary = morningSummary(state, todayIso, now);
    var insight = todayInsight(state, todayIso, session, rings);
    if (reveal && reveal.locked) {
      insight = {
        sentence: "Session " + reveal.completedIndex +
          " logged — recovery is the training now. Your next " +
          "session unlocks at 11:59 pm tonight.",
        why: "One suggested session a day keeps tendons and " +
          "recovery ahead of ambition. Extra workouts are still " +
          "welcome from Log; they just do not advance the plan."
      };
    }
    return {
      date: todayIso,
      sentence: insight.sentence,
      why: insight.why,
      yesterday: summary.yesterday,
      identity: insightIdentity(todayIso, insight)
    };
  }

  /* Morning-only: before local noon, unless cleared today via
   * either legacy dismissal (morning summary date or insight
   * identity), so an earlier clear is honoured after merging. */
  function shouldShowTodayBriefing(dismissedDate, dismissedIdentity,
      briefing, now) {
    if (!briefing) return false;
    var when = now instanceof Date ? now : new Date(now || Date.now());
    if (when.getHours() >= 12) return false;
    if (!shouldShowMorningSummary(dismissedDate, briefing.date)) {
      return false;
    }
    return shouldShowInsight(dismissedIdentity, briefing.identity);
  }

  var MAX_SETS = 10;

  /* Pure decision, exported for tests: onboarding shows only for an
   * essentially empty profile with no skip on record. */
  function shouldShowProfileOnboarding(profile, dismissed) {
    return profileIsEmpty(profile) && !dismissed;
  }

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

  /* ---------------- sync document size guard ----------------
   * Firestore caps one document at 1 MiB and IronPulse syncs the
   * whole state as one document (users/{uid}). Estimate the JSON
   * size so the UI can warn long before sync starts failing.
   * Migration path when this ever bites: split workouts into a
   * users/{uid}/workouts subcollection (needs new Firestore rules
   * + a schemaVersion bump) — see docs/data-model.md. */
  var SYNC_DOC_LIMIT_BYTES = 1024 * 1024;
  var SYNC_WARN_RATIO = 0.7;
  var SYNC_CRITICAL_RATIO = 0.9;

  function estimateStateBytes(state) {
    var json;
    try { json = JSON.stringify(state) || ""; } catch (e) { return 0; }
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(json).length;
    }
    return unescape(encodeURIComponent(json)).length;
  }

  function syncSizeStatus(state) {
    var bytes = estimateStateBytes(state);
    var ratio = bytes / SYNC_DOC_LIMIT_BYTES;
    return {
      bytes: bytes,
      limitBytes: SYNC_DOC_LIMIT_BYTES,
      ratio: ratio,
      percent: Math.round(ratio * 100),
      level: ratio >= SYNC_CRITICAL_RATIO ? "critical"
        : ratio >= SYNC_WARN_RATIO ? "warn" : "ok"
    };
  }


  var api = {
    clamp: clamp,
    round1: round1,
    round2: round2,
    BODY_WEIGHT_MIN_KG: BODY_WEIGHT_MIN_KG,
    BODY_WEIGHT_MAX_KG: BODY_WEIGHT_MAX_KG,
    cleanBodyWeight: cleanBodyWeight,
    formatBodyWeight: formatBodyWeight,
    sanitiseBodyMetric: sanitiseBodyMetric,
    HEALTH_FIELDS: HEALTH_FIELDS,
    HEALTH_MAX_DAYS: HEALTH_MAX_DAYS,
    HEALTH_MAX_IMPORT_ROWS: HEALTH_MAX_IMPORT_ROWS,
    parseHealthDate: parseHealthDate,
    cleanHealthSource: cleanHealthSource,
    cleanHealthValue: cleanHealthValue,
    normaliseHealthRecord: normaliseHealthRecord,
    mergeHealthDays: mergeHealthDays,
    sanitiseHealthDays: sanitiseHealthDays,
    healthDaysOf: healthDaysOf,
    parseHealthImport: parseHealthImport,
    applyHealthImport: applyHealthImport,
    formatHealthValue: formatHealthValue,
    healthSummary: healthSummary,
    healthReadinessAdjustment: healthReadinessAdjustment,
    pad2: pad2,
    toISODate: toISODate,
    parseISODate: parseISODate,
    addDays: addDays,
    diffDays: diffDays,
    mondayOf: mondayOf,
    formatDate: formatDate,
    escapeHtml: escapeHtml,
    isChristmasSeason: isChristmasSeason,
    FIRST_RUN_KEY: FIRST_RUN_KEY,
    FIRST_RUN_STEPS: FIRST_RUN_STEPS,
    shouldShowFirstRun: shouldShowFirstRun,
    TOUR_KEY: TOUR_KEY,
    APP_VIEWS: APP_VIEWS,
    viewFromHash: viewFromHash,
    hashForView: hashForView,
    LOG_DRAFT_KEY: LOG_DRAFT_KEY,
    sanitiseLogDraft: sanitiseLogDraft,
    logDraftHasContent: logDraftHasContent,
    INSIGHT_DISMISSED_KEY: INSIGHT_DISMISSED_KEY,
    TOUR_STEPS: TOUR_STEPS,
    shouldShowTour: shouldShowTour,
    disclosureHtml: disclosureHtml,
    firstRunStepsHtml: firstRunStepsHtml,
    categoryLabel: categoryLabel,
    MAX_ATHLETE_NAME: MAX_ATHLETE_NAME,
    PHOTO_MAX_DIM: PHOTO_MAX_DIM,
    PHOTO_MAX_BYTES: PHOTO_MAX_BYTES,
    AVATARS: AVATARS,
    DEFAULT_AVATAR_ID: DEFAULT_AVATAR_ID,
    cleanAthleteName: cleanAthleteName,
    headerNameFit: headerNameFit,
    headerXpFit: headerXpFit,
    avatarById: avatarById,
    isValidAvatarId: isValidAvatarId,
    photoDataUrlBytes: photoDataUrlBytes,
    isValidAvatarPhoto: isValidAvatarPhoto,
    sanitiseProfile: sanitiseProfile,
    mergeProfileFields: mergeProfileFields,
    profileHasIdentity: profileHasIdentity,
    profileIsEmpty: profileIsEmpty,
    profileSummary: profileSummary,
    runnerFigure: runnerFigure,
    strengthFigure: strengthFigure,
    finisherFigure: finisherFigure,
    avatarSvg: avatarSvg,
    exerciseByName: exerciseByName,
    isDistanceRun: isDistanceRun,
    SET_CAPS: SET_CAPS,
    cleanSetNumber: cleanSetNumber,
    sanitiseSet: sanitiseSet,
    runTotals: runTotals,
    deriveWorkoutTotals: deriveWorkoutTotals,
    SESSION_KEYS: SESSION_KEYS,
    cleanSessionKey: cleanSessionKey,
    cleanSessionIndex: cleanSessionIndex,
    workoutMatchesSession: workoutMatchesSession,
    sessionLogged: sessionLogged,
    sanitiseWorkout: sanitiseWorkout,
    formatPace: formatPace,
    normaliseExerciseName: normaliseExerciseName,
    titleCaseName: titleCaseName,
    matchExerciseName: matchExerciseName,
    quickSuggestions: quickSuggestions,
    duplicateExercise: duplicateExercise,
    quickLineContext: quickLineContext,
    applyQuickSuggestion: applyQuickSuggestion,
    isPartialQuickName: isPartialQuickName,
    BODYWEIGHT_HINTS: BODYWEIGHT_HINTS,
    cloneSets: cloneSets,
    zipWeightReps: zipWeightReps,
    parseNumberList: parseNumberList,
    parseQuickSets: parseQuickSets,
    parseQuickEntry: parseQuickEntry,
    voiceNumberWords: voiceNumberWords,
    voicePreprocess: voicePreprocess,
    voiceCorrectExerciseName: voiceCorrectExerciseName,
    voiceToQuickEntry: voiceToQuickEntry,
    voiceBestAlternative: voiceBestAlternative,
    emptyState: emptyState,
    normaliseState: normaliseState,
    stateHasData: stateHasData,
    computeBmi: computeBmi,
    setsOf: setsOf,
    TEMPLATES: TEMPLATES,
    recoverySwapSession: recoverySwapSession,
    isTestWeek: isTestWeek,
    testDaySession: testDaySession,
    scheduledSessionInfo: scheduledSessionInfo,
    SESSION_TITLE_TO_KEY: SESSION_TITLE_TO_KEY,
    sessionKeyForTitle: sessionKeyForTitle,
    completedSessions: completedSessions,
    pendingSessionIndex: pendingSessionIndex,
    latestWorkoutBefore: latestWorkoutBefore,
    adaptationForPending: adaptationForPending,
    adaptationFor: adaptationFor,
    SUBSTITUTIONS: SUBSTITUTIONS,
    round5: round5,
    scaleValue: scaleValue,
    prescriptionSuffix: prescriptionSuffix,
    prescriptionFor: prescriptionFor,
    SPEED_WORK: SPEED_WORK,
    adaptExercise: adaptExercise,
    adaptSession: adaptSession,
    scaleSession: scaleSession,
    isTestWorkout: isTestWorkout,
    extractBenchmark: extractBenchmark,
    benchmarkTests: benchmarkTests,
    pctChange: pctChange,
    benchmarkComparison: benchmarkComparison,
    signed: signed,
    benchmarkAdjustment: benchmarkAdjustment,
    applyBenchmarkToSession: applyBenchmarkToSession,
    nextTestSession: nextTestSession,
    nextTestDate: nextTestDate,
    sessionForIndex: sessionForIndex,
    pendingSession: pendingSession,
    todayReveal: todayReveal,
    schedule: schedule,
    weekSchedule: weekSchedule,
    sessionForDate: sessionForDate,
    feltLabel: feltLabel,
    xpForWorkout: xpForWorkout,
    dominantExerciseCategory: dominantExerciseCategory,
    effectiveWorkoutCategory: effectiveWorkoutCategory,
    sessionCategories: sessionCategories,
    countSessionsWith: countSessionsWith,
    totalDistanceKm: totalDistanceKm,
    currentStreak: currentStreak,
    longestStreak: longestStreak,
    badges: badges,
    EXTRA_XP_RATE: EXTRA_XP_RATE,
    EXTRA_XP_DAILY_CAP: EXTRA_XP_DAILY_CAP,
    MAX_BASE_XP: MAX_BASE_XP,
    PRESTIGE_XP_STEP: PRESTIGE_XP_STEP,
    baseXpForWorkout: baseXpForWorkout,
    workoutOrderKey: workoutOrderKey,
    suggestedSessionForDate: suggestedSessionForDate,
    xpBreakdown: xpBreakdown,
    totalXp: totalXp,
    romanNumeral: romanNumeral,
    levelForXp: levelForXp,
    LEVEL_BLOCK_SIZE: LEVEL_BLOCK_SIZE,
    levelReveal: levelReveal,
    xpGainedLabel: xpGainedLabel,
    weeklyQuests: weeklyQuests,
    weeklyDistance: weeklyDistance,
    DISTANCE_RANGES: DISTANCE_RANGES,
    distanceRangeById: distanceRangeById,
    monthStartOf: monthStartOf,
    addMonths: addMonths,
    monthLabel: monthLabel,
    dayMonthLabel: dayMonthLabel,
    distanceSeries: distanceSeries,
    trainingMix: trainingMix,
    latestWorkout: latestWorkout,
    readinessRing: readinessRing,
    effortRing: effortRing,
    progressRing: progressRing,
    todayRings: todayRings,
    exerciseFormSearchUrl: exerciseFormSearchUrl,
    readinessContributors: readinessContributors,
    weeklyGoalTiles: weeklyGoalTiles,
    consistencyCalendar: consistencyCalendar,
    todayInsight: todayInsight,
    insightIdentity: insightIdentity,
    shouldShowInsight: shouldShowInsight,
    REMINDER_SETTINGS_KEY: REMINDER_SETTINGS_KEY,
    MORNING_SUMMARY_DISMISSED_KEY: MORNING_SUMMARY_DISMISSED_KEY,
    REMINDER_DEFAULT_TIME: REMINDER_DEFAULT_TIME,
    REMINDER_WINDOW_MINUTES: REMINDER_WINDOW_MINUTES,
    REMINDER_MAX_SNOOZES_PER_DAY: REMINDER_MAX_SNOOZES_PER_DAY,
    cleanReminderTime: cleanReminderTime,
    sanitiseReminderSettings: sanitiseReminderSettings,
    reminderDue: reminderDue,
    nextReminderAt: nextReminderAt,
    snoozeReminder: snoozeReminder,
    shouldShowMorningSummary: shouldShowMorningSummary,
    morningSummary: morningSummary,
    todayBriefing: todayBriefing,
    shouldShowTodayBriefing: shouldShowTodayBriefing,
    MAX_SETS: MAX_SETS,
    shouldShowProfileOnboarding: shouldShowProfileOnboarding,
    clampSetCount: clampSetCount,
    setsForCount: setsForCount,
    exercisesExpanded: exercisesExpanded,
    exercisesSummaryLabel: exercisesSummaryLabel,
    setSummary: setSummary,
    setChipLabel: setChipLabel,
    SYNC_DOC_LIMIT_BYTES: SYNC_DOC_LIMIT_BYTES,
    SYNC_WARN_RATIO: SYNC_WARN_RATIO,
    SYNC_CRITICAL_RATIO: SYNC_CRITICAL_RATIO,
    personalRecords: personalRecords,
    estimateStateBytes: estimateStateBytes,
    syncSizeStatus: syncSizeStatus,
    CATEGORIES: CATEGORIES,
    EXERCISES: EXERCISES,
    LEVELS: LEVELS,
    BADGE_XP: BADGE_XP,
    STORAGE_KEY: STORAGE_KEY
  };

  global.IronPulseLogic = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
