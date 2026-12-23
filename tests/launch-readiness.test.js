"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

let syncPromise = null;
function loadSync() {
  if (!syncPromise) {
    syncPromise = import(pathToFileURL(path.join(root, "js/firebase-sync.js")));
  }
  return syncPromise;
}

test("deletion plan: reauth method follows linked providers", async () => {
  const sync = await loadSync();
  const google = sync.deletionPlan({
    emailVerified: true,
    providerData: [{ providerId: "google.com" }]
  });
  assert.equal(google.canDelete, true);
  assert.equal(google.needsGoogle, true);
  assert.equal(google.needsPassword, false);
  assert.equal(google.deleteCloudDocument, true);

  const password = sync.deletionPlan({
    emailVerified: true,
    providerData: [{ providerId: "password" }]
  });
  assert.equal(password.needsPassword, true);
  assert.equal(password.needsGoogle, false);
  assert.equal(password.deleteCloudDocument, true);

  const both = sync.deletionPlan({
    emailVerified: true,
    providerData: [{ providerId: "password" }, { providerId: "google.com" }]
  });
  assert.equal(both.needsPassword, true);
  assert.equal(both.needsGoogle, true);
});

test("deletion plan: unverified has no cloud doc; signed-out cannot delete", async () => {
  const sync = await loadSync();
  const unverified = sync.deletionPlan({
    emailVerified: false,
    providerData: [{ providerId: "password" }]
  });
  assert.equal(unverified.canDelete, true);
  assert.equal(unverified.deleteCloudDocument, false);
  assert.equal(sync.deletionPlan(null).canDelete, false);
});

test("deletion errors are specific per code and stage", async () => {
  const sync = await loadSync();
  assert.match(
    sync.friendlyDeletionError({ code: "auth/requires-recent-login" }, "auth"),
    /fresh sign-in/);
  assert.match(
    sync.friendlyDeletionError({ code: "auth/wrong-password" }, "reauth"),
    /nothing was deleted/);
  assert.match(
    sync.friendlyDeletionError({ code: "auth/popup-closed-by-user" }, "reauth"),
    /nothing was deleted/);
  assert.match(
    sync.friendlyDeletionError({ code: "permission-denied" }, "cloud"),
    /account was NOT deleted/);
  assert.match(
    sync.friendlyDeletionError({ code: "auth/network-request-failed" }, "cloud"),
    /did not finish/);
  assert.match(
    sync.friendlyDeletionError({ code: "auth/internal-error" }, "auth"),
    /cloud training data is deleted, but the account/);
});

test("deletion flow order in source: reauth, cloud doc, auth user, clear, welcome", () => {
  const src = read("js/firebase-sync.js");
  const flow = src.slice(src.indexOf("async function deleteAccount"));
  const reauth = flow.indexOf("reauthenticateWith");
  const cloud = flow.indexOf("deleteDoc(userDocRef())");
  const auth = flow.indexOf("deleteUser(currentUser)");
  const clear = flow.indexOf("clearLocalData()");
  const gate = flow.indexOf("evaluateGate()");
  assert.ok(reauth > -1 && cloud > reauth, "reauth before cloud delete");
  assert.ok(auth > cloud, "cloud doc deleted before auth user");
  assert.ok(clear > auth, "local clear after auth delete");
  assert.ok(gate > clear, "welcome gate after clear");
  assert.match(flow, /fields\.confirm\.trim\(\) !== "DELETE"/);
  assert.match(flow, /deletingAccount = true/);
  /* Uploads cannot recreate the document mid-deletion. */
  assert.match(src, /if \(deletingAccount\) return;/);
});

test("clear-local keys: only IronPulse keys, backups and drafts included", async () => {
  const sync = await loadSync();
  const keys = [
    "ironpulse.v1", "ironpulse.deviceId", "ironpulse.logDraft",
    "ironpulse-backup-2026-12-23", "ironpulse.signedOutGate",
    "other-app", "firebase:authUser:xyz"
  ];
  assert.deepEqual(sync.localKeysToClear(keys), keys.slice(0, 5));
  assert.deepEqual(sync.localKeysToClear(null), []);
});

