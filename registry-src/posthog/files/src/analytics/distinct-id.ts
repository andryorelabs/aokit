const postHogCookie = /(?:^|;\s*)ph_[^=;]+_posthog=([^;]*)/u;

function parseCookieValue(value: string): unknown {
  try {
    return JSON.parse(decodeURIComponent(value));
  } catch {
    return undefined;
  }
}

/**
 * The distinct id posthog-js stored in its cookie. A missing or malformed cookie yields nothing.
 */
export function distinctIdFromCookie(cookie: string | undefined): string | undefined {
  const value = postHogCookie.exec(cookie ?? "")?.[1];
  if (value === undefined) return undefined;
  const stored = parseCookieValue(value);
  if (typeof stored !== "object" || stored === null || !("distinct_id" in stored)) return undefined;
  const { distinct_id: distinctId } = stored;
  return typeof distinctId === "string" && distinctId !== "" ? distinctId : undefined;
}
