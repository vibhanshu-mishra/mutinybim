# Decisions: steel floors and roofs on walls at the wrong height

How a cold-formed steel floor or roof reads the walls and beams it lists, and what it says of one it can't
bear on. Issue [#474](https://github.com/vibhanshu-mishra/mutinybim/issues/474).

Status of every row: **proposed**, 2026-12-31. No owner approval is recorded. This is a reading of the model's
geometry. It isn't a check of any connection.

## What counts as bearing

| Support | Bears where | Otherwise |
| --- | --- | --- |
| Wall with a level top | Its top is within 13 mm of the underside of the joists | `too_high` or `too_low`, with both heights and the offset |
| Wall with a stepped top | Each level length within 13 mm of the underside | `not_level` where no length of it is |
| Beam under the joists | Its top is within 13 mm of their underside | `too_high` or `too_low` |
| Beam flush with the joists | Its top is within 13 mm of the joists' top. The joists hang on it, and that connection is checked only against a stated strength | As above |
| Wall or concrete core that goes on up past the joists | Never by itself, wherever the joists cross or meet it. A beam modeled at its face and listed in its place carries them: with its top at the joists' underside as a ledger or seat, or with its top at the joists' top, which they hang on. A wall whose top is modeled stepped down to the underside also carries them over that length | `too_high`, with both heights, the offset, how many members run into it, and these ways out |
| Wall under a girder | Its top is within 13 mm of the girder's underside | As above, measured from the joists |
| Wall under rafters | Its top is within 13 mm of the rafters' underside at its low face | The first rafter it misses, by name |

The flush beam, the ledger and the girder are the only bearings here that a listed wall doesn't give, and each is modeled.
A shim, a pocket, an anchor, a clip or a double plate that isn't in the model is not counted.

## The load path at a core

Joists, then the ledger or flush beam, then the core. The reading gives the load on the ledger. How the ledger is anchored to the
core, and what the core does with it, stay in the open item "Walls, beams and footings underneath" until someone states where that
is worked out. Joists hung on a flush beam also need their connection's strength and its source. Model these: the core, the ledger
with its size and top, and the floor stopping at the core's face.

## Decisions

| ID | Decision | Why, and what was rejected | Consequence and limits | Reopen when |
| --- | --- | --- | --- | --- |
| CFS-B-01 | Every listed support gets a row in `bearings`: state, top, height needed, signed offset, tolerance, why, and what would settle it | The finding named the wall and the gap and nothing gave the two heights. Rejected: a longer message alone, which a script would have to read apart | One more list on the reading. It is empty for trusses, which state their own bearings | Someone needs it per joist |
| CFS-B-02 | Wherever the framing is called incomplete, the reason names the wall: the list of what is open, the Inspector, the printed schedule and the model check | The printed schedule said "Bears on" for a wall nothing bore on, and the open list stopped at "No support under the joist ends" | The schedule gains a row only for a support that carries nothing | - |
| CFS-B-03 | The tolerance stays 13 mm for wood and steel | It is the existing number and both materials share it. No source here supports another | A gap of 13 mm is accepted as flush. Whether steel should bear across such a gap is the engineer's to say | The owner supplies a sourced tolerance |
| CFS-B-04 | Never close a gap by assuming something in it | Rejected: counting a wall that is low by the thickness of a plate or a shim. Nobody said one is there | The layout stays incomplete until the wall, the steel or the list changes | A shim, ledger or clip can be modeled with a stated strength |
| CFS-B-05 | A listed wall that misses, under joists that span past it to good walls, stays a warning and the layout stays complete | That is what it was. The joists are checked for the longer span, and nothing is counted at that wall | The wall's load line in the schedule is absent | An owner wants a listed support that carries nothing to block an acceptance |
| CFS-B-07 | A core takes joists only through a beam modeled at its face, or a modeled step in its own top | Upstream [PR 4331](https://github.com/permitzip/mutinybim/pull/4331) seats dropped girders on stepped walls and beams from modeled geometry, and this uses the same reading. Rejected: counting a wall the joists cross. Rejected: a setting that says "there is a ledger here", which nothing would draw or check | One more beam per core face. Its anchorage isn't checked | A ledger with its anchors can be modeled and checked |
| CFS-B-08 | Joists that run through a tall listed wall, though they span past it to good supports, leave the design open | It can't be built as laid out. Rejected: calling the layout incomplete, which would change CFS-B-05 for stud walls that are only a little high | Only a wall whose top is above the joists' top counts here | The kernel's clash check covers saved parts |
| CFS-B-06 | Wood framing's rules, messages and saved layouts are unchanged | The two materials share the reader of a support, so the heights are new data there that wood doesn't print | A wood floor's message still gives the gap without the two heights | Asked for in wood |
