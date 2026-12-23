/*
 * IronPulse screens and wiring (DOM rendering, events, storage,
 * sync bridge). All pure logic — scheduling, adaptation, XP,
 * Quick Entry parsing, benchmarks, rings — lives in js/logic.js
 * (global.IronPulseLogic) and is unit-tested in tests/.
 * Local-first: data lives in browser localStorage, shaped like
 * docs/data-model.md, and optionally syncs through Firebase
 * (js/firebase-sync.js).
 */
(function (global) {
  "use strict";

  var Logic = global.IronPulseLogic;
  if (!Logic && typeof require === "function") {
    Logic = require("./logic.js");
  }
  var clamp = Logic.clamp;
  var round1 = Logic.round1;
  var pad2 = Logic.pad2;
  var toISODate = Logic.toISODate;
  var addDays = Logic.addDays;
  var mondayOf = Logic.mondayOf;
  var formatDate = Logic.formatDate;
  var escapeHtml = Logic.escapeHtml;
  var isChristmasSeason = Logic.isChristmasSeason;
  var FIRST_RUN_KEY = Logic.FIRST_RUN_KEY;
  var FIRST_RUN_STEPS = Logic.FIRST_RUN_STEPS;
  var shouldShowFirstRun = Logic.shouldShowFirstRun;
  var TOUR_KEY = Logic.TOUR_KEY;
  var INSIGHT_DISMISSED_KEY = Logic.INSIGHT_DISMISSED_KEY;
  var APP_VIEWS = Logic.APP_VIEWS;
  var viewFromHash = Logic.viewFromHash;
  var hashForView = Logic.hashForView;
  var LOG_DRAFT_KEY = Logic.LOG_DRAFT_KEY;
  var sanitiseLogDraft = Logic.sanitiseLogDraft;
  var logDraftHasContent = Logic.logDraftHasContent;
  var TOUR_STEPS = Logic.TOUR_STEPS;
  var shouldShowTour = Logic.shouldShowTour;
  var disclosureHtml = Logic.disclosureHtml;
  var firstRunStepsHtml = Logic.firstRunStepsHtml;
  var categoryLabel = Logic.categoryLabel;
  var PHOTO_MAX_DIM = Logic.PHOTO_MAX_DIM;
  var PHOTO_MAX_BYTES = Logic.PHOTO_MAX_BYTES;
  var AVATARS = Logic.AVATARS;
  var DEFAULT_AVATAR_ID = Logic.DEFAULT_AVATAR_ID;
  var cleanAthleteName = Logic.cleanAthleteName;
  var avatarById = Logic.avatarById;
  var isValidAvatarId = Logic.isValidAvatarId;
  var photoDataUrlBytes = Logic.photoDataUrlBytes;
  var isValidAvatarPhoto = Logic.isValidAvatarPhoto;
  var sanitiseProfile = Logic.sanitiseProfile;
  var mergeProfileFields = Logic.mergeProfileFields;
  var profileHasIdentity = Logic.profileHasIdentity;
  var profileIsEmpty = Logic.profileIsEmpty;
  var profileSummary = Logic.profileSummary;
  var avatarSvg = Logic.avatarSvg;
  var exerciseByName = Logic.exerciseByName;
  var isDistanceRun = Logic.isDistanceRun;
  var cleanSetNumber = Logic.cleanSetNumber;
  var sanitiseSet = Logic.sanitiseSet;
  var runTotals = Logic.runTotals;
  var deriveWorkoutTotals = Logic.deriveWorkoutTotals;
  var cleanSessionKey = Logic.cleanSessionKey;
  var cleanSessionIndex = Logic.cleanSessionIndex;
  var workoutMatchesSession = Logic.workoutMatchesSession;
  var sessionLogged = Logic.sessionLogged;
  var sanitiseWorkout = Logic.sanitiseWorkout;
  var formatPace = Logic.formatPace;
  var normaliseExerciseName = Logic.normaliseExerciseName;
  var matchExerciseName = Logic.matchExerciseName;
  var quickSuggestions = Logic.quickSuggestions;
  var duplicateExercise = Logic.duplicateExercise;
  var quickLineContext = Logic.quickLineContext;
  var applyQuickSuggestion = Logic.applyQuickSuggestion;
  var isPartialQuickName = Logic.isPartialQuickName;
  var parseQuickSets = Logic.parseQuickSets;
  var parseQuickEntry = Logic.parseQuickEntry;
  var voiceBestAlternative = Logic.voiceBestAlternative;
  var emptyState = Logic.emptyState;
  var normaliseState = Logic.normaliseState;
  var stateHasData = Logic.stateHasData;
  var computeBmi = Logic.computeBmi;
  var BODY_WEIGHT_MIN_KG = Logic.BODY_WEIGHT_MIN_KG;
  var BODY_WEIGHT_MAX_KG = Logic.BODY_WEIGHT_MAX_KG;
  var cleanBodyWeight = Logic.cleanBodyWeight;
  var formatBodyWeight = Logic.formatBodyWeight;
  var isTestWeek = Logic.isTestWeek;
  var testDaySession = Logic.testDaySession;
  var scheduledSessionInfo = Logic.scheduledSessionInfo;
  var completedSessions = Logic.completedSessions;
  var pendingSessionIndex = Logic.pendingSessionIndex;
  var adaptationForPending = Logic.adaptationForPending;
  var adaptationFor = Logic.adaptationFor;
  var SUBSTITUTIONS = Logic.SUBSTITUTIONS;
  var adaptSession = Logic.adaptSession;
  var isTestWorkout = Logic.isTestWorkout;
  var extractBenchmark = Logic.extractBenchmark;
  var benchmarkTests = Logic.benchmarkTests;
  var benchmarkComparison = Logic.benchmarkComparison;
  var signed = Logic.signed;
  var benchmarkAdjustment = Logic.benchmarkAdjustment;
  var nextTestSession = Logic.nextTestSession;
  var nextTestDate = Logic.nextTestDate;
  var sessionForIndex = Logic.sessionForIndex;
  var pendingSession = Logic.pendingSession;
  var todayReveal = Logic.todayReveal;
  var schedule = Logic.schedule;
  var weekSchedule = Logic.weekSchedule;
  var sessionForDate = Logic.sessionForDate;
  var feltLabel = Logic.feltLabel;
  var xpForWorkout = Logic.xpForWorkout;
  var dominantExerciseCategory = Logic.dominantExerciseCategory;
  var effectiveWorkoutCategory = Logic.effectiveWorkoutCategory;
  var totalDistanceKm = Logic.totalDistanceKm;
  var currentStreak = Logic.currentStreak;
  var badges = Logic.badges;
  var EXTRA_XP_DAILY_CAP = Logic.EXTRA_XP_DAILY_CAP;
  var baseXpForWorkout = Logic.baseXpForWorkout;
  var suggestedSessionForDate = Logic.suggestedSessionForDate;
  var xpBreakdown = Logic.xpBreakdown;
  var totalXp = Logic.totalXp;
  var levelForXp = Logic.levelForXp;
  var LEVEL_BLOCK_SIZE = Logic.LEVEL_BLOCK_SIZE;
  var levelReveal = Logic.levelReveal;
  var xpGainedLabel = Logic.xpGainedLabel;
  var weeklyQuests = Logic.weeklyQuests;
  var weeklyDistance = Logic.weeklyDistance;
  var DISTANCE_RANGES = Logic.DISTANCE_RANGES;
  var distanceRangeById = Logic.distanceRangeById;
  var dayMonthLabel = Logic.dayMonthLabel;
  var distanceSeries = Logic.distanceSeries;
  var trainingMix = Logic.trainingMix;
  var readinessRing = Logic.readinessRing;
  var HEALTH_MAX_DAYS = Logic.HEALTH_MAX_DAYS;
  var healthDaysOf = Logic.healthDaysOf;
  var parseHealthImport = Logic.parseHealthImport;
  var applyHealthImport = Logic.applyHealthImport;
  var healthSummary = Logic.healthSummary;
  var healthReadinessAdjustment = Logic.healthReadinessAdjustment;
  var effortRing = Logic.effortRing;
  var progressRing = Logic.progressRing;
  var todayRings = Logic.todayRings;
  var athleteStrip = Logic.athleteStrip;
  var exerciseFormSearchUrl = Logic.exerciseFormSearchUrl;
  var readinessContributors = Logic.readinessContributors;
  var weeklyGoalTiles = Logic.weeklyGoalTiles;
  var consistencyCalendar = Logic.consistencyCalendar;
  var todayInsight = Logic.todayInsight;
  var insightIdentity = Logic.insightIdentity;
  var shouldShowInsight = Logic.shouldShowInsight;
  var REMINDER_SETTINGS_KEY = Logic.REMINDER_SETTINGS_KEY;
  var MORNING_SUMMARY_DISMISSED_KEY =
    Logic.MORNING_SUMMARY_DISMISSED_KEY;
  var sanitiseReminderSettings = Logic.sanitiseReminderSettings;
  var reminderDue = Logic.reminderDue;
  var nextReminderAt = Logic.nextReminderAt;
  var snoozeReminder = Logic.snoozeReminder;
  var shouldShowMorningSummary = Logic.shouldShowMorningSummary;
  var morningSummary = Logic.morningSummary;
  var REMINDER_MAX_SNOOZES_PER_DAY =
    Logic.REMINDER_MAX_SNOOZES_PER_DAY;
  var MAX_SETS = Logic.MAX_SETS;
  var shouldShowProfileOnboarding = Logic.shouldShowProfileOnboarding;
  var clampSetCount = Logic.clampSetCount;
  var setsForCount = Logic.setsForCount;
  var exercisesExpanded = Logic.exercisesExpanded;
  var exercisesSummaryLabel = Logic.exercisesSummaryLabel;
  var setSummary = Logic.setSummary;
  var setChipLabel = Logic.setChipLabel;
  var CATEGORIES = Logic.CATEGORIES;
  var EXERCISES = Logic.EXERCISES;
  var LEVELS = Logic.LEVELS;
  var BADGE_XP = Logic.BADGE_XP;
  var STORAGE_KEY = Logic.STORAGE_KEY;
  var personalRecords = Logic.personalRecords;
  var estimateStateBytes = Logic.estimateStateBytes;
  var syncSizeStatus = Logic.syncSizeStatus;
  var SYNC_DOC_LIMIT_BYTES = Logic.SYNC_DOC_LIMIT_BYTES;

  /* ---------------- browser app ---------------- */

  var state = emptyState();
  var todayIso = toISODate(new Date());
  /* Name suggested by the sync layer (e.g. Google displayName). Only
   * ever fills an empty name field; never saved without the athlete
   * pressing Save profile, and never overwrites a saved name. */
  var nameSuggestion = "";
  /* Profile flow: new athletes (essentially empty profile, no skip on
   * record) build their profile in a full-screen step before Today;
   * afterwards the pencil on the header avatar opens the same form in an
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
  function tourSeen() {
    try { return global.localStorage.getItem(TOUR_KEY) === "1"; }
    catch (err) { return false; }
  }
  function markTourSeen() {
    try { global.localStorage.setItem(TOUR_KEY, "1"); }
    catch (err) { /* in-session only */ }
    markFirstRunSeen();
  }
  function dismissedInsightIdentity() {
    try {
      return global.localStorage.getItem(INSIGHT_DISMISSED_KEY) || "";
    } catch (err) { return ""; }
  }
  function dismissInsight(identity) {
    try { global.localStorage.setItem(INSIGHT_DISMISSED_KEY, identity); }
    catch (err) { /* in-session render still removes the card */ }
  }
  /* ---------------- daily reminder + morning summary ----------------
   * Settings are device-local (REMINDER_SETTINGS_KEY), never in
   * synced state: permission and reminder time belong to this
   * browser. A mirror in IndexedDB lets the service worker check
   * due-ness on periodic background sync where the browser offers
   * it; SW-originated changes (notified / snoozed / turned off
   * from the notification) carry a newer updatedAt and are merged
   * back here on open/visibility. No push server exists, so this
   * is best-effort by design — checks run on open, on return to
   * the foreground, on a timer while open, and on periodic sync.
   * Permission is requested ONLY in the enable-toggle handler. */
  var reminderSettings = null;
  var reminderTimer = null;
  var reminderCheckBusy = false;
  var reminderMirrorKey = "";
  var reminderBackgroundNote = "";
  var lastReminderCheckAt = 0;

  function loadReminderSettings() {
    if (reminderSettings) return reminderSettings;
    try {
      reminderSettings = sanitiseReminderSettings(JSON.parse(
        global.localStorage.getItem(REMINDER_SETTINGS_KEY) || "null"));
    } catch (err) {
      reminderSettings = sanitiseReminderSettings(null);
    }
    return reminderSettings;
  }

  function persistReminderSettings() {
    try {
      global.localStorage.setItem(REMINDER_SETTINGS_KEY,
        JSON.stringify(reminderSettings));
    } catch (err) { /* in-session only */ }
  }

  function saveReminderSettings(settings) {
    reminderSettings = sanitiseReminderSettings(settings);
    persistReminderSettings();
    renderReminderSettings();
    scheduleReminderTimer();
    mirrorReminderToSw();
  }

  function dismissedMorningSummaryDate() {
    try {
      return global.localStorage.getItem(
        MORNING_SUMMARY_DISMISSED_KEY) || "";
    } catch (err) { return ""; }
  }

  function dismissMorningSummary(date) {
    try {
      global.localStorage.setItem(MORNING_SUMMARY_DISMISSED_KEY, date);
    } catch (err) { /* in-session render still removes the card */ }
  }

  function reminderCompletedToday() {
    return todayReveal(state, new Date()).locked;
  }

  function notificationPermission() {
    if (!("Notification" in global)) return "unsupported";
    return global.Notification.permission || "default";
  }

  /* --- IndexedDB mirror for the service worker --- */
  function reminderDb() {
    return new Promise(function (resolve, reject) {
      if (!("indexedDB" in global)) {
        reject(new Error("no indexedDB"));
        return;
      }
      var request = global.indexedDB.open("ironpulse-reminders", 1);
      request.onupgradeneeded = function () {
        request.result.createObjectStore("kv");
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error); };
    });
  }

  function idbReminderRecord() {
    return reminderDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("kv", "readonly");
        var request = tx.objectStore("kv").get("reminder");
        request.onsuccess = function () {
          resolve(request.result || null);
        };
        request.onerror = function () { reject(request.error); };
      });
    }).catch(function () { return null; });
  }

  function idbPutReminderRecord(record) {
    return reminderDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(record, "reminder");
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      });
    }).catch(function () { return false; });
  }

  function idbClearReminderRecord() {
    return reminderDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").delete("reminder");
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      });
    }).catch(function () { return false; });
  }

  /* Adopt a newer SW-written settings copy (notification snooze /
   * turn-off / already-notified) so the app and worker never fight
   * or double-notify. Returns true when local settings changed. */
  function mergeSwReminderRecord(record) {
    if (!record || !record.settings) return false;
    var incoming = sanitiseReminderSettings(record.settings);
    var current = loadReminderSettings();
    if (incoming.updatedAt > current.updatedAt) {
      reminderSettings = incoming;
      persistReminderSettings();
      renderReminderSettings();
      scheduleReminderTimer();
      return true;
    }
    return false;
  }

  /* Mirror settings + today's summary text for periodic sync.
   * Read-merge-write: a newer SW copy is adopted first, never
   * overwritten by stale local settings. Deduped by content key
   * so re-renders do not churn IndexedDB. */
  function mirrorReminderToSw() {
    if (typeof document === "undefined") return;
    var settings = loadReminderSettings();
    var summary = morningSummary(state, todayIso, new Date());
    var record = {
      settings: settings,
      summaryDate: summary.date,
      notificationTitle: summary.notificationTitle,
      notificationBody: summary.notificationBody,
      completedDate: summary.locked ? summary.date : null,
      updatedAt: Date.now()
    };
    var key = JSON.stringify([record.settings, record.summaryDate,
      record.notificationTitle, record.notificationBody,
      record.completedDate]);
    if (key === reminderMirrorKey) return;
    reminderMirrorKey = key;
    idbReminderRecord().then(function (existing) {
      if (mergeSwReminderRecord(existing)) {
        record.settings = loadReminderSettings();
        reminderMirrorKey = "";
      }
      return idbPutReminderRecord(record);
    });
  }

  function serviceWorkerRegistration() {
    if (!("serviceWorker" in global.navigator)) {
      return Promise.resolve(null);
    }
    /* .ready can hang where no worker will ever register; race it. */
    return Promise.race([
      global.navigator.serviceWorker.ready,
      new Promise(function (resolve) {
        global.setTimeout(function () { resolve(null); }, 2000);
      })
    ]).catch(function () { return null; });
  }

  /* Periodic background sync: browser-controlled timing (Chrome
   * installed PWAs; often ~12h minimum), never a guarantee. Any
   * failure just means open/foreground checks carry the reminder,
   * and the status line says so. */
  function registerPeriodicReminderSync() {
    return serviceWorkerRegistration().then(function (reg) {
      if (!reg || !reg.periodicSync) {
        reminderBackgroundNote =
          "Background checks are not available in this browser, " +
          "so the reminder fires when you open IronPulse.";
        renderReminderSettings();
        return false;
      }
      return reg.periodicSync.register("ironpulse-daily-reminder", {
        minInterval: 12 * 60 * 60 * 1000
      }).then(function () {
        reminderBackgroundNote =
          "Background checks are on where your browser allows " +
          "them; their timing is the browser's choice.";
        renderReminderSettings();
        return true;
      }).catch(function () {
        reminderBackgroundNote =
          "Background checks are not available here yet " +
          "(installed app + browser permission), so the " +
          "reminder fires when you open IronPulse.";
        renderReminderSettings();
        return false;
      });
    });
  }

  function unregisterPeriodicReminderSync() {
    reminderBackgroundNote = "";
    return serviceWorkerRegistration().then(function (reg) {
      if (reg && reg.periodicSync) {
        return reg.periodicSync
          .unregister("ironpulse-daily-reminder")
          .catch(function () {});
      }
      return null;
    });
  }

  function showReminderNotification(summary) {
    if (notificationPermission() !== "granted") {
      return Promise.resolve(false);
    }
    var options = {
      body: summary.notificationBody,
      tag: "ironpulse-daily-reminder",
      icon: "icons/icon.svg",
      badge: "icons/icon.svg",
      data: { url: "./#today" },
      actions: [
        { action: "snooze", title: "Snooze 1 hour" },
        { action: "disable", title: "Turn off" }
      ]
    };
    return serviceWorkerRegistration().then(function (reg) {
      if (reg && reg.showNotification) {
        return reg.showNotification(
          summary.notificationTitle, options)
          .then(function () { return true; })
          .catch(function () {
            /* Some browsers reject notification actions; retry
             * plain rather than losing the reminder. */
            delete options.actions;
            return reg.showNotification(
              summary.notificationTitle, options)
              .then(function () { return true; })
              .catch(function () { return false; });
          });
      }
      try {
        new global.Notification(summary.notificationTitle, {
          body: summary.notificationBody,
          tag: "ironpulse-daily-reminder"
        });
        return true;
      } catch (err) { return false; }
    });
  }

  /* One due check. Safe to call often (open, visibility, minute
   * timer, settings change): logic.reminderDue enforces
   * once-a-day, the catch-up window, snooze and completed-today
   * suppression, and lastNotifiedDate is written only after a
   * notification actually shows. */
  function checkReminder(force) {
    if (typeof document === "undefined" || reminderCheckBusy) return;
    /* Never notify over the welcome gate; the next render,
     * visibility return or minute tick checks again inside. */
    if (document.documentElement.classList.contains("gate-pending")) {
      return;
    }
    if (!force && Date.now() - lastReminderCheckAt < 30000) return;
    lastReminderCheckAt = Date.now();
    var settings = loadReminderSettings();
    if (!settings.enabled) return;
    reminderCheckBusy = true;
    idbReminderRecord().then(function (record) {
      mergeSwReminderRecord(record);
      settings = loadReminderSettings();
      var check = reminderDue(settings, new Date(), {
        completedToday: reminderCompletedToday()
      });
      if (!check.due ||
          notificationPermission() !== "granted") {
        renderReminderSettings();
        scheduleReminderTimer();
        return null;
      }
      var summary = morningSummary(state, todayIso, new Date());
      return showReminderNotification(summary).then(function (shown) {
        if (shown) {
          settings = loadReminderSettings();
          settings.lastNotifiedDate = check.date;
          settings.updatedAt = Date.now();
          saveReminderSettings(settings);
        } else {
          renderReminderSettings();
          scheduleReminderTimer();
        }
      });
    }).catch(function () {
      /* Storage/SW hiccup: next open/visibility check retries. */
    }).then(function () {
      reminderCheckBusy = false;
    });
  }

  function scheduleReminderTimer() {
    if (reminderTimer) {
      global.clearTimeout(reminderTimer);
      reminderTimer = null;
    }
    if (typeof document === "undefined") return;
    var settings = loadReminderSettings();
    if (!settings.enabled) return;
    var next = nextReminderAt(settings, new Date(), {
      completedToday: reminderCompletedToday()
    });
    if (!next) return;
    var delay = Math.min(Math.max(next - Date.now(), 1000),
      2147483647);
    reminderTimer = global.setTimeout(function () {
      reminderTimer = null;
      checkReminder(true);
    }, delay);
  }

  function formatReminderWhen(ms) {
    var when = new Date(ms);
    var day = toISODate(when) === todayIso ? "today"
      : toISODate(when) === addDays(todayIso, 1) ? "tomorrow"
      : formatDate(toISODate(when));
    return day + " at " + when.toLocaleTimeString([], {
      hour: "numeric", minute: "2-digit"
    });
  }

  function renderReminderSettings() {
    if (typeof document === "undefined") return;
    var toggle = $("reminder-enabled");
    if (!toggle) return;
    var settings = loadReminderSettings();
    var permission = notificationPermission();
    toggle.checked = settings.enabled && permission !== "denied" &&
      permission !== "unsupported";
    var timeInput = $("reminder-time");
    if (timeInput && document.activeElement !== timeInput) {
      timeInput.value = settings.time;
    }
    var snoozeBtn = $("reminder-snooze");
    var disableBtn = $("reminder-disable");
    if (snoozeBtn) snoozeBtn.disabled = !settings.enabled;
    if (disableBtn) disableBtn.disabled = !settings.enabled;
    var status = $("reminder-status");
    if (!status) return;
    var text;
    if (permission === "unsupported") {
      text = "Notifications are not supported in this browser. " +
        "The morning summary still greets you on Today.";
    } else if (!settings.enabled) {
      text = permission === "denied"
        ? "Off. Notifications are currently blocked for " +
          "IronPulse in your browser/device settings."
        : "Off. Switch on for one reminder a day at your " +
          "chosen time — permission is asked only then.";
    } else if (permission === "denied") {
      text = "On, but notifications are blocked for IronPulse " +
        "in your browser/device settings. Allow them there, " +
        "then reopen the app.";
    } else if (permission !== "granted") {
      text = "On, but permission has not been granted yet. " +
        "Switch the reminder off and on to be asked.";
    } else {
      var check = reminderDue(settings, new Date(), {
        completedToday: reminderCompletedToday()
      });
      var next = nextReminderAt(settings, new Date(), {
        completedToday: reminderCompletedToday()
      });
      if (check.reason === "already-notified") {
        text = "On · today's reminder already sent. Next " +
          formatReminderWhen(next) + ".";
      } else if (check.reason === "completed") {
        text = "On · today's session is done, so no reminder " +
          "today. Next " + formatReminderWhen(next) + ".";
      } else if (check.reason === "snoozed") {
        text = "On · snoozed until " +
          formatReminderWhen(settings.snoozedUntil) + ".";
      } else if (check.due) {
        text = "On · due now — one reminder today, then next " +
          "tomorrow at your chosen time.";
      } else {
        text = "On · next reminder " + formatReminderWhen(next) +
          " (once a day, within 6 hours of your time).";
      }
      if (reminderBackgroundNote) {
        text += " " + reminderBackgroundNote;
      }
    }
    status.textContent = text;
  }

  function disableReminder(message) {
    var settings = loadReminderSettings();
    settings.enabled = false;
    settings.updatedAt = Date.now();
    saveReminderSettings(settings);
    unregisterPeriodicReminderSync();
    if (message) toast(message);
  }

  function wireReminderSettings() {
    var toggle = $("reminder-enabled");
    if (!toggle) return;
    loadReminderSettings();
    renderReminderSettings();
    toggle.addEventListener("change", function () {
      var settings = loadReminderSettings();
      var timeInput = $("reminder-time");
      if (timeInput && timeInput.value) settings.time = timeInput.value;
      if (!toggle.checked) {
        disableReminder("Daily reminder off.");
        return;
      }
      if (notificationPermission() === "unsupported") {
        settings.enabled = false;
        settings.updatedAt = Date.now();
        saveReminderSettings(settings);
        toast("Notifications are not supported in this browser — " +
          "the morning summary still greets you on Today.", 6000);
        return;
      }
      /* The ONLY permission request in the app: this explicit
       * switch-on tap. Never on load, never on time change. */
      var ask = notificationPermission() === "granted"
        ? Promise.resolve("granted")
        : global.Notification.requestPermission();
      Promise.resolve(ask).then(function (permission) {
        settings = loadReminderSettings();
        if (timeInput && timeInput.value) {
          settings.time = timeInput.value;
        }
        settings.updatedAt = Date.now();
        if (permission === "granted") {
          settings.enabled = true;
          saveReminderSettings(settings);
          registerPeriodicReminderSync();
          toast("Daily reminder on for " + settings.time +
            " — once a day, best effort (no push server).");
          checkReminder(true);
        } else {
          settings.enabled = false;
          saveReminderSettings(settings);
          toast("Notification permission was not granted, so " +
            "the reminder stays off. You can allow it in your " +
            "browser/device settings.", 6000);
        }
      }).catch(function () {
        toggle.checked = false;
        renderReminderSettings();
      });
    });
    var timeInput = $("reminder-time");
    if (timeInput) {
      timeInput.addEventListener("change", function () {
        var settings = loadReminderSettings();
        if (!timeInput.value) {
          timeInput.value = settings.time;
          return;
        }
        settings.time = timeInput.value;
        settings.updatedAt = Date.now();
        /* Changing the time never asks for permission; if the
         * reminder is on and granted, the new time applies now. */
        saveReminderSettings(settings);
        if (settings.enabled) checkReminder(true);
      });
    }
    var snoozeBtn = $("reminder-snooze");
    if (snoozeBtn) {
      snoozeBtn.addEventListener("click", function () {
        var settings = loadReminderSettings();
        if (!settings.enabled) return;
        var snoozed = snoozeReminder(settings, new Date(), 60);
        saveReminderSettings(snoozed);
        toast(snoozed.lastNotifiedDate === todayIso &&
            snoozed.snoozeCount >=
            REMINDER_MAX_SNOOZES_PER_DAY
          ? "Snoozed — no more reminders today. Next tomorrow " +
            "at " + snoozed.time + "."
          : "Snoozed until " +
            formatReminderWhen(snoozed.snoozedUntil) + ".");
      });
    }
    var disableBtn = $("reminder-disable");
    if (disableBtn) {
      disableBtn.addEventListener("click", function () {
        disableReminder("Daily reminder off.");
      });
    }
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
  /* Run minutes/km the suggested-session prefill started with. While
   * the athlete leaves the run entries alone, the prefilled overall
   * totals stand; once an entry edit moves a total away from this
   * baseline, the edited entries become the recorded totals. */
  var prefillRunTotals = null;
  /* Mobile UX state: current hash-routed tab, and whether the log
   * form holds unsaved athlete work worth autosaving as a draft. */
  var currentView = "today";
  var logDraftDirty = false;
  var logDraftTimer = null;
  var restoringLogDraft = false;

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
          /* A cloud update must never eat a half-typed log: capture
           * the draft, rebuild against the new state, restore it. */
          var draft = logDraftDirty ? captureLogDraft() : null;
          buildLogForm(null, { keepDraft: true });
          if (draft && logDraftHasContent(draft)) restoreLogDraft(draft);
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
      },
      /* Backup export from Account & sync (same file as Stats). */
      exportData: function () { exportJsonData(); },
      /* Account deletion opt-in: wipe this device. Deliberately does
       * NOT saveState/notify sync — the account is being deleted and
       * an upload must not recreate its cloud document. */
      clearLocalData: function () { clearLocalData(); }
    };
  }

  function exportJsonData() {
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
  }

  function clearLocalData() {
    state = emptyState();
    nameSuggestion = "";
    logDraftDirty = false;
    reminderSettings = sanitiseReminderSettings(null);
    reminderMirrorKey = "";
    reminderBackgroundNote = "";
    if (reminderTimer) {
      global.clearTimeout(reminderTimer);
      reminderTimer = null;
    }
    idbClearReminderRecord();
    unregisterPeriodicReminderSync();
    try {
      var keys = [];
      for (var i = 0; i < global.localStorage.length; i++) {
        keys.push(global.localStorage.key(i));
      }
      keys.forEach(function (key) {
        if (key && (key === STORAGE_KEY ||
            key.indexOf("ironpulse.") === 0 ||
            key.indexOf("ironpulse-") === 0)) {
          global.localStorage.removeItem(key);
        }
      });
    } catch (err) { /* storage unavailable; in-memory state is cleared */ }
    if (typeof document !== "undefined") {
      buildLogForm(null);
      renderAll();
    }
  }

  function $(id) { return document.getElementById(id); }

  /* Toast with optional action (e.g. Undo after a delete/import):
   * user control means a destructive step is recoverable for a few
   * seconds, not just confirmed beforehand. */
  function toast(message, durationMs, actionLabel, actionFn) {
    var el = $("toast");
    el.textContent = "";
    var span = document.createElement("span");
    span.textContent = message;
    el.appendChild(span);
    if (actionLabel && actionFn) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toast-action";
      btn.textContent = actionLabel;
      btn.addEventListener("click", function () {
        global.clearTimeout(toast._timer);
        el.classList.add("hidden");
        actionFn();
      });
      el.appendChild(btn);
    }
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
      /* Optional external help, only inside the opened guide so
       * Today stays calm: a YouTube search for this exercise's
       * form, clearly labelled optional, new tab, no referrer. */
      var watchUrl = exerciseFormSearchUrl(ex.name);
      var watchHtml = watchUrl
        ? '<p class="guide-watch"><a href="' +
          escapeHtml(watchUrl) + '" target="_blank" ' +
          'rel="noopener noreferrer" aria-label="Watch form for ' +
          escapeHtml(ex.name) +
          ' on YouTube (optional, opens in a new tab)">' +
          '<span aria-hidden="true">▶</span> Watch form ' +
          '<span class="guide-watch-note">(optional · YouTube ' +
          "search)</span></a></p>"
        : "";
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
              watchHtml +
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
    switchView("today", true, { history: "replace" });
    var heading = $("today-heading");
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    }
    global.scrollTo({ top: 0 });
    if (message) toast(message);
    global.setTimeout(maybeStartTour, 350);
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
    renderReminderSettings();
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

  /* Auto-fit the header name inside the left column only: measured
   * shrink-to-fit so the complete name always shows on one line,
   * whatever its length, without ever pushing the exactly centred
   * Level/XP segment off screen centre. Start at 12px and shrink in
   * half-pixel steps (below the readable range only for extreme
   * names) rather than truncating or expanding across the header. */
  function fitBibName() {
    var name = $("bib-name");
    if (!name || !name.parentElement) return;
    var size = 12;
    function apply() { name.style.fontSize = size + "px"; }
    function fits() { return name.scrollWidth <= name.clientWidth + 1; }
    apply();
    while (size > 3 && !fits()) { size -= 0.5; apply(); }
    name.setAttribute("data-name-fit", size + "px");
  }
  var bibNameFitQueued = false;
  function queueFitBibName() {
    if (bibNameFitQueued) return;
    bibNameFitQueued = true;
    var run = function () { bibNameFitQueued = false; fitBibName(); };
    if (window.requestAnimationFrame) window.requestAnimationFrame(run);
    else run();
  }
  /* Auto-fit the XP line under Level N to one line inside the capped
   * centre segment: measured shrink of font size, tightening letter
   * spacing as it shrinks, never wrapping and never widening the
   * segment (exact centre + full name on the left are preserved). */
  function fitBibXp() {
    var label = $("xp-label");
    if (!label || !label.parentElement) return;
    var size = 11;
    function apply() {
      label.style.fontSize = size + "px";
      label.style.letterSpacing =
        (size >= 11 ? 0 : -0.01 - (11 - size) * 0.005) + "em";
    }
    function fits() { return label.scrollWidth <= label.clientWidth + 1; }
    apply();
    while (size > 6 && !fits()) { size -= 0.5; apply(); }
    label.setAttribute("data-xp-fit", size + "px");
  }
  var bibXpFitQueued = false;
  function queueFitBibXp() {
    if (bibXpFitQueued) return;
    bibXpFitQueued = true;
    var run = function () { bibXpFitQueued = false; fitBibXp(); };
    if (window.requestAnimationFrame) window.requestAnimationFrame(run);
    else run();
  }
  function queueFitHeader() { queueFitBibName(); queueFitBibXp(); }
  window.addEventListener("resize", queueFitHeader);
  window.addEventListener("orientationchange", queueFitHeader);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(queueFitHeader);
  }

  function renderIdentity() {
    var profile = identityProfile();
    var savedName = cleanAthleteName(profile.name);
    $("bib-avatar").innerHTML = avatarDisplayHtml(profile);
    $("bib-name").textContent = savedName || "Athlete";
    queueFitBibName();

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
    $("bib-level").textContent = "Level " + level.displayLevel;
    $("bib-streak").textContent = streak;
    $("xp-fill").style.width = level.percent + "%";
    $("xp-track").setAttribute("aria-valuenow", level.percent);
    $("xp-label").textContent = xpGainedLabel(level);
    queueFitBibXp();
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
    /* The guided tour replaces the first-run card for new athletes,
     * and once the tour is done the card would be double guidance. */
    if (tourSeen() ||
        shouldShowTour(tourSeen(), firstRunSeen(), state.workouts.length) ||
        !shouldShowFirstRun(firstRunSeen(), state.workouts.length)) {
      host.innerHTML = "";
      return;
    }
    host.innerHTML = '<article class="card first-run-card">' +
      "<h3>How IronPulse works</h3>" + firstRunStepsHtml() +
      '<button type="button" class="btn btn-ghost" id="first-run-btn">' +
      "Got it</button></article>";
    $("first-run-btn").addEventListener("click", function () {
      markFirstRunSeen();
      host.innerHTML = "";
    });
  }



  /* ---------- guided quick tour (new athletes) ---------- */
  var tourActive = false;
  var tourStepIndex = 0;
  var tourReturnFocus = null;

  function tourReducedMotion() {
    return !!(global.matchMedia &&
      global.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function clearTourHighlight() {
    document.querySelectorAll(".tour-highlight").forEach(function (el) {
      el.classList.remove("tour-highlight");
    });
  }

  function endTour(markSeen, skipSwitch) {
    if (!tourActive) return;
    tourActive = false;
    clearTourHighlight();
    var root = $("tour-root");
    if (root) root.innerHTML = "";
    document.body.classList.remove("tour-open");
    if (markSeen) markTourSeen();
    /* The tour walks the tabs; always land back on Today (without
     * adding history entries the Back button would have to unwind). */
    if (!skipSwitch) switchView("today", true, { history: "none" });
    global.scrollTo({ top: 0, behavior: "auto" });
    renderFirstRun();
    var target = (tourReturnFocus &&
        document.contains(tourReturnFocus))
      ? tourReturnFocus : $("today-heading");
    tourReturnFocus = null;
    if (target && target.focus) {
      target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    }
  }

  function showTourStep(focusCard) {
    var step = TOUR_STEPS[tourStepIndex];
    var root = $("tour-root");
    if (!step || !root) { endTour(true); return; }
    clearTourHighlight();
    /* Each step lives on its own tab. Switch and settle at the very
     * top before highlighting, so the page never jumps mid-tour and
     * the highlighted element is the only thing emphasised. */
    switchView(step.view || "today", true, { history: "none" });
    global.scrollTo({ top: 0, behavior: "auto" });
    var target = document.querySelector(step.target);
    if (target) target.classList.add("tour-highlight");
    var last = tourStepIndex === TOUR_STEPS.length - 1;
    var dots = TOUR_STEPS.map(function (_, i) {
      return '<span class="tour-dot' +
        (i === tourStepIndex ? " active" : "") +
        '" aria-hidden="true"></span>';
    }).join("");
    root.innerHTML =
      '<div class="tour-backdrop"></div>' +
      '<div class="tour-card' +
      (step.placement === "top" ? " tour-card-top" : "") +
      '" role="dialog" aria-modal="true" aria-labelledby="tour-title" ' +
      'aria-describedby="tour-text">' +
      '<p class="tour-kicker">Quick tour · ' + (tourStepIndex + 1) +
      " of " + TOUR_STEPS.length + "</p>" +
      '<h3 id="tour-title" tabindex="-1">' + escapeHtml(step.title) +
      '</h3><p id="tour-text">' + escapeHtml(step.text) + "</p>" +
      '<div class="tour-dots" aria-hidden="true">' + dots + "</div>" +
      '<div class="tour-actions">' +
      '<button type="button" class="btn btn-ghost" id="tour-skip">' +
      "Skip tour</button>" +
      (tourStepIndex > 0
        ? '<button type="button" class="btn btn-ghost" id="tour-back">' +
          "Back</button>" : "") +
      '<button type="button" class="btn btn-primary" id="tour-next">' +
      (last ? "Done" : "Next") + "</button></div></div>";
    $("tour-skip").addEventListener("click", function () {
      endTour(true);
    });
    var back = $("tour-back");
    if (back) back.addEventListener("click", function () {
      tourStepIndex -= 1; showTourStep(true);
    });
    $("tour-next").addEventListener("click", function () {
      if (last) { endTour(true); return; }
      tourStepIndex += 1; showTourStep(true);
    });
    if (focusCard) $("tour-next").focus({ preventScroll: true });
  }

  function startTour() {
    if (tourActive) return;
    tourActive = true;
    tourStepIndex = 0;
    tourReturnFocus = document.activeElement;
    document.body.classList.add("tour-open");
    switchView("today", true, { history: "none" });
    global.scrollTo({ top: 0, behavior: "auto" });
    showTourStep(true);
  }

  /* Auto-start once a new athlete actually lands inside Today:
   * gate resolved, profile onboarding finished, Today visible. */
  function maybeStartTour() {
    if (tourActive || profileOnboardingActive || profileSheetOpen) return;
    var rootEl = document.documentElement;
    if (rootEl.classList.contains("gate-pending") ||
        rootEl.classList.contains("profile-pending")) return;
    var today = $("view-today");
    if (!today || today.classList.contains("hidden")) return;
    if (!shouldShowTour(tourSeen(), firstRunSeen(),
        state.workouts.length)) return;
    startTour();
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

  function insightCardHtml(insight) {
    var identity = insightIdentity(todayIso, insight);
    if (!shouldShowInsight(dismissedInsightIdentity(), identity)) {
      return "";
    }
    return '<article class="insight-card" id="today-insight">' +
      '<div class="insight-head"><p class="insight-kicker">' +
      "✦ Insight</p>" +
      '<button type="button" class="insight-clear" ' +
      'id="insight-clear-btn" data-insight-identity="' +
      escapeHtml(identity) + '" aria-label="Clear insight" ' +
      'title="Clear insight">×</button></div>' +
      '<p class="insight-sentence">' +
      escapeHtml(insight.sentence) + "</p>" +
      disclosureHtml("today-insight-why", "Why?",
        "<p>" + escapeHtml(insight.why) + "</p>",
        disclosureOpen("today-insight-why")) +
      "</article>";
  }

  function wireInsightClear() {
    var btn = $("insight-clear-btn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      dismissInsight(btn.getAttribute("data-insight-identity") || "");
      var card = $("today-insight");
      if (card) card.remove();
      var next = $("log-today-btn") || $("log-another-btn");
      if (next) next.focus({ preventScroll: true });
    });
  }


  /* Morning summary card: session, readiness, streak, yesterday
   * and the next unlock in one compact, dismissible card. Dismissal
   * is device-local and per day — tomorrow's summary returns. */
  function morningSummaryCardHtml() {
    if (!shouldShowMorningSummary(
        dismissedMorningSummaryDate(), todayIso)) {
      return "";
    }
    var summary = morningSummary(state, todayIso, new Date());
    return '<article class="morning-summary" id="morning-summary">' +
      '<div class="morning-head"><p class="morning-kicker">' +
      "☀ Morning summary</p>" +
      '<button type="button" class="morning-clear" ' +
      'id="morning-clear-btn" data-summary-date="' +
      escapeHtml(summary.date) +
      '" aria-label="Dismiss morning summary" ' +
      'title="Dismiss for today">×</button></div>' +
      '<p class="morning-headline">' +
      escapeHtml(summary.sessionLabel) + " — " +
      escapeHtml(summary.sessionTitle) + "</p>" +
      '<div class="morning-chips">' +
      '<span class="morning-chip">Readiness ' +
      summary.readinessScore + " · " +
      escapeHtml(summary.readinessVerdict) + "</span>" +
      '<span class="morning-chip">🔥 ' +
      escapeHtml(summary.streakLabel) + "</span></div>" +
      '<p class="morning-line"><strong>Yesterday:</strong> ' +
      escapeHtml(summary.yesterday) + "</p>" +
      '<p class="morning-line"><strong>Next unlock:</strong> ' +
      escapeHtml(summary.nextUnlock) + "</p>" +
      "</article>";
  }

  function wireMorningSummaryClear() {
    var btn = $("morning-clear-btn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      dismissMorningSummary(
        btn.getAttribute("data-summary-date") || todayIso);
      var card = $("morning-summary");
      if (card) card.remove();
      var next = $("log-today-btn") || $("log-another-btn");
      if (next) next.focus({ preventScroll: true });
    });
  }

  function todayDashboardHtml(session, reveal) {
    var rings = todayRings(state, todayIso);
    var insight = todayInsight(state, todayIso, session, rings);
    if (reveal && reveal.locked) {
      /* Rings stay; the insight celebrates the finished session
       * instead of pointing at the next one before 11:59 pm. */
      insight = {
        sentence: "Session " + reveal.completedIndex +
          " logged — recovery is the training now. Your next " +
          "session unlocks at 11:59 pm tonight.",
        why: "One suggested session a day keeps tendons and " +
          "recovery ahead of ambition. Extra workouts are still " +
          "welcome from Log; they just do not advance the plan."
      };
    }
    var open = rings.filter(function (r) {
      return r.id === openRingId;
    })[0];
    var html = '<section class="today-dashboard" ' +
      'aria-label="Today at a glance">' +
      morningSummaryCardHtml() +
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
      insightCardHtml(insight) + "</section>";
    return html;
  }

  /* Auto-reveal timer: if the app is open at 11:59 pm, the next
   * session replaces the blurred completed card by itself. */
  var revealTimer = null;
  function scheduleReveal(reveal) {
    if (revealTimer) { global.clearTimeout(revealTimer); revealTimer = null; }
    if (!reveal.locked) return;
    var delay = Math.max(0, reveal.unlockAt - Date.now()) + 250;
    revealTimer = global.setTimeout(function () {
      revealTimer = null;
      todayIso = toISODate(new Date());
      renderAll();
    }, Math.min(delay, 2147483647));
  }

  function renderToday() {
    mirrorReminderToSw();
    var session = pendingSession(state, todayIso);
    var reveal = todayReveal(state, new Date());
    var loggedToday = state.workouts.some(function (w) { return w.date === todayIso; });
    scheduleReveal(reveal);
    renderFirstRun();
    if (reveal.locked) {
      /* Completed session, blurred, until 11:59 pm tonight. No
       * "Log this session" for the next session yet; rings and
       * insight stay above. Extra workouts remain loggable. */
      var done = sessionForIndex(state, reveal.completedIndex,
        todayIso, { adapt: false });
      var award = xpBreakdown(state).awards[reveal.workoutIndex];
      var xp = award ? award.xp : 0;
      $("today-session").innerHTML = todayDashboardHtml(session, reveal) +
        '<article class="card session-card session-done">' +
        '<div class="session-done-blur" aria-hidden="true">' +
        '<h3 class="session-title">' +
        escapeHtml(reveal.workout.title || done.title) + "</h3>" +
        '<p class="session-focus">' + escapeHtml(done.focus) + "</p>" +
        sessionMetaHtml(done) +
        sessionExercisesHtml(done, false) +
        "</div>" +
        '<div class="session-done-overlay" role="status">' +
        '<p class="session-done-check" aria-hidden="true">✓</p>' +
        '<p class="session-done-title">Logged successfully</p>' +
        '<p class="session-done-sub">Session ' + reveal.completedIndex +
        " complete · +" + xp + " XP gained</p>" +
        '<p class="session-done-next">Next session unlocks at ' +
        "11:59 pm tonight</p>" +
        "</div></article>" +
        '<button type="button" class="log-another-btn" ' +
        'id="log-another-btn">Log another workout</button>';
      $("log-another-btn").addEventListener("click", function () {
        buildLogForm(null);
        switchView("log");
        toast("Blank log — extra workout, plan unchanged.");
      });
      wireRingButtons();
      wireInsightClear();
      wireMorningSummaryClear();
      return;
    }
    var html = todayDashboardHtml(session, reveal) +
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
    if (loggedToday) {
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

    wireRingButtons();
    wireInsightClear();
    wireMorningSummaryClear();
    wireExerciseGuides();
  }

  function wireRingButtons() {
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
  }

  function renderWeek() {
    /* Week starts after today's pending session: the first card is
     * the following session, labelled "Next up" right away. During
     * the 11:59 pm reveal lock it is the session revealing tonight. */
    var sessions = weekSchedule(state, todayIso, new Date(), 7);
    $("week-list").innerHTML = sessions.map(function (session, index) {
      return '<article class="card day-card">' +
        '<div class="day-head"><span class="day-date">' +
        (index === 0
          ? "Next up · Session " + session.sessionIndex
          : "Session " + session.sessionIndex) +
        "</span>" +
        '<span class="chip chip-xp">+' + session.xp + " XP</span></div>" +
        "<h3>" + escapeHtml(session.title) + "</h3>" +
        '<p class="session-focus">' + escapeHtml(session.focus) + "</p>" +
        sessionMetaHtml(session) +
        (session.previewMayAdapt
          ? '<p class="adaptation-note">Preview — may adapt after ' +
            "today's session is logged.</p>" : "") +
        (session.unlocksAt
          ? '<p class="adaptation-note">Unlocks on Today at ' +
            "11:59 pm tonight.</p>" : "") +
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
        '<label>Minutes<input type="number" data-field="duration_min" min="0" max="1440" step="1" inputmode="decimal" autocomplete="off" enterkeyhint="next" placeholder="e.g. 32" value="' +
          minutes + '"></label>' +
        '<label>Kilometres<input type="number" data-field="distance_km" min="0" max="300" step="0.01" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="e.g. 4.6" value="' +
          (set.distance_km != null ? set.distance_km : "") + '"></label>' +
        '<span class="set-pace" aria-label="Pace">' + (pace || "— /km") + "</span>" +
        '<button type="button" class="btn btn-danger btn-small remove-set" aria-label="Remove set " + (index + 1) + "">✕</button>' +
        "</div>";
    } else {
      var seconds = set.duration_sec != null ? set.duration_sec
        : (set.duration_min != null ? Math.round(set.duration_min * 60) : "");
      editor = '<div class="set-editor" id="' + editorId + '"' +
        (expanded ? "" : " hidden") + ">" +
        '<label>Reps<input type="number" data-field="reps" min="0" max="1000" step="1" inputmode="numeric" autocomplete="off" enterkeyhint="next" value="' +
          (set.reps != null ? set.reps : "") + '"></label>' +
        '<label>Weight (kg)<input type="number" data-field="weight_kg" min="0" max="500" step="0.5" inputmode="decimal" autocomplete="off" enterkeyhint="next" value="' +
          (set.weight_kg != null ? set.weight_kg : "") + '"></label>' +
        '<label>Seconds<input type="number" data-field="duration_sec" min="0" max="86400" step="1" inputmode="numeric" autocomplete="off" enterkeyhint="next" value="' +
          seconds + '"></label>' +
        '<label class="set-flag"><input type="checkbox" data-flag="failure"' +
          (set.failure ? " checked" : "") + "> To failure</label>" +
        '<label class="set-flag"><input type="checkbox" data-flag="each_side"' +
          (set.each_side ? " checked" : "") + "> Weight each side</label>" +
        '<button type="button" class="btn btn-danger btn-small remove-set" aria-label="Remove set " + (index + 1) + "">✕</button>' +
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
      '<button type="button" class="btn btn-danger btn-small remove-exercise" aria-label="Remove ' + escapeHtml(known.name) + ' from this workout">✕</button></div>' +
      '<p class="muted exercise-cue-text">' + escapeHtml(known && known.cue ? known.cue : "") + "</p>" +
      '<div class="sets-count"><span class="sets-count-label" aria-hidden="true">Sets</span>' +
      '<div class="sets-stepper">' +
      '<button type="button" class="sets-dec" aria-label="One fewer set">−</button>' +
      '<input type="number" class="sets-count-input" min="1" max="' + MAX_SETS +
        '" step="1" inputmode="numeric" autocomplete="off" enterkeyhint="done" aria-label="Number of sets" value="' +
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

  /* Run minutes/kilometres currently typed into the exercise blocks. */
  function currentRunTotals() {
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
    return runTotals(exercises);
  }

  /*
   * Live overall totals: while the overall Duration/Distance fields are
   * blank or were auto-filled from run entries (data-auto), keep them in
   * step with the run minutes/kilometres typed below. A suggested-
   * session prefill (data-prefill) stands only while the run entries
   * are untouched — editing an entry (4.7 km → 3 km) moves its total
   * off the prefill baseline and the edited entries take over. The
   * moment the athlete edits an overall field by hand it stops
   * auto-updating and their value wins at save time.
   */
  function refreshAutoTotals() {
    var totals = currentRunTotals();
    [["log-duration", totals.durationMin,
      prefillRunTotals && prefillRunTotals.durationMin],
     ["log-distance", totals.distanceKm,
      prefillRunTotals && prefillRunTotals.distanceKm]]
      .forEach(function (pair) {
        var input = $(pair[0]);
        if (!input) return;
        var prefillEdited = input.getAttribute("data-prefill") === "1" &&
          Math.abs(pair[1] - (Number(pair[2]) || 0)) > 0.001;
        if (input.value === "" ||
            input.getAttribute("data-auto") === "1" || prefillEdited) {
          input.value = pair[1] > 0 ? pair[1] : "";
          input.removeAttribute("data-prefill");
          input.setAttribute("data-auto", "1");
        }
      });
  }

  /* Where an overall total came from: typed by hand, auto-filled from
   * run entries, or the untouched suggested-session prefill. */
  function totalSource(id) {
    var input = $(id);
    if (input.getAttribute("data-auto") === "1") return "auto";
    if (input.getAttribute("data-prefill") === "1") return "prefill";
    return "hand";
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

  function buildLogForm(session, options) {
    pendingLogSessionKey = session ? cleanSessionKey(session.key) : null;
    pendingLogSessionIndex = session && session.sessionIndex != null
      ? session.sessionIndex : 0;
    logCategoryTouched = false;
    $("log-date").value = todayIso;
    $("log-title").value = session ? session.title : "";
    $("log-category").innerHTML = categoryOptionsHtml(session ? session.category : "run");
    $("log-duration").value = session ? session.durationMin : "";
    $("log-distance").value = session && session.distanceKm ? session.distanceKm : "";
    /* Session-prefilled overall values are estimates, not hand-typed:
     * they stand while the run entries are untouched, but editing an
     * entry makes the edited values the recorded totals. */
    prefillRunTotals = null;
    ["log-duration", "log-distance"].forEach(function (id) {
      $(id).removeAttribute("data-auto");
      if (session) $(id).setAttribute("data-prefill", "1");
      else $(id).removeAttribute("data-prefill");
    });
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
    /* Baseline for spotting edits to the prefilled run entries. */
    if (session) prefillRunTotals = currentRunTotals();
    /* Draft lifecycle: a suggested-session prefill is unsaved work
     * worth keeping across an interruption; a blank rebuild (after
     * save/import/Log another) clears the draft, unless the caller
     * is about to restore one (init, cloud update). */
    logDraftDirty = !!session;
    if (session) saveLogDraftNow();
    else if (!(options && options.keepDraft)) clearLogDraft();
    else updateLogDraftStatus("");
  }

  /* ---------- log draft autosave (interruptions) ---------- */

  function captureLogDraft() {
    var exercises = [];
    document.querySelectorAll("#log-exercises .log-exercise")
      .forEach(function (block) {
        var name = block.querySelector(".exercise-select").value;
        var known = exerciseByName(state, name);
        exercises.push({
          name: name,
          category: known ? known.category : $("log-category").value,
          sets: readBlockSets(block)
        });
      });
    var feltEl = document.querySelector('input[name="felt"]:checked');
    return sanitiseLogDraft({
      saved_at: Date.now(),
      dirty: logDraftDirty,
      date: $("log-date").value,
      title: $("log-title").value,
      category: $("log-category").value,
      category_touched: logCategoryTouched,
      duration: $("log-duration").value,
      distance: $("log-distance").value,
      duration_source: totalSource("log-duration"),
      distance_source: totalSource("log-distance"),
      prefill_run_totals: prefillRunTotals,
      pending_session_key: pendingLogSessionKey,
      pending_session_index: pendingLogSessionIndex,
      quick_entry: $("quick-entry").value,
      felt: feltEl ? feltEl.value : "just_right",
      soreness: Number($("log-soreness").value),
      exercises_expanded: exercisesExpanded,
      exercises: exercises
    });
  }

  function updateLogDraftStatus(message) {
    var wrap = $("log-draft-status");
    if (!wrap) return;
    wrap.classList.toggle("hidden", !message);
    var text = $("log-draft-text");
    if (text) text.textContent = message || "";
  }

  function draftTimeLabel(savedAt) {
    return new Date(savedAt).toLocaleTimeString("en-GB",
      { hour: "numeric", minute: "2-digit" });
  }

  function saveLogDraftNow() {
    if (restoringLogDraft || typeof document === "undefined") return;
    if (logDraftTimer) { global.clearTimeout(logDraftTimer); logDraftTimer = null; }
    var draft = captureLogDraft();
    if (!logDraftHasContent(draft)) {
      try { global.localStorage.removeItem(LOG_DRAFT_KEY); } catch (e) {}
      updateLogDraftStatus("");
      return;
    }
    try {
      global.localStorage.setItem(LOG_DRAFT_KEY, JSON.stringify(draft));
      updateLogDraftStatus("Draft saved on this device · " +
        draftTimeLabel(draft.saved_at) +
        " — safe if you get interrupted.");
    } catch (e) {
      updateLogDraftStatus("Draft could not be saved on this device — " +
        "keep this tab open until you save the workout.");
    }
  }

  function scheduleLogDraftSave() {
    if (restoringLogDraft) return;
    logDraftDirty = true;
    if (logDraftTimer) global.clearTimeout(logDraftTimer);
    logDraftTimer = global.setTimeout(saveLogDraftNow, 250);
  }

  function clearLogDraft() {
    logDraftDirty = false;
    if (logDraftTimer) { global.clearTimeout(logDraftTimer); logDraftTimer = null; }
    try { global.localStorage.removeItem(LOG_DRAFT_KEY); } catch (e) {}
    updateLogDraftStatus("");
  }

  function restoreLogDraft(draftInput) {
    var draft = draftInput;
    if (!draft) {
      try {
        var raw = global.localStorage.getItem(LOG_DRAFT_KEY);
        draft = raw ? sanitiseLogDraft(JSON.parse(raw)) : null;
      } catch (e) { draft = null; }
    } else {
      draft = sanitiseLogDraft(draft);
    }
    if (!logDraftHasContent(draft)) {
      if (!draftInput) clearLogDraft();
      return false;
    }
    restoringLogDraft = true;
    pendingLogSessionKey = draft.pending_session_key;
    pendingLogSessionIndex = draft.pending_session_index;
    logCategoryTouched = draft.category_touched;
    prefillRunTotals = draft.prefill_run_totals;
    $("log-date").value = draft.date || todayIso;
    $("log-title").value = draft.title;
    $("log-category").innerHTML = categoryOptionsHtml(draft.category);
    $("log-duration").value = draft.duration;
    $("log-distance").value = draft.distance;
    [["log-duration", draft.duration_source],
     ["log-distance", draft.distance_source]].forEach(function (pair) {
      var input = $(pair[0]);
      input.removeAttribute("data-auto");
      input.removeAttribute("data-prefill");
      if (pair[1] === "auto") input.setAttribute("data-auto", "1");
      if (pair[1] === "prefill") input.setAttribute("data-prefill", "1");
    });
    $("log-soreness").value = String(draft.soreness);
    var felt = document.querySelector(
      'input[name="felt"][value="' + draft.felt + '"]');
    if (felt) felt.checked = true;
    $("log-exercises").innerHTML = "";
    var createdCustom = false;
    draft.exercises.forEach(function (ex) {
      createdCustom = ensureCustomExercise(ex.name, ex.category) ||
        createdCustom;
    });
    if (createdCustom) saveState();
    draft.exercises.forEach(function (ex) {
      addExerciseBlock({ name: ex.name, sets: ex.sets });
    });
    setExercisesExpanded(draft.exercises_expanded ||
      draft.exercises.length > 0);
    $("quick-entry").value = draft.quick_entry;
    renderQuickPreview();
    refreshAutoTotals();
    restoringLogDraft = false;
    logDraftDirty = true;
    updateLogDraftStatus("Draft restored — saved " +
      draftTimeLabel(draft.saved_at) +
      ". Finish it, or clear it to start blank.");
    return true;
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
    scheduleLogDraftSave();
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
    scheduleLogDraftSave();
    toast("Added " + result.entries.length +
      (result.entries.length === 1 ? " exercise" : " exercises") +
      " — tap a set chip to adjust, then save.");
  }

  /* --- Voice entry ---
   * Tap Voice, speak exercises ("Chest press 10 reps with 6 kgs"),
   * tap again to stop. Final transcripts convert to Quick Entry
   * shorthand lines appended to the box, so the athlete reviews the
   * live preview before Add to workout — nothing is added silently.
   * en-IN recognition returns up to 5 alternatives; logic scores
   * them by parse quality and corrects common Indian-accent
   * mishearings ("chess press", "squad", Hinglish numbers).
   * Interim words show in the status line only. Where the Web Speech
   * API is unavailable (runtime check — iOS Safari support varies by
   * version/context), the button explains and points at the
   * keyboard's own dictation mic instead of failing silently. */
  var voiceRecognition = null;
  var voiceListening = false;
  var voiceStopping = false;

  function speechRecognitionCtor() {
    return global.SpeechRecognition || global.webkitSpeechRecognition || null;
  }

  function setVoiceStatus(message) {
    var el = $("voice-status");
    if (!el) return;
    el.textContent = message || "";
    el.classList.toggle("hidden", !message);
  }

  function setVoiceListening(listening) {
    voiceListening = listening;
    var btn = $("voice-entry");
    if (!btn) return;
    btn.classList.toggle("listening", listening);
    btn.setAttribute("aria-pressed", listening ? "true" : "false");
    btn.setAttribute("aria-label", listening
      ? "Stop voice entry" : "Voice entry: speak your exercises");
    var label = $("voice-entry-label");
    if (label) label.textContent = listening ? "Listening…" : "Voice";
  }

  /* Final recognition results carry up to 5 alternatives; the pure
   * logic scores each by how well it parses (known exercise, complete
   * sets, numbers) and we fill from the winner. Status always shows
   * heard -> filled, naming any accent correction, and the preview
   * review still gates Add to workout. */
  function appendVoiceAlternatives(alternatives) {
    var best = voiceBestAlternative(alternatives, state.custom_exercises);
    if (!best || !best.converted.lines.length) return;
    var transcript = best.transcript;
    var converted = best.converted;
    var box = $("quick-entry");
    var existing = box.value.replace(/\s+$/, "");
    box.value = (existing ? existing + "\n" : "") + converted.text;
    quickSuggestIndex = 0;
    quickSuggestDismissedFor = null;
    renderQuickPreview();
    scheduleLogDraftSave();
    var correctedNote = converted.corrections && converted.corrections.length
      ? " (corrected " + converted.corrections.map(function (c) {
          return c.from + " → " + c.name;
        }).join(", ") + ")"
      : "";
    setVoiceStatus(converted.unparsed.length
      ? "Heard: “" + transcript.trim() + "” — check the flagged " +
        "line" + (converted.unparsed.length === 1 ? "" : "s") +
        ", then Add to workout."
      : "Heard: “" + transcript.trim() + "” → " +
        converted.lines.join(" · ") + correctedNote +
        " — check the preview, then Add to workout.");
  }

  function stopVoiceEntry() {
    voiceStopping = true;
    if (voiceRecognition) {
      try { voiceRecognition.stop(); } catch (e) { /* already stopped */ }
    }
    setVoiceListening(false);
  }

  function toggleVoiceEntry() {
    if (voiceListening) { stopVoiceEntry(); return; }
    var Ctor = speechRecognitionCtor();
    if (!Ctor) {
      setVoiceStatus("Voice entry isn't supported in this browser. " +
        "Tap the mic on your keyboard and dictate into the box " +
        "instead — “Chest press 10 reps with 6 kgs” still works " +
        "as typed shorthand: Chest press 6kgx10.");
      toast("Voice entry isn't supported here — use your keyboard's mic to dictate into Quick Entry.", 6000);
      return;
    }
    var recognition;
    try {
      recognition = new Ctor();
    } catch (e) {
      setVoiceStatus("Voice entry could not start here. Use your " +
        "keyboard's mic to dictate into the box instead.");
      return;
    }
    voiceRecognition = recognition;
    voiceStopping = false;
    recognition.lang = "en-IN";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.maxAlternatives = 5;
    recognition.onresult = function (event) {
      var interim = "";
      for (var i = event.resultIndex; i < event.results.length; i++) {
        var result = event.results[i];
        var transcript = result[0] && result[0].transcript;
        if (!transcript) continue;
        if (result.isFinal) {
          var alternatives = [];
          for (var a = 0; a < result.length; a++) {
            if (result[a] && result[a].transcript) {
              alternatives.push({ transcript: result[a].transcript,
                confidence: result[a].confidence });
            }
          }
          appendVoiceAlternatives(alternatives);
        } else interim += transcript;
      }
      if (interim.trim()) {
        setVoiceStatus("Listening… “" + interim.trim() + "”");
      }
    };
    recognition.onerror = function (event) {
      var error = event && event.error;
      setVoiceListening(false);
      if (error === "aborted" && voiceStopping) return;
      if (error === "not-allowed" || error === "service-not-allowed") {
        setVoiceStatus("Microphone permission was blocked. Allow mic " +
          "access for this site in your browser settings, or dictate " +
          "with your keyboard's mic into the box.");
        toast("Microphone blocked — allow mic access, or use keyboard dictation.", 6000);
      } else if (error === "no-speech") {
        setVoiceStatus("Didn't catch that — tap Voice and try again, " +
          "e.g. “Chest press 10 reps with 6 kgs”.");
      } else if (error === "network") {
        setVoiceStatus("Voice recognition needs a connection here. " +
          "Type the shorthand, or dictate with your keyboard's mic.");
      } else if (error !== "aborted") {
        setVoiceStatus("Voice entry stopped (" + (error || "error") +
          "). Tap Voice to retry, or dictate with your keyboard's mic.");
      }
    };
    recognition.onend = function () {
      if (voiceRecognition === recognition) voiceRecognition = null;
      setVoiceListening(false);
    };
    try {
      recognition.start();
    } catch (e) {
      setVoiceStatus("Voice entry could not start — tap Voice to " +
        "retry, or dictate with your keyboard's mic.");
      return;
    }
    setVoiceListening(true);
    setVoiceStatus("Listening… say an exercise, e.g. “Chest press " +
      "10 reps with 6 kgs”. Tap Voice again to stop.");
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
    scheduleLogDraftSave();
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
    prefillRunTotals = null;
    ["log-duration", "log-distance"].forEach(function (id) {
      $(id).removeAttribute("data-prefill");
      $(id).setAttribute("data-auto", "1");
    });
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
    logDraftDirty = true;
    saveLogDraftNow();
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
    /* Edited run entries are the source of truth: auto-filled totals
     * follow them, an untouched prefill stands only while its entries
     * are unedited, and only an overall value the athlete actually
     * typed wins over the entries. Never added together. */
    var durationSource = totalSource("log-duration");
    var distanceSource = totalSource("log-distance");
    deriveWorkoutTotals(workout, {
      durationSource: durationSource,
      distanceSource: distanceSource,
      baselineDurationMin: prefillRunTotals && prefillRunTotals.durationMin,
      baselineDistanceKm: prefillRunTotals && prefillRunTotals.distanceKm
    });
    if (durationSource === "hand" && workout.duration_min != null) {
      workout.duration_hand = true;
    }
    if (distanceSource === "hand" && workout.distance_km != null) {
      workout.distance_hand = true;
    }
    if (durationSource === "auto" ||
        (durationSource === "prefill" && prefillRunTotals &&
         Math.abs(runTotals(exercises).durationMin -
           prefillRunTotals.durationMin) > 0.001)) {
      workout.duration_derived = true;
    }
    if (pendingLogSessionKey) workout.session_key = pendingLogSessionKey;
    workout.session_index = pendingLogSessionIndex;
    workout.xp_awarded = xpForWorkout(workout);
    return workout;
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
        escapeHtml(w.id) + '" aria-label="Delete ' + escapeHtml(w.title) +
        " from " + escapeHtml(formatDate(w.date)) + '">Delete</button></div>' +
        (sets ? '<ul class="history-sets">' + sets + "</ul>" : "") +
        "</article>";
    }).join("");
    document.querySelectorAll("[data-delete-workout]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-delete-workout");
        var index = state.workouts.findIndex(function (w) { return w.id === id; });
        if (index < 0) return;
        var removed = state.workouts[index];
        if (!global.confirm("Delete \u201c" + removed.title + "\u201d from " +
            formatDate(removed.date) +
            "? Its XP and plan progress will be recalculated.")) return;
        state.workouts.splice(index, 1);
        saveState();
        renderAll();
        toast("Workout deleted.", 8000, "Undo", function () {
          state.workouts.splice(Math.min(index, state.workouts.length), 0, removed);
          saveState();
          renderAll();
          toast("Workout restored.");
        });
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
        " (" + formatBodyWeight(p.weight_kg) + " kg)</title></circle>";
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
      formatBodyWeight(latest.weight_kg) + " kg, " +
      escapeHtml(formatDate(latest.date)) + ").</p>" +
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

  /* ---------- health card (Stats) + import ----------
   * Imported daily health summaries (Apple Health via iOS Shortcut,
   * or any JSON/CSV) live in profile.health_days — nested in the
   * existing profile key, so sync needs no Firestore rules change.
   * Flow is always preview -> apply -> undo toast: parsing and
   * merging are pure logic (js/logic.js), nothing is saved from the
   * preview step. */
  var pendingHealthImport = null;

  function renderHealth() {
    var body = $("health-body");
    if (!body) return;
    var summary = healthSummary(state, todayIso);
    var summaryEl = $("health-summary");
    if (summaryEl) {
      summaryEl.textContent = summary.dayCount
        ? summary.dayCount + (summary.dayCount === 1 ? " day" : " days") +
          " · latest " + formatDate(summary.latestDate)
        : "No health data yet";
    }
    var profileSummaryEl = $("profile-health-summary");
    if (profileSummaryEl) {
      profileSummaryEl.textContent = summary.dayCount
        ? summary.dayCount + " health " +
          (summary.dayCount === 1 ? "day" : "days") +
          " imported, latest " + formatDate(summary.latestDate) +
          ". Import more, or check trends, in Stats → Health."
        : "Import steps, sleep, heart rate and more from Apple " +
          "Health with an iOS Shortcut — you preview everything " +
          "before it is saved.";
    }
    if (!summary.dayCount) {
      body.innerHTML = '<div class="empty">No health data yet — ' +
        "import below, or build the iPhone Shortcut in the recipe. " +
        "Sleep, resting HR and HRV will then temper Readiness " +
        "(bounded, never overriding soreness).</div>";
      return;
    }
    var tiles = summary.metrics.slice(0, 8).map(function (m) {
      return '<div class="dist-metric"><strong>' +
        escapeHtml(m.latestText) + "</strong><span>" +
        escapeHtml(m.label) +
        (m.latestDate !== todayIso
          ? "<br>" + escapeHtml(formatDate(m.latestDate)) : "") +
        "</span></div>";
    }).join("");
    var rows = summary.metrics.map(function (m) {
      var change = m.changePct == null ? "—"
        : (m.changePct > 0 ? "+" : "") + m.changePct + "%";
      return "<tr><th scope=\"row\">" + escapeHtml(m.label) +
        "</th><td>" + escapeHtml(m.latestText) + "</td><td>" +
        escapeHtml(m.avg7Text) + "</td><td>" +
        escapeHtml(m.avg28Text) + "</td><td>" + change + "</td></tr>";
    }).join("");
    var adjustment = healthReadinessAdjustment(state, todayIso);
    var readinessNote = adjustment.used
      ? '<p class="muted">Readiness health adjustment today: <strong>' +
        (adjustment.delta > 0 ? "+" : "") + adjustment.delta +
        "</strong> (bounded −12…+6) — " +
        escapeHtml(adjustment.parts.join(" · ")) +
        ". Tap the Readiness ring on Today for the full formula.</p>"
      : '<p class="muted">Readiness uses sleep (last night) and ' +
        "resting HR / HRV versus your 28-day baseline once enough " +
        "days are imported — bounded to −12…+6 points.</p>";
    body.innerHTML =
      '<div class="dist-metrics health-metrics">' + tiles + "</div>" +
      '<div class="health-table-wrap"><table class="health-table">' +
      "<caption class=\"visually-hidden\">Health trends: latest " +
      "value, 7-day and 28-day averages, and 7-day change versus " +
      "the prior 7 days</caption><thead><tr><th scope=\"col\">Metric" +
      "</th><th scope=\"col\">Latest</th><th scope=\"col\">7-day avg" +
      "</th><th scope=\"col\">28-day avg</th>" +
      "<th scope=\"col\">7d change</th></tr></thead><tbody>" + rows +
      "</tbody></table></div>" + readinessNote;
  }

  function setHealthPreviewHtml(html) {
    var el = $("health-preview");
    if (el) el.innerHTML = html;
  }

  function clearHealthImport(message) {
    pendingHealthImport = null;
    var applyBtn = $("health-apply-btn");
    if (applyBtn) applyBtn.disabled = true;
    var clearBtn = $("health-clear-btn");
    if (clearBtn) clearBtn.classList.add("hidden");
    setHealthPreviewHtml(message
      ? '<p class="muted">' + escapeHtml(message) + "</p>" : "");
  }

  function previewHealthImport(text, sourceLabel) {
    var parsed = parseHealthImport(text, { todayIso: todayIso });
    var syncWeight = !!($("health-sync-weight") &&
      $("health-sync-weight").checked);
    var preview = parsed.records.length
      ? applyHealthImport(state, parsed.records,
          { syncWeight: syncWeight })
      : null;
    pendingHealthImport = parsed.records.length
      ? { text: text, parsed: parsed, syncWeight: syncWeight }
      : null;
    var applyBtn = $("health-apply-btn");
    var clearBtn = $("health-clear-btn");
    if (clearBtn) clearBtn.classList.remove("hidden");
    var nothingNew = preview && !preview.added && !preview.updated &&
      !preview.weightAdded;
    if (applyBtn) applyBtn.disabled = !preview || nothingNew;

    var html = "";
    if (preview) {
      html += '<p class="health-preview-head"><strong>Preview' +
        (sourceLabel ? " — " + escapeHtml(sourceLabel) : "") +
        ":</strong> " + parsed.records.length + " valid " +
        (parsed.records.length === 1 ? "day" : "days") +
        (parsed.dateFrom
          ? " (" + escapeHtml(formatDate(parsed.dateFrom)) +
            (parsed.dateTo !== parsed.dateFrom
              ? " – " + escapeHtml(formatDate(parsed.dateTo)) : "") + ")"
          : "") + " from " + parsed.totalRows + " " +
        (parsed.totalRows === 1 ? "row" : "rows") + " of " +
        escapeHtml(parsed.format || "data") + ".</p>";
      html += '<ul class="health-preview-counts">' +
        "<li>" + preview.added + " new " +
        (preview.added === 1 ? "day" : "days") + "</li>" +
        "<li>" + preview.updated + " existing " +
        (preview.updated === 1 ? "day" : "days") +
        " updated (merged by date + source)</li>" +
        "<li>" + preview.unchanged + " already up to date</li>" +
        (parsed.duplicateRows
          ? "<li>" + parsed.duplicateRows + " duplicate " +
            (parsed.duplicateRows === 1 ? "row" : "rows") +
            " inside the import, merged</li>" : "") +
        (parsed.skippedRows
          ? "<li>" + parsed.skippedRows + " " +
            (parsed.skippedRows === 1 ? "row" : "rows") +
            " skipped (see below)</li>" : "") +
        (syncWeight
          ? "<li>" + preview.weightAdded + " weigh-in" +
            (preview.weightAdded === 1 ? "" : "s") +
            " would be added from imported weight" +
            (preview.weightSkipped
              ? "; " + preview.weightSkipped +
                " date(s) already have a weigh-in and stay untouched"
              : "") + "</li>"
          : "") +
        (preview.droppedOld
          ? "<li>Oldest " + preview.droppedOld +
            " day(s) beyond the " + HEALTH_MAX_DAYS +
            "-day cap would be dropped</li>" : "") +
        "</ul>";
      html += nothingNew
        ? '<p class="muted">Everything is already up to date — ' +
          "nothing to apply.</p>"
        : '<p class="muted">Nothing is saved yet. Tap Apply ' +
          "import to save; you can undo right after.</p>";
    }
    if (parsed.ignoredFields.length) {
      html += '<p class="muted">Ignored unrecognised fields: ' +
        escapeHtml(parsed.ignoredFields.join(", ")) + ".</p>";
    }
    if (parsed.errors.length) {
      var shown = parsed.errors.slice(0, 12);
      html += '<div class="health-errors" role="alert">' +
        "<strong>" + parsed.errors.length +
        (parsed.errors.length === 1 ? " problem" : " problems") +
        ":</strong><ul>" + shown.map(function (err) {
          return "<li>" + escapeHtml(err) + "</li>";
        }).join("") + "</ul>" +
        (parsed.errors.length > shown.length
          ? '<p class="muted">…and ' +
            (parsed.errors.length - shown.length) + " more.</p>" : "") +
        "</div>";
    }
    setHealthPreviewHtml(html);
    return parsed;
  }

  function applyPendingHealthImport() {
    if (!pendingHealthImport) return;
    var previousProfile = state.profile
      ? JSON.parse(JSON.stringify(state.profile)) : null;
    var previousMetrics = JSON.parse(
      JSON.stringify(state.body_metrics || []));
    var result = applyHealthImport(state,
      pendingHealthImport.parsed.records,
      { syncWeight: pendingHealthImport.syncWeight });
    state.profile = result.profile;
    state.body_metrics = result.body_metrics;
    saveState();
    var textEl = $("health-import-text");
    if (textEl) textEl.value = "";
    var fileEl = $("health-import-file");
    if (fileEl) fileEl.value = "";
    clearHealthImport("");
    renderAll();
    toast("Health import applied: " + result.added + " new, " +
      result.updated + " updated" +
      (result.weightAdded
        ? ", " + result.weightAdded + " weigh-in" +
          (result.weightAdded === 1 ? "" : "s") + " added" : "") +
      ".", 8000, "Undo import", function () {
        state.profile = previousProfile;
        state.body_metrics = previousMetrics;
        saveState();
        renderAll();
        toast("Health import undone — previous data restored.");
      });
  }

  /* NoiseFit Phase 2 tiles on Stats (not Today, which keeps one
   * main action): readiness contributors + weekly goals, compact. */
  function renderContributorGoals() {
    var body = $("contributor-goal-body");
    if (!body) return;
    var contributors = readinessContributors(state, todayIso);
    var goals = weeklyGoalTiles(state, todayIso);
    var done = goals.filter(function (g) { return g.done; }).length;
    var summary = $("polish-summary");
    if (summary) {
      summary.textContent = done + " of " + goals.length +
        " weekly goals done";
    }
    body.innerHTML =
      '<p class="tile-subhead">Readiness contributors</p>' +
      '<div class="tile-grid tile-grid-4">' +
      contributors.map(function (tile) {
        return '<div class="mini-tile tone-' + tile.tone + '">' +
          '<span class="mini-tile-label">' +
          '<span class="tone-dot" aria-hidden="true"></span>' +
          escapeHtml(tile.label) + "</span>" +
          '<strong class="mini-tile-value">' +
          escapeHtml(tile.value) + "</strong>" +
          '<span class="mini-tile-detail">' +
          escapeHtml(tile.detail) + "</span></div>";
      }).join("") + "</div>" +
      '<p class="tile-subhead">Weekly goals</p>' +
      '<div class="tile-grid tile-grid-3">' +
      goals.map(function (goal) {
        var value = goal.value + (goal.unit ? " " + goal.unit : "");
        var target = goal.target + (goal.unit ? " " + goal.unit : "");
        return '<div class="mini-tile goal-tile' +
          (goal.done ? " done" : "") + '">' +
          '<span class="mini-tile-label">' +
          escapeHtml(goal.label) + "</span>" +
          '<strong class="mini-tile-value">' +
          escapeHtml(value) +
          '<span class="mini-tile-target"> / ' +
          escapeHtml(target) + "</span></strong>" +
          '<div class="goal-track" role="progressbar" ' +
          'aria-label="' + escapeHtml(goal.label) + " goal" +
          '" aria-valuemin="0" aria-valuemax="' + goal.target +
          '" aria-valuenow="' + Math.min(goal.value, goal.target) +
          '"><div class="goal-fill" style="width:' +
          goal.percent + '%"></div></div>' +
          '<span class="mini-tile-detail">' +
          (goal.done ? "✓ Done · " : "") +
          escapeHtml(goal.detail) + "</span></div>";
      }).join("") + "</div>";
  }

  /* Consistency calendar: 12 Monday-start weeks of dots (filled =
   * suggested session, ring = extra, both = filled + ring, pale =
   * rest, dashed = upcoming), legend, and the same weeks as a
   * text list for anyone who cannot use the dots. */
  function renderConsistency() {
    var body = $("consistency-body");
    if (!body) return;
    var calendar = consistencyCalendar(state, todayIso, 12);
    var totals = calendar.totals;
    var summary = $("consistency-summary");
    if (summary) {
      summary.textContent = totals.activeDays +
        (totals.activeDays === 1 ? " active day" : " active days") +
        " · last 12 weeks";
    }
    var ariaLabel = "Consistency, last 12 weeks: " +
      totals.activeDays + " active days, " +
      (totals.sessionDays + totals.bothDays) + " with a session, " +
      (totals.extraDays + totals.bothDays) + " with an extra " +
      "workout, " + totals.restDays + " rest days.";
    body.innerHTML =
      '<div class="consistency-wrap">' +
      '<div class="consistency-days" aria-hidden="true">' +
      ["M", "T", "W", "T", "F", "S", "S"].map(function (d) {
        return "<span>" + d + "</span>";
      }).join("") + "</div>" +
      '<div class="consistency-grid" role="img" aria-label="' +
      escapeHtml(ariaLabel) + '">' +
      calendar.weeks.map(function (week) {
        return '<div class="consistency-week">' +
          week.days.map(function (day) {
            return '<span class="consistency-dot kind-' + day.kind +
              (day.today ? " is-today" : "") +
              '" aria-hidden="true" title="' +
              escapeHtml(formatDate(day.date) + " — " + day.label) +
              '"></span>';
          }).join("") + "</div>";
      }).join("") + "</div></div>" +
      '<ul class="consistency-legend" aria-hidden="true">' +
      '<li><span class="consistency-dot kind-session"></span>Session</li>' +
      '<li><span class="consistency-dot kind-extra"></span>Extra</li>' +
      '<li><span class="consistency-dot kind-both"></span>Both</li>' +
      '<li><span class="consistency-dot kind-rest"></span>Rest</li>' +
      "</ul>" +
      (state.workouts.length ? "" :
        '<p class="muted consistency-empty">Log a session and ' +
        "your weeks start filling in — rest days count too.</p>") +
      '<details class="consistency-text">' +
      "<summary>Week by week (text)</summary><ul>" +
      calendar.weeks.slice().reverse().map(function (week) {
        return "<li>" + escapeHtml(week.summaryLabel) + "</li>";
      }).join("") + "</ul></details>";
  }

  function renderStats() {
    var level = levelForXp(totalXp(state));
    var tiles = [
      { value: state.workouts.length, label: "Sessions" },
      { value: totalDistanceKm(state) + " km", label: "Total distance" },
      { value: currentStreak(state, todayIso), label: "Day streak" },
      { value: "Lv " + level.displayLevel, label: "Level" }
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
        " · <strong>" + formatBodyWeight(m.weight_kg) + " kg</strong>" +
        (m.bmi != null ? " · BMI " + m.bmi : " · BMI needs height") + "</span>" +
        '<button type="button" class="btn btn-danger btn-small" data-delete-metric="' +
        escapeHtml(m.id) + '" aria-label="Delete weigh-in of ' +
        formatBodyWeight(m.weight_kg) + " kg from " +
        escapeHtml(formatDate(m.date)) + '">Delete</button></div>';
    }).join("");
    document.querySelectorAll("[data-delete-metric]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-delete-metric");
        var index = state.body_metrics.findIndex(function (m) { return m.id === id; });
        if (index < 0) return;
        var removed = state.body_metrics[index];
        if (!global.confirm("Delete the " + formatBodyWeight(removed.weight_kg) +
            " kg weigh-in from " + formatDate(removed.date) + "?")) return;
        state.body_metrics.splice(index, 1);
        saveState();
        renderAll();
        toast("Weigh-in deleted.", 8000, "Undo", function () {
          state.body_metrics.splice(
            Math.min(index, state.body_metrics.length), 0, removed);
          saveState();
          renderAll();
          toast("Weigh-in restored.");
        });
      });
    });

    renderContributorGoals();
    renderConsistency();
    renderHealth();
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
   * Locked rows are placeholders only — real XP thresholds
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
        entry.level + '</span></span>' +
        '<span class="level-row-meta"><span class="level-status">' + status +
        "</span>" + xpHtml + "</span></div>";
    });

    if (level.prestige > 0) {
      var top = LEVELS[LEVELS.length - 1];
      rows.push('<div class="level-row current">' +
        '<span class="level-row-main"><span class="level-row-no">Level ' +
        level.displayLevel + '</span></span>' +
        '<span class="level-row-meta"><span class="level-status">Current</span>' +
        "</span></div>");
    }

    var lockedHtml = "";
    if (reveal.lockedFrom) {
      var placeholders = "";
      for (var n = reveal.lockedFrom; n <= reveal.lockedTo; n++) {
        placeholders += '<div class="level-row locked-row" aria-hidden="true">' +
          '<span class="level-row-main"><span class="level-row-no">Level ??</span></span>' +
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
      '<span class="level-ladder-current">Level ' + level.displayLevel +
      "</span>" +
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
      '<article class="card"><h3>Level ' + level.displayLevel + "</h3>" +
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


  /* Sync document size: warn well before Firestore's 1 MiB cap. */
  function renderSyncSize() {
    var status = syncSizeStatus(state);
    var kb = Math.max(1, Math.round(status.bytes / 1024));
    var text = "Sync data: ~" + kb + " KB of 1 MB (" + status.percent + "%).";
    if (status.level === "warn") {
      text += " Getting large — export a backup from Stats → Your data.";
    } else if (status.level === "critical") {
      text += " Nearly full — export a backup now; sync will stop " +
        "accepting new data at the limit.";
    }
    ["sync-size-line", "data-size-line"].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.textContent = text;
      el.classList.toggle("sync-size-warn", status.level !== "ok");
    });
  }

  function renderAll() {
    renderSyncSize();
    renderHero();
    renderToday();
    renderIdentity();
    renderWeek();
    renderHistory();
    renderStats();
    renderRewards();
    evaluateProfileFlow();
    checkReminder(false);
    if (tourActive) showTourStep(false);
    else global.setTimeout(maybeStartTour, 350);
  }

  /* ---------- navigation & events ---------- */

  /* Hash-routed tabs: user navigation pushes a history entry so the
   * platform Back button walks tabs (Log → Today) instead of leaving
   * the app. Tour steps and Back/Forward handling pass
   * { history: "none" }; first load / onboarding use "replace" so
   * Back never lands on a half-set-up screen. */
  function switchView(view, instant, options) {
    if (APP_VIEWS.indexOf(view) < 0) view = "today";
    options = options || {};
    var changed = view !== currentView;
    currentView = view;
    APP_VIEWS.forEach(function (name) {
      $("view-" + name).classList.toggle("hidden", name !== view);
    });
    document.querySelectorAll(".nav-btn").forEach(function (btn) {
      var active = btn.getAttribute("data-view") === view;
      btn.classList.toggle("active", active);
      if (active) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
    try {
      if (options.history === "replace") {
        global.history.replaceState({ view: view }, "", hashForView(view));
      } else if (options.history !== "none" && changed) {
        global.history.pushState({ view: view }, "", hashForView(view));
      }
    } catch (e) { /* history unavailable: tabs still switch */ }
    global.scrollTo({ top: 0, behavior: instant ? "auto" : "smooth" });
    if (view === "today" && !tourActive) {
      global.setTimeout(maybeStartTour, 350);
    }
  }

  function handleHistoryNavigation() {
    var view = viewFromHash(global.location.hash) || "today";
    if (tourActive) endTour(true, true);
    if (view !== currentView) {
      switchView(view, true, { history: "none" });
    }
  }

  function numberOrNull(value) {
    return value === "" || value == null ? null : Number(value);
  }

  function applySeasonalTheme() {
    var festive = isChristmasSeason(new Date());
    document.documentElement.classList.toggle("christmas", festive);
    var theme = document.querySelector('meta[name="theme-color"]');
    var light = global.matchMedia &&
      global.matchMedia("(prefers-color-scheme: light)").matches;
    /* Light is permanent white/blue/red; dark is classic navy, or
     * pine during Christmas. */
    if (theme) theme.setAttribute("content",
      light ? "#eef5ff" : (festive ? "#071a12" : "#060d1d"));
    var icon = document.querySelector('link[rel="icon"]');
    if (icon) icon.setAttribute("href",
      festive ? "icons/icon-christmas.svg" : "icons/icon.svg");
  }

  /* Privacy policy / terms dialog, linked from the welcome screen
   * and Account & sync. One dialog, two articles; focus returns to
   * the link that opened it, Escape and backdrop tap close it. */
  var legalReturnFocus = null;
  function openLegal(which) {
    var backdrop = $("legal-backdrop");
    if (!backdrop) return;
    legalReturnFocus = document.activeElement;
    $("legal-privacy").hidden = which !== "privacy";
    $("legal-terms").hidden = which !== "terms";
    $("legal-heading").textContent =
      which === "terms" ? "Terms of use" : "Privacy policy";
    backdrop.classList.remove("hidden");
    document.body.classList.add("sheet-open");
    var heading = $("legal-heading");
    if (heading) heading.focus({ preventScroll: true });
    var sheet = $("legal-sheet");
    if (sheet) sheet.scrollTop = 0;
  }
  function closeLegal() {
    var backdrop = $("legal-backdrop");
    if (!backdrop || backdrop.classList.contains("hidden")) return;
    backdrop.classList.add("hidden");
    if (!profileSheetOpen) document.body.classList.remove("sheet-open");
    var target = (legalReturnFocus &&
        document.contains(legalReturnFocus))
      ? legalReturnFocus : null;
    legalReturnFocus = null;
    if (target) target.focus({ preventScroll: true });
  }
  function legalOpen() {
    var backdrop = $("legal-backdrop");
    return !!backdrop && !backdrop.classList.contains("hidden");
  }

  function init() {
    applySeasonalTheme();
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
    wireReminderSettings();
    $("profile-skip-btn").addEventListener("click", skipProfileOnboarding);
    $("profile-edit-btn").addEventListener("click", openProfileSheet);
    var profileHealthOpen = $("profile-health-open");
    if (profileHealthOpen) {
      profileHealthOpen.addEventListener("click", function () {
        closeProfileSheet();
        switchView("stats");
        var card = $("health-card");
        if (card && card.scrollIntoView) {
          card.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        var heading = $("health-heading");
        if (heading) heading.focus({ preventScroll: true });
      });
    }
    $("profile-sheet-close").addEventListener("click", closeProfileSheet);
    document.querySelectorAll("[data-legal]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openLegal(btn.getAttribute("data-legal"));
      });
    });
    var legalClose = $("legal-close");
    if (legalClose) legalClose.addEventListener("click", closeLegal);
    var legalBackdrop = $("legal-backdrop");
    if (legalBackdrop) {
      legalBackdrop.addEventListener("click", function (event) {
        if (event.target === event.currentTarget) closeLegal();
      });
    }
    $("profile-sheet-backdrop").addEventListener("click", function (event) {
      if (event.target === event.currentTarget) closeProfileSheet();
    });
    document.addEventListener("keydown", function (event) {
      if (tourActive && event.key === "Escape") { endTour(true); return; }
      if (tourActive && event.key === "Tab") {
        var card = document.querySelector(".tour-card");
        if (card) {
          var btns = card.querySelectorAll("button");
          var first = btns[0], lastBtn = btns[btns.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault(); lastBtn.focus();
          } else if (!event.shiftKey &&
              document.activeElement === lastBtn) {
            event.preventDefault(); first.focus();
          }
        }
        return;
      }
      if (event.key === "Escape" && legalOpen()) { closeLegal(); return; }
      if (event.key === "Tab" && legalOpen()) {
        var legalBtns = $("legal-sheet").querySelectorAll(
          'button:not([disabled]), [tabindex]:not([tabindex="-1"])');
        if (legalBtns.length) {
          var lFirst = legalBtns[0];
          var lLast = legalBtns[legalBtns.length - 1];
          if (event.shiftKey && document.activeElement === lFirst) {
            event.preventDefault(); lLast.focus();
          } else if (!event.shiftKey &&
              document.activeElement === lLast) {
            event.preventDefault(); lFirst.focus();
          }
        }
        return;
      }
      if (event.key === "Escape" && profileSheetOpen) closeProfileSheet();
      if (!legalOpen()) trapProfileSheetTab(event);
    });
    var replay = $("tour-replay-btn");
    if (replay) replay.addEventListener("click", function () {
      var panel = $("today-help");
      if (panel) panel.hidden = true;
      startTour();
    });
    $("custom-category").innerHTML = categoryOptionsHtml("strength");
    buildLogForm(null, { keepDraft: true });
    var restoredDraft = restoreLogDraft();
    switchView(viewFromHash(global.location.hash) || "today", true,
      { history: "replace" });
    renderAll();
    if (loadReminderSettings().enabled &&
        notificationPermission() === "granted") {
      registerPeriodicReminderSync();
    }
    checkReminder(true);
    if (restoredDraft) {
      toast("Your unfinished log draft was restored on the Log tab.");
    }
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
      if (nowIso === todayIso) {
        /* Same date, but the 11:59 pm reveal may have passed while
         * the tab was hidden (timers throttle in background). */
        if (document.querySelector(".session-done") &&
            !todayReveal(state, new Date()).locked) renderAll();
        return;
      }
      todayIso = nowIso;
      applySeasonalTheme();
      var logView = $("view-log");
      if (logView && !logView.classList.contains("hidden")) return;
      renderAll();
    }
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        /* Call/app-switch: flush the draft before we may be killed. */
        if (logDraftDirty) saveLogDraftNow();
      } else {
        refreshTodayIfRolledOver();
        checkReminder(true);
      }
    });
    global.addEventListener("pagehide", function () {
      if (logDraftDirty) saveLogDraftNow();
    });
    global.addEventListener("popstate", handleHistoryNavigation);
    global.addEventListener("hashchange", handleHistoryNavigation);
    global.addEventListener("focus", refreshTodayIfRolledOver);
    global.setInterval(function () {
      refreshTodayIfRolledOver();
      checkReminder(false);
    }, 60000);

    var navBtns = Array.prototype.slice.call(
      document.querySelectorAll(".nav-btn"));
    navBtns.forEach(function (btn, i) {
      btn.addEventListener("click", function () {
        switchView(btn.getAttribute("data-view"));
      });
      btn.addEventListener("keydown", function (event) {
        var next = null;
        if (event.key === "ArrowRight") next = navBtns[(i + 1) % navBtns.length];
        if (event.key === "ArrowLeft") {
          next = navBtns[(i - 1 + navBtns.length) % navBtns.length];
        }
        if (event.key === "Home") next = navBtns[0];
        if (event.key === "End") next = navBtns[navBtns.length - 1];
        if (next) {
          event.preventDefault();
          next.focus();
          switchView(next.getAttribute("data-view"));
        }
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
    /* Any athlete edit inside the log form autosaves the draft
     * (debounced); structural taps that change exercises do too. */
    $("log-form").addEventListener("input", scheduleLogDraftSave);
    $("log-form").addEventListener("change", scheduleLogDraftSave);
    $("log-form").addEventListener("click", function (event) {
      if (event.target.closest &&
          event.target.closest("#add-exercise, .remove-exercise, " +
            ".add-set, .remove-set, .sets-inc, .sets-dec")) {
        scheduleLogDraftSave();
      }
    });
    $("clear-log-draft").addEventListener("click", function () {
      if (!global.confirm(
          "Clear the saved log draft and start with a blank form?")) return;
      buildLogForm(null);
      toast("Draft cleared — blank log ready.");
    });
    $("quick-add").addEventListener("click", addQuickEntry);
    $("voice-entry").addEventListener("click", toggleVoiceEntry);
    $("repeat-last").addEventListener("click", repeatLastWorkout);
    updateRepeatButton();

    /* Hand-editing an overall total makes it the athlete's own: it
     * stops auto-following run entries and wins at save time. */
    ["log-duration", "log-distance"].forEach(function (id) {
      $(id).addEventListener("input", function (event) {
        event.target.removeAttribute("data-auto");
        event.target.removeAttribute("data-prefill");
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
          m.weight_kg = cleanBodyWeight(m.weight_kg);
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
        toast("Nothing to save yet — add an exercise set, a duration, or a distance first.");
        $("quick-entry").focus();
        return;
      }
      if (workout.date > todayIso && !global.confirm(
          "This workout is dated in the future (" +
          formatDate(workout.date) + "). Save it anyway?")) {
        $("log-date").focus();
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
      var weight = cleanBodyWeight($("weigh-kg").value);
      if (weight == null || weight < BODY_WEIGHT_MIN_KG ||
          weight > BODY_WEIGHT_MAX_KG) {
        toast("Enter a body weight between " + BODY_WEIGHT_MIN_KG +
          " and " + BODY_WEIGHT_MAX_KG + " kg, e.g. 74.55.");
        $("weigh-kg").setAttribute("aria-invalid", "true");
        $("weigh-kg").focus();
        return;
      }
      $("weigh-kg").removeAttribute("aria-invalid");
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

    $("health-preview-btn").addEventListener("click", function () {
      previewHealthImport($("health-import-text").value, "pasted data");
    });
    $("health-apply-btn").addEventListener("click",
      applyPendingHealthImport);
    $("health-clear-btn").addEventListener("click", function () {
      $("health-import-text").value = "";
      $("health-import-file").value = "";
      clearHealthImport("");
    });
    $("health-import-text").addEventListener("input", function () {
      if (pendingHealthImport) {
        clearHealthImport("Text changed — preview again before applying.");
      }
    });
    $("health-sync-weight").addEventListener("change", function () {
      if (pendingHealthImport) {
        previewHealthImport(pendingHealthImport.text, "preview");
      }
    });
    $("health-import-file").addEventListener("change", function (event) {
      var file = event.target.files[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        toast("That file is over 2 MB — export a shorter date range " +
          "and try again.", 6000);
        event.target.value = "";
        return;
      }
      file.text().then(function (text) {
        $("health-import-text").value = text;
        previewHealthImport(text, file.name);
      }).catch(function () {
        toast("That file could not be read. Choose a JSON or CSV " +
          "health export, then try again.", 6000);
      });
    });

    $("export-btn").addEventListener("click", exportJsonData);

    $("import-file").addEventListener("change", function (event) {
      var file = event.target.files[0];
      if (!file) return;
      file.text().then(function (text) {
        var parsed;
        try { parsed = JSON.parse(text); } catch (err) {
          toast("That file is not valid JSON — choose an IronPulse export file (.json).", 6000);
          return;
        }
        var incoming = normaliseState(parsed.data || parsed);
        if (!incoming.workouts.length && !incoming.body_metrics.length &&
            !healthDaysOf(incoming).length &&
            profileIsEmpty(incoming.profile)) {
          toast("That export looks empty, so nothing was imported. " +
            "Your current data is unchanged.", 6000);
          return;
        }
        if (!global.confirm(
          "Replace current IronPulse data with this import? (" +
          incoming.workouts.length + " workouts, " +
          incoming.body_metrics.length + " weigh-ins, " +
          healthDaysOf(incoming).length + " health days) " +
          "You can undo right after importing."
        )) return;
        var previous = state;
        state = incoming;
        saveState();
        buildLogForm(null);
        renderAll();
        toast("Import complete — your data now matches the file.", 8000,
          "Undo import", function () {
            state = previous;
            saveState();
            buildLogForm(null);
            renderAll();
            toast("Import undone — previous data restored.");
          });
      }).catch(function () {
        toast("That file could not be read. Check it is an IronPulse export, then try again.", 6000);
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
    FIRST_RUN_STEPS: FIRST_RUN_STEPS,
    estimateStateBytes: estimateStateBytes,
    syncSizeStatus: syncSizeStatus,
    SYNC_DOC_LIMIT_BYTES: SYNC_DOC_LIMIT_BYTES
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
