# Letters signature review

Brittany reported that a PDF went out before she could review a signer (featreq-28258f9e). The Letters email action sends a PDF and records a sent amendment. A separate, existing draft action opens an unsigned amendment with no delivery.

- Put Prepare for signature beside a plainly labeled Email PDF only action. One visible client and a saved letter are required for signature review. Check e-signature availability before creating a draft.
- Reuse the existing amendment and engagement editor. Focus the signer review for that draft only. The existing final button names the signer and is the only action in this path that requests a signature. Cancel keeps the draft. Never fall back to sending a PDF.
- Keep PDF recipient selection, duplicate checks, batches and retry behavior. Confirm PDF-only delivery before sending or resending.
- Verify both paths with fictional clients and blocked external deliveries. Check keyboard access, 360, 768 and 1280 pixel layouts, failed requests and duplicate clicks. No schema changes. No deployment or live client contact.
