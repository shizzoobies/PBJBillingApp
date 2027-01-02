/**
 * Types for the plain-JS `lib/proposal-pricing.js`, so `src/` prices a
 * proposal through the very function the server snapshots with.
 *
 * Keep these in sync with the actual exports in lib/proposal-pricing.js.
 */

export type ProposalGroup =
  | 'Monthly'
  | 'Reconciliations'
  | 'AR'
  | 'AP'
  | 'Payroll'
  | 'Sales tax'
  | 'Reports'
  | 'Additional reports'
  | 'Annual and one-time'
  | 'Clean-up'
  | 'Software'
export type ProposalTier = 'Basic' | 'Classes' | 'Advance'
export type ProposalRole = 'bookkeeper' | 'accountant' | 'controller'
export type ProposalPricingKind = 'formula' | 'flat' | 'payroll' | 'sales-tax' | 'software'
/** What a software row's per-unit amount is charged per. */
export type SoftwareUnit = 'none' | 'employee' | 'contractor'
export type ProposalMultiplier =
  | 'none'
  | 'weekly-x4'
  | 'quarterly-div3'
  | 'yearly-div12'
  | 'per-cleanup-month'
  | 'per-report'
  | 'per-form'
  /** Like per-form, but reads ONLY the selection's typed quantity - no input fallback. */
  | 'per-count'
export type ProposalCadence = 'annual' | 'one-time'
export type PayrollRun = 'weekly' | 'biweekly' | 'monthly'

export type ProposalRates = Record<ProposalRole, number>

export type ProposalInput = {
  key: string
  label: string
  help: string
  /** The count that fills a new proposal automatically, or null (Settings > Proposal pricing). */
  defaultValue: number | null
}

export type ProposalService = {
  id: string
  group: ProposalGroup
  name: string
  tier: ProposalTier | null
  pricing: ProposalPricingKind
  inputKey: string | null
  factor: number
  role: ProposalRole | null
  multiplier: ProposalMultiplier
  /** Only on 'Annual and one-time' rows; splits that group's total. */
  cadence: ProposalCadence | null
  active: boolean
  sortOrder: number
  /** A 'flat' row's standard amount (its selection's `flatAmount`), or null. */
  defaultAmount: number | null
  /** A 'per-count' row's standard count (its selection's `quantity`), or null. */
  defaultQuantity: number | null
  /** Software rows only (pricing 'software'): the plan's price at cost, per month. */
  basePrice?: number | null
  /** Software rows only: charged per `unit` past `unitsIncluded`. */
  unitPrice?: number
  unitsIncluded?: number
  unit?: SoftwareUnit
}

export type ProposalPricing = {
  feeWording?: import('./engagement-fee-wording.js').FeeWording
  rates: ProposalRates
  inputs: ProposalInput[]
  services: ProposalService[]
  /** True once the seed Software rows were added to a stored catalog; a row she
   *  retires after that stays retired. Saved back with the catalog. */
  softwareSeeded?: boolean
}

export declare const SCOPE_LINE_ID: RegExp
export declare function normalizeScopeLine(raw: unknown): import('./proposal-scope.js').ScopeLine | null

export type ProposalSelection = {
  scopeLine?: import('./proposal-scope.js').ScopeLine
  serviceId: string
  quantity?: number
  flatAmount?: number
  override?: number
  included?: true
  payrollRun?: PayrollRun
  includeBonus?: boolean
  includeReview?: boolean
}

export type PricedLine = {
  /** null for a retired/unknown selection the catalog no longer names (priceProposal). */
  serviceId: string | null
  /** null for a retired/unknown selection the catalog no longer names (priceProposal). */
  group: ProposalGroup | null
  name: string
  tier: ProposalTier | null
  cadence: ProposalCadence | null
  amount: number
  included?: true
  computedAmount: number
  formula: string
  flag: 'unknown-input' | 'needs-count' | 'invalid-input' | 'no-rate' | 'retired' | null
  /**
   * Who does the work: the catalog row's role for the formula, payroll and sales-tax
   * kinds; null for flat and software lines. Absent on a snapshot priced before 2026-10.
   */
  role?: ProposalRole | null
  /**
   * Hours a month: count x factor x multiplier (formula); factor x employees x runs +
   * the taxes half hour (payroll); null for sales-tax, flat and software lines. Absent
   * on a snapshot priced before 2026-10.
   */
  hours?: number | null
  /**
   * The number the line is priced per: clean-up months / reports / forms for a per-*
   * multiplier (a per-count line's typed count; null when none typed), employees for
   * payroll, states for sales tax; null otherwise. Absent on a snapshot priced before 2026-10.
   */
  count?: number | null
  /** Software lines only: the figures the line was priced with (kept on a sent proposal). */
  basePrice?: number | null
  unitPrice?: number
  unitsIncluded?: number
  unit?: SoftwareUnit
}

export type ProposalTotals = {
  monthly: number
  annual: number
  oneTime: number
  cleanup: number
  /** Software at cost - never part of `monthly`. Absent on a snapshot older than the section. */
  software?: number
}

/**
 * Estimated monthly hours per role, summed over the monthly groups' lines. It sits
 * beside `totals` (which stays money only) on priceProposal's result and on a stored
 * snapshot; read a stored one through `snapshotHoursByRole` (absent = zeros).
 */
export type HoursByRole = Record<ProposalRole, number>

