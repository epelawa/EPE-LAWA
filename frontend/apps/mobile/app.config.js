/**
 * Dynamic layer over app.json (which stays the single source of truth).
 *
 * Android push needs Firebase: when `google-services.json` from the Firebase
 * console (Project settings → Your apps → Android app com.epelawa.mobile) is
 * present — committed next to this file, or provided to EAS as a file
 * environment variable named GOOGLE_SERVICES_JSON — Expo wires the Google
 * services Gradle plugin and Firebase Messaging into the native build itself.
 * No hand-edited build.gradle is needed (or possible) in an Expo project.
 * Without the file the build still succeeds; the app then explains that
 * alerts arrive with a later update instead of failing silently.
 */
const fs = require("fs");
const path = require("path");

module.exports = ({ config }) => {
  const local = path.join(__dirname, "google-services.json");
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || (fs.existsSync(local) ? "./google-services.json" : undefined);
  if (!googleServicesFile) return config;
  return { ...config, android: { ...config.android, googleServicesFile } };
};
