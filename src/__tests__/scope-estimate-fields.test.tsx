import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { cleanProposalProspect, defaultProposalPricing } from '../../lib/proposal-pricing.js'
import { ScopeEstimateFields, repriceScopeSide, type ScopeSide } from '../components/ScopeEstimateFields'

const pricing = defaultProposalPricing()
const basic = 'monthly-monthly-transactions-basic'
const blank = (): ScopeSide => ({
  date: '', prospect: cleanProposalProspect({}), inputs: {}, selections: [], lines: [],
})

function open(side: 'Original' | 'Current', start = blank()) {
  function Editor() {
    const [value, change] = useState(start)
    return (
      <form>
        <ScopeEstimateFields value={value} onChange={change} pricing={pricing} side={side} />
        <output data-testid="record">{JSON.stringify(value)}</output>
      </form>
    )
  }
  render(<Editor />)
  return (): ScopeSide => JSON.parse(screen.getByTestId('record').textContent!)
}
function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
function click(label: string) {
  fireEvent.click(screen.getByText(label))
}
function pick(label: string, search = '') {
  click('Add from service catalog')
  if (search) fill('Search services', search)
  fireEvent.click(screen.getByRole('button', { name: 'Add ' + label }))
}

describe('Scope estimate entry', () => {
  it('clears an imported override when the owner corrects a historical fee', () => {
    const data = open('Original', { ...blank(), inputs: { transactions: 100 }, selections: [{ serviceId: basic, override: 120 }],
      lines: [{ serviceId: basic, name: 'Monthly transactions (Basic)', frequency: 'Monthly', amount: 120 }] })
    fill('Original fee for Monthly Monthly transactions (Basic)', '150')
    expect(data().lines[0].amount).toBe(150)
    expect(data().selections[0]).not.toHaveProperty('override')
    expect(repriceScopeSide(data(), pricing).lines[0].amount).not.toBe(120)
  })

  it('keeps every count, client detail and date editable before blur and distinguishes blank from zero', () => {
    const data = open('Original')
    click('Client details and notes')
    fireEvent.click(screen.getByText(/^Other counts/))
    for (const { key, label } of pricing.inputs) {
      fill(key === 'transactions' ? 'Original monthly transactions' : label, '0')
      expect(data().inputs[key]).toBe(0)
    }
    fill('Original monthly transactions', '')
    expect(data().inputs).not.toHaveProperty('transactions')
    fill('Client call hours', '1.5')
    fill('Original proposal date', '2024-01-15')
    fill('Address', '15 Main St')
    fill('Notes', 'Seasonal work')
    expect(data()).toMatchObject({ date: '2024-01-15', inputs: { clientCallHours: 1.5 },
      prospect: { addressLine1: '15 Main St', notes: 'Seasonal work' } })
    fill('Original monthly transactions', '0.5')
    expect(screen.getByLabelText('Original monthly transactions')).toBeInvalid()
  })

  it('keeps frozen original fees through count changes and makes historical catalog additions unpriced', () => {
    const initial: ScopeSide = { ...blank(), inputs: { transactions: 100 }, selections: [{ serviceId: basic }],
      lines: [{ serviceId: basic, name: 'Monthly transactions (Basic)', frequency: 'Monthly', amount: 127 }] }
    const data = open('Original', initial)
    fill('Original monthly transactions', '200')
    expect(data().lines[0].amount).toBe(127)
    pick('Monthly service Weekly transactions (Advance)', 'weekly')
    expect(data().lines.map(line => line.amount)).toEqual([127, null])
    fill('Original fee for Monthly Weekly transactions (Advance)', '41.50')
    expect(data().lines[1].amount).toBe(41.5)
    const copy = repriceScopeSide(data(), pricing)
    expect(copy.lines[0].amount).toBe(450)
    expect(data().lines[0].amount).toBe(127)
    fill('Tier for Monthly Monthly transactions', 'monthly-monthly-transactions-classes')
    expect(data().lines.map(line => line.amount)).toEqual([127, 41.5])
    expect(data().selections.map(entry => entry.serviceId)).toEqual(data().lines.map(line => line.serviceId))
    expect(initial.inputs.transactions).toBe(100)
  })

  it('recalculates the price on each count and tier change, respecting a manual fee until cleared', () => {
    const data = open('Current')
    pick('Monthly service Monthly transactions (Basic)', 'monthly transactions')
    expect(data().lines[0].amount).toBeNull()
    fill('Current monthly transactions', '100')
    expect(data().lines[0].amount).toBe(225)
    fill('Tier for Monthly Monthly transactions', 'monthly-monthly-transactions-classes')
    expect(data().lines.map(line => line.amount)).toEqual([375])
    fill('Override for Monthly Monthly transactions (Classes)', '0')
    fill('Current monthly transactions', '20')
    expect(data().lines[0].amount).toBe(0)
    fill('Override for Monthly Monthly transactions (Classes)', '')
    expect(data().lines[0].amount).toBe(75)
    expect(data().selections[0]).not.toHaveProperty('override')
  })

  it('keeps payroll and sales tax details even when the catalog returns lines in a different order', () => {
    const data = open('Current')
    pick('Sales tax service File sales tax monthly', 'sales tax')
    fill('Sales tax states', '3')
    fill('Sales tax review amount', '40')
    click('Include the review')
    pick('Payroll service Payroll', 'payroll')
    expect(data().lines.map(line => line.amount)).toEqual([160, null])
    fill('Employees', '10')
    fill('Payroll run', 'weekly')
    expect(data().lines.map(line => line.amount)).toEqual([160, 287.5])
    click('Include bonus')
    expect(data().selections).toEqual([
      { serviceId: 'sales-tax-monthly', includeReview: true },
      { serviceId: 'payroll', payrollRun: 'weekly', includeBonus: true },
    ])
    expect(data().lines[1].amount).toBeGreaterThan(287.5)
  })

  it('supports typed quantities, unit prices, legitimate free software and optional counts', () => {
    const data = open('Current')
    pick('Software service QB Bill Pay Basic', 'bill pay')
    pick('Annual and one-time service Individual return with multiple forms', 'multiple forms')
    fill('Unit price for Annual and one-time Individual return with multiple forms', '12')
    expect(data().lines.map(line => line.amount)).toEqual([0, null])
    fill('Forms', '8')
    expect(data().lines[1].amount).toBe(96)
    fill('Count for Annual and one-time Individual return with multiple forms', '5')
    expect(data().lines[1].amount).toBe(60)
    pick('Software service QB Time Premium', 'time premium')
    fill('Employees for Software QB Time Premium', '2')
    expect(data().lines[2].amount).toBe(37)
  })

  it('keeps custom services paired through edits, repricing and removal, even with an unknown fee', () => {
    const data = open('Current')
    click('Add custom service')
    expect(screen.getByLabelText('Service name')).toBeInvalid()
    fill('Service name', 'Custom advisory')
    fill('Fee type', 'Annual')
    const { serviceId } = data().lines[0]
    expect(serviceId).toMatch(/^scope:[\da-f-]{36}$/)
    fill('Current monthly transactions', '11')
    expect(data().lines[0].amount).toBeNull()
    fill('Current fee for Custom advisory', '72')
    expect(data().selections[0]).toMatchObject({ serviceId, scopeLine: { name: 'Custom advisory',
      amount: 72, group: 'Annual and one-time', cadence: 'annual' } })
    pick('Monthly service Monthly transactions (Basic)', 'transactions')
    fireEvent.click(screen.getByRole('button', { name: 'Remove Custom advisory' }))
    expect(data().selections).toEqual([{ serviceId: basic }])
    expect(data().lines.map(line => line.serviceId)).toEqual([basic])
  })

  it('preserves an imported retired fee, its original label and frequency', () => {
    const data = open('Current', { ...blank(), selections: [{ serviceId: 'former' }],
      lines: [{ serviceId: 'former', name: 'Old service', amount: 80, frequency: 'Annual' }] })
    fill('Current monthly transactions', '500')
    expect(data().lines[0]).toEqual({ serviceId: 'former', name: 'Old service', amount: 80, frequency: 'Annual' })
  })
})
