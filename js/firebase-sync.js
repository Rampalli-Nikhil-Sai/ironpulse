/*
 * IronPulse cloud sync (optional, Firebase).
 *
 * Local-first design:
 *  - localStorage is always the instant-load cache and works offline.
 *  - When js/firebase-config.js contains a real Firebase config, this
 *    module dynamically loads the Firebase modular SDK from Google's CDN
 *    (so local-only mode never depends on the network), signs the athlete
 *    in with Google or email/password, and syncs one Firestore document
 *    per user: users/{uid} = { schemaVersion, updatedAt, deviceId, state }.
 *  - Conflicts resolve by newest state.updated_at. Before cloud data
 *    overwrites local data, the local copy is stashed in localStorage as
 *    ironpulse-backup-<timestamp> so nothing is silently lost.
 *  - Signing out never deletes data from the device, but returns to
 *    the welcome gate (remembered across reloads) so a shared device
 *    does not reopen someone else's training.
 *  - First-time visitors (signed out, no meaningful local data) meet
 *    a welcome sign-in/sign-up gate before Today. Athletes with local
 *    data who never signed out are grandfathered straight inside, and
 *    a signed-in athlete (verified or not) always goes inside — sync
 *    alone stays gated on verification.
 *  - Cloud sync is gated on a verified email address: email/password
 *    sign-up sends a verification link, and until it is tapped the app
 *    stays fully local-only (no Firestore reads, writes, or listeners).
 *    Firestore rules enforce the same gate server-side.
 *
 * With no config (the default), nothing here touches the network and the
 * profile Account section simply explains that cloud sync is not set up yet.
 *
 * Account deletion (profile -> Account & sync -> Delete account)
 * re-authenticates, deletes users/{uid}, then deletes the Auth user,
 * and optionally clears this device. App Check initialises only when
 * a reCAPTCHA v3 site key is configured (see js/firebase-config.js);
 * unconfigured, its SDK is never loaded.
 */
import { firebaseConfig, appCheckConfig } from "./firebase-config.js?v=74";

const SDK_VERSION = "12.18.0";
const CDN = "https://www.gstatic.com/firebasejs/" + SDK_VERSION + "/";
const SCHEMA_VERSION = 1;
const DEVICE_KEY = "ironpulse.deviceId";
const UPLOAD_DEBOUNCE_MS = 2500;
const SIGNED_OUT_GATE_KEY = "ironpulse.signedOutGate";
const AUTH_DECISION_TIMEOUT_MS = 8000;

/* ---------------- pure sync decisions (unit-testable) ---------------- */

export function isEmptyState(state) {
  if (!state || typeof state !== "object") return true;
  const profile = state.profile || {};
  const hasProfile = !!(profile.height_cm || profile.current_weekly_km ||
    profile.goal || profile.race_date ||
    /* Athlete identity alone is meaningful data worth syncing. */
    (typeof profile.name === "string" && profile.name.trim()) ||
    profile.avatar || profile.avatar_photo);
  return !hasProfile &&
    !(Array.isArray(state.workouts) && state.workouts.length) &&
    !(Array.isArray(state.body_metrics) && state.body_metrics.length) &&
    !(Array.isArray(state.custom_exercises) && state.custom_exercises.length);
}

export function stateUpdatedMs(state) {
  const raw = state && state.updated_at;
  const ms = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(ms) ? ms : 0;
}

/*
 * Decide what to do when local state meets the cloud document.
 * remote is the Firestore document data ({state, updatedAt, ...}) or null.
 * Returns { action: "upload" | "download" | "none", backup: boolean }.
 */
export function decideSync(localState, remote) {
  if (!remote || !remote.state || typeof remote.state !== "object") {
    return { action: "upload", backup: false, reason: "no-cloud-document" };
  }
  const localEmpty = isEmptyState(localState);
  const remoteEmpty = isEmptyState(remote.state);
  if (localEmpty && remoteEmpty) {
    return { action: "none", backup: false, reason: "both-empty" };
  }
  if (localEmpty && !remoteEmpty) {
    return { action: "download", backup: false, reason: "local-empty" };
  }
  if (!localEmpty && remoteEmpty) {
    return { action: "upload", backup: false, reason: "cloud-empty" };
  }
  const localMs = stateUpdatedMs(localState);
  const remoteMs = Math.max(
    stateUpdatedMs(remote.state),
    remote.updatedAt ? (Date.parse(remote.updatedAt) || 0) : 0
  );
  if (remoteMs > localMs) {
    return { action: "download", backup: true, reason: "cloud-newer" };
  }
  if (localMs > remoteMs) {
    return { action: "upload", backup: false, reason: "local-newer" };
  }
  return { action: "none", backup: false, reason: "same-timestamp" };
}

/*
 * The verification gate, applied uniformly to every provider: Google
 * accounts normally arrive with emailVerified already true, while a
 * fresh email/password account starts unverified until the link in the
 * verification email is tapped. Only a verified user may sync.
 */
export function verificationGate(user) {
  if (!user) return { state: "signed-out", canSync: false };
  if (user.emailVerified === true) {
    return { state: "verified", canSync: true };
  }
  return { state: "unverified", canSync: false };
}

/*
 * The welcome-gate decision. authState is "unknown" (Firebase has not
 * answered yet), "signed-in", "signed-out", or "unavailable" (SDK
 * unreachable / decision timed out). Returns:
 *   "inside"          — show the app
 *   "welcome"         — show sign-in / sign-up
 *   "checking"        — welcome shell with a checking state
 *   "welcome-offline" — welcome with connect-and-retry state
 * Rules: no Firebase config means no gate (local-only app); a signed-in
 * athlete always goes inside (verification gates sync, not entry);
 * meaningful local data without an explicit sign-out is grandfathered
 * inside so nobody is locked out of their own training.
 */
export function decideWelcomeGate(input) {
  const opts = input || {};
  if (opts.configReady === false) return "inside";
  if (opts.authState === "signed-in") return "inside";
  if (opts.hasLocalData && !opts.signedOutGate) return "inside";
  if (opts.authState === "signed-out") return "welcome";
  if (opts.authState === "unavailable") return "welcome-offline";
  return "checking";
}

/* Welcome default tab: first-time visitors land on Create account;
 * a returning athlete who explicitly signed out lands on Sign in.
 * Toggling is respected across re-renders (welcomeMode persists). */
export function defaultWelcomeMode(signedOutGate) {
  return signedOutGate ? "signin" : "signup";
}

export function friendlyAuthError(err) {
  const code = (err && err.code) || "";
  const messages = {
    "auth/invalid-email": "That email address does not look right.",
    "auth/missing-password": "Enter a password.",
    "auth/weak-password": "Choose a password of at least 6 characters.",
    "auth/email-already-in-use":
      "An account with this email already exists — sign in instead.",
    "auth/invalid-credential":
      "Email or password not recognised. Check both, or reset your password below.",
    "auth/user-not-found":
      "No account with this email yet — create one, or check the address.",
    "auth/wrong-password":
      "That password does not match this account. Try again or reset it below.",
    "auth/too-many-requests":
      "Too many attempts for now. Wait a few minutes and try again.",
    "auth/network-request-failed":
      "No connection to the sign-in service. Check your internet and retry.",
    "auth/popup-closed-by-user": "Sign-in window closed before finishing.",
    "auth/cancelled-popup-request": "Sign-in was interrupted. Try again.",
    "auth/unauthorized-domain":
      "This website domain is not authorised in the Firebase project yet " +
      "(Authentication → Settings → Authorized domains).",
    "auth/unauthorized-continue-uri":
      "The verification link could not be sent because this website " +
      "domain is not authorised in the Firebase project yet " +
      "(Authentication → Settings → Authorized domains).",
    "auth/invalid-continue-uri":
      "The verification link could not be sent. Please try resending it.",
    "auth/missing-continue-uri":
      "The verification link could not be sent. Please try resending it.",
    "auth/user-token-expired":
      "Your sign-in session has expired — sign in again to continue.",
    "auth/requires-recent-login":
      "Please sign out and sign in again, then retry."
  };
  return messages[code] ||
    "Something went wrong signing in. Please try again." +
    (code ? " (" + code + ")" : "");
}


