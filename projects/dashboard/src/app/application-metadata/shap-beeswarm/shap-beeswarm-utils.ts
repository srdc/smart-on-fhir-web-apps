import { FeatureValue } from './shap-beeswarm-data';


// Beeswarm positioning

export function calculateBeeswarmOffsets(
  contributions: number[],
  numberOfBins = 100,
  maxOffset = 0.38
): number[] {

  const offsets = new Array<number>(
    contributions.length
  ).fill(0);

  if (contributions.length === 0) {
    return offsets;
  }

  const min = Math.min(...contributions);
  const max = Math.max(...contributions);

  const range = max - min;

  const bins = new Map<number, number[]>();

  contributions.forEach((value, index) => {

    const binIndex = range === 0
      ? 0
      : Math.min(
          numberOfBins - 1,
          Math.floor(
            ((value - min) / range) * numberOfBins
          )
        );

    if (!bins.has(binIndex)) {
      bins.set(binIndex, []);
    }

    bins.get(binIndex)!.push(index);

  });

  const maxBinSize = Math.max(
    ...Array.from(bins.values()).map(bin => bin.length)
  );

  for (const indices of bins.values()) {

    // Shuffle deterministically to avoid zigzag patterns

    indices.sort(
      (a, b) =>
        deterministicRandom(a) - deterministicRandom(b)
    );

    indices.forEach((pointIndex, position) => {

      const layer = Math.ceil(position / 2);

      const direction =
        position % 2 === 0 ? -1 : 1;

      offsets[pointIndex] =
        direction *
        layer *
        (
          maxOffset /
          Math.max(1, Math.ceil(maxBinSize / 2))
        );

    });

  }

  return offsets;
}


// Feature value colors

export function calculateFeatureColors(
  values: FeatureValue[]
): string[] {

  const numericValues = values.filter(
    (value): value is number =>
      typeof value === 'number' &&
      Number.isFinite(value)
  );

  const sortedValues = [...numericValues].sort(
    (a, b) => a - b
  );

  // Use percentile boundaries to reduce the effect of outliers

  let min = sortedValues.length > 0
    ? percentile(sortedValues, 0.05)
    : 0;

  let max = sortedValues.length > 0
    ? percentile(sortedValues, 0.95)
    : 0;

  // Fall back to the full range if percentile boundaries coincide

  if (min === max && sortedValues.length > 0) {
    min = sortedValues[0];
    max = sortedValues[sortedValues.length - 1];
  }

  return values.map(value => {

    // Missing or non-numeric values

    if (
      typeof value !== 'number' ||
      !Number.isFinite(value)
    ) {
      return 'rgba(156, 163, 175, 0.65)';
    }

    // Normalize and clamp to the [0, 1] range

    const normalized = max === min
      ? 0.5
      : Math.max(
          0,
          Math.min(1, (value - min) / (max - min))
        );

    return interpolateColor(normalized);

  });
}


// Color interpolation

function interpolateColor(value: number): string {

  const blue = [49, 130, 189];
  const neutral = [220, 220, 220];
  const red = [220, 38, 38];

  const t = value <= 0.5
    ? value * 2
    : (value - 0.5) * 2;

  const start = value <= 0.5
    ? blue
    : neutral;

  const end = value <= 0.5
    ? neutral
    : red;

  const rgb = start.map((channel, index) =>
    Math.round(
      channel + t * (end[index] - channel)
    )
  );

  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.65)`;
}


// Deterministic pseudo-random value

function deterministicRandom(index: number): number {

  const value =
    Math.sin(index * 127.1 + 311.7) * 43758.5453;

  return value - Math.floor(value);
}


// Percentile calculation

function percentile(
  sortedValues: number[],
  p: number
): number {

  const index = (sortedValues.length - 1) * p;

  const lower = Math.floor(index);
  const upper = Math.ceil(index);

  const weight = index - lower;

  return sortedValues[lower] * (1 - weight)
    + sortedValues[upper] * weight;
}