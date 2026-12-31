/**
 * @jest-environment node
 *
 * The Tag tool on a floor whose joists are laid out from it. No joist is an element, so a click on one used to tag
 * whatever else was near it, or nothing. It now tags that joist, once.
 */
import { planCommit, tagLines, tagPieceProblem, tagPiecesOf, withUpgradePolicy, type Command, type ModelState, type ViewElement } from '@permitzip/bim-kernel'
import { withModelStatePacks } from '@permitzip/bim-kernel/packs'
import { pieceTagIn, tagSpecFor, tagSpecLike, tagTargetAt } from '../src/editor/views-sheets/annotation-tools'
import { edit, floor } from '../../bim-pack-structural/__tests__/fixtures/steel-deck'
import { documents } from '@permitzip/bim-script'

const SCALE = 48
const toPaper = (p: { x: number; y: number }) => ({ x: p.x / SCALE, y: -p.y / SCALE })
let model: ModelState
let view: ViewElement
beforeAll(async () => {
  model = await edit(await floor({ holes: [] }), (ctx) => void documents.planView(ctx, { id: 'P', name: 'Framing', level: 'L2', scale: SCALE, discipline: 'structure' }))
  view = model.elements['P'] as ViewElement
}, 100000)
const within = <T>(fn: () => T): T => withModelStatePacks(model, fn)
const joist = (key: string) => tagPiecesOf(model.elements, 'SF').find((p) => p.key.startsWith(`${key}:`))!
const on = (key: string) => { const j = joist(key); return toPaper({ x: (j.a.x * 2 + j.b.x) / 3, y: j.a.y }) }

describe('the Tag tool on one joist', () => {
  it('lands on the joist under the pointer, and says which', () => within(() => {
    for (const key of ['J3', 'J5']) {
      const hit = tagTargetAt(model, view, toPaper, on(key), 3, { pieces: true })
      expect(hit).toMatchObject({ elementId: 'SF', piece: joist(key).key, highlight: { kind: 'segment' } })
    }
  }))

  it('leaves the other tools as they were: a keynote or a detail never gets a joist', () => within(() => {
    expect(tagTargetAt(model, view, toPaper, on('J5'), 3)?.piece).toBeUndefined()
  }))

  it('tags it with its mark and section, and the next click finds that tag', () => within(() => {
    const key = joist('J5').key
    const tag = tagSpecFor(model, 'SF', true, key)
    expect(tagLines(model, tag)).toEqual(['J5', '1000S162-54'])
    const command: Command = { type: 'add_drawing_item', itemId: 'T', ownerId: 'P', shape: 'tag', points: [{ x: -1000, y: 500 }], tag }
    const d = withUpgradePolicy(() => true, () => planCommit(model, [], { idempotencyKey: 'tag-joist', baseRevision: model.revision, actor: { id: 'avery', name: 'Avery', kind: 'human' }, command }, () => '2026-12-31T00:00:00.000Z'))
    if (!d.ok) throw new Error(d.error.message)
    expect(pieceTagIn(d.model, view, 'SF', key)).toBe('T')
    expect(pieceTagIn(d.model, view, 'SF', joist('J3').key)).toBeNull()
    const stored = d.model.elements['T']
    if (stored?.kind !== 'drawing_item' || !stored.tag) throw new Error('no tag')
    expect(tagPieceProblem(d.model, stored.tag)).toBeNull()
    // Create similar puts the same look on another joist, never on the floor's whole framing.
    const like = tagSpecLike(d.model, { ...stored.tag, fields: ['section', 'length'] }, 'SF', { floor: false, piece: joist('J3').key })
    expect(tagLines(d.model, like)).toEqual(['1000S162-54', `16'-0"`])
    expect(tagTargetAt(d.model, view, toPaper, on('J3'), 3, { pieces: true, tagLike: stored.tag })).toMatchObject({ piece: joist('J3').key })
  }))
})
