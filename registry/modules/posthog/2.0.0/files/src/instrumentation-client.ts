import { posthog } from "posthog-js";

import { postHogHost, postHogUiHost } from "./analytics/rewrites";

const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const host = postHogHost(process.env.NEXT_PUBLIC_POSTHOG_HOST);

if (key) {
  posthog.init(key, {
    api_host: "/ingest",
    ui_host: postHogUiHost(host),
    defaults: "2025-05-24",
    capture_exceptions: true,
    mask_personal_data_properties: true,
    session_recording: { maskAllInputs: true },
  });
}
