# December 20 audit fixes

## 01. Invoice Recap period

Associate the invoice response with the requested period and display cards only for that period. While loading, show the selected month. On failure, name the selected month and provide Retry. Ignore late responses from earlier selections and reject any mismatched response period. Remount the owner estimate on month changes to avoid earlier figures appearing under the new month. Label the independent selector Report month to distinguish it from the top bar Billing month. Keep all billing calculations, read permissions, and report totals intact.

Verify slow and failed requests, successful retry, and quick successive month changes with a local fixture.
