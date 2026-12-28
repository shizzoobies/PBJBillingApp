import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PracticeDesk } from '../pages/PracticeDesk'
import { fetchPracticeDesk } from '../lib/api'

vi.mock('../lib/api',()=>({fetchPracticeDesk:vi.fn(), savePracticeDecision:vi.fn()}))
test('changing clients removes the previous packet, unsaved notes and export',async()=>{
  vi.mocked(fetchPracticeDesk).mockResolvedValueOnce({view:'review',month:'2026-12',today:'2026-12-10',events:[],
    clients:[{id:'a',name:'Alpha'},{id:'b',name:'Bravo'}],team:[],work:[],time:[]})
  render(<MemoryRouter><PracticeDesk view="review"/></MemoryRouter>)
  fireEvent.change(await screen.findByLabelText('Owner note'),{target:{value:'private draft'}})
  fireEvent.change(screen.getByRole('combobox',{name:'Client'}),{target:{value:'b'}})
  expect(screen.getAllByText('Client decision')).toHaveLength(1)
  expect(screen.queryByDisplayValue('private draft')).toBeNull()
  expect(screen.getByRole('heading',{name:'Bravo'})).toBeTruthy()
})
