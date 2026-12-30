### Requirement: Built CLI starts from the package output

Source: #AO-4154 S3

#### Scenario: Built CLI starts from the package output

- WHEN the package is built and `dist/cli.js --version` runs in the workspace with no `NODE_PATH` THEN it exits 0 and prints the package version
