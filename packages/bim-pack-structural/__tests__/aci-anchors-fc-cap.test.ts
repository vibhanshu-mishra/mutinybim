import { pulloutHeaded, pulloutHooked } from "../src/aci-anchors";

describe("cast-in anchor pullout, ACI 318-19 17.3.1", () => {
  const at = (fcPsi: number) => ({ fcPsi, lambda: 1, cracked: true });

  it("counts no more than 10,000 psi", () => {
    expect(pulloutHeaded(at(12_000), 1)).toBe(8 * 10_000);
    expect(pulloutHooked(at(12_000), 3, 0.75)).toBeCloseTo(0.9 * 10_000 * 3 * 0.75);
    expect(pulloutHeaded(at(4_000), 1)).toBe(8 * 4_000);
  });
});
