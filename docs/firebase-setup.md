# IronPulse — Firebase Setup (owner guide)

IronPulse's sign-in and cross-device sync are **activated**, connected
to the owner's Firebase project **`iron-pulse-with-muse`** on the free
Spark plan (config in [`js/firebase-config.js`](../js/firebase-config.js)).
This guide records the one-time owner setup for future maintainers —
e.g. if the project ever needs recreating. It takes about 10 minutes,
costs nothing on Spark, and needs no code changes beyond pasting one
config object.

**Status (2026-12-20):** owner setup complete — project and web app
created, Firestore database created, web config committed to the app,
Google + Email/Password sign-in providers enabled,
`rampalli-nikhil-sai.github.io` added to authorized domains, and the
latest `firestore.rules` published (console steps confirmed by the
owner), and the owner confirmed live sign-in and automatic sync
working on 2026-12-20.

## What you get

- **Welcome gate:** first-time visitors (signed out, no local training
  data) see a welcome screen after the loading splash and sign in or
  create an account before entering Today — no guest mode. Returning
  signed-in athletes go straight inside. Athletes with meaningful
  local data who never explicitly signed out are grandfathered inside
  (the Account card still invites sign-in), so nobody is locked out of
  their own training. An explicit sign-out returns to the welcome
  screen and is remembered across reloads; data stays on the device
  and signing back in restores it. If Firebase is unreachable for a
  brand-new visitor, the gate stays on the welcome screen with a
  connect-and-retry state (retry re-attempts the sign-in service in
  place) rather than a dead end or a drop into Today. Sequencing is
  structural — splash, then welcome, then Today — with the app shell
  hidden from the initial markup until the gate decision is "inside",
  so a stale cached stylesheet cannot reveal Today under the gate. Unverified email accounts go inside immediately —
  verification gates sync only, never entry.
- Sign in with Google or email/password, with password-reset emails.
  New email/password accounts get a **verification link** by email;
  cloud sync stays off (app fully local-only) until the link is tapped.
  Google accounts are normally verified already.
- Each athlete's data (profile, workouts, custom exercises, weigh-ins)
  syncs automatically between their phone, tablet, and computer.
- Data stays available offline (browser storage + Firestore cache) and
  syncs when a connection returns.
- Every account is private: Firestore rules allow each user to read and
  write **only their own document**. Nobody can list users or peek at
  someone else's training data.

## Step 1 — Create the Firebase project (free)

