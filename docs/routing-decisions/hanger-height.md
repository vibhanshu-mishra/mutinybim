# Decisions: changing height with hangers

Issue [#479](https://github.com/vibhanshu-mishra/mutinybim/issues/479). Status of every row: **proposed**,
2026-12-31. No owner approval is recorded.

What was found: a height put in `delta.z` was dropped. `move_elements` was accepted and nothing rose. A hanger moved with
`dzMm` always worked, whether or not it was declared on a run. A declared hanger stays behind its run on purpose unless
`carrySupports` is set, but nothing said so.

| ID | Decision | Why, and what was rejected | Consequence and limits | Reopen when |
| --- | --- | --- | --- | --- |
| HGR-H-01 | A `z` other than 0 in the flat `delta` of `move_elements`, `copy_elements` or `move_wall` is refused, with where to put it | Rejected: treating it as `dzMm`, because a command could then ask for two heights. Rejected: refusing any `z`, which breaks callers that send 0 | A client that sent a `z` that did nothing now gets a refusal | A move needs one three-way field |
| HGR-H-02 | `routes.changeHeight` lists the declared supports it left, and those whose rods need a new length | Rejected: carrying by default, which would lift supports people meant to leave | Null when the script doesn't read `part` | Carrying becomes the usual choice |
| HGR-H-03 | A hanger nobody declared stays, and isn't guessed at from being near the run | A hanger under a pipe may hold another one | Declare it with `routes.setSupport`, or name it in `ids` | A dependable link exists some other way |
| HGR-H-04 | Rods are not changed by the move | The structure above may be out of reach, or the length may be stated | One more call: `routes.setRodLength` | - |
