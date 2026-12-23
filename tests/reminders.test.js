"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { L, workout, stateWith } = require("./helpers.js");

const at = (day, h, m) => new Date(2026, 11, day, h, m || 0);
const on = (over) => Object.assign(
  { enabled: true, time: "07:00" }, over || {});

test("reminder settings sanitise; device-local, never in synced state", () => {
  assert.equal(L.REMINDER_SETTINGS_KEY, "ironpulse.reminderSettings");
  assert.equal(L.MORNING_SUMMARY_DISMISSED_KEY,
    "ironpulse.morningSummaryDismissed");
  const clean = L.sanitiseReminderSettings({
    enabled: true, time: "25:99", lastNotifiedDate: "junk",
    snoozedUntil: -5, snoozeCount: 99, updatedAt: "x"
  });
  assert.deepEqual(clean, {
    enabled: true, time: "07:00", lastNotifiedDate: null,
    snoozedUntil: null, snoozeDate: null,
    snoozeCount: L.REMINDER_MAX_SNOOZES_PER_DAY, updatedAt: 0
  });
  assert.equal(L.cleanReminderTime("06:45"), "06:45");
  assert.equal(L.cleanReminderTime("6:45"), null);
  assert.equal(L.sanitiseReminderSettings(null).enabled, false);
  /* Settings must not ride inside the synced/exported state. */
  const state = L.normaliseState({ profile: {}, workouts: [] });
  assert.ok(!("reminderSettings" in state));
  assert.ok(!JSON.stringify(state).includes("reminder"));
});

test("reminder due: time, catch-up window, once a day", () => {
  assert.equal(L.reminderDue(on(), at(24, 6, 59)).reason, "before-time");
  assert.equal(L.reminderDue(on(), at(24, 7, 0)).due, true);
  assert.equal(L.reminderDue(on(), at(24, 12, 59)).due, true);
  assert.equal(L.reminderDue(on(), at(24, 13, 1)).reason,
    "window-passed");
  assert.equal(L.reminderDue(on({ enabled: false }), at(24, 8)).reason,
    "disabled");
  /* Once a day: notified today stays quiet, tomorrow fires again. */
  const sent = on({ lastNotifiedDate: "2026-12-24" });
  assert.equal(L.reminderDue(sent, at(24, 8)).reason,
    "already-notified");
  assert.equal(L.reminderDue(sent, at(25, 7, 5)).due, true);
  /* Evening reminder: window caps at end of day, not past midnight. */
  const evening = on({ time: "20:00" });
  assert.equal(L.reminderDue(evening, at(24, 23, 30)).due, true);
  assert.equal(L.reminderDue(evening, at(25, 0, 30)).reason,
    "before-time");
});

test("reminder suppressed when today's session already completed", () => {
  assert.equal(
    L.reminderDue(on(), at(24, 8), { completedToday: true }).reason,
    "completed");
  const next = L.nextReminderAt(on(), at(24, 8),
    { completedToday: true });
  assert.equal(next, at(25, 7).getTime());
});

test("snooze delays, re-arms once, and caps per day", () => {
  const snoozed = L.snoozeReminder(
    on({ lastNotifiedDate: "2026-12-24" }), at(24, 7, 5), 60);
  assert.equal(snoozed.snoozedUntil, at(24, 8, 5).getTime());
  assert.equal(snoozed.lastNotifiedDate, null);
  assert.equal(L.reminderDue(snoozed, at(24, 7, 30)).reason, "snoozed");
  assert.equal(L.reminderDue(snoozed, at(24, 8, 6)).due, true);
  assert.equal(L.nextReminderAt(snoozed, at(24, 7, 30)),
    at(24, 8, 5).getTime());

  let settings = on({ lastNotifiedDate: "2026-12-24" });
  settings = L.snoozeReminder(settings, at(24, 7, 5), 60);
  settings.lastNotifiedDate = "2026-12-24";
  settings = L.snoozeReminder(settings, at(24, 8, 10), 60);
  settings.lastNotifiedDate = "2026-12-24";
  settings = L.snoozeReminder(settings, at(24, 9, 15), 60);
  /* Cap reached: no more today, parked until tomorrow's time. */
  assert.equal(settings.lastNotifiedDate, "2026-12-24");
  assert.equal(settings.snoozedUntil, at(25, 7).getTime());
  assert.equal(L.reminderDue(settings, at(24, 10)).due, false);
  assert.equal(L.reminderDue(settings, at(25, 7, 1)).due, true);
  /* Snooze count resets on a new day. */
  const fresh = L.snoozeReminder(settings, at(25, 7, 5), 60);
  assert.equal(fresh.snoozeCount, 1);
});

test("next reminder scheduling for the in-app timer", () => {
  assert.equal(L.nextReminderAt(on({ enabled: false }), at(24, 6)),
    null);
  assert.equal(L.nextReminderAt(on(), at(24, 6)), at(24, 7).getTime());
  assert.equal(L.nextReminderAt(on(), at(24, 8)), at(24, 8).getTime());
  assert.equal(L.nextReminderAt(on(), at(24, 20)), at(25, 7).getTime());
});

