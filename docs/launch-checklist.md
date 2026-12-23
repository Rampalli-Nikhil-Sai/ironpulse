# IronPulse — Public Launch & Security Checklist (owner)

What shipped in the app for public-launch readiness: in-app **account
deletion** (profile → Account & sync → Delete account:
re-authentication, deletes the Firestore `users/{uid}` document, then
the Firebase Auth user, optional device clear), **privacy policy +
terms of use** in-app (linked from the welcome screen and Account &
sync), a **backup/export reminder** in Account & sync, and **guarded
App Check** integration that stays completely off until a reCAPTCHA
v3 site key is configured. This checklist is the owner-side console
work that code cannot do. Work through it before promoting the app
publicly; tick items in this file as they are verified.

## Before promoting publicly

- [ ] **Privacy contact email.** The in-app privacy policy currently
      points people at the GitHub repository. Add a dedicated contact
      email (a free alias is fine), put it in the policy's contact
      paragraph in `index.html`, and bump the version. Never ask users
      to post health data in public issues.
- [ ] **Test account deletion end-to-end with throwaway accounts**
      (never your real one): one Google account and one
      email/password account, each verified, with some logged data.
      Confirm: export works first; wrong password / closed Google
      popup deletes nothing; typed-DELETE confirmation is required;
      after deletion the Firestore `users/{uid}` document is gone in
      the console, the user is gone from Authentication → Users, the
      app lands on the welcome screen, and (with the default ticked)
      this device's data is cleared. Also test an **unverified**
      email account: it deletes the sign-in with no cloud document
      (nothing ever synced).
- [ ] **Re-read the privacy policy and terms in the app** against
      reality (data collected, voice processing, deletion, export)
      and confirm the effective date. Get legal advice if you plan to
      charge money or target a specific country — health-adjacent
      data (weight/BMI) is sensitive in several jurisdictions
      (e.g. GDPR special-category, India's DPDP Act).

## Firebase console — security

- [ ] **Authorized domains** (Authentication → Settings →
      Authorized domains): only `rampalli-nikhil-sai.github.io`,
      `localhost`, and the default `*.firebaseapp.com` /
      `*.web.app` entries you actually need. Remove anything else.
      Re-check after any domain change — a missing domain breaks
      Google sign-in and verification return links.
- [ ] **Firestore rules published and current**: Firestore Database
      → Rules must match [`firestore.rules`](../firestore.rules) in
      this repo (owner-only `users/{uid}`, verified-email gate, shape
      validation, no listing, everything else denied). Republish
      whenever the file changes. Sanity-check in the Rules Playground:
      another user's document denies; own document with
      `email_verified: false` denies; own document verified allows;
      `list` on `users` denies.
- [ ] **Sign-in providers**: only Google and Email/Password enabled
      (email-link off). Consider Authentication → Settings → password
      policy (minimum length / complexity) before strangers sign up;
      raising it does not lock out existing passwords.
- [ ] **Email templates** (Authentication → Templates): sender name,
      verification and password-reset copy; keep the `%LINK%`
      placeholder. Send yourself both emails and check spam-folder
      behaviour.
- [ ] **App Check** (abuse protection; code is already guarded):
      1. Firebase console → **App Check** → register the web app
         with **reCAPTCHA v3** (create the reCAPTCHA keys when
         prompted; add `rampalli-nikhil-sai.github.io` as a domain
         in the reCAPTCHA admin console).
      2. Copy the **site key** into `appCheckConfig.recaptchaV3SiteKey`
         in [`js/firebase-config.js`](../js/firebase-config.js),
         bump the app version, push, and confirm sign-in + sync still
         work live. With the key empty, App Check is never loaded.
      3. For local testing, use an App Check **debug token**
         (console → App Check → your app → debug tokens) rather than
         weakening production settings.
      4. Watch App Check metrics for a few days of real traffic.
         Only when verified requests dominate, turn on
         **enforcement** for Cloud Firestore and Authentication —
         enforcing early can lock out real users whose tokens fail.
      5. If enforcement ever breaks sign-in, turn enforcement off in
         the console first (instant), then debug.
- [ ] **Quotas and abuse**: check Authentication/Firestore usage
      weekly at first. Spark (free) simply stops serving Firestore
      at quota until reset — no surprise bill — but sign-in abuse
      (credential stuffing, spam sign-ups) is possible on any public
      auth endpoint; App Check enforcement plus email verification
      are the mitigations already wired.

## Blaze, budgets and backups

- [ ] **Decide Spark vs Blaze.** Spark is free with daily quotas and
      no payment method. Move to **Blaze (pay-as-you-go)** only when
      quotas or features (scheduled exports, App Check enforcement
      at scale) require it.
- [ ] **If/when Blaze**: on day one, set a **budget alert** in
      Google Cloud Billing (e.g. alert at 50% / 90% / 100% of a small
      monthly budget) and check the Firebase usage tab weekly. A
      budget alert notifies; it does not cap spending automatically.
- [ ] **Backups**: athletes have JSON export/import in-app (Stats →
      Your data, plus the Account & sync reminder). Project-level
      backup needs Blaze: enable **scheduled Firestore exports** to a
      Cloud Storage bucket (or point-in-time recovery), and test a
      restore into a scratch project once. Until then, the owner's
      own JSON export is the backup of record — take one before any
      rules/config change.
- [ ] **Sync document size**: one document per user, 1 MiB cap; the
      app warns at 70%/90%. If real users approach it, plan the
      subcollection migration before it blocks sync.

## Release hygiene (every version)

- [ ] Bump `ironpulse-vN` cache + every `?v=N` asset URL together
      (service worker, `index.html`, firebase-config import);
      `tests/version.test.js` guards alignment. Docs-only changes
      need no bump.
- [ ] `npm test` green locally and in GitHub Actions CI before
      announcing; verify the remote commit, then a versioned live
      asset, then the phone update — three separate states.
- [ ] Phone-check the flows code cannot prove: sign-in (Google +
      email), verification link, voice entry, deletion with a
      throwaway account, offline open from home screen.

## Known limitations (honest list)

- Account deletion removes the cloud document and sign-in; data on
  the athlete's **other devices** remains until cleared there, and
  Google may retain encrypted backups for a limited period.
- An account whose email becomes unverified after having synced
  cannot delete its cloud document from the app (rules require a
  verified email); verifying again, then deleting, resolves it.
- Last-write-wins whole-state sync suits one athlete on a few
  devices, not simultaneous editors.
- The privacy policy/terms are plain-language and accurate to the
  app's behaviour, but they are not legal advice.
