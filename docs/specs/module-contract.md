### Requirement: Conditional contributions follow capability guards

Source: #AO-4154 S1

#### Scenario: Conditional contributions follow capability guards

- WHEN two entries of one Module target one path with `when: X` and `unless: X` THEN exactly one renders
- WHEN an Op is guarded out and its Extension point is undeclared THEN the Plan succeeds
- WHEN a dependency is guarded out THEN it is in neither `package.json` nor the Lockfile
- WHEN no entry is guarded THEN digests do not change
- WHEN a Module overrides a file and its own entry is guarded out THEN the other Module's file renders and the Plan succeeds
- WHEN an Op override's replacement is guarded out THEN the overridden Op stays suppressed

### Requirement: Op values resolve Answers

Source: #AO-4154 S2

#### Scenario: Op values resolve Answers

- WHEN an Op value holds `{{trunk}}` and the Answer is `develop` THEN `develop` is written
- WHEN the name is unknown THEN the text stays literal

### Requirement: Modules share Answers

Source: #AO-4154 S14

#### Scenario: Modules share Answers

- WHEN one Module is given `trunk=develop` THEN every selected Module declaring it uses `develop`
- WHEN two get different explicit values THEN it fails with `INVALID_INPUT`
- WHEN a Module is added later THEN it inherits the locked value

### Requirement: Guarded Ops run after the declaring Module

An active Op that addresses an Extension point runs after the Module that declares it, without a `requires`.

Source: #AO-4168 S1

#### Scenario: Guarded Ops run after the declaring Module

- WHEN Module `a` has an Op guarded by `when: web` on a point declared by Module `z`, and both are selected THEN `z` comes before `a` and the edit is applied
- WHEN `z` is absent THEN `a` resolves and renders without the edit
- WHEN the added edges form a cycle THEN resolution fails with `dependency_cycle`.

### Requirement: Registry build enforces the Region budget

Source: #AO-4196 S2

#### Scenario: Registry build enforces the Region budget

- WHEN the Registry is built with a Region of 7 content lines, more than 700 characters or a `Key files` list THEN the build fails and names the Module, the measured value and the limit, and every current Module passes

### Requirement: Modules extend the Oxlint config

Source: #AO-4206 S7

#### Scenario: Modules extend the Oxlint config

- WHEN a Module contributes to `lint.plugins`, `lint.js-plugins`, `lint.rules` and `lint.overrides` THEN `.oxlintrc.json` contains them
- WHEN nothing contributes THEN `.oxlintrc.json` is byte-identical to before
