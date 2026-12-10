import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MasterNotRolledUpCard } from '../pages/ClientRecapPage'
import { ManualEntryModal, TimeCapture } from '../pages/TimePage'
import type { Client, Employee, TimerState } from '../lib/types'

const owner = 'emp-patrice'
const clients = [{id:'c1',name:'Example Client'}] as Client[]
const employees = [{id:owner,name:'Brittany',role:'Owner'}, {id:'another',name:'Another person',role:'Bookkeeper'}] as Employee[]
const common = { activeEmployeeId: owner, role:'owner' as const, clients, employees, templates:[], checklists:[], onGenerateFromTemplate: async () => null }
const time = { ...common, onStartTimer:vi.fn(),onStopTimer:vi.fn(),onUpdateTimer:vi.fn(),onCancelTimer:vi.fn(),timer:null,timerElapsed:'00:00',locked:false,previewMode:false,currentPeriod:'2026-12' }
const choice = () => screen.queryByRole('checkbox',{name:/employee work review/i})
describe('Employee work review capture', () => {
  it('keeps a wide recap table in a named keyboard-accessible scroll region', () => {
    render(<MasterNotRolledUpCard />)
    const region = screen.getByRole('region', { name: 'Figures excluded from the combined recap' })
    expect(region).toHaveAttribute('tabindex', '0')
    expect(region).toHaveClass('table-wrap')
    expect(region).toContainElement(screen.getByRole('table'))
  })
  it('is visible only to Brittany logging herself outside preview', () => {
    const {rerender} = render(<TimeCapture {...time} />)
    expect(choice()).not.toBeChecked()
    fireEvent.change(screen.getByRole('combobox',{name:'Employee'}),{target:{value:'another'}})
    expect(choice()).toBeNull()
    rerender(<TimeCapture {...time} activeEmployeeId="another" />)
    expect(choice()).toBeNull()
    rerender(<TimeCapture {...time} previewMode />)
    expect(choice()).toBeNull()
  })
  it('records review mode on a running timer, with a fixed task and no ad hoc flag', () => {
    const timer:TimerState={employeeId:owner,clientId:'c1',description:'Reviewed the December close',startedAt:Date.now(),taskId:null,isAdhoc:true}
    render(<TimeCapture {...time} timer={timer} />)
    fireEvent.click(choice()!)
    expect(time.onUpdateTimer).toHaveBeenCalledWith({isEmployeeReview:true,isAdhoc:false,taskId:null,taskLabel:'Employee work review'})
  })
  it('submits a single nonbillable manual entry for the chosen client', async () => {
    const onLog=vi.fn().mockResolvedValue(undefined)
    render(<ManualEntryModal {...common} onLog={onLog} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button',{name:/yes, enter manually/i}))
    fireEvent.change(screen.getByRole('combobox',{name:'Client'}),{target:{value:'c1'}})
    fireEvent.click(choice()!)
    expect(screen.getByRole('checkbox',{name:'Billable'})).toBeDisabled()
    expect(screen.queryByRole('checkbox',{name:/ad hoc/i})).toBeNull()
    fireEvent.change(screen.getByRole('textbox',{name:'Details'}),{target:{value:'Checked the reconciliation'}})
    fireEvent.change(screen.getByRole('textbox',{name:/why are you entering this manually/i}),{target:{value:'Reviewed earlier'}})
    fireEvent.submit(screen.getByRole('textbox',{name:'Details'}).closest('form')!)
    await waitFor(()=>expect(onLog).toHaveBeenCalledTimes(1))
    expect(onLog.mock.calls[0][0]).toMatchObject({category:'employee-work-review',employeeId:owner,clientId:'c1',taskId:null,taskLabel:'Employee work review',description:'Checked the reconciliation',billable:false,isAdhoc:false})
  })
})