/* Sync whisper: one small line under the Today title. Success is
 * transient ("Synced · just now", fades after a few seconds);
 * anything needing attention stays put and taps through to the
 * account card. Pure so the states are unit-testable. */
export function syncWhisper(input) {
  const opts = input || {};
  if (!opts.configReady) {
    return { kind: "local", text: "Local only · tap for account",
      persistent: true };
  }
  if (!opts.signedIn) {
    return { kind: "local", text: "Local only · tap to sign in",
      persistent: true };
  }
  if (!opts.canSync) {
    return { kind: "unverified", text: "Verify email to sync",
      persistent: true };
  }
  if (opts.kind === "offline") {
    return { kind: "offline", text: "Offline · will sync later",
      persistent: true };
  }
  if (opts.kind === "error") {
    return { kind: "error", text: "Sync failed · tap for account",
      persistent: true };
  }
  if (opts.kind === "syncing") {
    return { kind: "syncing", text: "Syncing…", persistent: true };
  }
  if (opts.kind === "synced") {
    const at = opts.lastSyncedAt ? new Date(opts.lastSyncedAt) : null;
    const now = opts.now ? new Date(opts.now) : new Date();
    const fresh = at && now - at < 60000;
    return { kind: "synced", persistent: false,
      text: "Synced · " + (fresh || !at ? "just now"
        : at.toLocaleTimeString("en-GB",
            { hour: "2-digit", minute: "2-digit" })) };
  }
  return { kind: "local", text: "Local only · tap for account",
    persistent: true };
}

/*
 * App Check guard: initialise only when a real Firebase config AND a
 * reCAPTCHA v3 site key are present. Unconfigured (the default) means
 * the App Check SDK is never even downloaded, so nothing can break.
 */
export function appCheckPlan(config, appCheck) {
  if (!config || !config.apiKey || !config.projectId) {
    return { enabled: false, reason: "no-firebase-config" };
  }
  const siteKey = appCheck && typeof appCheck.recaptchaV3SiteKey === "string"
    ? appCheck.recaptchaV3SiteKey.trim() : "";
  if (!siteKey) return { enabled: false, reason: "no-site-key" };
  return { enabled: true, reason: "configured", siteKey };
}

/*
 * Account-deletion plan for a signed-in user. Deleting the Auth user
 * is a sensitive operation: Firebase requires a recent sign-in, so
 * the flow re-authenticates first — password for email/password
 * accounts, Google popup for Google accounts (either, if both are
 * linked). The Firestore document is deleted before the Auth user,
 * and only when the email is verified: unverified accounts never
 * synced (rules deny them), so there is no cloud document to delete
 * and attempting it would only fail with permission-denied.
 */
export function deletionPlan(user) {
  if (!user) {
    return { canDelete: false, providers: [], needsPassword: false,
      needsGoogle: false, deleteCloudDocument: false,
      reason: "signed-out" };
  }
  const providers = (Array.isArray(user.providerData) ? user.providerData : [])
    .map((p) => p && p.providerId).filter(Boolean);
  return {
    canDelete: true,
    providers,
    needsPassword: providers.includes("password"),
    needsGoogle: providers.includes("google.com"),
    deleteCloudDocument: verificationGate(user).canSync,
    reason: "ready"
  };
}

/* Local keys that belong to IronPulse and go when the athlete opts to
 * clear this device during account deletion: app state, drafts,
 * backups, tour/flags and the device id. Anything else in the
 * origin's storage is left untouched. */
export function localKeysToClear(keys) {
  return (Array.isArray(keys) ? keys : []).filter((key) =>
    typeof key === "string" &&
    (key === "ironpulse.v1" || key.startsWith("ironpulse.") ||
     key.startsWith("ironpulse-")));
}

/*
 * Specific deletion errors, by stage, so the athlete always knows
 * what did and did not happen. Stages: "confirm" (typed confirmation
 * / missing password), "reauth", "cloud" (Firestore document delete),
 * "auth" (Auth user delete, after the cloud document is gone).
 */
export function friendlyDeletionError(err, stage) {
  const code = (err && err.code) || "";
  if (code === "auth/requires-recent-login") {
    return "Firebase needs a fresh sign-in before deleting an account. " +
      "Sign out, sign back in, then delete the account straight away.";
  }
  if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
    return "That password does not match this account, so nothing was " +
      "deleted. Check it and try again.";
  }
  if (code === "auth/popup-closed-by-user" ||
      code === "auth/cancelled-popup-request") {
    return "Google re-authentication was closed before finishing, so " +
      "nothing was deleted.";
  }
  if (code === "auth/network-request-failed") {
    return "No connection, so the deletion did not finish. Reconnect " +
      "and try again — your account is unchanged until it succeeds.";
  }
  if (code === "auth/too-many-requests") {
    return "Too many attempts for now. Wait a few minutes and try again.";
  }
  if (code === "auth/user-mismatch") {
    return "That sign-in was for a different account, so nothing was " +
      "deleted. Re-authenticate as the account shown above.";
  }
  if (stage === "cloud") {
    return "Your cloud training data could not be deleted, so your " +
      "account was NOT deleted either. Check your connection and try " +
      "again." + (code ? " (" + code + ")" : "");
  }
  if (stage === "auth") {
    return "Your cloud training data is deleted, but the account " +
      "itself could not be removed just now. Sign in again and repeat " +
      "Delete account to finish." + (code ? " (" + code + ")" : "");
  }
  if (stage === "reauth") {
    return "Re-authentication failed, so nothing was deleted. " +
      friendlyAuthError(err);
  }
  return friendlyAuthError(err);
}

/* ---------------- browser integration ---------------- */

const inBrowser = typeof document !== "undefined";
const app = () => (typeof window !== "undefined" ? window.IronPulseApp : null);

let fb = null;            // { auth, db, authMod, fsMod }
let currentUser = null;
let unsubscribeSnapshot = null;
let uploadTimer = null;
let pendingUpload = false;
let lastSyncedAt = null;
let status = { kind: "local", text: "Local only — data stays in this browser" };
let authError = "";
let authNotice = "";
let busy = false;
let syncStartedForUid = null;
let lastVerificationCheckAt = 0;
let authResolved = false;      // onAuthStateChanged has answered once
let authUnavailable = false;   // SDK load failed / decision timed out
let gateMode = null;           // last applied decideWelcomeGate result
let welcomeMode = defaultWelcomeMode(signedOutGateFlag());
let gateTimer = null;
let initInFlight = false;
let whisperTimer = null;
let whisperShownKey = "";
let authListenerAttached = false;
let deletePanelOpen = false;   // danger-zone panel in Account & sync
let deletingAccount = false;   // suppress uploads/listener mid-deletion

function deviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID()
        : "dev-" + Date.now() + "-" + Math.floor(Math.random() * 1e9));
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch (e) {
    return "dev-unknown";
  }
}

function configReady() {
  return !!(firebaseConfig && firebaseConfig.apiKey && firebaseConfig.projectId);
}

function escapeHtml(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function setStatus(kind, text) {
  status = { kind, text };
  renderAccount();
}

function statusLine() {
  if (!configReady()) return "Cloud sync not set up yet";
  if (!currentUser) return "Not signed in — data stays in this browser";
  if (!verificationGate(currentUser).canSync) {
    return "Verify your email to switch on sync";
  }
  if (status.kind === "synced" && lastSyncedAt) {
    return "Synced · " + lastSyncedAt.toLocaleTimeString("en-GB",
      { hour: "2-digit", minute: "2-digit" });
  }
  return status.text;
}

/* Re-rendering an auth form must not eat what the athlete typed
 * (busy toggles re-render on every attempt). Capture and restore. */
function captureAuthFields(prefix) {
  const email = document.getElementById(prefix + "-email");
  const password = document.getElementById(prefix + "-password");
  return {
    email: email ? email.value : "",
    password: password ? password.value : ""
  };
}

function restoreAuthFields(prefix, saved) {
  if (!saved) return;
  const email = document.getElementById(prefix + "-email");
  const password = document.getElementById(prefix + "-password");
  if (email && saved.email) email.value = saved.email;
  if (password && saved.password) password.value = saved.password;
}


function updateWhisper() {
  const el = document.getElementById("account-status-line");
  if (!el) return;
  const w = syncWhisper({
    configReady: configReady(),
    signedIn: !!currentUser,
    canSync: !!(currentUser && verificationGate(currentUser).canSync),
    kind: status.kind,
    lastSyncedAt: lastSyncedAt,
    now: new Date()
  });
  el.textContent = w.text;
  el.setAttribute("data-kind", w.kind);
  const key = w.kind + "|" + w.text + "|" +
    (lastSyncedAt ? lastSyncedAt.getTime() : "");
  if (w.persistent) {
    clearTimeout(whisperTimer);
    el.classList.remove("whisper-faded");
    whisperShownKey = key;
    return;
  }
  /* Transient success: show for a few seconds, then fade. The same
   * sync event re-rendering must not restart the clock. */
  if (key === whisperShownKey && el.classList.contains("whisper-faded")) {
    return;
  }
  if (key !== whisperShownKey) {
    whisperShownKey = key;
    el.classList.remove("whisper-faded");
    clearTimeout(whisperTimer);
    whisperTimer = setTimeout(() => {
      el.classList.add("whisper-faded");
    }, 4000);
  }
}

/* Re-rendering must not eat a half-filled deletion panel either. */
function captureDeleteFields() {
  const confirm = document.getElementById("delete-confirm-input");
  const password = document.getElementById("delete-password-input");
  const clear = document.getElementById("delete-clear-local");
  return {
    confirm: confirm ? confirm.value : "",
    password: password ? password.value : "",
    clearLocal: clear ? clear.checked : true
  };
}

function restoreDeleteFields(saved) {
  if (!saved) return;
  const confirm = document.getElementById("delete-confirm-input");
  const password = document.getElementById("delete-password-input");
  const clear = document.getElementById("delete-clear-local");
  if (confirm && saved.confirm) confirm.value = saved.confirm;
  if (password && saved.password) password.value = saved.password;
  if (clear) clear.checked = saved.clearLocal !== false;
}

/* Backup reminder shown to every signed-in athlete in Account & sync:
 * sync is not a backup (a deletion or bad overwrite syncs too), the
 * JSON export is. */
function backupReminderHtml() {
  return '<div class="account-backup">' +
    "<p><strong>Keep a backup.</strong> Sync copies changes to every " +
    "device — including deletions. Export a JSON backup now and then " +
    "and keep it somewhere safe; it restores via Stats → Your data.</p>" +
    '<button type="button" class="btn btn-ghost" id="account-export-btn"' +
    (busy ? " disabled" : "") + ">Export backup JSON</button></div>";
}

/*
 * Danger zone: delete account. Two steps — a plain Delete account
 * button, then a panel that says exactly what goes, reminds about
 * exporting first, re-authenticates (password and/or Google), asks
 * for a typed DELETE, and offers clearing this device (on by
 * default). Nothing destructive happens from the first tap.
 */
function dangerZoneHtml() {
  if (!deletePanelOpen) {
    return '<div class="account-danger">' +
      '<button type="button" class="btn btn-danger" ' +
      'id="delete-account-btn"' + (busy ? " disabled" : "") +
      ">Delete account</button></div>";
  }
  const plan = deletionPlan(currentUser);
  const cloudLine = plan.deleteCloudDocument
    ? "your synced training data in the cloud (profile, workouts, " +
      "weigh-ins, photo)"
    : "your account (nothing has synced to the cloud yet, so there " +
      "is no cloud training data to delete)";
  let reauthHtml = "";
  if (plan.needsPassword) {
    reauthHtml +=
      '<label>Confirm your password<input type="password" ' +
      'id="delete-password-input" autocomplete="current-password" ' +
      'autocapitalize="none" autocorrect="off" spellcheck="false" ' +
      'enterkeyhint="next" placeholder="Your account password"></label>';
  }
  if (plan.needsGoogle) {
    reauthHtml +=
      '<p class="muted">You will be asked to sign in with Google ' +
      "again to confirm it is you" +
      (plan.needsPassword ? " — or just use your password above" : "") +
      ".</p>";
  }
  if (!plan.needsPassword && !plan.needsGoogle) {
    reauthHtml +=
      '<p class="muted">Firebase may ask you to sign in again ' +
      "before the account can be deleted.</p>";
  }
  return '<div class="account-danger account-danger-open" ' +
    'id="delete-account-panel">' +
    "<h4>Delete your account?</h4>" +
    "<p>This permanently deletes " + cloudLine + " and your IronPulse " +
    "sign-in. <strong>It cannot be undone.</strong> Other devices " +
    "signed in to this account will be signed out; data already on " +
    "those devices stays there until cleared on each one.</p>" +
    "<p><strong>Export a backup first</strong> if you might ever want " +
    "this training history again — after deletion we cannot recover it.</p>" +
    '<button type="button" class="btn btn-ghost" ' +
    'id="delete-export-btn"' + (busy ? " disabled" : "") +
    ">Export backup JSON first</button>" +
    reauthHtml +
    '<label class="delete-clear-row">' +
    '<input type="checkbox" id="delete-clear-local" checked> ' +
    "Also clear IronPulse data on this device (training, profile, " +
    "drafts and local backups)</label>" +
    '<label>Type DELETE to confirm<input type="text" ' +
    'id="delete-confirm-input" autocomplete="off" autocapitalize="characters" ' +
    'autocorrect="off" spellcheck="false" enterkeyhint="go" ' +
    'placeholder="DELETE"></label>' +
    '<div class="button-row">' +
    '<button type="button" class="btn btn-danger" ' +
    'id="delete-account-confirm-btn"' + (busy ? " disabled" : "") + ">" +
    (busy ? "Deleting…" : "Permanently delete my account") + "</button>" +
    '<button type="button" class="btn btn-ghost" ' +
    'id="delete-account-cancel-btn"' + (busy ? " disabled" : "") +
    ">Keep my account</button></div></div>";
}

function wireAccountExtras(savedDelete) {
  const exportBtn = document.getElementById("account-export-btn");
  if (exportBtn) {
    exportBtn.addEventListener("click", () => {
      if (app() && app().exportData) app().exportData();
    });
  }
  const deleteExportBtn = document.getElementById("delete-export-btn");
  if (deleteExportBtn) {
    deleteExportBtn.addEventListener("click", () => {
      if (app() && app().exportData) app().exportData();
    });
  }
  const openBtn = document.getElementById("delete-account-btn");
  if (openBtn) {
    openBtn.addEventListener("click", () => {
      deletePanelOpen = true;
      authError = ""; authNotice = "";
      renderAccount();
      const heading = document.querySelector("#delete-account-panel h4");
      if (heading) {
        heading.setAttribute("tabindex", "-1");
        heading.focus({ preventScroll: false });
      }
    });
  }
  const cancelBtn = document.getElementById("delete-account-cancel-btn");
  if (cancelBtn) {
    cancelBtn.addEventListener("click", () => {
      deletePanelOpen = false;
      authError = "";
      renderAccount();
      const btn = document.getElementById("delete-account-btn");
      if (btn) btn.focus({ preventScroll: true });
    });
  }
  const confirmBtn = document.getElementById("delete-account-confirm-btn");
  if (confirmBtn) {
    confirmBtn.addEventListener("click", () => { void deleteAccount(); });
  }
  restoreDeleteFields(savedDelete);
}

function renderAccount() {
  if (!inBrowser) return;
  /* While the welcome gate is up, sign-in errors belong on the welcome
   * screen, never in the (hidden) account section in the profile sheet. */
  if (gateMode && gateMode !== "inside") return;
  const savedAuth = captureAuthFields("auth");
  const savedDelete = captureDeleteFields();
  updateWhisper();

  const body = document.getElementById("account-body");
  if (!body) return;

  if (!configReady()) {
    body.innerHTML =
      '<p class="muted">Cloud sync <strong>not set up yet</strong> — ' +
      "data lives in this browser. Use Export JSON (Stats) to move it.</p>" +
      '<p class="sync-status">☁ Local only — nothing leaves this device.</p>';
    return;
  }

  if (!fb) {
    body.innerHTML = '<p class="muted">Loading sign-in…</p>';
    return;
  }

  const errorHtml = authError
    ? '<p class="account-error" role="alert">' + escapeHtml(authError) + "</p>" : "";
  const noticeHtml = authNotice
    ? '<p class="account-notice">' + escapeHtml(authNotice) + "</p>" : "";

  if (currentUser) {
    const who = currentUser.displayName
      ? escapeHtml(currentUser.displayName) + " · " + escapeHtml(currentUser.email || "")
      : escapeHtml(currentUser.email || "Signed in");
    if (!verificationGate(currentUser).canSync) {
      body.innerHTML =
        '<p class="account-who">✓ Signed in as <strong>' + who + "</strong></p>" +
        '<p class="sync-status">✉ Verify your email to switch on sync</p>' +
        "<p class=\"muted\">Tap the verification link sent to <strong>" +
        escapeHtml(currentUser.email || "your email") +
        "</strong> (check spam). Until then: fully local, nothing uploaded.</p>" +
        errorHtml + noticeHtml +
        '<div class="button-row">' +
        '<button type="button" class="btn btn-primary" ' +
        'id="check-verification-btn"' + (busy ? " disabled" : "") +
        ">I\u2019ve verified — check again</button>" +
        '<button type="button" class="btn btn-ghost" ' +
        'id="resend-verification-btn"' + (busy ? " disabled" : "") +
        ">Resend verification email</button>" +
        '<button type="button" class="btn btn-ghost" id="sign-out-btn"' +
        (busy ? " disabled" : "") + ">Sign out</button></div>" +
        "<p class=\"muted\">Signing out deletes nothing on this device.</p>" +
        backupReminderHtml() + dangerZoneHtml();
      document.getElementById("check-verification-btn")
        .addEventListener("click", () => { void checkVerification(true); });
      document.getElementById("resend-verification-btn")
        .addEventListener("click", () => { void resendVerification(); });
      document.getElementById("sign-out-btn")
        .addEventListener("click", signOutUser);
      wireAccountExtras(savedDelete);
      return;
    }
    body.innerHTML =
      '<p class="account-who">✓ Signed in as <strong>' + who + "</strong></p>" +
      '<p class="sync-status">☁ ' + escapeHtml(statusLine()) + "</p>" +
      "<p class=\"muted\">Syncs automatically. Signing out deletes nothing here.</p>" +
      errorHtml + noticeHtml +
      '<div class="button-row">' +
      '<button type="button" class="btn btn-ghost" id="sync-now-btn"' +
      (busy ? " disabled" : "") + ">" + (busy ? "Syncing\u2026" : "Sync now") + "</button>" +
      '<button type="button" class="btn btn-ghost" id="sign-out-btn"' +
      (busy ? " disabled" : "") + ">Sign out</button></div>" +
      backupReminderHtml() + dangerZoneHtml();
    document.getElementById("sign-out-btn")
      .addEventListener("click", signOutUser);
    document.getElementById("sync-now-btn")
      .addEventListener("click", () => { void manualSync(); });
    wireAccountExtras(savedDelete);
    return;
  }

  body.innerHTML =
    '<p class="muted">Sign in to sync across devices. Private to your account.</p>' +
    errorHtml + noticeHtml +
    '<button type="button" class="btn btn-google btn-wide" id="google-signin-btn"' +
    (busy ? " disabled" : "") + ">Continue with Google</button>" +
    '<p class="account-divider"><span>or with email</span></p>' +
    '<form id="email-auth-form">' +
    '<label>Email<input type="email" id="auth-email" autocomplete="email" ' +
    'inputmode="email" autocapitalize="none" autocorrect="off" ' +
    'spellcheck="false" enterkeyhint="next" required placeholder="you@example.com"></label>' +
    '<label>Password<input type="password" id="auth-password" ' +
    'autocomplete="current-password" autocapitalize="none" ' +
    'autocorrect="off" spellcheck="false" enterkeyhint="go" required minlength="6" ' +
    'placeholder="At least 6 characters"></label>' +
    '<div class="button-row">' +
    '<button type="submit" class="btn btn-primary" id="email-signin-btn"' +
    (busy ? " disabled" : "") + ">Sign in</button>" +
    '<button type="button" class="btn btn-ghost" id="email-signup-btn"' +
    (busy ? " disabled" : "") + ">Create account</button>" +
    '<button type="button" class="btn btn-ghost" id="reset-password-btn"' +
    (busy ? " disabled" : "") + ">Forgot password?</button>" +
    "</div></form>" +
    '<p class="sync-status">☁ ' + escapeHtml(statusLine()) + "</p>";

  document.getElementById("google-signin-btn")
    .addEventListener("click", () => { void signInWithGoogle(); });
  document.getElementById("email-auth-form")
    .addEventListener("submit", (event) => {
      event.preventDefault();
      void emailAuth(false, "auth");
    });
  document.getElementById("email-signup-btn")
    .addEventListener("click", () => { void emailAuth(true, "auth"); });
  document.getElementById("reset-password-btn")
    .addEventListener("click", () => { void resetPassword("auth"); });
  restoreAuthFields("auth", savedAuth);
}

function setBusy(value) {
  busy = value;
  renderAccount();
  renderWelcome();
}

function authField(id) {
  const el = document.getElementById(id);
  return el ? el.value.trim() : "";
}

async function signInWithGoogle() {
  if (!fb || busy) return;
  authError = ""; authNotice = ""; setBusy(true);
  const provider = new fb.authMod.GoogleAuthProvider();
  try {
    await fb.authMod.signInWithPopup(fb.auth, provider);
  } catch (err) {
    const code = (err && err.code) || "";
    if (code === "auth/popup-blocked" ||
        code === "auth/operation-not-supported-in-this-environment" ||
        code === "auth/web-storage-unsupported") {
      /* Installed PWAs and strict browsers can block popups: redirect. */
      try {
        await fb.authMod.signInWithRedirect(fb.auth, provider);
        return;
      } catch (redirectErr) {
        authError = friendlyAuthError(redirectErr);
      }
    } else {
      authError = friendlyAuthError(err);
    }
  } finally {
    setBusy(false);
  }
}

async function sendVerificationEmail(user) {
  const settings = {
    url: window.location.origin + window.location.pathname,
    handleCodeInApp: false
  };
  try {
    await fb.authMod.sendEmailVerification(user, settings);
  } catch (err) {
    const code = (err && err.code) || "";
    if (code === "auth/unauthorized-continue-uri" ||
        code === "auth/invalid-continue-uri" ||
        code === "auth/missing-continue-uri") {
      /* Domain not authorised for the return link yet: still send the
       * verification email, just without the custom return URL. */
      await fb.authMod.sendEmailVerification(user);
      return;
    }
    throw err;
  }
}

async function resendVerification() {
  if (!fb || !currentUser || busy) return;
  authError = ""; authNotice = ""; setBusy(true);
  try {
    await sendVerificationEmail(currentUser);
    authNotice = "Verification email sent to " +
      (currentUser.email || "your inbox") +
      " — tap the link in it (check spam/junk too), then check again here.";
  } catch (err) {
    authError = (err && err.code) === "auth/too-many-requests"
      ? "Too many verification emails requested. Wait a few minutes, " +
        "then try resending — and check spam/junk for the earlier ones."
      : friendlyAuthError(err);
  } finally {
    setBusy(false);
  }
}

async function startSyncIfVerified() {
  if (!currentUser || !verificationGate(currentUser).canSync) return false;
  if (syncStartedForUid === currentUser.uid) {
    renderAccount();
    return true;
  }
  syncStartedForUid = currentUser.uid;
  renderAccount();
  await initialSync();
  return true;
}

/*
 * Re-read the account from Firebase so a verification tapped in the
 * inbox (often on another device) is picked up, force-refresh the ID
 * token so Firestore rules see email_verified, and start syncing.
 */
async function checkVerification(manual) {
  if (!fb || !currentUser || busy) return;
  if (verificationGate(currentUser).canSync) {
    await startSyncIfVerified();
    return;
  }
  if (manual) { authError = ""; authNotice = ""; setBusy(true); }
  try {
    await currentUser.reload();
    await currentUser.getIdToken(true);
    if (verificationGate(currentUser).canSync) {
      authNotice = "Email verified — cloud sync is on.";
      if (app()) app().toast("Email verified — your data will now sync.");
      await startSyncIfVerified();
    } else if (manual) {
      authNotice = "Not verified yet. Tap the link in the email we sent " +
        "to " + (currentUser.email || "your inbox") +
        " (check spam/junk), then check again.";
    }
  } catch (err) {
    if (manual) authError = friendlyAuthError(err);
    else console.warn("IronPulse verification re-check failed", err);
  } finally {
    if (manual) setBusy(false);
    else renderAccount();
  }
}

async function emailAuth(createAccount, prefix) {
  if (!fb || busy) return;
  prefix = prefix || "auth";
  const email = authField(prefix + "-email");
  const password = document.getElementById(prefix + "-password")?.value || "";
  authError = ""; authNotice = "";
  if (!email || !password) {
    authError = "Enter your email and password.";
    renderAccount();
    return;
  }
  setBusy(true);
  try {
    if (createAccount) {
      const credential = await fb.authMod
        .createUserWithEmailAndPassword(fb.auth, email, password);
      try {
        await sendVerificationEmail(credential.user);
        authNotice = "Account created. We sent a verification link to " +
          email + " — tap it (check spam/junk too) to switch on cloud " +
          "sync. IronPulse keeps working on this device meanwhile.";
      } catch (sendErr) {
        authNotice = "Account created, but the verification email " +
          "could not be sent just now.";
        authError = friendlyAuthError(sendErr) +
          " Use Resend verification email in your profile (pencil → Account & sync).";
      }
      /* Unverified athletes go inside (sync stays gated); make sure
       * they know the one step that switches sync on. */
      if (app()) {
        app().toast("Account created — verify your email to switch on sync.");
      }
    } else {
      await fb.authMod.signInWithEmailAndPassword(fb.auth, email, password);
    }
  } catch (err) {
    authError = friendlyAuthError(err);
  } finally {
    setBusy(false);
  }
}

async function resetPassword(prefix) {
  if (!fb || busy) return;
  const email = authField((prefix || "auth") + "-email");
  authError = ""; authNotice = "";
  if (!email) {
    authError = "Type your email above first, then tap Forgot password.";
    renderAccount();
    return;
  }
  setBusy(true);
  try {
    await fb.authMod.sendPasswordResetEmail(fb.auth, email);
    authNotice = "Password reset email sent to " + email + ".";
  } catch (err) {
    authError = friendlyAuthError(err);
  } finally {
    setBusy(false);
  }
}

async function signOutUser() {
  if (!fb || busy) return;
  if (!window.confirm(
      "Sign out of IronPulse? Your training stays safe on this " +
      "device and in your account; sign back in anytime.")) return;
  setBusy(true);
  /* Set the gate flag before signing out: the auth listener fires
   * during signOut and must already see the explicit-sign-out intent.
   * Data stays on the device; signing back in restores it. */
  try { localStorage.setItem(SIGNED_OUT_GATE_KEY, "1"); } catch (e) {}
  /* A different athlete may sign in next on this device: clear any
   * profile-setup skip so a new empty profile gets onboarding. */
  try { localStorage.removeItem("ironpulse.profileSetupDismissed"); } catch (e) {}
  welcomeMode = "signin"; /* returning athlete: Sign in tab */
  deletePanelOpen = false;
  try {
    await fb.authMod.signOut(fb.auth);
    if (app() && app().closeProfileSheet) app().closeProfileSheet();
    evaluateGate();
    if (app()) app().toast("Signed out. Your training stays safe on this device.");
  } catch (err) {
    try { localStorage.removeItem(SIGNED_OUT_GATE_KEY); } catch (e) {}
    authError = friendlyAuthError(err);
    evaluateGate();
  } finally {
    setBusy(false);
  }
}

/*
 * Delete the account, in the only safe order:
 *   1. typed confirmation + re-authentication (password, or Google
 *      popup; either when both are linked and no password was typed)
 *   2. delete the Firestore document users/{uid} (verified accounts;
 *      unverified accounts never synced, so there is nothing there)
 *   3. delete the Firebase Auth user
 *   4. optionally clear this device (default), then land on welcome
 * Uploads and the snapshot listener are stopped first so a debounced
 * save cannot recreate the document between steps 2 and 3. If a step
 * fails, the error says exactly what did/did not happen and sync is
 * restarted for the still-signed-in athlete.
 */
async function deleteAccount() {
  if (!fb || !currentUser || busy || deletingAccount) return;
  const plan = deletionPlan(currentUser);
  const fields = captureDeleteFields();
  authError = ""; authNotice = "";
  if (fields.confirm.trim() !== "DELETE") {
    authError = "Type DELETE in the confirmation box to delete your " +
      "account — nothing has been deleted.";
    renderAccount();
    const input = document.getElementById("delete-confirm-input");
    if (input) { input.setAttribute("aria-invalid", "true"); input.focus(); }
    return;
  }
  if (plan.needsPassword && !plan.needsGoogle && !fields.password) {
    authError = "Enter your password to confirm it is you — nothing " +
      "has been deleted.";
    renderAccount();
    const input = document.getElementById("delete-password-input");
    if (input) { input.setAttribute("aria-invalid", "true"); input.focus(); }
    return;
  }

  deletingAccount = true;
  setBusy(true);
  clearTimeout(uploadTimer);
  pendingUpload = false;
  if (unsubscribeSnapshot) {
    unsubscribeSnapshot();
    unsubscribeSnapshot = null;
  }
  let stage = "reauth";
  try {
    if (plan.needsPassword && fields.password) {
      const credential = fb.authMod.EmailAuthProvider.credential(
        currentUser.email, fields.password);
      await fb.authMod.reauthenticateWithCredential(currentUser, credential);
    } else if (plan.needsGoogle) {
      await fb.authMod.reauthenticateWithPopup(
        currentUser, new fb.authMod.GoogleAuthProvider());
    }
    if (plan.deleteCloudDocument) {
      stage = "cloud";
      await fb.fsMod.deleteDoc(userDocRef());
    }
    stage = "auth";
    await fb.authMod.deleteUser(currentUser);

    /* Gone. Clear this device if asked (default), then welcome. The
     * gate flag is set after any clear so the welcome screen shows
     * even though local data may be empty; a fresh sign-up is the
     * default tab for someone whose account no longer exists. */
    deletePanelOpen = false;
    if (fields.clearLocal && app() && app().clearLocalData) {
      app().clearLocalData();
    }
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        keys.push(localStorage.key(i));
      }
      if (fields.clearLocal) {
        localKeysToClear(keys).forEach((key) => {
          try { localStorage.removeItem(key); } catch (e) {}
        });
      }
      localStorage.setItem(SIGNED_OUT_GATE_KEY, "1");
      localStorage.removeItem("ironpulse.profileSetupDismissed");
    } catch (e) { /* storage unavailable; gate still evaluates below */ }
    welcomeMode = "signup";
    authNotice = "Your account and cloud data have been deleted." +
      (fields.clearLocal
        ? " This device has been cleared too."
        : " Data on this device was kept, as you chose.");
    syncStartedForUid = null;
    lastSyncedAt = null;
    status = { kind: "local", text: "Not signed in — data stays in this browser" };
    if (app() && app().closeProfileSheet) app().closeProfileSheet();
    /* onAuthStateChanged also fires with null; evaluating now lands
     * on welcome immediately either way. */
    evaluateGate();
    renderWelcome();
  } catch (err) {
    authError = friendlyDeletionError(err, stage);
    /* Still signed in (unless the auth user really is gone): restart
     * sync so the account keeps working after a failed deletion. */
    if (currentUser && verificationGate(currentUser).canSync &&
        stage !== "auth") {
      syncStartedForUid = null;
      void startSyncIfVerified();
    }
  } finally {
    deletingAccount = false;
    setBusy(false);
    if (gateMode && gateMode !== "inside") renderWelcome();
  }
}

