# Cut a release

The steps that are specific to this project. Keep this page current: whoever releases follows it instead of relying on memory.

## Before you release

- The trunk is green in CI and `[Unreleased]` in `CHANGELOG.md` describes what ships.
- You have the access that publishing needs. Name the accounts and permissions here, never the secrets.

## Release

1. Run the full local checks.
2. Bump the version and move the `[Unreleased]` entries into a dated section for it.
3. Open the release pull request and merge it once CI passes.
4. Tag the merge commit as `v<version>` and push the tag.
5. Publish or deploy. List here what runs on the tag and what you start by hand.

## Verify

- List here how to confirm that the new version is the one users get.

## Roll back

- List here how to return to the previous version. Release a new version instead of moving or reusing a tag.
