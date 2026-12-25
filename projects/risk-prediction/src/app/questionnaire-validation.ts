const FHIR_EXTENSION =
  'http://hl7.org/fhir/StructureDefinition/';

export function getNumericBound(
  q: any,
  name: 'minValue' | 'maxValue'
): number | undefined {

  const extension = q.extension?.find(
    (e: any) => e.url === FHIR_EXTENSION + name
  );

  return extension?.valueInteger ?? extension?.valueDecimal;
}


export function numericAnswerError(
  q: any,
  raw: any
): string | undefined {

  if (q.type !== 'integer' && q.type !== 'decimal') {
    return undefined;
  }

  // Missing values are allowed.
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }

  const value = Number(raw);

  if (!Number.isFinite(value)) {
    return 'Enter a valid number.';
  }

  if (q.type === 'integer' && !Number.isInteger(value)) {
    return 'Enter a whole number.';
  }

  const min = getNumericBound(q, 'minValue');
  const max = getNumericBound(q, 'maxValue');

  if (min !== undefined && value < min) {
    return `Minimum allowed value: ${min}.`;
  }

  if (max !== undefined && value > max) {
    return `Maximum allowed value: ${max}.`;
  }

  return undefined;
}


export function isQuestionEnabled(
  q: any,
  answers: Record<string, any>
): boolean {

  const conditions = q.enableWhen ?? [];

  if (!conditions.length) {
    return true;
  }

  const results = conditions.map((condition: any) => {

    const raw = answers[condition.question];

    if (raw === undefined || raw === null || raw === '') {
      return false;
    }

    const expected =
      condition.answerInteger ?? condition.answerDecimal;

    if (expected === undefined) {
      return false;
    }

    const value = Number(raw);

    if (!Number.isFinite(value)) {
      return false;
    }

    switch (condition.operator) {
      case '>':  return value > expected;
      case '>=': return value >= expected;
      case '<':  return value < expected;
      case '<=': return value <= expected;
      case '=':  return value === expected;
      case '!=': return value !== expected;
      default:   return false;
    }
  });

  return q.enableBehavior === 'any'
    ? results.some(Boolean)
    : results.every(Boolean);
}
