import { describe, expect, it } from "vitest";
import { monotonePath, type Point } from "../src/lib/chart";

// Parse "M x,y C c1 c2 p ..." back into cubic segments and sample each one.
function segments(d: string) {
  const numbers = d.replace(/[MC]/g, " ").trim().split(/[\s,]+/).map(Number);
  const start: Point = [numbers[0], numbers[1]];
  const result: Point[][] = [];
  let previous = start;
  for (let i = 2; i < numbers.length; i += 6) {
    const c1: Point = [numbers[i], numbers[i + 1]];
    const c2: Point = [numbers[i + 2], numbers[i + 3]];
    const end: Point = [numbers[i + 4], numbers[i + 5]];
    result.push([previous, c1, c2, end]);
    previous = end;
  }
  return result;
}

function at([p0, p1, p2, p3]: Point[], t: number) {
  const u = 1 - t;
  return u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1];
}

describe("monotonePath", () => {
  it("never leaves the range of the two points it joins", () => {
    // Daily counts like the dashboard's: a spike then a run of zeros.
    const counts = [5, 2, 7, 9, 4, 0, 1];
    const points = counts.map((value, i) => [i * 100, 150 - value * 15] as Point);
    for (const segment of segments(monotonePath(points))) {
      const low = Math.min(segment[0][1], segment[3][1]);
      const high = Math.max(segment[0][1], segment[3][1]);
      for (let t = 0; t <= 1; t += 0.01) {
        const y = at(segment, t);
        expect(y).toBeGreaterThanOrEqual(low - 1e-6);
        expect(y).toBeLessThanOrEqual(high + 1e-6);
      }
    }
  });

  it("keeps a run of zeros flat on the baseline", () => {
    const points: Point[] = [[0, 50], [10, 100], [20, 100], [30, 100]];
    const [, flat] = segments(monotonePath(points));
    expect(flat.every(([, y]) => y === 100)).toBe(true);
  });

  it("returns nothing for fewer than two points", () => {
    expect(monotonePath([[0, 0]])).toBe("");
  });
});
