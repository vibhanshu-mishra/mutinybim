// SPDX-License-Identifier: Apache-2.0
import { AUTO_TAG_CATEGORIES, MEMBER_TAG_CATEGORIES, autoTagReport, planAutoTags, type AutoTagReport, type Command, type ModelState } from '@permitzip/bim-kernel'

/** What Annotate › Tag all tags, and what Annotate › Tag members does: a member prints its mark, so it is asked for on its own. */
export type AutoTagRun = 'all' | 'members'

/** Every member kind that prints a mark. A column doesn't: a drawing names it by its size. */
const MARKED_MEMBERS = MEMBER_TAG_CATEGORIES.filter((c) => c !== 'column')

/** The tags a run would place as one edit (null when none), and what to tell the person about the rest. */
export function autoTagRun(model: ModelState, viewId: string, run: AutoTagRun, idPrefix: string): { readonly command: Command | null; readonly verb: string; readonly report: AutoTagReport } {
  const plan = planAutoTags(model, viewId, { categories: run === 'members' ? MARKED_MEMBERS : [...AUTO_TAG_CATEGORIES], idPrefix })
  const n = plan.items.length
  const verb = `ag ${n} ${run === 'members' ? 'member' : 'element'}${n === 1 ? '' : 's'}`
  return {
    command: n === 0 ? null : { type: 'batch_documents', label: `T${verb}`, commands: plan.items.slice(0, 500).map((it) => ({ type: 'add_drawing_item' as const, itemId: it.itemId, ownerId: viewId, shape: 'tag' as const, points: [it.at], tag: it.tag })) },
    verb: `t${verb}`,
    report: autoTagReport(model, plan),
  }
}
