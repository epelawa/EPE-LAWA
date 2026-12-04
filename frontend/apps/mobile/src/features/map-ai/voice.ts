/**
 * Voice questions for Map AI: speak, see the words appear, and the question
 * sends itself when you stop. Uses the phone's own speech recogniser
 * (expo-speech-recognition) — no audio is uploaded to EPE LAWA. Answers can be
 * read aloud with the phone's text-to-speech (expo-speech).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import * as Speech from "expo-speech";

export type VoiceState = "idle" | "listening" | "unavailable";

export function useVoiceQuestion(onPartial: (text: string) => void, onFinal: (text: string) => void) {
  const [state, setState] = useState<VoiceState>("idle");
  const [error, setError] = useState("");
  const latest = useRef("");
  const handlers = useRef({ onPartial, onFinal });
  handlers.current = { onPartial, onFinal };

  useSpeechRecognitionEvent("start", () => setState("listening"));
  useSpeechRecognitionEvent("end", () => {
    setState((s) => (s === "unavailable" ? s : "idle"));
    const text = latest.current.trim();
    latest.current = "";
    if (text) handlers.current.onFinal(text);
  });
  useSpeechRecognitionEvent("result", (event) => {
    const text = event.results[0]?.transcript ?? "";
    latest.current = text;
    handlers.current.onPartial(text);
  });
  useSpeechRecognitionEvent("error", (event) => {
    latest.current = "";
    setState("idle");
    if (event.error === "no-speech" || event.error === "speech-timeout") setError("Didn’t catch that — tap the mic and speak again.");
    else if (event.error === "not-allowed") setError("Microphone access is off for EPE LAWA. You can type instead.");
    else if (event.error !== "aborted") setError("Voice input isn’t available right now. You can type instead.");
  });

  const start = useCallback(async () => {
    setError("");
    try {
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
        setState("unavailable");
        setError("This phone has no speech recogniser. You can type instead.");
        return;
      }
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        setError("Microphone access is off for EPE LAWA. You can type instead.");
        return;
      }
      Speech.stop();
      latest.current = "";
      ExpoSpeechRecognitionModule.start({ lang: "en-NG", interimResults: true, continuous: false, addsPunctuation: true, maxAlternatives: 1 });
    } catch {
      setState("idle");
      setError("Voice input isn’t available right now. You can type instead.");
    }
  }, []);

  const stop = useCallback(() => {
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      setState("idle");
    }
  }, []);

  useEffect(
    () => () => {
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // Not listening.
      }
    },
    [],
  );

  return { state, error, start, stop, clearError: () => setError("") };
}

/** Read text aloud; returns a stop function. Safe to call repeatedly. */
export function speak(text: string, onDone?: () => void): void {
  try {
    Speech.stop();
    Speech.speak(text.slice(0, 3900), { language: "en-NG", rate: 1, onDone, onStopped: onDone, onError: onDone });
  } catch {
    onDone?.();
  }
}

export function stopSpeaking(): void {
  try {
    Speech.stop();
  } catch {
    // Nothing playing.
  }
}
