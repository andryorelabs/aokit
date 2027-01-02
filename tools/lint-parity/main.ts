import { loadReference, runParityRules } from "./command";

/** Entry point of `bun run parity:rules`, run by hand by a maintainer. */
process.exitCode = await runParityRules({
  args: process.argv.slice(2),
  cwd: process.cwd(),
  reference: await loadReference(),
  print: (line) => {
    console.log(line);
  },
});
