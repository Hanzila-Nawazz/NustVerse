export type Point = [number, number];

/**
 * Smooth SVG path through the points using monotone cubic interpolation
 * (Fritsch-Carlson). Between two points the curve never rises above or dips
 * below them, so a run of zeros stays on the baseline and peaks are not overshot.
 * Points must be ordered by x.
 */
export function monotonePath(points: Point[]) {
  if (points.length < 2) return "";
  const n = points.length;
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    dx.push(points[i + 1][0] - points[i][0]);
    slope.push(dx[i] ? (points[i + 1][1] - points[i][1]) / dx[i] : 0);
  }
  // Tangents: one-sided at the ends, flat where the direction changes or a side is level.
  const tangent = points.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    const before = slope[i - 1];
    const after = slope[i];
    return before * after <= 0 ? 0 : (before + after) / 2;
  });
  // Limit tangents so each segment stays monotone (alpha^2 + beta^2 <= 9).
  for (let i = 0; i < n - 1; i += 1) {
    if (slope[i] === 0) {
      tangent[i] = 0;
      tangent[i + 1] = 0;
      continue;
    }
    const alpha = tangent[i] / slope[i];
    const beta = tangent[i + 1] / slope[i];
    const length = alpha * alpha + beta * beta;
    if (length > 9) {
      const scale = 3 / Math.sqrt(length);
      tangent[i] = scale * alpha * slope[i];
      tangent[i + 1] = scale * beta * slope[i];
    }
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  let d = `M${round(points[0][0])},${round(points[0][1])}`;
  for (let i = 0; i < n - 1; i += 1) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    const third = dx[i] / 3;
    d += ` C${round(x1 + third)},${round(y1 + tangent[i] * third)} ${round(x2 - third)},${round(y2 - tangent[i + 1] * third)} ${round(x2)},${round(y2)}`;
  }
  return d;
}
