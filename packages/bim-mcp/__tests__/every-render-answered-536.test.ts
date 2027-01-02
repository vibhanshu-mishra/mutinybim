/**
 * @jest-environment node
 *
 * A script that asks for several pictures gets each one back beside the request it answers, or the reason there is none.
 */
// SPDX-License-Identifier: Apache-2.0
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { LOCAL_SCHEMAS, createBimToolServer, renderScriptRequests, type BimToolHost, type ScriptRenderedImage } from "@permitzip/bim-mcp";
import { createLocalHost, startInMemoryModelServer, starterModel } from "@permitzip/bim-mcp/local";
import type { ScriptRenderRequest } from "@permitzip/bim-script";

const REPO_ROOT = resolve(__dirname, "../../..");

interface Answer {
  readonly status?: string;
  readonly message?: string;
  readonly render_note?: string;
  readonly rendered_images?: readonly { readonly index: number; readonly request?: number; readonly label: string; readonly target_id: string; readonly width_px: number; readonly height_px: number }[];
  readonly render_failures?: readonly { readonly request: number; readonly label: string; readonly kind: string; readonly target_id: string; readonly error: string }[];
}

/** Two plans, "Lower" and "Upper", and a sheet of each, then `asks`. */
const script = (asks: string) => `import { defineScript, documents, units } from "@permitzip/bim-script";
export default defineScript({ kind: "layout", reads: { levels: true, kinds: ["view", "sheet", "viewport"] }, parameters: {}, run(ctx) {
  const level = ctx.model.levels()[0]!;
  const lower = documents.planView(ctx, { id: "v-lower", name: "Lower", level: level.id });
  const upper = documents.planView(ctx, { id: "v-upper", name: "Upper", level: level.id });
  const one = documents.sheet(ctx, { id: "s-1", number: "A-901", name: "One" });
  const two = documents.sheet(ctx, { id: "s-2", number: "A-902", name: "Two", titleBlock: "iso_a1_mutinybim" });
  ${asks}
  ctx.report("Asked", [level.name, lower, upper, one, two].length);
} });`;

