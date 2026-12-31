/**
 * @jest-environment node
 *
 * #446: Annotate › Tag members tags beams, walls, slabs and footings by mark and says which had none.
 * Tag all still leaves members alone.
 */
import { DEFAULT_SETTINGS, asRevision, commandSchema, executeCommand, withUpgradePolicy, type ModelState } from '@permitzip/bim-kernel'
import { installFirstPartyAddOns } from '@permitzip/bim-first-party'
import { autoTagRun } from '../src/editor/auto-tag-run'

installFirstPartyAddOns()

const run = (model: ModelState, commands: readonly unknown[]): ModelState =>
  commands.reduce<ModelState>((now, c) => {
    const r = withUpgradePolicy(() => true, () => executeCommand(now, commandSchema.parse(c)))
    if (!r.ok) throw new Error(r.error.message)
    return r.model
  }, model)
const beam = (elementId: string, x: number, mark?: string) => ({
  type: 'create_element', elementId, levelId: 'L1', kind: 'beam', classId: 'struct.beam', material: 'concrete',
  placement: { kind: 'line', start: { x, y: -1_500 }, end: { x, y: 1_500 } }, size: { widthMm: 300, depthMm: 600 }, values: mark ? { mark } : {},
})
const view = (...members: unknown[]) =>
  run({ modelId: 'm', revision: asRevision(0), elements: {}, connections: [], settings: DEFAULT_SETTINGS }, [
    { type: 'create_level', levelId: 'L1', name: 'Level 1', elevationMm: 0 },
    ...members,
    { type: 'create_view', viewId: 'plan', name: 'Framing', viewType: 'floor_plan', crop: { min: { x: -3_000, y: -3_000 }, max: { x: 15_000, y: 3_000 } }, props: { level: 'L1', discipline: 'structure', scale: 48 } },
  ])

it('tags the marked member as one edit and names the one it left', () => {
  const model = view(beam('marked', 0, 'CB1'), beam('bare', 6_000))
  const { command, verb, report } = autoTagRun(model, 'plan', 'members', 't')
  expect(verb).toBe('tag 1 member')
  expect(command).toMatchObject({ type: 'batch_documents', label: 'Tag 1 member', commands: [{ tag: { elementId: 'marked' } }] })
  expect(report.missingMarks).toEqual([{ elementId: 'bare', name: 'Beam bare' }])
  expect(report.text).toContain('1 member has no mark to print: Beam bare')
  // Run again on what it saved: no second tag, and the same member is still named.
  const again = autoTagRun(run(model, [command]), 'plan', 'members', 'u')
  expect(again.command).toBeNull()
  expect(again.report).toMatchObject({ outcome: 'none_tagged', alreadyTagged: 1, missingMarks: [{ elementId: 'bare' }] })
})

it('tells a view with only unmarked members from an empty one', () => {
  expect(autoTagRun(view(beam('bare', 0)), 'plan', 'members', 't')).toMatchObject({ command: null, report: { outcome: 'none_tagged' } })
  expect(autoTagRun(view(), 'plan', 'members', 't')).toMatchObject({ command: null, report: { outcome: 'nothing_here', text: 'Nothing in this view to tag.' } })
})

it('leaves members out of Tag all', () => {
  expect(autoTagRun(view(beam('marked', 0, 'CB1')), 'plan', 'all', 't')).toMatchObject({ command: null, report: { outcome: 'nothing_here' } })
})

it('never offers a column a mark tag: a column is named by its size', () => {
  const column = { type: 'create_element', elementId: 'c', levelId: 'L1', kind: 'column', classId: 'struct.column', material: 'concrete', placement: { kind: 'point', position: { x: 0, y: 0 } }, size: { widthMm: 600, depthMm: 600 }, values: { mark: 'C2A' } }
  expect(autoTagRun(view(column), 'plan', 'members', 't')).toMatchObject({ command: null, report: { outcome: 'nothing_here', missingMarks: [] } })
})
