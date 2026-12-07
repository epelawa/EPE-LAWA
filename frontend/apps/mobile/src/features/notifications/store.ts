/**
 * Notification opt-in state: the popup's visibility, the person's topic
 * choices, whether we already asked, and the phone's permission.
 *
 * The first-launch popup shows only once: "Turn on" or "Not now" both mark it
 * as asked for good. The flag lives in the app's own data folder (not the iOS
 * Keychain, which survives reinstalls), so it shows again only after a
 * reinstall or "Clear data". Notifications > What you get turns alerts on later.
 */
import * as SecureStore from "expo-secure-store";
import * as Notifications from "expo-notifications";
import { File, Paths } from "expo-file-system";
import { create } from "zustand";
import type { PushTopics } from "./service";

const FILE_NAME = "notification-state.v2.json";
/** Before this version the state sat in SecureStore; it is moved once, then removed. */
const LEGACY_KEY = "epelawa.push.v1";

export type PermissionState = "granted" | "denied" | "undetermined" | "unknown";

type Saved = { asked: boolean; enabled: boolean; topics: PushTopics };

type NotificationStore = Saved & {
  loaded: boolean;
  modalVisible: boolean;
  permission: PermissionState;
  /** False once the phone will no longer show its own permission dialog (blocked in Settings). */
  canAskAgain: boolean;
  load: () => Promise<void>;
  save: (patch: Partial<Saved>) => Promise<void>;
  refreshPermission: () => Promise<PermissionState>;
  openModal: () => void;
  closeModal: () => void;
};

const DEFAULTS: Saved = { asked: false, enabled: false, topics: { news: true, radio: false } };

function stateFile(): File {
  return new File(Paths.document, FILE_NAME);
}

function readSaved(): Partial<Saved> | null {
  try {
    const file = stateFile();
    if (!file.exists) return null;
    return JSON.parse(file.textSync()) as Partial<Saved>;
  } catch {
    return null;
  }
}

function writeSaved(value: Saved): void {
  try {
    const file = stateFile();
    if (!file.exists) file.create({ overwrite: true });
    file.write(JSON.stringify(value));
  } catch {
    /* best effort: at worst the popup could show once more */
  }
}

/** Phone alerts actually reach this phone: switched on here and allowed by the phone. */
export function pushActive(state: Pick<NotificationStore, "enabled" | "permission">): boolean {
  return state.enabled && state.permission === "granted";
}

export const useNotificationStore = create<NotificationStore>((set, get) => ({
  ...DEFAULTS,
  loaded: false,
  modalVisible: false,
  permission: "unknown",
  canAskAgain: true,
  load: async () => {
    let parsed = readSaved();
    if (!parsed) {
      try {
        const legacy = await SecureStore.getItemAsync(LEGACY_KEY);
        if (legacy) {
          const old = JSON.parse(legacy) as Partial<Saved>;
          parsed = { asked: old.asked === true, enabled: old.enabled === true, topics: old.topics };
          writeSaved({ ...DEFAULTS, ...parsed, topics: { ...DEFAULTS.topics, ...(parsed.topics ?? {}) } });
          await SecureStore.deleteItemAsync(LEGACY_KEY).catch(() => undefined);
        }
      } catch {
        parsed = null;
      }
    }
    const saved = parsed ?? {};
    set({ ...DEFAULTS, ...saved, topics: { ...DEFAULTS.topics, ...(saved.topics ?? {}) }, loaded: true });
    void get().refreshPermission();
  },
  save: async (patch) => {
    const next: Saved = {
      asked: patch.asked ?? get().asked,
      enabled: patch.enabled ?? get().enabled,
      topics: patch.topics ?? get().topics,
    };
    set(next);
    writeSaved(next);
  },
  refreshPermission: async () => {
    try {
      const status = await Notifications.getPermissionsAsync();
      const permission: PermissionState = status.granted ? "granted" : status.status === "denied" ? "denied" : "undetermined";
      set({ permission, canAskAgain: status.canAskAgain !== false });
      return permission;
    } catch {
      set({ permission: "unknown" });
      return "unknown";
    }
  },
  openModal: () => set({ modalVisible: true }),
  closeModal: () => set({ modalVisible: false }),
}));
