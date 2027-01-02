# Engagement fee wording, featreq-1af56ad9

Alex approved a local build for review. Brittany wants to change the sentences the fee fields produce, once for the firm. Under Settings > Proposals show the recurring sentence, the individual lines for itemized fees, and a live fictional example. Keep amounts and service names dynamic. Allow a reset. Leave section placement and the underlying calculations alone.

Store validated wording in the existing private proposal settings, independently of edits to prices. Reject stale saves. Copy the wording into new engagement figures so PDF, preview and signature text agree and existing letters never change. Exercise both stores, missing fields, concurrent saves, multiple proposals, new and older drafts, screen sizes and keyboard navigation. No publishing, external sends or production changes beyond the ticket status.

## Review evidence

The first pass traced the active Fees section. It uses separate amounts including {{monthly_total}}, so the settings now explain which default is in use and jump to the fee section without replacing it. The second pass checked the independent save against stale and parallel catalog writes on isolated PostgreSQL 18. The local employee request received 403. The local owner could retry after a conflict. No schema change.

Checked /settings#proposals at 360, 768 and 1280 px in Chrome, keyboard expansion and focus, invalid fields, restore, discard, save, reload and proposal preview. No unexpected browser errors. Two fictional PDFs kept the same $1,740.00 amount with different itemized wording. Another PDF used the edited recurring sentence and preserved payment terms. No delivery or signature requests. The invoice route source test uses a fixed character count and requires server.js with the repository's LF endings.
