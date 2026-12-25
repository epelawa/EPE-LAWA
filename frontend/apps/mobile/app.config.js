/**
 * Dynamic layer over app.json (which stays the single source of truth).
 *
 * Android push needs Firebase: when `google-services.json` from the Firebase
 * console (Project settings → Your apps → Android app com.epelawa.mobile) is
 * present — placed next to this file locally (it is gitignored: it carries an
 * API key and must never be committed), or provided to EAS as a file
 * environment variable named GOOGLE_SERVICES_JSON — Expo wires the Google
 * services Gradle plugin and Firebase Messaging into the native build itself.
 * No hand-edited build.gradle is needed (or possible) in an Expo project.
 * Development/config checks still work without the file. Remote Android
 * production builds fail closed if it is missing, so a release cannot silently
 * lose working push notifications after the file was removed from Git.
 */
const fs = require("fs");
const path = require("path");

/**
 * iPhone Google sign-in (phase F): once an iOS OAuth client exists (Google
 * Cloud project 751874381073, bundle id com.epelawa.mobile) and its ID is set as
 * EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID, the app shows Google's native sheet and
 * iOS needs the reversed client ID as a URL scheme. Without it the scheme is
 * left out and iPhones use Apple's in-app sign-in sheet instead.
 */
function withGoogleIosScheme(config) {
  const clientId = (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || "").trim();
  const match = /^([0-9]+-[a-z0-9]+)\.apps\.googleusercontent\.com$/.exec(clientId);
  if (!match) return config;
  const { IOSConfig, withInfoPlist } = require("expo/config-plugins");
  const scheme = `com.googleusercontent.apps.${match[1]}`;
  return withInfoPlist(config, (mod) => {
    if (!IOSConfig.Scheme.hasScheme(scheme, mod.modResults)) mod.modResults = IOSConfig.Scheme.appendScheme(scheme, mod.modResults);
    return mod;
  });
}

module.exports = ({ config }) => {
  const local = path.join(__dirname, "google-services.json");
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || (fs.existsSync(local) ? "./google-services.json" : undefined);
  // EAS secret file variables materialize on the remote builder, not necessarily
  // during local config evaluation. Check only there, and never log the path/value.
  const androidProductionBuild = process.env.EAS_BUILD === "true"
    && process.env.EAS_BUILD_PLATFORM === "android"
    && /^production(?:-|$)/.test(process.env.EAS_BUILD_PROFILE || "");
  if (androidProductionBuild && (!googleServicesFile || !fs.existsSync(path.resolve(__dirname, googleServicesFile)))) {
    throw new Error("Android production builds require the GOOGLE_SERVICES_JSON EAS file variable. Configure it before building; never commit the file.");
  }
  const withAndroid = googleServicesFile ? { ...config, android: { ...config.android, googleServicesFile } } : config;
  return withGoogleIosScheme(withAndroid);
};