/** The figures a sent proposal's software line is held to, by service id. */
export type SoftwareLocks = Record<
  string,
  { basePrice: number; unitPrice: number; unitsIncluded: number; unit: SoftwareUnit }
>

export declare const PROPOSAL_GROUPS: readonly ProposalGroup[]
export declare const MONTHLY_GROUPS: readonly ProposalGroup[]
export declare const ANNUAL_GROUP: 'Annual and one-time'
export declare const CLEANUP_GROUP: 'Clean-up'
export declare const SOFTWARE_GROUP: 'Software'
export declare const SOFTWARE_UNITS: readonly SoftwareUnit[]
export declare const PROPOSAL_TIERS: readonly ProposalTier[]
export declare const PROPOSAL_ROLES: readonly ProposalRole[]
export declare const PROPOSAL_PRICING_KINDS: readonly ProposalPricingKind[]
export declare const PROPOSAL_MULTIPLIERS: readonly ProposalMultiplier[]
export declare const PROPOSAL_CADENCES: readonly ProposalCadence[]
export declare const PAYROLL_RUNS: readonly PayrollRun[]
export declare const PAYROLL_BONUS_FACTOR: number
export declare const PAYROLL_TAX_FACTOR: number
export declare const SALES_TAX_AMOUNT_KEY: string
export declare const DEFAULT_PROPOSAL_PRICING: Readonly<ProposalPricing>

export declare function defaultProposalPricing(): ProposalPricing
export declare function roundCents(value: number): number
export declare function formatProposalMoney(amount: number): string
export declare function priceProposal(args: {
  catalog: Pick<ProposalPricing, 'inputs' | 'services'> | null | undefined
  rates: Partial<ProposalRates> | null | undefined
  inputs: Record<string, number> | null | undefined
  selections: readonly ProposalSelection[] | null | undefined
  softwareLocks?: SoftwareLocks | null
}): { lines: PricedLine[]; totals: ProposalTotals; hoursByRole: HoursByRole }

/** The monthly lines' hours summed per role (two decimals; all three roles). */
export declare function hoursByRoleOf(lines: readonly Partial<PricedLine>[] | null | undefined): HoursByRole
/** A stored snapshot's hours by role: its own, else summed from its lines, else zeros. Never throws. */
export declare function snapshotHoursByRole(
  snapshot:
    | { hoursByRole?: Partial<HoursByRole> | null; totals?: object | null; lines?: readonly Partial<PricedLine>[] | null }
    | null
    | undefined,
): HoursByRole

/** The software figures a priced snapshot's lines carry, by service id (`softwareLocks`). */
export declare function softwareLocksOf(lines: readonly Partial<PricedLine>[] | null | undefined): SoftwareLocks
/** A free software plan or a service explicitly included at no additional charge. */
export declare function isNoChargeLine(
  line: Pick<PricedLine, 'amount' | 'flag' | 'included'> & { group?: string | null } | null | undefined,
): boolean
export declare const PROPOSAL_NOT_PRICED_MESSAGE: string
export declare function unpricedProposalLines<
  L extends Pick<PricedLine, 'amount' | 'flag'> & { group?: string | null },
>(snapshot: { lines?: readonly L[] | null } | null | undefined): L[]

/** Owner-edited catalog in, a safe catalog out; anything not an object is the seed. */
export declare function sanitizeProposalPricing(raw: unknown): ProposalPricing

export type ProposalProspect = {
  engagementDetails?: import('./engagement-details.js').EngagementDetails
  company: string
  contactName: string
  title: string
  email: string
  phone: string
  addressLine1: string
  addressLine2: string
  city: string
  state: string
  postalCode: string
  notes: string
}

/** The prospect card and optional engagement details. */
export declare function cleanProposalProspect(raw: unknown): ProposalProspect
/** Finite, non-negative counts; with `allowedKeys`, only the catalog's own inputs. */
export declare function cleanProposalInputs(
  raw: unknown,
  allowedKeys?: Iterable<string> | null,
): Record<string, number>
/** One entry per service (the last wins), numbers finite and non-negative. */
export declare function cleanProposalSelections(raw: unknown): ProposalSelection[]

/** A chat patch AFTER `validateProposalPatch` (lib/assistant.js). */
export type ValidatedProposalPatch = {
  prospect?: Partial<ProposalProspect>
  inputs?: Record<string, number>
  selections?: { add: ProposalSelection[]; remove: string[] }
}

/** A brand-new selection's starting typed figure(s) from the row's standard
 *  amount/count - only the field its CURRENT pricing/multiplier actually
 *  uses ('flat' -> flatAmount, 'per-count' -> quantity) - or {} otherwise. */
export declare function proposalSelectionDefaults(
  service: Pick<ProposalService, 'pricing' | 'multiplier' | 'defaultAmount' | 'defaultQuantity'> | null | undefined,
): Pick<ProposalSelection, 'flatAmount' | 'quantity'>

/**
 * Apply a validated chat patch. Every prospect field replaces except `notes`,
 * which appends. Adding one tier of a row replaces its siblings only when
 * both the added row's tier and the sibling's tier are non-null.
 */
export declare function applyProposalPatch(
  current: {
    prospect?: Partial<ProposalProspect> | null
    inputs?: Record<string, number> | null
    selections?: readonly ProposalSelection[] | null
  },
  patch: ValidatedProposalPatch | null | undefined,
  services: readonly ProposalService[],
): { prospect: ProposalProspect; inputs: Record<string, number>; selections: ProposalSelection[] }
