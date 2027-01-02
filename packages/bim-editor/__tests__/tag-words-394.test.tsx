/** @jest-environment jsdom */
/** Typing words on one tag in the editor (#394): what the field shows, the one edit it sends, and going back. */
import '@testing-library/jest-dom'
import { fireEvent, render, screen } from '@testing-library/react'
import { DEFAULT_SETTINGS, asRevision, builtinPartType, commandSchema, executeCommand, organizationOf, tagLines, type Command, type DrawingItem, type ModelState } from '@permitzip/bim-kernel'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { EditorHostProvider } from '../src/host'
import { createLocalEditorHost } from '../src/host/local'
import { AnnotationProperties } from '../src/editor/views-sheets/AnnotationProperties'
import { tagWordsCommand } from '../src/editor/views-sheets/annotation-tools'

const CLEANOUT = 'builtin:plumbing-cleanout-floor@1'

function apply(m: ModelState, command: Command): ModelState {
  const r = executeCommand(m, commandSchema.parse(command))
  if (!r.ok) throw new Error(r.error.message)
  return r.model
}

function model(): ModelState {
  let m: ModelState = { modelId: 'words', revision: asRevision(1), elements: {}, connections: [], settings: DEFAULT_SETTINGS }
  m = apply(m, { type: 'create_level', levelId: 'L1', name: 'Level 1', elevationMm: 0 })
  m = apply(m, { type: 'place_part', partId: 'co-1', typeId: CLEANOUT, partType: builtinPartType(CLEANOUT)!.definition, levelId: 'L1', discipline: 'plumbing', position: { x: 0, y: 0 }, mark: 'FCO-1' })
  m = apply(m, { type: 'create_view', viewId: 'plan', name: 'Plan', viewType: 'floor_plan', props: { level: 'L1' } })
  return apply(m, { type: 'add_drawing_item', itemId: 't', ownerId: 'plan', shape: 'tag', points: [{ x: 500, y: 900 }], tag: { elementId: 'co-1', template: 'mark', leader: true } })
}
const tagOf = (m: ModelState) => m.elements['t'] as DrawingItem
const printed = (m: ModelState) => tagLines(m, tagOf(m).tag!)

function show(m: ModelState, onTagWords: (w: string) => void) {
  const host = createLocalEditorHost({ authorityUrl: 'ws://127.0.0.1:3095/sync' })
  return render(
    <MutinyThemeProvider colorScheme="light">
      <EditorHostProvider host={host}>
        <AnnotationProperties item={tagOf(m)} model={m} view={null} canEdit blockedReason="" onDim={jest.fn()} onTag={jest.fn()} onDelete={jest.fn()} onTagWords={onTagWords} />
      </EditorHostProvider>
    </MutinyThemeProvider>,
  )
}

it('sends the typed words once, and shows them on a tag that prints them', () => {
  const m = model()
  const save = jest.fn<void, [string]>()
  const first = show(m, save)
  const field = screen.getByLabelText('Words')
  expect(field).toHaveValue('')
  fireEvent.blur(field)
  expect(save).not.toHaveBeenCalled()
  fireEvent.change(field, { target: { value: 'CO' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(save.mock.calls).toEqual([['CO']])
  first.unmount()

  const command = tagWordsCommand(m, tagOf(m), 'CO', 'tst-1')
  if (command === null || typeof command === 'string') throw new Error('no command')
  const after = apply(m, command)
  show(after, save)
  expect(screen.getByLabelText('Words')).toHaveValue('CO')
  expect(screen.getByTestId('tag-prints')).toHaveTextContent('CO')
})

it('makes the words and the tag change one edit, reuses the words, and goes back when they are cleared', () => {
  const m = model()
  const before = printed(m)
  const type = (at: ModelState, words: string, id: string) => {
    const command = tagWordsCommand(at, tagOf(at), words, id)
    if (command === null || typeof command === 'string') throw new Error(String(command))
    return command
  }
  const first = type(m, 'CO', 'tst-1')
  expect(first.type).toBe('batch_edits')
  const co = apply(m, first)
  expect(printed(co)).toEqual(['CO'])
  expect(tagOf(co).tag?.elementId).toBe('co-1')
  expect(tagWordsCommand(co, tagOf(co), 'CO', 'tst-2')).toBeNull()

  const back = apply(co, type(co, '', 'tst-2'))
  expect(printed(back)).toEqual(before)
  const again = type(back, 'CO', 'tst-3')
  expect(again.type).toBe('update_drawing_item')
  expect(organizationOf(apply(back, again)).tagStyles.filter((s) => s.entry.lines[0] === 'CO')).toHaveLength(1)
  expect(tagWordsCommand(m, tagOf(m), 'x'.repeat(121), 'tst-4')).toMatch(/120 characters/)
})
