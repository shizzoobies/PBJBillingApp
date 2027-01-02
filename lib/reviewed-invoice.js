// Compare the saved invoice with the one the owner saw. A workspace save can
// restamp updatedAt without changing the invoice. Coverage controls are UI only.
export function reviewedInvoiceSnapshot(invoice) {
  const { clientId, number, kind, period, total, dueDate, blurb, lineItems } = invoice
  return {
    clientId, number, kind, period, total, dueDate, blurb,
    lineItems: lineItems.map((line) => {
      const copy = { ...line }
      delete copy.coverageChangeable
      return copy
    }),
  }
}
