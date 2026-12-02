import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { SettingsNavigation } from '../components/SettingsNavigation'

function openSettings(url: string) {
  render(<MemoryRouter initialEntries={[url]}><SettingsNavigation groups={[
    { id: 'client-defaults', label: 'Client defaults', content: <input aria-label="Draft" /> },
    { id: 'notifications', label: 'Notifications', content: <p>Email options</p> },
  ]} /></MemoryRouter>)
}

it('opens the default section and preserves edits when switching categories', () => {
  openSettings('/settings?previewAs=test#obsolete')
  expect(screen.getByRole('link', { name: 'Client defaults' })).toHaveAttribute('aria-current', 'page')
  expect(screen.queryByText('Email options')).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'In progress' } })
  const notifications = screen.getByRole('link', { name: 'Notifications' })
  expect(notifications).toHaveAttribute('href', '/settings?previewAs=test#notifications')
  fireEvent.click(notifications)
  expect(screen.getByText('Email options')).toBeVisible()
  expect(screen.queryByRole('textbox')).toBeNull()
  fireEvent.click(screen.getByRole('link', { name: 'Client defaults' }))
  expect(screen.getByRole('textbox')).toHaveValue('In progress')
})

it.each(['#notifications', '#email-prefs'])('opens notification direct link %s immediately', hash => {
  openSettings('/settings' + hash)
  expect(screen.getByRole('link', { name: 'Notifications' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByText('Email options')).toBeVisible()
  expect(screen.queryByRole('textbox')).toBeNull()
})
