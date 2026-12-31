# Issue tracker

Tracker: `{{tracker}}`, set as `tracker.kind` in [`emet.config.json`](../../emet.config.json). This file is yours to edit.

## Conventions

- A spec is one issue. Its tickets are its sub-issues.
- A ticket that waits on another records it as a blocking relation.
- Comments on a ticket hold decisions and progress.
- Labels follow [the triage labels](triage-labels.md).
- The ticket prefix is `{{ticketPrefix}}`. `ticket.idPattern` accepts any prefix; narrow it to reject ids from elsewhere.

## Operations

Record here the commands or tools this repository uses in `{{tracker}}`, and which team or project owns the tickets:

- Create a spec and its tickets.
- Read a ticket with its blocking relations.
- Comment on a ticket.
- Add and remove labels.
- Change the state of a ticket, and say whether an integration already does it when a pull request opens or merges.
