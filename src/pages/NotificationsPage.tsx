import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  fetchNotifications,
  markAllNotificationsReadRequest,
  markNotificationReadRequest,
} from '../lib/api'
import type { NotificationEntry } from '../lib/types'
import { EmailNotificationPrefsSection } from '../components/EmailNotificationPrefs'
import { NotificationLoadError } from '../components/NotificationLoadError'
import { useAppContext } from '../AppContext'

const PAGE_SIZE = 50

type Filter = 'all' | 'unread'

function formatTimestamp(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString()
}

export function NotificationsPage() {
  const { previewUserId } = useAppContext()
  return <NotificationsInbox key={previewUserId ?? 'self'} />
}

function NotificationsInbox() {
  const navigate = useNavigate()
  const [filter, setFilter] = useState<Filter>('all')
  const [snapshot, setSnapshot] = useState<{ filter: Filter; entries: NotificationEntry[]; checkedAt: string } | null>(null)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const visibleSnapshot = snapshot?.filter === filter ? snapshot : null
  const entries = visibleSnapshot?.entries ?? []

  function selectFilter(next: Filter) {
    if (filter !== next) {
      setStatus('loading')
      setFilter(next)
    }
  }

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()

    const load = async () => {
      try {
        const { entries: list } = await fetchNotifications(
          { limit, unreadOnly: filter === 'unread' },
          controller.signal,
        )
        if (!cancelled) {
          setSnapshot({ filter, entries: list, checkedAt: new Date().toISOString() })
          setStatus('ready')
        }
      } catch {
        if (!cancelled) setStatus('error')
      }
    }

    void load()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [filter, limit, attempt])

  const handleRowClick = async (entry: NotificationEntry) => {
    if (!entry.readAt) {
      try {
        await markNotificationReadRequest(entry.id)
        setSnapshot((current) => current && {
          ...current,
          entries: current.entries.map((item) =>
            item.id === entry.id ? { ...item, readAt: new Date().toISOString() } : item,
          ),
        })
      } catch {
        // ignore
      }
    }
    if (entry.link) {
      navigate(entry.link)
    }
  }

  const handleMarkAll = async () => {
    try {
      await markAllNotificationsReadRequest()
      const now = new Date().toISOString()
      setSnapshot((current) => current && {
        ...current,
        entries: current.entries.map((item) => ({ ...item, readAt: item.readAt ?? now })),
      })
    } catch {
      // ignore
    }
  }

  const hasMore = status === 'ready' && entries.length >= limit

  return (
    <section className="page-section">
      <header className="section-heading">
        <div>
          <p className="section-kicker">Inbox</p>
          <h2>Notifications</h2>
        </div>
        <div className="topbar-actions">
          <div className="segmented" role="tablist" aria-label="Filter notifications">
            <button
              aria-pressed={filter === 'all'}
              className={filter === 'all' ? 'segmented-option active' : 'segmented-option'}
              onClick={() => selectFilter('all')}
              type="button"
            >
              All
            </button>
            <button
              aria-pressed={filter === 'unread'}
              className={filter === 'unread' ? 'segmented-option active' : 'segmented-option'}
              onClick={() => selectFilter('unread')}
              type="button"
            >
              Unread
            </button>
          </div>
          <button className="logout-button" onClick={handleMarkAll} type="button">
            Mark all as read
          </button>
        </div>
      </header>

      {status === 'error' ? (
        <NotificationLoadError
          checkedAt={entries.length > 0 ? visibleSnapshot?.checkedAt : undefined}
          onRetry={() => {
            setStatus('loading')
            setAttempt((current) => current + 1)
          }}
        />
      ) : null}

      <EmailNotificationPrefsSection />

      <div className="notifications-page-list">
        {status === 'loading' ? <p role="status" className="notification-empty">Loading...</p> : null}
        {entries.length === 0 ? (
          status === 'ready' ? <p className="notification-empty">No notifications to show.</p> : null
        ) : (
          entries.map((entry) => (
            <button
              className={`notification-page-row ${entry.readAt ? 'read' : 'unread'}`}
              key={entry.id}
              onClick={() => handleRowClick(entry)}
              type="button"
            >
              <div className="notification-page-row-main">
                <span className="notification-message">{entry.message}</span>
                <span className="notification-meta">{formatTimestamp(entry.createdAt)}</span>
              </div>
              {entry.readAt ? null : <span className="notification-dot" aria-hidden="true" />}
            </button>
          ))
        )}
      </div>

      {hasMore ? (
        <div className="notifications-page-footer">
          <button
            className="logout-button"
            onClick={() => {
              setStatus('loading')
              setLimit((current) => current + PAGE_SIZE)
            }}
            type="button"
          >
            Load more
          </button>
        </div>
      ) : null}
    </section>
  )
}
