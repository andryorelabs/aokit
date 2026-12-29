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
