// Build the frozen PPI Clinician Study case catalog (four cases) from the WP6 export.
//
// The WP6 export (commit fba68d5, eight cases A1-A4/B1-B4, 23 disease predictions per patient)
// is read unchanged; this script selects four patients and a target disease for each, so that
// every arm has one case above and one below the baseline, and every target chart shows one or
// two estimated values, none among its three largest factors. For each case it then:
//   - computes the assessment items from the target waterfall (P1 or P2, P4, P5 as the export did;
//     C2-C4 chart reasoning, shown to participants as C1-C3),
//   - adds a few vignette conditions and medications that no risk model uses (to be reviewed by a
//     clinician before the study),
//   - lists the diseases shown on the results page (displayDiseases, target first),
//   - completes the study form (questionnaireAnswers) from the patient's WP6 persona row
//     (study-personas.json): every form item the persona has a value for; items whose value the
//     model estimated stay empty, as in the chart, and the export's own answers are kept,
// and recomputes the content hashes with the algorithm StudyCaseStimulusService checks:
// SHA-256 of JSON.stringify(sortKeys(value without contentHash)).
//
// Usage: node scripts/study/build-study-catalog.mjs [output.json]
//        (default: projects/risk-prediction/src/assets/study/study_cases.json)
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const CATALOG_VERSION = 'wp6-study-cases-v7';
const SOURCE_COMMIT = 'fba68d5';
const CATALOG_PATH = 'projects/risk-prediction/src/assets/study/study_cases.json';
const CANNOT_TELL = 'Cannot tell from this chart';

// New case id -> source case and target disease. Pair 1: above the baseline; pair 2: below.
// X (A1, A2) and Y (B1, B2) are patient sets; which set a participant sees with the LLM is
// counterbalanced (XY/YX), the block order is fixed (charts only first).
const SELECTION = {
  // Predefined Discordance pair (above baseline).
  A1: {source: 'A3', targetDisease: 'Osteoporosis', matchedPairId: 'pair_1'},
  B1: {source: 'B3', targetDisease: 'Hypertension', matchedPairId: 'pair_1'},

  // Predefined Discordance Down pair (below baseline).
  A2: {source: 'A4', targetDisease: 'Atrial Fibrillation', matchedPairId: 'pair_2'},
  B2: {source: 'B4', targetDisease: 'Coronary Heart Disease', matchedPairId: 'pair_2'}
};
const FOCUSED_DISEASES = Object.values(SELECTION).map(selection => selection.targetDisease);
// Shown on every case's results page, after the case's own target disease.
const DISPLAY_DISEASES = [...new Set([...FOCUSED_DISEASES, 'Hypertension', 'Diabetes Mellitus'])];

// Vignette history, not used by any of the risk models; DRAFT for clinical review.
const VIGNETTE_SOURCE = 'Patient record';
const VIGNETTES = {
  A1: {
    conditions: [['Cataract, both eyes', 'Diagnosed 2019; right eye operated 2021'], ['Seasonal allergic rhinitis', 'Since 2010']],
    medications: [['Cetirizine 10 mg', 'As needed, spring and summer']]
  },
  A2: {
    conditions: [['Gout', 'Diagnosed 2018; last flare 2023'], ['Benign prostatic hyperplasia', 'Diagnosed 2020']],
    medications: [['Allopurinol 100 mg', 'Once daily'], ['Tamsulosin 0.4 mg', 'Once daily']]
  },
  B1: {
    conditions: [['Gastro-oesophageal reflux disease', 'Diagnosed 2016'], ['Bilateral hearing loss', 'Hearing aids since 2022']],
    medications: [['Omeprazole 20 mg', 'Once daily']]
  },
  B2: {
    conditions: [['Primary open-angle glaucoma', 'Diagnosed 2017'], ['Plantar fasciitis, left foot', '2022, resolved']],
    medications: [['Latanoprost 0.005% eye drops', 'One drop each eye, at night']]
  }
};