test("morning summary: new athlete", () => {
  const summary = L.morningSummary(stateWith([]), "2026-12-24",
    at(24, 7));
  assert.equal(summary.sessionLabel, "Session 1 · Cycle 1");
  assert.equal(summary.sessionTitle, "Long Slow Run");
  assert.equal(summary.readinessScore, 75);
  assert.equal(summary.streak, 0);
  assert.match(summary.yesterday, /No log yet/);
  assert.match(summary.nextUnlock, /Session 2 reveals 11:59 pm/);
  assert.match(summary.notificationBody, /Long Slow Run/);
  assert.match(summary.notificationBody, /Readiness 75/);
});

test("morning summary: yesterday, streak, pending session", () => {
  const state = stateWith([
    workout({ date: "2026-12-22", title: "Strength A",
      session_index: 1, distance_km: null, duration_min: 40 }),
    workout({ date: "2026-12-23", title: "Recovery + Tendon",
      session_index: 2, distance_km: 3, duration_min: 25 })
  ]);
  const summary = L.morningSummary(state, "2026-12-24", at(24, 7));
  assert.equal(summary.sessionLabel, "Session 3 · Cycle 1");
  assert.equal(summary.streak, 2);
  assert.equal(summary.streakLabel, "2-day streak");
  assert.equal(summary.yesterday, "Recovery + Tendon · 3 km");
  assert.match(summary.nextUnlock, /Session 4 reveals/);
});

test("morning summary: multiple yesterday workouts and rest day", () => {
  const multi = stateWith([
    workout({ date: "2026-12-23", title: "Easy run", distance_km: 4 }),
    workout({ date: "2026-12-23", title: "Gym", distance_km: null,
      duration_min: 50 })
  ]);
  assert.equal(
    L.morningSummary(multi, "2026-12-24", at(24, 7)).yesterday,
    "2 workouts · 4 km");
  const rested = stateWith([
    workout({ date: "2026-12-20", title: "Long Slow Run" })
  ]);
  assert.match(
    L.morningSummary(rested, "2026-12-24", at(24, 7)).yesterday,
    /No log — your session waited/);
});

test("morning summary during the 11:59 pm reveal lock", () => {
  const state = stateWith([
    workout({ date: "2026-12-24", title: "Long Slow Run",
      session_index: 1, distance_km: 3 })
  ]);
  const summary = L.morningSummary(state, "2026-12-24", at(24, 9));
  assert.equal(summary.locked, true);
  assert.equal(summary.sessionLabel, "Session 1 complete");
  assert.match(summary.nextUnlock,
    /Session 2 unlocks 11:59 pm tonight/);
});

test("morning summary dismissal is per day", () => {
  assert.equal(L.shouldShowMorningSummary("", "2026-12-24"), true);
  assert.equal(
    L.shouldShowMorningSummary("2026-12-24", "2026-12-24"), false);
  assert.equal(
    L.shouldShowMorningSummary("2026-12-24", "2026-12-25"), true);
});

test("wiring: explicit permission, honest limits, SW checks", () => {
  const read = (p) => fs.readFileSync(__dirname + "/../" + p, "utf8");
  const app = read("js/app.js");
  const html = read("index.html");
  const sw = read("sw.js");
  const css = read("css/styles.css");

  /* Profile-sheet settings: toggle, time picker, snooze, off. */
  for (const id of ["reminder-enabled", "reminder-time",
      "reminder-snooze", "reminder-disable", "reminder-status"]) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.match(html, /type="time" id="reminder-time"/);
  assert.match(html, /no push server/);
  assert.match(html, /Permission is asked only when you switch/);
  assert.match(html, /never synced/);

  /* Permission is requested exactly once in code, from the
   * explicit enable toggle — never on load or time change. */
  assert.equal((app.match(/requestPermission/g) || []).length, 1);
  assert.match(app, /ONLY permission request/);

  /* Due checks on open/visibility/timer + SW notification. */
  assert.match(app, /showNotification/);
  assert.match(app, /periodicSync\.register\("ironpulse-daily-reminder"/);
  assert.match(app, /checkReminder\(true\)/);
  assert.match(app, /lastNotifiedDate = check\.date/);
  assert.match(app, /ironpulse-reminders/);

  /* Service worker: periodic sync + snooze/disable actions. */
  assert.match(sw, /addEventListener\('periodicsync'/);
  assert.match(sw, /addEventListener\('notificationclick'/);
  assert.match(sw, /action: 'snooze'/);
  assert.match(sw, /action: 'disable'/);
  assert.match(sw, /showNotification/);
  assert.match(sw, /completedDate/);

  /* Morning card: dismissible, accessible, 44px clear target. */
  assert.match(app, /aria-label="Dismiss morning summary"/);
  assert.match(app, /id="morning-summary"/);
  assert.equal((app.match(/wireMorningSummaryClear\(\);/g) || [])
    .length, 2);
  assert.match(css, /\.morning-clear \{[^}]*width: 44px; height: 44px/);
  assert.match(css, /\.reminder-toggle input\[type="checkbox"\]/);
});
