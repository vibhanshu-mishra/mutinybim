# Wall framing at corners and tees drawn to a face

A wall can be drawn to meet another at its line or to stop on its face. Both are framed the same.

| ID, date | Decision | Why | Cost | Status | Revisit when |
| --- | --- | --- | --- | --- | --- |
| WC-1, 2027-01-01 | A butting wall is trimmed only by the part of the other wall its end hasn't already cleared | Trimming half a wall again left a gap and a short top-plate lap | Saved framing of walls drawn this way reads with longer plates than before | Proposed | A drawing convention wants the gap |
| WC-2, 2027-01-01 | At an end that meets nothing by its line, a square wall stopping on this one's face, flush within 13 mm, makes a corner: this wall runs through | Refusing it left the most common way of drawing a corner to frame by hand | A wall meant to stop just short of the corner is framed as one | Proposed | A tee that near an end is wanted as a tee |

## What was compared

`house-framing.test.ts` draws a four-wall box with the short walls stopping on the long walls' faces and reads where each plate starts and stops.

Engineering review status: none recorded.
