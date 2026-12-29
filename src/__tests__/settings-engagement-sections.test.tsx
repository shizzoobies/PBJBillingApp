import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { EngagementSectionsSection } from '../components/EngagementSectionsSection'
import { defaultProposalPricing } from '../../lib/proposal-pricing.js'
import { ApiError, type EngagementSection } from '../lib/types'

/**
 * Settings > Engagement sections (docs/plans/engagements-2026-10.md, stage 2C): the
 * library engagement letters are assembled from. Save all hands the whole list to
 * the server, in the page's order; nothing is deleted, only switched off.
 */

vi.mock('../lib/api', () => ({
  listEngagementSectionsRequest: (...args: unknown[]) => api.listEngagementSectionsRequest(...args),
  saveEngagementSectionsRequest: (...args: unknown[]) => api.saveEngagementSectionsRequest(...args),
}))

const api: Record<string, Mock> = {}

const section = (over: Partial<EngagementSection>): EngagementSection => ({
  id: `esec-${over.key}`,
  key: 'intro',
  title: '',
  body: '',
  trigger: {},
  sortOrder: 0,
  active: true,
  role: 'letter',
  createdAt: null,
  updatedAt: null,
  ...over,
})

const LIBRARY: EngagementSection[] = [
  section({ key: 'email', title: 'Email', body: 'Hi {{contact_first_name}},', trigger: { always: true }, sortOrder: 1, role: 'email' }),
  section({ key: 'intro', title: 'Introduction', body: 'Dear {{contact_name}},', trigger: { always: true }, sortOrder: 2 }),
  section({ key: 'payroll', title: 'Payroll', body: 'We run payroll.', trigger: { groups: ['Payroll'] }, sortOrder: 3 }),
]

const STAMPED_LIBRARY: EngagementSection[] = LIBRARY.map((entry, index) =>
  ({ ...entry, updatedAt: `2026-10-11T15:00:0${index}.000Z` }),
)

/** The list the last Save all sent. */
const lastSaved = () => api.saveEngagementSectionsRequest.mock.calls.at(-1)?.[0] as Array<Record<string, unknown>>