/* ---------------- sync engine ---------------- */

function userDocRef() {
  return fb.fsMod.doc(fb.db, "users", currentUser.uid);
}

function cleanState(state) {
  /* JSON round-trip drops undefined values Firestore would reject. */
  return JSON.parse(JSON.stringify(state));
}

async function uploadNow() {
  if (!fb || !currentUser || !app() || deletingAccount) return false;
  if (!verificationGate(currentUser).canSync) {
    pendingUpload = true;
    setStatus("unverified", "Verify your email to switch on sync");
    return false;
  }
  pendingUpload = false;
  if (!navigator.onLine) {
    pendingUpload = true;
    setStatus("offline", "Offline — changes will sync when you reconnect");
    return false;
  }
  setStatus("syncing", "Syncing…");
  try {
    const state = cleanState(app().getState());
    if (!state.updated_at) state.updated_at = new Date().toISOString();
    await fb.fsMod.setDoc(userDocRef(), {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: state.updated_at,
      deviceId: deviceId(),
      state
    });
    lastSyncedAt = new Date();
    setStatus("synced", "Synced");
    return true;
  } catch (err) {
    pendingUpload = true;
    setStatus("error",
      "Sync failed — your data is safe on this device and will retry");
    console.warn("IronPulse sync upload failed", err);
    return false;
  }
}

