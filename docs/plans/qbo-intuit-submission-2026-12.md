# PBJ QuickBooks production application worksheet

Prepared December 1, 2026 for Alex and Brittany. This is the draft for the firm's own payroll-hours integration. Use confirmed answers when completing Intuit's current form. Alex handles the application. Brittany reviews the firm information and authorizes the firm company when the production app is ready.

## Brittany's December 2 answers

| Item | Confirmed answer |
|---|---|
| Legal name and mailing address | Precision, Balance, and Just-In-Time Strategic Accounting, LLC, 1845 Town Center Blvd. Suite #205, Fleming Island, FL 32003. |
| Public support and privacy email | support@pbjsa.com |
| QuickBooks company and administrator | The company displays as PB&J Strategic Accounting. Brittany can authorize the app and will personally check the first employee's hours in the payroll preview. |
| Workflow | Brittany manually enters time in **Time** and assigns it to the correct client. For Lisa and Allison she needs **one regular-time total per employee, per client, per day**. She expects regular time only. |
| Staff access | Staff should continue to see their own hours and request corrections or deletion in PBJ. The integration is for owners. It should give staff no access to QuickBooks. |
| Firm disclosures | Brittany answered “no” to the combined question about a reportable data incident and complaints, lawsuits or government requests about this app or its handling of data. Alex handles any separate developer-side attestation. |
| December 2 follow-up | Brittany sees **Intuit Accountant Suite Core**. She leaves the customer blank for office or training time. The firm keeps staff time records for five years. She did not identify a separate Payroll plan. |

**Client hours.** One employee working 90 minutes for one client and 150 for another on the same day needs two regular-time records in the firm's QuickBooks company, totaling four hours. The owner must match both clients first. Each employee’s time marked administrative in PBJ gets a separate daily total with the customer blank. Unassigned client work and full-mode group entries without a recorded split require review.

## App details to enter

| Field | Draft answer |
|---|---|
| Audience and purpose | Private app for PB&J Strategic Accounting. Owners review approved employee hours for a two-week pay period and send them to their own QuickBooks Online company for payroll preparation. |
| App name | Alex confirmed **PB&J Time and Billing** for production on December 4. The December 2 sandbox consent screen displayed **PBJ Test App**. |
| Logo | Alex selected the existing [PBJ app icon](../../public/icons/pwa-512.png), a 512 by 512 pixel PNG. Check the portal's required dimensions when uploading. |
| Product and scope | QuickBooks Online Accounting, `com.intuit.quickbooks.accounting`. The local build uses Intuit's sandbox Accounting API. |
| Host and launch | `app.pbjsatime.com`; launch at `https://app.pbjsatime.com/sign-in`. |
| Connect/reconnect and disconnect | Proposed production URLs are `https://app.pbjsatime.com/qbo/reconnect` and `https://app.pbjsatime.com/qbo/disconnected`. Check both unauthenticated after approved publication. |
| Callback | Development uses `http://localhost:4173/api/qbo/callback`. Reserve `https://app.pbjsatime.com/api/qbo/callback` for the separately approved production implementation. |
| Terms and privacy | Local review at `/legal/terms` and `/legal/privacy`. The intended production URLs have the same paths. The firm supplied its public contact details. Brittany's review of the final wording is still pending. |
| Region, hosting and contact | Intended user region is the United States. Cloudflare runs the application and Neon hosts the application database in AWS US East. Verify hosting geography in the provider settings if the form asks for every processing location. Alex confirmed alex@ka-performancefl.com as the developer contact on December 4. The firm's public contact is support@pbjsa.com. |

## Technical answers from the local implementation

- One firm connects one company. Employee matches, customer matches and sent time are scoped to that company's QuickBooks ID. Owners manage the connection outside employee preview mode. A new company requires its own authorization and matches. Client companies' books are outside this workflow.
- The app reads the company name, employee and customer directories, and employee time records for the dates being reviewed. Owners match PBJ employees and clients using QuickBooks names, identifiers and active status. The app sends a nonbillable time activity per matched hourly employee, customer and date. Administrative hours are totaled separately by employee and date, with the customer blank. Each record carries hours, minutes and an opaque reference to recognize retries. The firm reviews and submits payroll in QuickBooks.
- The app reads the same approved time and payroll calculations as PBJ's payroll review. The owner previews each send. Employee mappings are explicit. Manual QuickBooks time that could overlap an export is surfaced for review.
- Brittany identified the pilot hours as regular time. The app sends a QuickBooks time activity with the employee, date and duration, and a customer for client work. The payload omits a payroll pay-type identifier. Brittany still needs to check where those hours appear in the firm's Run payroll preview before relying on them for a paycheck.
- The redirect verifies a short-lived, single-use state bound to the signed-in owner session. An authorization code is exchanged server-side. Access and renewal tokens are encrypted using AES-256-GCM with a separate key and are saved outside normal workspace data. Confirm client credentials via the Intuit portal. Keep sandbox and production credentials separate.
- OAuth endpoints are pinned to Intuit. During preparation they were checked against the public sandbox discovery document. The runtime does not fetch discovery at every sign-in. The provider records Intuit's transaction ID on failed HTTP responses when supplied. It does not log the token, employee list or provider response body.
- The app refreshes on demand around access-token expiration, serializes token changes, saves rotated tokens and requests reconnection after Intuit refuses renewal. The owner can disconnect from Settings. A preview or send rechecks the connection and the hours. A durable request identifier, operation marker and QuickBooks record version reconcile interrupted sends.
- The local integration exposes its QuickBooks operations to the owner screens. The AI assistant, voice agent, Stripe and email do not receive data from this integration. Future client-company integrations and AI access would need their own design and disclosures.

