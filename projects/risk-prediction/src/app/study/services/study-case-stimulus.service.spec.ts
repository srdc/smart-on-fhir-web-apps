import {HttpClient} from '@angular/common/http';
import {firstValueFrom, of} from 'rxjs';
import catalog from '../../../assets/study/study_cases.json';
import {FrozenStudyCase, FrozenStudyCaseCatalog} from '../models/frozen-study-case';
import {StudyCaseStimulusService} from './study-case-stimulus.service';

describe('StudyCaseStimulusService WP6 frozen catalog', () => {
  const caseIds = ['A1', 'A2', 'B1', 'B2'];
  let service: StudyCaseStimulusService;

  beforeEach(() => {
    const http = jasmine.createSpyObj<HttpClient>('HttpClient', ['get']);
    http.get.and.returnValue(of(catalog as FrozenStudyCaseCatalog));
    service = new StudyCaseStimulusService(http);
  });

  it('loads every WP6 case through the production schema and SHA-256 validation path', async () => {
    const stimuli = await Promise.all(caseIds.map(caseId => firstValueFrom(service.getCase(caseId))));

    expect(stimuli.map(stimulus => stimulus.case.caseId)).toEqual(caseIds);
    expect(stimuli.every(stimulus => stimulus.case.studyOnly)).toBeTrue();
    expect(stimuli.every(stimulus => stimulus.case.explanationAssets
      && Object.keys(stimulus.case.explanationAssets).length === 0)).toBeTrue();
    stimuli.forEach(({case: studyCase}) => {
      expect(studyCase.prediction.results.length).toBeGreaterThan(1);
      expect(studyCase.prediction.results.map(result => result.disease))
        .toEqual(studyCase.predictionSnapshot.expectedDiseases);
      expect(studyCase.prediction.results.some(result => result.disease === studyCase.targetDisease)).toBeTrue();
    });
  });

  it('loads patient snapshots and the source-backed form prefill values', async () => {
    const stimuli = await Promise.all(caseIds.map(caseId => firstValueFrom(service.getCase(caseId))));

    stimuli.forEach(({case: studyCase}) => {
      expect(studyCase.patientProfile.resourceType).toBe('Patient');
      expect(studyCase.patientProfile.id).toBe(studyCase.prediction.patient_id);
      expect(studyCase.patientSummary.historyEvents).toEqual([]);
      expect(studyCase.patientSummary.vitalItems.length).toBeGreaterThan(0);
      expect(studyCase.patientSummary.labItems.length).toBeGreaterThan(0);
      // Vignette history that no risk model uses.
      expect(studyCase.patientSummary.conditionItems.length).toBeGreaterThan(0);
      expect(studyCase.patientSummary.medicationItems.length).toBeGreaterThan(0);
      expect(studyCase.patientSummary.conditionItems.map(item => item.primary))
        .not.toContain(studyCase.targetDisease);
      expect(Object.keys(studyCase.questionnaireAnswers).length).toBeGreaterThan(0);
      expect(Number.isInteger(Number(studyCase.questionnaireAnswers['21003']))).toBeTrue();
    });
  });

  it('preserves rank-derived assessment answers and raw-SHAP waterfall reconstruction', async () => {
    const stimuli = await Promise.all(caseIds.map(caseId => firstValueFrom(service.getCase(caseId))));

    stimuli.forEach(({case: studyCase}) => {
      const result = studyCase.prediction.results.find(item => item.disease === studyCase.targetDisease)!;
      const waterfall = result.plots['waterfall'].waterfall_data;
      const positive = waterfall.top_positive_contributors.map(item => item.feature_name);
      const negative = waterfall.top_negative_contributors.map(item => item.feature_name);
      const config = studyCase.assessmentConfig;
      // The first measured upward factor ranked below the second (the P1 rank; fallback: any other measured one).
      const p1Index = (config.p1?.answerRank ?? 2) - 1;
      const expectedP5 = (waterfall.top_positive_contributors
        .find((item, index) => index > p1Index && item.is_imputed !== true)
        ?? waterfall.top_positive_contributors.find((item, index) => index !== p1Index && item.is_imputed !== true))
        ?.feature_name;
      const rawScore = result.prediction.raw_score!;
      const rawMargin = Math.log(rawScore / (1 - rawScore));
      const rawShapSum = (result.local_shap_table as Array<{shap_value: number}>)
        .reduce((sum: number, item: {shap_value: number}) => sum + item.shap_value, 0);

      // P1 (upward) above the baseline, P2 (downward) below; never both
      if (waterfall.final_prediction > waterfall.baseline_value) {
        expect(config.p1!.feature).toBe(positive[(config.p1!.answerRank ?? 1) - 1]);
        expect(config.p2).toBeUndefined();
      } else {
        expect(config.p2!.feature).toBe(negative[(config.p2!.answerRank ?? 1) - 1]);
        expect(config.p1).toBeUndefined();
      }
      expect(config.p5.feature).toBe(expectedP5);
      expect((config as any).p6).toBeUndefined();
      expect(waterfall.raw_expected_value_log_odds! + rawShapSum)
        .toBeCloseTo(rawMargin, 10);
    });
  });

  it('embeds clinician-facing labels while retaining canonical assessment values', async () => {
    const a1 = (await firstValueFrom(service.getCase('A1'))).case;
    const target = (studyCase: FrozenStudyCase) => studyCase.prediction.results
      .find(result => result.disease === studyCase.targetDisease)!;
    const a1Features = target(a1).plots['waterfall'].waterfall_data.top_positive_contributors;

    expect(a1Features.find(item => item.feature_name === 'Overall health rating_num')?.display_name)
      .toBe('Overall health rating');
    expect(a1.assessmentConfig.p1!.correctAnswer).toBe('Overall health rating_num');
    expect(a1.assessmentConfig.p1!.optionLabels?.['Overall health rating_num']).toBe('Overall health rating');
  });

  it('carries chart-reasoning answer keys (ids c2-c4) that follow from the target waterfall', async () => {
    const stimuli = await Promise.all(caseIds.map(caseId => firstValueFrom(service.getCase(caseId))));

    stimuli.forEach(({case: studyCase}) => {
      const waterfall = studyCase.prediction.results
        .find(item => item.disease === studyCase.targetDisease)!.plots['waterfall'].waterfall_data;
      const {c2, c3, c4} = studyCase.assessmentConfig;
      const above = waterfall.final_prediction > waterfall.baseline_value;
      const leading = (above ? waterfall.top_positive_contributors : waterfall.top_negative_contributors).slice(0, 2);

      expect((studyCase.assessmentConfig as any).c1).toBeUndefined();
      expect(c2.leadingFeatures).toEqual(leading.map(item => item.feature_name));
      expect(['yes', 'no']).toContain(c2.correctAnswer);
      expect(['yes', 'no']).toContain(c3.correctAnswer);
      expect(c4.statements.length).toBe(3);
      expect(c4.statements.filter(statement => ['protective', 'bar_meaning'].includes(statement.id)).length).toBe(1);
    });
  });

  // The design rule was one or two estimated values per target chart, none among the three largest factors.
  // The matched pairs of wp6-study-cases-v7 break it in A1 (rank 2, which is also A1's P1 answer) and B1
  // (three estimated values); accepted for now (11 Dec 2026), to be revisited with the team. The ranks are
  // pinned so that any other change to the estimated values is noticed.
  it('shows the estimated-value positions accepted for the current matched pairs', async () => {
    const accepted: Record<string, number[]> = {A1: [2, 7, 9], B1: [6, 8, 10], A2: [10], B2: [10]};
    const stimuli = await Promise.all(caseIds.map(caseId => firstValueFrom(service.getCase(caseId))));

    stimuli.forEach(({case: studyCase}) => {
      const waterfall = studyCase.prediction.results
        .find(item => item.disease === studyCase.targetDisease)!.plots['waterfall'].waterfall_data;
      const ranked = [...waterfall.top_positive_contributors, ...waterfall.top_negative_contributors]
        .sort((a, b) => Math.abs(b.display_contribution ?? 0) - Math.abs(a.display_contribution ?? 0));
      const ranks = ranked.flatMap((item, index) => item.is_imputed ? [index + 1] : []);
      expect(ranks).withContext(studyCase.caseId).toEqual(accepted[studyCase.caseId]);
    });
  });

  it('shows one case above and one below the baseline in each patient set, with the target listed first', async () => {
    const stimuli = await Promise.all(caseIds.map(caseId => firstValueFrom(service.getCase(caseId))));
    const side = (studyCase: FrozenStudyCase) => {
      const waterfall = studyCase.prediction.results
        .find(item => item.disease === studyCase.targetDisease)!.plots['waterfall'].waterfall_data;
      return waterfall.final_prediction > waterfall.baseline_value ? 'above' : 'below';
    };
    const byId = Object.fromEntries(stimuli.map(({case: studyCase}) => [studyCase.caseId, studyCase]));

    expect([side(byId['A1']), side(byId['A2'])]).toEqual(['above', 'below']);
    expect([side(byId['B1']), side(byId['B2'])]).toEqual(['above', 'below']);
    stimuli.forEach(({case: studyCase}) => expect(studyCase.displayDiseases[0]).toBe(studyCase.targetDisease));
  });

  it('requires display diseases that start with the target disease and all have predictions', () => {
    const studyCase = structuredClone(catalog.cases.A1) as any;
    const valid = (value: any): boolean => (service as any).validDisplayDiseases(value);

    expect(valid(studyCase)).toBeTrue();
    expect(valid({...studyCase, displayDiseases: [...studyCase.displayDiseases].reverse()})).toBeFalse();
    expect(valid({...studyCase, displayDiseases: [studyCase.targetDisease, 'Not a disease']})).toBeFalse();
    expect(valid({...studyCase, displayDiseases: []})).toBeFalse();
    expect(valid({...studyCase, displayDiseases: undefined})).toBeFalse();
  });
});
