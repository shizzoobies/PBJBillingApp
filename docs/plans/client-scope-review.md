# Client scope and requote review

Tracker request `featreq-2cc00e30`.

The owner opens Scope on a client's record. The page shows current client billing settings, linked accepted proposal pricing and signed engagement figures, and later accepted or signed records in date order. Each item links to its source. Historical scope uses stored figures and contract terms. Current settings may include manually edited amounts and plans, so the page does not infer their history. Older uploaded agreements can be found in Signed documents.

The page lists existing client-linked proposal drafts and opens a new linked draft through the regular proposal editor. No proposal or engagement is sent from Scope. The proposed owner-only review notes and annual review dates belong in the separate review record workflow.

## Historical originals and itemized requotes

An owner can enter an earlier original on Scope even when a later accepted proposal is already on file. Enter service names, fee types and amounts, optionally with the original date. A single insert records the original in the owner-only client_scope_baselines table or its file-backend equivalent. A conflicting insert preserves the saved record.

Starting a requote copies saved figures into a regular client-linked draft. The server selects the entered baseline first, otherwise the proposal linked from the first signed original engagement or the earliest accepted proposal when that engagement has no proposal link. A stale or wrong-client source is refused. A blank proposal remains available when original figures are missing. A retry of a create action returns its own draft.

The draft snapshot keeps a copy of its source. Historical lines retain their identity across name, fee type and price edits. Add current catalog services in the existing editor. Scope compares the two sets by identity for each requote.

The history uses the owner-only proposal and engagement endpoints with a client filter. Test partial historical records, scope navigation for owners and staff, source links, draft creation, and narrow viewport usability.
