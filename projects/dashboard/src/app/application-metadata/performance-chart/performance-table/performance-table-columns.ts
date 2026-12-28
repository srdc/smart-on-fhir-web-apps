import { DiseasePerformance } from '../../../../environments/AppMetadata';

export type TableCellValue =
  string | number | null | undefined;

export interface PerformanceTableColumn {
  id: string;
  label: string;
  numeric?: boolean;

  getValue: (
    disease: DiseasePerformance
  ) => TableCellValue;

  decimals?: number;
}

export const PERFORMANCE_TABLE_COLUMNS: PerformanceTableColumn[] = [

  {
    id: 'condition',
    label: 'CONDITION',
    getValue: d => d.disease
  },
  {
    id: 'auc',
    label: 'AUC',
    numeric: true,
    getValue: d => d.discrimination?.auc,
    decimals: 3
  },
  {
    id: 'ci_lo',
    label: 'CI_LO',
    numeric: true,
    getValue: d => d.discrimination?.ci_95_lo,
    decimals: 3
  },
  {
    id: 'ci_hi',
    label: 'CI_HI',
    numeric: true,
    getValue: d => d.discrimination?.ci_95_hi,
    decimals: 3
  },
  {
    id: 'brier',
    label: 'BRIER',
    numeric: true,
    getValue: d => d.calibration?.brier_score,
    decimals: 3
  },
  {
    id: 'citl',
    label: 'CITL',
    numeric: true,
    getValue: d =>
      d.calibration?.calibration_intercept_citl,
    decimals: 3
  },
  {
    id: 'slope',
    label: 'SLOPE',
    numeric: true,
    getValue: d => d.calibration?.calibration_slope,
    decimals: 3
  },
  {
    id: 'eo_ratio',
    label: 'EO_RATIO',
    numeric: true,
    getValue: d => d.calibration?.eo_ratio,
    decimals: 3
  },
  {
    id: 'hl_p',
    label: 'HL_P',
    numeric: true,
    getValue: d => d.calibration?.hosmer_lemeshow_p,
    decimals: 3
  },
  {
    id: 'delta_auc',
    label: 'DELTA_AUC',
    numeric: true,
    getValue: d => d.tuning_improvement?.delta_auc,
    decimals: 3
  },
  {
    id: 'k_features',
    label: 'K_FEATURES',
    numeric: true,
    getValue: d => d.selected_features?.k,
    decimals: 0
  },
  {
    id: 'model_type',
    label: 'MODEL_TYPE',
    getValue: d => d.model_type
  },
  {
    id: 'cohort',
    label: 'COHORT',
    getValue: d => d.cohort
  },
  {
    id: 'tier',
    label: 'TIER',
    getValue: d => d.flags?.discrimination_tier
  },

  // Calibration confidence intervals

  {
    id: 'brier_lo',
    label: 'BRIER_LO',
    numeric: true,
    getValue: d =>
      d.calibration?.brier_score_ci_95_lo,
    decimals: 3
  },
  {
    id: 'brier_hi',
    label: 'BRIER_HI',
    numeric: true,
    getValue: d =>
      d.calibration?.brier_score_ci_95_hi,
    decimals: 3
  },
  {
    id: 'eo_ratio_lo',
    label: 'EO_RATIO_LO',
    numeric: true,
    getValue: d =>
      d.calibration?.eo_ratio_ci_95_lo,
    decimals: 3
  },
  {
    id: 'eo_ratio_hi',
    label: 'EO_RATIO_HI',
    numeric: true,
    getValue: d =>
      d.calibration?.eo_ratio_ci_95_hi,
    decimals: 3
  },
  {
    id: 'slope_lo',
    label: 'SLOPE_LO',
    numeric: true,
    getValue: d =>
      d.calibration?.calibration_slope_ci_95_lo,
    decimals: 3
  },
  {
    id: 'slope_hi',
    label: 'SLOPE_HI',
    numeric: true,
    getValue: d =>
      d.calibration?.calibration_slope_ci_95_hi,
    decimals: 3
  },
  {
    id: 'citl_lo',
    label: 'CITL_LO',
    numeric: true,
    getValue: d =>
      d.calibration?.calibration_intercept_citl_ci_95_lo,
    decimals: 3
  },
  {
    id: 'citl_hi',
    label: 'CITL_HI',
    numeric: true,
    getValue: d =>
      d.calibration?.calibration_intercept_citl_ci_95_hi,
    decimals: 3
  }

];