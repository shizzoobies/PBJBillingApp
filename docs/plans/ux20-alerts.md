# December 20 audit fixes

## 01. Invoice Recap period

Associate the invoice response with the requested period and display cards only for that period. While loading, show the selected month. On failure, name the selected month and provide Retry. Ignore late responses from earlier selections and reject any mismatched response period. Remount the owner estimate on month changes to avoid earlier figures appearing under the new month. Label the independent selector Report month to distinguish it from the top bar Billing month. Keep all billing calculations, read permissions, and report totals intact.

Verify slow and failed requests, successful retry, and quick successive month changes with a local fixture.

## 02. Mobile notification panel

When the top bar wraps, anchor the panel to the full controls row and cap its width to the available space. Keep the unread badge, scrollable list, and wrapping footer actions. Expose the bell's expanded state and support Escape with focus return.

Verify all footer actions and the unread indicator at phone, tablet, and desktop widths, including a long notification and keyboard dismissal.

## 03. Notification load failures

Use explicit loading, error, and successful states in both the bell and the full notification inbox. Retry a list request in place. After an unsuccessful refresh, retain the same user's earlier results with the timestamp of their successful check. Never display results from another preview identity or another inbox filter.

Verify initial failure, retry, successful empty response, cached results after refresh failure, and identity and filter changes.
