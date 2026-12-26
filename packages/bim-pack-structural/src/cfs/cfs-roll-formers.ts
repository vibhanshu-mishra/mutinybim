// SPDX-License-Identifier: Apache-2.0
import type { CfsRollFormer } from "./cfs-catalog";

/**
 * Published figures for some makers' roll forming machines, as a place to
 * start. Each row was read from the maker's own page or sheet on the day in
 * `read`. Every row is unverified all the same: a page says what a model can
 * be ordered as, not how the one in the shop is tooled.
 * Read the maker's current sheet, correct the row, and mark it verified with
 * that sheet as its source.
 *
 * Millimetres as printed. Where a maker prints a metric and an inch table that
 * differ (150 mm and 6 in), both webs are listed. A figure a maker doesn't publish, or publishes two
 * ways, is left out.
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
  /** The highest steel grade the page names, ksi. */
  readonly maxFyKsi?: number;
  readonly url: string;
  /** When the row was read from the maker's page or sheet. */
  readonly read: string;
  /** Where the maker's own documents disagree, or say too little. */
  readonly doubts: readonly string[];
}

const FC = "https://www.framecad.com/";
const FLYER = `${FC}hubfs/Manufacturing%20system%20flyers/`;
const HK = "https://www.howickltd.com/machines/";
const PN = "https://pinnaclelgs.com/machines/";
const READ = "2026-12-26";
const SC = "https://www.scottsdalesteelframes.com/our-system/machines";
const NO_LIP = "The lip is not published.";
const TWO_LIPS = "The metric table gives a 10 mm lip and the inch table 1/2 in on most webs, so none is recorded.";
const ONE_SIZE = "Each machine makes one of these sizes, chosen when it is ordered.";
const SERIES = "These are the limits of the whole series. One model makes less.";