test("account UI: backup reminder, export, danger zone with defaults", () => {
  const src = read("js/firebase-sync.js");
  assert.match(src, /Keep a backup\./);
  assert.match(src, /id="account-export-btn"/);
  assert.match(src, /Export a backup first/);
  assert.match(src, /id="delete-export-btn"/);
  assert.match(src, /id="delete-account-btn"/);
  assert.match(src, /Permanently delete my account/);
  assert.match(src, /Keep my account/);
  /* Clear-local defaults ON. */
  assert.match(src, /id="delete-clear-local" checked/);
  assert.match(src, /Type DELETE to confirm/);
  /* Both signed-in branches (verified + unverified) get the extras. */
  assert.equal((src.match(/backupReminderHtml\(\) \+ dangerZoneHtml\(\)/g) || []).length, 2);
});

test("App Check guard: off without config or site key, on with both", async () => {
  const sync = await loadSync();
  const config = { apiKey: "k", projectId: "p" };
  assert.equal(sync.appCheckPlan(null, { recaptchaV3SiteKey: "s" }).enabled, false);
  assert.equal(sync.appCheckPlan(config, null).enabled, false);
  assert.equal(sync.appCheckPlan(config, { recaptchaV3SiteKey: "" }).enabled, false);
  assert.equal(sync.appCheckPlan(config, { recaptchaV3SiteKey: "  " }).enabled, false);
  const on = sync.appCheckPlan(config, { recaptchaV3SiteKey: " site-key " });
  assert.equal(on.enabled, true);
  assert.equal(on.siteKey, "site-key");
});

test("App Check integration is guarded and cannot break sign-in", () => {
  const src = read("js/firebase-sync.js");
  assert.match(src, /appCheckPlan\(firebaseConfig, appCheckConfig\)/);
  assert.match(src, /if \(check\.enabled\)/);
  assert.match(src, /firebase-app-check\.js/);
  assert.match(src, /ReCaptchaV3Provider\(check\.siteKey\)/);
  assert.match(src, /App Check unavailable; continuing/);
  /* Shipped config leaves the site key empty (owner fills it in). */
  assert.match(read("js/firebase-config.js"), /recaptchaV3SiteKey: ""/);
});

test("privacy policy and terms: linked from welcome and profile account", () => {
  const html = read("index.html");
  const welcome = html.slice(html.indexOf('id="welcome"'),
    html.indexOf('id="profile-onboarding"'));
  assert.match(welcome, /data-legal="privacy"/);
  assert.match(welcome, /data-legal="terms"/);
  const account = html.slice(html.indexOf('id="profile-account"'),
    html.indexOf('id="legal-backdrop"'));
  assert.match(account, /data-legal="privacy"/);
  assert.match(account, /data-legal="terms"/);
  assert.match(html, /id="legal-privacy"/);
  assert.match(html, /id="legal-terms"/);
  const app = read("js/app.js");
  assert.match(app, /function openLegal/);
  assert.match(app, /\[data-legal\]/);
});

test("privacy copy is accurate: Firebase, local, voice, no sale/ads, deletion/export", () => {
  const html = read("index.html");
  const privacy = html.slice(html.indexOf('id="legal-privacy"'),
    html.indexOf('id="legal-terms"'));
  for (const phrase of [
    "local storage", "Firebase", "users/{your-account-id}",
    "speech recognition", "does not receive, record or store your audio",
    "No advertising", "never sold", "Export", "Delete account",
    "body weight", "Unverified email accounts stay fully local"
  ]) {
    assert.ok(privacy.includes(phrase), `privacy mentions: ${phrase}`);
  }
  const terms = html.slice(html.indexOf('id="legal-terms"'));
  for (const phrase of [
    "Not medical advice", "delete your account", "Acceptable use",
    "Your training data is yours"
  ]) {
    assert.ok(terms.includes(phrase), `terms mentions: ${phrase}`);
  }
});

test("launch checklist doc covers owner console actions", () => {
  const doc = read("docs/launch-checklist.md");
  for (const phrase of [
    "Blaze", "budget alert", "Authorized domains", "firestore.rules",
    "App Check", "reCAPTCHA", "enforcement", "backup",
    "scheduled export", "throwaway", "contact email"
  ]) {
    assert.ok(doc.toLowerCase().includes(phrase.toLowerCase()),
      `checklist mentions: ${phrase}`);
  }
});
