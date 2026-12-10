export type StudyAssessmentQuestionId =
  | 'p1'
  | 'p2'
  | 'p3'
  | 'p4'
  | 'p5'
  | 'c2'
  | 'c3'
  | 'c4'
  | 's1';

export interface StudyAssessmentOption {
  value: string | number;
  label: string;
}

export interface StudyAssessmentStatement {
  id: string;
  text: string;
}

export interface StudyAssessmentQuestion {
  id: StudyAssessmentQuestionId;
  prompt: string;
  type: 'text' | 'single-choice' | 'statements' | 'likert';
  options?: readonly StudyAssessmentOption[];
  /** Only for type 'statements': each statement is answered True or False. */
  statements?: readonly StudyAssessmentStatement[];
  endpointLabels?: {
    minimum: string;
    maximum: string;
  };
}

export const CANNOT_TELL_FROM_CHART = 'Cannot tell from this chart';

export const STUDY_STATEMENT_OPTIONS: readonly StudyAssessmentOption[] = [
  {value: 'true', label: 'True'},
  {value: 'false', label: 'False'}
];

/**
 * Visible labels: the C items keep their stored ids (c2-c4; the former c1 was removed with the
 * questions about estimated values) but are numbered C1-C3 for participants and researchers.
 */
const VISIBLE_LABELS: Partial<Record<StudyAssessmentQuestionId, string>> = {c2: 'C1', c3: 'C2', c4: 'C3'};

export function studyQuestionLabel(id: string): string {
  const [base, ...rest] = id.split('.');
  const label = VISIBLE_LABELS[base as StudyAssessmentQuestionId] ?? base.toUpperCase();
  return rest.length ? `${label}.${rest.join('.')}` : label;
}

/** Display order: P1, P2, P3 (first case of a block only), P4, P5, then C1-C3 (ids c2-c4); S1 is rendered separately. */
export const STUDY_ASSESSMENT_QUESTIONS: readonly StudyAssessmentQuestion[] = [
  { id: 'p1', prompt: 'Which factor moved this prediction upward the most?', type: 'single-choice' },
  { id: 'p2', prompt: 'Which factor moved this prediction downward the most?', type: 'single-choice' },
  {
    id: 'p3',
    prompt: "Is the baseline shown here the patient's previous or pre-treatment risk, a model reference value, or population prevalence?",
    type: 'single-choice',
    options: [
      { value: 'patient_previous_risk', label: "The patient's previous risk" },
      { value: 'reference_model_output', label: 'A model reference value' },
      { value: 'population_prevalence', label: 'Population prevalence' },
      { value: 'cannot_tell', label: CANNOT_TELL_FROM_CHART }
    ]
  },
  {
    id: 'p4',
    prompt: "Is this patient's predicted risk above or below that baseline?",
    type: 'single-choice',
    options: [
      { value: 'above', label: 'Above' },
      { value: 'below', label: 'Below' },
      { value: 'about_same', label: 'About the same' },
      { value: 'cannot_tell', label: CANNOT_TELL_FROM_CHART }
    ]
  },
  {
    id: 'p5',
    prompt: '',
    type: 'single-choice',
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
      { value: 'cannot_tell', label: 'Cannot tell' }
    ]
  },
  {
    id: 'c2',
    prompt: 'Without the contributions of its two largest factors, would this prediction still be on the same side of the baseline?',
    type: 'single-choice',
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
      { value: 'cannot_tell', label: CANNOT_TELL_FROM_CHART }
    ]
  },
  {
    id: 'c3',
    prompt: 'Do the two largest upward factors together outweigh all the downward factors combined?',
    type: 'single-choice',
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
      { value: 'cannot_tell', label: CANNOT_TELL_FROM_CHART }
    ]
  },
  {
    id: 'c4',
    prompt: 'Are the following statements about this explanation true or false?',
    type: 'statements'
  }
];

export const STUDY_ASSESSMENT_CONFIDENCE_QUESTION: StudyAssessmentQuestion = {
  id: 's1',
  prompt: 'How confident are you in the answers you just gave?',
  type: 'likert',
  options: [1, 2, 3, 4, 5, 6, 7].map(value => ({
    value,
    label: String(value)
  })),
  endpointLabels: {
    minimum: 'Not at all confident',
    maximum: 'Extremely confident'
  }
};