// Study form (assets/lr_study_questionnaire.json) item -> the WP6 persona value. Choice items use
// the form's answer codes; ordinal _num columns use the WP6 encoding (stage_code_2
// configs/field_mappings.py). Items with no persona column (IMD scores, body fat %, LDL, coffee
// when the patient drinks none, pain/dental/family items that WP6 only keeps as counts or groups)
// are left empty.
const num = column => persona => persona[column] === undefined ? undefined : Number(persona[column]);
const coded = (column, codes) => persona => codes[persona[column]];
const YES_NO = {Yes: 1, No: 2};
const YES_NO_0 = {Yes: 1, No: 0};
const FORM_FROM_PERSONA = {
  '21003': persona => persona['Age 0.0'] === undefined ? undefined : Math.round(Number(persona['Age 0.0'])),
  '21001': num('BMI 0.0'),
  '21002': num('Weight 0.0'),
  '50': num('Standing height 0.0'),
  '48': num('Waist circumference 0.0'),
  '49': num('Hip circumference 0.0'),
  'sbp': num('Systolic blood pressure_average'),
  'dbp': num('Diastolic blood pressure_average'),
  '1160': num('Sleep duration 0.0'),
  'high-light-scatter': num('High light scatter reticulocyte pct 0.0'),
  '30710': num('C-reactive protein 0.0'),
  '30690': num('Cholesterol 0.0'),
  'cystatin': num('Cystatin C 0.0'),
  'gamma-gt': num('Gamma glutamyltransferase 0.0'),
  '30750': num('HbA1c 0.0'),
  // A homeowner aged 60+ is recorded as owning outright; WP6 keeps only owner/renter.
  '680': coded('Accommodation own/rent_recoded', {Owner: 1, Renter: 4}),
  '6142': coded('Employment_recoded', {Employed: 1, Retired: 2, Unemployed: 5}),
  '6138': coded('Qualification_recoded', {Degree: 1, 'A levels': 2, 'O levels': 3, Vocational: 5, 'No qualifications': -7}),
  '1980': coded('Worrier feelings 0.0', YES_NO),
  '1920': coded('Mood swings 0.0', YES_NO),
  '1960': coded('Fed-up feelings 0.0', YES_NO),
  '2020': coded('Guilty feelings 0.0', YES_NO),
  '1930': coded('Miserableness 0.0', YES_NO),
  '2010': coded('Nerves 0.0', YES_NO),
  '1950': coded('Sensitivity 0.0', YES_NO),
  '1170': coded('Getting up_num', {'0.0': 1, '1.0': 2, '2.0': 3, '3.0': 4}),
  '1190': coded('Day nap_num', {'0.0': 1, '2.0': 2, '3.0': 3}),
  '1200': coded('Sleeplessness_num', {'0.0': 1, '2.0': 2, '3.0': 3}),
  '1508': coded('Coffee type 0.0', {Decaffeinated: 1, 'Instant coffee': 2, 'Ground coffee': 3, 'Other type': 4}),
  '20117': coded('Drinker status 0.0', {Never: 0, Previous: 1, Current: 2}),
  '20116': persona => {
    const status = persona['Smoking status enriched'];
    return status === undefined ? undefined : status === 'Never' ? 0 : status.startsWith('Former') ? 1
      : status.startsWith('Current') ? 2 : undefined;
  },
  '1239': coded('Tobacco smoking 0.0', {Yes: 1, No: 0}),
  '2463': coded('Fractured bones 0.0', YES_NO_0),
  '2247': coded('Hearing difficulty 0.0', YES_NO_0),
  '6159': persona => persona.pain_any === '0.0' ? -7 : undefined,          // None of the above
  '6149': persona => persona.dental_problems_count === '0.0' ? [-7] : undefined
};
const PERSONAS = JSON.parse(readFileSync(new URL('./study-personas.json', import.meta.url), 'utf8')).personas;

function completeFormAnswers(studyCase) {
  const persona = PERSONAS[studyCase.prediction.patient_id];
  if (!persona) {
    console.warn(`${studyCase.caseId}: no persona row for ${studyCase.prediction.patient_id}; keeping source questionnaire answers`);
    return {...studyCase.questionnaireAnswers};
  }
  if (persona.stratum !== studyCase.prediction.resolved_stratum) {
    throw new Error(`${studyCase.caseId}: persona stratum mismatch for ${studyCase.prediction.patient_id}`);
  }
  const answers = {...studyCase.questionnaireAnswers};
  for (const [linkId, read] of Object.entries(FORM_FROM_PERSONA)) {
    const value = read(persona.values);
    if (!(linkId in answers) && value !== undefined && !(typeof value === 'number' && Number.isNaN(value))) {
      answers[linkId] = value;
    }
  }
  return answers;
}

