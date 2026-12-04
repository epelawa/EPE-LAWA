/**
 * Android shows every notification channel by name in Settings → Apps →
 * EPE LAWA → Notifications. expo-notifications names its fallback channel
 * "Miscellaneous" (string resource expo_notifications_fallback_channel_name);
 * override it with a name that says what it is. App resources win over
 * library resources at merge time, so no native code is patched.
 */
const { withStringsXml, AndroidConfig } = require("expo/config-plugins");

const NAMES = {
  expo_notifications_fallback_channel_name: "General alerts",
};

module.exports = function withNotificationChannelNames(config) {
  return withStringsXml(config, (mod) => {
    for (const [name, value] of Object.entries(NAMES)) {
      mod.modResults = AndroidConfig.Strings.setStringItem([{ $: { name, translatable: "false" }, _: value }], mod.modResults);
    }
    return mod;
  });
};

module.exports.NAMES = NAMES;