async function renderSection() {
  render(<EngagementSectionsSection pricing={defaultProposalPricing()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Expand Engagement sections' }))
  await screen.findByRole('group', { name: 'Section Payroll' })
}

beforeEach(() => {
  window.localStorage.clear()
  api.listEngagementSectionsRequest = vi.fn(async () => LIBRARY)
  api.saveEngagementSectionsRequest = vi.fn(async (sections: EngagementSection[]) =>
    sections.map((entry) => section({ ...entry, id: `esec-${entry.key}` })),
  )
})

afterEach(() => {
  cleanup()
})

describe('Engagement sections in Settings', () => {
  it('lets the owner edit and undo the recurring sentence without changing the dynamic amount or saving', async () => {
    const body = '{{fee_sentence}}\n\nDue on receipt.'
    api.listEngagementSectionsRequest.mockResolvedValueOnce([...LIBRARY, section({ key:'fees', title:'Fees', body })])
    await renderSection()
    const row = within(screen.getByRole('group', { name: 'Section Fees' }))
    fireEvent.click(row.getByText('Edit fee wording and itemize amounts'))
    fireEvent.click(row.getByText('Make fee sentence editable'))
    expect(row.getByDisplayValue('Our recurring fee is {{fee}}. Due on receipt.')).toBeTruthy()
    expect(row.getByText(/Our recurring fee is \$500\.00 per month/)).toBeTruthy()
    fireEvent.click(row.getByText('Undo insertion'))
    expect(row.getByDisplayValue('{{fee_sentence}} Due on receipt.')).toBeTruthy()
    expect(api.saveEngagementSectionsRequest).not.toHaveBeenCalled()
  })
  it('lists the library in order; the cover email has no trigger', async () => {
    await renderSection()
    expect(screen.getByText('1. Email')).toBeTruthy()
    expect(screen.getByText('2. Introduction')).toBeTruthy()
    expect(screen.getByText('3. Payroll')).toBeTruthy()
    const email = screen.getByRole('group', { name: 'Section Email' })
    expect(within(email).queryByRole('group', { name: 'When Email goes in' })).toBeNull()
    const payroll = screen.getByRole('group', { name: 'When Payroll goes in' })
    expect(within(payroll).getByRole('checkbox', { name: 'Payroll' })).toBeChecked()
    expect(within(payroll).getByRole('checkbox', { name: 'Always' })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Save all' })).toBeDisabled()
  })

  it('saves the whole list with the trigger, title and text as edited', async () => {
    await renderSection()
    const payroll = screen.getByRole('group', { name: 'When Payroll goes in' })
    fireEvent.click(within(payroll).getByRole('checkbox', { name: 'Sales tax' }))
    fireEvent.click(within(payroll).getByRole('button', { name: 'Choose service lines for Payroll' }))
    const monthly = within(payroll).getByRole('group', { name: 'Monthly' })
    fireEvent.click(within(monthly).getByLabelText('Weekly transactions (Basic)'))
    fireEvent.click(within(monthly).getByLabelText('Weekly transactions (Classes)'))
    expect(within(payroll).getByText(/2 selected/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Title of Payroll'), { target: { value: 'Payroll and taxes' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save all' }))
    await waitFor(() => expect(api.saveEngagementSectionsRequest).toHaveBeenCalledTimes(1))
    expect(lastSaved()).toEqual([
      { key: 'email', title: 'Email', body: 'Hi {{contact_first_name}},', trigger: { always: true }, sortOrder: 1, active: true },
      { key: 'intro', title: 'Introduction', body: 'Dear {{contact_name}},', trigger: { always: true }, sortOrder: 2, active: true },
      {
        key: 'payroll',
        title: 'Payroll and taxes',
        body: 'We run payroll.',
        trigger: { groups: ['Payroll', 'Sales tax'], serviceIds: defaultProposalPricing().services.slice(0, 2).map((s) => s.id) },
        sortOrder: 3,
        active: true,
      },
    ])
  })

  it('reorders with Up and Down, and the order is the sortOrder saved', async () => {
    await renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Move Payroll up' }))
    expect(screen.getByText('2. Payroll')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save all' }))
    await waitFor(() => expect(api.saveEngagementSectionsRequest).toHaveBeenCalled())
    expect(lastSaved().map((entry) => [entry.key, entry.sortOrder])).toEqual([
      ['email', 1],
      ['payroll', 2],
      ['intro', 3],
    ])
  })

  it('switches a section off rather than deleting it, and adds a new one', async () => {
    await renderSection()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Use Payroll' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add section' }))
    expect(screen.getByText('Nothing is ticked, so this section never goes into a letter.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Key of New section'), { target: { value: 'Bad Key' } })
    expect(screen.getByRole('button', { name: 'Save all' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Key of New section'), { target: { value: 'consulting' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save all' }))
    await waitFor(() => expect(api.saveEngagementSectionsRequest).toHaveBeenCalled())
    const saved = lastSaved()
    expect(saved.find((entry) => entry.key === 'payroll')).toMatchObject({ active: false })
    expect(saved.at(-1)).toEqual({ key: 'consulting', title: 'New section', body: '', trigger: {}, sortOrder: 4, active: true })
    // A saved section's key cannot change.
    expect(screen.getByLabelText('Key of Payroll')).toHaveAttribute('readonly')
  })

  it('offers the engagement placeholders and warns on one the app does not fill in', async () => {
    await renderSection()
    fireEvent.click(screen.getByRole('button', { name: /^Placeholders for the text of Payroll \(\d+\)$/ }))
    const chips = screen.getByRole('group', { name: 'Insert a placeholder into the text of Payroll' })
    const keys = within(chips).getAllByRole('button').map((button) => button.textContent)
    expect(keys).toContain('{{client_name}}')
    expect(keys).toContain('{{retainer_sentence}}')
    fireEvent.change(screen.getByLabelText('Section text', { selector: '#engagement-section-body-esec-payroll' }), {
      target: { value: 'We run {{payroll_magic}}.' },
    })
    expect(screen.getByText(/\{\{payroll_magic\}\} is not a placeholder the app fills in/)).toBeTruthy()
  })

  it('hands the newest stamp it loaded to Save all, and a stale refusal says so and offers Reload', async () => {
    api.listEngagementSectionsRequest = vi.fn(async () => STAMPED_LIBRARY)
    api.saveEngagementSectionsRequest = vi.fn(async () => {
      throw new ApiError(409, 'stale', 'stale')
    })
    await renderSection()
    fireEvent.change(screen.getByLabelText('Title of Payroll'), { target: { value: 'Payroll!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save all' }))
    expect(
      await screen.findByText(
        'Someone saved these sections after you opened this page - reload and redo your change. Nothing was saved.',
      ),
    ).toBeTruthy()
    expect(api.saveEngagementSectionsRequest.mock.calls.at(-1)?.[1]).toBe('2026-10-11T15:00:02.000Z')
    // Reload reads the library again and clears the message; the edit is gone.
    api.listEngagementSectionsRequest = vi.fn(async () =>
      STAMPED_LIBRARY.map((entry) => ({ ...entry, updatedAt: '2026-10-11T16:00:00.000Z' })),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull())
    expect(screen.queryByText(/Someone saved these sections/)).toBeNull()
    expect(screen.getByLabelText('Title of Payroll')).toHaveValue('Payroll')
    fireEvent.change(screen.getByLabelText('Title of Payroll'), { target: { value: 'Payroll!' } })
    api.saveEngagementSectionsRequest = vi.fn(async (sections: EngagementSection[]) =>
      sections.map((entry) => section({ ...entry, id: `esec-${entry.key}` })),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save all' }))
    await waitFor(() => expect(api.saveEngagementSectionsRequest).toHaveBeenCalledTimes(1))
    expect(api.saveEngagementSectionsRequest.mock.calls[0][1]).toBe('2026-10-11T16:00:00.000Z')
  })

  it('shows the server sentence when the save is refused', async () => {
    api.saveEngagementSectionsRequest = vi.fn(async () => {
      throw new ApiError(400, 'A section title is too long.', 'sections_invalid')
    })
    await renderSection()
    fireEvent.change(screen.getByLabelText('Title of Payroll'), { target: { value: 'Payroll!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save all' }))
    expect(await screen.findByText('A section title is too long.')).toBeTruthy()
  })
})

// QA round, 2026-10-11.
describe('Engagement sections after QA', () => {
  it('the cover email cannot be switched off', async () => {
    await renderSection()
    expect(screen.queryByRole('checkbox', { name: 'Use Email' })).toBeNull()
    expect(screen.getByRole('checkbox', { name: 'Use Payroll' })).toBeTruthy()
  })

  it('Always turns the group and service pickers off', async () => {
    await renderSection()
    const payroll = screen.getByRole('group', { name: 'When Payroll goes in' })
    fireEvent.click(within(payroll).getByRole('checkbox', { name: 'Always' }))
    expect(within(payroll).getByRole('checkbox', { name: 'Payroll' })).toBeDisabled()
    expect(within(payroll).getByRole('button', { name: 'Choose service lines for Payroll' })).toBeDisabled()
  })

  it('keeps each token intact when a partial selection is underlined, then bullets the whole line', async () => {
    await renderSection()
    const intro = within(screen.getByRole('group', { name: 'Section Introduction' }))
    const body = intro.getByLabelText('Section text') as HTMLTextAreaElement
    body.setSelectionRange(8, 11)
    fireEvent.click(intro.getByRole('button', { name: 'Underline in the text of Introduction' }))
    expect(body).toHaveValue('Dear [u]{{contact_name}}[/u],')
    fireEvent.click(intro.getByRole('button', { name: 'Bullets in the text of Introduction' }))
    expect(body).toHaveValue('• Dear [u]{{contact_name}}[/u],')
  })

  it('prevents choosing lines past the server limit and re-enables them after deselection', async () => {
    const services = defaultProposalPricing().services.filter((service) => service.active !== false)
    api.listEngagementSectionsRequest = vi.fn(async () => [
      section({ key: 'payroll', title: 'Payroll', trigger: { serviceIds: services.slice(0, 20).map((s) => s.id) } }),
    ])
    await renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Choose service lines for Payroll' }))
    const first = screen.getByLabelText('Weekly transactions (Basic)')
    const extra = screen.getByLabelText('Client call')
    expect(extra).toBeDisabled()
    fireEvent.click(first)
    expect(extra).toBeEnabled()
  })

  it('shows a section keyed on a service line by that line', async () => {
    api.listEngagementSectionsRequest = vi.fn(async () => [
      ...LIBRARY,
      section({ key: 'consulting', title: 'Advisory and consulting', body: 'We meet.', trigger: { serviceIds: ['client-call'] }, sortOrder: 4 }),
    ])
    await renderSection()
    const lines = screen.getByRole('list', { name: 'Service lines Advisory and consulting follows' })
    expect(within(lines).getByText(/Additional reports: Client call/)).toBeTruthy()
    expect(screen.queryByText('Nothing is ticked, so this section never goes into a letter.')).toBeNull()
  })
})
