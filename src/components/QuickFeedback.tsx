import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { Camera, ImagePlus, LoaderCircle, Send, Trash2, X } from 'lucide-react'
import assistantAvatar from '../assets/pbj-assistant.png'
import { useAppContext } from '../AppContext'
import { createFeedbackAbortController, fetchFeatureRequests, uploadFeedbackAttachment } from '../lib/api'
import { captureWorkspace, flattenScreenshot, readScreenshot, type Mark, type Shot } from '../lib/feedbackScreenshot'
import type { FeatureRequestType } from '../lib/types'
import { FeedbackMarkup } from './FeedbackMarkup'
import { navItems } from './navItems'
import './QuickFeedback.css'

const types = { feature: 'Feature', bug: 'Bug', improvement: 'Improvement' }

function browserLabel() {
  const match = navigator.userAgent.match(/(Edg|Firefox|FxiOS|CriOS|Chrome|Version)\/(\d+)/)
  if (!match) return 'Browser'
  const labels: Record<string, string> = { Edg: 'Edge', FxiOS: 'Firefox', CriOS: 'Chrome', Version: 'Safari' }
  return `${labels[match[1]] ?? match[1]} ${match[2]}`
}

function pageContext(path: string) {
  const page = navItems.find(item => path === item.to || path.startsWith(item.to + '/'))?.label ?? 'Workspace'
  // Avoid client IDs, query strings and private links in tracker notifications.
  return { page, detail: `${page} · ${new Date().toISOString()} · ${browserLabel()} · ${window.innerWidth} × ${window.innerHeight}` }
}

type Draft = ReturnType<typeof pageContext> & { capture: Promise<Shot | null> }

export function QuickFeedback() {
  const { sessionUser } = useAppContext()
  const { pathname } = useLocation()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [thanks, setThanks] = useState(false)
  const [overlay, setOverlay] = useState<Element | null>(null)
  const [compact, setCompact] = useState(() => window.matchMedia?.('(max-width: 760px)').matches ?? false)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const media = window.matchMedia?.('(max-width: 760px)')
    function resize() { setCompact(media.matches) }
    media?.addEventListener('change', resize)
    return () => media?.removeEventListener('change', resize)
  }, [])

  useEffect(() => {
    // A native modal makes controls outside it inert. Place the camera inside
    // that top layer while a form is open, leaving the form itself mounted.
    function locate() {
      const modal = document.querySelector('dialog[open]:not([data-quick-feedback])')
      const next = modal ?? document.querySelector('[aria-modal="true"]:not([data-quick-feedback]), .modal-overlay, .report-modal-overlay')
      setOverlay(previous => previous === next ? previous : next)
    }
    const observer = new MutationObserver(locate)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] })
    locate()
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!thanks) return
    const timer = window.setTimeout(() => setThanks(false), 5000)
    return () => window.clearTimeout(timer)
  }, [thanks])

  function open() {
    if (draft) return
    setThanks(false)
    setDraft({ ...pageContext(pathname), capture: captureWorkspace().catch(() => null) })
  }

  const camera = <button ref={trigger} type="button" className={overlay ? 'bell-button qf-camera floating' : 'bell-button qf-camera'}
    data-quick-feedback="" aria-label="Quick Feedback" aria-haspopup="dialog" title="Quick Feedback"
    onMouseDown={event => { event.preventDefault(); event.stopPropagation() }}
    onPointerDown={event => event.stopPropagation()}
    onClick={event => { event.stopPropagation(); open() }}>
    <Camera size={19} aria-hidden="true" />
  </button>
  const host = overlay instanceof HTMLDialogElement ? overlay : document.body
  const name = sessionUser.id === 'emp-patrice' ? 'Brittany' : sessionUser.name.trim().split(/\s+/)[0]
  return <>
    {overlay || compact ? createPortal(camera, host) : camera}
    {draft && createPortal(<FeedbackDialog draft={draft} finish={saved => {
      setDraft(null)
      setThanks(saved)
      window.requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
    }} />, document.body)}
    {thanks && createPortal(<div className="qf-thanks" data-quick-feedback="" role="status">
      <img src={assistantAvatar} width="58" height="58" alt="" />
      <div><strong>Thanks{name ? `, ${name}` : ''}!</strong><span>I got your update.</span></div>
      <button type="button" aria-label="Dismiss thank you" onClick={() => setThanks(false)}><X size={17} /></button>
    </div>, host)}
  </>
}

