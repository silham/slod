"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useLocale } from "next-intl";

type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/**
 * The Cloudflare Turnstile widget. `onToken` receives the token, or "" when
 * there is none. A token works once, so change `resetSignal` after the server
 * has seen one to get another.
 */
export function Turnstile({ siteKey, onToken, resetSignal }: { siteKey: string; onToken: (token: string) => void; resetSignal?: unknown }) {
  const locale = useLocale();
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const report = useRef(onToken);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    report.current = onToken;
  });

  useEffect(() => {
    const api = window.turnstile;
    if (!ready || !api || !container.current) return;
    const id = api.render(container.current, {
      sitekey: siteKey,
      language: locale,
      size: "flexible",
      // The site's theme is a class on <html>, not the system preference "auto" would follow.
      theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
      "response-field": false,
      callback: (token: string) => report.current(token),
      "expired-callback": () => report.current(""),
      "error-callback": () => report.current(""),
    });
    widget.current = id;
    return () => {
      widget.current = null;
      report.current("");
      api.remove(id);
    };
  }, [ready, siteKey, locale]);

  useEffect(() => {
    if (!widget.current || !window.turnstile) return;
    report.current("");
    window.turnstile.reset(widget.current);
  }, [resetSignal]);

  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" onReady={() => setReady(true)} />
      <div ref={container} className="min-h-[65px] max-w-sm" />
    </>
  );
}
