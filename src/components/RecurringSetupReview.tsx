import { useEffect, useRef, useState } from 'react'
import type { AppData, RetainedOpening } from '../lib/types'
import { nextSetupOpening, openSetupTasks, revisedOpening, reviewSignature, setupSignature, type SetupEdit } from '../lib/recurringSetupEdit'
import { firmToday } from '../../lib/firm-time.js'

function summarize(opening: RetainedOpening | null, data: AppData) {
  if (!opening) return 'No next opening is scheduled.'
  const stage = opening.source.stages[0]
  const assignee = data.employees.find(e => e.id === (stage.assigneeId || opening.source.assigneeId))?.name ?? 'Unassigned'
  return `${opening.source.title} opens ${opening.opensOn} and is due ${opening.dueDate}. Assigned to ${assignee}. First stage has ${stage.items.length} ${stage.items.length === 1 ? 'step' : 'steps'}.`
}

export function RecurringSetupReview({ data, edit, onApply, onDismiss, onDiscard }: {
  data: AppData
  edit: SetupEdit
  onApply: (opening: RetainedOpening | null, selected: string[], signature: string) => void
  onDismiss: () => void
  onDiscard: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const today = firmToday()
  const [initial] = useState(() => reviewSignature(data, edit, today))
  const old = nextSetupOpening(data, edit.original,today)
  const next = revisedOpening(data, edit.proposed,today)
  const tasks = openSetupTasks(data,edit.original)
  const sameClient = edit.proposed.clientId === edit.original.clientId
  const [schedule, setSchedule] = useState<'keep' | 'apply' | ''>('')
  const [selected, setSelected] = useState<string[]>([])
  const [activeChoice,setActiveChoice] = useState<'keep' | 'select' | ''>('')
  const changed = initial !== reviewSignature(data,edit,today) ||
    setupSignature(data.checklistTemplates.find(t => t.id === edit.original.id)) !== setupSignature(edit.original)
  useEffect(() => { const el = dialog.current; el?.showModal(); return () => el?.close() }, [])
  return <dialog className="recurring-review" ref={dialog} aria-labelledby="recurring-review-heading" onCancel={onDismiss}>
    <h2 id="recurring-review-heading">Review recurring checklist changes</h2>
    <p><strong>{edit.original.title}</strong></p>
    {changed ? <p role="alert">This setup or its tasks changed while you were editing. Discard this draft and review the latest setup before trying again.</p> : <>
    <fieldset><legend>Next scheduled checklist</legend>
      <p><strong>Current setup</strong> {summarize(old,data)}</p><p><strong>Edited setup</strong> {summarize(next,data)}</p>
      {old && sameClient ? <>
        <label><input type="radio" name="schedule" checked={schedule === 'keep'} onChange={() => setSchedule('keep')} /> Keep the next opening with its original dates, assignment and steps. The edited schedule starts after this opening and the next date it would replace.</label>
        <label><input type="radio" name="schedule" checked={schedule === 'apply'} onChange={() => setSchedule('apply')} /> {edit.proposed.active ? 'Use the edited setup for the next opening.' : 'Cancel the next opening and stop repeating.'}</label>
      </> : <p>{sameClient ? 'Saving will use the edited schedule.' : 'Saving moves future openings to the new client. Existing tasks stay with their original client.'}</p>}
    </fieldset>
    <fieldset><legend>Already-open checklists ({tasks.length})</legend>
      {tasks.length && sameClient ? <>
        <label><input type="radio" name="active" checked={activeChoice === 'keep'} onChange={() => { setActiveChoice('keep'); setSelected([]) }} /> Leave all open checklists as they are.</label>
        <label><input type="radio" name="active" checked={activeChoice === 'select'} onChange={() => setActiveChoice('select')} /> {edit.proposed.active ? 'Apply matching setup details to selected open checklists.' : 'Move selected open checklists to the Recycle Bin.'}</label>
        <p>{edit.proposed.active ? 'Selected tasks can receive the revised title, assignment, board category and matching steps. Task due dates, completed steps, waits, custom edits and removed steps stay in place. Open a task to change its due date or review other steps.' : 'Recycling keeps each task and its logged time. Unselected tasks stay open.'}</p>
        <ul>{tasks.map(task => <li key={task.id}>
          <label><input type="checkbox" disabled={activeChoice !== 'select'} checked={selected.includes(task.id)} onChange={e => setSelected(e.target.checked ? [...selected,task.id] : selected.filter(id => id !== task.id))} /> {task.title}, due {task.dueDate}{data.timeEntries.some(e => e.taskId === task.id) ? ', has logged time' : ''}</label>{' '}
          <a href={`/checklists?focus=${encodeURIComponent(task.id)}`} target="_blank" rel="noreferrer">Open task<span className="sr-only"> {task.title} due {task.dueDate} in a new tab</span></a>
        </li>)}</ul>
      </> : <p>{tasks.length ? 'Open checklists stay on the original client without changes.' : 'There are no open checklists from this setup.'}</p>}
      <p>Completed checklists and logged time stay unchanged. Cases already in progress keep their original sequence of stages.</p>
    </fieldset></>}
    <footer><button type="button" onClick={onDismiss}>Back to editing</button>
    <button type="button" onClick={onDiscard}>Discard draft</button>
    {!changed && <button type="button" disabled={Boolean((old && sameClient && !schedule) || (tasks.length && sameClient && (!activeChoice || (activeChoice === 'select' && !selected.length))))} onClick={() => onApply(schedule === 'keep' ? old : null, selected, initial)}>Save reviewed changes</button>}</footer>
  </dialog>
}
