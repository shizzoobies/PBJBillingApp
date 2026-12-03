# Year-end client scope reviews

Ticket `featreq-7bb22543`. Show an owner dashboard reminder beginning in December, after the active client has completed a full year with the firm. For a December start, wait until the anniversary. Open the client's Scope tab from each reminder. Use the firm's calendar day.

Use dated evidence from either backend: time worked, recorded reimbursements, and signed letters (including letters later superseded). Import timestamps alone do not establish the service start. A firm owner can know an earlier historical start than the app records.

Alex approved one private review-history table for local implementation on December 1. On the client's Scope tab, owners can correct the effective service start, save a private note and complete the review year currently due. Each entry records the owner and time. Keep the source date alongside its correction. Completion closes that year's reminder, and a new cycle opens the following December for an eligible active client.

Use an endpoint-owned event history in Postgres and a matching local file. Exclude the notes from workspace data and the dashboard list. Serialize changes per client, reject stale start-date edits and accept retries of the same operation once. Exercise the owner, staff and preview paths, the year boundary and concurrent saves on disposable local data before Alex reviews all three changes together.


## December dashboard follow-up

Show the owner the annual review section throughout December on the firm's calendar, even when no reviews are due. Keep outstanding reviews on the dashboard after December. Link active clients missing a usable start to the existing private review form. In December, let the owner expand a list of other active clients who are still awaiting eligibility, see the date used and its source, and correct a date when the firm's service began earlier than its app records indicate. The December 2 read-only snapshot found 48 active clients. Of those, 46 had first service evidence in 2026 and two lacked a usable start. Zero were due.

Use the existing owner-only route, the same date calculation as the private review form, and the existing service-start correction. Keep private notes and history off the dashboard. Use the dates in the existing review records.

## December 3 correction

A saved owner correction takes precedence over the earliest signed engagement in the firm time zone. Signed and superseded engagements count. Work and expenses can suggest a date for a historical client whose signing date is missing. The annual clock starts once the date is confirmed. The dashboard derives its flags from those sources on each read. An owner can mark a due year Reviewed in one click or include a private completion note. Both use the existing dated, retry-safe history operation.
