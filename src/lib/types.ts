import type { PlanCadence } from '../../lib/plan-cadence.js'
import type { RateHistoryEntry } from '../../lib/rate-history.js'
import type { SkipMode, SkipNotice } from '../../lib/checklist-skip.js'
import type { QuestionnaireCustomQuestion } from '../../lib/proposal-questionnaire.js'
import type {
  HoursByRole,
  PricedLine,
  ProposalPricing,
  ProposalProspect,
  ProposalRates,
  ProposalSelection,
  ProposalTotals,
} from '../../lib/proposal-pricing.js'

/**
 * The proposal catalog and calculator shapes, re-exported from the calculator
 * that defines them (lib/proposal-pricing.js) — the same one-door rule as the
 * rate-history types below.
 */
export type {
  HoursByRole,
  PayrollRun,
  PricedLine,
  ProposalCadence,
  ProposalGroup,
  ProposalInput,
  ProposalMultiplier,
  ProposalPricing,
  ProposalPricingKind,
  ProposalProspect,
  ProposalRates,
  ProposalRole,
  ProposalSelection,
  ProposalService,
  ProposalTier,
  ProposalTotals,
} from '../../lib/proposal-pricing.js'

/**
 * The rate-history row shapes, re-exported from the resolver that defines them
 * so there is ONE definition of a version and a page never has to import
 * across the `src/` boundary into `lib/` itself. This module is the canonical
 * door; `src/lib/utils.ts` re-exports these from here rather than from `lib/`,
 * so the two can never drift.
 */
export type {
  BillRateVersion,
  CostRateVersion,
  RateHistoryEntry,
} from '../../lib/rate-history.js'

export type Role = 'employee' | 'owner'
export type BillingMode = 'hourly' | 'subscription' | 'annual'

/**
 * A client's lifecycle stage. The onboarding run is in order: Proposal →
 * Onboarding → Active. Optional on {@link Client}; an absent value is treated
 * as 'active' everywhere (existing clients predate this field and must never
 * silently become a prospect). Driven primarily by the 3-stage onboarding case
 * (see {@link Checklist.onboardingForClientId}): stage 0 ⇒ 'proposal', stage 1
 * ⇒ 'onboarding', final stage complete ⇒ 'active'. The owner can also set it
 * directly on the Clients page as a manual override.
 *
 * 'inactive' is the retirement stage and sits OUTSIDE that run: a former client
 * who is no longer worked on. It is reached and left only by the dedicated
 * "Mark inactive" / "Reactivate" owner actions — never by the stage dropdown,
 * never by onboarding sync. Nothing is deleted when a client goes inactive;
 * the flag alone drives visibility (they drop out of new-work pickers, invoice
 * generation and recurring materialization, while every existing entry,
 * checklist, invoice and report row stays exactly where it was). Reactivating
 * restores 'active', which is why nothing else is touched on the way out.
 */
export type LifecycleStage = 'proposal' | 'onboarding' | 'active' | 'inactive'

/**
 * The firm's named monthly service packages. Picked per-client when billing
 * mode is 'subscription' and used as the invoice line label.
 */
export const MONTHLY_SERVICE_TIERS = [
  'The Crustless',
  'Just the Crust',
  'The Classic',
  'The Jelly Royale',
  'The Ultimate Spread',
  'The Nutty Buddy',
  'The Rescue Spread',
] as const
export type ChecklistFrequency =
  | 'daily'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'quarterly'
  | 'annually'
  | 'specific-months'

export type Employee = {
  id: string
  name: string
  role: 'Bookkeeper' | 'Accountant' | 'Owner'
  /**
   * Optional BILL rate ($/hour) charged to clients for this person's time.
   * Hourly clients are billed off each employee's bill rate (see getInvoice).
   * Separate from the cost/pay rate (margin-only). Null = not set, falls back
   * to the firm's default hourly rate at invoice time.
   */
  billRate?: number | null
  /**
   * ISO timestamp set when an owner removes the team member via the
   * Team page. Only present on entries in `AppData.inactiveEmployees`;
   * absent (or null) on every active member in `AppData.employees`.
   * Inactive members can't sign in or be assigned new work, but their
   * historical attribution on time entries and completed checklists is
   * preserved for the analytics "include former team members" toggle.
   */
  inactiveAt?: string | null
}

export type Client = {
  id: string
  name: string
  contact: string
  billingMode: BillingMode
  /** Billing-change commands last for this save only. History stays on the server. */
  billingChangeMonth?: string
  canConfirmPreviousHourly?: boolean
  hourlyRate: number
  /**
   * THE PIN: the month whose bill rates this client is charged at. Only
   * meaningful when `billingMode` is 'hourly'; null on every other client and
   * on every client a STAFF session receives (rates are owner-only, blanked in
   * `scopeAppDataForSession`).
   */
  hourlyRatePeriod?: string | null
  /**
   * Every time the owner moved this client to current rates. Append-only —
   * `ratePeriodAsOf` reads it to price a PAST month at the pin that applied
   * then. Blanked for staff alongside the pin.
   */
  hourlyRateHistory?: RateHistoryEntry[]
  hourlyRateOverrides?: import('../../lib/client-rate-agreement.js').ClientRateAgreement[]
  /**
   * Plans/services this client subscribes to. A client may select MULTIPLE
   * plans (rendered as chips in the UI). Plans are now just name + notes
   * labels — they carry no fee. Used purely to label the monthly invoice
   * line. Always an array on read (the store normalizes legacy `planId`
   * rows into a single-element array).
   */
  planIds: string[]
  /**
   * The packages the owner CHOSE for this client (the Packages row on the client
   * page). A chosen package lists its plans there, and the Plans / services chips
   * show only the plans outside every chosen package. Optional: absent or null
   * means NEVER chosen: the page falls back to the packages the client's
   * plans cover (`packagesCoveringPlans`) until one is chosen. An empty array means
   * she chose none (removed the last): no fallback. No foreign key, so the store
   * drops an id whose package was deleted, like a dangling plan id.
   */
  packageIds?: string[] | null
  /**
   * The client's own monthly rate (dollars). The single source of truth for
   * a Monthly (subscription-mode) client's invoice amount — it replaces the
   * old plan-derived fee + per-client override. Only meaningful when
   * `billingMode` is 'subscription'.
   */
  monthlyRate?: number
  /**
   * Which named monthly service package this client is on (e.g. "The
   * Classic"). Only meaningful when `billingMode` is 'subscription'. Drives
   * the invoice line label. One of MONTHLY_SERVICE_TIERS, or unset for a
   * generic "Monthly service" line.
   */
  monthlyServiceTier?: string
  /**
   * Flat yearly fee (dollars) billed ONCE per year. Only meaningful when
   * `billingMode` is 'annual'. The invoice shows this amount only in the
   * client's `annualBillingMonth`; every other month has no subscription line.
   */
  annualRate?: number
  /**
   * Calendar month (1–12) the annual fee is billed in. Only meaningful when
   * `billingMode` is 'annual'. Defaults to January (1) when unset.
   */
  annualBillingMonth?: number
  /**
   * @deprecated Legacy single informational estimated-monthly-hours field.
   * Superseded by the per-role fields below (`estimatedBookkeeperHours`,
   * `estimatedAccountantHours`, `estimatedCfoHours`). Kept optional for
   * back-compat reads + migration only — the store surfaces it as
   * `estimatedBookkeeperHours` when the new role fields are all absent.
   */
  estimatedMonthlyHours?: number
  /**
   * INFORMATIONAL ONLY — estimated monthly Bookkeeper hours for planning.
   * Must NEVER affect any invoice total.
   */
  estimatedBookkeeperHours?: number
  /**
   * INFORMATIONAL ONLY — estimated monthly Accountant hours for planning.
   * Must NEVER affect any invoice total.
   */
  estimatedAccountantHours?: number
  /**
   * INFORMATIONAL ONLY — estimated monthly CFO hours for planning.
   * Must NEVER affect any invoice total.
   */
  estimatedCfoHours?: number
  /**
   * Reusable Contacts (shared across clients) selected on this client.
   * A client may select MULTIPLE contacts. Always an array on read.
   */
  contactIds: string[]
  /**
   * @deprecated Legacy single-plan reference. Kept optional for back-compat
   * reads + migration only — the store backfills `planIds` from it. New
   * writes use `planIds`.
   */
  planId?: string | null
  /**
   * @deprecated Legacy per-client override of the subscription plan's
   * monthly fee. Kept optional for back-compat reads + migration only — the
   * store backfills `monthlyRate` from it. New writes use `monthlyRate`.
   */
  customMonthlyFee?: number | null
  assignedEmployeeIds?: string[]
  /**
   * Server-enforced visibility scoping. Owners always see all clients. A
   * non-owner can only see clients where their user id appears in this array.
   * Auto-populated when a non-owner is assigned to any task on this client.
   */
  assignedBookkeeperIds?: string[]
  // Phase 4: profile + invoice customization
  email?: string
  contactName?: string
  phone?: string
  addressLine1?: string
  addressLine2?: string
  city?: string
  state?: string
  postalCode?: string
  logoUrl?: string
  paymentTerms?: string
  footerNote?: string
  quickbooksPayUrl?: string
  invoiceShowTimeBreakdown?: boolean
  /**
   * How much of the month's time appears on this client's invoice.
   *
   * Brittany, 2026-08-25: "Time breakdown should be an auto off ... and then
   * for the clients I choose I can click the time breakdown." OFF is the
   * default and every level is opt-in, per client.
   *
   * The lines it produces are INFORMATIONAL — always `amount: 0` — so changing
   * this never moves an invoice total. On an hourly client 'person' is a no-op,
   * because that invoice's charge lines are already one per person.
   */
  invoiceTimeBreakdownMode?: TimeBreakdownMode
  /**
   * Whether each breakdown line also says what that time was worth. Her
   * "option to turn on billing amount for that person too" — written into the
   * line's detail text, never its amount.
   */
  invoiceTimeBreakdownAmounts?: boolean
  invoiceHideInternalHours?: boolean
  invoiceGroupByCategory?: boolean
  /**
   * Offer this client a card option alongside bank transfer, with the client
   * covering the processing fee. Off unless someone switched it on — bank
   * transfer is the no-fee default for everyone.
   */
  cardPaymentsEnabled?: boolean
  /**
   * This client is NOT invoiced from this app. With it on, the month run
   * generates nothing for them, the single-client generate refuses, and Send
   * and the payment link are refused too — they are billed by whatever method
   * they were on before. Off unless someone switched it on.
   */
  platformInvoicingOptOut?: boolean
  /**
   * The invoice is generated and reviewed here like any other, but NEVER emailed
   * from here (Rivercity: delivered outside the app). Unlike the opt-out above
   * it does not stop generation. With it on there is no Send, Send again or
   * payment link, "Mark reviewed" marks the invoice sent without an email, and
   * autopay never charges it. Off unless someone switched it on.
   */
  invoiceNoEmail?: boolean
  /**
   * Billing period: a subscription client pays every N months (a whole number 1..24)
   * while still getting a monthly invoice. Absent or 1 is monthly, as always. Only
   * meaningful with a monthly rate; hourly clients and the old annual mode ignore it.
   */
  billingPeriodMonths?: number
  /** "YYYY-MM": the first month of a billing period. Null/absent while the period is 1. */
  periodAnchorMonth?: string | null
  /**
   * The "note to the client" kept for every FUTURE invoice (null or absent: none
   * kept). Starts the note on each new invoice; invoices already created keep
   * their own. Owner-only, and written only through its own endpoint — the bulk
   * save never changes it.
   */
  invoiceNote?: string | null
  /**
   * Onboarding lifecycle stage (Proposal → Onboarding → Active). Optional —
   * absent is treated as 'active' (existing clients default to active and must
   * never silently become a prospect). See {@link LifecycleStage}.
   */
  lifecycleStage?: LifecycleStage
  /* -- Consolidated billing (KLC): one invoice, four companies -------------- */
  /**
   * The BILLING MASTER this client's work is billed on. Absent/null — which is
   * every client but the KLC companies — means it is billed on its own invoice.
   *
   * ONE LEVEL ONLY: a master may not itself point elsewhere, and the id is
   * sanitized on write exactly like `planIds`. A dangling id in a field with no
   * foreign key is the 2026-06-17 outage again.
   *
   * A client with this set is skipped by the monthly run with the reason
   * `billed-to-other` — a real answer, so the never-generates detector can say
   * "billed on KLC's invoice" instead of reporting it unbilled forever.
   */
  billToClientId?: string | null
  /**
   * This client IS a billing master. It holds no time, checklists, estimates or
   * recurring reimbursements of its own — "no data entered or collected but
   * shows data for the 4 combined" — and its invoice is built entirely from the
   * lines of the clients pointing at it through `billToClientId`.
   *
   * The per-company split is visible ONLY inside the app (editor, recaps,
   * history). The document the client reads is one combined line: Brittany's
   * answer to "does KLC see the other companies' names" was "2".
   */
  isBillingMaster?: boolean
  /**
   * Billing masters only: WHICH sub's contacts the invoice email goes to. A
   * master has no contacts of its own — "sends invoice to sub client you
   * choose" — so this names the sub whose recipients are used. There is NO
   * default: absent, or naming a client that is no longer this master's sub, is
   * a send-time refusal, because falling back to every sub would send four
   * companies each other's consolidated invoice.
   */
  invoiceRecipientClientId?: string | null
}

export type SubscriptionPlan = {
  id: string
  name: string
  notes: string
  /**
   * Checklist templates that come with this plan — references
   * {@link ChecklistTemplate} ids (prefer standard blueprints, but any
   * template id is allowed). Because each template carries a `categoryId`
   * (board column), associating templates with a plan transitively connects
   * plan → checklists → board. Unset/empty = the plan has no bundled
   * checklists yet.
   */
  templateIds?: string[]
  /**
   * How often this plan's checklists run, as STORED: null (or absent) until
   * somebody chooses one, in which case the plan's name decides (see
   * {@link effectiveCadence}). 'blueprint' = use each checklist's own schedule.
   */
  cadence?: PlanCadence | null
  /**
   * What applies: the stored cadence, else read off the end of the name
   * (" - Quarterly"), else 'blueprint'. Derived by the server on every read and
   * never saved.
   */
  effectiveCadence?: PlanCadence
}

/**
 * A PACKAGE: a named combination of existing {@link SubscriptionPlan}s plus the
 * standard blueprint checklists that come with them, applied to a client in one
 * press (featreq-f890f05b).
 *
 * Applying one changes NO money. A plan is a label on the invoice — the service
 * line bills the client's own `monthlyRate` and only joins the subscribed plan
 * names into its label (`lib/invoice-lines.js`) — so a package adds labels and
 * checklists and leaves the amount alone.
 *
 * Packages are ENDPOINT-MANAGED: they never ride the bulk workspace save, so
 * they are not part of {@link AppData} and are fetched on the pages that show
 * them.
 */