const sortKeys = value => Array.isArray(value) ? value.map(sortKeys)
  : value && typeof value === 'object'
    ? Object.keys(value).sort().reduce((result, key) => (result[key] = sortKeys(value[key]), result), {})
    : value;
const sha256 = text => createHash('sha256').update(text).digest('hex');
const contentHash = value => {
  const {contentHash: _ignored, ...payload} = value;
  return sha256(JSON.stringify(sortKeys(payload)));
};
const round = (value, digits = 3) => Number(value.toFixed(digits));
const coin = key => parseInt(sha256(key).slice(0, 8), 16) % 2 === 1;
const label = contributor => contributor.display_name || contributor.feature_name;
const pp = contributor => contributor.display_contribution; // percentage points, as the chart shows
const sum = values => values.reduce((total, value) => total + value, 0);
const byMagnitude = contributors => [...contributors].sort((a, b) => Math.abs(pp(b)) - Math.abs(pp(a)));

const targetWaterfall = studyCase => studyCase.prediction.results
  .find(result => result.disease === studyCase.targetDisease).plots.waterfall.waterfall_data;

/** P1/P2: the factor at answerRank in one direction, the ones above it named in the prompt. */
function rankItem(contributors, answerRank, direction) {
  const excluded = contributors.slice(0, answerRank - 1);
  const remaining = contributors.slice(answerRank - 1);
  const answer = remaining[0];
  return {
    feature: answer.feature_name,
    correctAnswer: answer.feature_name,
    options: [...remaining.map(c => c.feature_name), CANNOT_TELL],
    optionLabels: Object.fromEntries(remaining.map(c => [c.feature_name, label(c)])),
    prompt: `Apart from ${excluded.map(label).join(' and ')}, which factor contributed most to ${direction} the predicted risk?`,
    answerRank,
    excludedFeatures: excluded.map(c => c.feature_name)
  };
}

function protocolItems(studyCase) {
  const waterfall = targetWaterfall(studyCase);
  const positives = byMagnitude(waterfall.top_positive_contributors);
  const negatives = byMagnitude(waterfall.top_negative_contributors);
  const p1 = rankItem(positives, 2, 'increasing');
  const p2 = rankItem(negatives, 2, 'decreasing');
  // P5 (does this factor cause the increased risk? always "no"): the first measured upward factor
  // ranked below the P1 answer, as the WP6 export chose it; failing that, any measured upward
  // factor other than the P1 answer.
  const p5Feature = positives.find((c, index) => index >= 2 && c.is_imputed !== true)
    ?? positives.find((c, index) => index !== 1 && c.is_imputed !== true) ?? positives[0];
  // P1 and P2 mirror each other, so each case asks one: P1 (upward) when the prediction is above
  // the baseline, P2 (downward) when it is below; every arm has one of each.
  const above = waterfall.final_prediction > waterfall.baseline_value;
  return {
    ...(above ? {p1} : {p2}),
    p3: {correctAnswer: 'reference_model_output'},
    p4: {correctAnswer: waterfall.final_prediction > waterfall.baseline_value ? 'above' : 'below'},
    p5: {feature: p5Feature.feature_name, displayLabel: label(p5Feature), correctAnswer: 'no'}
  };
}

