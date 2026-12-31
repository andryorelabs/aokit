# emet in this repository

What the `/emet` pipeline needs to know about this repository. Values a tool reads are in [`emet.config.json`](../../emet.config.json); this file holds what a JSON value cannot say. It is yours to edit.

## Tracker

Tickets live in `{{tracker}}`. See [the issue tracker](issue-tracker.md) and [the triage labels](triage-labels.md).

## Trunk

Pull requests target `{{trunk}}`.

## Tickets and branches

- A ticket id matches `ticket.idPattern`.
- Each ticket is worked on a branch of its own, cut from the trunk.
- Commits name their ticket in the body.

## Worktree setup

A fresh worktree runs the commands in `worktree.bootstrap`. They install from the lockfile and never rewrite it.

## Self-check

A ticket is done when every command in `commands.selfCheck` passes.