export type Package = {
  id: string
  name: string
  description: string
  /** The plans this package combines — at least two, by definition. */
  planIds: string[]
  /**
   * Standard blueprint template ids assigned to a client when the package is
   * applied. Defaults to the union of the chosen plans' own `templateIds` and
   * is editable from there. FK-free, like every other id array here: a deleted
   * blueprint is simply skipped at apply time.
   */
  templateIds: string[]
  createdAt: string
  updatedAt: string | null
}

/**
 * A PROPOSAL (featreq-311473e2 / featreq-ef18a38e) — a prospect's estimate,
 * letter, intake chat and outcome. Endpoint-managed: never in the bulk
 * workspace payload, fetched by the Proposals pages themselves.
 */
export type ClientScopeReview = {
  suggestedStart?: string
  serviceStart: string | null
  recordedStart: string | null
  dueYear: number | null
  history: Array<{
    id: string
    kind: 'start' | 'note' | 'complete'
    serviceStart: string | null
    year: number | null
    note: string
    actorId: string
    createdAt: string
  }>
}

export type ClientScopeReviewAction =
  | { kind: 'start'; serviceStart: string; previousStart: string | null }
  | { kind: 'note'; note: string }
  | { kind: 'complete'; year: number; note?: string }

export type ProposalStatus = 'draft' | 'sent' | 'accepted' | 'declined'

/** What the calculator priced, frozen on the proposal (spec §4.2). */
export type ProposalSnapshot = {
  scopeOriginal?: import('../../lib/proposal-scope.js').ScopeOriginal
  rates: ProposalRates
  lines: PricedLine[]
  totals: ProposalTotals
  /** Estimated monthly hours per role (engagements, 2026-10). Absent on an older snapshot. */
  hoursByRole?: HoursByRole
  catalogAt: string
}

export type ProposalLetter = {
  subject: string
  sections: Array<{ heading: string; body: string }>
  /** The rendered letter she edits; the PDF and the email read this. */
  text: string
}

/** What one intake-chat turn changed, after the server's validator. */
export type ProposalChatPatch = {
  prospect?: Partial<ProposalProspect>
  inputs?: Record<string, number>
  selections?: { add: ProposalSelection[]; remove: string[] }
}

export type ProposalMessage = {
  role: 'user' | 'assistant'
  text: string
  at: string
  patch?: ProposalChatPatch | null
}

/** One send or provider delivery event — the invoice email log's shape. */
export type ProposalEmailEvent = {
  kind: 'send' | 'delivery'
  at: string
  providerId: string | null
  to: string[]
  ok?: boolean
  subject?: string
  error?: string | null
  event?: string
  detail?: string
}

export type Proposal = {
  id: string
  status: ProposalStatus
  prospect: ProposalProspect
  /** The client it was written for, or the one Accept created. */
  clientId: string | null
  inputs: Record<string, number>
  selections: ProposalSelection[]
  pricingSnapshot: ProposalSnapshot | null
  letter: ProposalLetter | null
  letterAt: string | null
  messages: ProposalMessage[]
  emailLog: ProposalEmailEvent[]
  sentAt: string | null
  acceptedAt: string | null
  declinedAt: string | null
  declineNote: string | null
  copiedFromId: string | null
  /** The proposal this part was split off from (featreq-23b26bb1), or null. */
  splitFromId?: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string | null
  /** The package and plans picked at Accept, kept for the recovery draft (engagements stage 3). */
  acceptPicks?: { packageId: string | null; planIds: string[] } | null
}

/** What `PATCH /api/proposals/:id` accepts. A field left out is not a statement about it. */
export type ProposalPatch = Partial<{
  prospect: Partial<ProposalProspect>
  clientId: string | null
  inputs: Record<string, number>
  selections: ProposalSelection[]
  expectedSelections: ProposalSelection[]
  expectedUpdatedAt: string | null
  letterText: string
}>

/**
 * A PROPOSAL QUESTIONNAIRE (featreq-8f139178): the intake that comes before a
 * proposal - a link a prospect fills in alone, or a sheet worked through on a
 * call. Its questions are frozen onto it when it is made. Endpoint-managed like
 * proposals. The server never sends the token; `link` is the public address, on
 * the one response that makes or renews it.
 */
export type QuestionnaireQuestion = {
  id: string
  label: string
  type: 'text' | 'longtext' | 'email' | 'phone' | 'number' | 'choice' | 'multi'
  help?: string
  options?: Array<{ value: string; label: string }>
  /** Only asked on a call - a prospect cannot know it. */
  callOnly?: boolean
  /** One of the owner's own follow-up questions (featreq-fccf901f). */
  custom?: boolean
  /** A follow-up marked required: needed on the link whenever it is asked. */
  required?: boolean
  /** Asked only when that question was answered this way (`any` = answered at all). */
  when?: { questionId: string; answer: string }
}

export type QuestionnaireSection = {
  id: string
  title: string
  questions: QuestionnaireQuestion[]
}

export type QuestionnaireAnswers = Record<string, string | number | string[]>

export type ProposalQuestionnaire = {
  id: string
  mode: 'link' | 'call'
  status: 'open' | 'submitted' | 'withdrawn'
  /** Open and past its date. */
  expired: boolean
  questions: { welcome: string; sections: QuestionnaireSection[] }
  answers: QuestionnaireAnswers
  emailLog: ProposalEmailEvent[]
  /** The draft proposal started from the answers, once there is one. */
  proposalId: string | null
  sentTo: string | null
  expiresAt: string | null
  submittedAt: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string | null
  /** The public address of a link that can still be answered; null for anything else. */
  link?: string | null
}

/** What emailing a questionnaire link did: sent, or why not (the link is still made). */
export type QuestionnaireEmailResult = { ok: boolean; to: string; error: string | null }

/**
 * A reusable contact entered once and selected (via dropdown / multi-select)
 * on one or more clients. Contacts are shared across clients and managed on
 * their own owner-only Contacts page.
 */
export type Contact = {
  id: string
  name: string
  email?: string
  phone?: string
  title?: string
  notes?: string
  /**
   * When true the contact is locked — shown read-only on the Contacts page
   * until unlocked, to protect a finished record from accidental edits.
   * Persisted (shared) so the lock survives reloads and other devices.
   */
  locked?: boolean
  /**
   * Per-company email overrides. One contact can appear on many clients with a
   * client-specific email; the base `email` is the default. Each entry maps a
   * `clientId` to the email to use for THAT client. Use `emailForClient()`
   * (lib/utils) to resolve the effective address. Persisted as jsonb in pg.
   */
  companyEmails?: Array<{ clientId: string; email: string }>
  /**
   * Other contacts this contact is related to. Maintained SYMMETRICALLY —
   * linking A→B also adds A to B.linkedContactIds (and unlinking removes both
   * sides). Persisted as text[] in pg.
   */
  linkedContactIds?: string[]
  /**
   * ISO timestamp the contact was archived, or null/undefined when active.
   * Archived contacts are hidden from the active directory and from client
   * contact pickers. Persisted as timestamptz in pg.
   */
  archivedAt?: string | null
  /**
   * Optional named group this contact belongs to (e.g. "Smith Family",
   * "Acme stakeholders"). A contact has AT MOST ONE group; empty/undefined =
   * ungrouped. Owner-set on the Contacts page; lets the directory optionally
   * group the list by group. Persisted as the `group_name` text column in pg
   * (`group` is a SQL reserved word).
   */
  group?: string
}

/**
 * What the Add-client form posts. A client plus how to resolve its PRIMARY
 * contact: either an existing contact chosen from the picker, or a new one to
 * create. The server does the resolving — reusing an existing contact on an
 * exact name+email match — and returns the client with `contactIds` already
 * linked, primary first. Neither field is stored on the client itself.
 */
export type NewClientInput = Omit<Client, 'id'> & {
  primaryContactId?: string
  newPrimaryContact?: { name: string; email: string; phone: string }
}


/**
 * The owner's decision about one piece of ad hoc work, made per line in the
 * month run. `billed` is the default; `courtesy` still prints the line at
 * $0.00 so the client sees the work was done and not charged; `omitted` keeps
 * it off their invoice entirely while leaving it on the draft to put back.
 */
export type AdhocMode = 'billed' | 'courtesy' | 'omitted'

/** A line on a PERSISTED invoice. `kind` records what produced it. */
export type PersistedInvoiceLine = {
  advanceOffer?: import('../../lib/invoice-advance-offer.js').AdvanceOffer
  creditStatement?: import('../../lib/invoice-credit-statement.js').CreditStatement
  /** `card-fee` is appended by the payment webhook when a client pays by card.
   *  `adhoc` is one entry of out-of-scope time, billed on its own.
   *  `retainer` is the single line of a retainer invoice; `retainer_credit` is
   *  that money given back on a later invoice, and is always <= 0.
   *  `account_credit` is credit on account drawn on this invoice (also <= 0). */
  kind:
    | 'plan'
    | 'hourly'
    | 'reimbursement'
    | 'recurring'
    | 'adjustment'
    | 'custom'
    | 'card-fee'
    | 'adhoc'
    | 'retainer'
    | 'retainer_credit'
    | 'account_credit'
    | 'advance_request'
    /** The estimated fee for a LATER month of a billing period, carried on the period's
     *  first invoice (it has a `period`). It is a charge, inside the subtotal and total. */
    | 'prepayment'
    /** Informational hours detail. $0.00 on every GENERATED one — but the store
     *  does not enforce that, and production has a sent invoice whose whole
     *  total sits on hand-built time_detail rows (INV-2026-08-044). A row with
     *  money is treated as a charge and stays in the invoice body. */
    | 'time_detail'
  label: string
  detail: string
  amount: number
  /**
   * `hourly` lines only, on every one generated since featreq-cfb1536a: the
   * billed hours (the sum of that person's rows' two-decimal hours) and the
   * bill rate. The editor shows hours as their own field; the amount is
   * DERIVED — hours × rate, by the editor on change and again by the server on
   * save — so the printed hours always multiply into the printed amount.
   * Absent on legacy lines, whose amounts are left exactly as stored.
   */
  hours?: number
  /**
   * Which role heading this row prints under on the redesigned invoice
   * (featreq-97ae3214). PRESENTATIONAL ONLY: no money is derived from it, and
   * a row without one prints ungrouped rather than under a guessed heading.
   */
  roleTier?: 'CFO' | 'Accountant' | 'Bookkeeper' | 'Other'
  /**
   * `recurring` lines only: 'software' prints the line under the Software
   * section instead of Client Reimbursed Expenses. PRESENTATIONAL ONLY.
   */
  section?: 'software'
  rate?: number
  /**
   * `hourly` lines only: true when she typed the rate herself in the month run.
   * A re-tag keeps such a line (and its rate) even when it drains to zero hours,
   * so hours that come back bill at her rate. Absent everywhere else.
   */
  rateManual?: boolean
  /**
   * `hourly` lines only: whose hours the line holds. Generate stamps it on each
   * per-person line, and a re-tag stamps the lines it creates. It lets the hours
   * panel find the line by person after she retypes the label; a line without
   * one (a draft stored before the stamp, or a row she typed by hand) is matched
   * by a label that carries the person's name, as before.
   */
  employeeId?: string
  /** `adhoc` lines only. Absent is read as 'billed'. */
  adhocMode?: AdhocMode
  /**
   * `adhoc` lines only: what billing this work would charge. Held while the
   * line sits at $0.00, which is what makes courtesy and omit reversible.
   */
  adhocAmount?: number
  /**
   * `adhoc` lines only: WHICH time entry this line is (featreq-8cec48db).
   * Stamped by the generator and carried through the store's sanitizer, so the
   * hours panel beside the invoice can take the line back off when she re-tags
   * that entry — matching on the label would break the moment she retypes it.
   * Absent on drafts generated before this shipped; those fall back to an exact
   * label+detail match.
   */
  entryId?: string
  /**
   * `recurring` lines whose expense carries a covered-date window. The id is
   * how a confirmation finds its way back to that expense's ledger — matching
   * on the label would break the moment the wording is edited, which is the one
   * thing this line exists to let her do.
   */
  recurringId?: string
  /** yyyy-mm-dd — inclusive start of the window this line's wording names. */
  coverageStart?: string
  /** yyyy-mm-dd — the day the cycle turns; becomes the next window's start. */
  coverageEnd?: string
  /**
   * A cycle was skipped, or the expense was paused and resumed, so the window
   * above is a PROPOSAL. The invoice cannot be marked reviewed until she
   * confirms or edits it.
   */
  needsCoverageConfirmation?: boolean
  /** Why she is being asked. `backfill` is a month behind one already billed. */
  coverageReason?: 'gap' | 'resumed' | 'backfill'
  /**
   * `false` when a later month is already billed for this expense, so the
   * server would refuse to move these dates. Derived by the server on every
   * response and never stored; absent means the dates can still be changed.
   */
  coverageChangeable?: false
  /**
   * `retainer_credit` lines only: WHICH retainer this credit came out of. The
   * save reads it to mark that retainer spent, and reads its absence — the line
   * having been deleted — to put the money back on account.
   */
  retainerInvoiceId?: string | null
  /**
   * `account_credit` lines only: WHICH credits this line draws, and how much of
   * each. The draws ARE the ledger: a credit's remaining balance is its amount
   * less the draws on every non-void invoice. The server sizes them on every
   * apply and save and rewrites whatever it is sent.
   */
  draws?: Array<{ creditId: string; amount: number }>
  /**
   * WHICH company's work this line is, on a billing master's merged invoice.
   * Absent/null means the invoice's own client, which is every line on every
   * ordinary invoice.
   *
   * Written at generation and never derived afterwards: it is what answers
   * "what did each company pay" on the recaps and the sub's client page. The
   * CLIENT never sees it — the printed and emailed document renders one
   * combined line (`clientFacingInvoiceLines`, lib/invoice-email.js).
   */
  sourceClientId?: string | null
  /** `prepayment` lines only: the "YYYY-MM" month this line is paid ahead for. */
  period?: string
  /**
   * Pushed from an earlier month (featreq-40697310): the "YYYY-MM" the work was
   * done in. The line prints under "Carried forward from <month>" and keeps it
   * through a chain of pushes.
   */
  carriedFromPeriod?: string
  /** The pushed invoice that brought this line here; Undo removes by it. */
  carriedFromInvoiceId?: string
}

/** Something on the draft worth a decision before sending — never a charge. */
export type InvoiceScopeFlag = {
  kind: string
  label: string
  detail: string
}

/**
 * An invoice as STORED (I1). Distinct from `Invoice`, which is the ephemeral
 * per-client calculation the page renders from live data: this one has a
 * number, a status, and edits that survive a reload.
 */
