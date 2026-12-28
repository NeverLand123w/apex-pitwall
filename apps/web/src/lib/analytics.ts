// apps/web/src/lib/analytics.ts

export type FunnelEvent =
  | "landing_viewed"
  | "lobby_entered"
  | "race_started"
  | "lap_1_completed"
  | "race_finished"
  | "webgl_context_lost";

type EventProps = Record<string, string | number | boolean | undefined>;

declare global {
  interface Window {
    plausible?: (event: string, opts?: { props?: EventProps }) => void;
    posthog?: { capture: (event: string, props?: EventProps) => void };
    Sentry?: { captureException: (err: unknown, ctx?: unknown) => void };
  }
}

export function trackFunnel(event: FunnelEvent, props?: EventProps): void {
  if (typeof window === "undefined") return;
  try {
    window.plausible?.(event, props ? { props } : undefined);
    window.posthog?.capture(event, props);
    if (process.env.NODE_ENV === "development") {
      console.debug(`[funnel] ${event}`, props ?? {});
    }
  } catch {
    // Never break gameplay on analytics failures
  }
}

export function reportError(error: unknown, context?: EventProps): void {
  if (typeof window === "undefined") return;
  try {
    window.Sentry?.captureException(error, context ? { extra: context } : undefined);
  } catch {
    // ignore
  }
}