/* Manual Sync now (profile sheet): the only sync that pops a toast —
 * success shows "Sync successful" for exactly 2 seconds; failure
 * stays longer with the action. Auto-sync stays whisper-only. */
async function manualSync() {
  if (busy) return;
  setBusy(true);
  try {
    const ok = await uploadNow();
    if (!app()) return;
    if (ok) {
      app().toast("Sync successful \u2713", 2000);
    } else if (status.kind === "offline") {
      app().toast("Offline — will sync when you reconnect.", 6000);
    } else {
      app().toast("Sync failed — data safe here, will retry.", 6000);
    }
  } finally {
    setBusy(false);
  }
}

function scheduleUpload() {
  if (deletingAccount) return;
  pendingUpload = true;
  if (!currentUser || !verificationGate(currentUser).canSync) return;
  clearTimeout(uploadTimer);
  uploadTimer = setTimeout(() => { void uploadNow(); }, UPLOAD_DEBOUNCE_MS);
}

/* Called by app.js after every local save. */
function onLocalSave() {
  scheduleUpload();
}

function applyRemote(remote, decision) {
  if (!app()) return;
  const result = app().applyRemoteState(remote.state, {
    backup: decision.backup
  });
  lastSyncedAt = new Date();
  setStatus("synced", "Synced");
  if (decision.backup && result && result.backupKey) {
    app().toast(
      "Synced newer data from another device. Your previous copy on " +
      "this device was backed up first.");
  } else if (decision.reason === "local-empty") {
    app().toast("Welcome back — your training data was restored from the cloud.");
  }
}

