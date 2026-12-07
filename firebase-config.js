// ============================================================================
// IEEE GUC — WINTER SHOWDOWN (Firebase Realtime Database Configuration)
// ============================================================================
// 1. Go to Firebase Console (https://console.firebase.google.com/)
// 2. Open your project -> Project Settings -> General -> Your apps -> Web app
// 3. Copy your firebaseConfig object and paste the values below.
// 4. Enable Realtime Database in Build -> Realtime Database and import
//    database.rules.json into the Rules tab.
//
// NOTE: Until you paste your real Firebase config below, the app will run in
// "Local Sandbox Mode" (syncing across browser tabs via localStorage) so you
// can test every feature immediately without errors!
// ============================================================================

window.WINTER_SHOWDOWN_FIREBASE_CONFIG = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};
