import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import { fetchPracticeManager } from '../lib/api'
import { showMePath, views } from '../lib/practice'
import { PracticeManagerPage } from '../pages/PracticeManagerPage'

vi.mock('../lib/api', () => ({ fetchPracticeManager: vi.fn() }))

test('Show me links are limited to shipped tickets with supported destinations', () => {
  for (const v of views) {
    const path = '/practice-manager?view=' + v
    const devNotes = 'Details\nShow me ' + path + '\nA walkthrough'
    expect(showMePath({ status: 'shipped', devNotes })).toBe(path)
    expect(showMePath({ status: 'planned', devNotes })).toBeNull()
    expect(showMePath({ status: 'shipped', devNotes: devNotes.replace(path, path + '&next=x') })).toBeNull()
  }
  for (const path of ['/proposals', '/settings#proposals']) {
    const devNotes = 'Show me ' + path
    expect(showMePath({ status: 'shipped', devNotes })).toBe(path)
    expect(showMePath({ status: 'in_progress', devNotes })).toBeNull()
    expect(showMePath({ status: 'shipped', devNotes: devNotes + '/other' })).toBeNull()
  }
  expect(showMePath({ status: 'shipped', devNotes: 'Show me //example.invalid' })).toBeNull()
})

test('retries an unavailable report, opens the requested view and prepares a question only on click', async () => {
  vi.mocked(fetchPracticeManager).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
    today: '2026-12-10', months: ['2026-09','2026-10','2026-11'], clients: [], tasks: [], reviews: [], overdue: [],
    payroll: { start: '2026-11-15', end: '2026-11-28', people: [] },
  })
  const ask = vi.fn()
  window.addEventListener('pbj:practice-question', ask)
  render(<MemoryRouter initialEntries={['/practice-manager?view=pricing']}><PracticeManagerPage /></MemoryRouter>)
  fireEvent.click(await screen.findByText('Try again'))
  expect(await screen.findByText('Pricing recommendations')).toBeTruthy()
  expect(screen.getByText(/No clients meet/)).toBeTruthy()
  fireEvent.click(screen.getByText('Payroll'))
  expect(screen.getByText(/No employee records/)).toBeTruthy()
  expect(ask).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Ask about payroll'))
  expect(ask.mock.calls[0][0].detail).toContain('pay period')
  window.removeEventListener('pbj:practice-question', ask)
})