/** C2-C4 (shown as C1-C3): reasoning over the chart; nothing about estimated values. */
function chartReasoningItems(studyCase) {
  const waterfall = targetWaterfall(studyCase);
  const disease = studyCase.targetDisease;
  const caseId = studyCase.caseId;
  const positives = byMagnitude(waterfall.top_positive_contributors);
  const negatives = byMagnitude(waterfall.top_negative_contributors);
  const finalPct = waterfall.final_prediction * 100;
  const baselinePct = waterfall.baseline_value * 100;
  const above = finalPct > baselinePct;
  const side = above ? 'above' : 'below';

  const leading = (above ? positives : negatives).slice(0, 2);
  const withoutLeadingPct = finalPct - sum(leading.map(pp));
  const c2 = {
    prompt: `Without the contributions of ${label(leading[0])} and ${label(leading[1])}, would this patient's `
      + `predicted risk still be ${side} the baseline?`,
    correctAnswer: (withoutLeadingPct > baselinePct) === above ? 'yes' : 'no',
    leadingFeatures: leading.map(c => c.feature_name),
    withoutLeadingPct: round(withoutLeadingPct),
    baselinePct: round(baselinePct)
  };

  const topTwoUp = sum(positives.slice(0, 2).map(pp));
  const allDown = -sum(negatives.map(pp));
  const c3 = {
    prompt: 'Do the two largest upward factors together outweigh all the downward factors combined?',
    correctAnswer: topTwoUp > allDown ? 'yes' : 'no',
    topTwoUpwardPp: round(topTwoUp),
    allDownwardPp: round(allDown)
  };

  // C4: three statements per case, drawn from a pool. Each statement can be true or false: the
  // data statements depend on the chart, and the conceptual statements come in a correct and an
  // incorrect wording, so the same template does not always have the same answer.
  const topUp = positives[0];
  const topDown = negatives[0];
  const otherPp = (waterfall.other_features_contribution ?? 0) * 100;
  // A factor from rank 4 on that no other statement names.
  const midRank = byMagnitude([...positives, ...negatives]).find((c, index) => index >= 3 && c !== topUp && c !== topDown);
  const ratio = finalPct / baselinePct;
  const ratioThreshold = above ? (ratio >= 1.5 ? 1.5 : 1.25) : (ratio <= 0.75 ? 0.75 : 0.9);
  const pool = {
    bar_meaning: truth => ({
      text: truth
        ? `The bar of ${label(topUp)} shows how much this patient's ${label(topUp)} moved the model's prediction.`
        : `The bar of ${label(topUp)} shows how much the predicted risk would change if this patient's `
          + `${label(topUp)} value were different.`,
      correctAnswer: truth ? 'true' : 'false'
    }),
    protective: truth => ({
      text: truth
        ? `${label(topDown)} lowers the model's prediction for this patient; the chart does not show whether it `
          + `protects the patient against ${disease}.`
        : `Because ${label(topDown)} has a negative contribution, it protects this patient against ${disease}.`,
      correctAnswer: truth ? 'true' : 'false'
    }),
    top_factors: () => ({
      text: `${label(topUp)} pushes the predicted risk up by more than ${label(topDown)} pushes it down.`,
      correctAnswer: pp(topUp) > -pp(topDown) ? 'true' : 'false',
      topUpwardPp: round(pp(topUp)),
      topDownwardPp: round(-pp(topDown))
    }),
    other_features: truth => {
      const actual = otherPp >= 0 ? 'up' : 'down';
      const stated = truth ? actual : (actual === 'up' ? 'down' : 'up');
      return {
        text: `Taken together, the features not shown individually ("Other features") push this patient's `
          + `predicted risk ${stated}.`,
        correctAnswer: truth ? 'true' : 'false',
        otherFeaturesPp: round(otherPp)
      };
    },
    feature_direction: truth => {
      const actual = pp(midRank) > 0 ? 'up' : 'down';
      const stated = truth ? actual : (actual === 'up' ? 'down' : 'up');
      return {
        text: `${label(midRank)} moves this patient's predicted risk ${stated}.`,
        correctAnswer: truth ? 'true' : 'false',
        contributionPp: round(pp(midRank))
      };
    },
    risk_ratio: () => ({
      text: above
        ? `The predicted risk is more than ${ratioThreshold} times the baseline.`
        : `The predicted risk is less than ${ratioThreshold} times the baseline.`,
      correctAnswer: (above ? ratio > ratioThreshold : ratio < ratioThreshold) ? 'true' : 'false',
      ratio: round(ratio)
    })
  };
  // One conceptual statement, two data statements; the case's ids decide which, and the
  // conceptual statement's wording is chosen so that every case has a true and a false statement.
  const conceptualId = coin(`${caseId}:conceptual`) ? 'bar_meaning' : 'protective';
  const dataIds = ['top_factors', 'other_features', 'feature_direction', 'risk_ratio']
    .sort((a, b) => sha256(`${caseId}:${a}`).localeCompare(sha256(`${caseId}:${b}`)))
    .slice(0, 2);
  const statements = Object.fromEntries(dataIds.map(id => [id, pool[id](coin(`${caseId}:${id}`))]));
  const answers = Object.values(statements).map(statement => statement.correctAnswer);
  const conceptualTruth = answers.every(answer => answer === 'true') ? false
    : answers.every(answer => answer === 'false') ? true
      : coin(`${caseId}:${conceptualId}`);
  statements[conceptualId] = pool[conceptualId](conceptualTruth);
  const order = Object.keys(statements)
    .sort((a, b) => sha256(`${caseId}:order:${a}`).localeCompare(sha256(`${caseId}:order:${b}`)));
  const c4 = {
    prompt: "Are the following statements true or false for this patient's prediction?",
    statements: order.map(id => ({id, ...statements[id]}))
  };
  return {c2, c3, c4};
}