export type PersistedInvoice = {
  id: string
  clientId: string
  /** 'YYYY-MM'. On a retainer this is the month it was ISSUED, not a billing
   *  window — the unique index is scoped to monthly invoices, so a retainer is
   *  free to share a month with the client's real invoice. */
  period: string
  number: string | null
  /**
   * What kind of document this is. 'monthly' is the month run's output;
   * 'retainer' is issued by hand when a client signs an engagement letter.
   * Required rather than optional: both backends always answer with it, and a
   * money document that could not say which of the two it is would be worse
   * than a compile error.
   */
  kind: 'monthly' | 'retainer'
  status: 'draft' | 'reviewed' | 'sent' | 'processing' | 'paid' | 'overdue' | 'void'
  lineItems: PersistedInvoiceLine[]
  /**
   * The lines as GENERATED, written once at insert and never updated — the
   * before-side of every correction she makes. Null on invoices built before
   * this was recorded, and optional because the file backend only grows the
   * field on invoices created since.
   */
  originalLineItems?: PersistedInvoiceLine[] | null
  /** This month's work, excluding any prior-month adjustment. */
  subtotal: number
  /** What is owed: the subtotal plus any adjustment. */
  total: number
  dueDate: string | null
  blurb: string
  scopeFlags: InvoiceScopeFlag[]
  sentAt: string | null
  paidAt: string | null
  paymentMethod: string | null
  /**
   * Every send attempt and everything the mail provider did afterwards, oldest
   * first — append-only, and failures are kept too. `sentAt` says when the clock
   * started; this says what actually happened, which is the question that comes
   * up when a client claims the invoice never arrived.
   *
   * Optional because the file backend only grows the field on the first send —
   * Postgres always answers with an array.
   */
  emailLog?: InvoiceEmailLogEntry[]
  /**
   * RETAINER invoices only: the invoice this retainer's credit was given back
   * on. Non-null means the money has been spent and cannot be spent again — the
   * server enforces that on save, so this is a fact to READ, never a lever.
   */
  appliedToInvoiceId: string | null
  /**
   * The invoice's DURABLE public name — what `/pay/<token>` is keyed on, minted
   * on the first send (or by the Payment link button) and never changed after.
   * Null until something mints it.
   *
   * Optional for the same reason `emailLog` is: both backends answer with the
   * field, but the fixtures that build an invoice by hand predate it and it is
   * not a field any of them are about.
   */
  payToken?: string | null
  /**
   * `true` on a retainer recorded as paid outside the app (record-only): it is
   * already in QuickBooks, so Download for QBO leaves it out and Undo manual
   * payment is not offered. Optional like `payToken`; absent reads as false.
   */
  recordedOutsideApp?: boolean
  /**
   * `true` on a SENT invoice whose client-visible content (the lines, the note to
   * the client, so the total) was edited after its most recent send. Derived by
   * the server on every response from the send log and the edit record, never
   * stored and never hers to edit; absent means no such edit. The editor's
   * `dirty` does not look at it.
   */
  changedSinceSent?: boolean
  /**
   * An unsent later-month invoice of a billing-period client whose period's prepayment
   * invoice is not paid (or missing): sending it would bill the month again, so the
   * server asks first. Derived on the month list, never stored; the row flags it.
   */
  unpaidPrepayment?: {
    message: string
    /** 'unpaid': the anchor is not paid (Send anyway allowed). 'processing': its payment is still clearing, and 'not_applied': it is paid but this invoice does not draw it (no override for either). */
    reason?: 'unpaid' | 'processing' | 'not_applied'
    month: string
    anchorInvoiceId: string | null
    anchorInvoiceNumber: string | null
  }
  /**
   * Said once, on the response to a save, when the invoice's credit on account
   * line could not be kept (the credit was voided or used elsewhere) and was taken
   * off. Never stored.
   */
  accountCreditNotice?: string
  /**
   * Push to next month (featreq-40697310): on a VOID monthly invoice, the
   * "YYYY-MM" its lines were carried into ("Rolled into November 2026"). Null or
   * absent on every other invoice.
   */
  rolledIntoPeriod?: string | null
  /** Derived on the month list for an unsent monthly invoice: can it be pushed, and if not why. */
  rollForward?: { allowed: boolean; reason: string | null }
  /** Derived on the month list for a pushed invoice: can the push be undone, and if not why. */
  rollUndo?: { allowed: boolean; reason: string | null }
  createdAt: string | null
  updatedAt: string | null
}

/**
 * What `GET /api/invoices?pastDue=1` answers with: the six fields the
 * dashboard's past-due section prints, and nothing else.
 *
 * Deliberately NOT a `PersistedInvoice`. That section asks about every month
 * the firm has ever billed, and the full rows carry lines, original lines and
 * email logs — every one of them jsonb — to render a handful of list items.
 * Which invoices qualify is decided server-side by the same `pastDueInvoice`
 * rule the month run uses.
 */
export type PastDueInvoiceRow = Pick<
  PersistedInvoice,
  'id' | 'number' | 'clientId' | 'status' | 'dueDate' | 'sentAt' | 'total'
>

/** What the mail provider did with one message, in the log's own words. */
export type InvoiceDeliveryEvent = 'sent' | 'delivered' | 'delayed' | 'bounced' | 'complained'

/**
 * One email we tried to send about an invoice: the invoice itself (no `kind`),
 * or one of the two payment notices the Stripe webhook sends the client.
 */
export interface InvoiceEmailSendEntry {
  at: string
  to: string[]
  subject: string
  ok: boolean
  /** What was billed when it went out — the lines can be edited afterwards. */
  total?: number
  error?: string
  /**
   * Absent on a send of the invoice; set on the two payment notices, and on
   * `'link'` — which is not an email at all but a note that somebody OPENED the
   * durable pay link. A tagged entry never marks the invoice sent.
   *
   * `'not-emailed'` is the one tagged entry that sits beside a sent invoice: the
   * stamp "Mark reviewed" writes for a client whose invoices are never emailed
   * (no recipients, nothing delivered). It is NOT a send - `latestInvoiceSend`
   * skips it - it only records that the invoice was marked sent, and when.
   *
   * `'reminder'` is the payment reminder the owner's "Send reminder" emails
   * (featreq-3f1d63b6): the same pay link, a short email. Tagged, so it never
   * marks the invoice sent or moves any of its dates; "Last reminded <date>"
   * reads the newest ok one.
   */
  kind?: 'ack' | 'receipt' | 'link' | 'not-emailed' | 'reminder'
  /** On a reminder: it took the invoice out of Payment failed (answering the failure at `clearedFailureAt`). */
  clearedPaymentFailed?: true
  clearedFailureAt?: string
  /** On a reminder: the app sent it by itself on a reminder day. */
  auto?: true
  /** Resend's own id for the message — the join key to its delivery events. */
  providerId?: string | null
  /**
   * The addresses in `to` that were typed for THIS send only and are not on the
   * client or its contacts. Absent when there were none.
   */
  oneTime?: string[]
}

/**
 * What the mail provider reported back about one of those sends, written by the
 * Resend webhook. Never carries `ok`, and NEVER changes an invoice's status —
 * a bounce does not un-send an invoice, it means the address is wrong.
 */
export interface InvoiceEmailDeliveryEntry {
  kind: 'delivery'
  event: InvoiceDeliveryEvent
  at: string
  /** Which send this is about. Null for an event we could only place by tag. */
  providerId: string | null
  to: string[]
  /** The bounce reason or spam complaint detail, when the provider gave one. */
  detail?: string
}

/**
 * A client's payment attempt that FAILED, written by the Stripe webhook: a bank
 * account never verified inside the microdeposit window, a returned debit, a
 * declined card. The status went back to `sent` separately — this is the
 * record that somebody tried, which the status alone cannot carry.
 */
export interface InvoicePaymentFailureEntry {
  kind: 'payment'
  event: 'failed'
  at: string
  /** Stripe's PaymentIntent id — the attempt this is about. */
  paymentIntentId: string | null
  /** Stripe's own reason, in its words. */
  detail?: string
}

/**
 * A payment that arrived for a DIFFERENT amount than the invoice total, written
 * by the Stripe webhook after the payment was recorded as usual. Never a status
 * change and never a failed attempt - the money did arrive.
 */
export interface InvoiceAmountMismatchEntry {
  kind: 'payment'
  event: 'amount-mismatch'
  at: string
  paymentIntentId: string | null
  expectedCents: number
  /** Null only for a duplicate whose amount Stripe did not report. */
  receivedCents: number | null
  /** 'duplicate': a SECOND payment on an invoice that was already paid. */
  reason?: 'duplicate'
  /** A duplicate bank payment that was only started, not settled (it can still fail). */
  settling?: true
}

/**
 * Money that arrived for a VOIDED invoice, written by the Stripe webhook. Log
 * only (a voided row shows no flag); `amount` is dollars.
 */
export interface InvoicePaymentOnVoidedEntry {
  kind: 'payment'
  event: 'on-voided'
  at: string
  paymentIntentId: string | null
  amount: number | null
  detail?: string
}

/**
 * A refund or dispute on the payment a credit on account came from, written by the
 * Stripe webhook on the invoice that carried the payment. Log only.
 */
export interface InvoiceCreditReversalEntry {
  kind: 'payment'
  event: 'credit-reversal'
  at: string
  paymentIntentId: string
  creditId: string
  noticeKind: 'refund' | 'dispute' | 'dispute-closed'
  /** The refunded or disputed amount in cents; null when Stripe did not say. */
  cents: number | null
  reason: string
  eventId: string | null
  /** A refund of less than the charge; `chargeCents` is the whole charge. */
  partial?: true
  chargeCents?: number | null
  /** A closed dispute's result from Stripe (won, lost, ...). */
  status?: string
}

/** An owner's "Mark as handled" for the mismatch on the same payment. */
export interface InvoiceAmountMismatchHandledEntry {
  kind: 'payment'
  event: 'amount-mismatch-handled'
  at: string
  by: string | null
  paymentIntentId: string | null
}

export type InvoiceEmailLogEntry =
  | InvoiceEmailSendEntry
  | InvoiceEmailDeliveryEntry
  | InvoicePaymentFailureEntry
  | InvoiceAmountMismatchEntry
  | InvoiceAmountMismatchHandledEntry
  | InvoicePaymentOnVoidedEntry
  | InvoiceCreditReversalEntry

/**
 * One thing the rater wants a second look at. `warn` is "this could be wrong";
 * `info` is "this is unusual but probably fine" — the difference is whether it
 * is worth interrupting her for, not whether it blocks anything, because
 * nothing here blocks anything.
 */
export type InvoiceAiReviewConcern = {
  /** The line it is about, by its label — the rating never addresses an index. */
  line: string
  issue: string
  severity: 'info' | 'warn'
}

/**
 * Something only the owner can answer, asked of the draft she is about to
 * approve. `answer` and `skipped` are both stored: a skipped question is a
 * decision ("not worth answering"), which is different from one nobody has
 * reached yet, and the learning corpus needs to tell the two apart.
 */
export type InvoiceAiReviewQuestion = {
  id: string
  question: string
  answer: string | null
  skipped: boolean
  answeredAt: string | null
}

/**
 * What the rater made of one draft invoice — ADVISORY, always. It is an
 * annotation beside the invoice, never an input to it: no status moves on it,
 * no button is disabled by it, and the money is calculated as if it did not
 * exist. Its job is to be right often enough, over months, to earn the
 * automation the invoicing plans keep gating on "trust earned".
 *
 * Absent on every invoice generated before the feature shipped, and on
 * retainers, which have one manual line and nothing to check.
 */
export type InvoiceAiReview = {
  id: string
  invoiceId: string
  clientId: string
  /** 'YYYY-MM' — the invoice's month, carried so a period can be fetched at once. */
  period: string
  /** Which model said this, so a later calibration can tell the eras apart. */
  model: string
  confidence: 'high' | 'medium' | 'low'
  /** 0-100. The band is derived from it server-side; both are stored. */
  score: number
  summary: string
  concerns: InvoiceAiReviewConcern[]
  questions: InvoiceAiReviewQuestion[]
  /**
   * sha256 of the lines as they stood when this was rated. STORED, not yet
   * consulted: nothing compares it today. It is what an exact "has this invoice
   * changed since?" test would be built on later. The UI answers that question
   * with the cruder `invoice.updatedAt > review.createdAt`, because hashing the
   * lines in the browser is more machinery than one advisory sentence is worth.
   */
  linesFingerprint: string
  createdAt: string
}

export type TimeApprovalStatus = 'pending' | 'approved' | 'rejected'

/**
 * A bookkeeper / accountant locks their week for review by submitting a
 * `WeeklySubmission`. The owner then approves (which auto-approves every
 * pending time entry in that week) or rejects with a note. A re-submit
 * after rejection upgrades the existing row back to `pending` — there's
 * always exactly one row per `(userId, weekStart)`.
 */
export type WeeklySubmissionStatus = 'pending' | 'approved' | 'rejected'

export type WeeklySubmission = {
  id: string
  userId: string
  /** ISO date of the Sunday that anchors the week (US Sun-Sat work week). */
  weekStart: string
  /** ISO timestamp of the most recent submit (resets on resubmit). */
  submittedAt: string
  status: WeeklySubmissionStatus
  /** Owner who approved or rejected, set when `status !== 'pending'`. */
  reviewedBy?: string
  reviewedAt?: string
  /** Rejection rationale shown to the submitter. */
  reviewNote?: string
}

