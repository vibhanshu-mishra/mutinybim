# Connection calculation library

The equations that connection calculations share, their callers, what each was
checked against, and the decisions behind them. Start here before adding a
connection check: the function you need may already exist.

A passing test or a PASS from a calculation is not engineering approval.

## Rules

- Library functions return **nominal** strengths, or say they do not. The caller
  applies phi or Omega (`available`), decides scope and reports status.
- Units are kip, in and ksi. `aci-anchors.ts` is in lb, in and psi, as ACI is
  written. `tensionStressWithShearKsi` and `bearingNominal` are ratios and work
  in any consistent unit.
- A function cannot see the joint. Whether Ubs is 1.0 or 0.5, whether the weld
  direction increase applies and whether prying exists are the caller's call.
- `available` takes `"lrfd"` or `"asd"`.

## API

| File | Functions |
| --- | --- |
| `aisc-bolts.ts` (J3) | Fnv, Fnt and pretension tables; bolt area; shear; tension; tension with shear; hole and minimum edge distance; bearing and tearout; slip; slip reduction for tension |
| `aisc-welds.ts` (J2) | Throat; directional factor; fillet stress and strength; minimum and maximum fillet size |
| `aisc-elements.ts` (D, F11, J4, E3) | Tension yield and rupture; shear yield and rupture; block shear and its areas (L or U, any number of lines); Whitmore width; shear lag Cases 2 and 4; plate flexural yield; net plastic modulus and flexural rupture; compression critical stress |
| `aisc-prying.ts` (Manual Part 9) | Available bolt tension with prying; minimum thickness; no-prying thickness |
| `concrete-bearing.ts` (J8, ACI 22.8) | Confinement and nominal bearing |
| `aci-anchors.ts` (ACI 318-19 Ch. 17) | Breakout in tension and shear, pullout, side-face blowout and its group factor, bond, steel in shear, pryout, edge, eccentricity and thin-member factors, interaction |
| `bolt-group-mechanics.ts`, `eccentric-weld-group.ts` | Instantaneous-center solvers (unchanged, kept separate: bolts and welds deform by different laws) |

## Callers

| Calculation | Now uses the library for |
| --- | --- |
| Shear tab | Holes, edge distance, bearing and tearout, plate shear yield, rupture and block shear, weld |
| Tension gusset | Fnv table, bolt shear, bearing and tearout, block shear, Whitmore width, weld, base metal |
| Bolt group | Fnv and pretension tables, bolt shear, slip |
| Weld group | Fillet size limits, directional factor |
| Base plate | Concrete bearing and confinement |
| Anchor bolt | Breakout, pullout, side-face blowout, steel and basic shear, edge, narrow and thin member factors |
| Pad footing assembly | Bolt area, rod tension with shear, weld strength, bearing, anchor steel shear, side-face group factor |
| Sill anchor, wood anchorage | Anchor steel shear |

## Duplicates removed

Two Fnv tables, three block-shear
area calculations, four bearing-and-tearout expressions, three fillet strength
expressions, two concrete bearing expressions and a second, inline copy of much
of ACI Chapter 17 in the anchor bolt calculation.

Still duplicated, on purpose or not yet:

- The anchor bolt calculation assembles its own breakout areas, because it
  handles eccentricity, unequal edges and reinforcement cases that
  `breakoutTension` does not.
- The bolt group keeps its bearing and tearout expression inline.
- The footing engine, spread footing and corbel bracket keep their own concrete
  bearing expressions.
- The gusset's compression check and the wood and pad calculations keep some
  expressions inline.
- The gusset keeps its own E3 column curve. `compressionCriticalStressKsi` is
  the same curve written for new callers.
- The moment connection checks column-side limit states only and was not
  migrated.

## What changed in results

Nothing, by design. 21,000 inputs generated from each connection and anchor
calculation's own reference cases were run before and after the change: about
9,900 that compute and 11,100 that are refused. All agree to 1 part in 10^9
except 6 gusset cases, where a capacity of exactly 307.125 kip now prints as
307.13 instead of 307.12 because two factors are multiplied in another order.

The pad footing, sill anchor and wood anchorage calculations were not in that
run. Their existing tests pass.

One gap found and not changed: the gusset accepts a bolt layout whose holes
overlap each other (for example a 0.5 in. gage) and computes block shear from a
negative net area. The library reports this as `fits: false`; the gusset does not
read it yet, because refusing would change its results.

## Verification

