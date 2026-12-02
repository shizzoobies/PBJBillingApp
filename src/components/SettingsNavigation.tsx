import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigationType } from 'react-router-dom'

type SettingsGroup = { id: string; label: string; content: ReactNode }
const linkedGroups: Record<string, string> = { '#email-prefs': 'notifications', '#proposal-pricing': 'proposals' }

export function SettingsNavigation({ groups }: { groups: SettingsGroup[] }) {
  const { hash, search } = useLocation()
  const navigation = useNavigationType()
  const requested = linkedGroups[hash] ?? hash.slice(1)
  const active = groups.find(group => group.id === requested)?.id ?? groups[0].id
  // Open each group on first visit, then keep its forms mounted while the owner edits other settings.
  const [visited, setVisited] = useState([active])
  if (!visited.includes(active)) setVisited([...visited, active])
  const previous = useRef(active)
  useLayoutEffect(() => {
    const focus = document.activeElement
    if (previous.current !== active && navigation === 'POP' &&
        (focus === document.body || focus?.closest('.settings-group[hidden], .settings-nav'))) {
      document.getElementById(`settings-link-${active}`)?.focus()
    }
    previous.current = active
  }, [active, navigation])

  return <>
    <nav className="settings-nav" aria-label="Settings categories">
      {groups.map(group => <Link key={group.id} id={`settings-link-${group.id}`}
        to={{ search, hash: '#' + group.id }} aria-controls={`settings-group-${group.id}`}
        aria-current={group.id === active ? 'page' : undefined}>
        {group.label}
      </Link>)}
    </nav>
    {groups.map(group => (
      <section key={group.id} id={`settings-group-${group.id}`} className="settings-group" hidden={active !== group.id}
        aria-labelledby={`settings-link-${group.id}`}>
        {visited.includes(group.id) && group.content}
      </section>
    ))}
  </>
}