export type TimeEntry = {
  /** Redacted, read-only row provided for payroll to other authorized viewers. */
  payrollOnly?: boolean
  id: string
  employeeId: string
  /**
   * The client this time is billed against. EMPTY ('') for administrative
   * work (company meetings, internal training, etc.) — see `isAdministrative`.
   */
  clientId: string
  /**
   * Administrative / internal time that isn't tied to any client (e.g. company
   * meetings). When true, `clientId` is empty, `taskId` is null, and the entry
   * is never billable — the employee just records hours + notes.
   */
  isAdministrative?: boolean
  /**
   * One-off work OUTSIDE the client's scoped arrangement — a favor, a rush
   * request, something their plan or their usual hours never covered. Set by
   * whoever logs the time and correctable by an owner at review.
   *
   * At invoicing this decides which path the time bills through: a flagged
   * entry becomes its own `adhoc` invoice line at that employee's rate and is
   * EXCLUDED from the client's "Billable hours — <name>" total, so the work is
   * billed exactly once. Never set on administrative time (no client to be
   * outside the scope of).
   */
  isAdhoc?: boolean
  date: string
  minutes: number
  /**
   * @deprecated Legacy "work type" categorization. Retained for backwards-compat
   * reads only — the DB `category`/`work_type` column is kept (not dropped), but
   * the UI no longer surfaces it. New writes default it server-side.
   */
  category?: string
  description: string
  billable: boolean
  /**
   * Primary categorization: a checklist (task) this entry was logged against.
   * Still optional — admin/internal time may have no task.
   */
  taskId?: string | null
  /**
   * Free-text task name, used when the client has no active checklist to pick
   * (so the user can still say what they worked on). Only meaningful when
   * `taskId` is empty; ignored otherwise.
   */
  taskLabel?: string
  /**
   * Ties this entry to a "group time" batch — one block of work the owner
   * allocated across MULTIPLE clients at once. Every entry created from the
   * same group-time split shares this id (each client still gets its own
   * independent, separately-billed entry). Absent on ordinary single-client
   * and administrative entries.
   */
  groupId?: string
  /**
   * Present only on an UNSPLIT group-time holding entry: the member client ids
   * this tracked block will be split across later. While set (and `clientId`
   * is empty) the entry is a draft — not billable and on no invoice — until the
   * owner splits it, which replaces it with one billed entry per client. The
   * resulting per-client entries carry `groupId` instead, never this field.
   */
  groupClientIds?: string[]
  /**
   * Which allocation mode produced this SLICE of a split group block ('even' /
   * 'full' / 'custom'). Absent on every other entry. `full` matters for payroll:
   * that mode deliberately bills each client the whole block, so the group's
   * wall time must be counted once rather than once per slice.
   */
  groupAllocation?: 'even' | 'full' | 'custom'
  /**
   * ISO timestamp the entry was first logged/submitted (created). Preserved
   * across saves so the time page can show the most-recently-logged entry at
   * the top ("what I did last"). Absent only on very old legacy rows.
   */
  createdAt?: string
  /** Approval lifecycle. New entries start `pending`; legacy data is `approved`. */
  approvalStatus: TimeApprovalStatus
  /** Rejection reason — set when status is `rejected`. */
  approvalNote?: string
  /** User id of the owner who approved/rejected the entry. */
  approvedBy?: string
  /** ISO timestamp of the approve/reject action. */
  approvedAt?: string
  /**
   * How the entry was captured. Timer-stopped entries (and all legacy/seed
   * data) are `timer`; only the deliberately-gated manual entry form sets
   * `manual`. Defaults to `timer` when absent.
   */
  entryMethod: 'timer' | 'manual'
  /** Required reason text — set only when `entryMethod` is `manual`. */
  manualReason?: string
  /**
   * Exact moment work started, ISO 8601 timestamp. Set for timer entries
   * (from the timer's start) and for manual entries (the user enters it).
   * Optional for back-compat with legacy rows that predate audit timestamps.
   */
  startAt?: string
  /**
   * Exact moment work stopped, ISO 8601 timestamp. For a single-session entry
   * this equals the last session's stop. Optional for legacy rows.
   */
  endAt?: string
  /**
   * The work sessions that make up this entry — each an exact start/stop span.
   * A plain timer or manual entry has one session; "Resume" and "Add time"
   * append more. `minutes` is the sum of the sessions, and `startAt`/`endAt`
   * are the first start / last stop. Empty/absent for legacy rows that predate
   * the sessions model (those fall back to the stored `minutes`).
   */
  sessions?: WorkSession[]
}

/** One exact start/stop span of work within a `TimeEntry`. */
export type WorkSession = {
  startAt: string
  endAt: string
}

/** A per-employee, per-month timesheet lock. Locking signs off the month. */
/**
 * A week an owner approved for payroll (or marked paid): LOCKED, so the person's
 * time in it cannot be added to or changed (payroll approvals ship 3). A small
 * DERIVED, READ-ONLY list the workspace read hands the page, scoped like time
 * entries are (a team member gets only their own weeks, an owner everyone's).
 * The page never writes it: the server throws a copy away if a save carries one,
 * and the lock itself lives in an endpoint-owned table.
 */
export type PayrollWeekLock = {
  userId: string
  /** The Sunday the week starts on, yyyy-mm-dd. */
  weekStart: string
  /** 'reopened': an owner reopened a week she had approved (it is not locked, and never blocks logging). */
  status: 'approved' | 'paid' | 'reopened'
  approvedByName: string
  approvedAt: string | null
  paidAt: string | null
  reopenedByName?: string
  reopenedAt?: string | null
}

export type TimesheetLock = {
  id: string
  userId: string
  /** Period in `YYYY-MM` form. */
  period: string
  lockedBy: string
  lockedAt: string
}

/**
 * The deepest checklist node — a sub-sub-item, nested under a `SubChecklistItem`.
 * Three levels total (item → sub-item → sub-sub-item); nothing nests under this.
 */
/**
 * A structured "waiting on a person" blocker on a checklist step. Additive to
 * (and independent of) the legacy free-text `waitingOn` note + `waiting` flag.
 * `requestedBy` is the employee who flagged it.
 *
 * The entry used to be its own status — present meant pending, and done/cancel
 * DELETED it. That is why the name of whoever was being waited on vanished the
 * moment they finished. Now the record survives the whole hand-off and carries
 * its stage in the timestamps below (see `lib/waiting-on-state.js`):
 *
 *   waiting ──their Done──▶ resolved ──your Done──▶ verified
 *
 * Cancel still removes the row outright — that means "this never needed to
 * happen", which is not something worth keeping a receipt for.
 *
 * All five fields are optional so existing rows keep their present meaning: no
 * timestamps = still waiting, absent `blockerType` = an employee.
 */
export type WaitingOn = {
  id: string
  /** The employee being waited on — or the CLIENT's id when `blockerType` is 'client'. */
  blockerId: string
  requestedBy: string
  note?: string
  createdAt: string
  /**
   * 'client' means the task's own client, filled in from the checklist rather
   * than picked. Clients have no login, so these resolve in one click.
   */
  blockerType?: 'employee' | 'client'
  /** The blocker reported their part finished. Record kept, name intact. */
  resolvedAt?: string
  resolvedBy?: string
  /** The requester confirmed and retired the wait. Kept, shown struck through. */
  verifiedAt?: string
  verifiedBy?: string
  /**
   * Every time the requester did NOT approve and sent it back, oldest first.
   * Send-back clears `resolvedAt/By` so the wait is the blocker's move again —
   * the cleared resolution is stashed on the event rather than lost, and the
   * requester's new note is appended here rather than overwriting `note`.
   */
  sendBacks?: WaitingSendBack[]
  /**
   * Every question the person being waited on asked WITHOUT finishing, oldest
   * first. Asking moves no stage — the wait stays theirs — so these are purely
   * additive, the other direction of the same conversation as `sendBacks`.
   */
  questions?: WaitingQuestion[]
}

/** One "I need something before I can do this" message on a {@link WaitingOn}. */
export type WaitingQuestion = {
  /** When it was asked, and by whom (the person being waited on). */
  at: string
  by: string
  /** What they need to know. Required by the endpoint — a blank question helps nobody. */
  note?: string
}

/** One "not approved — do it again" lap on a {@link WaitingOn}. */
export type WaitingSendBack = {
  /** When it was sent back, and by whom (the requester). */
  at: string
  by: string
  /** What still needs doing. Required by the endpoint — a bare rejection helps nobody. */
  note?: string
  /** The resolution this send-back cleared, kept so "who did it, when" survives. */
  resolvedAt?: string
  resolvedBy?: string
}

export type SubSubChecklistItem = {
  id: string
  title: string
  done: boolean
  /** Concrete resolved due date (ISO yyyy-mm-dd), computed at materialization. */
  dueDate?: string
  /** Structured person-blockers on this sub-sub-step (see WaitingOn). */
  waitingOns?: WaitingOn[]
}

/** A sub-sub-item on a template item. Template nodes have no `done`. */
export type SubSubChecklistTemplateItem = {
  id: string
  title: string
  /** Optional fixed due date (ISO yyyy-mm-dd). Wins over `dueDayOfMonth`. */
  dueDate?: string
  /** Optional recurring day-of-month (1–31) resolved per cycle month. */
  dueDayOfMonth?: number
}

/**
 * A nested checklist sub-item. Sub-items nest one level under a parent
 * `ChecklistItem` / `ChecklistTemplateItem` and may themselves carry one
 * deeper level of `subItems` (sub-sub-items) — three levels total, no further.
 * A sub-item carries no per-sub-item assignee or due date (the parent item
 * carries those).
 */
export type SubChecklistItem = {
  id: string
  title: string
  /**
   * For sub-items WITH sub-sub-items this is DERIVED — `true` exactly when
   * every sub-sub-item is done. Kept in sync on every change so the top item's
   * roll-up still works. Sub-items with no sub-sub-items behave as before.
   */
  done: boolean
  /** Concrete resolved due date (ISO yyyy-mm-dd), computed at materialization. */
  dueDate?: string
  /**
   * Flagged as blocked/delayed (the "waiting on" toggle). When true the step is
   * stalled and surfaces on the owner's Delayed page; `waitingOn` says why.
   */
  waiting?: boolean
  /** Free-text note explaining what this sub-step is waiting on. */
  waitingOn?: string
  /** Optional id of a checklist this sub-step is waiting on (see ChecklistItem). */
  waitingForChecklistId?: string
  /** Structured person-blockers on this sub-step (see WaitingOn). */
  waitingOns?: WaitingOn[]
  /** One deeper level of nested sub-sub-items. Empty/undefined when flat. */
  subItems?: SubSubChecklistItem[]
}

/** A nested sub-item on a template item. Template sub-items have no `done`. */
export type SubChecklistTemplateItem = {
  id: string
  title: string
  /** Optional fixed due date (ISO yyyy-mm-dd). Wins over `dueDayOfMonth`. */
  dueDate?: string
  /** Optional recurring day-of-month (1–31) resolved per cycle month. */
  dueDayOfMonth?: number
  /** Sub-sub-items defined in the template; copied with fresh ids on materialize. */
  subItems?: SubSubChecklistTemplateItem[]
}

export type ChecklistItem = {
  id: string
  label: string
  /**
   * For items WITH sub-items this is DERIVED — `true` exactly when every
   * sub-item is done. It is kept in sync on every sub-item change so all
   * existing `item.done` readers (progress ratios, stage hand-off) work
   * unchanged. Items with no sub-items behave exactly as before.
   */
  done: boolean
  dueDate?: string
  assigneeId?: string
  /**
   * Flagged as blocked/delayed (the "waiting on" toggle). When true the step is
   * stalled and surfaces on the owner's Delayed page; `waitingOn` says why.
   */
  waiting?: boolean
  /**
   * Free-text "waiting on" note explaining why an unfinished item is blocked
   * (e.g. "client to send Q2 bank statements"). Owner-visible context for why
   * a step hasn't been completed.
   */
  waitingOn?: string
  /**
   * Optional id of another checklist (task) this step is waiting on. When that
   * checklist is completed, this step's assignee is notified that they're no
   * longer blocked. Only meaningful while `waiting` is true.
   */
  waitingForChecklistId?: string
  /** Structured person-blockers on this step (see WaitingOn). */
  waitingOns?: WaitingOn[]
  /** One level of nested sub-items. Empty/undefined when the item is flat. */
  subItems?: SubChecklistItem[]
  /**
   * When this step was completed (ISO). Set when `done` goes false → true,
   * cleared when it is unticked, and preserved across bulk saves.
   *
   * ABSENT is meaningful and common: nothing recorded completion times before
   * this field existed, and those rows were deliberately not backfilled. The
   * Completed tasks tab renders them with a placeholder rather than a guess.
   */
  completedAt?: string
}

export type ChecklistTemplateItem = {
  id: string
  label: string
  dueDate?: string
  /** Optional recurring day-of-month (1–31) resolved per cycle month. */
  dueDayOfMonth?: number
  assigneeId?: string
  /** Sub-items defined in the template; copied with fresh ids on materialize. */
  subItems?: SubChecklistTemplateItem[]
}

export type TemplateStage = {
  id: string
  name: string
  assigneeId: string
  /**
   * Days BEFORE the deadline (the task's due date, or the previous stage's due
   * date) this stage is due — so hand-off stages land on/before the end of the
   * month, not after. Used only when `dueDate` is not set — an explicit
   * `dueDate` always wins. Note: independent *repeat cadence* per stage is NOT
   * supported; the template repeats as a whole and only the due date can be
   * pinned per stage.
   */
  offsetDays: number
  /**
   * Optional explicit fixed due date (ISO yyyy-mm-dd). When set, the
   * materialized instance for this stage uses it directly instead of the
   * `offsetDays` calculation.
   */
  dueDate?: string
  /**
   * Optional recurring day-of-month (1–31). When set (and `dueDate` is not),
   * the materialized instance for this stage is due on the Nth of the cycle
   * month, clamped to that month's length. Wins over `offsetDays`.
   */
  dueDayOfMonth?: number
  /**
   * This step's own Board column (a ServiceCategory id). Absent / null = the
   * recipe's `categoryId`. A task copies it when the step is generated, so
   * changing it later does not move tasks that already exist (featreq-3e81b386).
   */
  categoryId?: string | null
  viewerIds: string[]
  editorIds: string[]
  items: ChecklistTemplateItem[]
}

/** An opening task the owner chose to keep on its previous schedule. */
export type RetainedOpening = {
  opensOn: string
  dueDate: string
  cycleDate: string
  revision?: string
  startOn?: string
  resumeAfter?: string
  priorCases?: { caseId: string; source: Omit<ChecklistTemplate, 'retainedOpening'> }[]
  source: Omit<ChecklistTemplate, 'retainedOpening'>
}

