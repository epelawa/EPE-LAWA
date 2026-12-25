import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** Age labels advance even offline; suspend the interval while the app is hidden. */
export function useWeatherClock(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const update = (state: string) => {
      if (timer) clearInterval(timer);
      timer = undefined;
      if (state === "active") {
        setNow(Date.now());
        timer = setInterval(() => setNow(Date.now()), 60_000);
      }
    };
    update(AppState.currentState ?? "active");
    const subscription = AppState.addEventListener("change", update);
    return () => { if (timer) clearInterval(timer); subscription.remove(); };
  }, []);
  return now;
}
