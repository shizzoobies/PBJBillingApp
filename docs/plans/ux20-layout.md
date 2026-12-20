# December 20 layout audit fixes

## 04. Keyboard navigation

Use the existing mobile breakpoint to exclude closed navigation from interaction, add a skip link, and move focus to the drawer when opened. Provide a visible close control, contain Tab within the open drawer, and return focus to the opening button when dismissed. Verify mobile, tablet and desktop behavior, including resizing.

## 05. Timer dialog

Convert the header timer to a native modal dialog, focus the client picker immediately, and return focus to the header timer when dismissed. Keep the existing timer state, validation and inputs. Quick Feedback can open over the timer using its existing dialog portal, and dismissing it preserves the draft.

## 06. Phone controls

Constrain reimbursement fields to their card and stack them as their available width decreases. Let contact inputs and action rows wrap, contain the team table on My Week in a named keyboard-accessible scrolling area, and fit the individual work rows, Delayed search and Board columns to the screen. Exercise the owner and staff views on phone, tablet and desktop, including long client names and expanded rows.

## 07. Client overview actions

Move the existing lifecycle explanation below the profile heading and keep it present when the profile is collapsed or locked. On compact screens, place lifecycle and lock actions on their own wrapping row, and give the client-name input the available width. Exercise records with and without logged time at each breakpoint.
