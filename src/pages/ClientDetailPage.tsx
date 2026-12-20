import {
  Archive,
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Pencil,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
  X,
} from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ClientEngagementsCard } from '../components/ClientEngagementsCard'
import { canLogEmployeeReview, isEmployeeReview } from '../../lib/employee-review-time.js'
import { ClientScopeHistory } from '../components/ClientScopeHistory'
import { guardScope } from '../lib/scopeNavigation'
import { ClientReviewRecord } from '../components/ClientReviewRecord'
import { ClientSignedDocuments } from '../components/ClientSignedDocuments'
import { useAppContext } from '../AppContext'
import { ChecklistCard, NewTaskForm } from './ChecklistsPage'
import { SectionScopeContext } from '../components/sectionScope'
import { AssignedTeamControl } from '../components/AssignedTeamControl'
import { LinkExistingChecklist } from '../components/LinkExistingChecklist'
import { AccountCreditPanel } from '../components/AccountCreditPanel'
import { ClientRateAgreementForm } from '../components/ClientRateAgreementForm'
import { AutopayPanel } from '../components/AutopayPanel'
import { invoiceEmailAddressee, resolveInvoiceRecipients } from '../../lib/invoice-recipients.js'
import { BilledOnCard } from '../components/BilledOnCard'
import { ChipMultiSelect } from '../components/ChipMultiSelect'
import { ClientTimeModal } from '../components/ClientTimeModal'
import { RecurringReimbursementsCard } from '../components/RecurringReimbursementsCard'
import { ReimbursementsCard } from '../components/ReimbursementsCard'
import './ClientProfileLayout.css'
import { projectUpcomingChecklists } from '../lib/projectRecurring'
import { cloneChecklistTemplate, planCadenceFor } from '../lib/cloneChecklistTemplate'
import {
  bundlingPlan,
  cadenceSchedule,
  effectivePlanCadence,
  planCadenceLabel,
  scheduleDiffers,
  type PlanCadence,
} from '../../lib/plan-cadence.js'
import { inactiveClientIdSet, isInactiveClient, markInactiveConfirm } from '../lib/clientLifecycle'
import {
  activeChecklistsForClient,
  CLIENT_SCOPE_REVIEW_ANCHOR,
  CLIENT_SECTION_ANCHORS,
  resolveClientSection,
  summarizeClientMonthTime,
  type ClientMonthTime,
  type ClientSection,
} from '../lib/clientSections'
import {
  CollapsibleSection,
  SaveBadge,
  SaveNumberField,
  SaveSelectField,
  SaveTextareaField,
  SaveTextField,
  SaveToggleField,
  SavingTextInput,
} from '../components/SectionKit'
import {
  type ClientRetainer,
  applyPackageRequest,
  fetchClientInvoiceCount,
  fetchRateVersions,
  issueRetainerInvoiceRequest,
  listClientRetainersRequest,
  listPackagesRequest,
  recordClientProfileActivity,
  setClientAssignedTeamRequest,
  setClientInvoiceNote,
  setClientHourlyRatePeriod,
  confirmPreviousHourly,
} from '../lib/api'
import {
  applyPackageConfirmText,
  chooseReasonText,
  chosenPackagesOf,
  defaultPackageTemplateIds,
  packagesForClient,
  setUpConfirmText,
  setUpResultText,
  type SetUpStep,
} from '../lib/packages'
import { ClientNotesPanel } from '../components/ClientNotesPanel'
import { useAttachedClientNotes } from '../hooks/useAttachedClientNotes'
import { useStartFirstNote } from '../hooks/useStartFirstNote'
import { pendingNoteCount as pendingNoteCountOf, useClientPendingNotes } from '../hooks/useClientPendingNotes'
import { ClientStatementsPanel } from '../components/ClientStatementsPanel'
import { useSaveFlash } from '../lib/useSaveFlash'
import {
  ApiError,
  MONTHLY_SERVICE_TIERS,
  type AppData,
  type BillingMode,
  type BillRateVersion,
  type Checklist,
  type ChecklistFrequency,
  type ChecklistTemplate,
  type Client,
  type Contact,
  type Employee,
  type Package,
  type SubscriptionPlan,
  type TimeBreakdownMode,
  type TimeEntry,
} from '../lib/types'
// The one place 'off' is decided, shared with the generator and the invoice
// preview so all three agree about what an unset client means.
import { normalizeTimeBreakdownMode } from '../../lib/invoice-lines.js'
import {
  BILLING_PERIOD_MAX_MONTHS,
  billingPeriodSentence,
  normalizeBillingPeriodMonths,
  normalizePeriodAnchorMonth,
  periodChangeWarning,
  validateBillingPeriod,
} from '../../lib/billing-period.js'
import { mailingAddressLines } from '../../lib/mailing-address.js'
// The one rule for whether Delete is offered; the server enforces the same one.
import { clientDeleteVerdict } from '../../lib/client-delete-rule.js'
import { dateOnlyInZone } from '../../lib/firm-time.js'
import { retainerPosition } from '../lib/retainerPosition'
// The one resolver for "what did this person's hour bill at back then" —
// shared with the invoice, so the block below can never quote a rate the
// invoice would not charge.
import { billRateAt } from '../../lib/rate-history.js'
import { estimatedMonthlyInvoice } from '../../lib/hourly-estimate.js'
import {
  addDays,
  clientName,
  currency,
  effectiveSessions,
  emailForClient,
  employeeName,
  formatAuditStamp,
  formatDecimalHours,
  formatHoursMinutes,
  getBillingPeriodLabel,
  getChecklistFrequencyLabel,
  INVOICE_NOTE_MAX_LENGTH,
  isDueThisMonth,
  isSafeImageSrc,
  localDateOnly,
  missingPlanTemplatesForClient,
  uniqueByTitle,
  MONTH_NAMES,
  normalizeBillingMonth,
  planSetUpSteps,
  planTemplates,
  sessionMinutes,
  shortDate,
  sortChecklists,
  stageNameFor,
  ensureTemplateStages,
} from '../lib/utils'
import { isChecklistComplete } from '../lib/completedTasks'
import { evaluateRecurringTemplate } from '../../lib/recurring-gate.js'
import { startFirstRecipeStep } from '../lib/recipeFirstStep'

/* -------------------------------------------------------------------------- */
/* Client notes section                                                       */
/* -------------------------------------------------------------------------- */

/**
 * The "Client notes" section, with the pending-notes count pill in its HEADER
 * (featreq-b688e73c). The pending notes are owned HERE, not by the notes box:
 * a CollapsibleSection unmounts its children when collapsed, so a count that
 * the box fetched and reported up would vanish exactly when the section is
 * folded away. The box is handed this state rather than fetching its own.
 */
