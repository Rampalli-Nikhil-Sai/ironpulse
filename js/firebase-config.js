/*
 * IronPulse cloud sync configuration.
 *
 * This is intentionally null for now: with no config, IronPulse runs
 * exactly as before, storing data only in this browser (localStorage),
 * and the Account card explains that cloud sync is not set up yet.
 *
 * To switch sync on, follow docs/firebase-setup.md and replace the null
 * below with the firebaseConfig object from your Firebase project, e.g.:
 *
 *   export const firebaseConfig = {
 *     apiKey: "AIza...",
 *     authDomain: "your-project.firebaseapp.com",
 *     projectId: "your-project",
 *     storageBucket: "your-project.firebasestorage.app",
 *     messagingSenderId: "1234567890",
 *     appId: "1:1234567890:web:abcdef"
 *   };
 *
 * The apiKey here is a public project identifier, not a secret — every
 * visitor's browser needs it to talk to Firebase. Your data is protected
 * by Firebase Authentication, the owner-only Firestore rules in
 * firestore.rules, and the authorized-domains list in the Firebase
 * console, not by hiding this object. No other code changes are needed:
 * once a real config is present, sign-in and cross-device sync activate.
 */
export const firebaseConfig = null;