export type ChecklistTemplate = {
  retainedOpening?: RetainedOpening | { mode: 'boundary'; revision?: string; startOn: string; priorCases?: RetainedOpening['priorCases'] } | null
  id: string
  title: string
  clientId: string
  assigneeId: string
  frequency: ChecklistFrequency
  nextDueDate: string
  active: boolean
  /**
   * Lead time: how many days BEFORE its due date a recurring instance should
   * appear, so the team can start it early instead of it popping up only when
   * it's already due. 0 / unset = appears on the due date (legacy behavior).
   * Applies to the cadence frequencies (daily…annually); specific-months
   * already generates at the start of each designated month.
   */
  leadDays?: number
  /**
   * Only meaningful when `frequency === 'specific-months'`: the designated
   * month numbers (1–12) the checklist runs in. `nextDueDate` advance logic is
   * ignored in that mode.
   */
  scheduledMonths?: number[]
  /**
   * @deprecated Legacy single shared day-of-month for specific-months. Kept as
   * a fallback for templates created before per-month due dates existed; new
   * templates use `monthlyDueDays`. Honored only when `monthlyDueDays` has no
   * entry for a given month.
   */
  dueDayOfMonth?: number
  /**
   * Only meaningful when `frequency === 'specific-months'`: a per-month due-day
   * map keyed by month number (1–12, as a string key) → day-of-month. Each
   * selected month's checklist is due on its own day, clamped to that month's
   * real length (so Jan can be the 31st, Feb the 28th/29th). Months absent from
   * the map fall back to `dueDayOfMonth`, then to the last day of the month.
   */
  monthlyDueDays?: Record<string, number>
  /**
   * Only meaningful when `frequency === 'specific-months'`. When `false`, the
   * template only generates occurrences during `scheduleYear`; when `true` or
   * undefined it repeats every year (the legacy behavior). Semantically
   * defaults to `true` so existing templates are unaffected.
   */
  repeatAnnually?: boolean
  /**
   * Only meaningful when `frequency === 'specific-months'` and
   * `repeatAnnually === false`: the calendar year this template's designated
   * months apply to. Set at creation time.
   */
  scheduleYear?: number
  /**
   * A standard template is client-agnostic — it has no client, never
   * materializes checklists on its own, and exists purely as a reusable
   * blueprint that can be applied/copied onto a client.
   */
  isStandard?: boolean
  /**
   * When the recipe was set up (ISO timestamp). Server-owned: Postgres supplies
   * it on insert and a bulk save can never move it. It is the floor both
   * materializers measure a spawn against — a recipe produces no work from
   * before it existed (lib/checklist-start-floor.js). Absent on templates that
   * predate the rule, which means no floor.
   */
  createdAt?: string
  viewerIds: string[]
  editorIds: string[]
  stages: TemplateStage[]
  /**
   * Optional service category (column) this template belongs to on the Active
   * Checklists board — references a {@link ServiceCategory} id. Checklists
   * generated/applied from this template inherit it. Unset = "Uncategorized".
   */
  categoryId?: string | null
  /**
   * When this template was cloned from another template (e.g. via "Set up plan
   * checklists" or the apply/copy flow), the id of the source it was copied
   * from. Lets the UI detect that a plan's template is "already set up" on a
   * client without relying on a title match. Unset on hand-authored templates.
   */
  sourceTemplateId?: string
  /** @deprecated Kept transiently for backwards-compat reads; new writes serialize `stages`. */
  items?: ChecklistTemplateItem[]
  /**
   * Set on the template behind a client's onboarding case (created by "Start
   * onboarding"). When present, this template's stages drive the client's
   * lifecycle stage: every materialized stage checklist inherits this id (see
   * {@link Checklist.onboardingForClientId}), and completing/advancing a stage
   * advances the client through Proposal → Onboarding → Active. Unset on every
   * ordinary (recurring/standard) template — the sync is a no-op without it.
   */
  onboardingForClientId?: string
  /**
   * Quiet skip: may a person step past ONE occurrence of this recurring task
   * when they won't finish it this cycle but will catch it next time?
   *
   * Set when the template is created and editable afterwards, OFF by default,
   * and owner-only in practice — templates are written through the owner-only
   * bulk `/api/app-data` save. It lives here and NOT on the materialized
   * instance on purpose: copying it down would make a later change of mind apply
   * to some rows and not others. See lib/checklist-skip.js.
   */
  skipAllowed?: boolean
  /**
   * Skip a step (featreq-7e1827e0): HOW a skip works when `skipAllowed` is on.
   * 'whole' (the default, and every recipe before this) skips the whole checklist
   * for that cycle; 'step' skips only that person's step and opens the next step
   * for the next person, who sees who skipped and why. A one-step recipe is
   * always a whole skip. See lib/checklist-skip.js `isStepSkip`.
   */
  skipMode?: SkipMode
  /**
   * Whether instances of this template are born with a PERIOD LABEL — the
   * period the work covers, e.g. "July 2026" on a task due in August
   * (featreq-81429ad1). Off unless switched on: not every task has one.
   */
  periodLabelEnabled?: boolean
  /**
   * The FIRST covered window, picked as dates — her rework of
   * featreq-81429ad1: "The period covers should allow me to pick dates and
   * then the how often should determine the next period". Later cycles are
   * DERIVED from these by the task's own recurrence, never stored.
   *
   * Same interaction, and the same functions, as a reimbursed expense's
   * covered dates (featreq-fe3f8b0f).
   */
  periodCoverageStart?: string | null
  periodCoverageEnd?: string | null
  /** The due date the entered window belongs to; the anchor cycles step from. */
  periodCoverageAnchorDue?: string | null
}

export type Checklist = {
  id: string
  title: string
  clientId: string
  assigneeId: string
  templateId?: string
  frequency?: ChecklistFrequency
  dueDate: string
  viewerIds: string[]
  editorIds: string[]
  createdAt?: string
  /**
   * User id of the staff member who CREATED this task (set on POST
   * /api/checklists). Drives task-edit approval routing: a non-creator,
   * non-owner editing the task's details/steps files a pending edit routed to
   * this user (see {@link PendingTaskEdit}). Absent/null = system-created
   * (recurring / template / onboarding instances) — those route to the owner.
   * Existing pre-feature rows are null.
   */
  createdBy?: string | null
  /**
   * The period this task's work COVERS — "July 2026" — shown beside the title.
   * featreq-81429ad1.
   *
   * PURELY COSMETIC, in her words: "purely a label not to change anything we
   * have already done". It is never a filter, a billing month, a sort key or an
   * input to any total. Absent (null) on most tasks and on everything that
   * predates the feature.
   */
  periodLabel?: string | null
  /**
   * True when the covered dates were set BY HAND on this checklist's case
   * (featreq-6678d532). Automatic updates from the recipe then leave the label
   * alone. Absent everywhere else. Only PATCH /api/checklists/:id writes it.
   */
  periodLabelManual?: boolean
  items: ChecklistItem[]
  caseId?: string
  stageId?: string
  stageIndex?: number
  stageCount?: number
  /**
   * Optional service category (column) for the Active Checklists board —
   * references a {@link ServiceCategory} id. Inherited from the template when
   * generated/applied. Unset = "Uncategorized".
   */
  categoryId?: string | null
  /**
   * ISO timestamp set when an owner soft-deletes the checklist; the row is
   * moved to `AppData.recycledChecklists` and excluded from the active
   * `AppData.checklists` list. Cleared on restore, removed entirely when
   * the bin is emptied. Unset on every active checklist.
   */
  deletedAt?: string | null
  /**
   * Set when a NON-owner (staff bookkeeper) requests deletion of a checklist
   * they can edit. The checklist is NOT deleted — it stays active with a
   * "Deletion requested" badge until an owner approves (which soft-deletes it
   * to the recycle bin) or rejects (which clears these fields). Holds the
   * requesting user's id; null/unset when there's no pending request.
   * Persisted alongside `deletedAt` on both store backends.
   */
  deletionRequestedBy?: string | null
  /** ISO timestamp the deletion request was made. Cleared on approve/reject. */
  deletionRequestedAt?: string | null
  /**
   * CLIENT-ONLY: marks a synthesized "ghost" of a future recurring occurrence
   * that has NOT yet been materialized. Projected ghosts are derived purely in
   * the page layer (see {@link file://./projectRecurring.ts}) for the read-only
   * "Show upcoming" overlay on the Board and Gantt. They are NEVER persisted,
   * NEVER written into context `data`/`visibleChecklists`, and NEVER sent to the
   * server. Their `id` follows the stable convention
   * `projected:<templateId>:<dueDate>` (with `:<stageIndex>` appended when a
   * stage index other than 0 is relevant), so they can be deduped against real
   * instances and so any mutation handler can guard `if (checklist.projected)`.
   */
  projected?: boolean
  /**
   * Marks this checklist as a stage of a client's ONBOARDING case. When set,
   * advancing/completing this stage server-side advances the client's
   * `lifecycleStage` (stage 0 ⇒ 'proposal', 1 ⇒ 'onboarding', final stage
   * complete ⇒ 'active'). Inherited by every spawned next-stage checklist of
   * the case. Unset on every ordinary checklist — the stage-advance sync is a
   * no-op without it, so normal cases are unaffected.
   */
  onboardingForClientId?: string
  /**
   * Quiet skip: when this occurrence was stepped past, and by whom.
   *
   * Deliberately NOT a soft-delete. The row stays in the ACTIVE `checklists`
   * list so the materializer's identity tuple (templateId, dueDate, stageIndex)
   * still sees it — that is what stops this period respawning while the NEXT
   * period's different due date generates exactly as before. The view layer
   * (`App.tsx`'s `visibleChecklists`) drops it from the active surfaces, so it
   * can never reach an overdue bucket either. Only
   * `POST /api/checklists/:id/skip` writes these; the bulk save round-trips
   * them untouched. Unset on every task that has not been skipped.
   */
  skippedAt?: string | null
  /** User id of whoever skipped this occurrence. */
  skippedBy?: string | null
  /**
   * Push (featreq-68638ed2): the date this occurrence was ORIGINALLY due.
   *
   * Set ONCE, the first time the task is pushed; `dueDate` then carries the
   * date the work is now expected. This field is what recurring identity reads
   * (`checklistIdentityDueDate` in lib/checklist-identity.js) and what the
   * Postgres unique index covers, so a pushed occurrence still answers for its
   * own cycle: the cycle it left is not respawned, and the occurrence it was
   * pushed onto does not collide with it. Unset on every task never pushed —
   * identity falls back to `dueDate` for all of them.
   *
   * Only `POST /api/checklists/:id/push` writes it; the bulk save round-trips
   * it untouched.
   */
  cycleDueDate?: string | null
  /** ISO timestamp of the most recent push. */
  pushedAt?: string | null
  /** User id of whoever pushed it last. */
  pushedBy?: string | null
  /**
   * Split push (featreq-fbab3370): "pushing a checklist where every item is
   * completed pushes no items and moves all of them to Complete." A push on a
   * checklist with a genuine mix of done and open steps creates a NEW
   * checklist carrying the open work forward and leaves this one behind,
   * done-only. These two fields are the link between the two rows, set on
   * OPPOSITE rows by `POST /api/checklists/:id/push` — the bulk save
   * round-trips them untouched, the same as the push stamps above.
   */
  /** On the new row: the id of the done-only original it split off from. */
  pushedFromChecklistId?: string | null
  /** On the original: the id of the new row carrying its open work forward. */
  pushedToChecklistId?: string | null
  /**
   * Skip a step (featreq-7e1827e0): on a step that opened because the step before
   * it was SKIPPED, who skipped it and why - so this card can say "Step 1 skipped by
   * Lisa ..." without the owner-only skips list. Only POST /api/checklists/:id/skip
   * writes it; the bulk save keeps the stored copy. Unset everywhere else.
   */
  skipNotice?: SkipNotice | null
  /**
   * Skip a step (featreq-7e1827e0): on a SKIPPED row, true when its skip record says
   * it was a step skip (decided at skip time). Derived by the server on each
   * workspace load from the skips table - never stored on the row.
   */
  stepSkipped?: boolean
}

/**
 * One skip of one recurring occurrence — the audit trail behind the owner's
 * dashboard review section.
 *
 * Kept FOREVER, exactly like the completed-tasks history: reviewing stamps
 * `reviewedBy`/`reviewedAt` (which clears it off the dashboard) and deletes
 * nothing. `title` is a snapshot taken at skip time so the record survives the
 * task being renamed or deleted. Endpoint-managed (NOT part of the bulk
 * app-data write), stored in `checklist_skips` on pg / under auth-state on the
 * file backend.
 */
export type ChecklistSkip = {
  id: string
  checklistId: string
  templateId: string | null
  clientId: string | null
  /** The task's title at the moment it was skipped. */
  title: string
  skippedBy: string | null
  skippedByName: string | null
  /** ISO timestamp the skip was filed. */
  skippedAt: string | null
  /** One of the three categories — see `SkipReasonCategory`. */
  reasonCategory: string
  /** The required written explanation. */
  reasonNote: string
  /**
   * Which move this record is. A PUSH files the same row with the same required
   * reason and reaches the same review queue — the owner is reviewing "this
   * task moved and here is why" either way. Rows predating the feature read as
   * `'skip'` (the column's default).
   */
  kind: 'skip' | 'push'
  /** The date a push moved the task to. Null on a skip. */
  newDueDate?: string | null
  /**
   * Skip a step (featreq-7e1827e0): this skip skipped ONE step of a 'step' recipe
   * (the next step opened, or was meant to). Decided at skip time; false on every
   * whole-cycle skip, every push and every record from before.
   */
  stepSkip?: boolean
  reviewedBy: string | null
  reviewedAt: string | null
}

/**
 * A pending request from a NON-owner to delete a single checklist item /
 * sub-item / sub-sub-item. Owners delete immediately; staff file one of these
 * and nothing is removed until an owner approves. The item-level analog of the
 * whole-checklist deletion approval (`Checklist.deletionRequestedBy`).
 * Endpoint-managed (NOT part of the bulk app-data write) — stored in
 * `item_deletion_requests` on pg, under auth-state on the file backend.
 */
export type ItemDeletionRequest = {
  id: string
  clientId: string
  checklistId: string
  itemId: string
  /** Set when the target is a sub-item or sub-sub-item; null for a top item. */
  subItemId: string | null
  /** Set only when the target is a sub-sub-item; null otherwise. */
  subSubItemId: string | null
  /** Snapshot of the item's text at request time (the item may change later). */
  label: string
  requestedBy: string
  requestedByName: string | null
  /** ISO timestamp the request was filed. */
  requestedAt: string | null
  /**
   * 'series' = "This + all future": approving removes the step from the checklist,
   * its recurring checklist and the untouched upcoming copies. Absent or
   * 'checklist' = this checklist only (every request filed before the choice existed).
   */
  scope?: 'checklist' | 'series'
}

/** The kind of edit a {@link PendingTaskEdit} carries. */
export type PendingTaskEditScope = 'details' | 'item' | 'add_item'

/**
 * A pending edit to someone else's task, filed when a NON-creator (and
 * non-owner) edits a task's DETAILS (title/dueDate/assignee) or STEPS (edit an
 * item, add an item). Nothing on the task changes until the approver — the
 * task's creator, or the owner for system tasks — approves (applies) or rejects
 * (discards), with notifications. The edit analog of {@link ItemDeletionRequest};
 * endpoint-managed (NOT part of the bulk app-data write), stored in
 * `pending_task_edits` on pg / under auth-state on the file backend.
 */
export type PendingTaskEdit = {
  id: string
  clientId: string
  checklistId: string
  /** Set for 'item' edits (which step); null for 'details' and 'add_item'. */
  itemId: string | null
  scope: PendingTaskEditScope
  /** The field→newValue patch to apply on approve (+ any add_item title). */
  proposed: Record<string, unknown>
  /** Human-readable one-line summary shown in the approver queue. */
  summary: string
  requestedBy: string | null
  requestedByName: string | null
  /** The user who must approve/reject (creator, else owner). */
  approverId: string | null
  /** ISO timestamp the edit was filed. */
  requestedAt: string | null
}

