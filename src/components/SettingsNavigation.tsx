import { useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

type SettingsGroup = { id: string; label: string; content: ReactNode }

export function SettingsNavigation({ groups }: { groups: SettingsGroup[] }) {
  const { hash, search } = useLocation()
  const requested = hash === '#email-prefs' ? 'notifications' : hash.slice(1)
  const active = groups.find(group => group.id === requested)?.id ?? groups[0].id
  // Open each group on first visit, then keep its forms mounted while the owner edits other settings.
  const [visited, setVisited] = useState([active])
  if (!visited.includes(active)) setVisited([...visited, active])

  return <>
    <nav className="settings-nav" aria-label="Settings categories">
      {groups.map(group => <Link key={group.id} id={`settings-link-${group.id}`}
        to={{ search, hash: '#' + group.id }} aria-current={group.id === active ? 'page' : undefined}>
        {group.label}
      </Link>)}
    </nav>
    {groups.map(group => visited.includes(group.id) && (
      <section key={group.id} className="settings-group" hidden={active !== group.id}
        aria-labelledby={`settings-link-${group.id}`}>
        {group.content}
      </section>
    ))}
  </>
}