"Checked" means a test compares the function, or a calculation that calls it,
with the source. It does not mean every branch was checked.

| Subject | Written to | Checked against | 16th Edition |
| --- | --- | --- | --- |
| Tension with shear | AISC 360-22 J3.8 | Design Example J.3 (v16.0); an independent implementation | Example only |
| Slip and its reduction | 360-22 J3.9, J3.10 | Examples J.4A and J.5 (v16.0); an independent implementation | Example only |
| Block shear, one and several lines | 360-22 J4.3 | Example II.A-19B (v15.1); an independent implementation | No |
| Whitmore, shear lag Case 4 | 360-22 J4, D3 | Example II.D-1 (v15.1) | No |
| Plate flexural rupture | Manual Eq. 9-4 | Design Examples v15.1 Part K | No |
| Fillet strength | 360-22 J2.4 | Example II.D-1 (v15.1) | No |
| Prying | Manual Part 9, 15th Edition | Example II.D-1 (v15.1); an independent implementation | No |
| Anchors | ACI 318-19 Ch. 17 | Existing anchor tests and reference cases | Not applicable |
| Bearing on concrete | 360-22 J8 | Existing base plate and pad tests | No |

The 16th Edition Manual was not available beyond its front matter. Nothing here
is recorded as checked against it.

Comparisons with independent implementations used 500 random cases each and
agreed to rounding error. They were run outside this repository and are not part
of its tests.

## Deferred

| Item | Why | What would reopen it |
| --- | --- | --- |
| A hanger check as a calculation (stem, weld, support) | It is a connection design. The primitives it needs are here. | Phase 4 |
| New calculations, script calls or sheet blocks for the new primitives | A primitive is not a user feature. Each arrives with the connection that uses it. | A need to run one on its own |
| Slip reduction for tension inside the bolt group calculation | Adds an input; no caller supplies tension yet | A connection that has tension |
| Staggered holes; slotted and oversized holes in bearing tables; Group 144 and 200 and A307 bolts | No caller | A family that needs one |
| End-loaded long welds (J2.2b), weld rupture of HSS walls | No caller | Brace or HSS families |
| Large-moment base plates | Design Guide 1 is on hand; the existing calculation has not been checked against it | Phase 4 base family |
| End-plate moment connections, vertical bracing by the uniform force method | Design Guides 4 and 29 are on hand; neither is built | Phase 4 |
| Composite beam, collector and punching shear under the demand contract | Not connection primitives | Their own change |

## Decisions

Dates are 2027-01-02. "Proposed" waits for the owner.

| # | Decision | Status | Alternatives rejected | Why | Consequence |
| --- | --- | --- | --- | --- | --- |
| L1 | Start Phase 3 on the integrated Phase 1 and 2 branch without waiting for upstream merges | Owner | Merge first | Owner's instruction | Later changes to the base have to be carried forward |
| L2 | Equations move into plain files in the structural pack | Proposed | A new package; an outside library | Same callers, no new dependency | Phase 4 families import them directly |
| L3 | No existing result changes in this work | Proposed | Fixing things while moving them | A difference then means a mistake | Proved by the before and after run |
| L4 | Deep-embedment breakout keeps two behaviors | Proposed | One rule for both | ACI permits Eq. 17.6.2.2.3 for single anchors only; the shared form for other cases never exceeds Eq. 17.6.2.2.1 | The anchor calculation and the group function differ for a single deep anchor |
| L5 | Accept the 6 halfway-rounding differences | Proposed | Keeping the old multiplication order by writing factors inline again | No capacity differs | 0.01 kip in a printed value |
| L6 | Prying follows the Fu-based method of the 15th Edition | Proposed | The older Fy method; waiting for the 16th | It is the method on hand with worked numbers | Recheck when the 16th Edition text is available |
| L7 | Ubs, prying and the weld direction increase stay with the caller | Proposed | Guessing from geometry | The library cannot see the stress distribution | Each family has to state its choice |
| L8 | No outside code copied; independent implementations used only to compare | Proposed | Porting | The methods are short to write from the standard | No new notices |

## Ready for Phase 4?

For a single plate, shear end plate, bolted double angle and coped beam: the
bolt, weld, plate and block shear functions are here. Coped beam flexure and
local web checks still need writing, and so do the flange and web limit states
(J10) outside the moment calculation.

For hangers: prying is here; the member and support checks are not.

For base plates with large moment, end-plate moment and braced frames: the
references are on hand and the design procedures are not written.
