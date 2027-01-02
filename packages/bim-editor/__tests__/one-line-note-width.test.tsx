/** @jest-environment jsdom */
// SPDX-License-Identifier: Apache-2.0
// #527: typing over a one-line note nobody gave a width widens its box, so the words aren't saved as a column of letters.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { DEFAULT_NOTE_WIDTH_MM, resolveNote, type Command } from '@permitzip/bim-kernel'
import { twoLevels } from '../../bim-kernel/__tests__/a13a-fixtures'
import { DrawingCanvas } from '../src/editor/views-sheets/DrawingCanvas'
import { TooltipProvider } from '../src/ui/tooltip'

jest.mock('../src/editor/views-sheets/notes/note-fonts', () => ({ useNoteFonts: () => 'fallback' }))

// Loaded before the edit is timed: cold module setup can outlive the first test.
import '../src/editor/views-sheets/notes/NoteEditor'

beforeAll(() => {
  Range.prototype.getClientRects ??= () => document.body.getClientRects()
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
})

const LONG = 'COORDINATE THE SLEEVE WITH THE BEAM ABOVE BEFORE THE POUR'

async function typeOver(width?: number) {
  const m = twoLevels('one-line-note')
  m.ok({ type: 'create_sheet', sheetId: 's', number: 'E-2', name: 'Notes' })
  m.ok(width === undefined
    ? { type: 'add_drawing_item', itemId: 'n', ownerId: 's', shape: 'text', points: [{ x: 50, y: 60 }], text: 'X' }
    : { type: 'create_text_note', itemId: 'n', ownerId: 's', at: { x: 50, y: 60 }, width, paragraphs: [{ runs: [{ text: 'X' }] }] })
  render(<TooltipProvider>
    <DrawingCanvas target={{ kind: 'sheet', sheetId: 's' }} model={m.head} sheetTitle={{ projectName: 'Notes', projectNumber: '1', firmName: 'Test' }}
      canEdit blockedReason="" submit={(command: Command) => { m.ok(command); return null }} onOpenView={jest.fn()} />
  </TooltipProvider>)
  fireEvent.doubleClick(screen.getByTestId('note-hit-n'))
  const editor = await screen.findByTestId('note-editor', {}, { timeout: 5000 })
  await act(async () => {
    const text = editor.querySelector('p')?.firstChild
    if (!text) throw new Error('the note opened empty')
    text.textContent = LONG
    fireEvent.input(editor, { inputType: 'insertText' })
  })
  fireEvent.click(screen.getByTestId('note-done'))
  const note = m.head.elements.n
  if (note?.kind !== 'drawing_item') throw new Error('no note')
  return resolveNote(note)?.note
}

test('one nobody gave a width takes the default', async () => {
  const note = await typeOver()
  expect(note?.paragraphs[0]?.runs.map((r) => r.text).join('')).toBe(LONG)
  expect(note?.box).toMatchObject({ width: DEFAULT_NOTE_WIDTH_MM, height: null, rotation: 0 })
})

test('one given a width keeps it', async () => {
  expect((await typeOver(20))?.box).toMatchObject({ width: 20 })
})
