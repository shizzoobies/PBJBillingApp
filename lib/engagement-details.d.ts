export type EngagementDetails = {
  transactionFrequency?: 'daily' | 'weekly' | 'monthly'
  checkingAccounts?: number
  savingsAccounts?: number
  creditCards?: number
  loanAccounts?: number
  reconciliationLimit?: number
  tracking?: 'none' | 'class' | 'location' | 'both'
  reports?: string[]
  cleanupAccounts?: number
  cleanupStart?: string
  cleanupEnd?: string
  taxYear?: number
  adHocBookkeeper?: number
  adHocAccountant?: number
  adHocController?: number
  additionalServiceIds?: string[]
}

export declare function cleanEngagementDetails(value: unknown): EngagementDetails
export declare function snapshotAdditionalServices(
  ids: readonly string[],
  services: readonly { id: string; name: string; group: string; active: boolean }[],
): Array<{ serviceId: string; name: string; group: string }>
