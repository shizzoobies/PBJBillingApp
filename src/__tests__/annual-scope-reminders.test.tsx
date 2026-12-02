import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { AnnualScopeReminders } from '../components/AnnualScopeReminders'
import type { ClientScopeReviewRoster } from '../lib/api'
import { installFetchMock, OWNER_SESSION } from './helpers'

const emptyDecember: ClientScopeReviewRoster = {
  reviews: [], decemberYear: 2026, missingStarts: [], notYetDue: [],
}

describe('annual scope reviews on the dashboard', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
  })

  it('shows the December review section even when nobody is due', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(emptyDecember)))
    render(<MemoryRouter><AnnualScopeReminders /></MemoryRouter>)
    expect(await screen.findByRole('region', { name: 'Annual scope reviews' })).toBeVisible()
    expect(screen.getByText('No annual scope reviews are due for 2026.')).toBeVisible()
  })

  it('keeps outstanding reviews visible outside December, including with the previous API response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      Response.json({ reviews: [{ clientId: 'cl-1', name: 'Outstanding client', year: 2026 }] }),
    ))
    render(<MemoryRouter><AnnualScopeReminders /></MemoryRouter>)
    const list = await screen.findByRole('region', { name: 'Annual scope reviews' })
    expect(within(list).getByText('2026 review due', { exact: false })).toBeVisible()
    expect(within(list).queryByText('Service start needed')).not.toBeInTheDocument()
  })

  it('links missing and recently recorded starts to the private review form and hides the roster in staff preview', async () => {
    window.history.replaceState({}, '', '/dashboard')
    installFetchMock({
      sessionUser: OWNER_SESSION,
      extraRoutes: [
        (path) => path === '/api/client-scope-reviews/due' ? Response.json({
          ...emptyDecember,
          missingStarts: [{ clientId: 'client-clover', name: 'Clover Ridge Dental' }],
          notYetDue: [{
            clientId: 'client-northstar', name: 'Northstar Wellness Co.', serviceStart: '2026-02-12',
            recordedStart: '2026-04-17', ownerSet: true,
          }],
        } satisfies ClientScopeReviewRoster) : undefined,
        (path) => path === '/api/clients/client-clover/scope-review' ? Response.json({
          review: { serviceStart: null, recordedStart: null, dueYear: null, history: [] },
        }) : undefined,
      ],
    })
    render(<App />)
    const roster = within(await screen.findByRole('region', { name: 'Annual scope reviews' }))
    const details = roster.getByText('Check service start dates (1)').closest('details')
    expect(details).not.toHaveAttribute('open')
    expect(details).toHaveTextContent('Owner-set start Feb 12, 2026')
    expect(details).toHaveTextContent('Earliest service record Apr 17, 2026')
    expect(details?.querySelector('a')).toHaveAttribute('href', '/clients/client-northstar?tab=scope#client-private-scope-review')
    expect(roster.getByRole('heading', { name: 'Service start needed' })).toBeVisible()

    fireEvent.click(roster.getByRole('link', { name: 'Clover Ridge Dental' }))
    const reviewHeading = await screen.findByRole('heading', { name: 'Private scope review' })
    expect(reviewHeading).toHaveFocus()
    expect(await screen.findByLabelText('Service start date')).toBeVisible()

    fireEvent.click(screen.getByRole('link', { name: 'Dashboard' }))
    fireEvent.change(await screen.findByLabelText(/viewing as/i), { target: { value: 'emp-jordan' } })
    await screen.findByText(/Viewing as Jordan Ellis/)
    expect(screen.queryByRole('region', { name: 'Annual scope reviews' })).not.toBeInTheDocument()
    expect(screen.queryByText('Service start needed')).not.toBeInTheDocument()
  })
})
