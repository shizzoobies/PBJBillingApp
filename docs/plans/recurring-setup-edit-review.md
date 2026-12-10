# Review changes to a client's recurring checklist

## Owner workflow

1. Stage edits to an existing client's repeating setup. Leave the stored setup and its tasks alone while the owner edits.
2. Before saving, show when the next checklist would open and when it would be due under the original and edited setups. The owner can keep that single opening with its original case steps, or let the edited schedule take effect immediately. Keeping it takes the place of the next revised opening.
3. Separately identify each materialized open task from this exact setup and client. Leave all tasks alone or select particular rows to receive matching edits. When switching off, the owner may recycle selected tasks. Existing task links open the task's own editor.
4. Preserve existing time, item IDs, completion and waits. Keep custom and ambiguous rows intact. Open task dates and removed steps can be adjusted individually. Exclude completed, skipped, pushed-away and recycled rows.
5. Recheck the setup, open tasks, logged minutes and schedule on confirmation. Keep normal workspace version and transaction guards. A revision check inside the generation transaction also rejects an early start that raced with a reviewed edit. Match plan previews its existing owner-only calculation before using the same review.

## Storage and proof

Use one optional JSON field on the existing client setup, approved locally by Alex. It records the retained opening's dates and original recipe, the edited schedule's start date, and the stage order for cases already in progress. Confirming a single intentionally overdue occurrence on an active setup is supported. Switching on a dormant schedule does not backfill past months. A deterministic case ID lets its later stages use the same recipe and prevents repeated generation after the owner edits an instance. Both data backends, both automatic materializers, early generation and the Board projection observe it. No backfill, bulk correction or live records are part of this feature.

Exercise the owner review, future and already-open choices independently with fictional records. Test annual dates beyond the Board view, stale reviews, dates moved within one recurrence, early start and follow-on stages, completed items, waits, duplicates, open tasks with time, recycled tasks, and storage round trips.