export function ClientNotesSection({ clientId }: { clientId: string }) {
  const pendingNotesState = useClientPendingNotes(clientId)
  const waiting = pendingNoteCountOf(pendingNotesState.notes)
  return (
    <CollapsibleSection
      id="client-section-notes"
      kicker="Notes"
      title="Client notes"
      headerAction={
        waiting > 0 ? (
          <span className="pending-note-count-pill">{waiting} waiting for a checklist</span>
        ) : undefined
      }
    >
      <ClientNotesPanel clientId={clientId} pendingState={pendingNotesState} />
    </CollapsibleSection>
  )
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export function ClientDetailPage() {
  const { clientId } = useParams<{ clientId: string }>()
  return <ClientRecord key={clientId} clientId={clientId} />
}

function ClientRecord({ clientId }: { clientId?: string }) {
  const navigate = useNavigate()
  const { data, ownerMode, previewMode, sessionUser, updateClient, deleteClient, setClientLifecycle, dataRefreshCount } =
    useAppContext()
  const [assignedTeamError, setAssignedTeamError] = useState('')
  // Whether the shared "Track time" modal is open for this client.
  const [trackingTime, setTrackingTime] = useState(false)
  // True while a retire/reactivate round-trip is in flight.
  const [lifecycleBusy, setLifecycleBusy] = useState(false)

  const client = useMemo(
    () => data.clients.find((entry) => entry.id === clientId),
    [data.clients, clientId],
  )
  // The addresses the autopay invitation may go to, for its recipient picker
  // (featreq-34627da1): the invoice addressee's, exactly as the server resolves them.
  const autopayRecipients = useMemo(() => {
    const addressee = invoiceEmailAddressee(client, data.clients)
    return addressee.refusal
      ? []
      : resolveInvoiceRecipients({ client: addressee.addressee, contacts: data.contacts ?? [] }).details
  }, [client, data.clients, data.contacts])

  // Whether this client may be deleted (lib/client-delete-rule.js). Time is
  // known locally; invoices are not in the workspace payload, so they are asked
  // of the server - and only when there is no time, since time already decides.
  // Until that answer arrives the verdict is unknown and Delete is not offered.
  const hasTime = useMemo(
    () => (data.timeEntries ?? []).some((entry) => entry.clientId === clientId),
    [data.timeEntries, clientId],
  )
  // The answer carries the client it is about, so one fetched for the previous
  // client can never be read as this one's.
  const [invoiceAnswer, setInvoiceAnswer] = useState<{ id: string; count: number } | null>(null)
  const invoiceCount = invoiceAnswer && invoiceAnswer.id === clientId ? invoiceAnswer.count : null
  useEffect(() => {
    if (!ownerMode || !clientId || hasTime) return
    let cancelled = false
    fetchClientInvoiceCount(clientId)
      .then((count) => {
        if (!cancelled) setInvoiceAnswer({ id: clientId, count })
      })
      .catch(() => {
        // Unknown stays unknown: Delete stays hidden, and the server refuses
        // the delete on its own regardless.
      })
    return () => {
      cancelled = true
    }
  }, [ownerMode, clientId, hasTime])
  const deleteVerdict = hasTime
    ? clientDeleteVerdict({ timeEntryCount: 1 })
    : invoiceCount === null
      ? null
      : clientDeleteVerdict({ invoiceCount })

  // Activity-record debounce: only fire one event per ~60s of editing.
  const lastActivityRef = useRef<number>(0)

  // ---- Which tab is open --------------------------------------------------
  // DERIVED from the URL, not stored in state, so a deep link always wins.
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()

  const today = localDateOnly()
  // Both tab counts are computed from the SAME helper the tab body lists with,
  // so a label can never contradict what is under it.
  const openChecklistCount = useMemo(
    () => activeChecklistsForClient(data.checklists, client?.id ?? '', today).length,
    [data.checklists, client?.id, today],
  )
  const monthTime = useMemo(
    () => summarizeClientMonthTime(data.timeEntries, client?.id ?? '', today.slice(0, 7)),
    [data.timeEntries, client?.id, today],
  )

  // Billing is entirely owner-only panels, so staff never get the tab at all —
  // the same `ownerMode` guard that wraps those panels, applied to navigation.
  const tabs: Array<{ key: ClientSection; label: string; count?: number }> = [
    { key: 'overview', label: 'Overview' },
    ...(ownerMode ? [{ key: 'billing' as const, label: 'Billing' }] : []),
    ...(ownerMode && !previewMode ? [{ key: 'scope' as const, label: 'Scope' }] : []),
    { key: 'checklists', label: 'Checklists', count: openChecklistCount },
    { key: 'time', label: 'Time', count: monthTime.entryCount },
  ]

  const activeSection = resolveClientSection({
    tabParam: searchParams.get('tab'),
    hash: location.hash,
    available: tabs.map((tab) => tab.key),
  })
  const [scopeEditing, setScopeEditing] = useState(false)
  const [noteEditing, setNoteEditing] = useState(false)
  const keepScope = scopeEditing || noteEditing
  const showDocuments = activeSection === 'overview' && location.hash === '#client-section-documents'
  useEffect(() => {
    if (showDocuments) document.getElementById('client-section-documents')?.scrollIntoView?.({ block: 'start' })
    if (activeSection === 'scope' && location.hash === '#client-scope-comparison') {
      const h = document.getElementById('client-scope-comparison')
      h?.focus({ preventScroll: true })
      h?.scrollIntoView?.({ block: 'start' })
    }
  }, [showDocuments, activeSection, location.hash, clientId])
  useEffect(() => {
    if (!keepScope) return
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true }
    const leave = () => window.confirm('Leave this client and discard unsaved scope edits? A save in progress can still finish. Check saved versions before retrying.')
    // A BrowserRouter handles Back without unloading the page. Stop that
    // pop before the router sees it and return to its previous history index.
    const here = window.history.state?.idx
    function back(event: PopStateEvent) {
      if (window.location.pathname === location.pathname || leave()) return
      event.stopImmediatePropagation()
      if (Number.isInteger(here) && Number.isInteger(event.state?.idx) && here !== event.state.idx) {
        window.history.go(here - event.state.idx)
      } else {
        window.history.pushState({ idx: here }, '', location.pathname + location.search + location.hash)
      }
    }
    function protectDraft(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
      const link = event.target instanceof Element ? event.target.closest('a') : null
      if (!link?.href || link.target === '_blank' || new URL(link.href).pathname === location.pathname) return
      if (!leave()) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const release = guardScope({
      back, leave: target => new URL(target, window.location.href).pathname === location.pathname || leave(),
    })
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', protectDraft, true)
    return () => {
      release()
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', protectDraft, true)
    }
  }, [keepScope, location])
  const showHourlyRates = activeSection === 'billing' && location.hash === '#client-section-hourly-rates'
  useEffect(() => {
    if (showHourlyRates) document.getElementById('client-section-hourly-rates')?.focus()
  }, [showHourlyRates, clientId])

  // Always WRITE the param, even for Overview: the resolver reads the URL on
  // every render, so a tab click that left no trace would not survive one.
  const setSection = (next: ClientSection) => {
    const params = new URLSearchParams(searchParams)
    params.set('tab', next)
    setSearchParams(params, { replace: true })
  }

  // Staff can now reach this page (the route is no longer owner-only). Access is
  // data-level: a non-owner's scoped /api/app-data only contains their assigned
  // clients, so an unassigned id falls through to the "Client not found" state.
  if (!client) {
    return (
      <section className="panel">
        <div className="section-heading">
          <div>
            <p className="section-kicker">Client controls</p>
            <h2>Client not found</h2>
          </div>
        </div>
        <p>
          <Link className="back-link" to="/clients">
            <ArrowLeft size={14} /> Back to clients
          </Link>
        </p>
      </section>
    )
  }

  const commit = (patch: Partial<Client>) => {
    updateClient(client.id, patch)
    const now = Date.now()
    if (now - lastActivityRef.current > 60_000) {
      lastActivityRef.current = now
      void recordClientProfileActivity(client.id).catch(() => {
        // Activity logging is best-effort.
      })
    }
  }

  const handleDelete = () => {
    if (
      !window.confirm(
        `Delete ${client.name}? This permanently removes the client and its checklists, recurring checklists and reimbursements. This cannot be undone.`,
      )
    ) {
      return
    }
    deleteClient(client.id)
    navigate('/clients', { replace: true })
  }

  const retired = isInactiveClient(client)

  const handleLifecycle = async (stage: 'inactive' | 'active') => {
    if (stage === 'inactive' && !window.confirm(markInactiveConfirm(client.name))) return
    setLifecycleBusy(true)
    try {
      await setClientLifecycle(client.id, stage)
    } finally {
      setLifecycleBusy(false)
    }
  }

  const recentChecklists = sortChecklists(
    data.checklists.filter((checklist) => checklist.clientId === client.id),
  ).slice(0, 8)

  return (
    <SectionScopeContext.Provider value={`client:${client.id}:`}>
    <section className="client-detail">
      <div className="client-detail-header">
        <Link className="back-link" to="/clients">
          <ArrowLeft size={14} />
          Back to clients
        </Link>
        {/* A retired client's page stays fully readable — every tab, every
            entry, every invoice. The banner exists so nobody wonders why this
            client has vanished from their dropdowns, and it carries the one
            action that undoes it. */}
        {retired ? (
          <div className="client-inactive-banner" role="status">
            <span className="lifecycle-badge lifecycle-badge-inactive">Inactive</span>
            <span>
              This client is inactive. Their full history is here, but they are hidden from
              client lists and pickers, no new time or checklists are generated for them, and
              they are skipped by the monthly invoice run.
            </span>
            {ownerMode ? (
              <button
                type="button"
                className="secondary-action"
                disabled={lifecycleBusy}
                onClick={() => handleLifecycle('active')}
              >
                <RotateCcw size={14} /> {lifecycleBusy ? 'Saving…' : 'Reactivate'}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Overview / Billing / Checklists / Time. Navigation only: every panel
          below renders exactly as it did, it is just no longer stacked into one
          very long scroll. */}
      <div className="task-area-tabs" role="tablist" aria-label="Client sections">
        {tabs.map((tab) => {
          const isActive = tab.key === activeSection
          const classes = [
            'task-area-tab',
            isActive ? 'is-active' : '',
            tab.count === 0 ? 'is-empty' : '',
          ]
            .filter(Boolean)
            .join(' ')
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={classes}
              onClick={() => setSection(tab.key)}
            >
              {tab.label}
              {tab.count === undefined ? null : (
                <span className="task-area-tab-count">{tab.count}</span>
              )}
            </button>
          )
        })}
      </div>

      {activeSection === 'overview' ? (
      <div className="client-tab-panel" id={CLIENT_SECTION_ANCHORS.overview} role="tabpanel">
      {ownerMode ? (
        <CollapsibleSection
          id="client-section-profile"
          kicker="Client profile"
          title="Client name"
          lockable
          headerNote={deleteVerdict && !deleteVerdict.deletable ? (
            <p className="muted-text client-profile-lifecycle-note">
              {retired ? deleteVerdict.retiredReason : deleteVerdict.reason}
            </p>
          ) : null}
          headerAction={
            <div className="button-row">
              {/* Sits beside Delete on purpose: this is the answer for the
                  client who has left but whose books you still need. Retiring
                  keeps everything; deleting does not. */}
              {retired ? (
                <button
                  className="secondary-action"
                  disabled={lifecycleBusy}
                  onClick={() => handleLifecycle('active')}
                  type="button"
                >
                  <RotateCcw size={14} />
                  {lifecycleBusy ? 'Saving…' : 'Reactivate'}
                </button>
              ) : (
                <button
                  className="secondary-action"
                  disabled={lifecycleBusy}
                  onClick={() => handleLifecycle('inactive')}
                  title="Retire this client: hide them from lists and pickers, keeping all their history"
                  type="button"
                >
                  <Archive size={14} />
                  {lifecycleBusy ? 'Saving…' : 'Mark inactive'}
                </button>
              )}
              {deleteVerdict?.deletable ? (
                <button className="danger-action" onClick={handleDelete} type="button">
                  <Trash2 size={14} />
                  Delete client
                </button>
              ) : null}
            </div>
          }
        >
          <NameField client={client} onCommit={commit} />
        </CollapsibleSection>
      ) : (
        // Staff: read-only name. Renaming commits via the owner-only bulk PUT
        // /api/app-data, which would 403 for staff — so no editor, no delete.
        <CollapsibleSection id="client-section-profile" kicker="Client profile" title="Client name">
          <div className="field full-row">
            <span className="field-label-row">Client name</span>
            <h2 className="client-detail-title">{client.name}</h2>
          </div>
        </CollapsibleSection>
      )}

      {ownerMode ? (
        <CollapsibleSection id="client-section-contacts" kicker="Contact" title="Contacts & address" lockable>
          <ContactSectionBody client={client} contacts={data.contacts} onCommit={commit} />
        </CollapsibleSection>
      ) : (
        // Staff: display-only contacts & address (same bulk-save 403 reason).
        <CollapsibleSection id="client-section-contacts" kicker="Contact" title="Contacts & address">
          <ReadOnlyContactSectionBody client={client} contacts={data.contacts} />
        </CollapsibleSection>
      )}

      {ownerMode ? (
        <>
          <CollapsibleSection id="client-section-team" kicker="Visibility" title="Assigned team" lockable>
            <AssignedTeamField
              client={client}
              employees={data.employees}
              onLocalUpdate={(nextIds) =>
                updateClient(client.id, { assignedBookkeeperIds: nextIds })
              }
              onError={setAssignedTeamError}
            />
            {assignedTeamError ? <p className="auth-error">{assignedTeamError}</p> : null}
          </CollapsibleSection>

          <CollapsibleSection id="client-section-branding" kicker="Branding" title="Logo" lockable>
            <BrandingSectionBody client={client} onCommit={commit} />
          </CollapsibleSection>
        </>
      ) : null}

      <CollapsibleSection id="client-section-statements" kicker="Statements" title="Statement dates">
        <ClientStatementsPanel clientId={client.id} />
      </CollapsibleSection>

      {/* featreq-d4548b2c: the client's signed PDFs, found by going to the client.
          Owner only, like the letters they are (a letter carries the fees). */}
      {ownerMode ? (
        <CollapsibleSection id="client-section-documents" kicker="Documents" title="Signed documents" forceExpand={showDocuments}>
          <ClientSignedDocuments clientId={client.id} refreshKey={dataRefreshCount} />
        </CollapsibleSection>
      ) : null}

      <ClientNotesSection clientId={client.id} />
      </div>
      ) : null}

      {/* Owner-only in full: staff never get this tab, because every panel in
          it is one they could not see before either. */}
      {activeSection === 'billing' && ownerMode ? (
        <div className="client-tab-panel" id={CLIENT_SECTION_ANCHORS.billing} role="tabpanel">
          {/* The master's counterpart to the "Billed on" card below, and first
              for the same reason: nothing else in this tab matters while the
              combined invoice has nowhere to go — the server refuses the send
              outright until a receiving company is picked here. */}
          {client.isBillingMaster ? (
            <CollapsibleSection
              id="client-section-invoice-recipient"
              kicker="Billing"
              title="Combined invoice recipient"
              lockable
            >
              <MasterInvoiceRecipientBody
                client={client}
                clients={data.clients}
                onCommit={commit}
              />
            </CollapsibleSection>
          ) : null}

          {/* FIRST in the tab, and only for a company whose work is billed
              elsewhere: everything under it — rate, plans, reimbursements —
              feeds someone else's document, and reading those panels without
              knowing that is how "why has this client never been invoiced?"
              starts. */}
          {client.billToClientId ? (
            <CollapsibleSection
              id="client-section-billed-on"
              kicker="Billing"
              title="Billed on"
              lockable
            >
              {/* Keyed by client: navigating from one company to another is a
                  fresh card, never last company's invoices under this one's
                  heading while the new fetch is in the air. */}
              <BilledOnCard
                key={client.id}
                clientId={client.id}
                masterName={
                  data.clients.find((entry) => entry.id === client.billToClientId)?.name ?? null
                }
              />
            </CollapsibleSection>
          ) : null}

          <CollapsibleSection id="client-section-billing" kicker="Billing" title="Rate and services" lockable forceExpand={showHourlyRates}>
            <BillingSectionBody key={client.id} client={client} plans={data.plans} onCommit={commit} />
          </CollapsibleSection>

          {/* Subscription clients only (hourly and the old annual mode ignore it), and
              not a company billed on a master's invoice: it has none of its own. */}
          {client.billingMode === 'subscription' && !client.billToClientId && !client.isBillingMaster ? (
            <CollapsibleSection id="client-section-billing-period" kicker="Billing" title="Billing period" lockable>
              <BillingPeriodSectionBody client={client} onCommit={commit} />
            </CollapsibleSection>
          ) : null}

          <CollapsibleSection id="client-section-plan-checklists" kicker="Billing" title="Plan checklists" lockable>
            <PlanChecklistsBody key={client.id} client={client} data={data} />
          </CollapsibleSection>

          {/* A billing master collects nothing of its own — "no data entered or
              collected but shows data for the 4 combined". The server refuses
              reimbursement writes against one, so these two add-forms would be
              a pair of doors that only ever answer no. They are the surfaces
              the plan meant by "hide those surfaces in the UI for a master";
              each company's own page keeps both, unchanged. */}
          {client.isBillingMaster ? null : (
            <>
              <CollapsibleSection id="client-section-expenses" kicker="Expenses" title="Recurring reimbursements" lockable>
                <RecurringReimbursementsCard clientId={client.id} bare />
              </CollapsibleSection>

              <CollapsibleSection kicker="Expenses" title="Expenses & reimbursements" lockable>
                <ReimbursementsCard clientId={client.id} bare />
              </CollapsibleSection>
            </>
          )}

          <CollapsibleSection id="client-section-invoice" kicker="Invoice settings" title="Invoice customization" lockable>
            <InvoiceSettingsSectionBody client={client} onCommit={commit} />
            {/* A company billed on a master's combined invoice has no invoice
                of its own to charge, so autopay lives on the master. */}
            {client.billToClientId ? null : (
              <AutopayPanel
                key={client.id}
                clientId={client.id}
                clientName={client.name}
                // Who the invitation may go to: the invoice addressee's addresses
                // (a billing master's receiving company), as the server resolves them.
                recipients={autopayRecipients}
                neverEmailed={client.invoiceNoEmail === true}
              />
            )}
          </CollapsibleSection>

          {/* Its OWN card, deliberately apart from the opt-out switch in Invoice
              customization: that one stops the invoice being made at all, this
              one only stops it being emailed. */}
          <CollapsibleSection id="client-section-invoice-delivery" kicker="Invoice settings" title="Invoice delivery" lockable>
            <InvoiceDeliverySectionBody client={client} onCommit={commit} />
          </CollapsibleSection>

          {/* Engagements stage 4: this client's engagement letters (the original, its
              amendments - each Letters send is one - and any superseding letter), and
              "New amendment" from a saved letter. Owner only, like the whole tab. */}
          <CollapsibleSection id="client-section-engagements" kicker="Engagement" title="Engagements" lockable>
            <ClientEngagementsCard
              clientId={client.id}
              ownerMode={ownerMode}
              previewMode={previewMode}
              refreshKey={dataRefreshCount}
              client={client}
              plans={data.plans ?? []}
            />
          </CollapsibleSection>

          <CollapsibleSection
            id="client-section-retainer"
            kicker="Engagement"
            title="Retainer invoice"
            lockable
          >
            <RetainerSectionBody key={client.id} client={client} />
          </CollapsibleSection>

          {/* Money the client has paid ahead or paid twice, held for a future
              invoice. The owner draws it onto an invoice from the invoice's editor;
              the ledger shows what each credit was drawn on. A sub's lives on
              its master, so for a sub this is one line pointing there. */}
          <CollapsibleSection
            id="client-section-account-credit"
            kicker="Engagement"
            title="Credit on account"
            lockable
          >
            <AccountCreditPanel
              clientId={client.id}
              billedOnMaster={Boolean(client.billToClientId)}
              retired={isInactiveClient(client)}
              clientName={client.name}
              masterName={
                data.clients.find((entry) => entry.id === client.billToClientId)?.name ?? null
              }
            />
          </CollapsibleSection>
        </div>
      ) : null}

      {(activeSection === 'scope' || keepScope) && ownerMode && !previewMode ? (
        <div className="client-tab-panel" hidden={activeSection !== 'scope'} id={CLIENT_SECTION_ANCHORS.scope} role="tabpanel" aria-label="Scope">
          <ClientScopeHistory key={client.id} client={client} plans={data.plans ?? []} onEditing={setScopeEditing} />
          {!previewMode && canLogEmployeeReview(sessionUser, sessionUser?.id) ? (
            <p><Link to={`/client-recap?clientId=${encodeURIComponent(client.id)}#employee-work-review`}>View employee work review hours and cost</Link></p>
          ) : null}
          <ClientReviewRecord
            key={`review-${client.id}`}
            clientId={client.id}
            comparisonPending={scopeEditing}
            onEditing={setNoteEditing}
            focusHeading={location.hash === `#${CLIENT_SCOPE_REVIEW_ANCHOR}`}
          />
        </div>
      ) : null}

      {activeSection === 'checklists' ? (
        <div className="client-tab-panel" id={CLIENT_SECTION_ANCHORS.checklists} role="tabpanel">
          <CollapsibleSection id="client-section-checklists" kicker="Work in flight" title="Active checklists">
            <ActiveChecklistsBody client={client} data={data} />
          </CollapsibleSection>

          <CollapsibleSection id="client-section-recurring" kicker="Schedule" title="Recurring checklists">
            {/* Keyed by client: its Start now result line must not follow
                the person to the next client's page. */}
            <RecurringChecklistsBody key={client.id} client={client} data={data} />
          </CollapsibleSection>

          {/* The other half of what used to be "Recent work for this client" —
              its time column now has a whole tab of its own. */}
          <CollapsibleSection id="client-section-activity" kicker="Activity" title="Recent checklists">
            {recentChecklists.length === 0 ? (
              <p className="muted-text">No checklists for this client yet.</p>
            ) : (
              <ul className="activity-list">
                {recentChecklists.map((checklist) => {
                  const total = checklist.items.length
                  const done = checklist.items.filter((item) => item.done).length
                  return (
                    <li key={checklist.id}>
                      <Link
                        to={`/checklists?focus=${encodeURIComponent(checklist.id)}`}
                        className="active-checklist-link"
                      >
                        <strong>{checklist.title}</strong>
                      </Link>
                      <span>
                        Due {checklist.dueDate} · {done}/{total} done ·{' '}
                        {clientName(data.clients, checklist.clientId)}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </CollapsibleSection>
        </div>
      ) : null}

      {activeSection === 'time' ? (
        <div className="client-tab-panel" id={CLIENT_SECTION_ANCHORS.time} role="tabpanel">
          <CollapsibleSection id="client-section-time" kicker="Activity" title="Time for this client">
            <ClientTimeBody
              client={client}
              data={data}
              month={monthTime}
              onTrackTime={() => setTrackingTime(true)}
              // Every entry below still lists in full; only the button that
              // would log a NEW one goes away.
              canTrackTime={!retired}
            />
          </CollapsibleSection>
        </div>
      ) : null}

      {trackingTime ? (
        <ClientTimeModal client={client} onClose={() => setTrackingTime(false)} />
      ) : null}
    </section>
    </SectionScopeContext.Provider>
  )
}

/* -------------------------------------------------------------------------- */
/* Time                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * How many entries the Time tab shows before "Show all". Not a hard cap — the
 * rest are one click away, and the list scrolls inside its own box either way.
 * A silent 8-entry cap on the old activity list hid older work from anyone who
 * logged more than a week of it.
 */
const RECENT_TIME_PREVIEW = 12

/**
 * This client's time, from the entries the viewer ALREADY holds — a
 * bookkeeper's `/api/app-data` is scoped to their own entries, so the server
 * decides what appears here and this adds no request of its own. Read-only:
 * editing an entry still lives on the Time page, which owns the lock and
 * approval rules.
 */
function ClientTimeBody({
  client,
  data,
  month,
  onTrackTime,
  canTrackTime,
}: {
  client: Client
  data: AppData
  /** This month's totals — the same numbers the Time tab's count label uses. */
  month: ClientMonthTime
  onTrackTime: () => void
  /** False for a retired client: read their time, don't log more of it. */
  canTrackTime: boolean
}) {
  const [showAll, setShowAll] = useState(false)

  const entries = useMemo(
    () =>
      data.timeEntries
        .filter((entry) => !isEmployeeReview(entry) && entry.clientId === client.id)
        .slice()
        .sort(
          (left, right) =>
            right.date.localeCompare(left.date) ||
            (right.createdAt ?? '').localeCompare(left.createdAt ?? ''),
        ),
    [data.timeEntries, client.id],
  )
  const shown = showAll ? entries : entries.slice(0, RECENT_TIME_PREVIEW)

  return (
    <div>
      <div className="client-time-summary">
        <div className="client-time-summary-item">
          {/* Summary totals for reading/analysis — two decimals. The per-entry
              and per-session rows below stay in h/m: they are individual pieces
              of work, where "23m" reads better than "0.38h". */}
          <strong>{formatDecimalHours(month.trackedMinutes)}</strong>
          <span>Tracked this month</span>
        </div>
        <div className="client-time-summary-item">
          <strong>{formatDecimalHours(month.billableMinutes)}</strong>
          <span>Billable this month</span>
        </div>
        <div className="client-time-summary-item">
          <strong>{month.entryCount}</strong>
          <span>{month.entryCount === 1 ? 'Entry this month' : 'Entries this month'}</span>
        </div>
      </div>

      <div className="button-row">
        {canTrackTime ? (
          <button type="button" className="primary-action" onClick={onTrackTime}>
            <Timer size={14} /> Track time
          </button>
        ) : null}
        <Link to="/time" className="secondary-action">
          Open Time page
        </Link>
      </div>

      {entries.length === 0 ? (
        <p className="muted-text">No time logged for this client yet.</p>
      ) : (
        <>
          <div className="entry-list entry-list--scroll">
            {shown.map((entry) => (
              <ClientTimeEntryRow
                key={entry.id}
                entry={entry}
                employeeLabel={employeeName(data.employees, entry.employeeId)}
                checklists={data.checklists}
              />
            ))}
          </div>
          {entries.length > RECENT_TIME_PREVIEW ? (
            <button
              type="button"
              className="link-action"
              onClick={() => setShowAll((value) => !value)}
            >
              {showAll
                ? `Show latest ${RECENT_TIME_PREVIEW}`
                : `Show all ${entries.length} entries`}
            </button>
          ) : null}
        </>
      )}
    </div>
  )
}

/** One entry, read-only, in the Time page's own row idiom. */
function ClientTimeEntryRow({
  entry,
  employeeLabel,
  checklists,
}: {
  entry: TimeEntry
  employeeLabel: string
  checklists: Checklist[]
}) {
  // Clock in/out for the audit — falls back to the startAt/endAt envelope so
  // timer and legacy entries show their times here too.
  const sessions = effectiveSessions(entry)
  const linkedTask = entry.taskId
    ? checklists.find((checklist) => checklist.id === entry.taskId)
    : null
  const taskTitle = linkedTask ? linkedTask.title : entry.taskLabel?.trim() || null
  const statusLabel =
    entry.approvalStatus === 'approved'
      ? 'Approved'
      : entry.approvalStatus === 'rejected'
        ? 'Rejected'
        : 'Pending'

  return (
    <article className="entry-row">
      <div>
        <strong>{employeeLabel}</strong>
        <span>{entry.description}</span>
        <small>{shortDate.format(new Date(`${entry.date}T12:00:00`))}</small>
        {sessions.length > 0 ? (
          <div className="entry-sessions">
            {sessions.map((session, index) => (
              <small className="entry-audit-times" key={`${session.startAt}-${index}`}>
                {sessions.length > 1 ? `${index + 1}. ` : ''}
                {formatAuditStamp(session.startAt)} → {formatAuditStamp(session.endAt)} ·{' '}
                {formatHoursMinutes(sessionMinutes(session))}
              </small>
            ))}
          </div>
        ) : null}
        <div className="entry-tags">
          <span className={`time-status-pill time-status-${entry.approvalStatus}`}>
            {statusLabel}
          </span>
          {entry.entryMethod === 'manual' ? <span className="manual-badge">Manual</span> : null}
          {taskTitle ? <span className="task-chip">Task: {taskTitle}</span> : null}
        </div>
        {entry.approvalStatus === 'rejected' && entry.approvalNote ? (
          <small className="entry-reject-note">Rejected: {entry.approvalNote}</small>
        ) : null}
      </div>
      <div className="entry-meta">
        <strong>{formatHoursMinutes(entry.minutes)}</strong>
        <span>{entry.billable ? 'Billable' : 'Internal'}</span>
      </div>
    </article>
  )
}

/* -------------------------------------------------------------------------- */
/* Name                                                                       */
/* -------------------------------------------------------------------------- */

function NameField({
  client,
  onCommit,
}: {
  client: Client
  onCommit: (patch: Partial<Client>) => void
}) {
  const { state, flash } = useSaveFlash()
  return (
    <div className="field full-row">
      <span className="field-label-row">
        Client name
        <SaveBadge state={state} />
      </span>
      <h2 className="client-detail-title">
        <SavingTextInput
          ariaLabel="Client name"
          className="title-input"
          canonical={client.name}
          onCommit={(value) => {
            const trimmed = value.trim()
            if (!trimmed || trimmed === client.name) return
            onCommit({ name: trimmed })
            flash()
          }}
        />
      </h2>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Contact                                                                    */
/* -------------------------------------------------------------------------- */

function ContactSectionBody({
  client,
  contacts,
  onCommit,
}: {
  client: Client
  contacts: Contact[]
  onCommit: (patch: Partial<Client>) => void
}) {
  // Archived contacts are hidden from the picker. A contact already attached to
  // this client (e.g. attached before it was archived) stays selectable so its
  // chip still renders, but no archived contact can be newly added.
  const selectedIds = client.contactIds ?? []
  const pickerOptions = contacts
    .filter((entry) => !entry.archivedAt || selectedIds.includes(entry.id))
    .map((entry) => ({ id: entry.id, label: entry.name }))
  // The contacts on this client, with the email to use FOR this client
  // (per-company override if set, else the base email).
  const selectedContacts = selectedIds
    .map((id) => contacts.find((entry) => entry.id === id))
    .filter((entry): entry is Contact => Boolean(entry))

  return (
    <div className="form-grid two-col">
      <ChipField
        label="Contacts"
        selectedIds={selectedIds}
        options={pickerOptions}
        onCommit={(nextIds) => onCommit({ contactIds: nextIds })}
        addLabel="+ Add contact"
        emptyHelper="No contacts selected. Manage the shared list on the Contacts page."
      />
      {selectedContacts.length > 0 ? (
        <div className="field full-row client-contact-emails">
          <span className="field-label-row">Contact emails (for this client)</span>
          <ul className="client-contact-email-list">
            {selectedContacts.map((entry) => {
              const email = emailForClient(entry, client.id)
              return (
                <li key={entry.id} className="client-contact-email-row">
                  <strong>{entry.name}</strong>
                  <span className="muted-text">{email || 'No email'}</span>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
      <SaveTextField
        label="Address line 1"
        onCommit={(value) => onCommit({ addressLine1: value })}
        value={client.addressLine1 ?? ''}
      />
      <SaveTextField
        label="Address line 2"
        onCommit={(value) => onCommit({ addressLine2: value })}
        value={client.addressLine2 ?? ''}
      />
      <SaveTextField
        label="City"
        onCommit={(value) => onCommit({ city: value })}
        value={client.city ?? ''}
      />
      <SaveTextField
        label="State"
        onCommit={(value) => onCommit({ state: value })}
        value={client.state ?? ''}
      />
      <SaveTextField
        label="Postal code"
        onCommit={(value) => onCommit({ postalCode: value })}
        value={client.postalCode ?? ''}
      />
    </div>
  )
}

// Display-only contacts & address for staff. Editing commits via the owner-only
// bulk PUT /api/app-data (403 for staff), so non-owners get values, not editors.
function ReadOnlyContactSectionBody({
  client,
  contacts,
}: {
  client: Client
  contacts: Contact[]
}) {
  const selectedIds = client.contactIds ?? []
  const selectedContacts = selectedIds
    .map((id) => contacts.find((entry) => entry.id === id))
    .filter((entry): entry is Contact => Boolean(entry))
  const addressLines = mailingAddressLines(client)

  return (
    <div className="form-grid two-col">
      <div className="field full-row">
        <span className="field-label-row">Contacts</span>
        {selectedContacts.length === 0 ? (
          <p className="muted-text">No contacts selected.</p>
        ) : (
          <ul className="client-contact-email-list">
            {selectedContacts.map((entry) => {
              const email = emailForClient(entry, client.id)
              return (
                <li key={entry.id} className="client-contact-email-row">
                  <strong>{entry.name}</strong>
                  <span className="muted-text">{email || 'No email'}</span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <div className="field full-row">
        <span className="field-label-row">Address</span>
        {addressLines.length === 0 ? (
          <p className="muted-text">No address on file.</p>
        ) : (
          <p>
            {addressLines.map((line, index) => (
              <span key={index}>
                {line}
                {index < addressLines.length - 1 ? <br /> : null}
              </span>
            ))}
          </p>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Assigned team                                                              */
/* -------------------------------------------------------------------------- */

function AssignedTeamField({
  client,
  employees,
  onLocalUpdate,
  onError,
}: {
  client: Client
  employees: AppData['employees']
  onLocalUpdate: (nextIds: string[]) => void
  onError: (message: string) => void
}) {
  const { state, flash } = useSaveFlash()
  return (
    <div className="field full-row">
      <span className="field-label-row">
        Assigned team
        <SaveBadge state={state} />
      </span>
      <small className="field-helper">
        Who works this account. This list decides who sees the client&rsquo;s invoices. People
        given a task on the client see its checklists and can log time either way.
      </small>
      <AssignedTeamControl
        assignedIds={client.assignedBookkeeperIds ?? []}
        employees={employees}
        onChange={(nextIds) => {
          // Optimistic local update + server commit. The server validates
          // and returns the canonical record; reconciliation happens via
          // the next /api/app-data refresh.
          onLocalUpdate(nextIds)
          onError('')
          void setClientAssignedTeamRequest(client.id, nextIds).catch((err) => {
            onError(err instanceof ApiError ? err.message : 'Could not save assigned team.')
          })
          flash()
        }}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Billing                                                                    */
/* -------------------------------------------------------------------------- */

function BillingSectionBody({
  client,
  plans,
  onCommit,
}: {
  client: Client
  plans: SubscriptionPlan[]
  onCommit: (patch: Partial<Client>) => void
}) {
  const isMonthly = client.billingMode === 'subscription'
  const isAnnual = client.billingMode === 'annual'
  // The Packages row and the Plans / services chips read the same list of packages
  // (what is chosen decides which plans each one shows), so it is fetched once here.
  // Same conditions ApplyPackageField hides itself under; null until it arrives.
  const { ownerMode, billingPeriod, previewMode } = useAppContext()
  const [historyResult, setHistoryResult] = useState<{id: string; saved?: string; error?: string; busy?: boolean} | null>(null)
  const result = historyResult?.id === client.id ? historyResult : null
  const effective = /^20\d\d-(0[1-9]|1[0-2])$/.test(billingPeriod) ? getBillingPeriodLabel(billingPeriod) : ''
  const packagesHidden = !ownerMode || client.isBillingMaster === true || isInactiveClient(client)
  const [packages, setPackages] = useState<Package[] | null>(null)
  const [packagesError, setPackagesError] = useState('')
  useEffect(() => {
    if (packagesHidden) return
    let cancelled = false
    void listPackagesRequest()
      .then((rows) => {
        if (!cancelled) setPackages(rows)
      })
      .catch((err) => {
        if (!cancelled) {
          setPackages([])
          setPackagesError(err instanceof ApiError ? err.message : 'Could not load packages.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [packagesHidden])

  return (
    <div className="form-grid two-col">
      {ownerMode && effective ? (
        <div className="full-width muted-text" style={{ gridColumn: '1 / -1' }}>
          Billing changes apply to Client Recap from <strong>{effective}</strong> forward.
          To change the start month, choose Billing month at the top before editing.
          {result?.saved ? (
            <p role="status">Saved. Client Recap uses hourly billing before {result.saved}.</p>
          ) : isMonthly && client.canConfirmPreviousHourly && !previewMode ? (
            <details>
              <summary>Already switched from hourly?</summary>
              <p>Use this once if monthly billing began in {effective} and all earlier months were hourly.
                Earlier months will use saved hourly rates. Issued invoices stay the same.</p>
              {result?.error ? <p role="alert">{result.error}</p> : null}
              <button type="button" className="secondary-action" disabled={result?.busy} onClick={async () => {
                if (window.confirm(`For ${client.name}, use hourly billing before ${effective} and monthly billing from ${effective} forward in Client Recap? This records the starting point once.`)) {
                  setHistoryResult({id: client.id, busy: true})
                  try {
                    await confirmPreviousHourly(client.id, billingPeriod)
                    setHistoryResult({id: client.id, saved: effective})
                  } catch (error) {
                    setHistoryResult({id: client.id, error: error instanceof Error ? error.message : 'Could not save billing history.'})
                  }
                }
              }}>Record earlier months as hourly</button>
            </details>
          ) : null}
        </div>
      ) : null}
      <SaveSelectField
        label="Billing type"
        value={client.billingMode}
        onCommit={(value) => onCommit({ billingMode: value as BillingMode })}
        options={[
          { value: 'hourly', label: 'Hourly' },
          { value: 'subscription', label: 'Monthly' },
          { value: 'annual', label: 'Annual' },
        ]}
      />
      {isMonthly ? (
        <SaveNumberField
          key="monthly-rate"
          label="Monthly rate"
          step="0.01"
          min="0"
          value={client.monthlyRate ?? null}
          onCommit={(next) => onCommit({ monthlyRate: next ?? undefined })}
          helper="The fixed monthly amount billed to this client."
        />
      ) : isAnnual ? (
        <SaveNumberField
          key="annual-rate"
          label="Annual fee"
          step="0.01"
          min="0"
          value={client.annualRate ?? null}
          onCommit={(next) => onCommit({ annualRate: next ?? undefined })}
          helper="The flat yearly fee — billed once a year in the month below."
        />
      ) : null}
      {isAnnual ? (
        <SaveSelectField
          label="Billing month"
          value={String(normalizeBillingMonth(client.annualBillingMonth))}
          onCommit={(value) => onCommit({ annualBillingMonth: Number(value) })}
          options={MONTH_NAMES.slice(1).map((name, index) => ({
            value: String(index + 1),
            label: name,
          }))}
        />
      ) : null}
      {isMonthly || isAnnual ? (
        <SaveSelectField
          label={isAnnual ? 'Service package' : 'Monthly service package'}
          value={client.monthlyServiceTier ?? ''}
          onCommit={(value) => onCommit({ monthlyServiceTier: value || undefined })}
          options={[
            { value: '', label: 'Generic (no package)' },
            ...MONTHLY_SERVICE_TIERS.map((tier) => ({ value: tier, label: tier })),
          ]}
        />
      ) : null}
      <HourlyRatesField client={client} />
      <EstimatedRoleHours client={client} onCommit={onCommit} />
      <PlanServicesField client={client} plans={plans} packages={packages ?? []} onCommit={onCommit} />
      <ApplyPackageField
        client={client}
        packages={packages ?? []}
        loading={packages === null}
        loadError={packagesError}
        onCommit={onCommit}
      />
    </div>
  )
}

/**
 * The "Plans / services" chips. Adding a plan offers to set up its checklists
 * the client does not have yet ("If I add a plan in addition to a package the
 * checklist for that plan should populate" - featreq-8bdc5ec5). The plan is
 * saved first, whatever the answer; on yes each missing blueprint is cloned
 * through the browser clone, so the bulk save writes it on both backends. Not
 * offered on a billing master (it holds no work) or a retired client.
 */
export function PlanServicesField({
  client,
  plans,
  packages = [],
  onCommit,
}: {
  client: Client
  plans: SubscriptionPlan[]
  packages?: Package[]
  onCommit: (patch: Partial<Client>) => void
}) {
  const { data, ownerMode, addChecklistTemplate, updateChecklistTemplate } = useAppContext()
  // The "already in <package>" note belongs to the client it was said for.
  const [hintState, setHintState] = useState<{ clientId: string; text: string }>({ clientId: '', text: '' })
  const hint = hintState.clientId === client.id ? hintState.text : ''
  const setHint = (text: string) => setHintState({ clientId: client.id, text })
  // The plans a CHOSEN package lists are shown under that package (the Packages
  // row), so these chips are only the plans outside every chosen package.
  const coveredBy = new Map<string, string>()
  for (const pkg of chosenPackagesOf(client, packages)) {
    for (const planId of pkg.planIds) if (!coveredBy.has(planId)) coveredBy.set(planId, pkg.name)
  }
  const before = client.planIds ?? []
  const shownIds = before.filter((id) => !coveredBy.has(id))
  const commit = (nextIds: string[]) => {
    setHint('')
    // A plan one of the client's chosen packages already lists is not added as a
    // second chip: it says so instead.
    const picked = nextIds.filter((id) => !shownIds.includes(id))
    const alreadyThere = picked.filter((id) => coveredBy.has(id) && before.includes(id))
    if (alreadyThere.length > 0) {
      setHint(
        alreadyThere
          .map((id) => `${plans.find((plan) => plan.id === id)?.name ?? id} is already in ${coveredBy.get(id)}.`)
          .join(' '),
      )
    }
    const fresh = picked.filter((id) => !alreadyThere.includes(id))
    const nextFull = [...before.filter((id) => coveredBy.has(id) || nextIds.includes(id)), ...fresh]
    if (nextFull.length === before.length && nextFull.every((id, index) => id === before[index])) return
    onCommit({ planIds: nextFull })
    const added = nextFull.filter((id) => !before.includes(id))
    if (!ownerMode || added.length === 0) return
    if (client.isBillingMaster === true || isInactiveClient(client)) return
    // One copy per title: two blueprints both called "Monthly Close" would
    // otherwise both be cloned next to each other.
    const missing = uniqueByTitle(
      missingPlanTemplatesForClient(
        { templateIds: defaultPackageTemplateIds(added, plans) },
        data.checklistTemplates,
        client.id,
        data.checklistTemplates,
      ),
    )
    if (missing.length === 0) return
    // A checklist the client already has under its own title is LINKED, not
    // copied next to it; a row several existing ones match is left for her.
    // Each copy follows the "How often" of the added plan that bundles it
    // (featreq-acdd0c84 B2), and a link must agree with it.
    const addedPlans = added.map((id) => plans.find((plan) => plan.id === id))
    const steps = planSetUpSteps(missing, client.id, data.checklistTemplates, (blueprint) =>
      planCadenceFor(blueprint.id, addedPlans),
    )
    const plain = steps.every((step) => step.kind === 'create')
    const heading = `Also set up these checklists for ${client.name}: ${missing.map((template) => template.title).join(', ')}?`
    if (!window.confirm(plain ? heading : setUpConfirmText(`Also set up checklists for ${client.name}?`, steps))) return
    runSetUpSteps(steps, client.id, addedPlans, { addChecklistTemplate, updateChecklistTemplate })
    if (!plain) setHint(setUpResultText(steps))
  }
  return (
    <>
      <ChipField
        label="Plans / services"
        selectedIds={shownIds}
        options={plans.map((plan) => ({ id: plan.id, label: plan.name }))}
        onCommit={commit}
        addLabel="+ Add plan / service"
        emptyHelper={
          coveredBy.size > 0
            ? 'No plans outside the chosen package.'
            : 'No plans/services selected yet.'
        }
      />
      {hint ? (
        <p className="muted-text full-row" role="status">
          {hint}
        </p>
      ) : null}
    </>
  )
}

/* -------------------------------------------------------------------------- */
/* Hourly rates — the client's pin (docs/plans/rate-history-2026-09.md §5)     */
/* -------------------------------------------------------------------------- */

/**
 * What this client bills each person at, and the one control that changes it.
 *
 * Hourly clients only: Monthly and Annual bill a fee, so a person's rate says
 * nothing about them and the block is simply absent. Owner-only: rates are
 * between the owner and the client, and a staff session receives a null pin
 * and an empty ledger anyway (`scopeAppDataForSession`).
 *
 * The rates are resolved CLIENT-SIDE through `billRateAt` — the same function
 * the invoice prices with — rather than asking the server for a computed list.
 * Two implementations of "what does this client pay for Lisa's hour" is the
 * thing this whole build exists to avoid.
 *
 * The AGE line is the feature Brittany actually asked for: she does a yearly
 * rate review per client and wants to see, at a glance, which ones are overdue
 * one. An anniversary reminder engine is explicitly out of scope (spec §6).
 */
export function HourlyRatesField({ client }: { client: Client }) {
  const { data, ownerMode } = useAppContext()
  const [billRateVersions, setBillRateVersions] = useState<BillRateVersion[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moveTo, setMoveTo] = useState('')
  const [agreementEcho, setAgreementEcho] = useState<{ clientId: string; rows: NonNullable<Client['hourlyRateOverrides']>; source: string } | null>(null)
  // The client as the MOVE endpoint just returned it, stamped with the pin the
  // prop carried when the move was made. The pin has its own endpoint
  // precisely so the bulk autosave cannot carry it, so this is a
  // component-local echo rather than a workspace edit: it shows the owner the
  // move she just made without marking anything dirty, and it is dropped
  // during render the moment the next /api/app-data refresh moves the prop.
  type MoveEcho = { clientId: string; was: string | null; client: Client }
  const [moved, setMoved] = useState<MoveEcho | null>(null)

  const hidden = !ownerMode || client.billingMode !== 'hourly'

  useEffect(() => {
    if (hidden) return
    const controller = new AbortController()
    // A staff session 403s and gets empty lists back rather than an error —
    // the block is hidden for them anyway, this just keeps it quiet.
    void fetchRateVersions(controller.signal)
      .then(({ billRateVersions: rows }) => setBillRateVersions(rows))
      .catch(() => {})
    return () => controller.abort()
  }, [hidden])

  if (hidden) return null

  // The next /api/app-data refresh is the authority: the echo only stands
  // while the prop still shows the pin the move was made against.
  const echoing =
    moved && moved.clientId === client.id && moved.was === (client.hourlyRatePeriod ?? null)
  const agreementSource = JSON.stringify(client.hourlyRateOverrides ?? [])
  const shown = { ...(echoing ? moved.client : client), hourlyRateOverrides:
    agreementEcho?.clientId === client.id && agreementEcho.source === agreementSource ? agreementEcho.rows : client.hourlyRateOverrides }
  const pin = shown.hourlyRatePeriod ?? null
  const history = shown.hourlyRateHistory ?? []
  // NEXT month, because a rate change the owner agrees with a client almost
  // always starts at the next billing period — moving the CURRENT month would
  // reprice work already done at the old rate. Local, not UTC: on the last
  // evening of a month `toISOString()` would offer the month we are in.
  const now = new Date()
  const nextMonth = localDateOnly(new Date(now.getFullYear(), now.getMonth() + 1, 1)).slice(0, 7)
  const chosen = moveTo || nextMonth
  // The month the invoice would price at: the pin, or — for an UNPINNED
  // client — today's billing period, exactly as `rateFor` in
  // lib/invoice-lines.js resolves `ratePeriod ?? billingPeriod`.
  const currentPeriod = localDateOnly(now).slice(0, 7)
  const resolveAt = pin ?? currentPeriod

  const rows = (data.employees ?? [])
    .map((employee) => {
      // The invoice's own chain (`billRateAt`): the versioned rate at the
      // month, else the person's first rate once it has started, else — only
      // for someone with no versions — their live `billRate`. Only someone
      // with none of those is left off; their hours fall through to the
      // client's own rate.
      const rate = billRateAt(billRateVersions, employee, pin, currentPeriod, shown)
      return { id: employee.id, name: employee.name, rate }
    })
    .filter((row) => row.rate !== null)
    .sort((a, b) => a.name.localeCompare(b.name))

  const monthsOld = (() => {
    if (!pin) return null
    const [year, month] = pin.split('-').map(Number)
    if (!Number.isFinite(year) || !Number.isFinite(month)) return null
    return (now.getFullYear() - year) * 12 + (now.getMonth() + 1 - month)
  })()
  // After the default forward move the pin is AHEAD of today, so the age is
  // negative — say when the new rates start rather than "-1 months ago".
  const plural = (count: number) => `${count} ${count === 1 ? 'month' : 'months'}`
  const ageText =
    monthsOld === null
      ? ''
      : monthsOld < 0
        ? ` — starts in ${plural(-monthsOld)}`
        : monthsOld === 0
          ? ' — this month'
          : ` — ${plural(monthsOld)} ago`

  const move = async () => {
    if (!/^\d{4}-\d{2}$/.test(chosen)) return
    setBusy(true)
    setError('')
    try {
      const updated = await setClientHourlyRatePeriod(client.id, chosen)
      setMoved({ clientId: client.id, was: client.hourlyRatePeriod ?? null, client: updated })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not move the rates.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="field full-row" id="client-section-hourly-rates" tabIndex={-1}>
      <span>Hourly rates</span>
      <ClientRateAgreementForm key={client.id} clientId={client.id} employees={data.employees ?? []}
        agreements={shown.hourlyRateOverrides ?? []}
        onSaved={(rows) => setAgreementEcho({ clientId: client.id, rows, source: agreementSource })} />
      <small className="field-helper">
        What this client is billed for each person&rsquo;s time. Changing a person&rsquo;s rate on
        the Team page does not move this client &mdash; press Move to current rates at their
        review.
      </small>
      {rows.length === 0 ? (
        <p className="muted-text">
          Nobody has a bill rate on file for {getBillingPeriodLabel(resolveAt)} &mdash; hours
          bill at the client&rsquo;s own rate instead.
        </p>
      ) : (
        <ul className="recap-list">
          {rows.map((row) => (
            <li key={row.id}>
              <span>{row.name}</span>
              <span>{currency.format(row.rate as number)}/hr</span>
            </li>
          ))}
        </ul>
      )}
      {pin ? (
        <p className="muted-text">
          Rates from {getBillingPeriodLabel(pin)}
          {ageText}
        </p>
      ) : (
        <p className="muted-text">Current rates (not pinned)</p>
      )}
      <div className="team-cost-input-row team-rate-from">
        <label htmlFor={`rate-move-${client.id}`} className="team-cost-hint">
          Move to current rates from
        </label>
        <input
          id={`rate-move-${client.id}`}
          type="month"
          value={chosen}
          onChange={(event) => setMoveTo(event.target.value)}
        />
        <button
          type="button"
          className="team-icon-button"
          disabled={busy}
          onClick={() => void move()}
        >
          {busy ? 'Moving…' : 'Move to current rates'}
        </button>
      </div>
      {error ? <p className="form-error">{error}</p> : null}
      {history.length > 0 ? (
        <div className="team-rate-history">
          <button
            type="button"
            className="team-icon-button"
            onClick={() => setHistoryOpen((open) => !open)}
          >
            Rate month history ({history.length})
          </button>
          {historyOpen ? (
            <ul className="recap-list">
              {history.map((entry, index) => (
                <li key={`${entry.to}-${index}`}>
                  <span>
                    {entry.from
                      ? `${getBillingPeriodLabel(entry.from)} → ${getBillingPeriodLabel(entry.to)}`
                      : getBillingPeriodLabel(entry.to)}
                  </span>
                  <span>{String(entry.changedAt).slice(0, 10)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Apply a package (featreq-f890f05b)                                         */
/* -------------------------------------------------------------------------- */

/**
 * The "+ Add package" pill, next to "+ Add plan / service".
 *
 * Hidden for a BILLING MASTER (it holds no work of its own) and for a RETIRED
 * client (the app stops offering retired clients for new work) — the same two
 * exclusions `workableClients` makes, applied to the client in front of us
 * rather than to a picker. The server refuses both anyway; this just stops the
 * app presenting a choice it will not honor.
 *
 * Packages are endpoint-managed, so they are fetched here rather than read off
 * the workspace snapshot.
 */
export function ApplyPackageField({
  client,
  packages: packagesProp,
  loading = false,
  loadError = '',
  onCommit,
}: {
  client: Client
  /** The list the parent already fetched (it never fetches a second time); absent, this field fetches its own. */
  packages?: Package[]
  /** The parent's fetch has not answered yet. */
  loading?: boolean
  /** The parent's fetch failed: the sentence to show. */
  loadError?: string
  /** Saves a change to the client (removing a chosen package). Absent: no remove. */
  onCommit?: (patch: Partial<Client>) => void
}) {
  const { data, ownerMode, workspaceSaving } = useAppContext()
  // Apply writes on the server from what the server holds. While this tab still
  // has edits on their way there (a Link existing, a new plan), it waits: an
  // apply in that window would not see them and would move the workspace under
  // the pending save, which then lands stale and is lost.
  const waitingForSave = workspaceSaving === true
  const [ownPackages, setPackages] = useState<Package[]>([])
  const packages = packagesProp ?? ownPackages
  const [menuOpen, setMenuOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState('')
  const [error, setError] = useState('')
  // The package just taken off THIS client, while the question about its plans is open.
  const [removedState, setRemovedState] = useState<{ clientId: string; pkg: Package } | null>(null)
  const removedPackage = removedState && removedState.clientId === client.id ? removedState.pkg : null
  const setRemovedPackage = (pkg: Package | null) =>
    setRemovedState(pkg ? { clientId: client.id, pkg } : null)

  const hidden = !ownerMode || client.isBillingMaster === true || isInactiveClient(client)
  const fetchesOwn = packagesProp === undefined

  useEffect(() => {
    if (hidden || !fetchesOwn) return
    let cancelled = false
    void listPackagesRequest()
      .then((rows) => {
        if (!cancelled) setPackages(rows)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Could not load packages.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [hidden, fetchesOwn])

  if (hidden) return null

  const chosen = chosenPackagesOf(client, packages)
  const planName = (planId: string) => data.plans.find((plan) => plan.id === planId)?.name ?? planId
  // The chip counts the CLIENT's plans of the package: "2 of 3 plans" when it lacks one.
  const onClient = new Set(client.planIds ?? [])
  const planCount = (pkg: Package) => {
    const own = pkg.planIds.filter((id) => onClient.has(id)).length
    const noun = pkg.planIds.length === 1 ? 'plan' : 'plans'
    return own === pkg.planIds.length ? `${own} ${noun}` : `${own} of ${pkg.planIds.length} ${noun}`
  }
  // A package's plans by name; one the client lacks is grayed and says so.
  const planList = (pkg: Package) =>
    pkg.planIds.length === 0
      ? 'No plans'
      : pkg.planIds.map((id, index) => (
          <Fragment key={id}>
            {index > 0 ? ', ' : null}
            {onClient.has(id) ? (
              planName(id)
            ) : (
              <span className="muted-text">{`${planName(id)} (not on this client)`}</span>
            )}
          </Fragment>
        ))

  // Taking a package off the client never drops its plans on its own: the plans
  // stay (and show under Plans / services) unless she says to remove them too.
  const removePackage = (pkg: Package) => {
    if (!onCommit) return
    setOutcome('')
    onCommit({ packageIds: (client.packageIds ?? []).filter((id) => id !== pkg.id) })
    setRemovedPackage(pkg)
  }
  // Undo puts the package back (it was only taken off a moment ago).
  const undoRemove = () => {
    if (!onCommit || !removedPackage) return
    onCommit({ packageIds: [...new Set([...(client.packageIds ?? []), removedPackage.id])] })
    setRemovedPackage(null)
  }
  const removeItsPlans = () => {
    if (!onCommit || !removedPackage) return
    // A plan another chosen package still lists stays.
    const stillListed = new Set(
      chosenPackagesOf(client, packages)
        .filter((pkg) => pkg.id !== removedPackage.id)
        .flatMap((pkg) => pkg.planIds),
    )
    const drop = new Set(removedPackage.planIds.filter((id) => !stillListed.has(id)))
    onCommit({ planIds: (client.planIds ?? []).filter((id) => !drop.has(id)) })
    setRemovedPackage(null)
  }

  const apply = async (pkg: Package) => {
    if (waitingForSave) return
    const addedPlans = pkg.planIds
      .filter((planId) => !(client.planIds ?? []).includes(planId))
      .map((planId) => data.plans.find((plan) => plan.id === planId))
      .filter((plan): plan is SubscriptionPlan => Boolean(plan))
    const addedPlanNames = addedPlans.map((plan) => plan.name)
    // The server's set: exactly the package's own checklists (a plan the package
    // covers brings nothing beyond them - featreq-8bdc5ec5), and its skip rule - a
    // client checklist stamped from the blueprint OR with the same title - so the
    // dialog cannot promise a checklist the apply then skips.
    const wanted = { templateIds: [...pkg.templateIds] }
    const attached = planTemplates(wanted, data.checklistTemplates)
    // Two blueprints with one title make one copy (the server skips the second
    // as same-titled), so the preview counts them once.
    const missing = uniqueByTitle(
      missingPlanTemplatesForClient(wanted, data.checklistTemplates, client.id, data.checklistTemplates),
    )
    // The server links a checklist the client already has under its own title
    // instead of copying next to it, and leaves a row several match - the same
    // rule as Set up (lib/checklist-link-match.js).
    const steps = planSetUpSteps(missing, client.id, data.checklistTemplates, (blueprint) =>
      planCadenceFor(blueprint.id, [
        ...addedPlans,
        ...pkg.planIds.map((planId) => data.plans.find((plan) => plan.id === planId)),
      ]),
    )
    const newChecklistTitles = steps.filter((step) => step.kind === 'create').map((step) => step.blueprint.title)
    const linkLines = steps.flatMap((step) =>
      step.kind === 'link' ? [`${step.blueprint.title} -> ${step.copy.title}`] : [],
    )
    const chooseLines = steps.flatMap((step) =>
      step.kind === 'choose' ? [`${step.blueprint.title} (${chooseReasonText(step)})`] : [],
    )
    const skippedCount = attached.length - missing.length

    const confirmed = window.confirm(
      applyPackageConfirmText({
        packageName: pkg.name,
        clientName: client.name,
        addedPlanNames,
        newChecklistTitles,
        skippedCount,
        linkLines,
        chooseLines,
      }),
    )
    if (!confirmed) return
    setBusy(true)
    setError('')
    setOutcome('')
    try {
      const applied = await applyPackageRequest(client.id, pkg.id)
      setMenuOpen(false)
      setOutcome(
        `Applied "${pkg.name}": ${applied.addedPlanIds.length} plan${
          applied.addedPlanIds.length === 1 ? '' : 's'
        } added, ${applied.clonedTemplateIds.length} checklist${
          applied.clonedTemplateIds.length === 1 ? '' : 's'
        } created${
          (applied.linkedTemplateIds?.length ?? 0) > 0
            ? `, ${applied.linkedTemplateIds?.length} linked to checklists already here`
            : ''
        }${
          (applied.ambiguousTemplateIds?.length ?? 0) > 0
            ? `, ${applied.ambiguousTemplateIds?.length} left for you to choose`
            : ''
        }${
          applied.skippedTemplateIds.length > 0
            ? `, ${applied.skippedTemplateIds.length} already set up and skipped`
            : ''
        }. The invoice amount is unchanged.`,
      )
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not apply the package.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="field full-row package-apply-field">
      <span>Packages</span>
      <small className="field-helper">
        Apply a set of plans and their checklists in one press. The monthly rate is not touched.
      </small>
      {/* The same pill/menu markup ChipMultiSelect uses, so "+ Add package"
          reads as a sibling of "+ Add plan / service" rather than a new
          control. It picks ONE package and acts, so it is not a chip list. */}
      <div className="sharing-control">
        <div className="sharing-chips">
          {chosen.map((pkg) => (
            <span className="sharing-chip" key={pkg.id} title={pkg.planIds.map(planName).join(', ')}>
              <strong>
                {pkg.name} - {planCount(pkg)}
              </strong>
              {onCommit ? (
                <button
                  type="button"
                  className="chip-remove"
                  onClick={() => removePackage(pkg)}
                  aria-label={`Remove ${pkg.name}`}
                >
                  <X size={12} />
                </button>
              ) : null}
            </span>
          ))}
          <div className="sharing-add">
            <button
              type="button"
              className="add-person-pill"
              disabled={busy || waitingForSave}
              onClick={() => setMenuOpen((open) => !open)}
            >
              + Add package
            </button>
            {menuOpen ? (
              <div className="sharing-add-menu" role="menu">
                {loading ? (
                  <p className="sharing-add-empty">Loading packages…</p>
                ) : packages.length === 0 ? (
                  <p className="sharing-add-empty">
                    No packages yet — build one on the{' '}
                    <Link to="/plans?tab=packages">Plans page</Link>.
                  </p>
                ) : (
                  packages.map((pkg) => (
                    <button
                      key={pkg.id}
                      type="button"
                      role="menuitem"
                      disabled={busy || waitingForSave}
                      onClick={() => void apply(pkg)}
                    >
                      {pkg.name}
                    </button>
                  ))
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {chosen.length > 0 ? (
        <ul className="recap-list package-chosen-plans">
          {chosen.map((pkg) => (
            <li key={pkg.id}>
              <span>{pkg.name}</span>
              <span>{planList(pkg)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {removedPackage ? (
        <div className="package-remove-plans" role="group" aria-label={`Plans of ${removedPackage.name}`}>
          <p className="muted-text">
            Removed {removedPackage.name}. Also remove its plans from this client? ({removedPackage.planIds.map(planName).join(', ')})
          </p>
          <button type="button" className="secondary-action" onClick={removeItsPlans}>
            Yes, remove its plans
          </button>{' '}
          <button type="button" className="secondary-action" onClick={() => setRemovedPackage(null)}>
            Keep the plans
          </button>{' '}
          <button type="button" className="secondary-action" onClick={undoRemove}>
            Undo
          </button>
        </div>
      ) : null}
      {waitingForSave ? <p className="muted-text">Saving… packages can be applied once your changes are saved.</p> : null}
      {outcome ? <p className="muted-text">{outcome}</p> : null}
      {error || loadError ? <p className="field-error">{error || loadError}</p> : null}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Combined invoice recipient (billing masters)                               */
/* -------------------------------------------------------------------------- */

/**
 * Billing masters only: WHICH sub's contacts the combined invoice email goes
 * to. A master has no contacts of its own — "sends invoice to sub client you
 * choose" — and the server refuses a send outright while nothing is picked
 * (409 `master_recipient_unset`), so this select is the difference between
 * the master's invoice being emailable and not.
 *
 * Offered: the master's active subs, plus the current pick even if that sub
 * has since been retired — dropping it would render the select blank and
 * silently re-point the master on the next save, the same rule the client
 * pickers follow (`workableClients`' keepIds). The value rides the ordinary
 * client write, where `sanitizeClientBillingLinks` keeps it only while it
 * names one of this master's own subs, so a company moved out from under the
 * master clears itself rather than lingering as a stale target.
 */
export function MasterInvoiceRecipientBody({
  client,
  clients,
  onCommit,
}: {
  client: Client
  clients: Client[]
  onCommit: (patch: Partial<Client>) => void
}) {
  const current = client.invoiceRecipientClientId ?? ''
  const subs = clients
    .filter(
      (entry) =>
        entry.billToClientId === client.id && (entry.id === current || !isInactiveClient(entry)),
    )
    .sort((a, b) => a.name.localeCompare(b.name))

  if (subs.length === 0) {
    return (
      <p className="muted-text">
        No companies bill to this master yet, so there is no one whose contacts could receive
        its invoice. Point a company at this master first, then pick the recipient here.
      </p>
    )
  }

  return (
    <div className="form-grid two-col">
      <SaveSelectField
        label="Send the combined invoice to"
        // A stale value naming a non-sub shows as Not set — which is exactly
        // how the server will treat it at send time.
        value={subs.some((sub) => sub.id === current) ? current : ''}
        onCommit={(value) => onCommit({ invoiceRecipientClientId: value || null })}
        options={[
          { value: '', label: 'Not set — sending is refused' },
          ...subs.map((sub) => ({
            value: sub.id,
            label: isInactiveClient(sub) ? `${sub.name} (inactive)` : sub.name,
          })),
        ]}
      />
      <p className="muted-text">
        The combined invoice is emailed to this company&apos;s contacts, under the
        master&apos;s name. It can be changed any month — the next send uses whatever is
        picked then.
      </p>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Retainer invoice                                                           */
/* -------------------------------------------------------------------------- */

/** Earliest "date paid" accepted for a recorded retainer; the server enforces the same floor. */
const RETAINER_PAID_ON_FLOOR = '2000-01-01'

/** "June 10, 2026" from a YYYY-MM-DD, with no time-zone drift. */
const longDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })

/** "June 2026" from a YYYY-MM-DD. */
const monthYear = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

/** The day (en-US long form) a stored instant falls on, on the firm's calendar. */
const stampDay = (stamp: string | null) => {
  const day = stamp ? dateOnlyInZone(new Date(stamp)) : null
  return day ? longDate(day) : ''
}

/** How this retainer came to be, in the words she uses. */
function retainerOrigin(row: ClientRetainer) {
  if (row.recordedOutsideApp) return `Recorded as paid outside the app on ${stampDay(row.paidAt)}`
  if (row.status === 'paid') {
    return row.sentAt
      ? `Sent ${stampDay(row.sentAt)}, paid ${stampDay(row.paidAt)}`
      : `Paid ${stampDay(row.paidAt)}`
  }
  if (row.status === 'draft' || row.status === 'reviewed') {
    return 'Draft, not sent yet. Review and send it from the Invoices page.'
  }
  return `Sent ${stampDay(row.sentAt)}, not paid yet`
}

/**
 * The Retainer invoice section (featreq-9d3721d4).
 *
 * With no retainer on file it is the form that opens an engagement. Once one
 * is recorded or sent (any status but void) it is the retainer's POSITION
 * instead: the amount, what has been applied as credit, what remains, and how
 * each retainer came to be, with exactly two actions, Increase retainer and
 * Apply. The blank form is no longer the default then; it opens from Increase
 * retainer only. The position is read from the server, so it is there after a
 * reload.
 *
 * INCREASE is a second retainer through the same request and the same
 * record-only choice, not an edit of the first: each retainer is its own
 * invoice with its own number and its own credit, so an increase never
 * rewrites a document that was already sent or recorded. APPLY goes to the
 * Invoices page: a credit is applied to ONE invoice at a time from that
 * invoice's editor ("Apply retainer credit", offered on a draft or reviewed
 * invoice), sized to that invoice, and nothing applies it automatically.
 */
export function RetainerSectionBody({ client }: { client: Client }) {
  const [rows, setRows] = useState<ClientRetainer[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [increasing, setIncreasing] = useState(false)
  // Opening the form although the retainers on file could not be read.
  const [issueAnyway, setIssueAnyway] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let stale = false
    listClientRetainersRequest(client.id).then(
      (listed) => {
        if (stale) return
        setRows(listed)
        setLoadFailed(false)
        setIssueAnyway(false)
      },
      () => {
        if (!stale) setLoadFailed(true)
      },
    )
    return () => {
      stale = true
    }
  }, [client.id, reloadKey])

  if (rows === null && !loadFailed) {
    return (
      <div className="retainer-issue">
        <p className="retainer-issue-help">Loading the retainer on file…</p>
      </div>
    )
  }

  const onFile = rows !== null && rows.length > 0
  const showPosition = onFile && !increasing
  // A failed read means one may already be on file that she cannot see, so the
  // blank form stays closed until she says she means it.
  const showForm = !showPosition && (!loadFailed || issueAnyway || increasing)

  return (
    <div className="retainer-issue">
      {loadFailed ? (
        <p className="invoice-run-error" role="alert">
          Could not load the retainer on file, so this may not be the whole picture.{' '}
          <button type="button" className="link-button" onClick={() => setReloadKey((n) => n + 1)}>
            Try again
          </button>
        </p>
      ) : null}
      {notice ? <p className="invoice-run-note">{notice}</p> : null}
      {showPosition ? (
        <RetainerPosition
          rows={rows}
          billedOnMaster={Boolean(client.billToClientId)}
          onIncrease={() => setIncreasing(true)}
        />
      ) : null}
      {!showPosition && !showForm ? (
        <p className="retainer-issue-help">
          <button
            type="button"
            className="link-button"
            onClick={() => {
              if (
                window.confirm(
                  'The retainers already on file for this client could not be checked, so a new one may duplicate one that exists. Open the form anyway?',
                )
              ) {
                setIssueAnyway(true)
              }
            }}
          >
            Issue anyway
          </button>
        </p>
      ) : null}
      {showForm ? (
        <RetainerIssueForm
          client={client}
          additional={onFile}
          onCancel={onFile ? () => setIncreasing(false) : undefined}
          onIssued={(message) => {
            setNotice(message)
            setIncreasing(false)
            setReloadKey((n) => n + 1)
          }}
        />
      ) : null}
    </div>
  )
}

/** The amount, the credit applied, the balance, each retainer's story, and the two actions. */
function RetainerPosition({
  rows,
  billedOnMaster,
  onIncrease,
}: {
  rows: ClientRetainer[]
  /** A company billed on its master's combined invoice has no invoice of its own to credit. */
  billedOnMaster: boolean
  onIncrease: () => void
}) {
  const position = retainerPosition(rows)
  return (
    <>
      <div role="group" aria-label="Retainer position" className="retainer-position">
        <dl>
          <div>
            <dt>Retainer</dt>
            <dd>{currency.format(position.total)}</dd>
          </div>
          <div>
            <dt>Applied as credit</dt>
            <dd>{currency.format(position.applied)}</dd>
          </div>
          <div>
            <dt>Remaining balance</dt>
            <dd>{currency.format(position.remaining)}</dd>
          </div>
          {position.awaiting > 0 ? (
            <div>
              <dt>Awaiting payment</dt>
              <dd>{currency.format(position.awaiting)}</dd>
            </div>
          ) : null}
        </dl>
        <ul className="retainer-position-list">
          {rows.map((row) => (
            <li key={row.id}>
              <strong>{row.number ?? row.id}</strong> <span>{currency.format(row.total)}</span>
              <br />
              <span>{retainerOrigin(row)}</span>
              {row.credit ? (
                <>
                  <br />
                  {row.credit.status === 'draft' || row.credit.status === 'reviewed' ? (
                    // Not final: re-sized on every save, and voiding the invoice
                    // puts the retainer back on account.
                    <span>
                      {`Credit pending on ${row.credit.status} ${row.credit.number ?? row.credit.invoiceId} (${monthYear(`${row.credit.period}-01`)}), re-sized if the invoice changes`}
                    </span>
                  ) : (
                    <>
                      <span>
                        {`Applied ${currency.format(row.credit.amount)} on ${row.credit.number ?? row.credit.invoiceId} (${monthYear(`${row.credit.period}-01`)})`}
                      </span>
                      {row.credit.amount < row.total ? (
                        <span>
                          {` The other ${currency.format(row.total - row.credit.amount)} is yours to return outside the app.`}
                        </span>
                      ) : null}
                    </>
                  )}
                </>
              ) : row.status === 'paid' ? (
                <>
                  <br />
                  <span>{`Remaining ${currency.format(row.total)}, not applied yet`}</span>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
      <p className="retainer-issue-help">
        {billedOnMaster
          ? "This company is billed on its master's combined invoice, which cannot take its retainer credit, so there is nothing to apply here. To add to what the client has paid, use Increase retainer."
          : 'To apply one, open the invoice on the Invoices page while it is a draft or reviewed and press Apply retainer credit. Each retainer is applied on its own invoice, one retainer per invoice, sized to that invoice; nothing applies it on its own. To add to what the client has paid, use Increase retainer.'}
      </p>
      <div className="retainer-actions">
        <button type="button" className="secondary-action" onClick={onIncrease}>
          Increase retainer
        </button>
        {billedOnMaster ? null : position.remaining > 0 ? (
          <Link className="secondary-action" to="/invoices">
            Apply
          </Link>
        ) : (
          <button
            type="button"
            className="secondary-action"
            disabled
            title="Nothing is paid and waiting to be applied"
          >
            Apply
          </button>
        )}
      </div>
    </>
  )
}

/**
 * Issue the retainer invoice that opens an engagement, or an additional one.
 *
 * MANUAL, and it lives here rather than in the month run because that is what
 * it actually is: the app has no idea when an engagement letter comes back
 * signed, so this button IS that event. One amount, an optional note, and a
 * confirm — everything after it is the ordinary invoice life, on the Invoices
 * page, so this deliberately does not grow a second editor.
 *
 * "Record it only" (featreq-9d3721d4) is for a retainer that was already
 * invoiced and paid OUTSIDE the app: it is saved straight as a paid retainer,
 * visible and creditable later, and nothing is emailed.
 */
function RetainerIssueForm({
  client,
  additional,
  onIssued,
  onCancel,
}: {
  client: Client
  /** An increase on a retainer already on file rather than the first one. */
  additional: boolean
  onIssued: (message: string) => void
  onCancel?: () => void
}) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [recordOnly, setRecordOnly] = useState(false)
  // Empty means "today": the date is sent only when she moves it.
  const [paidOn, setPaidOn] = useState('')
  const today = localDateOnly()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const value = Number(amount)
  const valid = Number.isFinite(value) && value > 0

  const issue = async () => {
    if (!valid) return
    const paidDay = paidOn || today
    // A date field emits years like 0202 while one is being typed.
    if (recordOnly && paidDay < RETAINER_PAID_ON_FLOOR) {
      setError('Enter a valid date paid.')
      return
    }
    // A money document going out under a number that is then real. Worth one
    // question, because there is no delete — the way back is voiding it.
    const question = recordOnly
      ? `Record a ${currency.format(value)} retainer for ${client.name} as paid on ` +
        `${longDate(paidDay)}, filed under ${monthYear(paidDay)}? ` +
        'Nothing is emailed. It appears on the Invoices page as a paid retainer and can be ' +
        'credited on a later invoice. It is left out of Download for QBO.'
      : `Issue a ${currency.format(value)} retainer invoice for ${client.name}? ` +
        'It appears as a draft on the Invoices page, where you review and send it like any other.'
    if (!window.confirm(question)) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      const invoice = await (recordOnly
        ? issueRetainerInvoiceRequest(client.id, value, note.trim() || undefined, {
            recordOnly: true,
            ...(paidOn ? { paidOn } : {}),
          })
        : issueRetainerInvoiceRequest(client.id, value, note.trim() || undefined))
      const number = invoice.number ?? invoice.id
      setAmount('')
      setNote('')
      setRecordOnly(false)
      setPaidOn('')
      onIssued(
        recordOnly
          ? `Recorded ${number} as paid.`
          : `Issued ${number} as a draft. Review and send it from the Invoices page.`,
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : recordOnly
            ? 'Could not record the retainer. Nothing was saved.'
            : 'Could not issue the retainer invoice.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p className="retainer-issue-help">
        {additional
          ? 'An increase is a second retainer for this client, issued or recorded the same way as the first. The first one is not changed. '
          : 'Issue this once the engagement letter is signed. '}
        When the engagement ends, the paid retainer is offered back as a credit on the invoice you
        choose — you decide which one. If the retainer was already invoiced and paid outside the
        app, tick the box to record it as paid instead: nothing is emailed, and it stays on file to
        credit later.
      </p>
      <div className="form-grid two-col">
        <label className="field">
          <span>Retainer amount</span>
          <input
            className="input"
            type="number"
            min="0"
            step="0.01"
            value={amount}
            placeholder="0.00"
            disabled={busy}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <label className="field">
          <span>Note (optional)</span>
          <input
            className="input"
            value={note}
            placeholder="Shown on the invoice line"
            disabled={busy}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      </div>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={recordOnly}
          disabled={busy}
          onChange={(event) => setRecordOnly(event.target.checked)}
        />
        <span>Already invoiced and paid outside the app - record it only</span>
      </label>
      {recordOnly ? (
        <label className="field">
          <span>Date paid</span>
          <input
            className="input"
            type="date"
            value={paidOn || today}
            min={RETAINER_PAID_ON_FLOOR}
            max={today}
            disabled={busy}
            onChange={(event) => setPaidOn(event.target.value === today ? '' : event.target.value)}
          />
        </label>
      ) : null}
      {error ? (
        <p className="invoice-run-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="retainer-actions">
        <button
          type="button"
          className="secondary-action"
          disabled={busy || !valid}
          title={
            valid
              ? recordOnly
                ? 'Record a paid retainer for this client'
                : 'Issue a retainer invoice for this client'
              : 'Enter an amount first'
          }
          onClick={() => void issue()}
        >
          {recordOnly
            ? busy
              ? 'Recording…'
              : 'Record retainer…'
            : busy
              ? 'Issuing…'
              : 'Issue retainer invoice…'}
        </button>
        {onCancel ? (
          <button type="button" className="secondary-action" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </>
  )
}

/* -------------------------------------------------------------------------- */
/* Plan checklists                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Deep-clone a checklist template ONTO a client. The clone itself now lives in
 * src/lib/cloneChecklistTemplate.ts, shared with the Checklists tab's
 * "Duplicate" — the two had drifted and one of them was back-filling history
 * (featreq-0bc2437e). Everything this path relied on is unchanged: fresh ids at
 * every level so the bulk autosave inserts the copy rather than colliding with
 * the source, `clientId` retargeted, the origin stamped via `sourceTemplateId`,
 * and the START FLOOR — the copy begins at its first cycle on or after today
 * and carries its own creation stamp, so neither materializer fills in the
 * months before the client was set up (featreq-c133daf8).
 *
 * This copy is born ACTIVE, unlike a Duplicate: its client is chosen up front,
 * so there is no window in which it could generate work for the wrong one.
 *
 * `cadence` is the "How often" of the plan that brought the copy
 * (featreq-acdd0c84 B2); null keeps the blueprint's own schedule.
 */
function cloneTemplateForClient(
  source: ChecklistTemplate,
  clientId: string,
  cadence: PlanCadence | null = null,
): Omit<ChecklistTemplate, 'id'> {
  return cloneChecklistTemplate(source, { clientId, active: true, cadence })
}

/**
 * Carry out Set up's steps in the browser (they ride the bulk save): LINK the
 * checklist the client already has by stamping it with the blueprint's id - the
 * same link "Link existing" makes - or copy the blueprint when nothing the client
 * has stands for it. A row several existing checklists match is left alone.
 */
function runSetUpSteps(
  steps: readonly SetUpStep[],
  clientId: string,
  plans: readonly (SubscriptionPlan | null | undefined)[],
  actions: {
    addChecklistTemplate: (template: Omit<ChecklistTemplate, 'id'>) => unknown
    updateChecklistTemplate: (
      templateId: string,
      updater: (template: ChecklistTemplate) => ChecklistTemplate,
    ) => void
  },
) {
  for (const step of steps) {
    if (step.kind === 'link') {
      actions.updateChecklistTemplate(step.copy.id, (current) => ({
        ...current,
        sourceTemplateId: step.blueprint.id,
      }))
    } else if (step.kind === 'create') {
      actions.addChecklistTemplate(
        cloneTemplateForClient(step.blueprint, clientId, planCadenceFor(step.blueprint.id, plans)),
      )
    }
  }
}

/**
 * "Match plan: Quarterly" (featreq-acdd0c84 B3): owner-only, on each client copy
 * of a plan checklist whose schedule is not the one its plan's "How often" gives
 * a new copy. The server re-syncs it; future due dates move, nothing already
 * generated changes.
 */
function MatchPlanButton({
  copy,
  plan,
  cadence,
}: {
  copy: ChecklistTemplate
  plan: SubscriptionPlan
  cadence: PlanCadence
}) {
  const { matchTemplateToPlanCadence } = useAppContext()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const label = planCadenceLabel(cadence)
  return (
    <>
      <button
        type="button"
        className="secondary-action match-plan-cadence"
        disabled={busy}
        title={`Change this checklist to run ${label.toLowerCase()} like its plan. ${
          cadence === 'quarterly' || cadence === 'annual'
            ? 'The schedule restarts from today (past months are not generated)'
            : 'Future due dates move'
        }; nothing already generated changes.`}
        onClick={async () => {
          setBusy(true)
          setError('')
          try {
            await matchTemplateToPlanCadence(copy.id, plan.id)
          } catch (caught) {
            setError(caught instanceof ApiError ? caught.message : 'Could not match the plan.')
          } finally {
            setBusy(false)
          }
        }}
      >
        Match plan: {label}
      </button>
      {error ? <span className="field-error">{error}</span> : null}
    </>
  )
}

export function PlanChecklistsBody({ client, data }: { client: Client; data: AppData }) {
  const { ownerMode, addChecklistTemplate, updateChecklistTemplate } = useAppContext()
  const [packages, setPackages] = useState<Package[]>([])
  const [loaded, setLoaded] = useState(false)
  // What each group's last Set up did ("2 linked, 1 created."), by group key.
  // (keyed by client too, so a result said for one client never shows on the next)
  const [setUpResults, setSetUpResults] = useState<Record<string, string>>({})
  const resultKey = (groupKey: string) => `${client.id}:${groupKey}`

  // Packages are endpoint-managed (not in AppData), so they are fetched here,
  // the way ApplyPackageField does. The panel paints nothing until the fetch
  // settles, so per-plan groups never flash and then collapse into a package;
  // a failed fetch leaves the per-plan groups, which is what the panel showed
  // before packages existed.
  useEffect(() => {
    if (!ownerMode) return
    let cancelled = false
    void listPackagesRequest()
      .then((rows) => {
        if (!cancelled) setPackages(rows)
      })
      .catch(() => {})
      .then(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [ownerMode])

  // The plans this client is on (planIds chips on the Billing panel).
  const clientPlans = useMemo(
    () =>
      (client.planIds ?? [])
        .map((planId) => data.plans.find((plan) => plan.id === planId))
        .filter((plan): plan is SubscriptionPlan => Boolean(plan)),
    [client.planIds, data.plans],
  )

  // A package covers the client when every plan it combines is on the client;
  // its plans then fold into one group instead of one group per plan
  // (featreq-3ce2d75d). Plans no package covers keep their own group.
  const coveringPackages = useMemo(
    () => packagesForClient(client, packages),
    [client, packages],
  )

  // What each group lists. A package group mirrors the package exactly: only
  // its own checklist set (featreq-3ce2d75d). A plan the package covers gets no
  // group of its own and brings nothing beyond that set, even a checklist it
  // bundles itself; a plan OUTSIDE the package brings its own (featreq-8bdc5ec5).
  // A checklist shows in the first group that lists it, never twice.
  const groups = useMemo(() => {
    const shown = new Set<string>()
    const take = (ids: readonly string[]) => {
      const fresh = ids.filter((id, index) => !shown.has(id) && ids.indexOf(id) === index)
      for (const id of fresh) shown.add(id)
      return fresh
    }
    const result: {
      key: string
      name: string
      kind: 'plan' | 'package'
      templateIds: string[]
      handledElsewhere: boolean
      // The plans a checklist here takes its "How often" from (featreq-acdd0c84):
      // the plan itself, or the package's plans in the package's order.
      plans: SubscriptionPlan[]
    }[] = []
    const covered = new Set<string>()
    for (const pkg of coveringPackages) {
      const own = planTemplates(pkg, data.checklistTemplates).map((template) => template.id)
      for (const planId of pkg.planIds) covered.add(planId)
      const templateIds = take(own)
      result.push({
        key: `pkg-${pkg.id}`,
        name: pkg.name,
        kind: 'package',
        templateIds,
        handledElsewhere: own.length > 0 && templateIds.length === 0,
        plans: pkg.planIds
          .map((planId) => data.plans.find((plan) => plan.id === planId))
          .filter((plan): plan is SubscriptionPlan => Boolean(plan)),
      })
    }
    for (const plan of clientPlans) {
      if (covered.has(plan.id)) continue
      const own = planTemplates(plan, data.checklistTemplates).map((template) => template.id)
      const templateIds = take(own)
      result.push({
        key: plan.id,
        name: plan.name,
        kind: 'plan',
        templateIds,
        handledElsewhere: own.length > 0 && templateIds.length === 0,
        plans: [plan],
      })
    }
    return result
  }, [clientPlans, coveringPackages, data.checklistTemplates, data.plans])

  if (!ownerMode) return null

  if (clientPlans.length === 0 && coveringPackages.length === 0) {
    return (
      <p className="muted-text">
        This client isn&apos;t on any plan yet. Add a plan under{' '}
        <strong>Rate and services</strong> to bundle its checklists here.
      </p>
    )
  }

  // Nothing paints until the packages fetch settles (see the effect above).
  if (!loaded) return null

  // One group, for a plan or a package: the template list, the Set up / Not set
  // up status and the clone are the same for both.
  const renderGroup = ({
    key,
    name,
    kind,
    templateIds,
    handledElsewhere,
    plans: groupPlans,
  }: (typeof groups)[number]) => {
    const source = { templateIds }
    const templates = planTemplates(source, data.checklistTemplates)
    const missing = missingPlanTemplatesForClient(
      source,
      data.checklistTemplates,
      client.id,
      data.checklistTemplates,
    )
    const missingIds = new Set(missing.map((template) => template.id))
    // "Match plan" (featreq-acdd0c84 B3): this client's copies of a blueprint
    // (stamped from it) whose schedule is not the one its plan's "How often"
    // gives a new copy. Only a plan that names a cadence offers it.
    const mismatchedCopies = (blueprint: ChecklistTemplate) => {
      const plan = bundlingPlan(blueprint.id, groupPlans)
      const cadence = plan ? effectivePlanCadence(plan) : 'blueprint'
      if (!plan || cadence === 'blueprint') return []
      return data.checklistTemplates
        .filter(
          (copy) =>
            copy.clientId === client.id &&
            !copy.isStandard &&
            copy.sourceTemplateId === blueprint.id &&
            scheduleDiffers(copy, cadenceSchedule(cadence, blueprint, undefined, copy)),
        )
        .map((copy) => ({ copy, plan, cadence }))
    }
    return (
      <div className="plan-checklists-group" key={key}>
        <div className="plan-checklists-head">
          <strong>{name}</strong>
          {kind === 'package' ? <span className="plan-checklists-kind">Package</span> : null}
          {templates.length > 0 && missing.length > 0 ? (
            <button
              type="button"
              className="secondary-action"
              onClick={() => {
                // Match first: a checklist the client already has stands in for
                // the blueprint (linked, not copied); several that match leave the
                // row Not set up for her to choose; only the rest are copied.
                const steps = planSetUpSteps(uniqueByTitle(missing), client.id, data.checklistTemplates, (blueprint) =>
                  planCadenceFor(blueprint.id, groupPlans),
                )
                if (
                  steps.some((step) => step.kind !== 'create') &&
                  !window.confirm(
                    setUpConfirmText(`Set up ${kind} checklists for ${client.name}?`, steps),
                  )
                ) {
                  return
                }
                runSetUpSteps(steps, client.id, groupPlans, { addChecklistTemplate, updateChecklistTemplate })
                setSetUpResults((previous) => ({ ...previous, [resultKey(key)]: setUpResultText(steps) }))
              }}
            >
              <Plus size={14} /> Set up {kind} checklists ({missing.length})
            </button>
          ) : null}
        </div>
        {setUpResults[resultKey(key)] ? (
          <p className="muted-text" role="status">
            {setUpResults[resultKey(key)]}
          </p>
        ) : null}
        {templates.length === 0 ? (
          <p className="muted-text">
            {handledElsewhere
              ? 'Its checklists are listed above.'
              : `No checklists are bundled with this ${kind} yet.`}
          </p>
        ) : (
          <ul className="plan-checklists-list">
            {templates.map((template) => {
              const isMissing = missingIds.has(template.id)
              return (
                <li className="plan-checklists-row" key={template.id}>
                  <span className="apply-existing-info">
                    <strong>{template.title}</strong>
                    <span className="apply-existing-meta">
                      {getChecklistFrequencyLabel(template.frequency)}
                    </span>
                  </span>
                  <span
                    className={
                      isMissing ? 'plan-checklist-status missing' : 'plan-checklist-status ready'
                    }
                  >
                    {isMissing ? (
                      'Not set up'
                    ) : (
                      <>
                        <Check size={12} /> Set up
                      </>
                    )}
                  </span>
                  {isMissing ? (
                    <LinkExistingChecklist
                      blueprint={template}
                      clientId={client.id}
                      templates={data.checklistTemplates}
                      onLink={(clientTemplateId) =>
                        updateChecklistTemplate(clientTemplateId, (current) => ({
                          ...current,
                          sourceTemplateId: template.id,
                        }))
                      }
                    />
                  ) : (
                    mismatchedCopies(template).map(({ copy, plan, cadence }) => (
                      <MatchPlanButton key={copy.id} copy={copy} plan={plan} cadence={cadence} />
                    ))
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    )
  }

  return (
    <div className="plan-checklists">
      {groups.map(renderGroup)}
    </div>
  )
}

type EstimateHoursField = 'estimatedBookkeeperHours' | 'estimatedAccountantHours' | 'estimatedCfoHours'

export function EstimatedRoleHours({
  client,
  onCommit,
}: {
  client: Client
  onCommit: (patch: Partial<Client>) => void
}) {
  // What is typed in a field before it saves, so the estimate under the fields
  // moves with every keystroke instead of after the autosave. A draft counts
  // only while the saved value it was typed against is still the saved value.
  const [drafts, setDrafts] = useState<
    Partial<Record<EstimateHoursField, { value: number | null; base: number | null }>>
  >({})
  const hoursOf = (field: EstimateHoursField): number | null => {
    const draft = drafts[field]
    const saved = client[field] ?? null
    return draft && draft.base === saved ? draft.value : saved
  }
  const fieldProps = (field: EstimateHoursField) => ({
    value: client[field] ?? null,
    onDraft: (value: number | null) =>
      setDrafts((prev) => ({ ...prev, [field]: { value, base: client[field] ?? null } })),
    onCommit: (next: number | null) => onCommit({ [field]: next ?? undefined }),
  })
  const bookkeeper = hoursOf('estimatedBookkeeperHours') ?? 0
  const accountant = hoursOf('estimatedAccountantHours') ?? 0
  const cfo = hoursOf('estimatedCfoHours') ?? 0
  const total = bookkeeper + accountant + cfo
  return (
    <div className="field full-row estimated-role-hours">
      <span>Estimated monthly hours</span>
      <div className="form-grid two-col">
        <SaveNumberField label="Bookkeeper" step="any" min="0" {...fieldProps('estimatedBookkeeperHours')} />
        <SaveNumberField label="Accountant" step="any" min="0" {...fieldProps('estimatedAccountantHours')} />
        <SaveNumberField label="CFO" step="any" min="0" {...fieldProps('estimatedCfoHours')} />
      </div>
      <small className="field-helper">
        Total: {total} hrs/mo · For planning only — does not affect invoices.
      </small>
      {client.billingMode === 'hourly' || client.billingMode === 'subscription' ? (
        <MonthlyInvoiceEstimate
          client={client}
          hours={{
            estimatedBookkeeperHours: bookkeeper,
            estimatedAccountantHours: accountant,
            estimatedCfoHours: cfo,
          }}
        />
      ) : null}
    </div>
  )
}

/**
 * "Estimated monthly invoice: $X" under the estimated hours of an HOURLY or a
 * MONTHLY client (featreq-a9de307f; Monthly added on Brittany's send-back of
 * 2026-11-01 - a planning figure next to the fixed Monthly rate, same line, same
 * math; Annual stays without one): the hours in the fields above priced at each
 * role's bill rate, through the one helper the Client Recap's estimate uses
 * (lib/hourly-estimate.js), so the two cannot disagree for an Hourly client; a
 * Monthly client's recap quotes the fixed monthly rate instead. Owner-only, like the
 * Hourly rates block it reads from; renders nothing until the rate history has
 * arrived, so a half-loaded list never flashes a wrong figure.
 */
function MonthlyInvoiceEstimate({
  client,
  hours,
}: {
  client: Client
  hours: Record<EstimateHoursField, number>
}) {
  const { data, ownerMode } = useAppContext()
  const [billRateVersions, setBillRateVersions] = useState<BillRateVersion[] | null>(null)
  useEffect(() => {
    if (!ownerMode) return
    const controller = new AbortController()
    void fetchRateVersions(controller.signal)
      .then(({ billRateVersions: rows }) => setBillRateVersions(rows))
      .catch(() => {})
    return () => controller.abort()
  }, [ownerMode])

  if (!ownerMode || billRateVersions === null) return null

  const period = localDateOnly(new Date()).slice(0, 7)
  const estimate = estimatedMonthlyInvoice({
    client: { ...client, ...hours },
    employees: data.employees ?? [],
    billRateVersions,
    period,
    // Same fallback the Client Recap uses: with nobody assigned in a role, whoever
    // logged time on this client this month prices it.
    loggedEmployeeIds: (data.timeEntries ?? [])
      .filter((entry) => !isEmployeeReview(entry) && entry.clientId === client.id && entry.date.startsWith(period))
      .map((entry) => entry.employeeId),
  })
  if (estimate.basis === 'none') {
    return (
      <p className="muted-text">
        Estimated monthly invoice: set hourly rates on the Team page and assign this client&rsquo;s
        team first.
      </p>
    )
  }
  // Hours but not one rate to price them: a $0.00 headline would be a lie.
  if (estimate.unrated.length > 0 && estimate.total === 0) {
    const roles = estimate.unrated.join(' and ')
    const who = estimate.unrated.length === 1 ? `a ${estimate.unrated[0]}-tier person` : 'someone in those tiers'
    return (
      <p className="muted-text">
        Estimated monthly invoice: no rate for the {roles} hours; assign {who} or set rates.
      </p>
    )
  }
  // Bookkeeper first, as the fields above read; a role with no hours is named
  // with 0 h and no rate.
  const breakdown = [...estimate.tiers]
    .reverse()
    .map((row) => {
      const name = row.tier === 'CFO' ? 'CFO' : row.tier.toLowerCase()
      if (row.hours > 0) {
        return row.rate === null
          ? `${name} ${row.hours} h × no rate`
          : `${name} ${row.hours} h × ${currency.format(row.rate)}`
      }
      return `${name} 0 h`
    })
    .join(' + ')
  return (
    <div className="estimated-invoice">
      <strong>Estimated monthly invoice: {currency.format(estimate.total)}</strong>
      <small className="field-helper">{breakdown}</small>
      {estimate.unrated.length > 0 ? (
        <small className="field-helper">
          (not counted: no rate for the {estimate.unrated.join(' and ')}{' '}
          {estimate.unrated.length === 1 ? 'role' : 'roles'}; assign someone or set rates)
        </small>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Branding + invoice settings                                                */
/* -------------------------------------------------------------------------- */

function BrandingSectionBody({
  client,
  onCommit,
}: {
  client: Client
  onCommit: (patch: Partial<Client>) => void
}) {
  return (
    <div className="form-grid two-col">
      <SaveTextField
        label="Logo URL"
        onCommit={(value) => onCommit({ logoUrl: value })}
        placeholder="https://..."
        value={client.logoUrl ?? ''}
      />
      <div className="logo-preview">
        {isSafeImageSrc(client.logoUrl) ? (
          <img alt={`${client.name} logo`} src={client.logoUrl} />
        ) : (
          <span className="muted-text">No logo set. Paste a public image URL.</span>
        )}
      </div>
    </div>
  )
}

/**
 * "Note on every invoice": the text that starts the note to the client on every
 * NEW invoice for this client (featreq-459bdfc2 item 7). Saved through its own
 * endpoint - the bulk workspace save never carries it - and only after the
 * server accepts it does the page's copy of the client change.
 */
function InvoiceNoteField({
  client,
  onCommit,
}: {
  client: Client
  onCommit: (patch: Partial<Client>) => void
}) {
  const [error, setError] = useState('')
  const keep = async (value: string) => {
    setError('')
    try {
      const updated = await setClientInvoiceNote(client.id, value)
      onCommit({ invoiceNote: updated.invoiceNote ?? null })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that note.')
    }
  }
  return (
    <>
      <SaveTextareaField
        maxLength={INVOICE_NOTE_MAX_LENGTH}
        label="Note on every invoice"
        helper="Starts the note to the client on every new invoice for this client. Invoices already created keep their own note. Leave it empty for none."
        onCommit={(value) => void keep(value)}
        value={client.invoiceNote ?? ''}
      />
      {error ? (
        <p className="auth-error full-row" role="alert">
          {error}
        </p>
      ) : null}
    </>
  )
}

/**
 * "Generate the invoice but never email it" (Rivercity). Exported for its own
 * test for the same reason `InvoiceSettingsSectionBody` is. The invoice is still
 * generated, reviewed and tracked here; only the email (and so the Send button
 * and the payment link) goes away, and Mark reviewed marks it sent instead.
 */
export function InvoiceDeliverySectionBody({
  client,
  onCommit,
}: {
  client: Client
  onCommit: (patch: Partial<Client>) => void
}) {
  return (
    <div className="form-grid two-col">
      <SaveToggleField
        checked={client.invoiceNoEmail ?? false}
        description="The invoice is still generated here and reviewed like any other, but it is never emailed. There is no Send button or payment link, and Mark reviewed marks it sent without an email. Use it for a client you deliver invoices to outside the app."
        label="Generate the invoice but never email it"
        onChange={(value) => onCommit({ invoiceNoEmail: value })}
      />
    </div>
  )
}

/**
 * "Billing period": a subscription client who pays every N months while still
 * getting a monthly invoice (stage 2 of credit-on-account-and-billing-period).
 * "Bill every [N] month(s), starting [month]": N is a free whole number 1..24 (1 is
 * monthly, as always) and the first month of a period is required when N is above 1.
 * Saved through the page's `onCommit` like any other client field; nothing is saved
 * while the pair is invalid, and the reason is said out loud. Exported for its own
 * test, like `InvoiceDeliverySectionBody`. Hourly clients and the old annual mode
 * have no card.
 */
export function BillingPeriodSectionBody({
  client,
  onCommit,
  today = localDateOnly(),
}: {
  client: Client
  onCommit: (patch: Partial<Client>) => void
  today?: string
}) {
  const savedMonths = String(normalizeBillingPeriodMonths(client.billingPeriodMonths))
  const savedAnchor = normalizePeriodAnchorMonth(client.periodAnchorMonth) ?? ''
  const [months, setMonths] = useState(savedMonths)
  const [anchor, setAnchor] = useState(savedAnchor)
  // After a change that bills a month twice (M-7): the sentence, keyed to the pair it was
  // said about, so it goes away the moment the saved period is anything else.
  const [warning, setWarning] = useState<{ key: string; text: string } | null>(null)
  // The period as it was when this card opened for this client (N-6). Each field saves on
  // its own, so comparing against the LAST SAVED pair would miss a double bill built in
  // two steps ("every 2", then "start October"); the warning compares against this.
  const [opened, setOpened] = useState({ id: client.id, months: savedMonths, anchor: savedAnchor })
  if (opened.id !== client.id) setOpened({ id: client.id, months: savedMonths, anchor: savedAnchor })
  const { state, flash } = useSaveFlash()
  // Another client, or a saved value that changed elsewhere, resets what is on screen
  // (adjusted while rendering, not in an effect).
  const savedKey = `${client.id}|${savedMonths}|${savedAnchor}`
  const [seenKey, setSeenKey] = useState(savedKey)
  if (seenKey !== savedKey) {
    setSeenKey(savedKey)
    setMonths(savedMonths)
    setAnchor(savedAnchor)
  }

  // Billing masters and their subs have no billing period in v1 (credit belongs to the master that pays).
  if (client.billingMode !== 'subscription' || client.isBillingMaster || client.billToClientId) return null

  const check = validateBillingPeriod({ months, anchor })
  // Commit only a valid pair that changes something. Going back to 1 clears the
  // start (monthly has none); a start picked while still monthly is kept on screen
  // and saved with the count.
  const save = (nextMonths: string, nextAnchor: string) => {
    if (!validateBillingPeriod({ months: nextMonths, anchor: nextAnchor }).ok) return
    const count = Number(nextMonths)
    const nextSaved = count > 1 ? nextAnchor : ''
    if (String(count) === savedMonths && nextSaved === savedAnchor) return
    const text = periodChangeWarning({
      from: { months: opened.months, anchor: opened.anchor },
      to: { months: count, anchor: nextSaved },
      today,
    })
    setWarning(text ? { key: `${client.id}|${count}|${nextSaved}`, text } : null)
    onCommit({ billingPeriodMonths: count, periodAnchorMonth: count > 1 ? nextAnchor : null })
    if (count === 1) setAnchor('')
    flash()
  }
  return (
    <div className="form-grid two-col">
      <label className="field">
        <span className="field-label-row">
          Bill every
          <SaveBadge state={state} />
        </span>
        <span className="billing-period-months">
          <input
            className="input"
            type="number"
            min="1"
            max={BILLING_PERIOD_MAX_MONTHS}
            step="1"
            value={months}
            onChange={(event) => setMonths(event.target.value)}
            onBlur={() => save(months, anchor)}
          />{' '}
          <span>{months === '1' ? 'month' : 'months'}</span>
        </span>
        <small className="field-helper">1 is monthly, as always. Any whole number up to 24.</small>
      </label>
      <label className="field">
        <span className="field-label-row">Starting</span>
        <input
          className="input"
          type="month"
          value={anchor}
          onChange={(event) => {
            setAnchor(event.target.value)
            save(months, event.target.value)
          }}
        />
        <small className="field-helper">The first month of a period.</small>
      </label>
      {check.ok ? (
        <p className="muted-text full-row">
          {billingPeriodSentence({ months, anchor, today })}
        </p>
      ) : (
        <p className="auth-error full-row" role="alert">
          {check.message}
        </p>
      )}
      {warning && warning.key === savedKey ? (
        <p className="auth-error full-row" role="status">
          {warning.text}
        </p>
      ) : null}
      {Number(client.monthlyRate) > 0 ? null : (
        <p className="muted-text full-row">
          A billing period needs a monthly rate above $0 to take effect.
        </p>
      )}
    </div>
  )
}

// Exported for its own test, exactly as `MasterInvoiceRecipientBody` is: the
// toggles here decide whether a client is billed at all, and rendering the whole
// page to reach them would test the page instead.
export function InvoiceSettingsSectionBody({
  client,
  onCommit,
}: {
  client: Client
  onCommit: (patch: Partial<Client>) => void
}) {
  return (
    <div className="form-grid two-col">
      <SaveTextField
        label="Payment terms"
        onCommit={(value) => onCommit({ paymentTerms: value })}
        placeholder='e.g. "Net 30" or "Due on receipt"'
        value={client.paymentTerms ?? ''}
      />
      <SaveTextField
        label="QuickBooks 'Pay Now' link"
        helper="Paste the public payment URL from QuickBooks. Will appear as a Pay button on each invoice."
        onCommit={(value) => onCommit({ quickbooksPayUrl: value })}
        placeholder="https://quickbooks.intuit.com/payments/..."
        value={client.quickbooksPayUrl ?? ''}
      />
      <SaveTextareaField
        label="Invoice footer note"
        onCommit={(value) => onCommit({ footerNote: value })}
        value={client.footerNote ?? ''}
      />
      <InvoiceNoteField client={client} onCommit={onCommit} />
      {/* Her control, and the whole of featreq-…: off unless she turns it on,
          and then at the level of detail she picks. The lines this adds are
          informational — they never change what the client owes — so there is
          no confirm and no warning here; the worst it can do is say too much. */}
      <SaveSelectField
        label="Time breakdown on the invoice"
        value={normalizeTimeBreakdownMode(client.invoiceTimeBreakdownMode)}
        onCommit={(value) =>
          onCommit({ invoiceTimeBreakdownMode: value as TimeBreakdownMode })
        }
        options={[
          { value: 'off', label: 'Off — no time on the invoice' },
          { value: 'person', label: 'One line per person (total hours)' },
          { value: 'day', label: 'Per person, per day' },
          { value: 'week', label: 'Per person, per week' },
          { value: 'entry', label: 'Every entry for the month' },
        ]}
      />
      {normalizeTimeBreakdownMode(client.invoiceTimeBreakdownMode) !== 'off' ? (
        <SaveToggleField
          checked={client.invoiceTimeBreakdownAmounts ?? false}
          description="Add what each line of time was worth. It is shown for information only — the invoice total does not change."
          label="Show amounts on the breakdown"
          onChange={(value) => onCommit({ invoiceTimeBreakdownAmounts: value })}
        />
      ) : null}
      <SaveToggleField
        checked={client.invoiceHideInternalHours ?? true}
        description="Hide non-billable rows from the invoice."
        label="Hide internal hours"
        onChange={(value) => onCommit({ invoiceHideInternalHours: value })}
      />
      <SaveToggleField
        checked={client.invoiceGroupByCategory ?? false}
        description="Group line items by work-type category with subtotals."
        label="Group by category"
        onChange={(value) => onCommit({ invoiceGroupByCategory: value })}
      />
      {/* Off for everyone until someone turns it on for one client. Bank
          transfer stays the default and the no-fee channel either way. */}
      <SaveToggleField
        checked={client.cardPaymentsEnabled ?? false}
        description="Also offer a card option in the emailed invoice. The client pays the card processing fee, so the firm still receives the invoice total in full."
        label="Pay by card"
        onChange={(value) => onCommit({ cardPaymentsEnabled: value })}
      />
      {/* The whole of featreq-006f12f6. On, this client leaves the platform's
          billing entirely: nothing is generated for them, nothing can be sent,
          and no payment link exists — they keep whatever method they were on. */}
      <SaveToggleField
        checked={client.platformInvoicingOptOut ?? false}
        description="No invoices are generated or sent for this client here; they are billed outside the app."
        label="Opt out of platform invoicing"
        onChange={(value) => onCommit({ platformInvoicingOptOut: value })}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Chip field (multi-select with its own Saved badge)                         */
/* -------------------------------------------------------------------------- */

function ChipField({
  label,
  selectedIds,
  options,
  onCommit,
  addLabel,
  emptyHelper,
}: {
  label: string
  selectedIds: string[]
  options: Array<{ id: string; label: string }>
  onCommit: (nextIds: string[]) => void
  addLabel: string
  emptyHelper: string
}) {
  const { state, flash } = useSaveFlash()
  return (
    <div className="field full-row">
      <span className="field-label-row">
        {label}
        <SaveBadge state={state} />
      </span>
      <ChipMultiSelect
        selectedIds={selectedIds}
        options={options}
        onChange={(nextIds) => {
          onCommit(nextIds)
          flash()
        }}
        addLabel={addLabel}
        emptyHelper={emptyHelper}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Read-only sections (checklists, activity)                                  */
/* -------------------------------------------------------------------------- */

export function ActiveChecklistsBody({ client, data }: { client: Client; data: AppData }) {
  const {
    activeEmployeeId,
    role,
    ownerMode,
    visibleChecklists,
    addSubItem,
    addSubSubItem,
    bulkAddChecklistItems,
    deleteChecklist,
    deleteChecklistItem,
    removeSubItem,
    removeSubSubItem,
    reorderChecklistItems,
    setChecklistViewers,
    toggleChecklistItem,
    toggleSubItem,
    toggleSubSubItem,
    updateChecklistItem,
    updateSubItemWaiting,
  } = useAppContext()
  const [dueThisMonthOnly, setDueThisMonthOnly] = useState(false)
  const today = localDateOnly()
  // "Work in flight" = currently active checklists only. A checklist whose
  // every item is done (status 'Done') is finished, not in flight, so it's
  // excluded here. Overdue / In progress / Not started all remain. Shared with
  // the Checklists tab's count so the two can't disagree.
  //
  // Sourced from `visibleChecklists`, NOT `data.checklists`: on a client two
  // people share, `data.checklists` carries both of their tasks (that read
  // scope is deliberate), so this panel used to hand a bookkeeper a fully
  // editable card for a colleague's active checklist. `visibleChecklists` is
  // the same "mine" set the Checklists tab's In-progress list uses — owners
  // still get everything.
  const checklists = sortChecklists(
    activeChecklistsForClient(visibleChecklists, client.id, today),
  )

  // "Due this month": a checklist's effective due = its dueDate (same field the
  // page already shows). Count is computed regardless so the label is accurate.
  const dueThisMonthCount = checklists.filter((entry) =>
    isDueThisMonth(entry.dueDate, today),
  ).length
  const shownChecklists = dueThisMonthOnly
    ? checklists.filter((entry) => isDueThisMonth(entry.dueDate, today))
    : checklists

  // The notes attached to the cards below, fetched ONCE for all of them. Keyed
  // on every checklist of the client, not the "due this month" subset, so
  // flipping that toggle does not refetch.
  const attachedNotesFor = useAttachedClientNotes(
    checklists.filter((entry) => !entry.projected).map((entry) => entry.id),
  )

  if (checklists.length === 0) {
    // For staff this is now a statement about THEM, not the client — a
    // colleague may well have live work here that is none of their business.
    return (
      <p className="muted-text">
        {ownerMode ? 'No active checklists for this client.' : 'No active task at this time'}
      </p>
    )
  }

  // Full editable checklist cards — the same editor as the Checklists tab, so
  // an owner can toggle/add/reorder items and edit details right here.
  return (
    <div>
      <div className="client-checklist-toolbar">
        <label className="inline-toggle">
          <input
            type="checkbox"
            checked={dueThisMonthOnly}
            onChange={(event) => setDueThisMonthOnly(event.target.checked)}
          />
          Due this month
        </label>
        <span className="muted-text">
          {dueThisMonthCount} due this month
        </span>
      </div>
      {shownChecklists.length === 0 ? (
        <p className="muted-text">No active checklists due this month.</p>
      ) : (
        <div className="client-checklist-cards">
          {shownChecklists.map((checklist) => (
        <ChecklistCard
          key={checklist.id}
          activeEmployeeId={activeEmployeeId}
          checklist={checklist}
          stageName={stageNameFor(data.checklistTemplates, checklist)}
          clients={data.clients}
          employees={data.employees}
          focused={false}
          focusRef={null}
          hideClientName
          onAddSubItem={addSubItem}
          onAddSubSubItem={addSubSubItem}
          onBulkAddItems={bulkAddChecklistItems}
          onDeleteChecklist={deleteChecklist}
          onDeleteItem={deleteChecklistItem}
          onRemoveSubItem={removeSubItem}
          onRemoveSubSubItem={removeSubSubItem}
          onReorderItems={reorderChecklistItems}
          onSetViewers={setChecklistViewers}
          onToggle={toggleChecklistItem}
          onToggleSubItem={toggleSubItem}
          onUpdateSubItemWaiting={updateSubItemWaiting}
          onToggleSubSubItem={toggleSubSubItem}
          onUpdateItem={updateChecklistItem}
          ownerMode={ownerMode}
          role={role}
          timeEntries={data.timeEntries}
          attachedNotes={attachedNotesFor(checklist.id)}
        />
          ))}
        </div>
      )}
    </div>
  )
}

const SIMPLE_FREQUENCIES: ChecklistFrequency[] = [
  'daily',
  'weekly',
  'biweekly',
  'monthly',
  'quarterly',
  'annually',
]

// Pick an existing recurring checklist (a standard blueprint, or one already
// set up on another client) and copy it onto this client.
function ApplyExistingTemplateModal({
  client,
  clients,
  templates,
  onApply,
  onClose,
}: {
  client: Client
  clients: Client[]
  templates: ChecklistTemplate[]
  onApply: (
    templateId: string,
    payload: { clientId: string; firstDueDate?: string; frequency?: string },
  ) => Promise<void>
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  // Offer standard blueprints plus templates from OTHER clients. Templates
  // already on this client are skipped (she already has them). A retired
  // client's templates are never offered for new work (featreq-60f24838) —
  // standard blueprints aren't tied to a client, so they're untouched.
  const pickable = useMemo(() => {
    const inactiveIds = inactiveClientIdSet(clients)
    return templates
      .filter(
        (template) =>
          template.isStandard ||
          (template.clientId !== client.id && !inactiveIds.has(template.clientId)),
      )
      .slice()
      .sort((a, b) => a.title.localeCompare(b.title))
  }, [templates, client.id, clients])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return pickable
    return pickable.filter((template) => template.title.toLowerCase().includes(q))
  }, [pickable, query])

  const apply = async (templateId: string) => {
    setBusyId(templateId)
    setError('')
    try {
      await onApply(templateId, { clientId: client.id })
      onClose()
    } catch {
      setError('Could not add that checklist — please try again.')
      setBusyId(null)
    }
  }

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Add an existing recurring checklist"
      >
        <div className="modal-body">
          <h2 className="modal-title">Add an existing recurring checklist</h2>
          <p className="modal-intro">
            Pick a recurring checklist you&apos;ve already created. A copy is added to{' '}
            <strong>{client.name}</strong> — editing it here won&apos;t change the original.
          </p>
          <label className="field">
            <input
              aria-label="Search existing recurring checklists"
              className="input"
              type="search"
              placeholder="Search by name…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {filtered.length === 0 ? (
            <p className="muted-text">
              {pickable.length === 0
                ? "You haven't created any recurring checklists to reuse yet."
                : `No matches for “${query.trim()}”.`}
            </p>
          ) : (
            <ul className="apply-existing-list">
              {filtered.map((template) => (
                <li className="apply-existing-row" key={template.id}>
                  <div className="apply-existing-info">
                    <strong>{template.title}</strong>
                    <span className="apply-existing-meta">
                      {getChecklistFrequencyLabel(template.frequency)} ·{' '}
                      {template.isStandard
                        ? 'Standard blueprint'
                        : `From ${clientName(clients, template.clientId)}`}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="primary-action"
                    disabled={busyId !== null}
                    onClick={() => void apply(template.id)}
                  >
                    {busyId === template.id ? 'Adding…' : 'Add'}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error ? <p className="auth-error">{error}</p> : null}
          <div className="button-row">
            <button type="button" className="secondary-action" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function RecurringChecklistsBody({ client, data }: { client: Client; data: AppData }) {
  const {
    role,
    activeEmployeeId,
    ownerMode,
    previewMode,
    addChecklistTemplate,
    createChecklist,
    generateChecklistFromTemplate,
    updateChecklistTemplate,
    applyTemplateToClient,
  } = useAppContext()
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  // Why "Start the first one now" did not start anything.
  const startFirstNote = useStartFirstNote(data.checklists)
  const [picking, setPicking] = useState(false)

  // START NOW (featreq-1e29020b). Her words: "Need a way for Lisa and Allison to
  // start now on checklist they are on that do not populate". Nothing was
  // failing to populate: a repeating task's checklist only appears a few days
  // before it is due, so until then there is nothing to open. This starts the
  // next one early - for anyone who can see the client, since that is the rule
  // the server applies. Offered only while the repeating task has NO open
  // checklist: with one open there is already something to work on.
  const [startAsking, setStartAsking] = useState<string | null>(null)
  const [startBusy, setStartBusy] = useState(false)
  const [startResult, setStartResult] = useState<{
    text: string
    checklistId?: string
    failed?: boolean
  } | null>(null)
  const openTemplateIds = useMemo(
    () =>
      new Set(
        data.checklists
          .filter(
            (checklist) =>
              checklist.templateId &&
              checklist.clientId === client.id &&
              !checklist.deletedAt &&
              !checklist.skippedAt &&
              !checklist.pushedToChecklistId &&
              !isChecklistComplete(checklist),
          )
          .map((checklist) => checklist.templateId as string),
      ),
    [data.checklists, client.id],
  )
  const startNext = async (template: ChecklistTemplate) => {
    setStartBusy(true)
    setStartResult(null)
    try {
      // When somebody else started it a moment earlier the server hands back
      // theirs; "is started" is true either way.
      const created = await generateChecklistFromTemplate(template.id, { next: true })
      if (created) {
        setStartResult({
          text: `${created.title} is started, due ${shortDate.format(new Date(`${created.dueDate}T12:00:00`))}.`,
          checklistId: created.id,
        })
      }
    } catch (error) {
      const reason = error instanceof Error && error.message ? ` ${error.message}` : ''
      setStartResult({ text: `${template.title} could not be started.${reason}`, failed: true })
    } finally {
      setStartBusy(false)
      setStartAsking(null)
    }
  }

  // Every client-bound recurring template targeting this client. Standard
  // (client-agnostic) blueprints are excluded — they never belong to a client.
  const templates = useMemo(
    () =>
      data.checklistTemplates
        .filter((template) => !template.isStandard && template.clientId === client.id)
        .slice()
        .sort((a, b) => a.title.localeCompare(b.title)),
    [data.checklistTemplates, client.id],
  )

  // Read-only projection of the recurring instances coming up for THIS client
  // over the next ~2 months — the same engine the Board/Gantt use (pure, never
  // persisted). Lets a team member see what's on the way, not just the recipes.
  const today = localDateOnly()
  const upcoming = useMemo(
    () =>
      projectUpcomingChecklists(data, {
        fromDateOnly: today,
        horizonEndDateOnly: addDays(today, 60),
      })
        .filter((ghost) => ghost.clientId === client.id)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [data, client.id, today],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return templates
    return templates.filter((template) => {
      const freq = getChecklistFrequencyLabel(template.frequency).toLowerCase()
      const assignee = employeeName(data.employees, template.assigneeId).toLowerCase()
      return (
        template.title.toLowerCase().includes(q) || freq.includes(q) || assignee.includes(q)
      )
    })
  }, [templates, query, data.employees])

  // Mirrors the Checklists page: create the template (bulk-saved) and, when
  // "start the first one now" is chosen, also materialize a Stage-1 instance.
  const handleCreateRepeating = async (
    template: Omit<ChecklistTemplate, 'id'>,
    startFirstNow: boolean,
  ) => {
    const { id, createdAt, saved } = addChecklistTemplate(template)
    setAdding(false)
    startFirstNote.dismiss()
    // The recipe's REAL Step 1, never a one-off copy (featreq-8b54d117).
    if (!startFirstNow) return
    const result = await startFirstRecipeStep({
      template: { ...template, createdAt },
      templateId: id,
      saved,
      generate: generateChecklistFromTemplate,
    })
    if (result && 'note' in result) startFirstNote.show(id, result.note)
  }

  // A retired client's existing recipes stay listed below (they are history,
  // and they come back live the moment the client is reactivated) — but there
  // is no point authoring a new one that the materializer will skip.
  const retired = isInactiveClient(client)
  // Start now: a repeating task the schedule itself WOULD run - on, for an
  // active client, its first step holding tasks, months or a Next due date set,
  // a one-year schedule not used up (`evaluateRecurringTemplate`, the same rule
  // the schedule follows) - with nothing of it open. Starting early is only
  // ever "what is coming, sooner". Not in preview, which is read-only.
  const canStartNow = (template: ChecklistTemplate) =>
    !previewMode &&
    !retired &&
    !openTemplateIds.has(template.id) &&
    evaluateRecurringTemplate(ensureTemplateStages(template), {
      clientStage: client.lifecycleStage,
    }).reason === null
  const firstUpcomingIds = new Set<string>()
  {
    const seen = new Set<string>()
    for (const ghost of upcoming) {
      if (!ghost.templateId || seen.has(ghost.templateId)) continue
      seen.add(ghost.templateId)
      firstUpcomingIds.add(ghost.id)
    }
  }

  return (
    <>
      {ownerMode && !adding && !retired ? (
        <div className="recurring-add-row">
          <button type="button" className="primary-action" onClick={() => setAdding(true)}>
            <Plus size={14} /> Add recurring checklist
          </button>
          <button type="button" className="secondary-action" onClick={() => setPicking(true)}>
            <Copy size={14} /> Add from existing
          </button>
        </div>
      ) : null}
      {retired ? (
        <p className="muted-text">
          This client is inactive, so no new checklists are generated for them. Their recipes are
          kept below and resume if the client is reactivated.
        </p>
      ) : null}

      {ownerMode && picking ? (
        <ApplyExistingTemplateModal
          client={client}
          clients={data.clients}
          templates={data.checklistTemplates}
          onApply={applyTemplateToClient}
          onClose={() => setPicking(false)}
        />
      ) : null}

      {ownerMode && adding ? (
        <NewTaskForm
          mode="repeating"
          activeEmployeeId={activeEmployeeId}
          clients={[client]}
          employees={data.employees}
          role={role}
          onCancel={() => setAdding(false)}
          onCreateOneTime={async (payload) => {
            await createChecklist(payload)
          }}
          onCreateRepeating={handleCreateRepeating}
        />
      ) : null}
      {startFirstNote.text ? (
        <p className="series-scope-text" role="status">
          {startFirstNote.text}{' '}
          <button type="button" className="link-action" onClick={startFirstNote.dismiss}>
            Dismiss
          </button>
        </p>
      ) : null}

      {startResult ? (
        <p className={startResult.failed ? 'auth-error' : 'series-scope-text'} role="status">
          {startResult.text}{' '}
          {startResult.checklistId ? (
            <Link
              className="active-checklist-link"
              to={`/checklists?focus=${encodeURIComponent(startResult.checklistId)}`}
            >
              Open it
            </Link>
          ) : null}{' '}
          <button type="button" className="link-action" onClick={() => setStartResult(null)}>
            Dismiss
          </button>
        </p>
      ) : null}

      {templates.length === 0 ? (
        <p className="muted-text">No recurring checklists assigned to this client yet.</p>
      ) : (
        <>
          <label className="field" style={{ margin: '12px 0' }}>
            <input
              aria-label="Search recurring checklists"
              className="input"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by name, frequency, or assignee…"
              type="search"
              value={query}
            />
          </label>
          {filtered.length === 0 ? (
            <p className="muted-text">No recurring checklists match “{query.trim()}”.</p>
          ) : (
            <ul className="active-checklist-list">
              {filtered.map((template) => (
                <RecurringTemplateRow
                  key={template.id}
                  template={template}
                  employees={data.employees}
                  canEdit={ownerMode}
                  onUpdate={updateChecklistTemplate}
                  startNow={
                    canStartNow(template)
                      ? {
                          asking: startAsking === template.id,
                          busy: startBusy,
                          onAsk: () => setStartAsking(template.id),
                          onCancel: () => setStartAsking(null),
                          onStart: () => void startNext(template),
                        }
                      : undefined
                  }
                />
              ))}
            </ul>
          )}
        </>
      )}

      {upcoming.length > 0 ? (
        <div className="recurring-upcoming">
          <h3 className="mini-heading">Upcoming (next 60 days)</h3>
          <ul className="active-checklist-list">
            {upcoming.map((ghost) => {
              // Only the NEXT one of each repeating task can be started: the
              // server starts the next on the schedule, whichever row is clicked.
              const recipe = firstUpcomingIds.has(ghost.id)
                ? templates.find((template) => template.id === ghost.templateId)
                : undefined
              const startable = recipe && canStartNow(recipe) ? recipe : undefined
              return (
                <li key={ghost.id} className="active-checklist-row">
                  <div className="active-checklist-main">
                    <strong>{ghost.title}</strong>
                    <span className="upcoming-badge">Upcoming</span>
                  </div>
                  <div className="active-checklist-meta">
                    <span>Due {shortDate.format(new Date(`${ghost.dueDate}T12:00:00`))}</span>
                    <span>{employeeName(data.employees, ghost.assigneeId)}</span>
                    {startable ? (
                      <StartNowControl
                        asking={startAsking === `upcoming:${startable.id}`}
                        busy={startBusy}
                        onAsk={() => setStartAsking(`upcoming:${startable.id}`)}
                        onCancel={() => setStartAsking(null)}
                        onStart={() => void startNext(startable)}
                      />
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
    </>
  )
}

type StartNowProps = {
  /** The "are you sure" step is showing. */
  asking: boolean
  busy: boolean
  onAsk: () => void
  onCancel: () => void
  onStart: () => void
}

/**
 * "Start now" with one confirming step: starting makes a real checklist and
 * tells whoever it is assigned to, and a team member cannot delete it again
 * without the owner, so a stray click should not be enough.
 */
function StartNowControl({ asking, busy, onAsk, onCancel, onStart }: StartNowProps) {
  if (!asking) {
    return (
      <button
        type="button"
        className="active-checklist-link recurring-edit-btn"
        title="Start the next checklist of this repeating task now, instead of waiting for it to appear"
        onClick={onAsk}
      >
        Start now
      </button>
    )
  }
  return (
    <span className="recurring-start-now" role="group" aria-label="Start the next checklist now">
      Start the next one now?{' '}
      <button type="button" className="primary-action" disabled={busy} onClick={onStart}>
        {busy ? 'Starting…' : 'Yes, start it'}
      </button>{' '}
      <button type="button" className="link-action" disabled={busy} onClick={onCancel}>
        Cancel
      </button>
    </span>
  )
}

function RecurringTemplateRow({
  template,
  employees,
  canEdit,
  onUpdate,
  startNow,
}: {
  template: ChecklistTemplate
  employees: Employee[]
  canEdit: boolean
  onUpdate: (
    templateId: string,
    updater: (template: ChecklistTemplate) => ChecklistTemplate,
    openReview?: boolean,
  ) => void
  /** Present when the next checklist of this repeating task can be started early. */
  startNow?: StartNowProps
}) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(template.title)
  const [assigneeId, setAssigneeId] = useState(template.assigneeId)
  const [frequency, setFrequency] = useState<ChecklistFrequency>(template.frequency)
  const jumpTo = `/checklists?focusTemplate=${encodeURIComponent(template.id)}`

  const openEditor = () => {
    setTitle(template.title)
    setAssigneeId(template.assigneeId)
    setFrequency(template.frequency)
    setEditing(true)
  }
  const save = () => {
    onUpdate(template.id, (current) => ({
      ...current,
      title: title.trim() || current.title,
      assigneeId,
      frequency,
    }), true)
    setEditing(false)
  }

  if (editing) {
    return (
      <li className="active-checklist-row recurring-edit-row">
        <input
          className="input"
          aria-label="Checklist name"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <div className="recurring-edit-fields">
          <label className="field">
            <span>Assignee</span>
            <select
              className="input"
              value={assigneeId}
              onChange={(event) => setAssigneeId(event.target.value)}
            >
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Frequency</span>
            <select
              className="input"
              value={frequency}
              onChange={(event) => setFrequency(event.target.value as ChecklistFrequency)}
            >
              {template.frequency === 'specific-months' ? (
                <option value="specific-months">Specific months (edit on Checklists)</option>
              ) : null}
              {SIMPLE_FREQUENCIES.map((freq) => (
                <option key={freq} value={freq}>
                  {getChecklistFrequencyLabel(freq)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="button-row">
          <button type="button" className="primary-action" onClick={save}>
            Save
          </button>
          <button type="button" className="secondary-action" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      </li>
    )
  }

  return (
    <li className="active-checklist-row">
      <div className="active-checklist-main">
        {/* The title links to the full editor on the Checklists page, which is
            owner-only — so staff get plain text (no dead-end link). */}
        {canEdit ? (
          <Link to={jumpTo} className="active-checklist-link">
            <strong>{template.title}</strong>
          </Link>
        ) : (
          <strong>{template.title}</strong>
        )}
        {canEdit ? (
          <button
            type="button"
            className={
              template.active
                ? 'repeating-task-toggle-pill on'
                : 'repeating-task-toggle-pill off'
            }
            title="Turn this recurring checklist on or off"
            onClick={() =>
              onUpdate(template.id, (current) => ({ ...current, active: !current.active }))
            }
          >
            {template.active ? 'On' : 'Off'}
          </button>
        ) : (
          <span
            className={
              template.active
                ? 'repeating-task-toggle-pill on'
                : 'repeating-task-toggle-pill off'
            }
          >
            {template.active ? 'On' : 'Off'}
          </span>
        )}
      </div>
      <div className="active-checklist-meta">
        <span>Assignee: {employeeName(employees, template.assigneeId)}</span>
        <span>{getChecklistFrequencyLabel(template.frequency)}</span>
        {startNow ? <StartNowControl {...startNow} /> : null}
        {canEdit ? (
          <button type="button" className="active-checklist-link recurring-edit-btn" onClick={openEditor}>
            <Pencil size={12} style={{ verticalAlign: 'middle' }} /> Edit
          </button>
        ) : null}
        {/* "Items" jumps to the owner-only editor — owners only; staff see the
            actual steps on the generated checklists in "Active checklists". */}
        {canEdit ? (
          <Link to={jumpTo} className="active-checklist-link">
            Items <ExternalLink size={12} style={{ verticalAlign: 'middle' }} />
          </Link>
        ) : null}
      </div>
    </li>
  )
}
