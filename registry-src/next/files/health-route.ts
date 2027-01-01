/**
 * Answers the readiness probe of the E2E server. It reads no database or session, so it responds as
 * soon as Next does.
 */
export function GET() {
  return Response.json({ status: "ok" });
}
