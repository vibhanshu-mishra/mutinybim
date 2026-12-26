// SPDX-License-Identifier: Apache-2.0
import type { CfsRollFormer } from "./cfs-catalog";

/**
 * Published figures for some makers' roll forming machines, as a place to
 * start. Every row is unverified: the figures were transcribed by the Bones
 * plugin (see NOTICE) from the makers' pages on 2026-08-23, and nobody here has
 * read those pages against them. A row nobody confirmed never says a machine
 * can make a section. Read the maker's current sheet, correct the row, and mark
 * it verified with that sheet as its source.
 *
 * Millimetres as printed. A figure a maker doesn't publish is left out.
 */

export interface CfsRollFormerRow {
  readonly id: string;
  readonly maker: "FRAMECAD" | "Howick" | "Scottsdale" | "Pinnacle";
  readonly machine: string;
  readonly webMm?: readonly [number, number];
  readonly websMm?: readonly number[];
  readonly flangeMm?: readonly [number, number];
  readonly lipMm?: number;
  readonly thicknessMm?: readonly [number, number];
  readonly url: string;
  /** Where the maker's own documents disagree, or say too little. */
  readonly doubts: readonly string[];
}

const FC = "https://www.framecad.com/steel-framing-machines";
const HK = "https://www.howickltd.com/machines/";
const SC = "https://scottsdalesteelframes.com/our-system/machines";
const NO_LIP = "The lip is not published.";
const LINE_ONLY = "Only figures for the whole series are published: no flange or lip.";

