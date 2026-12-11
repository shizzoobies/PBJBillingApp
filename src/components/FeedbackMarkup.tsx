import { useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { ArrowUpRight, Circle, Hand, Square, Undo2, ZoomIn, ZoomOut } from 'lucide-react'
import { paintScreenshot, type Mark, type Point, type Shot, type Tool } from '../lib/feedbackScreenshot'

const choices = [
  { id: 'arrow', label: 'Arrow', Icon: ArrowUpRight },
  { id: 'circle', label: 'Circle', Icon: Circle },
  { id: 'blackout', label: 'Black out', Icon: Square },
] as const

export function FeedbackMarkup({ image, marks, onChange, disabled }: {
  image: Shot
  marks: Mark[]
  onChange: (marks: Mark[]) => void
  disabled: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [tool, setTool] = useState<Tool>('arrow')
  const [zoom, setZoom] = useState(false)
  const [pan, setPan] = useState(false)
  const [cursor, setCursor] = useState<Point>({ x: image.width / 2, y: image.height / 2 })
  const [keyboard, setKeyboard] = useState(false)
  const active = useRef<{ id: number; start: Point; previous: Mark[] } | null>(null)

  useLayoutEffect(() => {
    if (canvas.current) paintScreenshot(canvas.current, image, marks)
  }, [image, marks])

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.min(image.width, Math.max(0, (event.clientX - bounds.left) * image.width / bounds.width)),
      y: Math.min(image.height, Math.max(0, (event.clientY - bounds.top) * image.height / bounds.height)),
    }
  }

  // Keep the visible mark in the same list used for export, including a partial drag.
  function move(id: number, end: Point) {
    const drag = active.current
    if (!drag || drag.id !== id) return
    const { start, previous } = drag
    if (start.x === end.x && start.y === end.y) onChange(previous)
    else onChange([...previous, { start, end, tool }])
  }

  function keyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    if (pan || disabled || (active.current && active.current.id !== -1)) return
    const step = event.shiftKey ? 1 : Math.max(4, Math.round(image.width / 60))
    const { x, y } = cursor
    const directions: Record<string, Point> = {
      ArrowLeft: { x: Math.max(0, x - step), y },
      ArrowRight: { x: Math.min(image.width, x + step), y },
      ArrowUp: { x, y: Math.max(0, y - step) },
      ArrowDown: { x, y: Math.min(image.height, y + step) },
    }
    if (event.key === 'Enter' || event.key === ' ') {
      active.current = active.current ? null : { id: -1, start: cursor, previous: marks }
    } else if (directions[event.key]) {
      setCursor(directions[event.key])
      move(-1, directions[event.key])
    } else return
    event.preventDefault()
    setKeyboard(true)
  }

  return <div className="qf-editor">
    <div role="group" aria-label="Screenshot tools" className="qf-tools">
      {choices.map(({ id, label, Icon }) =>
        <button type="button" key={id} aria-pressed={!pan && tool === id} disabled={disabled}
          onClick={() => { setPan(false); setTool(id) }}>
          <Icon size={16} aria-hidden="true" fill={id === 'blackout' ? 'currentColor' : 'none'} />{label}
        </button>)}
      {zoom && <button type="button" aria-pressed={pan} onClick={() => setPan(!pan)}>
        <Hand size={16} aria-hidden="true" /> Pan
      </button>}
      <button type="button" aria-label="Undo last mark" title="Undo last mark" disabled={disabled || !marks.length}
        onClick={() => onChange(marks.slice(0, -1))}><Undo2 size={17} /></button>
      <button type="button" aria-label={zoom ? 'Fit screenshot' : 'Zoom in'} title={zoom ? 'Fit screenshot' : 'Zoom in'}
        onClick={() => { setZoom(!zoom); setPan(false) }}>{zoom ? <ZoomOut size={17} /> : <ZoomIn size={17} />}</button>
    </div>
    <div className="qf-viewport" tabIndex={zoom ? 0 : undefined} role="region" aria-label="Screenshot preview">
      <div className={zoom ? 'qf-image enlarged' : 'qf-image'} style={{ aspectRatio: image.width / image.height,
        maxWidth: zoom ? undefined : `calc(var(--qf-height) * ${image.width / image.height})` }}>
        <canvas ref={canvas} aria-label="Mark up screenshot" aria-describedby="qf-directions" tabIndex={disabled ? -1 : 0}
          className={pan ? 'qf-pan' : undefined}
          onKeyDown={keyDown}
          onBlur={() => { setKeyboard(false); if (active.current?.id === -1) active.current = null }}
          onFocus={event => setKeyboard(event.currentTarget.matches(':focus-visible'))}
          onPointerDown={event => {
            if (pan || disabled || event.button !== 0 || !event.isPrimary) return
            setKeyboard(false)
            event.currentTarget.setPointerCapture(event.pointerId)
            active.current = { id: event.pointerId, start: point(event), previous: marks }
          }}
          onPointerMove={event => move(event.pointerId, point(event))}
          onPointerUp={event => {
            if (active.current?.id !== event.pointerId) return
            move(event.pointerId, point(event))
            active.current = null
          }}
          onLostPointerCapture={event => { if (active.current?.id === event.pointerId) active.current = null }}
        />
        {keyboard && <span className="qf-cursor" style={{ left: cursor.x / image.width * 100 + '%', top: cursor.y / image.height * 100 + '%' }} />}
      </div>
    </div>
    <p id="qf-directions">{pan ? 'Scroll to move the image. Choose a tool to mark it.' : 'Drag to mark the image. Black out private details before sending.'}
      <span className="visually-hidden"> Use arrow keys to move, Shift for fine control, and Enter to start and finish a mark.</span>
    </p>
  </div>
}
