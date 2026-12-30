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

function toConfigStep(plugin: Plugin): ConfigStep {
  return (config) => async (phase, context) => {
    const previous = typeof config === "function" ? await config(phase, context) : config;
    const applied = await plugin(previous);
    return typeof applied === "function" ? applied(phase, context) : applied;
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
 * The base Next configuration.
 */
export const nextConfig: NextConfig = {
  reactCompiler: true,
  poweredByHeader: false,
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
