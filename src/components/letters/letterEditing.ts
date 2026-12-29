import type { KeyboardEvent } from 'react'
import { wrapBold, wrapUnderline } from '../../../lib/letter-bold.js'
import { esignTagProblem, fillTemplate } from '../../../lib/letter-template.js'

/**
 * The pieces every letter editor shares (Letters, the engagement editor and the
 * engagement section library in Settings): placeholder chips that drop a
 * `{{token}}` at the caret, and the B button / Ctrl+B that put `**` around the
 * selection - the same `**bold**` rule the server renders (lib/letter-bold.js).
 */

export type TextBox = HTMLInputElement | HTMLTextAreaElement

/**
 * Put `{{key}}` where the caret is (over any selection) and put the caret after it.
 * `box` reads the element at call time and again after the re-render.
 */
export function insertPlaceholder(
  box: () => TextBox | null,
  text: string,
  key: string,
  setText: (next: string) => void,
) {
  const token = `{{${key}}}`
  const element = box()
  const start = element?.selectionStart ?? text.length
  const end = element?.selectionEnd ?? start
  setText(text.slice(0, start) + token + text.slice(end))
  window.requestAnimationFrame(() => {
    const target = box()
    if (!target) return
    target.focus()
    target.setSelectionRange(start + token.length, start + token.length)
  })
}

/** A bullet is an ordinary printable character in all three document formats. */
export function toggleBulletLines(text: string, start: number, end: number) {
  const from = text.slice(0, start).lastIndexOf('\n') + 1
  const nextBreak = text.indexOf('\n', end > start ? end - 1 : end)
  const to = nextBreak < 0 ? text.length : nextBreak
  const lines = text.slice(from, to).split('\n')
  const bullet = /^([ \t]*)•[ \t]?/
  const remove = lines.some((line) => line.trim()) && lines.every((line) => !line.trim() || bullet.test(line))
  const formatted = lines.map((line) => {
    if (remove) return line.replace(bullet, '$1')
    if ((!line.trim() && lines.length > 1) || bullet.test(line)) return line
    return line.replace(/^([ \t]*)/, '$1• ')
  }).join('\n')
  const value = text.slice(0, from) + formatted + text.slice(to)
  if (start === end) {
    const caret = Math.max(from, start + value.length - text.length)
    return { value, start: caret, end: caret }
  }
  return { value, start: from, end: from + formatted.length }
}

export type LetterFormat = 'bold' | 'underline' | 'bullets'

/** Keep the selection after applying formatting, including any placeholder it touches. */
export function toggleFormat(
  box: () => TextBox | null,
  text: string,
  setText: (next: string) => void,
  format: LetterFormat = 'bold',
) {
  const element = box()
  let start = element?.selectionStart ?? text.length
  let end = element?.selectionEnd ?? start
  for (const match of text.matchAll(/\{\{[^{}\n]*\}\}/g)) {
    const after = match.index + match[0].length
    if (start > match.index && start < after) start = match.index
    if (end > match.index && end < after) end = after
  }
  const change = { bold: wrapBold, underline: wrapUnderline, bullets: toggleBulletLines }[format]
  const next = change(text, start, end)
  if (element && element.maxLength > 0 && next.value.length > element.maxLength) {
    window.alert('This formatting would exceed the length limit. Shorten the text first.')
    return
  }
  setText(next.value)
  window.requestAnimationFrame(() => {
    const target = box()
    if (!target) return
    target.focus()
    target.setSelectionRange(next.start, next.end)
  })
}

export const toggleBold = toggleFormat

/** Ctrl+B (Cmd+B on a Mac), without Alt. */
export function isBoldShortcut(event: KeyboardEvent<HTMLElement>) {
  return (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'b'
}

export function engagementShortcut(event: KeyboardEvent<HTMLElement>) {
  if (isBoldShortcut(event)) return 'bold'
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'u') {
    return 'underline'
  }
}

/**
 * "{{a}} is / {{a}}, {{b}} are not placeholders the app fills in. Send will refuse ..." A key that
 * reads as a SignWell field tag (`{{initial:2:y}}`) gets the sentence saying why instead.
 */
export function unknownPlaceholderSentence(unknown: string[]): string {
  const sentences = [
    ...new Set(unknown.map(esignTagProblem).filter((problem): problem is string => Boolean(problem))),
  ]
  const tokens = unknown.filter((key) => !esignTagProblem(key)).map((key) => `{{${key}}}`)
  if (tokens.length > 0) {
    sentences.unshift(
      tokens.length > 1
        ? `${tokens.join(', ')} are not placeholders the app fills in`
        : `${tokens[0]} is not a placeholder the app fills in`,
    )
  }
  return `${sentences.join('. ')}. Send will refuse until ${unknown.length > 1 ? 'they are' : 'it is'} changed.`
}

/**
 * The preview's notes for unknown placeholders: the plain ones in one note, and each e-sign field tag
 * problem (a second signer, spaces, in the email) in its own words, as the editor says it.
 */
export function unknownPreviewNotes(unknown: string[]): string[] {
  const notes: string[] = []
  const plain = unknown.filter((key) => !esignTagProblem(key))
  if (plain.length > 0) {
    notes.push(`Not a placeholder the app fills in: ${plain.map((key) => `{{${key}}}`).join(', ')}. Send refuses until it is fixed.`)
  }
  for (const problem of new Set(unknown.map(esignTagProblem))) {
    if (problem) notes.push(`${problem}. Send refuses until it is fixed.`)
  }
  return notes
}

/** "E-sign fields in the body: 2" for the SignWell field tags in a letter body, or '' when it has none. */
export function esignFieldCount(letterBody: string): string {
  const count = fillTemplate(letterBody, {}).esignTags.length
  return count > 0 ? `E-sign fields in the body: ${count}` : ''
}
