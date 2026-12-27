import {
  Activity,
  AlarmClock,
  BarChart3,
  BookUser,
  Building2,
  CalendarDays,
  CalendarRange,
  CircleCheckBig,
  ClipboardCheck,
  Clock3,
  FileBarChart,
  FileSignature,
  FolderKanban,
  Handshake,
  Kanban,
  LayoutDashboard,
  Sparkles,
  ListChecks,
  Megaphone,
  Receipt,
  ReceiptText,
  ScrollText,
  Settings,
  Users,
  WalletCards,
  type LucideIcon,
} from 'lucide-react'

export type NavItem = {
  to: string
  label: string
  icon: LucideIcon
  ownerOnly?: boolean
}

/**
 * A run of nav links. A section with no `label` renders its items bare, with no
 * heading — that is how the standalone entries (Dashboard, Proposals, Team,
 * Updates) appear. Grouping a lone link under its own heading is more chrome
 * than content, so single-item sections deliberately have no label.
 */
export type NavSection = {
  label?: string
  items: NavItem[]
}

const PRACTICE: NavItem = { to: '/practice-manager', label: 'Practice Manager', icon: Sparkles, ownerOnly: true }
const DASHBOARD: NavItem = { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }
const TIME: NavItem = { to: '/time', label: 'Time', icon: Clock3 }
const TIMESHEET: NavItem = { to: '/timesheet', label: 'Timesheet', icon: CalendarRange }
const TIME_APPROVALS: NavItem = {
  to: '/time-approvals',
  label: 'Time Approvals',
  icon: ClipboardCheck,
  ownerOnly: true,
}
const CHECKLISTS: NavItem = { to: '/checklists', label: 'Checklists', icon: ListChecks }
const BOARD: NavItem = { to: '/board', label: 'Board', icon: Kanban }
const DELAYED: NavItem = { to: '/delayed', label: 'Delayed', icon: AlarmClock }
// My Week (featreq-f0e8046b): each person's own plan for the week. It takes
// the Gantt's place; the Gantt stays beside it for now and is removed later if
// nobody asks for it (Brittany: "I do not think anyone uses it").
const MY_WEEK: NavItem = { to: '/my-week', label: 'My Week', icon: CalendarDays }
const GANTT: NavItem = { to: '/gantt', label: 'Gantt', icon: BarChart3 }
// Proposals took the Engagements placeholder's slot (featreq-311473e2).
const PROPOSALS: NavItem = {
  to: '/proposals',
  label: 'Proposals',
  icon: Handshake,
  ownerOnly: true,
}
// Engagements (docs/plans/engagements-2026-10.md): the engagement letter each Won
// proposal drafts, edited, sent to the party and marked signed. Owner-only.
const ENGAGEMENTS: NavItem = {
  to: '/engagements',
  label: 'Engagements',
  icon: FileSignature,
  ownerOnly: true,
}
// Letters joined Proposals under Engagements (featreq-5e195707): saved letters,
// written once with placeholders and sent to chosen clients as a PDF.
const LETTERS: NavItem = {
  to: '/letters',
  label: 'Letters',
  icon: ScrollText,
  ownerOnly: true,
}
const CLIENTS: NavItem = { to: '/clients', label: 'Clients', icon: Building2 }
const CLIENT_RECAP: NavItem = {
  to: '/client-recap',
  label: 'Client Recap',
  icon: FileBarChart,
  ownerOnly: true,
}
const CONTACTS: NavItem = { to: '/contacts', label: 'Contacts', icon: BookUser, ownerOnly: true }
const INVOICES: NavItem = { to: '/invoices', label: 'Invoices', icon: ReceiptText, ownerOnly: true }
// NOT ownerOnly — the one invoicing surface staff can see (featreq-0c2d4ce5):
// the monthly totals + reimbursed-expense breakout they record transactions
// from, server-scoped to each viewer's assigned clients.
// Staff-facing again since the 2026-09-04 team/visibility split: the server
// scopes it by the owner-picked team, which no task assignment can widen.
const INVOICE_RECAP: NavItem = { to: '/invoice-recap', label: 'Invoice Recap', icon: Receipt }
const PLANS: NavItem = { to: '/plans', label: 'Plans', icon: WalletCards, ownerOnly: true }
const REPORTS: NavItem = { to: '/reports', label: 'Reports', icon: FolderKanban, ownerOnly: true }
const PRODUCTIVITY: NavItem = {
  to: '/productivity',
  label: 'Productivity',
  icon: Activity,
  ownerOnly: true,
}
const TEAM: NavItem = { to: '/team', label: 'Team', icon: Users, ownerOnly: true }
const SETUP: NavItem = { to: '/setup', label: 'To 100%', icon: CircleCheckBig, ownerOnly: true }
const UPDATES: NavItem = { to: '/updates', label: 'Updates', icon: Megaphone, ownerOnly: true }
const SETTINGS: NavItem = { to: '/settings', label: 'Settings', icon: Settings, ownerOnly: true }

/**
 * Every nav destination, flat and in the order STAFF see them (which is the
 * order this list has always had — staff keep an ungrouped sidebar, because at
 * eight links the headings would outweigh the content).
 *
 * Also the lookup table for `useDocumentTitle`, so every routed page must
 * appear here even when it only shows inside a group.
 */
export const navItems: NavItem[] = [
  DASHBOARD,
  PRACTICE,
  TIME,
  TIMESHEET,
  TIME_APPROVALS,
  CHECKLISTS,
  BOARD,
  DELAYED,
  MY_WEEK,
  PROPOSALS,
  ENGAGEMENTS,
  LETTERS,
  CLIENTS,
  CLIENT_RECAP,
  CONTACTS,
  REPORTS,
  PRODUCTIVITY,
  GANTT,
  INVOICES,
  INVOICE_RECAP,
  PLANS,
  TEAM,
  SETUP,
  UPDATES,
  SETTINGS,
]

/**
 * The OWNER's grouped sidebar (P1 of the billing & engagements plan). Section
 * order follows the sections Brittany named — Engagements, Clients, Billing,
 * Operations, Team, Reports, Settings — rather than the order the pages happen
 * to have been built in.
 *
 * Same item objects as `navItems`, so a label or route is only ever defined
 * once and the two views cannot drift apart.
 */
export const navSections: NavSection[] = [
  { items: [DASHBOARD, PRACTICE] },
  // Engagements: winning new work (Proposals), the engagement letter each Won
  // proposal drafts (Engagements), and the saved letters sent to clients (Letters).
  { label: 'Engagements', items: [PROPOSALS, ENGAGEMENTS, LETTERS] },
  { label: 'Clients', items: [CLIENTS, CONTACTS, CLIENT_RECAP] },
  { label: 'Billing', items: [INVOICES, INVOICE_RECAP, PLANS] },
  {
    label: 'Operations',
    items: [TIME, TIMESHEET, TIME_APPROVALS, CHECKLISTS, BOARD, DELAYED, MY_WEEK, GANTT],
  },
  { items: [TEAM] },
  { label: 'Reports', items: [REPORTS, PRODUCTIVITY] },
  // Top-level on purpose: this is how Brittany files requests and sees what
  // shipped, and she wants it visible rather than tucked under Settings.
  { items: [UPDATES] },
  { label: 'Settings', items: [SETTINGS, SETUP] },
]
