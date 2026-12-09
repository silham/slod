"use client";

import { useEffect } from "react";

/** Counts one dataset page view per page load (no cookies, no identifiers). */
export function ViewBeacon({ slug }: { slug: string }) {
  useEffect(() => {
    const body = JSON.stringify({ metric: "DATASET_VIEW", slug });
    try {
      if (!navigator.sendBeacon?.("/api/usage", new Blob([body], { type: "application/json" }))) {
        void fetch("/api/usage", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } });
      }
    } catch {
      // counting is best-effort
    }
  }, [slug]);
  return null;
}
