/**
 * Website pages (terms, privacy, contact, full stories) open in an in-app
 * browser tab in EPE LAWA colours, so people never lose their place in the
 * app. Falls back to the phone's browser if the tab cannot open.
 */
import { Linking } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { colors } from "../theme";
import { siteLink } from "./config";

export async function openInApp(url: string): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(url, {
      toolbarColor: colors.navy,
      controlsColor: colors.white,
      secondaryToolbarColor: colors.navy,
      showTitle: true,
      enableBarCollapsing: true,
    });
  } catch {
    await Linking.openURL(url).catch(() => undefined);
  }
}

/** A path on epelawa.com (apex origin, never www). */
export function openSite(path: string): void {
  void openInApp(siteLink(path));
}
