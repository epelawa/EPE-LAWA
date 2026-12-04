/**
 * Plays a downloaded past show from the phone — no data used. One player for
 * the app; starting a show stops the radio, and starting the radio stops the show.
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { create } from "zustand";
import { radioHooks, useRadioStore } from "../radio/store";
import { fileFor, type SavedShow } from "./downloads";

type ShowPlayer = {
  currentId: string | null;
  playing: boolean;
  position: number;
  duration: number;
  play: (show: SavedShow) => Promise<void>;
  toggle: () => void;
  seekBy: (seconds: number) => void;
  stop: () => void;
};

let player: AudioPlayer | null = null;

export const useShowPlayer = create<ShowPlayer>((set, get) => ({
  currentId: null,
  playing: false,
  position: 0,
  duration: 0,
  play: async (show) => {
    const radio = useRadioStore.getState();
    if (radio.status !== "idle") radio.stop();
    try {
      await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "doNotMix", shouldPlayInBackground: true });
    } catch {
      // preference only
    }
    try {
      if (!player) {
        player = createAudioPlayer(null, { updateInterval: 1000 });
        player.addListener("playbackStatusUpdate", (status) => {
          set({ playing: status.playing, position: status.currentTime || 0, duration: status.duration || 0 });
          if (status.didJustFinish) set({ playing: false });
        });
      }
      player.replace({ uri: fileFor(show.id).uri });
      try {
        player.setActiveForLockScreen(true, { title: show.title, artist: "EPE LAWA · Past show" }, { showSeekForward: true, showSeekBackward: true });
      } catch {
        // optional
      }
      set({ currentId: show.id, position: 0, duration: show.durationSeconds ?? 0 });
      player.play();
    } catch {
      get().stop();
    }
  },
  toggle: () => {
    if (!player) return;
    if (get().playing) player.pause();
    else player.play();
  },
  seekBy: (seconds) => {
    if (!player) return;
    const target = Math.max(0, Math.min((get().duration || Infinity) - 1, get().position + seconds));
    void player.seekTo(target).catch(() => undefined);
  },
  stop: () => {
    const current = player;
    player = null;
    if (current) {
      try {
        current.pause();
        current.clearLockScreenControls();
        current.remove();
      } catch {
        // already released
      }
    }
    set({ currentId: null, playing: false, position: 0, duration: 0 });
  },
}));

/** The radio calls this before it starts, so two sounds never overlap. */
export function stopShowPlayback(): void {
  if (useShowPlayer.getState().currentId) useShowPlayer.getState().stop();
}

radioHooks.beforePlay = stopShowPlayback;
