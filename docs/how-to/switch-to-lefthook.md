# Switch from Husky to lefthook

Move a Project from the `husky` Module to `lefthook`, the default Git hooks provider ([ADR 0037](../adr/0037-lefthook-is-the-default-hooks-provider.md)). Terms follow [GLOSSARY.md](../../GLOSSARY.md).

Nothing forces the switch: `husky` and `lint-staged` stay supported, and `aokit update` does not change your hooks. `lefthook` replaces both, and needs a linter and a formatter such as `oxc`.

## Before you start

- Work on a feature branch with a clean working tree.
- Run `aokit list` and check that it shows `lefthook`.
- **Save a customized commitlint config.** The first command also removes `commitlint`, and the second one writes its default files again. If you edited `commitlint.config.mjs`, move it out of the Project first, for example with `mv commitlint.config.mjs ../commitlint.saved.mjs`.
- Save any hook you edited or added in `.husky/` the same way. aokit keeps an edited file with a warning instead of deleting it.
- Note the trunk branch of your hooks. It is the last word of `.husky/pre-push`.

## Switch

1. Remove Husky and the Modules that need it: `commitlint` and `lint-staged`.

   ```sh
   aokit remove husky --cascade
   ```

2. Add lefthook and commitlint. The working tree now holds the first change, so `--allow-dirty` is needed.

   ```sh
   aokit add lefthook commitlint --allow-dirty
   ```

   If the trunk is not `main`, add `--answer lefthook.trunk=develop --answer commitlint.trunk=develop`.

3. Put your saved commitlint rules back into `commitlint.config.mjs`, and move your own hooks to jobs in `lefthook.yml`.
4. Delete what is left of `.husky/`. Husky's generated `.husky/_` is not part of the Project, so aokit does not remove it.
5. Run `bun run prepare`. It unsets the `core.hooksPath` that Husky left and installs the lefthook hooks. Every other clone does this on its next `bun install`.

## Verify

Commit the change. The output names lefthook and its `fix-staged` and `commitlint` jobs.

If `prepare` warns about `core.hooksPath`, another tool set that path. Unset it, or keep it and do without the lefthook hooks.

## What changes

| Hook         | With Husky                                       | With lefthook                                                           |
| ------------ | ------------------------------------------------ | ----------------------------------------------------------------------- |
| `pre-commit` | `lint-staged`, which lints the whole Project.    | Fixes the staged content only. Unstaged hunks stay in the working tree. |
| `commit-msg` | `commitlint`                                     | The same.                                                               |
| `pre-push`   | `scripts/pre-push.ts`                            | The same file.                                                          |
| `.env.keys`  | Ignored by Git when `dotenvx` is in the Project. | Also refused when it is staged by force, if the Project has `dotenvx`.  |