/**
 * A service category = one column on the Active Checklists board (e.g.
 * "Monthly Bookkeeping", "Sales Tax", "Payroll"). Owner-managed; templates and
 * checklists reference it by id via `categoryId`. `sortOrder` drives left-to-
 * right column order. `groupName` (featreq-54bf39b6) puts the column under a
 * group header on the Board ("Year-End", "Core Accounting"...); null = no
 * group, shown under "Other" when any group exists.
 */
export type ServiceCategory = {
  id: string
  name: string
  sortOrder: number
  groupName: string | null
}

/**
 * Detail levels for the optional invoice time breakdown, in the order Brittany
 * described them: none, one line per person, per person per day, per person per
 * week, then one line per entry.
 */
export type TimeBreakdownMode = 'off' | 'person' | 'day' | 'week' | 'entry'

/** Kind of update tracked on the owner-only "Updates" page. */
export type FeatureRequestType = 'feature' | 'bug' | 'improvement'

/**
 * Lifecycle of an update: New → Planned → In Progress → Shipped → Done / Won't
 * do. 'shipped' means "pushed, awaiting the owner's approval" — it is still an
 * OPEN status (stays in the backlog / "Copy all" until approved). 'done' =
 * approved/closed.
 */
export type FeatureRequestStatus =
  | 'new'
  | 'planned'
  /**
   * Planned, but touches enough of the app that it must NOT be worked near
   * end of month (the firm's close period, when a deploy break hurts most).
   * The dev queue only picks these up mid-month.
   */
  | 'planned_not_eom'
  | 'in_progress'
  /**
   * Blocked on the owner: the developer needs an answer before building.
   * `clarificationQuestion` holds the question; the Updates page pins these in
   * a "Needs your answer" section, and answering returns the item to 'planned'.
   */
  | 'needs_input'
  /**
   * Britt's Brain: an idea from a "Just spitballing" session — organized
   * thinking, NOT filed work. Excluded from the backlog copy and the dev
   * queue; Alex promotes it to 'planned' when it's ready to build.
   */
  | 'brainstorm'
  | 'shipped'
  | 'done'
  | 'wont_do'

/** Priority level of an update — items group by level first, then drag rank. */
export type FeatureRequestPriority = 'urgent' | 'high' | 'medium' | 'low'

/**
 * One item in the owner-only "Updates" tracker (a pending feature/bug/
 * improvement). Endpoint-managed (NOT part of the bulk app-data save). Backed
 * by the `feature_requests` table — assistant-drafted "send to Alex" requests
 * surface here too (status read-mapped from legacy 'sent' to 'new').
 */
export type FeatureRequest = {
  id: string
  userId: string
  title: string
  description: string
  type: FeatureRequestType
  status: FeatureRequestStatus
  /** Priority level — items group by level first (Urgent → Low). */
  priority: FeatureRequestPriority
  /** Drag-to-rank order WITHIN a priority level; lower sits nearer the top. */
  priorityRank: number
  /** Optional owner notes, carried into the copy-for-Claude block. */
  devNotes?: string | null
  /**
   * Approval audit — the user id of the owner who approved (checked "Mark
   * approved", moving the item to 'done'), and when. Stamped by
   * `updateFeatureRequest` when status becomes 'done'; cleared if the item
   * later moves away from 'done'. Null on legacy done items that predate this.
   */
  approvedBy?: string | null
  approvedAt?: string | null
  /**
   * Rejection audit — when the owner clicks "Not approved" on a Shipped item,
   * the item goes back to 'in_progress' carrying this reason note plus the
   * reviewer id + timestamp (mirrors approvedBy/approvedAt). Shown as an amber
   * "Not approved — <date>: <reason>" line on the card so the developer sees
   * exactly what to fix. Stamped by `updateFeatureRequest` when a non-empty
   * `reviewNote` is set; CLEARED when the item is re-shipped ('shipped') or
   * approved ('done'). Null when there's no outstanding rejection.
   */
  reviewNote?: string | null
  reviewedBy?: string | null
  reviewedAt?: string | null
  /**
   * Clarification loop — the developer's blocking question (set when the item
   * moves to 'needs_input') and the owner's answer (kept after answering as
   * the record of what was decided; the item returns to 'planned').
   */
  clarificationQuestion?: string | null
  clarificationAnswer?: string | null
  /**
   * When the item last moved to 'shipped' (re-stamped on every re-ship).
   * Shown next to the title on the Updates page while the item is Shipped.
   */
  shippedAt?: string | null
  /**
   * "Walk me through it" — the plain-language explanation of what this change
   * did, generated on demand from the shipped notes and then kept, so the card
   * reads the same every time it is opened. Never cleared by a status change:
   * it describes what shipped, not where the item is in the queue.
   */
  walkthrough?: string | null
  walkthroughAt?: string | null
  createdAt: string
  updatedAt?: string | null
}

/**
 * One entry in a client's notes log — a timestamped, attributed, append-only
 * history. Owner and a client's assigned staff can view + add. Endpoint-managed
 * (NOT part of the bulk app-data save), so staff can write without the
 * owner-only bulk save.
 */
export type ClientNote = {
  id: string
  clientId: string
  authorId: string | null
  authorName: string | null
  body: string
  createdAt: string | null
  /** When its writer last changed the words (featreq-da3801ab); absent on a note never edited. */
  editedAt?: string
}

/**
 * One row in a client's statement dates box: an account name and the day of
 * the month its statement usually appears. Reference only — nothing else in
 * the app reads this. Endpoint-managed (NOT part of the bulk app-data save),
 * saved as the client's whole list at once.
 */
export type ClientStatementAccount = {
  id: string
  clientId: string
  name: string
  dayOfMonth: number
  sortOrder: number
}

/**
 * A note flagged against a recurring template BEFORE that template's next
 * checklist has materialized (featreq-b688e73c) — "new hire starting next
 * Payroll run", picked as a Task or a plain Note. `attachedChecklistId` is
 * null until the server's idempotent attach pass finds the next checklist
 * that template spawns; `attachedItemId` is set only for kind 'task' (the
 * derived item it inserted). Endpoint-managed (NOT part of the bulk app-data
 * save), like {@link ClientNote}.
 */
export type ClientPendingNote = {
  id: string
  clientId: string
  templateId: string
  kind: 'task' | 'note'
  body: string
  authorId: string | null
  authorName: string | null
  createdAt: string | null
  attachedChecklistId: string | null
  attachedItemId: string | null
  attachedAt: string | null
  /**
   * True on a note that repeats on every checklist of its template until it is
   * stopped (featreq-1f352c4f). Such a note is never attached itself; each
   * checklist it goes on gets its own copy (`repeatOf` names the repeating note).
   * Absent on a one-time note.
   */
  repeats?: boolean
  /** The checklist a repeating note was last put on, and that checklist's due date. */
  lastAttachedChecklistId?: string | null
  lastAttachedDueDate?: string | null
  /** On a copy a repeating note left on a checklist: the repeating note it came from. */
  repeatOf?: string
  /**
   * On a copy that someone took off its checklist ("Dismiss"): when. The row stays
   * as a hidden tombstone so the repeating note is not added to that checklist
   * again; the server never lists it, so a client normally never sees this set.
   */
  dismissedAt?: string
  /**
   * When its writer last changed the words (featreq-da3801ab), possible only while
   * the note waited for a checklist; absent on a note never edited.
   */
  editedAt?: string
}

/**
 * Owner-configurable defaults applied when creating a NEW client. Lets the
 * firm set its house rate / terms / invoice prefs once instead of retyping
 * them on every new client. Only affects the Add-client form's starting
 * values — existing clients are never changed.
 */
export type ClientDefaults = {
  billingMode?: BillingMode
  hourlyRate?: number
  monthlyRate?: number
  paymentTerms?: string
  footerNote?: string
  invoiceShowTimeBreakdown?: boolean
  invoiceHideInternalHours?: boolean
  invoiceGroupByCategory?: boolean
}

export type FirmSettings = {
  name: string
  tagline?: string
  logoUrl?: string
  brandColor?: string
  /** Defaults pre-filled on the Add-client form. */
  clientDefaults?: ClientDefaults
  /**
   * The proposal pricing catalog (owner-only; never on the public settings).
   * The server always answers with one — the seed when nothing is saved.
   */
  proposalPricing?: ProposalPricing
  /**
   * The owner's own follow-up questionnaire questions (featreq-fccf901f), frozen
   * onto each questionnaire when it is made. The server always answers with a
   * list (empty when none).
   */
  questionnaireCustomQuestions?: QuestionnaireCustomQuestion[]
  /**
   * Color used for text rendered on top of the brand color (sidebar, etc).
   * Defaults to white so any brand color picked still has legible text.
   */
  sidebarTextColor?: string
  /**
   * Color used specifically for the currently-active sidebar nav item.
   * Defaults to white so an unconfigured workspace looks identical to
   * the previous single-color behavior; pick a contrasting value to
   * make the current page stand out from the inactive items.
   */
  sidebarActiveTextColor?: string
  addressLine1?: string
  addressLine2?: string
  city?: string
  state?: string
  postalCode?: string
  phone?: string
  email?: string
  website?: string
  ein?: string
}

export type PublicFirmSettings = Pick<
  FirmSettings,
  | 'name'
  | 'tagline'
  | 'logoUrl'
  | 'brandColor'
  | 'sidebarTextColor'
  | 'sidebarActiveTextColor'
>

export const DEFAULT_FIRM_SETTINGS: FirmSettings = {
  name: 'PB&J Strategic Accounting',
  tagline: '',
  logoUrl: '',
  brandColor: '#e8f4fb',
  sidebarTextColor: '#13344a',
  sidebarActiveTextColor: '#ff43a4',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  postalCode: '',
  phone: '',
  email: '',
  website: '',
  ein: '',
  clientDefaults: {
    billingMode: 'hourly',
    hourlyRate: 125,
    monthlyRate: 0,
    paymentTerms: '',
    footerNote: '',
    invoiceShowTimeBreakdown: true,
    invoiceHideInternalHours: true,
    invoiceGroupByCategory: false,
  },
}

export type AppData = {
  employees: Employee[]
  /**
   * Soft-deleted (removed) team members. Owner-only — non-owners see an
   * empty array via server-side scoping. Used by analytics pages so a
   * "include former team members" toggle has real historical data to
   * surface; not used anywhere else.
   */
  inactiveEmployees: Employee[]
  clients: Client[]
  plans: SubscriptionPlan[]
  /** Reusable contacts shared across clients (owner-managed). */
  contacts: Contact[]
  timeEntries: TimeEntry[]
  checklistTemplates: ChecklistTemplate[]
  checklists: Checklist[]
  /**
   * Soft-deleted checklists awaiting restore or bin empty. Owner-only;
   * non-owners always see an empty array via server-side scoping.
   */
  recycledChecklists: Checklist[]
  timesheetLocks: TimesheetLock[]
  /** The weeks locked for payroll (derived, read only; see `PayrollWeekLock`). Absent on an older server. */
  payrollWeekLocks?: PayrollWeekLock[]
  /**
   * Weekly lock-for-review submissions. Owners see every user's
   * submissions; non-owners see only their own (server-scoped).
   */
  weeklySubmissions: WeeklySubmission[]
  /**
   * Owner-managed expense reimbursements that show up as invoice lines
   * on the client's monthly invoice (matched by date → billing month).
   */
  reimbursements: Reimbursement[]
  /**
   * Owner-managed recurring expense reimbursements (monthly / quarterly /
   * annual) that auto-populate the matching invoice without an entry per
   * period. Synthesized into lines by `getInvoice`.
   */
  recurringReimbursements: RecurringReimbursement[]
  firmSettings?: FirmSettings
}

export type TimerState = {
  employeeId: string
  clientId: string
  description: string
  startedAt: number
  /** Optional task this timed work is attached to. */
  taskId?: string | null
  /** Free-text task name when the client has no active checklist to pick. */
  taskLabel?: string
  /** Administrative / internal timing — no client or task. */
  isAdministrative?: boolean
  isEmployeeReview?: boolean
  /** Timing a one-off request outside the client's scoped work — see `TimeEntry.isAdhoc`. */
  isAdhoc?: boolean
  /**
   * Group timing: the member client ids this block will be split across for
   * billing later. When set, the timer is tracking against a group — on stop it
   * saves a single unsplit holding entry (no single client) the owner splits
   * afterward. Mutually exclusive with `clientId` / `isAdministrative`.
   */
  groupClientIds?: string[]
  /**
   * When set, this timer is RESUMING an existing pending entry: stopping it
   * appends a new session to that entry (keeping it pending) instead of
   * creating a brand-new entry.
   */
  resumeEntryId?: string
}

/**
 * How a Stop & log ended.
 *  - `logged`: saved; the timer is cleared.
 *  - `already_logged`: this very timer was found saved already (another tab or
 *    window logged it), so nothing was saved again and the timer is cleared;
 *    `entry` is what the first save made, when known.
 *  - `not_saved`: nothing was saved and the timer is STILL RUNNING (the session
 *    had ended and the app is back at sign-in, or this is a preview). Nothing
 *    the person typed may be wiped.
 */
export type TimerStopResult =
  | { outcome: 'logged' }
  | { outcome: 'already_logged'; entry?: TimeEntry }
  | { outcome: 'not_saved' }

export type InvoiceLine = {
  advanceOffer?: import('../../lib/invoice-advance-offer.js').AdvanceOffer
  creditStatement?: import('../../lib/invoice-credit-statement.js').CreditStatement
  /**
   * What produced this line. The shared builder has always set it; it is
   * declared here so a consumer can tell an `adhoc` line from a scoped one
   * without matching on label text, which is how the per-client preview used to
   * do it and why a renamed line silently changed that page's behavior.
   */
  kind?: string
  label: string
  detail: string
  amount: number
  /** An `hourly` line's billed hours. Carried so the print sheet can leave a
   *  zero-hours row off exactly as the PDF does (`isEmptyHoursLine`). */
  hours?: number
  /** See {@link PersistedInvoiceLine.sourceClientId}. Absent = the invoice's
   *  own client, which is every line the live per-client calculation builds. */
  sourceClientId?: string | null
}

/**
 * Per-client out-of-pocket expense the firm fronts and bills back to the
 * client on their next invoice. Each `Reimbursement` shows up as a line on
 * the invoice for the month its `date` falls in (and contributes to the
 * total). Owner-managed; bookkeepers can see them but not edit.
 *
 * This is the **one-off** flavor — for things-that-recur use
 * `RecurringReimbursement`, which auto-populates the line on every matching
 * monthly invoice.
 */