1. Go to the [Firebase console](https://console.firebase.google.com/)
   and sign in with your Google account.
2. **Create a project** (name it e.g. `ironpulse`). Google Analytics is
   optional — you can leave it off.
3. Stay on the **Spark plan**: it is free, needs **no credit card**, and
   includes Authentication plus Cloud Firestore with generous quotas
   (below). Do not upgrade to Blaze unless you outgrow it.

## Step 2 — Register the web app and copy the config

1. In the project overview, click the **Web** icon (`</>`) to add a web
   app. Nickname it `ironpulse-web`. You do **not** need Firebase
   Hosting — the app already lives on GitHub Pages.
2. Firebase shows a `firebaseConfig` object. Copy it.
3. Paste it into [`js/firebase-config.js`](../js/firebase-config.js),
   replacing `null`, and push. That single change activates sync —
   no other code changes are needed.

> **Is it safe to commit the config?** Yes. The `apiKey` in a web
> config is a public project identifier, not a secret — every visitor's
> browser needs it to reach Firebase. Security comes from three other
> things, all covered below: Authentication (who you are), Firestore
> rules (what you may touch), and authorized domains (where sign-in is
> allowed from). Never commit a *service account* key or Admin SDK
> credential — IronPulse never needs one.

## Step 3 — Enable sign-in methods

1. Firebase console → **Authentication** → **Get started**.
2. **Sign-in method** tab → enable **Google** (pick a support email).
3. Enable **Email/Password** as well (leave "email link" off).
4. **Settings** tab → **Authorized domains** → **Add domain**:
   `rampalli-nikhil-sai.github.io`
   (`localhost` is already allowed for local testing.)

Without the authorized domain, Google sign-in on the live site fails
with an "unauthorized domain" error; the app surfaces that message
plainly if it happens. The authorized domain also matters for email
verification: the verification email's link returns the athlete to the
app, and Firebase only allows return URLs on authorized domains. (If
the domain is missing, the app still sends the verification email,
just without the custom return link.)

### Email verification behaviour

- Creating an email/password account immediately sends a verification
  email. The Account card then shows "Verify your email to switch on
  sync", with **Resend verification email** and **I've verified —
  check again** buttons. Returning to the app tab/window also
  re-checks automatically.
- Until verified, nothing is uploaded, downloaded, or listened to —
  the app works fully local-only, and signing out still keeps local
  data on the device. The Firestore rules enforce the same gate
  server-side (`email_verified` must be true), so even a tampered
  client cannot sync from an unverified account.
- No OTP is involved, and verification emails are free on Spark.
- To customise the email, go to Authentication → **Templates** →
  **Email address verification**: you can edit the sender name,
  subject, and message. Keep the `%LINK%` placeholder in the body.
  The same Templates area holds the password-reset email.

## Step 4 — Create the Firestore database

1. Firebase console → **Firestore Database** → **Create database**.
2. Choose **production mode** (locked down by default — the rules in
   Step 5 open exactly one door per user).
3. Pick a location close to your users. For India, `asia-south1`
   (Mumbai) is the natural choice. **This cannot be changed later**
   without creating a new project, so choose deliberately.

## Step 5 — Paste the security rules

1. Firestore Database → **Rules** tab.
2. Replace the contents with [`firestore.rules`](../firestore.rules)
   from this repository and click **Publish**.

The rules enforce the whole security model:

- Each user owns one document, `users/{uid}`.
- Only that user (`request.auth.uid == uid`) **with a verified email
  address** (`request.auth.token.email_verified == true`) may get,
  create, update, or delete it. Unverified accounts get no database
  access at all. Listing the `users` collection is denied outright.
- Writes must match the app's document shape
  (`schemaVersion`, `updatedAt`, `deviceId`, `state`) — the database
  cannot be abused as free arbitrary storage.
- Everything else is denied.

You can sanity-check in the console's Rules Playground: simulate a
`get` on `/users/someone-else` while authenticated as another user —
it must deny. Also simulate a `get` on your own `/users/<uid>` with
`email_verified` set to false in the simulated token — that must deny
too, and allow once it is true.

## Step 6 — Verify

1. Push the config change and wait a minute for GitHub Pages.
2. Open the live app in a private/incognito window → the welcome
   gate should offer Continue with Google and Create account
   (selected by default) / Sign in; after signing in, new athletes
   build their profile before Today. Inside the app, Today →
   **Account & sync** (pencil → profile sheet) shows identity and sync status; Today carries only the sync whisper.
3. Sign in, log a session, then open the app on another device/browser,
   sign in with the same account, and watch the data arrive. Also test
   the email path once: create an email/password account, confirm the
   verification email arrives, confirm the app stays local-only until
   you tap the link, then tap it and watch sync switch on.
4. In the Firebase console → Firestore → Data, you should see
   `users/<your-uid>` with your state. Sign in as a second account and
   confirm it gets its own separate document.

The app pins the Firebase JS SDK at 12.18.0 (loaded from Google's CDN as modules); the config object is version-independent, so bumping the SDK is a separate, verified change.

## Free quotas (Spark plan)

At the time of writing, Spark includes per day: **50,000 document
reads, 20,000 writes, 20,000 deletes**, plus **1 GiB** of stored data
and 10 GiB/month egress,
and Authentication is free for email/password and Google sign-in.
IronPulse writes one small document per change (debounced) and reads it
on sign-in and on change, so a single athlete uses a tiny fraction of
that; even hundreds of daily users fit comfortably.

If a quota is ever exceeded on Spark, Firestore simply stops serving
until the daily reset — the app keeps working offline from local
storage and syncs again afterwards. There is no surprise bill, because
Spark has no payment method attached.

## How sync resolves conflicts

- localStorage is the instant, offline copy; Firestore is the shared
  copy. Every change stamps `state.updated_at`.
- On sign-in: no cloud document → upload local. Empty local + cloud
  data → download. Both have data → **newer `updated_at` wins**, and
  before cloud data overwrites local data, the local copy is backed up
  in the browser as `ironpulse-backup-<timestamp>`.
- While signed in, edits upload after a short debounce, and changes
  from other devices arrive live via a Firestore listener.
- Signing out never deletes data from the device.

This is last-write-wins at whole-state level, which suits one athlete
training on a few devices. It is not designed for two people editing
the same account simultaneously.

## Account deletion, privacy and App Check (built)

- **Account deletion** lives in profile → Account & sync → Delete
  account: export reminder first, typed-DELETE confirmation,
  re-authentication (password and/or Google), then it deletes the
  Firestore `users/{uid}` document, then the Firebase Auth user, and
  optionally clears the device (default on) before returning to the
  welcome screen. Unverified accounts never synced, so only the
  sign-in is deleted. No rules change was needed — the existing
  owner-only `delete` rule covers the document.
- **Privacy policy + terms of use** are in-app pages linked from the
  welcome screen and Account & sync, accurate to behaviour
  (localStorage + Firebase, browser voice processing, no ads/sale,
  export and deletion controls).
- **Backup reminder**: Account & sync reminds athletes that sync
  copies deletions too and offers Export backup JSON in place.
- **App Check** is integrated but guarded: it initialises only when
  `appCheckConfig.recaptchaV3SiteKey` in
  [`js/firebase-config.js`](../js/firebase-config.js) is set, and a
  failure never blocks sign-in. Owner console steps (register
  reCAPTCHA v3, paste site key, monitor, then enforce) are in
  [launch-checklist.md](launch-checklist.md).

## Scaling up later

See [launch-checklist.md](launch-checklist.md) for the full owner
checklist. In short:

- **Blaze (pay-as-you-go)** if you outgrow Spark: set a budget alert in
  Google Cloud Billing on day one, and keep an eye on reads/writes in
  the Firebase console usage tab.
- **Stronger password policy** in Authentication settings when
  strangers start signing up. (Email verification is already built in:
  sync is gated on it in both the app and the Firestore rules.)
- **Backups**: JSON export in the app covers individual athletes;
  scheduled Firestore exports (Blaze) cover the whole project.
- **Data model evolution**: `schemaVersion` on the sync document lets
  future app versions migrate state safely.
