const { withGradleProperties } = require("expo/config-plugins");

/**
 * Keeps the installable app under the 50 MB download budget.
 *
 * The stock debug/preview APK is a universal build: four CPU ABIs and no
 * code shrinking — about 97 MB. This plugin narrows the native libraries to
 * arm64-v8a (every physical Android device EPE LAWA targets; x86 abis are
 * emulator-only) and turns on R8 code and resource shrinking for release
 * builds, which the React Native Gradle plugin reads from gradle.properties.
 */

const TARGET_PROPERTIES = {
  "reactNativeArchitectures": "arm64-v8a",
  "android.enableProguardInReleaseBuilds": "true",
  "android.enableShrinkResourcesInReleaseBuilds": "true",
};

module.exports = function withAndroidSize(config) {
  return withGradleProperties(config, (config) => {
    const entries = config.modResults;
    for (const [key, value] of Object.entries(TARGET_PROPERTIES)) {
      const existing = entries.find((entry) => entry.type === "property" && entry.key === key);
      if (existing) existing.value = value;
      else entries.push({ type: "property", key, value });
    }
    return config;
  });
};
