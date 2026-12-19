// Camera frames for expression tests, made from averageFaces.json. Both are
// the website's src/utils/testing/averageFaces.*.
const data: {
  points: number[];
  shapes: string[];
  faces: Record<string, { landmarks: number[][]; blendshapes: number[] }>;
} = require('./averageFaces.json');

const ASPECT = 0.75;

/**
 * One analysed picture of the average face showing `label`. `strength` 0 is
 * the relaxed face, 1 the mood; `shapes` overrides blendshapes.
 */
export function averageFace(
  label = 'Neutral',
  { strength = 1, shapes }: { strength?: number; shapes?: Record<string, number> } = {},
) {
  const rest = data.faces.Neutral;
  const face = data.faces[label];
  const mix = (a: number, b: number) => a + (b - a) * strength;
  const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  // The eyes a fifth of the picture's width apart, upright, in the middle.
  data.points.forEach((index, i) => {
    const [x, y, z] = rest.landmarks[i].map((v, k) => mix(v, face.landmarks[i][k]));
    landmarks[index] = { x: 0.5 + x * 0.2, y: 0.45 + (y * 0.2) / ASPECT, z: z * 0.2 };
  });
  const blendshapes: Record<string, number> = {};
  data.shapes.forEach((name, i) => {
    blendshapes[name] = Math.max(0, mix(rest.blendshapes[i], face.blendshapes[i]));
  });
  return { blendshapes: { ...blendshapes, ...shapes }, landmarks, aspect: ASPECT, pose: { reliable: true } };
}
