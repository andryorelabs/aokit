import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** The arguments `.github/workflows/lint-docs.yml` passes to lychee. */
export const lycheeArgs: readonly string[] = [
  "--offline",
  "--include-fragments=anchor-only",
  "--no-progress",
  "--exclude-path",
  "(^|/)node_modules/",
  "**/*.md",
];

/** The version the lychee action of the workflow installs. */
const lycheeVersion = "0.24.2";

/** A lychee release archive and its pinned checksum. */
export interface LycheeArchive {
  readonly name: string;
  readonly sha256: string;
}

/** The release archives by `<platform>-<architecture>`. */
const lycheeArchives: Readonly<Record<string, LycheeArchive>> = {
  "linux-x64": {
    name: "lychee-x86_64-unknown-linux-gnu.tar.gz",
    sha256: "1f4e0ef7f6554a6ed33dd7ac144fb2e1bbed98598e7af973042fc5cd43951c9a",
  },
  "linux-arm64": {
    name: "lychee-aarch64-unknown-linux-gnu.tar.gz",
    sha256: "91a7bd65685da41b90ccb9bc867a3d649a7818042dae04ff405e55a25bddee4c",
  },
  "darwin-x64": {
    name: "lychee-x86_64-apple-darwin.tar.gz",
    sha256: "887503a9cff667d322b8d0892b40bf49976eb9507af8483220a3706cdad55978",
  },
  "darwin-arm64": {
    name: "lychee-aarch64-apple-darwin.tar.gz",
    sha256: "c9d3740ea2d891854d37116c9fba840f37b6e7c89d330e7db84ac333631c4977",
  },
};

/** The platform and side effects of {@link lintDocs}. */
export interface LintDocsTools {
  /** `<platform>-<architecture>`, as Node names them. */
  readonly platform: string;
  /** Keeps the verified binary of one version and platform between runs. */
  readonly cacheDirectory: string;
  readonly download: (url: string) => Promise<Uint8Array>;
  /** Runs a command and returns its exit code. */
  readonly run: (command: readonly string[]) => Promise<number>;
}

/** Unpacks the archive beside the binary's final path, then moves the binary there in one step. */
async function unpack(
  { name }: LycheeArchive,
  content: Uint8Array,
  cacheDirectory: string,
): Promise<void> {
  await mkdir(cacheDirectory, { recursive: true });
  const staging = await mkdtemp(join(cacheDirectory, "staging-"));
  try {
    await writeFile(join(staging, name), content);
    const tar = Bun.spawnSync(["tar", "xzf", name, "--strip-components=1"], { cwd: staging });
    if (tar.exitCode !== 0) {
      throw new Error(`Unpacking ${name} failed: ${tar.stderr.toString().trim()}`);
    }
    await chmod(join(staging, "lychee"), 0o755);
    await rename(join(staging, "lychee"), join(cacheDirectory, "lychee"));
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/**
 * Checks the links of every Markdown file with the pinned lychee and returns its exit code. The
 * first run downloads lychee; a checksum mismatch throws before anything is unpacked or run.
 */
export async function lintDocs(tools: LintDocsTools, archives = lycheeArchives): Promise<number> {
  const binary = join(tools.cacheDirectory, "lychee");
  if (!existsSync(binary)) {
    const archive = archives[tools.platform];
    if (archive === undefined) throw new Error(`No pinned lychee for ${tools.platform}`);
    const content = await tools.download(
      `https://github.com/lycheeverse/lychee/releases/download/lychee-v${lycheeVersion}/${archive.name}`,
    );
    const actual = createHash("sha256").update(content).digest("hex");
    if (actual !== archive.sha256) {
      throw new Error(
        `sha256 mismatch for ${archive.name}: expected ${archive.sha256}, got ${actual}`,
      );
    }
    await unpack(archive, content, tools.cacheDirectory);
  }
  return tools.run([binary, ...lycheeArgs]);
}

/** The real download and process of the Project in `directory`, for the current platform. */
export function processTools(directory = "."): LintDocsTools {
  const platform = `${process.platform}-${process.arch}`;
  return {
    platform,
    cacheDirectory: join(
      directory,
      "node_modules",
      ".cache",
      "lychee",
      `${lycheeVersion}-${platform}`,
    ),
    download: async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Downloading ${url} failed with HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    run: (command) =>
      Bun.spawn([...command], { stdin: "ignore", stdout: "inherit", stderr: "inherit" }).exited,
  };
}

if (import.meta.main) process.exitCode = await lintDocs(processTools());
