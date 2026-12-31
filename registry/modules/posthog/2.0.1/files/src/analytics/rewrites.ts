const cloudIngestionHost = /^https:\/\/(us|eu)\.i\.posthog\.com$/u;

/**
 * The configured PostHog host. Unset or empty means PostHog US.
 */
export function postHogHost(configured: string | undefined): string {
  return configured === undefined || configured === "" ? "https://us.i.posthog.com" : configured;
}

function withoutTrailingSlash(host: string) {
  return host.replace(/\/+$/u, "");
}

/**
 * The PostHog app that links in the browser open. A self-hosted instance is its own app.
 */
export function postHogUiHost(host: string): string {
  return withoutTrailingSlash(host).replace(cloudIngestionHost, "https://$1.posthog.com");
}

/**
 * Serves PostHog from `/ingest` on this origin. Next applies the first match, so assets come first.
 */
export function postHogRewrites(host: string): { source: string; destination: string }[] {
  const api = withoutTrailingSlash(host);
  const assets = api.replace(cloudIngestionHost, "https://$1-assets.i.posthog.com");
  return [
    { source: "/ingest/static/:path*", destination: `${assets}/static/:path*` },
    { source: "/ingest/array/:path*", destination: `${assets}/array/:path*` },
    { source: "/ingest/:path*", destination: `${api}/:path*` },
  ];
}
