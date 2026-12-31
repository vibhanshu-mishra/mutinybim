# Tags on single members of laid-out framing

A steel floor or roof lays its joists out from its outline, holes and walls. They are drawn, scheduled and checked,
and are not elements of their own, so a tag could name only the whole framing. These are the decisions behind a tag
that names one of them (issue #470). All are **proposed**, 2026-12-31. No owner approval is recorded.

| ID | Decision | Why, and what was rejected | Consequence | Reopen if |
| --- | --- | --- | --- | --- |
| TAG-M-01 | A tag stores the member's key and also its role, direction and middle. It reads the member only while all of them still agree | The layout numbers its joists again when it changes: at 12 in instead of 16 in there is still a J5, somewhere else. Rejected: the key alone, which would print another joist's section without a word | A tag can go out of date. It then prints "?" and draws no leader | Members get identities of their own that outlive a new layout |
| TAG-M-02 | A tag that lost its member is reported, and never moved | Its place on the sheet, and what the person meant, are theirs to settle. Rejected: following the nearest joist, or the one that took the number | The finding names what stands there now, as a hint. A person or a script points the tag at a member | The owner asks for a one-step repair that a person confirms |
| TAG-M-03 | When the floor and its walls move whole, tags move with their joists. A floor whose outline changed is judged by place alone | The joists of a floor moved whole are the same joists. A longer floor may count from another edge | Lengthening a floor along its joists keeps tags as long as the joist's old middle is still on it | Tags go out of date on edits that kept every joist |
| TAG-M-04 | The reading rule is in the kernel and knows no trade. The framing class says what its pieces are | Any layout can offer pieces. Rejected: turning every joist into an element, which would change schedules, quantities and exports | Steel floors and roofs offer them now. Wood framing does not yet | Wood framing, studs or trusses need it |
| TAG-M-05 | A second tag for a member in one view is refused by the script and picks the first in the editor | It would print the same words twice | A second view can tag the same member | Someone needs two in one view |
| TAG-M-06 | A tag prints the mark, section, length, role and plies, and no load, strength or ratio | A guest's plan prints the same tag, and a guest is not sent those | Checks stay on the schedule | The owner asks for a check on the plan |

Deferred: tags on wood joists and rafters laid out the same way, a Tag all for single members, and tags in sections.