export type Reimbursement = {
  id: string
  clientId: string
  /** YYYY-MM-DD — drives which monthly invoice the line appears on. */
  date: string
  description: string
  /** Dollars, positive. The invoice line shows this verbatim. */
  amount: number
}

export type RecurringReimbursementFrequency = 'monthly' | 'quarterly' | 'annually'

/** The invoice section a recurring line prints under. */
export type RecurringReimbursementCategory = 'expense' | 'software'

/**
 * Per-client recurring expense (e.g. a monthly software subscription the
 * firm fronts, an annual filing fee). Doesn't store generated rows —
 * `getInvoice` computes whether it applies to each billing period based
 * on `startDate` + `frequency` and synthesizes a line on the fly.
 * Owner-managed; bookkeepers see-only same as one-off reimbursements.
 */
export type RecurringReimbursement = {
  id: string
  clientId: string
  description: string
  /** Dollars, positive. */
  amount: number
  frequency: RecurringReimbursementFrequency
  /**
   * YYYY-MM-DD — the first billing period this hits is the month of
   * `startDate`. Quarterly recurs every 3 months from that anchor,
   * annually recurs in the same month each year.
   */
  startDate: string
  /**
   * Which invoice section the line prints under: 'expense' (Client Reimbursed
   * Expenses, the default) or 'software' (the Software section).
   */
  category?: RecurringReimbursementCategory
  /* -- Covered-date window (opt-in) ---------------------------------------- */
  /**
   * This expense's invoice wording names the period it covers, so the wording
   * is written once with placeholders and the dates are filled in per cycle.
   * Off leaves the line exactly as it was before the feature existed.
   */
  coverageEnabled?: boolean
  /** Her saved wording. Placeholders: `{range}`, `{start}`, `{end}`, `{description}`. */
  coverageTemplate?: string
  /** YYYY-MM-DD — the FIRST window's start, typed by hand once at setup. */
  coverageStart?: string | null
  /**
   * YYYY-MM-DD — the first window's end. Its day-of-month anchors the cycle
   * (the 13th, in the QuickBooks case), and each advance restores that day
   * after a short month has clamped it.
   */
  coverageEnd?: string | null
  /** Paused expenses bill nothing, and ask before billing again on resume. */
  coveragePaused?: boolean
  /** Set when a paused expense is switched back on; forces one confirmation. */
  coverageResumePending?: boolean
  /**
   * Billing period -> the window that period was billed for. Written by
   * invoice generation and by the confirm control, never by the setup form.
   * This is what makes regenerating a month reuse its window rather than
   * stepping the cycle a second time.
   */
  coverageHistory?: Record<
    string,
    {
      start: string
      end: string
      needsConfirmation?: boolean
      reason?: 'gap' | 'resumed' | 'backfill' | null
    }
  >
  /**
   * The day of the month the cycle turns on. Stored rather than re-derived from
   * `coverageEnd`, so a window confirmed onto a different day does not snap back
   * and quietly bill a short period at the full rate.
   */
  coverageAnchorDay?: number | null
}

export type Invoice = {
  client: Client
  plan: SubscriptionPlan | null
  billableMinutes: number
  entryCount: number
  period: string
  periodLabel: string
  lines: InvoiceLine[]
  total: number
}

export type EmployeeReportRow = {
  employeeId: string
  minutes: number
  billableMinutes: number
  internalMinutes: number
  entryCount: number
  clientCount: number
  /**
   * This person's row minutes, kept so hours and money are built from the
   * SAME figure — the sum of the rows' two-decimal hours. Collapsing them to
   * a total and rounding that is the featreq-7c8f64d7 defect.
   */
  trackedRowMinutes: number[]
  billableRowMinutes: number[]
  /** Sum of the tracked rows' two-decimal hours — what the report prints. */
  hours: number
  /** Sum of the billable rows' two-decimal hours. */
  billableHours: number
  /** Billable $ = `billableHours` x the bill rate, settled to the cent. */
  billableAmount: number
}

export type ClientReportRow = {
  clientId: string
  minutes: number
  billableMinutes: number
  internalMinutes: number
  entryCount: number
  employeeCount: number
  invoiceTotal: number
}

export type TaskReportRow = {
  /**
   * Unique per row: `task:<checklist id>`, `label:<typed task, lowercased>` or
   * `__unassigned__` (see `groupHoursByTask` in `./hoursByTask`).
   */
  key: string
  /** Linked checklist id, or `null` for a typed task or no task ("Unassigned"). */
  taskId: string | null
  taskTitle: string
  minutes: number
  entryCount: number
}

export type DataSyncState = 'loading' | 'saving' | 'synced' | 'offline' | 'error'
export type AuthState = 'loading' | 'ready'

export type SessionUser = {
  id: string
  name: string
  email: string
  role: Role
  staffRole: string
  /** TOTP two-factor enrollment flag — present when the server includes it. */
  totpEnabled?: boolean
}

export type TeamMember = {
  id: string
  name: string
  email: string
  role: Role
  staffRole: string
  /**
   * @deprecated Email-gated auth removed surfacing of the legacy magic link.
   * Field stays optional for transition reads only — UI should not rely on it.
   */
  magicUrl?: string | null
  tokenRevokedAt: string | null
  lastActiveAt: string | null
  createdAt: string | null
  /** TOTP two-factor enrollment flag. */
  totpEnabled?: boolean
  /**
   * Optional cost/pay rate ($/hour) — owner-only, informational, powers the
   * assistant's margin analytics. Never affects invoices. Null = not set.
   */
  costRate?: number | null
  /**
   * Optional BILL rate ($/hour) charged to clients for this person's time.
   * Unlike costRate this DOES feed invoices (hourly clients are billed off
   * each employee's bill rate). Null = not set. Owner-only to edit.
   */
  billRate?: number | null
}

export type TotpStatus = {
  enabled: boolean
  remainingBackupCodes: number
  requiredForRole: boolean
}

export type TotpSetupInit = {
  secret: string
  otpauthUri: string
  /** Data-URL PNG of the otpauth QR — rendered into an `<img>` (no HTML sink). */
  qrDataUrl: string
  /** @deprecated Raw SVG markup. Kept optional for transition; prefer `qrDataUrl`. */
  qrSvg?: string
}

export type TeamSession = {
  id: string
  userId: string
  createdAt: string | null
  lastSeenAt: string | null
  userAgent: string | null
  ipAddress: string | null
}

export type ActivityEntry = {
  id: string
  userId: string
  action: string
  target: string
  timestamp: string
}

export type NotificationEvent =
  | 'task_assigned'
  | 'case_advanced'
  | 'case_completed'
  | 'invoice_ready'
  | 'time_entry_manual'
  /** An owner sent a submitted time entry back for changes. */
  | 'time_entry_rejected'
  /** An owner removed an entry of yours from payroll on Payroll review (with Undo). */
  | 'time_entry_denied'
  /** An owner put back an entry of yours she had removed from payroll. */
  | 'time_entry_restored'
  /** An owner approved your week for payroll (it is locked), or reopened it with a reason. */
  | 'payroll_week_approved'
  | 'payroll_week_reopened'
  | 'waiting_cleared'
  | 'waiting_on_requested'
  | 'waiting_on_done'
  /** The person being waited on asked a question instead of finishing. */
  | 'waiting_on_question'
  | 'waiting_on_cancelled'
  | 'checklist_deletion_requested'
  | 'checklist_item_deletion_requested'
  | 'task_edit_requested'
  | 'task_edit_approved'
  | 'task_edit_rejected'
  /** A new item was logged in the owner-only Updates tracker. */
  | 'update_created'
  /** An Updates item moved between statuses (shipped, back to planned, …). */
  | 'update_status_changed'

/**
 * A flattened "someone is waiting on you" row (from GET /api/waiting-on-me).
 * The minimal step context a blocker needs to see what they're holding up.
 */
export type WaitingOnMeItem = {
  checklistId: string
  checklistTitle: string
  clientId: string
  clientName: string
  itemLabel: string
  subLabel?: string
  waitingOnId: string
  note?: string
  requestedById: string
  requestedByName: string
  createdAt: string
}

export type NotificationEntry = {
  id: string
  userId: string
  event: NotificationEvent | string
  message: string
  link: string | null
  payload: Record<string, unknown>
  readAt: string | null
  createdAt: string
}

export class ApiError extends Error {
  status: number

  /**
   * The endpoint's machine-readable `error` code, when it sent one.
   *
   * The status alone stopped being enough at the point where one route answered
   * 409 for two different facts — a refused retainer credit and an edit aimed at
   * a paid invoice. The caller has to do different things about those, and
   * matching on the human sentence to tell them apart would break the first time
   * the sentence was reworded.
   */
  code?: string

  /** The send guard's 409 `reason` ('unpaid' | 'not_applied') when `code` is `prepayment_unpaid`. */
  reason?: string

  /**
   * A manual send's 409 `recipients_changed` (featreq-34627da1) carries the addresses on
   * file as they are NOW, so the page can reopen the recipient picker on them.
   */
  recipients?: Array<{ email: string; source: string }>

  /** Every reason a save was refused, when the endpoint lists them (firm settings' follow-up questions). */
  problems?: string[]

  /** The entry a refused repeat of a timer already made (409 `timer_already_logged`). */
  timeEntry?: TimeEntry

  constructor(status: number, message: string, code?: string, reason?: string) {
    super(message)
    this.status = status
    this.code = code
    this.reason = reason
  }
}

/**
 * One credit on account (featreq-110efd15, stage 1a): money a client has paid
 * ahead or paid twice, held for a future invoice. `draws` are what non-void
 * invoices have drawn from it and `remaining` is the amount less those draws.
 * A void credit stays in the ledger with `voidedAt` set and nothing remaining.
 */
export type AccountCreditSourceKind = 'manual' | 'overpayment' | 'prepayment' | 'advance_payment'

export type AccountCredit = {
  id: string
  clientId: string
  amount: number
  sourceKind: AccountCreditSourceKind
  /** What makes the credit unique: a UUID for a manual one, a payment or invoice month otherwise. */
  sourceRef: string
  /** The month (YYYY-MM) the credit is meant for, when she said. */
  forPeriod: string | null
  note: string
  createdBy: string | null
  createdAt: string
  voidedAt: string | null
  voidedBy: string | null
  draws: AccountCreditDraw[]
  remaining: number
  /**
   * Present on a double-payment credit whose payment was refunded or disputed in
   * Stripe (the webhook's notice, newest wins). `amount` is dollars, null when
   * Stripe did not say. It changes nothing by itself: the owner voids the credit.
   */
  reversal?: AccountCreditReversal
  /**
   * True on a prepayment credit: derived from a paid invoice's prepayment lines
   * (billing period), never stored, so it has no Void (void the invoice instead).
   */
  derived?: boolean
}

export type AccountCreditReversal = {
  kind: 'refund' | 'dispute' | 'dispute-closed'
  at: string | null
  amount: number | null
  /** Stripe's reason in its words (a dispute's reason, a refund's), possibly empty. */
  reason: string
  /** A refund of less than the charge; `chargeAmount` is the whole charge in dollars. */
  partial?: true
  chargeAmount?: number | null
  /**
   * A payment that paid an invoice AND this advance (one link, one payment):
   * `amount` is this credit's share of the refund, `refundedAmount` the whole
   * refund and `chargeAmount` the whole payment.
   */
  combined?: boolean
  refundedAmount?: number | null
  /** A closed dispute's result from Stripe (won, lost, ...). */
  status?: string
  /**
   * True while the notices hold the credit (any refund, or a dispute not closed as
   * won / warning_closed): automatic draw at generation skips it. Manual Apply is
   * still allowed.
   */
  holds: boolean
}

/** One invoice's draw on a credit: which invoice (and month), and how much. */
export type AccountCreditDraw = {
  invoiceId: string
  invoiceNumber: string | null
  period: string | null
  amount: number
}

/**
 * A client's Stripe autopay enrollment, as the OWNER's panel reads it
 * (featreq-bef42b72). Words and a last four only - the server never sends the
 * setup token, the payment method id or the mandate.
 */
export type AutopayStatus =
  | 'off'
  | 'invited'
  | 'pending_verification'
  | 'enrolled'
  | 'withdrawn'
  | 'revoked'

export type AutopaySummary = {
  clientId: string | null
  status: AutopayStatus
  /** Stripe's payment method type: 'us_bank_account' or 'card'. */
  methodType: string | null
  last4: string | null
  /** The bank's name, or the card brand. */
  bankOrBrand: string | null
  invitedAt: string | null
  consentedAt: string | null
  withdrawnAt: string | null
}

/**
 * The latest automatic-payment attempt on one invoice (featreq-bef42b72), as the
 * month run's badge reads it. `claimed` is the moment before Stripe is asked,
 * `processing` a bank debit in flight.
 */
export type AutopayAttemptSummary = {
  invoiceId: string
  attemptNo: number
  status: 'claimed' | 'processing' | 'succeeded' | 'failed'
  errorCode: string | null
  error: string | null
  updatedAt: string | null
}

/* -------------------------------------------------------------------------- */
/* Letters (featreq-5e195707)                                                 */
/* -------------------------------------------------------------------------- */

/** One `{{placeholder}}` the app fills in (the list lives in lib/letter-template.js). */
export type LetterPlaceholderInfo = {
  key: string
  label: string
  description: string
  /** A blank value stops the letter going to that client. */
  required: boolean
  /** 'both' = Letters and engagement letters; 'engagement' = engagement letters only. */
  scope?: 'both' | 'engagement'
}

/** One saved letter as the Letters page lists it. */
export type LetterSummary = {
  id: string
  name: string
  subject: string
  updatedAt: string | null
  /** Rows in the send log naming this letter (failed ones included): above 0, it cannot be deleted. */
  sendCount: number
}

/** The saved letters and what the page needs around them. */
export type LetterListState = {
  letters: LetterSummary[]
  placeholders: LetterPlaceholderInfo[]
  sender: { from: string; replyTo: string }
  teamAddresses: string[]
}

/** One saved engagement letter and what the page needs around it. */
export type LetterTemplateState = {
  template: {
    id: string
    name: string
    subject: string
    emailBody: string
    letterBody: string
    updatedAt: string | null
    updatedBy: string | null
    updatedByName: string | null
  }
  /** Snapshot key of the three boxes: Send refuses when it no longer matches the stored letter. */
  hash: string
  placeholders: LetterPlaceholderInfo[]
  warnings: { unknown: string[]; retired: string[] }
  /** Who letters come from and who replies reach. */
  sender: { from: string; replyTo: string }
  /**
   * Lower-case addresses of the app's user accounts, the reply-to mailbox left out: Send never
   * mails them, so the client list does not show them either.
   */
  teamAddresses: string[]
}