export const CFS_ROLL_FORMERS: readonly CfsRollFormerRow[] = [
  { id: "framecad-f325it", maker: "FRAMECAD", machine: "F325iT", webMm: [63, 150], flangeMm: [34, 50], thicknessMm: [0.55, 1.2], url: FC, doubts: [NO_LIP, "The web page lists webs to 152 mm; the 2020 sheet says 63 to 150 mm."] },
  { id: "framecad-f325it-l", maker: "FRAMECAD", machine: "F325iT-L", webMm: [63, 150], flangeMm: [34, 50], thicknessMm: [0.55, 1.2], url: FC, doubts: [NO_LIP] },
  { id: "framecad-f450it", maker: "FRAMECAD", machine: "F450iT", webMm: [75, 150], flangeMm: [34, 50], thicknessMm: [0.7, 1.6], url: FC, doubts: [NO_LIP] },
  { id: "framecad-tf550h", maker: "FRAMECAD", machine: "TF550H", webMm: [89, 150], flangeMm: [34, 63], thicknessMm: [0.95, 2], url: FC, doubts: [NO_LIP] },
  { id: "framecad-st825it", maker: "FRAMECAD", machine: "ST825iT", webMm: [60, 152], flangeMm: [33.9, 50.8], thicknessMm: [0.75, 1.6], url: FC, doubts: [NO_LIP, "The 2020 sheet prints the flange as a range in inches and as two sizes in millimetres."] },
  { id: "framecad-st925it", maker: "FRAMECAD", machine: "ST925iT", webMm: [89, 305], flangeMm: [35, 52], thicknessMm: [0.95, 2], url: FC, doubts: [NO_LIP] },
  { id: "framecad-st950h", maker: "FRAMECAD", machine: "ST950H", webMm: [250, 305], flangeMm: [38, 63], thicknessMm: [1.15, 2.5], url: FC, doubts: [NO_LIP, "The web page says 250 to 305 mm webs; the 2021 sheet says 150 to 305 mm. The narrower range is kept."] },
  { id: "howick-3200", maker: "Howick", machine: "FRAMA 3200", websMm: [45, 63.5, 65, 70, 75, 89, 92, 100, 150], flangeMm: [39, 45], lipMm: 10, thicknessMm: [0.75, 1.15], url: `${HK}frama-3200`, doubts: ["Flange and lip change with the web: 41 mm on most, 45 mm at 45 and 150 mm; an 8 mm lip up to 65 mm.", "The strip a 150 mm web needs is wider than the coil the page allows."] },
  { id: "howick-4200", maker: "Howick", machine: "FRAMA 4200", websMm: [45], flangeMm: [65, 65], lipMm: 8, url: `${HK}frama-4200`, doubts: ["The page gives two different steel thickness ranges, so none is recorded."] },
  { id: "howick-5600", maker: "Howick", machine: "FRAMA 5600", websMm: [75, 89, 92, 100, 150], flangeMm: [45, 45], lipMm: 10, thicknessMm: [0.95, 1.55], url: `${HK}frama-5600`, doubts: [] },
  { id: "howick-6800", maker: "Howick", machine: "FRAMA 6800", websMm: [200, 250, 300], flangeMm: [50, 50], lipMm: 15, thicknessMm: [2, 2.5], url: `${HK}frama-6800`, doubts: [] },
  { id: "howick-7600", maker: "Howick", machine: "FRAMA 7600", websMm: [75, 89, 100, 150, 200], flangeMm: [45, 45], lipMm: 10, thicknessMm: [0.95, 1.55], url: `${HK}frama-7600`, doubts: ["The lip is 12.7 mm on 150 and 200 mm webs."] },
  { id: "howick-7800", maker: "Howick", machine: "FRAMA 7800", websMm: [150, 200, 250, 300, 350], flangeMm: [50, 50], lipMm: 15, thicknessMm: [1.85, 2.5], url: `${HK}frama-7800`, doubts: [] },
  { id: "howick-xtenda-3600", maker: "Howick", machine: "X-TENDA 3600", websMm: [63.5, 92, 152.4], flangeMm: [41.3, 41.3], lipMm: 10, url: `${HK}x-tenda-3600`, doubts: ["The page gives two different steel thickness ranges, so none is recorded."] },
  { id: "scottsdale-scotpanel", maker: "Scottsdale", machine: "SCOTPANEL series", webMm: [63, 140], thicknessMm: [0, 1.5], url: SC, doubts: [LINE_ONLY] },
  { id: "scottsdale-kfs", maker: "Scottsdale", machine: "KFS FRAMEMAKER series", webMm: [89, 305], thicknessMm: [0.75, 2.7], url: SC, doubts: [LINE_ONLY] },
  { id: "scottsdale-kfd-2025", maker: "Scottsdale", machine: "KFD FRAMEMAKER 2025", webMm: [40, 150], thicknessMm: [0, 0.85], url: SC, doubts: [LINE_ONLY] },
  { id: "pinnacle-x1", maker: "Pinnacle", machine: "X1", url: "https://pinnaclelgs.com", doubts: ["Webs, flanges and lips are not published."] },
  { id: "pinnacle-x80i", maker: "Pinnacle", machine: "X80i", url: "https://pinnaclelgs.com", doubts: ["Webs, flanges and lips are not published."] },
];

/** A row as the record a wall stores: inches, unverified, no yield limit (none is published). */
export function rollFormerRecord(id: string): CfsRollFormer | null {
  const r = CFS_ROLL_FORMERS.find((x) => x.id === id);
  if (!r) return null;
  const inch = (mm: number) => Math.round((mm / 25.4) * 1000) / 1000;
  const pair = (p: readonly [number, number]): [number, number] => [inch(p[0]), inch(p[1])];
  return {
    machine: `${r.maker} ${r.machine}`, kinds: ["stud", "track"],
    ...(r.webMm ? { depthsIn: pair(r.webMm) } : {}), ...(r.websMm ? { websIn: r.websMm.map(inch) } : {}), ...(r.flangeMm ? { flangeRangeIn: pair(r.flangeMm) } : {}),
    ...(r.lipMm ? { lipIn: inch(r.lipMm) } : {}), ...(r.thicknessMm ? { thicknessIn: pair(r.thicknessMm) } : {}),
    source: r.url, revision: "as transcribed 2026-08-23", status: "unverified",
  };
}
