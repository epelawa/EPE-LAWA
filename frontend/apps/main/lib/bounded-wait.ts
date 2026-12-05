/**
 * Starts a background safety-net call and waits for it at most `ms`, so a slow database
 * never holds up a sign-in redirect. Errors are ignored: the caller carries on either way.
 * The call is started (its promise awaited) even when the wait gives up, because database
 * queries only run once they are awaited.
 */
export async function waitAtMost(start: () => PromiseLike<unknown>, ms = 1500): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const call = Promise.resolve(start()).then(
      () => undefined,
      () => undefined,
    );
    const giveUp = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    });
    await Promise.race([call, giveUp]);
  } catch {
    // Never blocks the caller.
  } finally {
    if (timer) clearTimeout(timer);
  }
}