async function initialSync() {
  if (!verificationGate(currentUser).canSync) return;
  setStatus("syncing", "Syncing…");
  try {
    const snap = await fb.fsMod.getDoc(userDocRef());
    const remote = snap.exists() ? snap.data() : null;
    const decision = decideSync(app().getState(), remote);
    if (decision.action === "download") {
      applyRemote(remote, decision);
    } else if (decision.action === "upload") {
      /* Give legacy local data a real timestamp before first upload. */
      if (app().touchState) app().touchState();
      await uploadNow();
    } else {
      lastSyncedAt = new Date();
      setStatus("synced", "Synced");
    }
    if (snap.metadata && snap.metadata.fromCache && !navigator.onLine) {
      setStatus("offline", "Offline — showing data saved on this device");
    }
  } catch (err) {
    pendingUpload = true;
    setStatus(navigator.onLine ? "error" : "offline",
      navigator.onLine
        ? "Sync failed — your data is safe on this device and will retry"
        : "Offline — changes will sync when you reconnect");
    console.warn("IronPulse initial sync failed", err);
  }
  listenForRemoteChanges();
}

function listenForRemoteChanges() {
  if (!verificationGate(currentUser).canSync) return;
  if (unsubscribeSnapshot) unsubscribeSnapshot();
  unsubscribeSnapshot = fb.fsMod.onSnapshot(userDocRef(), (snap) => {
    if (!currentUser || !app() || !snap.exists()) return;
    if (snap.metadata && snap.metadata.hasPendingWrites) return;
    const remote = snap.data();
    /* Ignore echoes of this device's own writes. */
    const local = app().getState();
    if (remote.deviceId === deviceId() &&
        remote.updatedAt === local.updated_at) return;
    const decision = decideSync(local, remote);
    if (decision.action === "download") {
      applyRemote(remote, decision);
    } else if (decision.action === "upload") {
      scheduleUpload();
    }
  }, (err) => {
    console.warn("IronPulse sync listener error", err);
    setStatus("error",
      "Sync interrupted — your data is safe on this device and will retry");
  });
}