function FeedbackDialog({ draft, finish }: { draft: Draft; finish: (saved: boolean) => void }) {
  const { addFeatureRequest, sessionUser } = useAppContext()
  const uncertain = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const notesInput = useRef<HTMLTextAreaElement>(null)
  const [notes, setNotes] = useState('')
  const [type, setType] = useState<FeatureRequestType>('feature')
  const [image, setImage] = useState<Shot | null>(null)
  const [marks, setMarks] = useState<Mark[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<{ id: string; file: File; uploadId: string } | null>(null)
  const signal = useRef<AbortSignal | null>(null)
  const locked = busy || Boolean(pending)

  useLayoutEffect(() => {
    const element = dialog.current!
    const controller = createFeedbackAbortController()
    signal.current = controller.signal
    element.showModal()
    notesInput.current?.focus({ preventScroll: true })
    void draft.capture.then(result => {
      if (controller.signal.aborted) return
      setImage(result)
      setLoading(false)
      if (!result) setError('Capture failed. Add a screenshot or submit just your notes.')
    })
    return () => { controller.abort(); element.close() }
  }, [draft])

  function dismiss() {
    if (busy) return
    const warning = pending ? 'The update is saved. Close without retrying the screenshot?' : 'Discard your feedback draft?'
    if ((pending || notes.trim() || marks.length) && !window.confirm(warning)) return
    finish(false)
  }

  // Several existing forms listen for Escape on window. Preserve their work.
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      dialog.current?.querySelector<HTMLButtonElement>('[aria-label="Close Quick Feedback"]')?.click()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [])

  async function choose(file: File) {
    setLoading(true)
    setError('')
    try {
      const next = await readScreenshot(file)
      setImage(next)
      setMarks([])
    } catch {
      setError('Could not open that image. Choose a PNG, JPG, or WebP up to 10 MB.')
    } finally { setLoading(false) }
  }

  async function submit() {
    const active = signal.current
    if (!active || active.aborted || busy || loading || !notes.trim()) return
    setBusy(true)
    setError('')
    let attachment = pending
    try {
      if (!attachment) {
        const file = image ? await flattenScreenshot(image, marks) : null
        if (active.aborted) return
        const firstLine = notes.trim().split(/\r?\n/)[0]
        const input = {
          title: `${draft.page}: ${firstLine}`.slice(0, 120),
          description: `${notes.trim()}\n\n${draft.detail}`,
          type,
        }
        // A dropped response can hide a successful create. Look for this exact
        // draft (including its original timestamp) before another POST.
        const existing = uncertain.current && (await fetchFeatureRequests()).find(item =>
          item.userId === sessionUser.id && item.description === input.description && item.type === input.type)
        if (active.aborted) return
        uncertain.current = true
        const request = existing || await addFeatureRequest(input)
        uncertain.current = false
        if (active.aborted) return
        if (file) {
          attachment = { id: request.id, file, uploadId: crypto.randomUUID() }
          setPending(attachment)
        }
      }
      if (attachment) await uploadFeedbackAttachment(attachment.id, attachment.file, attachment.uploadId, active)
      if (!active.aborted) finish(true)
    } catch (failure) {
      if (!active.aborted) setError(attachment
        ? 'Your update was saved. Retry the screenshot here to attach it to the same ticket.'
        : failure instanceof Error ? failure.message : 'Unable to save this update. Please try again.')
    } finally { setBusy(false) }
  }

  return <dialog ref={dialog} data-quick-feedback="" className="qf-dialog" aria-labelledby="qf-heading"
    onMouseDown={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); dismiss() }} onClick={event => event.stopPropagation()}>
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <header>
        <Camera size={22} aria-hidden="true" />
        <h2 id="qf-heading">Quick Feedback</h2>
        <button type="button" aria-label="Close Quick Feedback" disabled={busy} onClick={dismiss}><X size={20} /></button>
      </header>
      <div className="qf-body">
        <section aria-label="Screenshot">
          <div className="qf-image-heading"><strong>{draft.page}</strong>
            {!loading && (image ?
              <button type="button" disabled={locked} onClick={() => { setImage(null); setMarks([]); setError('') }}>
                <Trash2 size={15} /> Remove screenshot
              </button> :
              <label className="qf-file"><ImagePlus size={16} /> Add screenshot
                <input type="file" accept="image/png,image/jpeg,image/webp" disabled={locked} onChange={event => {
                  const file = event.target.files?.[0]
                  if (file) void choose(file)
                  event.target.value = ''
                }} />
              </label>)}
          </div>
          {loading ? <p className="qf-loading" role="status"><LoaderCircle size={20} /> Preparing screenshot…</p> :
            image ? <FeedbackMarkup image={image} marks={marks} onChange={setMarks} disabled={locked} />
              : <p>Only your notes and page details will be sent.</p>}
        </section>
        <section aria-label="Request details" className="qf-details">
          <fieldset disabled={locked}><legend>Request type</legend>
            <div>{(Object.keys(types) as FeatureRequestType[]).map(id =>
              <button type="button" key={id} aria-pressed={id === type} onClick={() => setType(id)}>{types[id]}</button>)}</div>
          </fieldset>
          <label htmlFor="qf-notes">What would you like to change?</label>
          <textarea id="qf-notes" className="input" rows={6} placeholder="Tell Alex what you need…" ref={notesInput}
            required maxLength={2000 - draft.detail.length - 2} value={notes} disabled={locked}
            onChange={event => setNotes(event.target.value)} />
          <p>Page, time, and browser details are included. Only owners can see this request.</p>
          {error && <p role="alert">{error}</p>}
        </section>
      </div>
      <footer>
        <button className="secondary-action" type="button" onClick={dismiss} disabled={busy}>{pending ? 'Close' : 'Cancel'}</button>
        <button className="primary-action" disabled={busy || loading || !notes.trim()} type="submit">
          <Send size={16} />{busy ? 'Sending…' : pending ? 'Retry screenshot' : 'Submit update'}
        </button>
      </footer>
    </form>
  </dialog>
}
