import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PracticeDesk } from '../pages/PracticeDesk'
import { fetchPracticeDesk,savePracticeDecision } from '../lib/api'
import { sampleMessages } from '../lib/reviewMessages'
import { sample } from '../lib/closeReview'

vi.mock('../lib/api',()=>({fetchPracticeDesk:vi.fn(),savePracticeDecision:vi.fn()}))
test('questions include only selected purchases and remain private across tools and clients',async()=>{
  vi.mocked(fetchPracticeDesk).mockResolvedValue({view:'review',month:'2026-12',today:'2026-12-31',events:[],
    clients:[{id:'a',name:'Alpha'},{id:'b',name:'Bravo'}],team:[],work:[],time:[]})
  render(<MemoryRouter initialEntries={['/practice-manager?view=review&check=questions']}><PracticeDesk view="review"/></MemoryRouter>)
  const input=await screen.findByLabelText('Choose Ask My Accountant CSV')
  fireEvent.change(input,{target:{files:[new File([sample('questions','2026-12')],'demo.csv')]}})
  fireEvent.click(await screen.findByLabelText(/Ask about Orchard Supply .*T1/))
  const draft=screen.getByLabelText('Client questions (draft only)') as HTMLTextAreaElement
  expect(draft.value).toContain('$246.10')
  expect(draft.value).not.toMatch(/18\.90|T1|Supplies|Valley Print|Equipment/)
  fireEvent.change(draft,{target:{value:'Custom question'}})
  fireEvent.click(screen.getByRole('link',{name:'Reconciliation'}))
  fireEvent.click(screen.getByRole('link',{name:'Ask My Accountant'}))
  expect(screen.getByDisplayValue('Custom question')).toBeTruthy()
  fireEvent.change(screen.getByRole('combobox',{name:'Client'}),{target:{value:'b'}})
  expect(screen.queryByDisplayValue('Custom question')).toBeNull()
  expect(screen.queryByText(/Orchard Supply/)).toBeNull()
  expect(savePracticeDecision).not.toHaveBeenCalled()
})

test('new correspondence reopens affected internal drafts without sharing messages',async()=>{
  vi.mocked(fetchPracticeDesk).mockResolvedValue({view:'review',month:'2026-12',today:'2026-12-31',events:[],
    clients:[{id:'a',name:'Alpha'}],team:[],work:[],time:[]})
  render(<MemoryRouter initialEntries={['/practice-manager?view=review&check=questions']}><PracticeDesk view="review"/></MemoryRouter>)
  const upload=(input:HTMLElement,text:string)=>fireEvent.change(input,{target:{files:[new File([text],'fiction.csv')]}})
  upload(await screen.findByLabelText('Choose Ask My Accountant CSV'),sample('questions','2026-12'))
  const original=await screen.findByDisplayValue('Printing')
  fireEvent.submit(original.closest('form')!)
  expect(screen.getByText(/Internal draft · Ask My Accountant to Printing/)).toBeTruthy()
  const confirm=vi.fn(()=>true)
  vi.stubGlobal('confirm',confirm)
  try {
    upload(screen.getByLabelText('Choose correspondence CSV'),sampleMessages('2026-12'))
    await screen.findByText('Sample message 15')
    expect(confirm).toHaveBeenCalledOnce()
    expect(screen.queryByText(/Internal draft ·/)).toBeNull()
    expect(screen.queryByDisplayValue('Printing')).toBeNull()
    fireEvent.click(screen.getByLabelText(/Ask about Valley Print/))
    const draft=screen.getByLabelText('Client questions (draft only)') as HTMLTextAreaElement
    expect(draft.value).not.toMatch(/Advertising|Sample message|Flyers/)
    expect(savePracticeDecision).not.toHaveBeenCalled()
  } finally {vi.unstubAllGlobals()}
})
