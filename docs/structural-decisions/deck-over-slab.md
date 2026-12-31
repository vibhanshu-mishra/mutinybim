# A metal deck and a slab over one another

A roof slab drawn over a metal deck can be a slab on metal deck, two layers somebody meant to model apart, or the same
roof modeled twice. These are the decisions behind the model checks that tell them apart as far as the model allows
(issue #471). All are **proposed**, 2026-12-31. No owner approval is recorded.

| ID | Decision | Why, and what was rejected | Consequence | Reopen if |
| --- | --- | --- | --- | --- |
| DECK-S-01 | Sort a pair by where the two solids are: inside one another, in the slab's depth with undersides level, lying on one another, or apart | A shared footprint can't tell a mistake from an assembly. Rejected: warning on the footprint alone, as the shared-footprint check did | A pair a foot apart in height has no finding. A partial overlap in the same space has one, which it never had | A real assembly is reported as sharing space |
| DECK-S-02 | Sharing space is a warning. Touching with nothing said is information, under an id of its own | The first is wrong however the roof is built. The second may be right, and only a person knows. Rejected: an error, since the model still opens, prints and calculates | Accepting the information never hides the warning | The owner wants either one stronger or quieter |
| DECK-S-03 | Whether two elements are one assembly is stated on the deck: composite, form or separate. It is never inferred | Rejected: reading it from the footprint, the class or the material | A statement clears the information. It gives no strength, stiffness or load. One the placement contradicts is a warning | An assembly of its own kind is added |
| DECK-S-04 | A deck and a slab that hand live or superimposed dead load to the same beams are a warning, and the load path's problems say it counts the load twice. The totals stay as read | Both really are added today. Rejected: dropping one, which would choose for the engineer which one carries the load | Applies whatever the height between them or the statement on them | The load path learns to read an assembly |
| DECK-S-05 | For a deck and a slab, this check replaces the shared-footprint check. Every other pair of slabs keeps it | Two findings on one pair, and a warning on every slab on metal deck. Turned off, the pair goes back to the shared-footprint check | Existing results change only for bare decks over slabs | A project depends on the old finding for these pairs |
| DECK-S-06 | Faces within 3 mm touch, less than about 1 sq ft shared is ignored, a strip under 1 ft wide is a deck's end bearing on a slab, and more than 2.4 m apart is another storey | Drafting tolerances chosen here, from no code or standard | A real conflict smaller than these isn't found | A conflict is missed, or a bearing is reported |

Not covered: a roof drawn as a roof rather than a slab, two metal decks over one another (the shared-footprint check
still reads them), quantities (a takeoff counts each element on its own), and composite design. Nothing is deleted or moved.

Compare with the project's deck and slab sections, and with the load path's beam reactions for one bay worked by hand.
