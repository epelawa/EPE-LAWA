import { useEffect } from "react";
import { useAuth } from "../stores/auth";

/** Boots session restoration exactly once for the whole app; never blocks startup on failure. */
export function useSessionBootstrap(): boolean {
  const ready = useAuth((s) => s.ready);
  const init = useAuth((s) => s.init);
  useEffect(() => {
    init().catch(() => useAuth.setState({ ready: true }));
  }, [init]);
  return ready;
}
