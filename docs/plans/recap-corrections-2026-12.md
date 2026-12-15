# December 15 recap corrections

Local plan for Alex's review. Each issue has its own release and verification. QuickBooks payroll remains local. No issuance, payment, credit, time entry, or client data changes are part of the investigation.

## Invoice Recap (featreq-9fc8a2c2)

The shared recap treats a custom row as accounting services and also puts the card processing fee in services. Client Recap then subtracts the card fee a second way. The owner estimate and Invoices totals also use the shared calculation.

- Give card processing fees their own amount. Subtract them once in the shared split and remove the second subtraction in Client Recap. Display the separate figure where the invoice breakdown is shown.
- Keep each reimbursement separate. Handle historical custom lines matching the existing QuickBooks Ledger recurring charge format, including the coverage dates. Avoid guesses from dollar amounts, client identity, or a generic word like "software". Retain unrelated custom services as services. Give the owner an explicit way to classify new manually added expenses using the existing reimbursement line kind.
- Preserve original sent line items, invoice totals, credit allocations, prepayments, grouping, visibility and payment behavior. Confirm the invoice amount equals services plus reimbursed costs, card fees, prepayments and signed credits.
- Reproduce with fictional rows. An invoice totaling $643.04 should have $593.75 in services and separate expenses of $26.60 and $22.69. A $103 invoice with a $3 card fee should show $100 in services in both recaps. Test mixed credits, ordinary custom services, subtotal views and owner and staff visibility.

## Client Recap (featreq-65c3f234)

Changing a client's billing type replaces the current settings. The recap rebuilds earlier service values with that same client, even when a sent invoice supplies the correct figure on the Invoice tile. Existing hourly rate history tracks rate changes only.

- Subject to schema approval, add a private, server-managed history of billing terms by client and effective month, in PostgreSQL and the file backend. Keep it independent of whole-workspace replacement. Capture the previous terms before the first change, validate the effective month, and update a same-month revision atomically with the client save. Keep earlier terms through reloads and later unrelated saves. Preserve stale-save checks.
- Show the effective month where billing changes are made, defaulting to the selected Billing month. Apply the change to that month and later months until another change. Resolve terms per active month in the recap, including service values, estimates, profitability, exports, combined accounts and mixed-period labels. Preserve existing hourly rate history, discounts and issued-invoice amounts.
- For an already changed client, confirm the previous terms and first monthly period before recording a correction. Avoid rewriting issued invoices or assuming every client with an hourly line changed plans. No production correction is authorized by this plan.
- Regression test a fictional November hourly client with one hour at $80 switching to $450 monthly in December. November must remain $80 and December $450. The two active months must total $530. Exercise multiple changes, year boundaries, clients without invoices, failed saves, both storage backends and staff privacy.

## Release checks

Update the capability manifest for each visible change. Run focused tests, lint, build, the full verification suite and independent review of the money and save paths. Check 360, 768 and 1280 pixel layouts with sample data, keyboard controls and console logs. Review locally with Alex before any production release. Keep production schema approval separate.
