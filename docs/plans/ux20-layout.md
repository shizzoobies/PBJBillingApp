# December 20 layout audit fixes

## 04. Keyboard navigation

Use the existing mobile breakpoint to exclude closed navigation from interaction, add a skip link, and move focus to the drawer when opened. Provide a visible close control, contain Tab within the open drawer, and return focus to the opening button when dismissed. Verify mobile, tablet and desktop behavior, including resizing.

## 05. Timer dialog

Convert the header timer to a native modal dialog, focus the client picker immediately, and return focus to the header timer when dismissed. Keep the existing timer state, validation and inputs. Quick Feedback can open over the timer using its existing dialog portal, and dismissing it preserves the draft.
