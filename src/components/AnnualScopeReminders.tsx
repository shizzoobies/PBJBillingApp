import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchClientScopeReviewRoster, type ClientScopeReviewRoster } from '../lib/api'
import { CLIENT_SCOPE_REVIEW_ANCHOR } from '../lib/clientSections'

const serviceDayLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

function formatStart(day: string) {
  return serviceDayLabel.format(new Date(day + 'T00:00:00Z'))
}

function clientReviewLink(clientId: string) {
  return '/clients/' + encodeURIComponent(clientId) + '?tab=scope#' + CLIENT_SCOPE_REVIEW_ANCHOR
}

export function AnnualScopeReminders() {
  const [roster, setRoster] = useState<ClientScopeReviewRoster | 'error' | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const refresh = () => setVersion((previous) => previous + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const next = await fetchClientScopeReviewRoster(controller.signal)
        if (!controller.signal.aborted) setRoster(next)
      } catch {
        if (!controller.signal.aborted) setRoster('error')
      }
    }
    void load()
    return () => controller.abort()
  }, [version])

  if (!roster || (roster !== 'error' && !roster.decemberYear && !roster.reviews.length)) return null
  return (
    <section className="dashboard-section dashboard-scope-reviews" aria-label="Annual scope reviews">
      <h2>Annual scope reviews</h2>
      {roster === 'error' ? (
        <p>Could not load annual scope reviews. <button type="button" className="link-button"
          onClick={() => setVersion((value) => value + 1)}>Retry</button></p>
      ) : (
        <>
          {roster.reviews.length ? (
            <ul>
              {roster.reviews.map(({ clientId, name, year }) => (
                <li key={clientId}><Link to={clientReviewLink(clientId)}>{name}</Link> · {year} review due</li>
              ))}
            </ul>
          ) : (
            <p>No annual scope reviews are due for {roster.decemberYear}.</p>
          )}
          {roster.decemberYear ? (
            <p className="muted-text">Active clients become due in December after one full year of service.</p>
          ) : null}
          {roster.missingStarts.length ? (
            <>
              <h3>Service start needed</h3>
              <p>Open a client to enter their actual service start date.</p>
              <ul>
                {roster.missingStarts.map(({ clientId, name }) => (
                  <li key={clientId}><Link to={clientReviewLink(clientId)}>{name}</Link></li>
                ))}
              </ul>
            </>
          ) : null}
          {roster.notYetDue.length ? (
            <details>
              <summary>Check service start dates ({roster.notYetDue.length})</summary>
              <p>Open a client to correct their start date if service began earlier.</p>
              <ul>
                {roster.notYetDue.map(({ clientId, name, serviceStart, recordedStart, ownerSet }) => (
                  <li key={clientId}>
                    <Link to={clientReviewLink(clientId)}>{name}</Link>
                    {' · '}{ownerSet ? 'Owner-set start ' : 'Earliest service record '}
                    <time dateTime={serviceStart}>{formatStart(serviceStart)}</time>
                    {ownerSet && recordedStart && recordedStart !== serviceStart ? (
                      <> · Earliest service record <time dateTime={recordedStart}>{formatStart(recordedStart)}</time></>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </section>
  )
}
