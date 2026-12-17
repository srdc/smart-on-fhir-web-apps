import { DiseasePerformance } from '../../../environments/AppMetadata';

// Data interfaces

export interface ConfidenceInterval {
  lower: number;
  upper: number;
}

export interface ReferenceLine {
  value: number;
  label: string;
  color: string;
  dashed: boolean;
}

export interface PerformanceMetric {
  id: string;
  label: string;
  axisLabel: string;
  description: string;

  getValue: (
    disease: DiseasePerformance
  ) => number | null | undefined;

  getInterval?: (
    disease: DiseasePerformance
  ) => ConfidenceInterval | undefined;

  referenceLines: ReferenceLine[];
  useTierColors: boolean;
}

export interface PerformancePoint {
  disease: string;
  value: number;
  interval?: ConfidenceInterval;
  tier?: string;
}


// Confidence interval validation

function createConfidenceInterval(
  lower: number | null | undefined,
  upper: number | null | undefined
): ConfidenceInterval | undefined {

  if (
    typeof lower !== 'number' ||
    typeof upper !== 'number' ||
    !Number.isFinite(lower) ||
    !Number.isFinite(upper) ||
    lower > upper
  ) {
    return undefined;
  }

  return { lower, upper };
}


// Metric configurations

export const PERFORMANCE_METRICS: PerformanceMetric[] = [

  {
    id: 'auc',
    label: 'Discrimination (AUROC)',
    axisLabel: 'AUROC, with 95% bootstrap interval',

    description:
      'How well the model separates the people who go on to develop the condition from those who do not. 0.5 is a coin flip, 1.0 is perfect. The whiskers are a 95% bootstrap interval.',

    getValue: disease =>
      disease.discrimination?.auc,

    getInterval: disease =>
      createConfidenceInterval(
        disease.discrimination?.ci_95_lo,
        disease.discrimination?.ci_95_hi
      ),

    referenceLines: [
      {
        value: 0.5,
        label: 'chance',
        color: '#dc2626',
        dashed: false
      },
      {
        value: 0.7,
        label: 'moderate',
        color: '#64748b',
        dashed: true
      },
      {
        value: 0.8,
        label: 'high',
        color: '#64748b',
        dashed: true
      }
    ],

    useTierColors: true
  },

  {
    id: 'calibration_slope',
    label: 'Calibration slope',
    axisLabel: 'Calibration slope, with 95% bootstrap interval — 1.0 is ideal',

    description:
      'Whether predicted risks are too spread out or too flat. 1.0 is ideal: below 1 the model separates people more than the data supports, above 1 less. The whiskers are a 95% bootstrap interval.',

    getValue: disease =>
      disease.calibration?.calibration_slope,

    getInterval: disease =>
      createConfidenceInterval(
        disease.calibration?.calibration_slope_ci_95_lo,
        disease.calibration?.calibration_slope_ci_95_hi
      ),

    referenceLines: [
      {
        value: 1.0,
        label: 'ideal',
        color: '#dc2626',
        dashed: false
      }
    ],

    useTierColors: false
  },

  {
    id: 'eo_ratio',
    label: 'Expected : observed',
    axisLabel: 'Expected over observed, with 95% bootstrap interval — 1.0 is ideal',

    description:
      'Predicted events divided by recorded events, summed over the test set. 1.0 is ideal. Above 1 the model predicts more cases than the records contain — for hospital-ascertained conditions that is incomplete coding in Scotland and Wales rather than over-prediction, which is why the risks are labelled indicative. The whiskers are a 95% bootstrap interval.',

    getValue: disease =>
      disease.calibration?.eo_ratio,

    getInterval: disease =>
      createConfidenceInterval(
        disease.calibration?.eo_ratio_ci_95_lo,
        disease.calibration?.eo_ratio_ci_95_hi
      ),

    referenceLines: [
      {
        value: 1.0,
        label: 'ideal',
        color: '#dc2626',
        dashed: false
      }
    ],

    useTierColors: false
  }

];