export const CFS_ROLL_FORMERS: readonly CfsRollFormerRow[] = [
  { id: "framecad-f325it", maker: "FRAMECAD", machine: "F325iT", webMm: [63, 150], flangeMm: [34, 50], thicknessMm: [0.55, 1.2], url: `${FC}steel-framing-machines/f325it`, read: READ, doubts: [NO_LIP, ONE_SIZE, "The page names 63, 89, 92 and 152 mm webs. The web and flange ranges are from the maker's sheet of March 2020, which stops at 150 mm."] },
  { id: "framecad-f325it-l", maker: "FRAMECAD", machine: "F325iT-L", webMm: [63, 150], flangeMm: [34, 50], thicknessMm: [0.55, 1.2], url: `${FC}blog/framecad-f325it-l-more-options-for-walls-joists-trusses-mods-pods`, read: READ, doubts: [NO_LIP, ONE_SIZE, "The machine's own page also names a 152 mm web."] },
  { id: "framecad-f450it", maker: "FRAMECAD", machine: "F450iT", webMm: [75, 150], flangeMm: [34, 50], thicknessMm: [0.7, 1.6], url: `${FC}blog/f450it-versatile-precise-and-economic-a-rapid-solution-for-rolling-cold-formed-steel-for-mid-rise-buildings`, read: READ, doubts: [NO_LIP, ONE_SIZE, "The page gives the thinnest steel as 0.75 mm in its text and 0.70 mm in its table."] },
  { id: "framecad-tf550h", maker: "FRAMECAD", machine: "TF550H", webMm: [89, 150], flangeMm: [34, 63], thicknessMm: [0.95, 2], url: `${FLYER}TF550H_English_LR_Feb%202020.pdf`, read: READ, doubts: [NO_LIP, "One web and one or two flanges, chosen when it is ordered."] },
  { id: "framecad-st825it", maker: "FRAMECAD", machine: "ST825iT", webMm: [60, 152], flangeMm: [35, 52], thicknessMm: [0.75, 1.6], url: `${FC}steel-framing-machines/st825it`, read: READ, doubts: [NO_LIP, "The page gives only the steel. The webs and flanges are from the maker's sheet of August 2021, which prints the flange as 1-1/3 to 2 in and as 35 to 52 mm.", "An operating manual lists four webs and one 41 mm flange."] },
  { id: "framecad-st925it", maker: "FRAMECAD", machine: "ST925iT", webMm: [89, 305], flangeMm: [35, 52], thicknessMm: [0.95, 2], url: `${FC}steel-framing-machines/st925it`, read: READ, doubts: [NO_LIP, "The page gives only the steel. The webs and flanges are from the maker's sheet of August 2021.", "One operating manual starts the steel at 1.2 mm, coating included."] },
  { id: "framecad-st950h", maker: "FRAMECAD", machine: "ST950H", webMm: [250, 305], flangeMm: [38, 63], thicknessMm: [1.15, 2.5], url: `${FC}steel-framing-machines/st950h`, read: READ, doubts: [NO_LIP, "The page says 250 to 305 mm webs; the sheet of March 2020 says 89 to 305 mm, by the machine ordered. The narrower range is kept. The flange is from that sheet, which offers up to 89 mm as an option."] },
  { id: "howick-3200", maker: "Howick", machine: "FRAMA 3200", websMm: [45, 63.5, 65, 70, 75, 76.2, 89, 92, 100, 101.6, 139.7, 150, 152.4], flangeMm: [39, 45], thicknessMm: [0.75, 1.15], url: `${HK}frama-3200`, read: READ, doubts: [TWO_LIPS, "Flanges are 45 mm on 45 and 150 mm webs, 41 or 39 mm on the rest.", "The strip a 150 mm web needs is wider than the coil the page allows."] },
  { id: "howick-4200", maker: "Howick", machine: "FRAMA 4200", websMm: [45], flangeMm: [65, 65], lipMm: 8, maxFyKsi: 80, url: `${HK}frama-4200`, read: READ, doubts: ["The page gives two different steel thickness ranges, so none is recorded."] },
  { id: "howick-5600", maker: "Howick", machine: "FRAMA 5600", websMm: [75, 76.2, 89, 92, 100, 101.6, 139.7, 150, 152.4], flangeMm: [41.3, 45], thicknessMm: [0.95, 1.55], url: `${HK}frama-5600`, read: READ, doubts: [TWO_LIPS, "The metric table gives 45 mm flanges, the inch table 1-5/8 in up to a 5-1/2 in web and 1-3/4 in at 6 in."] },
  { id: "howick-6800", maker: "Howick", machine: "FRAMA 6800", websMm: [200, 203.2, 250, 254, 300, 304.8], flangeMm: [50, 50.8], lipMm: 15, thicknessMm: [2, 2.5], url: `${HK}frama-6800`, read: READ, doubts: ["The inch table gives a 2 in flange."] },
  { id: "howick-7600", maker: "Howick", machine: "FRAMA 7600", websMm: [75, 76.2, 89, 100, 101.6, 150, 152.4, 200, 203.2], flangeMm: [41.3, 45], thicknessMm: [0.95, 1.55], url: `${HK}frama-7600`, read: READ, doubts: ["The lip changes with the web and between the tables, from 3/8 to 5/8 in, so none is recorded.", "The metric table gives 45 mm flanges, the inch table 1-5/8 in."] },
  { id: "howick-7800", maker: "Howick", machine: "FRAMA 7800", websMm: [150, 152.4, 200, 203.2, 250, 254, 300, 304.8, 350, 355.6], flangeMm: [50, 50.8], lipMm: 15, thicknessMm: [1.85, 2.5], url: `${HK}frama-7800`, read: READ, doubts: ["The inch table gives a 2 in flange and a 5/8 in lip."] },
  { id: "howick-xtenda-3600", maker: "Howick", machine: "X-TENDA 3600", websMm: [63.5, 92, 152.4], flangeMm: [41.3, 41.3], lipMm: 10, url: `${HK}x-tenda-3600`, read: READ, doubts: ["The page gives two different steel thickness ranges, so none is recorded."] },
  { id: "scottsdale-scotpanel", maker: "Scottsdale", machine: "SCOTPANEL series", webMm: [63, 140], thicknessMm: [0.55, 1.5], url: `${SC}/scotpanel-machines`, read: READ, doubts: [SERIES, "Each model makes one section, 37 or 46 mm wide. No lip is published, and nothing is said of its track, so no flange is recorded.", "Only the 8140 is listed over 1.2 mm."] },
  { id: "scottsdale-kfs", maker: "Scottsdale", machine: "KFS FRAMEMAKER series", webMm: [89, 305], flangeMm: [41, 89], thicknessMm: [0.75, 2.7], url: SC, read: READ, doubts: [SERIES, "Only a longest lip is published, and it changes with the model."] },
  { id: "scottsdale-kfd-2025", maker: "Scottsdale", machine: "KFD FRAMEMAKER 2025", webMm: [40, 150], thicknessMm: [0, 0.85], url: SC, read: READ, doubts: ["No thinnest steel is given in millimetres. Another of the maker's pages lists 0.68 to 1.1 mm.", "Studs have one 1-1/4 in flange and tracks up to 2 in, so none is recorded. The lip is not published."] },
  { id: "pinnacle-x1-18ga", maker: "Pinnacle", machine: "X1-18ga", websMm: [50, 50.8, 60, 63.5, 75, 76.2, 88.9, 90, 92.1, 100, 101.6, 139.7, 140, 150, 152.4], flangeMm: [41, 41.3], thicknessMm: [0.6, 1.2], url: `${PN}x1-systems/`, read: READ, doubts: [ONE_SIZE, "Lips are 6, 10 or 13 mm with the web, so none is recorded."] },
  { id: "pinnacle-x1-16ga", maker: "Pinnacle", machine: "X1-16ga", websMm: [63, 63.5, 75, 76.2, 88.9, 90, 92.1, 100, 101.6, 139.7, 140, 150, 152.4], flangeMm: [41, 41.3], thicknessMm: [0.6, 1.6], url: `${PN}x1-systems/`, read: READ, doubts: [ONE_SIZE, "Lips are 10 mm on the 63 mm web and 13 mm on the rest, so none is recorded."] },
  { id: "pinnacle-x1-14ga", maker: "Pinnacle", machine: "X1-14ga", websMm: [100, 101.6, 139.7, 140, 150, 152.4, 200, 203.2, 250, 254], flangeMm: [50.8, 51], lipMm: 16, thicknessMm: [0.6, 2], url: `${PN}x1-systems/`, read: READ, doubts: [ONE_SIZE] },
  { id: "pinnacle-x80i", maker: "Pinnacle", machine: "X80i", webMm: [90, 350], thicknessMm: [1, 2.5], maxFyKsi: 80, url: `${PN}x80i-system/`, read: READ, doubts: ["The flange is fixed and its size, like the lip's, is not published."] },
];

/** A row as the record a wall stores: inches, and unverified. */
export function rollFormerRecord(id: string): CfsRollFormer | null {
  const r = CFS_ROLL_FORMERS.find((x) => x.id === id);
  if (!r) return null;
  const inch = (mm: number) => Math.round((mm / 25.4) * 1000) / 1000;
  const pair = (p: readonly [number, number]): [number, number] => [inch(p[0]), inch(p[1])];
  return {
    machine: `${r.maker} ${r.machine}`, kinds: ["stud", "track"],
    ...(r.webMm ? { depthsIn: pair(r.webMm) } : {}), ...(r.websMm ? { websIn: r.websMm.map(inch) } : {}), ...(r.flangeMm ? { flangeRangeIn: pair(r.flangeMm) } : {}),
    ...(r.lipMm ? { lipIn: inch(r.lipMm) } : {}), ...(r.thicknessMm ? { thicknessIn: pair(r.thicknessMm) } : {}),
    ...(r.maxFyKsi ? { maxFyKsi: r.maxFyKsi } : {}),
    source: r.url, revision: `the page as read ${r.read}`, status: "unverified",
  };
}
