import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchDueScopeReviews, type DueScopeReview } from '../lib/api'

export function AnnualScopeReminders() {
  const [reviews, setReviews] = useState<DueScopeReview[]>([])
  const [failed, setFailed] = useState(false)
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
        const rows = await fetchDueScopeReviews(controller.signal)
        if (!controller.signal.aborted) {
          setReviews(rows)
          setFailed(false)
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void load()
    return () => controller.abort()
  }, [version])
  if (!failed && !reviews.length) return null
  return (
    <section className="dashboard-section" aria-label="Annual scope reviews">
      <h2>Annual scope reviews</h2>
      {failed ? <p>Could not refresh the review list. <button type="button" className="link-button"
        onClick={() => setVersion((value) => value + 1)}>Retry</button></p> : (
        <ul>{reviews.map(({ clientId, name, year }) => (
          <li key={clientId}><Link to={'/clients/' + encodeURIComponent(clientId) + '?tab=scope'}>
            {name}</Link> · {year} review due</li>
        ))}</ul>
      )}
    </section>
  )
}
