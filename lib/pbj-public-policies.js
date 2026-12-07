// The section text matches the policy PDFs approved by the firm on December 7, 2026.
export const termsOfUse = `
<h2>1. What this is.</h2>
<p>This app is the private time, task and billing system of Precision, Balance, and Just-In-Time Strategic Accounting, LLC ("the firm"), known as PB&amp;J Strategic Accounting. The firm's owners and staff use it for their work.</p>
<h2>2. Who may use it.</h2>
<p>Only people the firm has invited. Each person signs in with their own account and must not share it. The firm can remove access at any time.</p>
<h2>3. Acceptable use.</h2>
<p>Use the app for the firm's work only. Do not try to reach data you were not given access to, interfere with the app, or use another person's account.</p>
<h2>4. The firm's data.</h2>
<p>Everything entered into the app (time, tasks, client records, invoices) belongs to the firm. Staff use it on the firm's behalf.</p>
<h2>5. Connection to QuickBooks Online.</h2>
<p>A firm owner may connect the app to the firm's own QuickBooks Online company. The owner matches PBJ employees and clients to employees and customers in that company, reviews approved hours, and chooses when to send them. Each time record identifies the employee, work date and regular hours. Client work includes the customer. Office and training time marked as administrative in PBJ leaves the customer blank. The firm reviews and submits payroll in QuickBooks. An owner can turn off the connection in the app's Settings or in QuickBooks. QuickBooks is a service of Intuit Inc. The firm's use of QuickBooks is governed by Intuit's terms. This app is independent of Intuit.</p>
<h2>6. Clients who receive links.</h2>
<p>Clients of the firm may receive links from the app to view or pay an invoice, answer a questionnaire, or sign a letter. Those pages are provided for that one purpose. Payment is processed by Stripe and signing by eSignatures.io under their own terms.</p>
<h2>7. No warranty.</h2>
<p>The app is provided as it is. The firm and its developer work to keep it accurate and available but do not promise that it will be uninterrupted or free of errors. Figures in the app should be reviewed before they are relied on for payroll, billing or tax purposes.</p>
<h2>8. Limits.</h2>
<p>To the extent the law allows, the firm and its developer are not liable for indirect or consequential losses arising from use of the app.</p>
<h2>9. Changes.</h2>
<p>These terms may be updated. The date above shows the latest version.</p>
<h2>10. Contact.</h2>
<p>Email <a href="mailto:support@pbjsa.com">support@pbjsa.com</a> or write to Precision, Balance, and Just-In-Time Strategic Accounting, LLC, 1845 Town Center Blvd. Suite #205, Fleming Island, FL 32003.</p>
`

export const privacyPolicy = `
<h2>1. Who we are.</h2>
<p>Precision, Balance, and Just-In-Time Strategic Accounting, LLC, known as PB&amp;J Strategic Accounting, operates the app at app.pbjsatime.com. Our mailing address is 1845 Town Center Blvd. Suite #205, Fleming Island, FL 32003.</p>
<h2>2. What the app holds.</h2>
<ul>
  <li><em>About the firm's staff:</em> name, work email, role, sign-in details (passwords are stored only as a one-way hash; two-factor secrets where turned on), time entries, task activity, and pay-related rates entered by the owners.</li>
  <li><em>About the firm's clients:</em> business and contact names, email addresses, mailing addresses, the services the firm provides to them, time and tasks recorded for them, invoices, and payment status. Card and bank details are entered on Stripe's pages and are <strong>not</strong> stored in the app.</li>
  <li><em>Technical records:</em> sign-in sessions, an activity log of who did what, and email delivery status.</li>
</ul>
<h2>3. What we use it for.</h2>
<p>To run the firm: tracking time, managing recurring work, billing clients, collecting payment, preparing payroll hours, and keeping a record of what was done.</p>
<h2>4. QuickBooks Online.</h2>
<p>If an owner connects the app to the firm's QuickBooks Online company:</p>
<ul>
  <li>The owner matches hourly employees and clients and previews approved time before sending it. The app sends each employee’s regular hours by work date, with a separate total for each client and a total with the customer blank for administrative time. Each record includes its duration and a reference used to recognize a repeated request.</li>
  <li>The app reads the firm's QuickBooks company name and the names, identifiers and active status of employees and customers in that company. An owner can match a PBJ client to a customer or subcustomer. The app checks the employee's time records for the dates being sent to identify hours already entered or changed. These checks help avoid entering time twice.</li>
  <li>The app encrypts the access and renewal tokens QuickBooks issues. It keeps employee and customer matches and a history of sent time, including the QuickBooks record identifier and version for each entry. Owners use this history to see changes and resolve discrepancies.</li>
  <li>Connecting authorizes the payroll-hours feature for the selected firm company. The owner and the firm's payroll administrator review payroll inside QuickBooks.</li>
  <li>Disconnecting in Settings revokes the connection. Disabling access in QuickBooks also ends the app's access. Earlier time stays in the company's books. The app keeps its send history so that reconnecting the same company can recognize earlier entries.</li>
</ul>
<h2>5. Who else handles the data.</h2>
<p>Only service providers the app needs to work, each for its own job: Cloudflare (hosting), Neon (the database), Resend (sending email), Stripe (payments), eSignatures.io (signing), Anthropic (the owner's in-app assistant, which is given summaries the owner asks about), ElevenLabs (the owner's voice assistant, if used), and Intuit (QuickBooks, when connected). We do not sell personal information and do not use it for advertising.</p>
<h2>6. Where it is kept and how it is protected.</h2>
<p>The firm's application database is hosted in the United States. Production connections use HTTPS. Staff use personal sign-ins and owners use two-factor sign-in. The app stores passwords as one-way hashes. When the firm connects QuickBooks, the app encrypts its QuickBooks access and renewal tokens before storing them. The backup schedule is nightly. The backup job is configured to keep daily copies for 30 days and monthly copies for 365 days.</p>
<h2>7. How long we keep it.</h2>
<p>PB&amp;J keeps staff time records for five years. The firm deactivates a staff member’s account when they leave. For other records, the firm follows its business needs and record-keeping obligations.</p>
<h2>8. Your choices.</h2>
<p>Staff can view their own hours in the PBJ app and use their existing process to request a correction or deletion. QuickBooks connection and export controls are available to firm owners. Staff and clients can also write to the contact below to request access, a correction or deletion, subject to the firm's record-keeping obligations.</p>
<h2>9. If something goes wrong.</h2>
<p>If we learn of a breach affecting personal information, we will tell the people affected and any authority we are required to tell, without undue delay.</p>
<h2>10. Changes.</h2>
<p>We will post any change here and update the date above.</p>
<h2>11. Contact.</h2>
<p>For privacy or support questions, email <a href="mailto:support@pbjsa.com">support@pbjsa.com</a> or write to Precision, Balance, and Just-In-Time Strategic Accounting, LLC, 1845 Town Center Blvd. Suite #205, Fleming Island, FL 32003.</p>
`
