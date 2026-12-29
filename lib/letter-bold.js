/**
 * Bold text in the engagement letter (featreq-5e195707, Brittany's send-back of
 * 2026-10-10): she bolds a phrase in the email or the letter by wrapping it in
 * double asterisks, `**like this**`, which the B button and Ctrl/Cmd+B on the
 * Letters page type for her.
 *
 * Pure on purpose (no store, no env, no node built-ins): the page imports
 * `wrapBold` for the button, the server renders `boldRuns` into the email's
 * `<strong>` and the PDF's bold face. The bold runs are read from the template
 * AS TYPED and the placeholders are filled inside each run afterwards
 * (`letterParagraphs`), so `**{{client_name}}**` bolds the client's name while
 * a value that happens to contain `**` prints literally and never becomes markup.
 *
 * The rule, kept small so nothing typed is ever swallowed:
 *  - `**` opens a run and the NEXT `**` closes it. The run is bold when there is
 *    something other than spaces between the two.
 *  - An opening `**` with no closing one, and an empty or blank pair (`****`,
 *    `** **`), stay in the text as typed.
 *  - Runs never cross a paragraph: the callers split on blank lines first.
 */

import { esignTagText, isEsignTag } from './letter-template.js'

const MARK = '**'
/** Every `{{...}}` token; the ones `isEsignTag` accepts become runs of their own. */
const TOKENS = /(\{\{[^{}]*\}\})/

/**
 * Split one paragraph into plain and bold runs.
 *
 * @param {string} text
 * @returns {Array<{text: string, bold: boolean}>}  in order; adjacent runs never both plain
 */
export function boldRuns(text) {
  const source = String(text ?? '')
  const runs = []
  let plain = ''
  let at = 0
  while (at < source.length) {
    const open = source.indexOf(MARK, at)
    if (open < 0) break
    const close = source.indexOf(MARK, open + MARK.length)
    if (close < 0) break
    const inner = source.slice(open + MARK.length, close)
    if (!inner.trim()) {
      // `****` or `** **`: not a run. Keep the opening marker as typed and look again after it.
      plain += source.slice(at, open + MARK.length)
      at = open + MARK.length
      continue
    }
    plain += source.slice(at, open)
    if (plain) runs.push({ text: plain, bold: false })
    plain = ''
    runs.push({ text: inner, bold: true })
    at = close + MARK.length
  }
  plain += source.slice(at)
  if (plain) runs.push({ text: plain, bold: false })
  return runs
}

/** Read underline pairs in engagement templates before filling any client values.
 * A pair can include bold runs. Unmatched markers stay literal.
 */
function engagementRuns(text) {
  const result = []
  let pending = null
  for (const { text: piece, bold } of boldRuns(text)) {
    for (const part of piece.split(/(\[u\]|\[\/u\])/)) {
      if (!part) continue
      if (part === '[u]') {
        if (pending) result.push(...pending)
        pending = [{ text: part, bold }]
      } else if (part === '[/u]' && pending) {
        const content = pending.slice(1)
        if (content.some((run) => run.text.trim())) {
          for (const run of content) result.push({ ...run, underline: true })
        } else result.push(...pending, { text: part, bold })
        pending = null
      } else {
        const target = pending ?? result
        target.push({ text: part, bold })
      }
    }
  }
  if (pending) result.push(...pending)
  return result
}

/**
 * A blank line - two line breaks with nothing but spaces or tabs between them -
 * starts a new paragraph. The renderers and the B button (`wrapBold`) use this
 * same rule, so a selection bolded one paragraph at a time renders that way.
 */
export const PARAGRAPH_SPLIT = /\n[ \t]*\n/

/**
 * A letter's text as paragraphs of runs, ready to draw: split into paragraphs,
 * each paragraph's `**bold**` runs read from the text AS TYPED, then `fill`
 * applied inside each run. Reading the runs before filling means a filled-in
 * value is never markup: a client named "A**B" prints its asterisks, while
 * `**{{client_name}}**` still bolds the name.
 *
 * A SignWell field tag (`{{initial:1:y}}`, `isEsignTag` in lib/letter-template.js) becomes a
 * run of its own, `{ text: tag, bold: false, esignTag: true }`: never filled, never bold, so
 * the PDF can print it invisibly in its place (task 17). Its type and required flag are
 * written in lower case (`esignTagText`).
 *
 * A paragraph is trimmed at its edges after filling, empty runs are dropped, and a
 * paragraph left blank (say, a placeholder that filled to nothing) is left out.
 *
 * @param {string} text  the template text (or already-filled text, with no `fill`)
 * @param {(text: string) => string} [fill]  fills the placeholders in one run
 * @param {{ underline?: boolean }} [options]
 * @returns {Array<Array<{text: string, bold: boolean, underline?: true, esignTag?: true}>>}
 */
