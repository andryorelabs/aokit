// oxlint-disable-next-line import/no-unassigned-import -- the side-effect import keeps this out of client bundles
import "server-only";

export { type EmailMessage, sendEmail } from "./send-email-core";
