import {
  AlertTriangle,
  CalendarDays,
  CircleDollarSign,
  Clock3,
  ListChecks,
  Menu,
  X,
  ShieldCheck,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { canLeaveScope, useScopePending } from '../lib/scopeNavigation'
import { useAppContext } from '../AppContext'
import {
  formatDecimalHours,
  getBillingPeriodLabel,
  isInBillingPeriod,
  isSafeImageSrc,
} from '../lib/utils'
import { ConversationProvider } from '@elevenlabs/react'
import { AssistantPanel } from './AssistantPanel'
import { DesktopAppButton } from './DesktopAppButton'
import { NotificationBell } from './NotificationBell'
import { QuickFeedback } from './QuickFeedback'
import './OwnerPhoneTools.css'
import { SummaryItem } from './SummaryItem'
import './staff-workspace-summary.css'
import { TopbarTimer } from './TopbarTimer'
import { navItems, navSections, type NavItem } from './navItems'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import './AppLayoutNavigation.css'
import './ResponsiveWorkControls.css'

// Who the user should contact when the app can't save. Surfaced in the big
// red "not connected" alarm so Brittany knows exactly who to reach out to
// (Alex owns/maintains the app).
const SUPPORT_CONTACT_NAME = 'Alex'
const SUPPORT_CONTACT_EMAIL = 'asoalexander@gmail.com'

export function AppLayout() {
  const {
    sessionUser,
    ownerMode,
    previewMode,
    effectiveUser,
    setPreviewUserId,
    visibleClients,
    visibleEntries,
    visibleChecklists,
    billingPeriod,
    setBillingPeriod,
    handleLogout,
    dataSyncState,
    syncMessage,
    firmSettings,
  } = useAppContext()

  const [phoneTools, setPhoneTools] = useState<HTMLDivElement | null>(null)
  const [smallScreen, setSmallScreen] = useState(() => window.matchMedia?.('(max-width: 760px)').matches ?? false)
  useEffect(() => {
    const media = window.matchMedia?.('(max-width: 760px)')
    function resize() { setSmallScreen(media.matches) }
    media?.addEventListener('change', resize)
    return () => media?.removeEventListener('change', resize)
  }, [])

  const firmName = firmSettings?.name || 'PB&J Strategic Accounting'
  useDocumentTitle(firmName)
  const firmTagline = firmSettings?.tagline || 'Strategic Accounting'
  const firmLogoUrl = firmSettings?.logoUrl || ''
  const initials = firmName
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
    .slice(0, 3) || 'PB'

  // Grace period before alarming: transient blips (an SSE reconnect during
  // navigation, one failed poll) flip dataSyncState to offline/error for a
  // moment and recover on their own. The red banner only appears if the bad
  // state persists past the grace window; until then we show a calm
  // "Saving…" (which is what's really happening — the client is retrying).
  const isSyncAlarm = dataSyncState === 'offline' || dataSyncState === 'error'
  const [syncAlarmVisible, setSyncAlarmVisible] = useState(false)
  useEffect(() => {
    const delay = !isSyncAlarm ? 0 : dataSyncState === 'offline' ? 4000 : 1500
    const timer = window.setTimeout(() => setSyncAlarmVisible(isSyncAlarm), delay)
    return () => window.clearTimeout(timer)
  }, [isSyncAlarm, dataSyncState])
  const inSyncGrace = isSyncAlarm && !syncAlarmVisible
  const displayedSyncState = inSyncGrace ? 'saving' : dataSyncState
  const scopePending = useScopePending()
  const displayedSyncMessage = inSyncGrace ? 'Saving…'
    : scopePending && dataSyncState === 'synced' ? 'Unsaved scope edits' : syncMessage

  // Match the same breakpoint as the slide-in drawer in App.css.
  const [compactNav, setCompactNav] = useState(() => window.matchMedia('(max-width: 1100px)').matches)
  const [navOpen, setNavOpen] = useState(false)
  const sidebar = useRef<HTMLElement>(null)
  const navToggle = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1100px)')
    function resize() {
      const focusInSidebar = sidebar.current?.contains(document.activeElement)
      const focusOnClose = document.activeElement === sidebar.current?.querySelector('.nav-close')
      setCompactNav(media.matches)
      setNavOpen(false)
      if (media.matches && focusInSidebar) {
        window.requestAnimationFrame(() => navToggle.current?.focus())
      } else if (!media.matches && focusOnClose) {
        sidebar.current?.querySelector('a')?.focus()
      }
    }
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])

  useLayoutEffect(() => {
    if (navOpen) {
      const target = sidebar.current?.querySelector<HTMLAnchorElement>('.nav-item.active')
        ?? sidebar.current?.querySelector<HTMLAnchorElement>('.nav-item')
      target?.focus()
    } else if (wasOpen.current && compactNav) {
      navToggle.current?.focus()
    }
    wasOpen.current = navOpen
  }, [navOpen, compactNav])

  const location = useLocation()
  const showSummaryStrip = !ownerMode && location.pathname.startsWith('/time')

  const periodVisibleEntries = showSummaryStrip
    ? visibleEntries.filter((entry) => isInBillingPeriod(entry, billingPeriod))
    : []
  const billingPeriodLabel = getBillingPeriodLabel(billingPeriod)

  const billableMinutes = periodVisibleEntries
    .filter((entry) => entry.billable)
    .reduce((total, entry) => total + entry.minutes, 0)
  // Staff now receive every task for their assigned clients, so scope this
  // summary to tasks actually assigned to this person — the label says
  // "assigned checklist items", and it should stay literally that.
  const myChecklists = visibleChecklists.filter(
    (checklist) => checklist.assigneeId === effectiveUser?.id,
  )
  const openChecklistItems = myChecklists.reduce(
    (total, checklist) => total + checklist.items.filter((item) => !item.done).length,
    0,
  )

  const roleLabel = ownerMode
    ? 'Owner access'
    : effectiveUser?.staffRole ?? 'Employee access'

  /** One link, rendered identically whether it sits in a group or the flat list. */
  const renderNavLink = (item: NavItem) => {
    const Icon = item.icon
    return (
      <NavLink
        className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}
        key={item.to}
        to={item.to}
        onClick={() => setNavOpen(false)}
      >
        <Icon size={17} />
        <span>{item.label}</span>
      </NavLink>
    )
  }

  return (
    <div className="app-shell">
      <a className="workspace-skip-link" href="#main-workspace" hidden={navOpen}
        onClick={event => {
          // Deep links can identify an open review. Moving focus must not replace that address.
          const main = document.getElementById('main-workspace')
          if (!main) return
          event.preventDefault()
          main.focus({ preventScroll: true })
          main.scrollIntoView?.({ block: 'start' })
        }}>Skip to main workspace</a>
      {navOpen ? (
        <button
          type="button"
          className="nav-backdrop"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => setNavOpen(false)}
        />
      ) : null}
      <aside
        ref={sidebar}
        id="primary-navigation"
        className={navOpen ? 'sidebar open' : 'sidebar'}
        aria-label="Primary navigation"
        inert={compactNav && !navOpen}
        onKeyDown={(event) => {
          if (!navOpen) return
          if (event.key === 'Escape') {
            event.stopPropagation()
            setNavOpen(false)
          }
          if (event.key === 'Tab') {
            const controls = sidebar.current?.querySelectorAll<HTMLElement>('.nav-close, .nav-item')
            if (!controls?.length) return
            const first = controls[0]
            const last = controls[controls.length - 1]
            if (event.shiftKey && event.target === first) {
              event.preventDefault()
              last.focus()
            } else if (!event.shiftKey && event.target === last) {
              event.preventDefault()
              first.focus()
            }
          }
        }}
      >
        {compactNav && navOpen ? (
          <button type="button" className="nav-close" onClick={() => setNavOpen(false)}>
            <X size={18} aria-hidden="true" /> Close navigation
          </button>
        ) : null}
        {isSafeImageSrc(firmLogoUrl) ? (
          // Logo-only header: the firm's name is assumed to be baked
          // into the image, so we drop the text lockup entirely. The
          // logo gets its own block-level styles in CSS so it can
          // actually fill the sidebar width instead of being crammed
          // into a 44px badge.
          <div className="brand-logo-only">
            <img alt={firmName} src={firmLogoUrl} className="brand-logo-full" />
          </div>
        ) : (
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              {initials}
            </div>
            <div>
              <strong>{firmName}</strong>
              {firmTagline ? <span>{firmTagline}</span> : null}
            </div>
          </div>
        )}

        {/* Owners get the grouped sidebar (nineteen flat links was the problem
            P1 set out to fix). Staff keep the flat list — at eight links the
            headings would be more chrome than content. One item definition
            feeds both, so labels and routes cannot drift apart. */}
        <nav className="nav-list">
          {ownerMode
            ? navSections.map((section, index) => {
                const visible = section.items.filter((item) => ownerMode || !item.ownerOnly)
                if (visible.length === 0) return null
                return (
                  <div className="nav-section" key={section.label ?? `section-${index}`}>
                    {section.label ? (
                      <p className="nav-section-label">{section.label}</p>
                    ) : null}
                    {visible.map(renderNavLink)}
                  </div>
                )
              })
            : navItems.filter((item) => !item.ownerOnly).map(renderNavLink)}
        </nav>

        <div className="security-note">
          <ShieldCheck size={17} />
          <span>{ownerMode ? 'All client billing visible' : 'Assigned to me only'}</span>
        </div>
      </aside>

      <main className="workspace" id="main-workspace" tabIndex={-1} inert={navOpen}>
        {syncAlarmVisible ? (
          <div className="sync-alarm-bar" role="alert" aria-live="assertive">
            <AlertTriangle size={30} className="sync-alarm-icon" aria-hidden="true" />
            <div className="sync-alarm-copy">
              <strong>Not connected — your work is NOT being saved.</strong>
              <span>
                The app can’t reach the server right now, so anything you change may be
                lost. Please stop editing and reach out to {SUPPORT_CONTACT_NAME} right
                away so he can fix it:{' '}
                <a href={`mailto:${SUPPORT_CONTACT_EMAIL}`}>{SUPPORT_CONTACT_EMAIL}</a>.
              </span>
            </div>
          </div>
        ) : null}
        {previewMode ? (
          <div className="preview-banner" role="status">
            <div>
              <strong>Viewing as {effectiveUser.name}</strong>
              <span> · You can see what they see but cannot make changes from here.</span>
            </div>
            <button
              type="button"
              className="preview-banner-exit"
              onClick={() => setPreviewUserId(null)}
            >
              Exit preview
            </button>
          </div>
        ) : null}
        <header className="topbar">
          <button
            type="button"
            className="nav-toggle"
            ref={navToggle}
            aria-label="Open navigation"
            aria-controls="primary-navigation"
            aria-expanded={navOpen}
            onClick={() => setNavOpen((current) => !current)}
          >
            <Menu size={18} />
          </button>
          <div className="topbar-heading">
            <p className="eyeline">{firmName}</p>
            <p className={`sync-banner sync-${scopePending && displayedSyncState === 'synced' ? 'saving' : displayedSyncState}`}>{displayedSyncMessage}</p>
          </div>
          <div className="topbar-actions">
            {/* First in the bar because it is the only control here that is
                time-critical: a running clock has to be seen without hunting
                for it, from whatever page the user happens to be on. */}
            <TopbarTimer />
            <label className="period-control">
              <CalendarDays size={16} />
              <span>Billing month</span>
              <input
                aria-label="Billing month"
                min="2000-01"
                max="2099-12"
                required
                onChange={(event) => {
                  if (event.target.validity.valid && event.target.value) setBillingPeriod(event.target.value)
                }}
                type="month"
                value={billingPeriod}
              />
            </label>
            <DesktopAppButton />
            {ownerMode && !previewMode ? <QuickFeedback key={sessionUser.id} tools={phoneTools} /> : null}
            <NotificationBell />
            <div className="account-pill" aria-label="Current account">
              <strong>{sessionUser.name}</strong>
              <span>{sessionUser.staffRole}</span>
            </div>
            <button className="logout-button" onClick={() => { if (canLeaveScope('/login')) void handleLogout() }} type="button">
              Log out
            </button>
          </div>
        </header>

        {ownerMode && !previewMode && smallScreen ? (
          <div ref={setPhoneTools} className="owner-phone-tools" role="group" aria-label="Feedback and assistant" />
        ) : null}

        {showSummaryStrip ? (
          <details className="staff-workspace-summary" key={location.pathname}>
            <summary>Workspace summary ({billingPeriodLabel})</summary>
            <section className="summary-strip" aria-label="Workspace summary">
              <SummaryItem
                icon={Clock3}
                label="My billable time"
                value={formatDecimalHours(billableMinutes)}
                detail={`${periodVisibleEntries.length} in ${billingPeriodLabel}`}
              />
              <SummaryItem
                icon={ListChecks}
                label="Assigned checklist items"
                value={openChecklistItems.toString()}
                detail={`${myChecklists.length} assigned checklists`}
              />
              <SummaryItem
                icon={CircleDollarSign}
                label="Visible clients"
                value={visibleClients.length.toString()}
                detail={roleLabel}
              />
            </section>
          </details>
        ) : null}

        <Outlet />
      </main>

      {/* Owner-only AI assistant. ownerMode is the EFFECTIVE role, so the
          panel also disappears while previewing a bookkeeper's view. The
          ConversationProvider scopes the ElevenLabs voice session to it. */}
      {ownerMode ? (
        <ConversationProvider>
          <AssistantPanel tools={phoneTools} />
        </ConversationProvider>
      ) : null}
    </div>
  )
}
