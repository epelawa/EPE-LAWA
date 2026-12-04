/**
 * "Listen to this story": reads the story aloud with the phone's own voice
 * (expo-speech — offline, free, no server). Long stories are spoken in
 * sentence-sized chunks one after another. Stops when the screen closes.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import * as Speech from "expo-speech";
import { speechChunks } from "./plain-text";

export type ReadAloudState = "idle" | "speaking";

export function useReadAloud() {
  const [state, setState] = useState<ReadAloudState>("idle");
  const session = useRef(0);

  const stop = useCallback(() => {
    session.current += 1;
    try {
      void Speech.stop();
    } catch {
      // nothing playing
    }
    setState("idle");
  }, []);

  const start = useCallback((parts: string[]) => {
    const chunks = speechChunks(parts);
    if (!chunks.length) return false;
    stop();
    const mine = session.current;
    setState("speaking");
    const next = (index: number) => {
      if (session.current !== mine) return;
      if (index >= chunks.length) {
        setState("idle");
        return;
      }
      try {
        Speech.speak(chunks[index]!, {
          language: "en-NG",
          rate: 0.98,
          onDone: () => next(index + 1),
          onError: () => { if (session.current === mine) setState("idle"); },
        });
      } catch {
        setState("idle");
      }
    };
    next(0);
    return true;
  }, [stop]);

  useEffect(() => stop, [stop]);

  return { state, start, stop };
}
