# Decisions: floor openings beside each other and at the edge

How wood and cold-formed steel floors frame openings whose trimmers meet. Issue [#497](https://github.com/vibhanshu-mishra/mutinybim/issues/497).

Status of every row: **proposed**, 2026-12-31. No owner approval is recorded. An arrangement that frames is a layout, not a strength check.

## What happens

| Case | Result |
| --- | --- |
| One opening, or several whose trimmers clear each other | As before |
| A trimmer lies wholly across another opening | It ends at that opening's header, hung on it, and starts again at the far header. Both pieces keep a bearing or a hanger at each end |
| Two openings with an edge on one line | One trimmer, with the larger number of plies. Both openings' headers hang on it |
| Each opening's trimmer would hang on the other's header | `trimmer-loop`: the members in the ring are named and the set is incomplete |
| Two trimmers would overlap side to side | `trimmer-clash`: neither is drawn there, both are named with how far apart the edges are, and the set is incomplete |
| A listed wall, beam or girder between the openings | Each stretch is framed for itself, so both cases above can frame |

## At the floor's edge

Issue [#498](https://github.com/vibhanshu-mishra/mutinybim/issues/498). Each side of an opening is taken by itself.

| Side | Result |
| --- | --- |
| Its headers or trimmers fit inside the rim and band | As before |
| No room for trimmers, and listed supports lie under all of the strip to the edge | No trimmers there. The headers run on to the band and bear on the support, for the length that is over it |
| No room for headers, and listed supports lie under all of the strip | No headers there. The strip lies on the support and no joist ends in it |
| No room, and no such support | Not framed. The finding names the rim or band, the room there is and the room needed, and what to change |
| It cuts the rim or band, or runs past the edge | Not framed, and said to be through the edge |
| No room at an angled edge, a step or a flush beam in the edge | Not framed |

## The load path

Deck, to tails and trimmers, to the wide opening's headers, to its trimmers, to the walls. The steel checks and the gravity transfer read
what each end bears on, so a trimmer's reaction lands on the header that holds it. In steel the connection is counted with the tails'
(`tail_header`), whose strength the engineer states.

## Decisions

| Id | Decision | Why, and what was rejected | Consequence and limits | Reopen when |
| --- | --- | --- | --- | --- |
| FO-01 | Hang the trimmer on the other opening's header | Joists there already do. Rejected: stopping it short, which leaves an end with nothing under it. Rejected: running it through the void | That header carries more. Nothing is resized for it | A project shows a different detail |
| FO-02 | Openings on one line share one trimmer | Two sets of plies would fill the same place. Rejected: refusing it, since it is the common case for stacked shafts | The shared line has the larger stated number of plies, not the sum. It is named after one of the openings | The engineer needs a number of plies for the shared line alone |
| FO-03 | Edges match within 1 mm | It is the tolerance the layout already uses | Edges farther apart are a clash, not moved | - |
| FO-04 | A ring of hangers is an error | None of its members reaches a support first. A grid could be made to work with moment connections, which nothing here states | The engineer adds a support, moves an opening or makes them one | Moment connections can be stated |
| FO-05 | Members of a clash are left out where they clash | Rejected: drawing both, which shows steel in steel. Rejected: choosing one, which leaves an opening without its trimmer | The plan shows a gap there and the finding says why | - |
| FO-06 | Wood and steel take the same rule | One engine lays both out. Rejected: steel only, which would leave wood trimmers through openings | Wood floors with this case change: some that read as complete now frame differently, or report it | A wood project needs the old layout |
| FO-07 | Openings whose framing overlaps end to end are still refused | They have no room for two headers. Not part of this issue | Make them one opening | Asked for |
| FO-08 | A side without room is carried only by a support in the set's own list | The issue says a rim or band can't be assumed to carry it. Rejected: counting the rim. Rejected: finding a wall that isn't listed | The engineer lists the side wall. A wall that runs with the joists can now be listed for this alone | A rim or band can be stated with a strength |
| FO-09 | The support has to lie under all of the strip, end to end | A part that isn't over it would hang on the rim. Several supports in a row count together | A wall that stops short leaves the opening unframed | - |
| FO-10 | The header bears on what is under it, up to the rim's face | It is the length the web is checked over in steel, as for a joist | No bearing length is assumed, and none is judged enough here | - |
| FO-11 | Through the edge is another case from near it | The floor has no edge left there to frame. Rejected: moving the opening | The engineer redraws the outline, which gives new rims | - |
| FO-12 | An opening followed at an angle needs its whole frame | Its angled headers land on headers or trimmers that aren't there | Frame its rectangle instead | Asked for |