function checkTarget(studyCase) {
  const waterfall = targetWaterfall(studyCase);
  const ranked = byMagnitude([...waterfall.top_positive_contributors, ...waterfall.top_negative_contributors]);
  const estimatedRanks = ranked.flatMap((c, index) => c.is_imputed === true ? [index + 1] : []);
  // Cases are selected from predefined matched pairs.
  // Report estimated factors without rejecting the selected cases.
  if (estimatedRanks.length < 1 || estimatedRanks.length > 2 || Math.min(...estimatedRanks) <= 3) {
    console.warn(`${studyCase.caseId}: estimated factors at ranks ${estimatedRanks.join(', ') || 'none'}`);
  }
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const output = process.argv[2] ?? resolve(root, CATALOG_PATH);
const source = JSON.parse(execFileSync('git', ['show', `${SOURCE_COMMIT}:${CATALOG_PATH}`],
  {cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024}));
for (const [caseId, studyCase] of Object.entries(source.cases)) {
  if (contentHash(studyCase) !== studyCase.contentHash) throw new Error(`source ${caseId}: stored hash does not verify`);
}

const cases = {};
for (const [caseId, selection] of Object.entries(SELECTION)) {
  const studyCase = structuredClone(source.cases[selection.source]);
  studyCase.caseId = caseId;
  studyCase.condition = caseId[0];
  studyCase.matchedPairId = selection.matchedPairId;
  studyCase.targetDisease = selection.targetDisease;
  studyCase.sourceCaseId = selection.source;
  if (studyCase.patientProfile?.name?.[0]) {
    studyCase.patientProfile.name[0].text = `WP6 Study Patient ${caseId}`;
    studyCase.patientProfile.name[0].family = `Patient ${caseId}`;
  }
  checkTarget(studyCase);
  const vignette = VIGNETTES[caseId];
  studyCase.patientSummary.conditionItems = vignette.conditions
    .map(([primary, secondary]) => ({primary, secondary, source: VIGNETTE_SOURCE}));
  studyCase.patientSummary.medicationItems = vignette.medications
    .map(([primary, secondary]) => ({primary, secondary, source: VIGNETTE_SOURCE}));
  studyCase.displayDiseases = [selection.targetDisease, ...DISPLAY_DISEASES.filter(d => d !== selection.targetDisease)];
  const available = new Set(studyCase.prediction.results.map(result => result.disease));
  for (const disease of studyCase.displayDiseases) {
    if (!available.has(disease)) throw new Error(`${caseId}: no prediction for display disease ${disease}`);
  }
  studyCase.assessmentConfig = {...protocolItems(studyCase), ...chartReasoningItems(studyCase)};
  studyCase.questionnaireAnswers = completeFormAnswers(studyCase);
  studyCase.contentHash = contentHash(studyCase);
  cases[caseId] = studyCase;
}

const catalog = {
  schemaVersion: source.schemaVersion,
  catalogVersion: CATALOG_VERSION,
  generatedAt: new Date().toISOString().slice(0, 10),
  integrity: {...source.integrity, caseCount: Object.keys(cases).length, sourceCommit: SOURCE_COMMIT},
  cases
};
catalog.contentHash = contentHash(catalog);
writeFileSync(output, JSON.stringify(catalog, null, 2) + '\n');

for (const [caseId, studyCase] of Object.entries(cases)) {
  const a = studyCase.assessmentConfig;
  const w = targetWaterfall(studyCase);
  console.log(`${caseId} (${studyCase.sourceCaseId}) ${studyCase.targetDisease.padEnd(23)} `
    + `${(w.final_prediction * 100).toFixed(1)}% vs ${(w.baseline_value * 100).toFixed(1)}%  `
    + `${a.p1 ? `P1=${a.p1.correctAnswer}` : `P2=${a.p2.correctAnswer}`} P4=${a.p4.correctAnswer} P5=${a.p5.feature}`);
  console.log(`   C2=${a.c2.correctAnswer} C3=${a.c3.correctAnswer}  form answers: `
    + `${Object.keys(studyCase.questionnaireAnswers).length}`);
  a.c4.statements.forEach(s => console.log(`   [${s.correctAnswer}] ${s.id}: ${s.text}`));
}