export function letterParagraphs(text, fill = (value) => value, { underline = false } = {}) {
  const paragraphs = []
  for (const paragraph of String(text ?? '').replace(/\r\n?/g, '\n').split(PARAGRAPH_SPLIT)) {
    const runs = (underline ? engagementRuns : boldRuns)(paragraph.trim())
      .flatMap((run) => {
        // Odd pieces of the split are tokens; a tag stands alone, the rest is filled together.
        const pieces = run.text.split(TOKENS)
        const out = []
        let pending = ''
        pieces.forEach((piece, index) => {
          if (index % 2 === 1 && isEsignTag(piece)) {
            if (pending) out.push({ ...run, text: String(fill(pending) ?? '') })
            pending = ''
            out.push({ text: esignTagText(piece), bold: false, esignTag: true })
          } else pending += piece
        })
        if (pending) out.push({ ...run, text: String(fill(pending) ?? '') })
        return out
      })
      .filter((run) => run.text !== '')
    if (runs.length > 0) {
      runs[0] = { ...runs[0], text: runs[0].text.trimStart() }
      const last = runs.length - 1
      runs[last] = { ...runs[last], text: runs[last].text.trimEnd() }
    }
    const kept = runs.filter((run) => run.text !== '')
    if (kept.some((run) => run.text.trim())) paragraphs.push(kept)
  }
  return paragraphs
}

/** The paragraph with its bold markers taken out (the email's plain-text part). Unmatched `**` stay. */
export function withoutBoldMarks(text) {
  return boldRuns(text)
    .map((run) => run.text)
    .join('')
}

/** A blank line between two paragraphs (PARAGRAPH_SPLIT), kept as a separator when a selection spans several. */
const PARAGRAPH_BREAK = /(\n[ \t]*\n\s*)/

/**
 * What the B button (and Ctrl/Cmd+B) does to a text box: wrap the selection in
 * `**`, or take the markers off when the selection is already bold. With no
 * selection it types `****` and puts the caret between the pairs. Spaces at the
 * edges of a selection are left outside the markers (a double-click selects the
 * word's trailing space), and a selection that spans paragraphs is bolded one
 * paragraph at a time, because a run never crosses a blank line.
 *
 * @param {string} value  the box's text
 * @param {number} start  selectionStart
 * @param {number} end    selectionEnd
 * @returns {{value: string, start: number, end: number}}  the new text and selection
 */
export function wrapBold(value, start, end) {
  return wrapSelection(value, start, end, MARK, MARK)
}

export function wrapUnderline(value, start, end) {
  return wrapSelection(value, start, end, '[u]', '[/u]')
}

function wrapSelection(value, start, end, open, close) {
  const text = String(value ?? '')
  let from = Math.max(0, Math.min(Number(start) || 0, text.length))
  let to = Math.max(from, Math.min(Number(end) || 0, text.length))
  const selected = text.slice(from, to)
  const lead = selected.length - selected.trimStart().length
  const trail = selected.length - selected.trimEnd().length
  if (lead + trail >= selected.length) {
    // No selection (or only spaces): the caret goes between a fresh pair, or an empty pair
    // around the caret is taken back out.
    from = to
    if (text.slice(from - open.length, from) === open && text.slice(from, from + close.length) === close) {
      const next = text.slice(0, from - open.length) + text.slice(from + close.length)
      return { value: next, start: from - open.length, end: from - open.length }
    }
    const next = `${text.slice(0, from)}${open}${close}${text.slice(from)}`
    return { value: next, start: from + open.length, end: from + open.length }
  }
  from += lead
  to -= trail
  const inner = text.slice(from, to)

  // Already formatted, markers just outside the selection: take them off.
  if (text.slice(from - open.length, from) === open && text.slice(to, to + close.length) === close) {
    const next = text.slice(0, from - open.length) + inner + text.slice(to + close.length)
    return { value: next, start: from - open.length, end: to - open.length }
  }
  // Already formatted, markers inside the selection: take them off.
  if (inner.length > open.length + close.length && inner.startsWith(open) && inner.endsWith(close)) {
    const bare = inner.slice(open.length, -close.length)
    if (!bare.includes(open)) {
      const next = text.slice(0, from) + bare + text.slice(to)
      return { value: next, start: from, end: from + bare.length }
    }
  }

  const pieces = inner.split(PARAGRAPH_BREAK)
  const remove = pieces.length > 1 && pieces.every((piece, index) => {
    const trimmed = piece.trim()
    return index % 2 === 1 || !trimmed ||
      (trimmed.startsWith(open) && trimmed.endsWith(close) && !trimmed.slice(open.length, -close.length).includes(open))
  })
  const wrapped = pieces
    .map((piece, index) => {
      if (index % 2 === 1 || !piece.trim()) return piece
      const pieceLead = piece.slice(0, piece.length - piece.trimStart().length)
      const pieceTrail = piece.slice(piece.trimEnd().length)
      if (remove) return pieceLead + piece.trim().slice(open.length, -close.length) + pieceTrail
      // Extending an underline over a longer phrase must not leave nested markers in the output.
      const content = open === '[u]' ? piece.trim().replace(/\[u\]([\s\S]*?)\[\/u\]/g, '$1') : piece.trim()
      return `${pieceLead}${open}${content}${close}${pieceTrail}`
    })
    .join('')
  const next = text.slice(0, from) + wrapped + text.slice(to)
  return { value: next, start: from, end: from + wrapped.length }
}
