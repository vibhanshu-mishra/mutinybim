/**
 * @jest-environment node
 *
 * Issue 368: a full exterior elevation of a large building failed on every try. The drawing took a few seconds, but
 * the process that drew it was thrown away afterwards for the memory it still held, or for the time-out. Each try then
 * paid for loading the drawing code again, out of the same 30 s. A synthetic façade reproduces both.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { ensureFirstPartyAddOns } from "@permitzip/bim-editor/contracts/building-model/installed-packs";
import { DEFAULT_SETTINGS, executeCommand, withUpgradePolicy, type Command, type ModelState } from "@permitzip/bim-kernel";
import { renderScriptRequests, ViewRenderers } from "@permitzip/bim-mcp";
import { starterModel } from "@permitzip/bim-mcp/local";
import type { ScriptRenderRequest } from "@permitzip/bim-script";
import { startRenderProcess } from "../src/render/thread";

const view = (targetId: string): ScriptRenderRequest => ({ kind: "view", targetId, label: targetId, maxPx: 900 });

/** Storeys of windows with rooms, ducts and pipes behind them, and one elevation of the whole front. */
function facade(storeys: number, bays: number): ModelState {
  const [bay, deep, high] = [4000, 24_000, 4000], wide = bays * bay;
  let model: ModelState = { modelId: "large-elevation", revision: 0 as ModelState["revision"], elements: {}, connections: [], settings: DEFAULT_SETTINGS };
  const ok = (command: Command) => {
    const result = withUpgradePolicy(() => true, () => executeCommand(model, command));
    if (!result.ok) throw new Error(result.error.message);
    model = result.model;
  };
  const each = <T>(n: number, make: (i: number) => readonly T[]): T[] => Array.from({ length: n }, (_, i) => make(i)).flat();
  for (let f = 0; f < storeys; f++) {
    const levelId = `L${f}`;
    const wall = (id: string, x0: number, y0: number, x1: number, y1: number) => ({ wallId: `${levelId}-${id}`, start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thicknessMm: 200, heightMm: high - 300 });
    ok({ type: "create_level", levelId, name: `Level ${f}`, elevationMm: f * high });
    ok({
      type: "add_architecture", levelId, rooms: [], casework: [],
      walls: [wall("s", 0, 0, wide, 0), wall("e", wide, 0, wide, deep), wall("n", wide, deep, 0, deep), wall("w", 0, deep, 0, 0), ...each(bays - 1, (b) => [wall(`p${b}`, (b + 1) * bay, 0, (b + 1) * bay, 10_000)])],
      openings: each(bays, (b) => [{ openingId: `${levelId}-win${b}`, wallId: `${levelId}-s`, kind: "window" as const, offsetMm: b * bay + 1000, widthMm: 1800, heightMm: 1800, sillMm: 900 }]),
    });
    ok({
      type: "batch_edits", label: "Services", commands: each(bays, (b) => [
        { type: "route_run" as const, idPrefix: `${levelId}-d${b}`, levelId, domain: "duct" as const, elevationMm: 3100, points: [{ x: b * bay + 500, y: 9000 }, { x: b * bay + 500, y: 5000 }, { x: b * bay + 3000, y: 5000 }], size: { shape: "rect" as const, width: 400, height: 250 }, system: { id: "sa", kind: "supply_air" as const, name: "SA" } },
        { type: "route_run" as const, idPrefix: `${levelId}-p${b}`, levelId, domain: "pipe" as const, elevationMm: 2700, points: [{ x: b * bay + 1500, y: 9000 }, { x: b * bay + 1500, y: 2000 }, { x: b * bay + 3500, y: 2000 }], size: { shape: "pipe" as const, nominalMm: 50, material: "copper" as const }, system: { id: "cw", kind: "domestic_cold_water" as const, name: "CW" } },
      ]),
    });
  }
  ok({
    type: "create_view", viewId: "south", name: "South elevation", viewType: "elevation", crop: { min: { x: 0, y: -2000 }, max: { x: wide + 2000, y: storeys * high + 1500 } },
    props: { scale: 192, section: { start: { x: -1000, y: -3000 }, end: { x: wide + 1000, y: -3000 }, depthMm: deep + 6000, direction: 1 } },
  });
  return model;
}

it("draws a large elevation again with the process that drew it, the same picture as the server's own", async () => {
  ensureFirstPartyAddOns();
  const model = facade(20, 60);
  const started: ChildProcess[] = [];
  // Time to spare: how long this takes is the machine's affair. What is tested is that the second drawing starts nothing.
  const renderers = new ViewRenderers({ timeoutMs: 110_000, memoryMb: 2300 }, (heapMb) => {
    const child = startRenderProcess(heapMb);
    started.push(child);
    return child;
  });
  try {
    const [first] = await renderers.render(model, [view("south")]);
    const [second] = await renderers.render(model, [view("south")]);
    const [here] = await renderScriptRequests(model, [view("south")], {});
    if (!first || !second || !here) throw new Error("nothing drawn");
    expect(first.png.equals(here.png)).toBe(true);
    expect(second.png.equals(here.png)).toBe(true);
    expect(started).toHaveLength(1);
  } finally {
    renderers.close();
  }
}, 240_000);

describe("after a drawing ran out of time", () => {
  const small = starterModel("late");
  const children: ChildProcess[] = [];
  /** Takes a job and answers it only when it asks for "quick". */
  const pool = () => new ViewRenderers({ timeoutMs: 3_000 }, () => {
    const child = spawn(process.execPath, ["-e", `
      let quick = false;
      const image = { kind: "view", targetId: "quick", label: "quick", width: 1, height: 1, png: Buffer.from("png") };
      process.on("message", (m) => {
        if (m.job) quick = m.job.task.pictures[0].targetId === "quick";
        if (m.draw && quick) process.send({ image, index: 0 }, () => process.send({ done: true }));
      });
      process.on("disconnect", () => process.exit(0));
    `], { stdio: ["ignore", "ignore", "pipe", "ipc"], serialization: "advanced" });
    children.push(child);
    return child;
  });
  const until = async (ready: () => boolean) => { while (!ready()) await new Promise((next) => setTimeout(next, 10)); };
  afterEach(() => { for (const child of children.splice(0)) child.kill("SIGKILL"); });

  it("says what to do about an elevation, and has the next process loading for the second try", async () => {
    const renderers = pool();
    await expect(renderers.render(small, [view("south")])).rejects.toThrow("The drawing ran past 3 s and was stopped. Draw less in one picture: a tighter crop, less view depth in a section or elevation");
    await until(() => renderers.stats().idle === 1);
    expect(children).toHaveLength(2);
    expect(await renderers.render(small, [view("quick")])).toHaveLength(1);
    // The second try went to the one already loading.
    expect(children).toHaveLength(2);
    renderers.close();
  }, 30_000);

  it("starts nothing once the server has closed its renderers", async () => {
    const renderers = pool();
    const late = renderers.render(small, [view("south")]);
    renderers.close();
    await expect(late).rejects.toThrow("ran past 3 s");
    await new Promise((next) => setTimeout(next, 300));
    expect(children).toHaveLength(1);
    expect(renderers.stats()).toEqual({ running: 0, waiting: 0, idle: 0 });
  }, 30_000);
});