async function handleUser(user) {
  currentUser = user;
  authResolved = true;
  authUnavailable = false;
  clearTimeout(gateTimer);
  if (user) {
    try { localStorage.removeItem(SIGNED_OUT_GATE_KEY); } catch (e) {}
  }
  /* Signed-in (verified or not) goes inside; signed-out follows the
   * grandfather / explicit-sign-out rules. See decideWelcomeGate. */
  evaluateGate();
  authError = "";
  /* Prefill the athlete-name field from the account's display name
   * (Google sign-in) when no name is saved yet. The app only fills an
   * empty field; nothing is saved until the athlete saves the profile. */
  if (user && user.displayName && app() &&
      typeof app().suggestAthleteName === "function") {
    app().suggestAthleteName(user.displayName);
  }
  if (!user) {
    if (unsubscribeSnapshot) { unsubscribeSnapshot(); unsubscribeSnapshot = null; }
    clearTimeout(uploadTimer);
    syncStartedForUid = null;
    lastSyncedAt = null;
    status = { kind: "local", text: "Not signed in — data stays in this browser" };
    renderAccount();
    return;
  }
  if (!verificationGate(user).canSync) {
    /* Signed in but email not verified: fully local-only. No Firestore
     * reads, writes, or listeners until the link is tapped. */
    if (unsubscribeSnapshot) { unsubscribeSnapshot(); unsubscribeSnapshot = null; }
    clearTimeout(uploadTimer);
    syncStartedForUid = null;
    status = { kind: "unverified", text: "Verify your email to switch on sync" };
    renderAccount();
    return;
  }
  await startSyncIfVerified();
}


/* ---------------- welcome gate ---------------- */

function hasLocalData() {
  if (app() && typeof app().hasData === "function") return app().hasData();
  try {
    const raw = localStorage.getItem("ironpulse.v1");
    return !isEmptyState(raw ? JSON.parse(raw) : null);
  } catch (e) {
    return false;
  }
}

function signedOutGateFlag() {
  try {
    return localStorage.getItem(SIGNED_OUT_GATE_KEY) === "1";
  } catch (e) {
    return false;
  }
}

function renderWelcome() {
  if (!inBrowser) return;
  const body = document.getElementById("welcome-body");
  if (!body) return;
  if (gateMode === "checking") {
    body.innerHTML =
      '<p class="welcome-checking" role="status">' +
      '<span class="welcome-spinner" aria-hidden="true"></span>' +
      "Checking your sign-in…</p>";
    return;
  }
  if (gateMode === "welcome-offline") {
    body.innerHTML =
      '<p class="account-error" role="alert">We could not reach the ' +
      "sign-in service. Connect to the internet to sign in or create " +
      "your account" +
      (hasLocalData()
        ? " — your training on this device is safe meanwhile."
        : ".") +
      "</p>" +
      '<button type="button" class="btn btn-primary btn-wide" ' +
      'id="welcome-retry-btn">Retry connection</button>';
    document.getElementById("welcome-retry-btn")
      .addEventListener("click", () => { retryGateConnection(); });
    return;
  }
  if (gateMode !== "welcome") return;

  const saved = captureAuthFields("welcome");
  const signup = welcomeMode === "signup";
  const errorHtml = authError
    ? '<p class="account-error" role="alert">' + escapeHtml(authError) + "</p>" : "";
  const noticeHtml = authNotice
    ? '<p class="account-notice" role="status">' + escapeHtml(authNotice) + "</p>" : "";
  const returningNote = signedOutGateFlag() && hasLocalData()
    ? '<p class="welcome-returning">Welcome back — your training here is safe.</p>'
    : "";

  body.innerHTML =
    returningNote + errorHtml + noticeHtml +
    '<button type="button" class="btn btn-google btn-wide" ' +
    'id="welcome-google-btn"' + (busy ? " disabled" : "") +
    ">Continue with Google</button>" +
    '<p class="account-divider"><span>or with email</span></p>' +
    '<div class="welcome-toggle" role="group" ' +
    'aria-label="Sign in or create account">' +
    '<button type="button" class="welcome-toggle-btn' +
    (!signup ? " active" : "") + '" id="welcome-mode-signin" ' +
    'aria-pressed="' + (!signup) + '">Sign in</button>' +
    '<button type="button" class="welcome-toggle-btn' +
    (signup ? " active" : "") + '" id="welcome-mode-signup" ' +
    'aria-pressed="' + signup + '">Create account</button></div>' +
    '<form id="welcome-auth-form">' +
    '<label>Email<input type="email" id="welcome-email" ' +
    'autocomplete="email" inputmode="email" autocapitalize="none" ' +
    'autocorrect="off" spellcheck="false" enterkeyhint="next" required placeholder="you@example.com"></label>' +
    '<label>Password<input type="password" id="welcome-password" ' +
    'autocomplete="' + (signup ? "new-password" : "current-password") +
    '" autocapitalize="none" autocorrect="off" spellcheck="false" ' +
    'enterkeyhint="go" required minlength="6" placeholder="' +
    (signup ? "At least 6 characters" : "Your password") + '"></label>' +
    (signup
      ? '<p class="muted welcome-verify-note">We email a verification ' +
        "link to switch on sync. Start training straight away.</p>"
      : "") +
    '<button type="submit" class="btn btn-primary btn-wide" ' +
    'id="welcome-submit-btn"' + (busy ? " disabled" : "") + ">" +
    (busy ? "One moment…" : signup ? "Create account" : "Sign in") +
    "</button>" +
    (signup ? "" :
      '<button type="button" class="btn btn-ghost btn-wide" ' +
      'id="welcome-reset-btn"' + (busy ? " disabled" : "") +
      ">Forgot password?</button>") +
    "</form>";

  restoreAuthFields("welcome", saved);
  document.getElementById("welcome-google-btn")
    .addEventListener("click", () => { void signInWithGoogle(); });
  document.getElementById("welcome-mode-signin")
    .addEventListener("click", () => {
      welcomeMode = "signin"; authError = ""; renderWelcome();
    });
  document.getElementById("welcome-mode-signup")
    .addEventListener("click", () => {
      welcomeMode = "signup"; authError = ""; renderWelcome();
    });
  document.getElementById("welcome-auth-form")
    .addEventListener("submit", (event) => {
      event.preventDefault();
      void emailAuth(welcomeMode === "signup", "welcome");
    });
  const resetBtn = document.getElementById("welcome-reset-btn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => { void resetPassword("welcome"); });
  }
}

