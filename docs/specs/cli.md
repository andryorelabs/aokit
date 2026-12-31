### Requirement: Built CLI starts from the package output

Source: #AO-4154 S3

#### Scenario: Built CLI starts from the package output

- WHEN the package is built and `dist/cli.js --version` runs in the workspace with no `NODE_PATH` THEN it exits 0 and prints the package version

### Requirement: MCP exposes read-only doctor, check and diff

Source: #AO-4180 S10

#### Scenario: MCP exposes read-only doctor, check and diff

- WHEN an agent calls `doctor` on a Project with drift and a leftover stash THEN both are reported in the standard envelope
- THEN no file in the directory changes
