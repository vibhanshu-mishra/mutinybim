/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react'
import { asRevision, DEFAULT_SETTINGS, executeCommand, withUpgradePolicy, type Command, type ModelState, type Sheet } from '@permitzip/bim-kernel'
import { MutinyThemeProvider } from '@permitzip/bim-ui'
import { loadAddOns } from '../src/contracts/building-model/add-ons'
import { ArrangeSheetDialog } from '../src/editor/views-sheets/DrawingSetDialogs'

beforeAll(() => loadAddOns())

const build = (discipline: string): ModelState => withUpgradePolicy(() => true, () => ([
  { type: 'create_sheet', sheetId: 's', number: 'S-9', name: 'Details' },
  { type: 'create_view', viewId: 'v', name: 'Anchor rod', viewType: 'detail', crop: { min: { x: 0, y: 0 }, max: { x: 1500, y: 900 } }, props: { scale: 16, discipline } },
  { type: 'place_viewport', viewportId: 'p', sheetId: 's', viewId: 'v', center: { x: 150, y: 150 } },
] satisfies Command[]).reduce<ModelState>((m, c) => {
  const r = executeCommand(m, c)
  if (!r.ok) throw new Error(r.error.message)
  return r.model
}, { modelId: 'arrange-621', revision: asRevision(0), elements: {}, connections: [], settings: DEFAULT_SETTINGS }))

function open(discipline: string) {
  const model = build(discipline)
  const submit = jest.fn<string | null, [Command, (string | undefined)?]>(() => null)
  const sheet = Object.values(model.elements).find((e): e is Sheet => e.kind === 'sheet')!
  render(<MutinyThemeProvider colorScheme="light"><ArrangeSheetDialog model={model} sheet={sheet} onCancel={jest.fn()} submit={submit} /></MutinyThemeProvider>)
  fireEvent.click(screen.getByText('Details, from bottom right'))
  return submit
}

it('arranges a detail sheet as one edit that keeps the scale', () => {
  const submit = open('structure')
  expect(screen.getByRole('checkbox')).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: /arrange|apply/i }))
  expect(submit).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(submit.mock.calls[0]![0])).not.toContain('set_viewport_scale')
})

it('says why a sheet with a mechanical detail is left alone', () => {
  const submit = open('mechanical')
  expect(screen.getByText(/trade such as structural or civil/)).toBeVisible()
  expect(submit).not.toHaveBeenCalled()
})
