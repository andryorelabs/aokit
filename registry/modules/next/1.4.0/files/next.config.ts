import type { NextConfig } from "next";

type HeaderRule = Awaited<ReturnType<NonNullable<NextConfig["headers"]>>>[number];

type Rewrite = Extract<
  Awaited<ReturnType<NonNullable<NextConfig["rewrites"]>>>,
  readonly unknown[]
>[number];

type ConfigContext = Readonly<{ defaultConfig: NextConfig }>;

type ConfigFunction = (phase: string, context: ConfigContext) => NextConfig | Promise<NextConfig>;

type Plugin = (config: NextConfig) => NextConfig | ConfigFunction | Promise<NextConfig>;

type Config = NextConfig | ConfigFunction;

type ConfigStep = (config: Config) => Config;

type ConfigSteps = Readonly<{
  reduce: (apply: (config: Config, step: ConfigStep) => Config, initial: Config) => Config;
}>;

/**
 * Lets a plugin follow one that is async or returns a config function. A plain configuration stays
 * a plain object, so code that wraps the default export can still read its keys.
 */
function toConfigStep(plugin: Plugin): ConfigStep {
  return (config) => {
    const applied =
      typeof config === "function"
        ? async (phase: string, context: ConfigContext) => plugin(await config(phase, context))
        : plugin(config);
    if (typeof applied !== "function" && !(applied instanceof Promise)) return applied;
    return async (phase, context) => {
      const resolved = await (typeof applied === "function" ? applied(phase, context) : applied);
      return typeof resolved === "function" ? resolved(phase, context) : resolved;
    };
  };
}

/**
 * Rewrites applied by Next.
 */
export const rewrites: Rewrite[] = [];

/**
 * Response header rules. A later rule wins over an earlier one for the same header.
 */
export const headers: HeaderRule[] = [
  {
    source: "/:path*",
    headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Strict-Transport-Security", value: "max-age=15552000" },
    ],
  },
];

/**
 * Packages Next compiles with the app.
 */
export const transpilePackages: string[] = [];

/**
 * The base Next configuration. `agentRules` and `experimental.agentUpgrade` are off so `next dev`
 * leaves the agent files alone; `AGENTS.md` already points to the installed docs.
 */
export const nextConfig: NextConfig = {
  reactCompiler: true,
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  transpilePackages,
  headers: () => Promise.resolve(headers),
  rewrites: () => Promise.resolve(rewrites),
};

/**
 * Wrappers applied to the configuration in order. One may return a config function.
 */
export const configPlugins: Plugin[] = [];

/**
 * The wrappers as steps that also accept, and resolve, the config function of the step before.
 */
export const plugins: ConfigSteps = configPlugins.map(toConfigStep);

export default plugins.reduce((config, plugin) => plugin(config), nextConfig);
