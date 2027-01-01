/**
 * What a proxy step receives. A step may change both header objects.
 */
export interface ProxyContext {
  readonly request: Request;
  readonly requestHeaders: Headers;
  readonly responseHeaders: Headers;
}

/**
 * One step of the proxy chain. Returning a `Response` ends the chain.
 */
export type ProxyStep = (
  context: ProxyContext,
) => Response | undefined | Promise<Response | undefined>;

function runSteps(steps: readonly ProxyStep[], context: ProxyContext) {
  return steps.reduce<Promise<Response | undefined>>(
    async (previous, step) => (await previous) ?? step(context),
    Promise.resolve(undefined),
  );
}

function isBypassed(request: Request, bypass: readonly string[]) {
  const { pathname } = new URL(request.url);
  return bypass.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * Copies the response because the headers of some responses, such as redirects, are immutable.
 */
function withHeaders(response: Response, added: Headers) {
  const merged = new Response(response.body, response);
  added.forEach((value, name) => {
    if (name === "set-cookie") merged.headers.append(name, value);
    else merged.headers.set(name, value);
  });
  return merged;
}

/**
 * Runs the steps in order and returns the first response a step gives, or the forwarded one,
 * with the accumulated response headers. A bypassed path is forwarded without running steps.
 */
export async function runProxyChain(options: {
  request: Request;
  steps: readonly ProxyStep[];
  bypass: readonly string[];
  forward: (requestHeaders: Headers) => Response;
}): Promise<Response> {
  const { request, steps, bypass, forward } = options;
  const requestHeaders = new Headers(request.headers);
  if (isBypassed(request, bypass)) return forward(requestHeaders);
  const responseHeaders = new Headers();
  const response = await runSteps(steps, { request, requestHeaders, responseHeaders });
  return withHeaders(response ?? forward(requestHeaders), responseHeaders);
}
