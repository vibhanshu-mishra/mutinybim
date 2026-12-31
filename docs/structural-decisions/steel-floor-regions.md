# Decisions: steel framing of part of a floor

How a cold-formed steel floor set frames a bounded part of a slab. Issue [#493](https://github.com/vibhanshu-mishra/mutinybim/issues/493).

Status of every row: **proposed**, 2026-12-31. No owner approval is recorded. Nothing here is a design of an edge.

## What a region is

`layout.region` is a simple outline on plan, in project mm, on the set that frames it. It says where the joists are. The slab is one element
before and after, with every opening it had.

| Case | What happens |
| --- | --- |
| No region | The whole floor, as before |
| Two regions that meet at an edge | Each frames its own side, with its own track. Over a shared wall each bears on its own half |
| Two that overlap | The script refuses the second. If another client stores one, the first in id order frames and the other frames nothing and says so |
| A region and a set for the whole floor | An overlap, as above |
| Runs past the slab's edge by more than 1 mm | Refused, with the area that is off the floor |
| Cuts across an opening | Refused, naming the opening. Take all of it in, or none |
| Ends inside the slab | An edge of the framing only. Track closes the joists there. Joists that end there still need a listed support |
| Crosses itself | Refused |

## Decisions

| Id | Decision | Why, and what was rejected | Consequence and limits | Reopen when |
| --- | --- | --- | --- | --- |
| CFS-R-01 | The region is in the framing set's layout | The set already holds what the engineer chose, and scripts, the guest copy and the change check read it from there. Rejected: splitting the slab, which changes a physical element and its quantities. Rejected: a new kind of element for a region, which nothing else would read | An older version refuses the set as a setting it doesn't know | Wood framing or a roof needs regions too |
| CFS-R-02 | The outline is in project mm, as girders are, and doesn't follow the slab | One convention in one layout. Rejected: sides named by the slab's edges, which change when it is redrawn | Moving the floor leaves the region behind. If it is then off the floor, nothing is framed and the finding says why. If it still fits, it frames another part of the slab | Moving floors with framing becomes common |
| CFS-R-03 | A new edge is never a support | The issue asks for none to be invented. Rejected: treating the slab past the edge, or the track, as a bearing | A region that stops short of its wall is incomplete | - |
| CFS-R-04 | Load from the slab past a new edge is not counted, and that stays open until someone says where it is worked out (`separately.region_edges`) | How a deck spans across the edge isn't in the model. Rejected: a share of the load chosen here. Rejected: saying nothing, which would let the checks read as complete | A set with such an edge can't reach "complete" unless it is stated | A deck's own span and joints are modeled |
| CFS-R-05 | First in id order frames, and a set that frames nothing blocks nothing | It is the rule two sets on one floor already had, so every reader agrees. Rejected: framing neither, which would drop good steel for one bad edit | Which one frames can be the other than intended. Both say so | - |
| CFS-R-06 | Overlaps under 0.02 mm for each mm of edge are rounding | Edges computed from an angle differ in the last digits | A sliver that thin is not reported | - |
| CFS-R-07 | One floor still takes one material | Wood sets have no regions, so a wood set would claim the whole floor | Steel in one bay and wood in another needs two slabs | Asked for in wood |
| CFS-R-08 | Supplier trusses frame the whole floor | They are placed parts with their own plan. No case was given | A truss set and a region on one floor overlap | A case is given |
