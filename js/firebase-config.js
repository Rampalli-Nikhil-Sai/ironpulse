/*
 * IronPulse cloud sync configuration.
 *
 * Connected to the owner's Firebase project "iron-pulse-with-muse"
 * (free Spark plan). With this config present, sign-in (Google and
 * email/password, with email verification) and cross-device Firestore
 * sync are active; signed-out or unverified use stays local-only.
 *
 * These values are public project identifiers, not secrets — every
 * visitor's browser needs them to talk to Firebase, and the apiKey
 * alone grants no access to anyone's data. Security comes from
 * Firebase Authentication (who you are), the owner-only Firestore
 * rules in firestore.rules (what you may touch), and the
 * authorized-domains list in the Firebase console (where sign-in is
 * allowed from). Never commit a service-account/Admin SDK credential;
 * IronPulse never needs one. See docs/firebase-setup.md.
 */
export const firebaseConfig = {
  apiKey: "AIzaSyDq-zu2e817wYHGuwO1I-eUBGd8mlObPpY",
  authDomain: "iron-pulse-with-muse.firebaseapp.com",
  projectId: "iron-pulse-with-muse",
  storageBucket: "iron-pulse-with-muse.firebasestorage.app",
  messagingSenderId: "908995079890",
  appId: "1:908995079890:web:ce780a0ba984d81587470b"
};
