# Year-end client scope reviews

Ticket `featreq-7bb22543`. Show an owner dashboard reminder beginning in December, after the active client has completed a full year with the firm. For a December start, wait until the anniversary. Open the client's Scope tab from each reminder. Use the firm's calendar day.

Use dated evidence from either backend: time worked, recorded reimbursements, and signed letters (including letters later superseded). Import timestamps alone do not establish the service start. A firm owner can know an earlier historical start than the app records.

Alex approved one private review-history table for local implementation on December 1. On the client's Scope tab, owners can correct the effective service start, save a private note and complete the review year currently due. Each entry records the owner and time. Keep the source date alongside its correction. Completion closes that year's reminder, and a new cycle opens the following December for an eligible active client.

Use an endpoint-owned event history in Postgres and a matching local file. Exclude the notes from workspace data and the dashboard list. Serialize changes per client, reject stale start-date edits and accept retries of the same operation once. Exercise the owner, staff and preview paths, the year boundary and concurrent saves on disposable local data before Alex reviews all three changes together.