async function ask(asks: string, renderImages?: BimToolHost["renderImages"]): Promise<{ readonly body: Answer; readonly pngs: readonly Buffer[] }> {
  const models = await startInMemoryModelServer();
  const client = new Client({ name: "every-render", version: "1.0.0" });
  try {
    await models.seed(starterModel("demo"));
    const local = createLocalHost({ server: models, repoRoot: REPO_ROOT, approve: "auto" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([createBimToolServer({ host: renderImages ? { ...local, renderImages } : local, schemas: LOCAL_SCHEMAS }).connect(b), client.connect(a)]);
    const raw = await client.callTool({ name: "bim_run_script", arguments: { model_id: "demo", script: { source: script(asks), reads: { levels: true, kinds: ["view", "sheet", "viewport"] } } } }) as { content: { type: string; text?: string; data?: string }[] };
    const body = JSON.parse(raw.content.find((p) => p.type === "text")?.text ?? "{}") as Answer;
    if (body.status !== "previewed") throw new Error(JSON.stringify(body));
    return { body, pngs: raw.content.flatMap((p) => (p.type === "image" && p.data ? [Buffer.from(p.data, "base64")] : [])) };
  } finally {
    await client.close();
    await models.close();
  }
}

const sizeOf = (png: Buffer) => ({ width_px: png.readUInt32BE(16), height_px: png.readUInt32BE(20) });

describe("each picture a script asks for", () => {
  it("comes back beside its own request, in the order asked, sheets and views together", async () => {
    const { body, pngs } = await ask(`documents.renderSheet(ctx, two, { label: "Second sheet", dpi: 40 });
  documents.renderView(ctx, upper, { label: "Upper plan", longEdgePx: 300 });
  documents.renderSheet(ctx, one, { label: "First sheet", dpi: 40 });
  documents.renderView(ctx, upper, { label: "Upper again", longEdgePx: 500 });`);
    expect(body.rendered_images?.map((im) => [im.index, im.request, im.label, im.target_id])).toEqual([
      [1, 1, "Second sheet", "s-2"], [2, 2, "Upper plan", "v-upper"], [3, 3, "First sheet", "s-1"], [4, 4, "Upper again", "v-upper"],
    ]);
    expect(body).not.toHaveProperty("render_failures");
    // The picture in each place is the one its entry describes: no two are the same size.
    expect(pngs.map(sizeOf)).toEqual(body.rendered_images?.map(({ width_px, height_px }) => ({ width_px, height_px })));
    expect(new Set(pngs.map((p) => JSON.stringify(sizeOf(p)))).size).toBe(4);
  }, 60_000);

  it("says why for a request that names no view or sheet, and still draws the rest", async () => {
    const { body, pngs } = await ask(`ctx.render({ kind: "view", targetId: "Upper", label: "By name" });
  documents.renderView(ctx, lower, { label: "Lower plan", longEdgePx: 300 });
  ctx.render({ kind: "sheet", targetId: "s-9", label: "No such sheet" });
  ctx.render({ kind: "view", targetId: one, label: "A sheet as a view" });`);
    expect(pngs).toHaveLength(1);
    expect(body.rendered_images?.map((im) => [im.index, im.request, im.label])).toEqual([[1, 2, "Lower plan"]]);
    expect(body.render_failures?.map((f) => [f.request, f.label, f.kind, f.target_id])).toEqual([
      [1, "By name", "view", "Upper"], [3, "No such sheet", "sheet", "s-9"], [4, "A sheet as a view", "view", "s-1"],
    ]);
    expect(body.render_failures?.map((f) => f.error)).toEqual([
      expect.stringContaining('The view with that name has the id "v-upper"'),
      'no sheet has the id "s-9".',
      expect.stringContaining('"s-1" is a sheet, asked for as a view'),
    ]);
  }, 60_000);

  it("names a crop that can't be drawn by its own request", async () => {
    const { body } = await ask(`documents.renderView(ctx, lower, { label: "Off the paper", regionMm: { min: { x: 90000, y: 90000 }, max: { x: 90100, y: 90100 } } });
  documents.renderView(ctx, upper, { label: "Whole", longEdgePx: 300 });`);
    expect(body.rendered_images?.map((im) => im.request)).toEqual([2]);
    expect(body.render_failures).toMatchObject([{ request: 1, label: "Off the paper", error: expect.stringMatching(/is off view "Lower"/) as string }]);
    expect(body.render_note).toContain("Off the paper: ");
  }, 60_000);

  it("reports every request when nothing could be drawn", async () => {
    const { body, pngs } = await ask(`documents.renderView(ctx, lower); documents.renderView(ctx, upper);`, async () => { throw new Error("The renderer is away."); });
    expect(pngs).toHaveLength(0);
    expect(body.render_failures?.map((f) => [f.request, f.target_id, f.error])).toEqual([[1, "v-lower", "The renderer is away."], [2, "v-upper", "The renderer is away."]]);
  }, 60_000);

  const picture = (r: ScriptRenderRequest, wide: number): ScriptRenderedImage => ({
    label: r.label, kind: r.kind, targetId: r.targetId, targetName: r.label, revision: 1, widthPx: wide, heightPx: 1, dpi: 1, regionMm: { min: { x: 0, y: 0 }, max: { x: 1, y: 1 } }, png: Buffer.from(String(wide)),
  });

  it("matches the pictures of a host that names no request, whatever order they come in, and says which it left out", async () => {
    const { body, pngs } = await ask(`documents.renderView(ctx, lower, { label: "L" }); documents.renderView(ctx, upper, { label: "U" }); documents.renderView(ctx, lower, { label: "L" });`,
      async (_extra, _args, _model, requests) => requests.flatMap((r, i) => (i === 2 ? [] : [picture(r, i + 1)])).reverse());
    expect(body.rendered_images?.map((im) => [im.request, im.label, im.width_px])).toEqual([[1, "L", 1], [2, "U", 2]]);
    expect(pngs.map(String)).toEqual(["1", "2"]);
    expect(body.render_failures).toMatchObject([{ request: 3, label: "L", error: expect.stringContaining("gave no reason") as string }]);
  }, 60_000);

  it("keeps a single picture's answer as it was", async () => {
    const { body, pngs } = await ask(`documents.renderView(ctx, lower, { label: "Only", longEdgePx: 300 });`);
    expect(pngs).toHaveLength(1);
    expect(body.rendered_images).toMatchObject([{ index: 1, label: "Only", target_id: "v-lower" }]);
    expect(body).not.toHaveProperty("render_failures");
    expect(body).not.toHaveProperty("render_note");
  }, 60_000);

  it("still ends on the first refusal for a caller that doesn't ask which failed", async () => {
    const bad: ScriptRenderRequest = { kind: "view", targetId: "v", label: "v", regionMm: { min: { x: 90000, y: 90000 }, max: { x: 90100, y: 90100 } } };
    const model = starterModel("direct");
    await expect(renderScriptRequests(model, [{ ...bad, targetId: "nothing" }])).resolves.toEqual([]);
    const failed: [number, string][] = [];
    await expect(renderScriptRequests(model, [{ ...bad, targetId: "nothing" }], { onFailed: (i, why) => failed.push([i, why]) })).resolves.toEqual([]);
    expect(failed).toEqual([[0, 'no view has the id "nothing".']]);
  });
});
