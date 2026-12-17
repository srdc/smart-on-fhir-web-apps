export type FeatureValue = number | string | null;

export interface ShapFeature {
  name: string;
  mean_abs_shap: number;
  contributions: number[];
  values: FeatureValue[];
}

export interface ShapBeeswarmData {
  stratum: string;
  disease: string;
  shap_scale: string;
  contribution_unit: string;
  n_personas: number;
  features: ShapFeature[];
}

export interface BeeswarmPoint {
  x: number;
  y: number;

  featureName: string;
  contribution: number;
  featureValue: FeatureValue;
}

const FEATURE_LABELS: Record<string, string> = {

    // General health
    'Overall health rating': 'Self-rated health',
  
    // Blood pressure
    'Systolic blood pressure': 'Systolic BP',
    'Diastolic blood pressure': 'Diastolic BP',
  
    // Environmental exposure
    'NO2 concentration 2005': 'Nitrogen dioxide air pollution 2005',
    'NO2 concentration 2010': 'Nitrogen dioxide air pollution 2010',
  
    // Ethnicity
    'Ethnic recode': 'Ethnicity',
  
    // Family history
    'fam cardio': 'Family history of cardiovascular disease',
    'fam metabolic': 'Family history of metabolic disease',
    'fam cancer': 'Family history of cancer',
    'fam neuro': 'Family history of neurological disease',
    'fam respiratory': 'Family history of respiratory disease',
    'fam mental': 'Family history of mental disorders',
    'fam any positive': 'Any reported family history of illness',
    'fam unknown': 'Unknown family history indicator',
  
    // Pain
    'pain any': 'Any reported pain',
    'pain musculoskeletal': 'Musculoskeletal pain',
    'pain visceral': 'Visceral pain',
    'pain head or facial': 'Head or facial pain',
    'pain generalized': 'Generalized pain',
    'pain unknown': 'Unknown pain indicator',
  
    // Dental health
    'dental problems count': 'Number of dental problems'
  
  };

export function getFeatureLabel(name: string): string {

  // Separate one-hot encoded categories
  const [rawName, ...categoryParts] = name.split('__');

  const category = categoryParts
    .join('__')
    .replace(/_/g, ' ')
    .trim();

  // Identify missingness and averaged features
  const isMissing = rawName.endsWith('_missing');
  const isAverage = rawName.endsWith('_average');

  // Remove preprocessing suffixes
  const cleanedName = rawName
    .replace(/_missing$/, '')
    .replace(/_average$/, '')
    .replace(/_recoded$/, '')
    .replace(/_num$/, '')
    .replace(/ 0\.0$/, '')
    .replace(/_/g, ' ')
    .trim();

  // Apply special labels
  let label = FEATURE_LABELS[cleanedName]
    ?? capitalizeFirstLetter(cleanedName);

  // Preserve averaging information
  if (isAverage && !FEATURE_LABELS[cleanedName]) {
    label = 'Average ' + label.charAt(0).toLowerCase()
      + label.slice(1);
  }

  // Preserve missingness information
  if (isMissing) {
    label += ' (missing indicator)';
  }

  // Preserve one-hot encoded category
  if (category) {
    label += ': ' + category;
  }

  return label;
}


function capitalizeFirstLetter(value: string): string {
  if (!value) {
    return value;
  }

  return value.charAt(0).toUpperCase()
    + value.slice(1);
}