/*
 * Apply a gate decision to the DOM. Focus moves only on a real
 * transition (welcome appears, or the athlete enters from it), never
 * on the initial grandfathered/signed-in load.
 */
function applyGate(decision) {
  const previous = gateMode;
  gateMode = decision;
  const welcome = document.getElementById("welcome");
  const rootEl = document.documentElement;
  if (decision === "inside") {
    rootEl.classList.remove("gate-pending", "gate-checking", "gate-active");
    rootEl.classList.add("gate-inside");
    document.body.classList.remove("gate-active");
    renderAccount();
    if (welcome) welcome.setAttribute("aria-hidden", "true");
    if (previous === "welcome" || previous === "welcome-offline") {
      /* Only a real sign-in transition moves focus. On a plain refresh
       * the gate passes through "checking" first; focusing the Today
       * heading then left a visible outline box around TODAY. */
      /* New athlete with an empty profile lands on build-your-profile
       * next (splash -> welcome -> profile -> Today), so focus there. */
      const heading = rootEl.classList.contains("profile-pending")
        ? document.getElementById("profile-onboarding-heading")
        : document.getElementById("today-heading");
      if (heading) {
        heading.setAttribute("tabindex", "-1");
        heading.focus({ preventScroll: true });
      }
      window.scrollTo({ top: 0 });
    }
  } else {
    rootEl.classList.add("gate-pending", "gate-active");
    rootEl.classList.remove("gate-inside", "gate-checking");
    document.body.classList.add("gate-active");
    if (welcome) welcome.removeAttribute("aria-hidden");
    renderWelcome();
    if (decision === "welcome" && previous !== "welcome") {
      const heading = document.getElementById("welcome-heading");
      if (heading) heading.focus({ preventScroll: true });
    }
  }
  /* "checking" does not resolve the splash: it holds (capped by its
   * own fallback) to give Firebase a chance to answer, so returning
   * athletes go splash -> Today without a welcome flash. */
  if (decision !== "checking" &&
      typeof window.__ironpulseGateResolve === "function") {
    window.__ironpulseGateResolve();
  }
}

function evaluateGate() {
  if (!inBrowser) return;
  const authState = !authResolved
    ? (authUnavailable ? "unavailable" : "unknown")
    : (currentUser ? "signed-in" : "signed-out");
  applyGate(decideWelcomeGate({
    configReady: configReady(),
    authState,
    hasLocalData: hasLocalData(),
    signedOutGate: signedOutGateFlag()
  }));
}

/* Retry from the welcome screen: actually re-attempt SDK load + auth
 * instead of reloading the page. A late auth answer still wins. */
function retryGateConnection() {
  if (initInFlight || authResolved) { evaluateGate(); return; }
  authUnavailable = false;
  authError = "";
  evaluateGate(); /* back to "checking" behind the gate */
  void initFirebase();
}

async function initFirebase() {
  if (initInFlight) return;
  initInFlight = true;
  renderAccount();
  evaluateGate();
  if (!configReady()) { initInFlight = false; return; }
  /* If Firebase has not answered in reasonable time (slow network,
   * blocked CDN), fall back instead of trapping the athlete behind
   * the splash/checking state. A late answer still wins. */
  clearTimeout(gateTimer);
  gateTimer = setTimeout(() => {
    if (!authResolved) {
      authUnavailable = true;
      evaluateGate();
    }
  }, AUTH_DECISION_TIMEOUT_MS);
  try {
    const [appMod, authMod, fsMod] = await Promise.all([
      import(CDN + "firebase-app.js"),
      import(CDN + "firebase-auth.js"),
      import(CDN + "firebase-firestore.js")
    ]);
    const firebaseApp = (appMod.getApps && appMod.getApps().length)
      ? appMod.getApp()
      : appMod.initializeApp(firebaseConfig);
    /* App Check, guarded: only with a configured site key, and a
     * failure here must never break sign-in/sync (enforcement is a
     * separate console switch the owner turns on after monitoring —
     * see docs/launch-checklist.md). */
    const check = appCheckPlan(firebaseConfig, appCheckConfig);
    if (check.enabled) {
      try {
        const appCheckMod = await import(CDN + "firebase-app-check.js");
        appCheckMod.initializeAppCheck(firebaseApp, {
          provider: new appCheckMod.ReCaptchaV3Provider(check.siteKey),
          isTokenAutoRefreshEnabled: true
        });
      } catch (err) {
        console.warn("IronPulse App Check unavailable; continuing", err);
      }
    }
    const auth = authMod.getAuth(firebaseApp);
    let db;
    try {
      /* Offline cache so signed-in data survives gym dead-zones. */
      db = fsMod.initializeFirestore(firebaseApp, {
        localCache: fsMod.persistentLocalCache({
          tabManager: fsMod.persistentMultipleTabManager()
        })
      });
    } catch (e) {
      db = fsMod.getFirestore(firebaseApp);
    }
    fb = { auth, db, authMod, fsMod };
    try {
      await authMod.getRedirectResult(auth);
    } catch (err) {
      authError = friendlyAuthError(err);
    }
    if (!authListenerAttached) {
      authListenerAttached = true;
      authMod.onAuthStateChanged(auth, (user) => { void handleUser(user); });
    }
    renderAccount();
  } catch (err) {
    console.warn("IronPulse cloud sync unavailable", err);
    authUnavailable = true;
    evaluateGate();
    if (gateMode !== "inside") return; /* error lives on welcome */
    const body = document.getElementById("account-body");
    if (body) {
      body.innerHTML =
        '<p class="muted">Cloud sync could not load (you may be offline). ' +
        "IronPulse keeps working with data stored in this browser; " +
        "reopen the app when you have a connection to sign in.</p>" +
        '<p class="sync-status">☁ Local only for now.</p>';
    }
    status = { kind: "error", text: "Sync unavailable offline" };
    updateWhisper();
  } finally {
    initInFlight = false;
  }
}

if (inBrowser) {
  window.IronPulseSync = { onLocalSave };
  window.__ironpulseRetryGate = retryGateConnection;
  evaluateGate();
  window.addEventListener("online", () => {
    if (!authResolved && authUnavailable) retryGateConnection();
    if (currentUser && verificationGate(currentUser).canSync) {
      if (pendingUpload) void uploadNow();
      else setStatus("synced", "Synced");
    }
  });
  window.addEventListener("offline", () => {
    if (currentUser && verificationGate(currentUser).canSync) {
      setStatus("offline", "Offline — changes will sync when you reconnect");
    }
  });
  /* Returning from the inbox: pick up a just-tapped verification link
   * without making the athlete hunt for the button (throttled). */
  const recheckOnReturn = () => {
    if (!fb || !currentUser || busy) return;
    if (verificationGate(currentUser).canSync) return;
    const now = Date.now();
    if (now - lastVerificationCheckAt < 10000) return;
    lastVerificationCheckAt = now;
    void checkVerification(false);
  };
  window.addEventListener("focus", recheckOnReturn);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") recheckOnReturn();
  });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { void initFirebase(); });
  } else {
    void initFirebase();
  }
}
