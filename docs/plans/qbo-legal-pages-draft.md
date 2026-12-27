# Draft: Terms of Use and Privacy Policy pages (needed for Intuit production keys)

Drafted 2026-11-12 for featreq-e01549db. **Not published. Not legal advice.** Intuit will not issue production keys without a public terms (end-user license agreement) URL and a public privacy policy URL, and the app has neither page today. These drafts describe what the app actually does, in plain words. Alex and Brittany should read them, change anything that is not true of how the firm works, and have the firm's attorney look at them if they want that comfort. Once approved, each becomes a small public page: `https://app.pbjsatime.com/legal/terms` and `https://app.pbjsatime.com/legal/privacy`.

Things to settle before publishing are marked **[CONFIRM]**.

---

## Terms of Use

**PB&J Time and Billing**
Last updated: **[date of publishing]**

**1. What this is.** This app is the private time, task and billing system of Precision, Balance, and Just-In-Time Strategic Accounting, LLC ("the firm"), known as PB&J Strategic Accounting. The firm's owners and staff use it for their work.

**2. Who may use it.** Only people the firm has invited. Each person signs in with their own account and must not share it. The firm can remove access at any time.

**3. Acceptable use.** Use the app for the firm's work only. Do not try to reach data you were not given access to, interfere with the app, or use another person's account.

**4. The firm's data.** Everything entered into the app (time, tasks, client records, invoices) belongs to the firm. Staff use it on the firm's behalf.

**5. Connection to QuickBooks Online.** A firm owner may connect the app to the firm's own QuickBooks Online company. The owner matches PBJ employees and clients to employees and customers in that company, reviews approved hours, and chooses when to send them. Each time record identifies the employee, work date and regular hours. Client work includes the customer. Office and training time marked as administrative in PBJ leaves the customer blank. The firm reviews and submits payroll in QuickBooks. An owner can turn off the connection in the app's Settings or in QuickBooks. QuickBooks is a service of Intuit Inc. The firm's use of QuickBooks is governed by Intuit's terms. This app is independent of Intuit.

**6. Clients who receive links.** Clients of the firm may receive links from the app to view or pay an invoice, answer a questionnaire, or sign a letter. Those pages are provided for that one purpose. Payment is processed by Stripe and signing by eSignatures.io under their own terms.

**7. No warranty.** The app is provided as it is. The firm and its developer work to keep it accurate and available but do not promise that it will be uninterrupted or free of errors. Figures in the app should be reviewed before they are relied on for payroll, billing or tax purposes.

**8. Limits.** To the extent the law allows, the firm and its developer are not liable for indirect or consequential losses arising from use of the app.

**9. Changes.** These terms may be updated. The date above shows the latest version.

**10. Contact.** Email support@pbjsa.com or write to Precision, Balance, and Just-In-Time Strategic Accounting, LLC, 1845 Town Center Blvd. Suite #205, Fleming Island, FL 32003.

---

## Privacy Policy

**PB&J Time and Billing**
Last updated: **[date of publishing]**

**1. Who we are.** Precision, Balance, and Just-In-Time Strategic Accounting, LLC, known as PB&J Strategic Accounting, operates the app at app.pbjsatime.com. Our mailing address is 1845 Town Center Blvd. Suite #205, Fleming Island, FL 32003.

**2. What the app holds.**

- *About the firm's staff:* name, work email, role, sign-in details (passwords are stored only as a one-way hash; two-factor secrets where turned on), time entries, task activity, and pay-related rates entered by the owners.
- *About the firm's clients:* business and contact names, email addresses, mailing addresses, the services the firm provides to them, time and tasks recorded for them, invoices, and payment status. Card and bank details are entered on Stripe's pages and are **not** stored in the app.
- *Technical records:* sign-in sessions, an activity log of who did what, and email delivery status.

**3. What we use it for.** To run the firm: tracking time, managing recurring work, billing clients, collecting payment, preparing payroll hours, and keeping a record of what was done.

**4. QuickBooks Online.** If an owner connects the app to the firm's QuickBooks Online company:

- The owner matches hourly employees and clients and previews approved time before sending it. The app sends each employee’s regular hours by work date, with a separate total for each client and a total with the customer blank for administrative time. Each record includes its duration and a reference used to recognize a repeated request.
- The app reads the firm's QuickBooks company name and the names, identifiers and active status of employees and customers in that company. An owner can match a PBJ client to a customer or subcustomer. The app checks the employee's time records for the dates being sent to identify hours already entered or changed. These checks help avoid entering time twice.
- The app encrypts the access and renewal tokens QuickBooks issues. It keeps employee and customer matches and a history of sent time, including the QuickBooks record identifier and version for each entry. Owners use this history to see changes and resolve discrepancies.
- Connecting authorizes the payroll-hours feature for the selected firm company. The owner and the firm's payroll administrator review payroll inside QuickBooks.
- Disconnecting in Settings revokes the connection. Disabling access in QuickBooks also ends the app's access. Earlier time stays in the company's books. The app keeps its send history so that reconnecting the same company can recognize earlier entries.

**5. Who else handles the data.** Only service providers the app needs to work, each for its own job: Cloudflare (hosting), Neon (the database), Resend (sending email), Stripe (payments), eSignatures.io (signing), Anthropic (the owner's in-app assistant, which is given summaries the owner asks about), ElevenLabs (the owner's voice assistant, if used), and Intuit (QuickBooks, when connected). **[CONFIRM: this list against what is switched on at publishing.]** We do not sell personal information and do not use it for advertising.

**6. Where it is kept and how it is protected.** The firm's application database is hosted in the United States. Production connections use HTTPS. Staff use personal sign-ins and owners use two-factor sign-in. Credentials are kept in the host's secret store or encrypted in the database. The backup schedule is nightly. The backup job is configured to keep daily copies for 30 days and monthly copies for 365 days.

**7. How long we keep it.** PB&J keeps staff time records for five years. The firm deactivates a staff member’s account when they leave. For other records, the firm follows its business needs and record-keeping obligations.

**8. Your choices.** Staff can view their own hours in the PBJ app and use their existing process to request a correction or deletion. QuickBooks connection and export controls are available to firm owners. Staff and clients can also write to the contact below to request access, a correction or deletion, subject to the firm's record-keeping obligations.

**9. If something goes wrong.** If we learn of a breach affecting personal information, we will tell the people affected and any authority we are required to tell, without undue delay.

**10. Changes.** We will post any change here and update the date above.

**11. Contact.** For privacy or support questions, email support@pbjsa.com or write to Precision, Balance, and Just-In-Time Strategic Accounting, LLC, 1845 Town Center Blvd. Suite #205, Fleming Island, FL 32003.

---

## Notes for the build (not part of the published text)

- Brittany confirmed the firm details, staff access and regular hours by client on December 2. She also confirmed a five-year retention period for staff time records and that the customer stays blank for office or training time. Give her the final wording to review before publication.

- Two server-rendered public pages, no sign-in, same plain styling as the pay page. Text lives in one module so both the pages and a test read the same words.
- The capability manifest gets a line saying these pages exist and where.
- The list of service providers in section 5 must be kept true: add it to the ship checklist for any new third-party service.