/** What one client would receive, built by the server with the same code as Send. */
export type LetterPreview = {
  subject: string
  html: string
  text: string
  to: string[]
  recipientDetails: Array<{ email: string; source: string }>
  recipientNote: string | null
  pdfAvailable: boolean
  pdfFilename: string
  /** Required placeholders with no value for this client (Send would skip them). */
  missing: string[]
  /** The sentence that says why, and what to do (an hourly client has no single fee), or null. */
  missingNote: string | null
  unknown: string[]
  /** Placeholders the app no longer fills in (Send refuses a letter that still names one). */
  retired: string[]
  flags: {
    neverEmailed: boolean
    billedOutside: boolean
    inactive: boolean
    /** The billing master's name when this client is billed through one. */
    billingMasterSub: string | null
  }
  /** The sentence that would stop Send for this client, or null. */
  refusal: string | null
  /** Set when this client's billing master is ticked in the same batch: Send skips it with this sentence. */
  batchNote?: string | null
}

/** One row of the send log. */
export type LetterSendRecord = {
  id: string
  letterId: string
  clientId: string
  templateHash: string
  firmDay: string
  attempt: number
  status: 'sending' | 'sent' | 'failed'
  recipients: string[]
  subject: string
  providerId: string | null
  error: string | null
  delivery: string | null
  createdBy: string | null
  createdAt: string | null
  completedAt: string | null
}

/** What happened to one client in a Send. */
export type LetterSendResult = {
  clientId: string
  clientName: string | null
  status: 'sent' | 'skipped' | 'failed'
  /** Why it was not sent / failed; `already_sent` and `unfinished` are the ones "Send again anyway" answers. */
  code?:
    | 'not_found'
    | 'no_addressee'
    | 'no_recipients'
    | 'team_address'
    | 'missing_placeholder'
    | 'pdf_failed'
    | 'already_sent'
    | 'unfinished'
    | 'master_in_batch'
    | 'sending_now'
    | 'letter_deleted'
    | 'provider'
    | 'unexpected'
    // featreq-34627da1: her recipient choice could not be used.
    | 'bad_recipients'
    | 'recipients_changed'
  message?: string
  /** `master_in_batch`: the billing master whose letter covers this client. */
  masterId?: string
  masterName?: string
  to?: string[]
  sendId?: string
  /** The amendment this send was recorded as on the client's engagements (stage 4); null when recording failed. */
  engagementId?: string | null
}

export type LetterSendResponse = {
  results: LetterSendResult[]
  sent: number
  failed: number
  skipped: number
}

/* -------------------------------------------------------------------------- */
/* Engagements (docs/plans/engagements-2026-10.md, stage 2)                    */
/* -------------------------------------------------------------------------- */

export type EngagementKind = 'original' | 'amendment' | 'superseding'
export type EngagementStatus = 'draft' | 'sent' | 'signed' | 'superseded' | 'void'

/** When a library section goes into an assembled letter. */
export type EngagementSectionTrigger = {
  always?: boolean
  groups?: string[]
  serviceIds?: string[]
}

/** One section of the owner's engagement section library (Settings). */
export type EngagementSection = {
  id: string
  key: string
  title: string
  body: string
  trigger: EngagementSectionTrigger
  sortOrder: number
  active: boolean
  /** 'email' for the cover-email section, 'letter' for the rest (derived from the key). */
  role: 'email' | 'letter'
  createdAt: string | null
  updatedAt: string | null
}

/** Who the letter is to. */
export type EngagementParty = {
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
}

/** One priced line copied from the proposal when the engagement was drafted. */
export type EngagementFigureLine = {
  serviceId: string | null
  group: string | null
  name: string
  amount: number
  cadence: string | null
  role: string | null
  hours: number | null
  formula?: string
  count?: number | null
  /** 'retired', 'needs-count'...: a flagged line bills nothing (and adds no software at signing). */
  flag?: string | null
}

/** The proposal's figures, frozen on the engagement. Older rows may lack keys. */
export type EngagementFigures = {
  totals?: {
    monthly?: number
    annual?: number
    oneTime?: number
    cleanup?: number
    software?: number
    hoursByRole?: { bookkeeper?: number; accountant?: number; controller?: number } | null
  } | null
  lines?: EngagementFigureLine[] | null
  hoursByRole?: { bookkeeper?: number; accountant?: number; controller?: number } | null
  paymentTerms?: string
  inputs?: Record<string, number> | null
}

/** One entry of an engagement's email log: a send, or a delivery event about one. */
export type EngagementEmailLogEntry =
  | {
      kind: 'send'
      at: string
      providerId: string | null
      to: string[]
      ok: boolean
      subject?: string
      error: string | null
      /** The hash of the letter this send carried (null on sends logged before stage 3). */
      hash?: string | null
    }
  | {
      kind: 'delivery'
      at: string
      providerId: string | null
      to: string[]
      event: string
      detail?: string | null
    }
  /** A Send claimed the letter (the "sending" mark); a send entry after it ends the claim. */
  | { kind: 'sending'; at: string }
  /** The letter went out for e-signature through SignWell (featreq-56d39567). */
  | {
      kind: 'esign'
      at: string
      to: string[]
      signatureRequestId: string | null
      testMode?: boolean
      ok?: boolean
      subject?: string
      /** The hash of the letter this send carried, like a send's. */
      hash?: string | null
    }

export type Engagement = {
  id: string
  kind: EngagementKind
  status: EngagementStatus
  proposalId: string | null
  clientId: string | null
  letterId: string | null
  /** The Letters send-log row an amendment was recorded from (stage 4); null otherwise. Older reads may lack it. */
  letterSendId?: string | null
  supersedesId: string | null
  party: EngagementParty
  /** The list endpoint leaves the three bodies and the log out. */
  subject: string
  emailBody?: string
  letterBody?: string
  sectionKeys: string[]
  figures: EngagementFigures
  retainerAmount: number | null
  packageId: string | null
  planIds: string[]
  /** What signing does to an existing monthly client's fee (stage 3). Older reads may lack it: 'replace'. */
  feeMode?: EngagementFeeMode
  templateHash: string
  emailLog?: EngagementEmailLogEntry[]
  sentAt: string | null
  signedAt: string | null
  signedBy: string | null
  signedNote: string | null
  voidedAt: string | null
  createdBy: string | null
  createdAt: string | null
  updatedAt: string | null
}

/**
 * What marking an engagement signed did (engagements stage 3): the signed engagement,
 * the client it created or used, the plan checklists copied, the retainer drafted
 * (id and month, or null), the monthly fee set on an existing client (null when
 * unchanged), the plans and software added, and what was skipped and why.
 */
export type EngagementSignResult = {
  engagement: Engagement
  clientId: string
  createdClient: boolean
  /** Other open parts of a split proposal that signing tied to the client it made (featreq-23b26bb1). */
  linkedPartIds?: string[]
  clonedTemplateIds: string[]
  /** Checklists the client already had that signing tied to the package / plans instead of copying. */
  linkedTemplateIds?: string[]
  /** Blueprints left for the owner to choose (more than one existing match, or one on a differing schedule). */
  ambiguousTemplateIds?: string[]
  /** The part of `ambiguousTemplateIds` whose one match runs on a schedule the plan does not give. */
  scheduleDiffersTemplateIds?: string[]
  retainerInvoiceId: string | null
  retainerPeriod: string | null
  monthlyRate: number | null
  addedPlanIds: string[]
  /** A superseding letter (stage 4): the plans its signing took off the client. */
  removedPlanIds?: string[]
  /** A superseding letter (stage 4): the engagement its signing marked Superseded, or null. */
  supersededId?: string | null
  /** A superseding letter: the open amendments it replaced too (marked Superseded; each can be restored). */
  supersededAmendmentIds?: string[]
  softwareAdded: string[]
  /**
   * A prospect's signing (featreq-b2142264): the new client's onboarding case, opened at
   * the Onboarding stage, and that stage's live checklist (the summary links it). Null
   * when signing created no client or the case could not be opened (a skipped line says).
   */
  onboardingCaseId?: string | null
  onboardingChecklistId?: string | null
  skipped: { what: string; why: string }[]
}

/** One engagement as the editor reads it (GET / PATCH / reassemble answer). */
export type EngagementView = {
  engagement: Engagement
  placeholders: LetterPlaceholderInfo[]
  warnings: { unknown: string[]; retired: string[] }
  /** Opaque snapshot key: Send refuses (409 engagement_changed) when it no longer matches. */
  hash: string
  sender: { from: string; replyTo: string }
  /**
   * A sent letter edited since it last went out: Mark as signed is refused (409
   * engagement_refused, reason changed_since_sent) unless she chooses "Mark signed anyway".
   */
  changedSinceSent?: boolean
}

/** Signing for an existing monthly client: 'replace' its fee with the letter's, 'add' the letter's to it, or 'keep' it. */
export type EngagementFeeMode = 'replace' | 'add' | 'keep'

/** What the editor may change on a draft or sent engagement. */
export type EngagementPatch = {
  subject?: string
  emailBody?: string
  letterBody?: string
  retainerAmount?: number | null
  packageId?: string | null
  planIds?: string[]
  feeMode?: EngagementFeeMode
  party?: Partial<EngagementParty>
  /** The `updatedAt` the page loaded: a letter saved since then is refused (409 engagement_changed). */
  expectedUpdatedAt?: string | null
}

/** What the party would receive, built by the server with the same code as Send. */
export type EngagementPreview = {
  subject: string
  html: string
  text: string
  to: string[]
  /**
   * The addresses on file the recipient picker lists (the party's, then the linked
   * client's; never a team member's), and the ones it ticks (the party's). featreq-34627da1.
   */
  details?: Array<{ email: string; source: string }>
  defaultTo?: string[]
  recipientNote: string | null
  missing: string[]
  missingNote: string | null
  unknown: string[]
  retired: string[]
  pdfAvailable: boolean
  pdfFilename: string
  /** The sentence that would stop Send now, or null. */
  refusal: string | null
}

/** Where an e-signature request stands (ours, mapped from SignWell's events; docs/signwell.md). */
export type SignatureRequestStatus =
  | 'draft'
  | 'sent'
  | 'viewed'
  | 'signed_partial'
  | 'completed'
  | 'declined'
  | 'expired'
  | 'canceled'
  /** The app withdrew it: the letter was voided, marked signed by hand or superseded while it was open. */
  | 'withdrawn'
  | 'bounced'
  | 'error'

/** The e-signature providers (lib/esign-provider.js). */
export type EsignProvider = 'esignatures' | 'signwell'

/** One engagement letter sent for e-signature. Never carries the signed PDF's bytes or a signing link. */
export type SignatureRequest = {
  id: string
  engagementId: string
  clientId: string | null
  /** Which provider holds it (a request from before eSignatures.io reads as SignWell). */
  provider?: EsignProvider
  status: SignatureRequestStatus
  recipients: Array<{ id: string; name: string; email: string; status?: string }>
  /**
   * Sent in the provider's test mode (SIGNWELL_TEST_MODE / ESIGNATURES_TEST_MODE not the literal `false` at
   * send time): not legally binding, and it signs only the Test client's letter.
   */
  testMode: boolean
  /** The kept signed PDF, once there is one (download it through the engagement's esign route). */
  signedDocumentId: string | null
  /** Signed, but the signed PDF is not kept yet (its download failed; eSignatures.io's is retried hourly for 3 days). */
  documentPending?: boolean
  sentAt: string | null
  completedAt: string | null
  /** Set while the work after a completed document is under way (or died half-done); null when finished. */
  finishingAt?: string | null
  lastEventAt: string | null
  /** A problem finishing the request (a signed PDF that could not be kept, a signing that was refused), in words. */
  lastError: string | null
  lastRemindedAt: string | null
  createdAt: string | null
  updatedAt: string | null
}

/** One line of a client's Signed documents list (featreq-d4548b2c): a letter signed through Send for signature, PDF kept. */
export type ClientSignedDocument = {
  requestId: string
  engagementId: string
  kind: EngagementKind
  engagementStatus: EngagementStatus | null
  subject: string
  fileName: string
  byteSize: number
  signedAt: string | null
  /** Who signed, by name (or address when no name is on file). */
  signers: string[]
  /** Signed in the provider's test mode: not legally binding. */
  testMode: boolean
}

/** Whether e-signature is set up on the server, through which provider a send goes, and whether it is in test mode. */
export type EsignStatus = { configured: boolean; provider?: EsignProvider | null; testMode: boolean }

/**
 * The honest preview at Send for signature (GET /api/engagements/:id/esign/preview): the exact Markdown an
 * eSignatures.io send posts, and that Markdown as HTML in the provider's plain style (escaped server-side;
 * shown in a sandboxed frame). `logo`: the firm logo goes with the contract.
 */
export type EsignLetterPreview = {
  markdown: string
  /** SHA-256 of `markdown`: posted back with the send, which refuses (409 letter_changed) if the letter moved. */
  markdownHash: string
  html: string
  logo: boolean
  missing: string[]
  unknown: string[]
  retired: string[]
}

/** The answer to a Send that was not refused: whether the provider took it. */
export type EngagementSendResult = {
  engagement: Engagement
  ok: boolean
  error: string | null
  /** The addresses it actually went to (featreq-34627da1). */
  to?: string[]
}
export interface FeatureRequestAttachment {
  id: string
  requestId: string
  filename: string
  contentType: string
  size: number
  createdAt: string
  uploadedBy: string
}
export type QboStatus = {
  configured: boolean
  connected: boolean
  environment: 'sandbox' | 'production'
  realmId: string | null
  companyName: string | null
  reconnectRequired: boolean
}
export type QboMapping = { employeeId: string; qboEmployeeId: string }
export type QboEmployees = {
  realmId: string
  employees: { id: string; name: string; active: boolean }[]
  people: { userId: string; name: string; active: boolean }[]
  mappings: QboMapping[]
}
export type QboCustomerMapping = { clientId: string; qboCustomerId: string }
export type QboCustomers = {
  realmId: string
  customers: { id: string; name: string; active: boolean }[]
  clients: { clientId: string; name: string; active: boolean }[]
  mappings: QboCustomerMapping[]
}
export type QboPreview = {
  periodStart: string
  periodEnd: string
  previewToken: string | null
  ready: boolean
  skipped: { employeeId: string; name: string; appHours: number; reason: string }[]
  issues: { code: string; message: string; employeeId?: string; date?: string; clientId?: string | null; clientName?: string }[]
  rows: {
    employeeId: string
    name: string
    qboEmployeeId: string | null
    clientId: string | null
    clientName: string
    qboCustomerId: string | null
    reason?: 'full_multi_client' | 'full_cross_period' | 'unassigned' | 'internal'
    date: string
    appHours: number
    minutes: number
    action: 'create' | 'update' | 'delete' | 'unchanged' | 'held'
  }[]
}
export type QboSendResult = { created: number; updated: number; deleted: number; unchanged: number }
