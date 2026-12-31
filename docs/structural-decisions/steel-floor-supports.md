# Decisions: how many walls one steel floor lists

Issue [#481](https://github.com/vibhanshu-mishra/mutinybim/issues/481). Status of every row: **proposed**,
2026-12-31. No owner approval is recorded.

What was measured: the first read (layout and member checks) of a floor 40 ft deep with walls 16 ft apart, on a shared
4-core machine with other work running, so take the times as rough. Reads after that are kept until the model changes.

| Walls listed | Members | First read |
| ---: | ---: | ---: |
| 24 | 671 | 0.12 to 0.22 s |
| 48 | 1,367 | 0.33 to 0.40 s |
| 96 | 2,759 | 1.0 to 1.1 s |
| 200 | 5,775 | 3.1 to 4.0 s |

| ID | Decision | Why, and what was rejected | Consequence and limits | Reopen when |
| --- | --- | --- | --- | --- |
| CFS-N-01 | A steel floor lists up to 100 walls and beams | 24 had no stated reason, in the code or its history here. Rejected: no limit, because the work of a read grows faster than the count and a set is sent to every open page | A floor on more than 100 is refused with what to do. Nothing is cut short | A real floor needs more, or the read gets cheaper |
| CFS-N-02 | The layout's stored text grows from 3,200 to 4,800 characters | 100 of the ids the script kit makes up come to about 2,900 with their quotes and commas, before the rest of the layout | Four more continuation fields. An older version that opens a floor whose layout passes 3,200 says it can't read the layout, and keeps it | - |
| CFS-N-03 | Steel roofs, supplier's trusses and wood floors keep their limits (24, 24 and 16) | Nobody reported them, and nobody measured them | A wood floor over more than 16 walls is still refused | Someone reports one |
| CFS-N-04 | A support listed twice still counts once | That is how it was | The list keeps what was typed | - |
