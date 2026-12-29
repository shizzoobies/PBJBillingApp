# Engagement letters from proposals

The six December 29 requests belong to one review flow. Local work only. Do not publish or change the firm's existing library, any live proposal, or any letter. Use fictional cases. Preserve the price a client accepted, manual edits and existing signature and payment workflows.

## What needs to change

- featreq-79d5386e. Bookkeeping. Suggest the transaction schedule and tracking from the chosen catalog lines. Ask for missing details such as daily frequency, account counts by type, locations, reconciliation limit and the names of reports. A total count cannot establish the split. Offer grouped checkboxes with multiple selections, bullets and underline. Show a clear preview of which paragraphs apply.
- featreq-1b8fb043. Clean-up. Store a start month, end month and tax year on the proposal. Count both endpoints. January 2025 through February 2026 spans 14 months. Flag a mismatch with the priced quantity. Do not silently change the price or guess the year from the end date.
- featreq-29534902. Payroll. Use the payroll run selection. Treat setup and recurring processing independently. Do not promise setup when only processing was selected, or monthly processing for a setup-only proposal.
- featreq-1af56ad9. Fee sentence. The existing generated sentence is fixed. A custom sentence can already use {{fee}}. Keep the amount and period dynamic and make the wording editable. Show the result before saving.
- featreq-5c461e23. Payment terms. Provide separate sources for retainer, reimbursements and software, monthly work, clean-up, ad-hoc rates, consulting, payroll, sales tax and tax. Map every priced line to at most one subtotal. The monthly total already includes payroll, sales tax and client calls. Preserve annual and one-time charges separately. An included service stays in scope at no additional charge. Only use explicit client-facing minimums for ad-hoc pricing.
- featreq-351314c8. Additional services. Offer unselected services for review. Exclude selected and included work and alternate tiers of the same work. Do not present the firm's entire price catalog or an internal rate sheet as a client promise.

## Guardrails and proof

Use the existing proposal and engagement JSON storage where possible. Preserve accepted details on the engagement so changing the catalog does not rewrite a draft. Do not alter other proposals or regenerate existing letters automatically. Show unresolved sample values and ambiguous service mappings for owner review. Give Brittany a deliberate way to adopt the new fields in her edited sections. Never seed a client name or sample price into a shared template.

Check save and reload on both backends, partial edits, historical snapshots, multiple triggers, excluded services, no-charge items, monthly fee reconciliation and missing inputs. Compare the editor, preview, PDF and signature text with fictional data. Test keyboard and mobile layout at 360, 768 and 1280 pixels. No provider requests. Verify each ticket independently before any future release.

## Local review record

The first review found that a default payroll formula could imply an unconfirmed schedule, recategorized setup could be quoted twice, a revised proposal could lose the original catalog identity, and contact saves could overwrite engagement details. The fixes require a chosen payroll frequency for the payroll block, withhold the itemization for moved standard services, carry the source service identity, and save the details independently. A second pass checked the monthly subtotal, separate setup, annual taxes, retainer, no-charge service, optional work exclusions and concurrent edits. No changes to billing calculations, provider settings or production templates.

The local synthetic owner used /proposals/sample-engagement-review and /settings#proposals in Chrome at 360, 768 and 1280 px. Keyboard expand, Ctrl+U, bullets, two selected service lines, fee wording edit and undo, dirty guards, save, reload and discard passed. No horizontal overflow, browser errors or failed responses during those checks. Acceptance created a draft with no unknown, missing or refused values. Inspected all three PDF pages and kept standalone titles with their text. The sample has a $1,740 monthly fee and a separate $1,740 retainer. The PDF preserves underlining. The eSignatures.io text version retains the words only. No live signature requests tested.

Both file storage and an isolated PostgreSQL 18.6 database passed proposal save and acceptance. The PostgreSQL check also verified simultaneous contact and engagement details saves, clearing details, retention of priced figures and client contact separation. The temporary instance is stopped. Full local verification passed. Vite reports the bundle size warning and the simulated DOM tests log localhost iframe connection failures. The browser checks and actual PDF retrieval were clean.
