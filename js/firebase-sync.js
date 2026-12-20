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
 *  - Signing out never deletes data from the device.
 *
 * With no config (the default), nothing here touches the network and the
 * Account card simply explains that cloud sync is not set up yet.
 */
import { firebaseConfig } from "./firebase-config.js";

const SDK_VERSION = "12.18.0";
const CDN = "https://www.gstatic.com/firebasejs/" + SDK_VERSION + "/";
const SCHEMA_VERSION = 1;
const DEVICE_KEY = "ironpulse.deviceId";
const UPLOAD_DEBOUNCE_MS = 2500;

/* ---------------- pure sync decisions (unit-testable) ---------------- */

export function isEmptyState(state) {
  if (!state || typeof state !== "object") return true;
  const hasProfile = !!(state.profile &&
    (state.profile.height_cm || state.profile.current_weekly_km ||
     state.profile.goal || state.profile.race_date));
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
      "(Authentication → Settings → Authorized domains)."
  };
  return messages[code] ||
    "Something went wrong signing in. Please try again." +
    (code ? " (" + code + ")" : "");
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
  if (status.kind === "synced" && lastSyncedAt) {
    return "Synced · " + lastSyncedAt.toLocaleTimeString("en-GB",
      { hour: "2-digit", minute: "2-digit" });
  }
  return status.text;
}

function renderAccount() {
  if (!inBrowser) return;
  const header = document.getElementById("account-status-line");
  if (header) header.textContent = "☁ " + statusLine();

  const body = document.getElementById("account-body");
  if (!body) return;

  if (!configReady()) {
    body.innerHTML =
      '<p class="muted">Cloud sync is <strong>not set up yet</strong>, so ' +
      "your training data currently lives only in this browser. Sign-in " +
      "with Google or email, and automatic sync across devices, switch " +
      "on as soon as the app owner adds the Firebase project config " +
      "(see <code>docs/firebase-setup.md</code> in the repository). " +
      "Until then, use Export JSON on the Stats tab to move your data.</p>" +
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
    body.innerHTML =
      '<p class="account-who">✓ Signed in as <strong>' + who + "</strong></p>" +
      '<p class="sync-status">☁ ' + escapeHtml(statusLine()) + "</p>" +
      "<p class=\"muted\">Your profile, workouts and weigh-ins sync " +
      "automatically to your other devices. Signing out keeps a copy of " +
      "your data on this device — it does not delete anything.</p>" +
      errorHtml + noticeHtml +
      '<div class="button-row">' +
      '<button type="button" class="btn btn-ghost" id="sync-now-btn"' +
      (busy ? " disabled" : "") + ">Sync now</button>" +
      '<button type="button" class="btn btn-ghost" id="sign-out-btn"' +
      (busy ? " disabled" : "") + ">Sign out</button></div>";
    document.getElementById("sign-out-btn")
      .addEventListener("click", signOutUser);
    document.getElementById("sync-now-btn")
      .addEventListener("click", () => { void uploadNow(); });
    return;
  }

  body.innerHTML =
    '<p class="muted">Sign in to keep your training data safe across ' +
    "devices. Your data is private to your account — only you can read " +
    "or change it.</p>" +
    errorHtml + noticeHtml +
    '<button type="button" class="btn btn-google btn-wide" id="google-signin-btn"' +
    (busy ? " disabled" : "") + ">Continue with Google</button>" +
    '<p class="account-divider"><span>or with email</span></p>' +
    '<form id="email-auth-form">' +
    '<label>Email<input type="email" id="auth-email" autocomplete="email" ' +
    'required placeholder="you@example.com"></label>' +
    '<label>Password<input type="password" id="auth-password" ' +
    'autocomplete="current-password" required minlength="6" ' +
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
      void emailAuth(false);
    });
  document.getElementById("email-signup-btn")
    .addEventListener("click", () => { void emailAuth(true); });
  document.getElementById("reset-password-btn")
    .addEventListener("click", () => { void resetPassword(); });
}

function setBusy(value) {
  busy = value;
  renderAccount();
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

async function emailAuth(createAccount) {
  if (!fb || busy) return;
  const email = authField("auth-email");
  const password = document.getElementById("auth-password")?.value || "";
  authError = ""; authNotice = "";
  if (!email || !password) {
    authError = "Enter your email and password.";
    renderAccount();
    return;
  }
  setBusy(true);
  try {
    if (createAccount) {
      await fb.authMod.createUserWithEmailAndPassword(fb.auth, email, password);
      authNotice = "Account created — your data will now sync across devices.";
    } else {
      await fb.authMod.signInWithEmailAndPassword(fb.auth, email, password);
    }
  } catch (err) {
    authError = friendlyAuthError(err);
  } finally {
    setBusy(false);
  }
}

async function resetPassword() {
  if (!fb || busy) return;
  const email = authField("auth-email");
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
  setBusy(true);
  try {
    await fb.authMod.signOut(fb.auth);
    if (app()) app().toast("Signed out. Your data stays on this device.");
  } catch (err) {
    authError = friendlyAuthError(err);
  } finally {
    setBusy(false);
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
  if (!fb || !currentUser || !app()) return;
  pendingUpload = false;
  if (!navigator.onLine) {
    pendingUpload = true;
    setStatus("offline", "Offline — changes will sync when you reconnect");
    return;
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
  } catch (err) {
    pendingUpload = true;
    setStatus("error",
      "Sync failed — your data is safe on this device and will retry");
    console.warn("IronPulse sync upload failed", err);
  }
}

function scheduleUpload() {
  pendingUpload = true;
  if (!currentUser) return;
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
  authError = "";
  if (!user) {
    if (unsubscribeSnapshot) { unsubscribeSnapshot(); unsubscribeSnapshot = null; }
    clearTimeout(uploadTimer);
    lastSyncedAt = null;
    status = { kind: "local", text: "Not signed in — data stays in this browser" };
    renderAccount();
    return;
  }
  renderAccount();
  await initialSync();
}

async function initFirebase() {
  renderAccount();
  if (!configReady()) return;
  try {
    const [appMod, authMod, fsMod] = await Promise.all([
      import(CDN + "firebase-app.js"),
      import(CDN + "firebase-auth.js"),
      import(CDN + "firebase-firestore.js")
    ]);
    const firebaseApp = appMod.initializeApp(firebaseConfig);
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
    authMod.onAuthStateChanged(auth, (user) => { void handleUser(user); });
    renderAccount();
  } catch (err) {
    console.warn("IronPulse cloud sync unavailable", err);
    const body = document.getElementById("account-body");
    if (body) {
      body.innerHTML =
        '<p class="muted">Cloud sync could not load (you may be offline). ' +
        "IronPulse keeps working with data stored in this browser; " +
        "reopen the app when you have a connection to sign in.</p>" +
        '<p class="sync-status">☁ Local only for now.</p>';
    }
    const header = document.getElementById("account-status-line");
    if (header) header.textContent = "☁ Local only — sync unavailable offline";
  }
}

if (inBrowser) {
  window.IronPulseSync = { onLocalSave };
  window.addEventListener("online", () => {
    if (currentUser && pendingUpload) void uploadNow();
    else if (currentUser) setStatus("synced", "Synced");
  });
  window.addEventListener("offline", () => {
    if (currentUser) {
      setStatus("offline", "Offline — changes will sync when you reconnect");
    }
  });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { void initFirebase(); });
  } else {
    void initFirebase();
  }
}
