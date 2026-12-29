import { useEffect, useRef, useState } from 'react'
import { previewOffboard } from '../lib/api'
import type { TeamMember } from '../lib/types'
import type { HandoffPlan, HandoffPreview } from '../../lib/team-handoff.js'
import './OffboardDialog.css'

type Row = HandoffPreview['rows'][number]
type Props = {
  leaving: TeamMember
  saving: boolean
  failure: string
  cancel: () => void
  confirm: (plan: HandoffPlan) => Promise<void>
}

export function OffboardDialog({ leaving, saving, failure, cancel, confirm }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<HandoffPreview>()
  const [error, setError] = useState('')
  const [review, setReview] = useState(false)
  const [defaultId, setDefaultId] = useState('')
  const [byClient, setByClient] = useState<Record<string, string>>({})
  const [byTask, setByTask] = useState<Record<string, string>>({})
  const [search, setSearch] = useState('')

  useEffect(() => {
    const modal = dialog.current
    const opener = document.activeElement
    modal?.showModal()
    let ignore = false
    previewOffboard(leaving.id).then(result => {
      if (!ignore) setData(result)
    }).catch(() => {
      if (!ignore) setError('Could not load assignments. Close Offboard and try again.')
    })
    return () => {
      ignore = true
      modal?.close()
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [leaving.id])
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
    heading.current?.focus()
  }, [review])
  const rows = data?.rows ?? []
  const people = data?.people ?? []
  const recipient = (row: Row) => {
    const id = byTask[row.key] || byClient[row.clientId] || defaultId
    return row.allowed.includes(id) ? id : ''
  }
  const name = (id: string) => people.find(person => person.id === id)?.name
  const remaining = rows.filter(row => !recipient(row)).length
  const recurring = rows.filter(row => row.recurring).length
  const groups = new Map<string, Row[]>()
  const term = review ? '' : search.trim().toLowerCase()
  for (const row of rows) {
    if (term && ![row.title, row.client, ...row.steps].join(' ').toLowerCase().includes(term)) continue
    const group = groups.get(row.clientId) ?? []
    group.push(row)
    groups.set(row.clientId, group)
  }
  const options = (allowed?: string[]) => people.filter(person => !allowed || allowed.includes(person.id))
    .map(person => <option key={person.id} value={person.id}>{person.name}</option>)
  const proceed = () => {
    if (!data || remaining || saving) return
    if (!review) {
      setReview(true)
      return
    }
    void confirm({ revision: data.revision, transfers: rows.map(row => ({ key: row.key, to: recipient(row) })) })
  }

  return (
    <dialog className="team-deactivate offboard" ref={dialog} aria-labelledby="offboard-title"
      onCancel={event => { event.preventDefault(); cancel() }}>
      <header className="timer-title-row">
        <div>
          <p className="section-kicker">{review ? '2 of 2 · Review' : '1 of 2 · Assign work'}</p>
          <h2 ref={heading} tabIndex={-1} id="offboard-title">Offboard {leaving.name}</h2>
        </div>
        <span className="timer-feedback-slot" />
      </header>
      <div className="offboard-scroll" ref={body}>
        <p><strong>Their hours and history stay on file.</strong> Completed work, approvals and time keep their name. Find final payroll hours under Inactive team members.</p>
        {error ? <p role="alert" className="team-error">{error}</p> : !data ? <p role="status">Loading assignments...</p> : (
          <>
            {review && <div className="offboard-warning">
              <strong>Confirming will sign them out immediately.</strong>
              <p>This removes their sign-in, client team and sharing access. New assignees get the work listed below. Invoice access stays separate. There is no undo button.</p>
            </div>}
            {rows.length === 0 ? <p>No open tasks or recurring setups need reassignment.</p> : (
              <>
                <div className="offboard-counts">
                  <span>{rows.length - recurring} open</span><span>{recurring} recurring</span>
                </div>
                {!review && <>
                  <p>Choose a default, then change any client or task below. An individual task choice takes priority. Recurring setups control future assignments.</p>
                  <div className="offboard-fields">
                    <label className="field"><span>Default replacement</span>
                      <select value={defaultId} onChange={e => setDefaultId(e.target.value)}>
                        <option value="">Choose a teammate</option>{options()}
                      </select>
                    </label>
                    <label className="field"><span>Find work</span>
                      <input type="search" placeholder="Client, task or step" value={search} onChange={e => setSearch(e.target.value)} />
                    </label>
                  </div>
                  {term && <button className="ghost-action" type="button" onClick={() => setSearch('')}>Show all work</button>}
                </>}
                {!groups.size && <p>No matching work.</p>}
                {[...groups].map(([id, group]) => (
                  <section className="offboard-client" key={id}>
                    <div className="offboard-row">
                      <h3>{group[0].client}</h3>
                      {!review && <select aria-label={`Replacement for ${group[0].client}`} value={byClient[id] || ''}
                        onChange={e => setByClient({ ...byClient, [id]: e.target.value })}>
                        <option value="">Default{defaultId ? ' · ' + name(defaultId) : ''}</option>
                        {options()}
                      </select>}
                    </div>
                    {group.map(row => {
                      const inherited = byClient[id] || defaultId
                      const missing = !recipient(row)
                      const restricted = row.allowed.length !== people.length
                      return (
                        <div className="offboard-row" key={row.key}>
                          <div>
                            <strong>{row.title}</strong>
                            <div className="offboard-sub">{row.recurring ? 'Recurring' : 'Open task'} · {row.detail}</div>
                            {row.steps.length > 0 && <details>
                              <summary>{row.steps.length} assigned {row.steps.length === 1 ? 'step or stage' : 'steps or stages'}</summary>
                              <ul>{row.steps.map((step, i) => <li key={i}>{step}</li>)}</ul>
                            </details>}
                            {restricted && !review && <div className="offboard-sub">Choose someone with client access for these steps.</div>}
                          </div>
                          {review ? <strong className="offboard-to">{name(recipient(row))}</strong> :
                            <select aria-label={`${row.client}, ${row.title}, ${row.recurring ? 'recurring' : 'open'}, ${row.detail}`}
                              aria-invalid={missing && Boolean(inherited)}
                              value={byTask[row.key] || ''} onChange={e => setByTask({ ...byTask, [row.key]: e.target.value })}>
                              <option value="">{missing && !byTask[row.key] ? 'Choose a teammate' :
                                (byClient[id] ? 'Client' : 'Default') + (row.allowed.includes(inherited) ? ' · ' + name(inherited) : '')}</option>
                              {options(row.allowed)}
                            </select>}
                        </div>
                      )
                    })}
                  </section>
                ))}
              </>
            )}
          </>
        )}
      </div>
      <footer>
        {failure && <p role="alert" className="team-error">{failure}</p>}
        <div className="offboard-buttons">
          <button type="button" className="team-icon-button" disabled={saving} onClick={cancel}>Cancel</button>
          {review ? <button type="button" className="team-icon-button" disabled={saving} onClick={() => setReview(false)}>Back</button>
            : data && <span role="status">{remaining ? `${remaining} to assign` : 'Ready for review'}</span>}
          <button type="button" className="primary-action" disabled={saving || !data || remaining > 0} onClick={proceed}>
            {saving ? 'Offboarding...' : review ? 'Confirm offboarding' : 'Review assignments'}
          </button>
        </div>
      </footer>
    </dialog>
  )
}
