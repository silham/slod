"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const FAST_MS = 3000;
const SLOW_MS = 15000;
const FAST_FOR_MS = 60_000;
const GIVE_UP_MS = 10 * 60_000;

/**
 * Refresh the page while background work (a worker job) is in progress: every
 * 3 s for the first minute, then every 15 s, and stop after 10 minutes so a
 * page left open never polls forever (for example when no worker is running).
 * Returns `stalled` once polling stopped, and `retry` to start again.
 */
export function usePoll(active: boolean) {
  const router = useRouter();
  const [round, setRound] = useState(0);
  const [stalled, setStalled] = useState(false);

  // A new period of work (another upload, another URL) starts fresh.
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    if (active) setStalled(false);
  }

  useEffect(() => {
    if (!active) return;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const elapsed = Date.now() - started;
      if (elapsed >= GIVE_UP_MS) {
        setStalled(true);
        return;
      }
      timer = setTimeout(
        () => {
          router.refresh();
          tick();
        },
        elapsed < FAST_FOR_MS ? FAST_MS : SLOW_MS,
      );
    };
    tick();
    return () => clearTimeout(timer);
  }, [active, round, router]);

  return {
    stalled: active && stalled,
    retry: () => {
      setStalled(false);
      setRound((n) => n + 1);
      router.refresh();
    },
  };
}
