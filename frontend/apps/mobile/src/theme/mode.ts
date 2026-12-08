/**
 * Light / dark / follow-the-phone (Settings → Appearance).
 *
 * Every screen builds its styles from `colors` once, when its file loads, so the
 * choice is read synchronously at launch (theme/boot.ts runs before any screen)
 * and a change restarts the app's JavaScript to repaint everything at once.
 */
import { Appearance } from "react-native";
import { File, Paths } from "expo-file-system";
import { colors, darkColors } from "./tokens";

export type ThemeMode = "system" | "light" | "dark";
export const THEME_MODES: { value: ThemeMode; label: string; icon: "phone-portrait-outline" | "sunny-outline" | "moon-outline" }[] = [
  { value: "system", label: "Automatic", icon: "phone-portrait-outline" },
  { value: "light", label: "Light", icon: "sunny-outline" },
  { value: "dark", label: "Dark", icon: "moon-outline" },
];

/** What the app is showing right now (fixed until the next launch or restart). */
export const theme: { mode: ThemeMode; dark: boolean } = { mode: "light", dark: false };

function file(): File {
  return new File(Paths.document, "epelawa-theme.txt");
}

/** Light until the person picks something else (the app was designed light first). */
export function parseThemeMode(value: unknown): ThemeMode {
  return value === "system" || value === "dark" ? value : "light";
}

export function readThemeModeSync(): ThemeMode {
  try {
    const f = file();
    return f.exists ? parseThemeMode(f.textSync().trim()) : "light";
  } catch {
    return "light";
  }
}

export function saveThemeMode(mode: ThemeMode): void {
  try {
    const f = file();
    if (!f.exists) f.create({ intermediates: true });
    f.writeSync(mode);
  } catch {
    // Falls back to light.
  }
}

/** Would this choice look different from what is on screen now? */
export function themeWouldChange(mode: ThemeMode): boolean {
  const dark = mode === "dark" || (mode === "system" && Appearance.getColorScheme() === "dark");
  return dark !== theme.dark;
}

/** Called once at launch, before any screen exists. */
export function applyThemeAtLaunch(): void {
  const mode = readThemeModeSync();
  const dark = mode === "dark" || (mode === "system" && Appearance.getColorScheme() === "dark");
  theme.mode = mode;
  theme.dark = dark;
  if (dark) Object.assign(colors as Record<string, string>, darkColors);
  // Switches, keyboards and system dialogs match the app, not only the phone.
  try {
    Appearance.setColorScheme(mode === "system" ? "auto" : mode);
  } catch {
    // Older systems keep their own setting.
  }
}