## Evidence prepared for the assessment

- The integrated local HTTP test signed in with the ordinary owner password and a two-factor backup code. Staff, employee preview and cross-site writes were refused. A synthetic OAuth callback connected the company once. The same state could not be redeemed again.
- With a test provider, one employee's first work date produced two 240-minute records with different customer references. Three other dates produced 455, 480 and 300 minutes. The five records totaled 1,715 minutes. A second preview showed all five unchanged, and repeating the first send created no duplicates. Disconnect revoked the simulated connection once and preserved the time records.
- A local PostgreSQL 18 drill upgraded the earlier daily ledger twice. It preserved completed and pending daily exports, held overlapping client-level exports, and stored two distinct clients for one employee and day. A separate connection could see a committed pending request and a concurrent writer waited. The file-backed store passed its matching contract. Provider tests cover expired and revoked credentials, same-company reauthorization, uncertain responses, and conflicting manual time.
- The local owner interface was checked at 360, 768 and 1280 pixels.

## Verified in the Intuit sandbox on December 2, 2026

Using local PBJ build `9669da62`, the test owner connected **PBJ Test App** to **PBJ Payroll Sandbox**, a dedicated US QuickBooks Online Plus sandbox. Intuit returned the company name to PBJ. The owner linked Sample Allison to the sandbox employee Emily Platt, Sample Cooper Accounting to Cool Cars, and Sample New Client to Red Rock Diner. The unmapped owner's 75 minutes were excluded.

For November 1 through 14, QuickBooks created six nonbillable time activities. PBJ read each activity back from Intuit by its returned ID and checked the employee, customer allocation, work date and duration.

| Work date | QuickBooks customer | Minutes | Sandbox activity ID |
|---|---|---:|---|
| November 2 | Cool Cars | 330 | `1073741824` |
| November 2 | Red Rock Diner | 150 | `1073741825` |
| November 2 | None (administrative time) | 90 | `1073741826` |
| November 3 | Cool Cars | 455 | `1073741827` |
| November 9 | Cool Cars | 480 | `1073741828` |
| November 12 | Cool Cars | 300 | `1073741829` |

The total was 1,805 minutes (30 hours 5 minutes), including 1,715 client minutes and 90 administrative minutes. A fresh preview showed six matches and disabled Send. The owner disconnected through PBJ Settings, saw the disconnected status, granted fresh consent in Intuit for the same sandbox, and previewed the period again. All six entries still matched. The employee and customer links persisted. The local ledger held six distinct provider IDs and zero pending writes.

QuickBooks' own **Time Activities by Employee Detail** report for November 2026 independently showed six entries for Emily Platt and a total of **30:05**. All six displayed **No** under Billable. The three November 2 rows showed Cool Cars at 5:30, Red Rock Diner at 2:30 and a blank customer at 1:30.

## Evidence and signatures still needed

| Owner | What completes the item |
|---|---|
| Brittany | Review the finished policy wording. If Intuit asks for a separate Payroll subscription, confirm its exact label in the firm account. |
| Alex | Confirm any developer-side security history. The production name, existing logo and developer email were confirmed December 4. Check the exact questions shown in the portal. Give Brittany the completed policy wording for review. |
| Alex after local review | Authorize a distinct production release, the three production tables, encrypted production credentials and publication of the approved policies and portal URLs. Prepare and submit the app assessment using verified evidence. Enable production calls only with the approved production keys. |
| Brittany | Connect the firm's own books, confirm employee and customer matches, and choose the first authorized employee and date. Check each customer allocation in Time and the summed regular hours in Run payroll before sending a full period. |

**Submission status.** The application is a draft. The sandbox assessment evidence is recorded above. Brittany will verify that the firm's Run payroll preview picks up the expected regular hours during the approved production pilot.

**Production publication work:** the local policy preview reads the draft under `docs/plans`. The production image excludes that directory. Once the wording is approved, package the approved policies with the application, publish the portal pages, and check their actual contents from a signed-out browser. A successful response from the app's sign-in fallback does not verify a public policy page. The production callback, API host and Worker secrets also need their own release approval.

[Intuit credential guide](https://developer.intuit.com/app/developer/qbo/docs/get-started/get-client-id-and-client-secret) · [Intuit sandbox discovery document](https://developer.api.intuit.com/.well-known/openid_sandbox_configuration) · [Intuit time tracking use cases](https://developer.intuit.com/app/developer/qbo/docs/workflows/track-time/use-cases) · [Local policy drafts](qbo-legal-pages-draft.md)
