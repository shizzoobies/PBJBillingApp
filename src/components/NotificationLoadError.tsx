type NotificationLoadErrorProps = {
  checkedAt?: string
  onRetry: () => void
}

export function NotificationLoadError({ checkedAt, onRetry }: NotificationLoadErrorProps) {
  return (
    <div className="notification-load-error">
      <p role="alert">Couldn&apos;t load notifications.</p>
      {checkedAt ? (
        <p>Showing notifications last checked {new Date(checkedAt).toLocaleString()}.</p>
      ) : null}
      <button type="button" className="link-button" onClick={onRetry}>Retry</button>
    </div>
  )
}
