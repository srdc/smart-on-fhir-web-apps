import catalog from '../../../assets/study/study_cases.json';
import {StudyAssessmentComponent} from './study-assessment.component';
import {assignedCasePosition} from '../study-section.config';
import {StudyParticipantProgress} from '../models/study-case-progress';

describe('StudyAssessmentComponent protocol questions', () => {
  function createComponent(): StudyAssessmentComponent {
    return new StudyAssessmentComponent(
      {} as any, {} as any, {isLogoutFlushInProgress: () => false} as any, {} as any, {} as any
    );
  }

  /** The catalog under test must carry the chart-reasoning items (ids c2-c4). */
  function withExplainabilityItems(frozenCase: any): any {
    return frozenCase;
  }

  function configured(caseId: string, includeP3: boolean): StudyAssessmentComponent {
    const component = createComponent();
    (component as any).configureQuestions(withExplainabilityItems((catalog.cases as Record<string, any>)[caseId]), includeP3);
    return component;
  }

  function participant(order: {A: string[]; B: string[]}): StudyParticipantProgress {
    return {
      participantId: 'test', currentStage: 'A', assignedCaseOrder: order, currentCaseId: order.A[0],
      completedCaseIds: [], postACompleted: false, postBCompleted: false,
      comparisonCompleted: false, backgroundCompleted: true, postBlockAnswers: {},
      startedAt: null, completedAt: null
    };
  }

  it('asks P1 above the baseline and P2 below, with rank-specific keys and canonical options', () => {
    Object.values(catalog.cases).forEach(frozenCase => {
      const assessment = frozenCase.assessmentConfig as Record<string, any>;
      const asked = frozenCase.assessmentConfig.p4.correctAnswer === 'above' ? 'p1' : 'p2';
      expect(assessment[asked === 'p1' ? 'p2' : 'p1']).toBeUndefined();
      ([asked] as const).forEach(questionId => {
        const config = assessment[questionId];
        expect(config.excludedFeatures.length).toBe(config.answerRank - 1);
        expect(config.prompt).toContain('Apart from ');
        expect(config.prompt).toContain(questionId === 'p1' ? 'increasing the predicted risk' : 'decreasing the predicted risk');
        expect(config.options).toContain(config.correctAnswer);
        expect(config.options).toContain('Cannot tell from this chart');
        config.excludedFeatures.forEach((feature: string) => expect(config.options).not.toContain(feature));
        expect(new Set(config.options).size).toBe(config.options.length);
        config.options.filter((option: string) => option !== 'Cannot tell from this chart').forEach((option: string) => {
          expect((config.optionLabels as Record<string, string> | undefined)?.[option]).toBeTruthy();
        });
        const target = frozenCase.prediction.results.find(result => result.disease === frozenCase.targetDisease)!;
        const contributors = [
          ...target.plots.waterfall.waterfall_data.top_positive_contributors,
          ...target.plots.waterfall.waterfall_data.top_negative_contributors
        ];
        config.options.filter((option: string) => option !== 'Cannot tell from this chart').forEach((option: string) => {
          const contributor = contributors.find(item => item.feature_name === option)!;
          expect((config.optionLabels as Record<string, string> | undefined)?.[option])
            .toBe(contributor.display_name);
        });
      });
    });
  });

  it('keys the chart-reasoning items as the catalog script computes them', () => {
    const expected: Record<string, [string, string]> = {
      A1: ['no', 'yes'], A2: ['yes', 'no'], B1: ['no', 'yes'], B2: ['yes', 'no']
    };
    Object.entries(expected).forEach(([caseId, [c2, c3]]) => {
      const config = (catalog.cases as Record<string, any>)[caseId].assessmentConfig;
      expect(config.c1).withContext(caseId).toBeUndefined();
      expect(config.c2.correctAnswer).withContext(caseId).toBe(c2);
      expect(config.c3.correctAnswer).withContext(caseId).toBe(c3);
      const ids: string[] = config.c4.statements.map((statement: any) => statement.id);
      expect(new Set(ids).size).withContext(caseId).toBe(3);
      expect(ids.filter(id => ['protective', 'bar_meaning'].includes(id)).length).withContext(caseId).toBe(1);
      const answers: string[] = config.c4.statements.map((statement: any) => statement.correctAnswer);
      expect(answers).withContext(`${caseId} has a true and a false statement`).toContain('true');
      expect(answers).withContext(`${caseId} has a true and a false statement`).toContain('false');
    });
  });

  it('preserves the canonical P1/P2 answer keys: P1 above the baseline, P2 below', () => {
    const expected = {
      A1: {p1: 'Overall health rating_num'},
      A2: {p2: 'Red blood cell distribution width 0.0'},
      B1: {p1: 'Diastolic blood pressure_average'},
      B2: {p2: 'HDL cholesterol 0.0'}
    } as const;

    Object.entries(expected).forEach(([caseId, keys]) => {
      const config = (catalog.cases as Record<string, any>)[caseId].assessmentConfig;
      (['p1', 'p2'] as const).forEach(id => {
        expect(config[id]?.correctAnswer).withContext(`${caseId} ${id}`).toBe((keys as Record<string, string>)[id]);
      });
    });
  });

  it('numbers the visible questions in order, without gaps for questions not asked', () => {
    expect(configured('A2', false).questions.map(question => question.id))
      .toEqual(['p2', 'p4', 'p5', 'c2', 'c3', 'c4']);
    const component = configured('B1', false);

    expect(component.questions.map(question => component.questionLabel(question.id)))
      .toEqual(['1.', '2.', '3.', '4.', '5.', '6.']);
  });

  it('shows P3 only at assigned position one for both XY and YX orders', () => {
    const assignments = [
      {A: ['A1', 'A2'], B: ['B1', 'B2']},
      {A: ['B1', 'B2'], B: ['A1', 'A2']}
    ];
    assignments.forEach(order => {
      const current = participant(order);
      (['A', 'B'] as const).forEach(block => {
        order[block].forEach((caseId, index) => {
          const component = configured(caseId, assignedCasePosition(current, block, caseId).number === 1);
          expect(component.questions.some(question => question.id === 'p3'))
            .withContext(`${caseId} in block ${block}`).toBe(index === 0);
        });
      });
    });
  });

  it('omits P3 from a non-first submission instead of requiring or fabricating it', () => {
    const component = configured('A2', false);
    component.answers = {
      p1: 'a', p2: 'b', p3: null, p4: 'above', p5: 'no',
      c2: 'yes', c3: 'no', c4: {bar_meaning: 'true', other_features: 'true', top_factors: 'true'}, s1: 5
    };

    const answers = (component as any).toStudyAssessmentAnswers();
    expect(answers.p3).toBeUndefined();
    expect(component.questions.some(question => question.id === 'p3')).toBeFalse();
  });

  it('converts the confidence radio value to the strict numeric API type', () => {
    const component = createComponent();
    component.answerChanged('s1', '6');

    expect(component.answers.s1).toBe(6);
    expect((component as any).toStudyAssessmentAnswers().s1).toBe(6);
  });

  it('rejects a case whose catalog lacks the chart-reasoning configuration', () => {
    const component = createComponent();
    const frozenCase = withExplainabilityItems((catalog.cases as Record<string, any>)['A2']);
    const {c2: _c2, ...withoutC2} = frozenCase.assessmentConfig;
    (component as any).configureQuestions({...frozenCase, assessmentConfig: withoutC2}, false);

    expect(component.error).toContain('assessment configuration');
  });

  function statementIds(component: StudyAssessmentComponent): string[] {
    return component.questions.find(question => question.id === 'c4')!.statements!.map(statement => statement.id);
  }

  it('requires every C4 statement to be marked true or false', () => {
    const component = configured('A2', false);
    const [first, second, third] = statementIds(component);

    component.statementChanged(first, 'false');
    component.statementChanged(second, 'true');
    expect((component as any).isAnswerValid('c4')).toBeFalse();

    component.statementChanged(third, 'false');
    expect((component as any).isAnswerValid('c4')).toBeTrue();
    expect((component as any).toStudyAssessmentAnswers().c4)
      .toEqual({[first]: 'false', [second]: 'true', [third]: 'false'});
  });

  it('asks the configured same-side question with yes/no options', () => {
    const component = configured('A1', false);
    const question = component.questions.find(item => item.id === 'c2')!;

    expect(question.prompt).toContain('Without the contributions of');
    expect(question.options!.map(option => option.value)).toEqual(['yes', 'no', 'cannot_tell']);
    expect(component.questionLabel('c2')).toBe(`${component.questions.indexOf(question) + 1}.`);
  });

  it('records first-answer and last-change times per item, relative to the form becoming ready', () => {
    const component = configured('A2', false);
    let clock = 1000;
    spyOn(component as any, 'now').and.callFake(() => clock);
    (component as any).formReadyAt = 1000;

    clock = 1500;
    component.answerChanged('p1', 'a');
    clock = 4000;
    component.answerChanged('p1', 'b');
    clock = 4200;
    component.statementChanged(statementIds(component)[0], 'true');

    expect(component.itemTimings['p1']).toEqual({firstAnsweredMs: 500, lastChangedMs: 3000, changes: 2});
    expect(component.itemTimings['c4']).toEqual({firstAnsweredMs: 3200, lastChangedMs: 3200, changes: 1});
    expect((component as any).toDraftAssessmentAnswers().itemTimings).toEqual(component.itemTimings);
  });

  it('restores drafts of the new item types and drops values that are no longer offered', () => {
    const component = configured('A2', false);
    const [first, second] = statementIds(component);
    const restored = (component as any).answersFromProgress({
      c1: ['legacy'], c2: 'yes', c3: 'maybe',
      c4: {[first]: 'true', unknown: 'false', [second]: 'yes'}
    });

    expect(restored.c1).toBeUndefined();
    expect(restored.c2).toBe('yes');
    expect(restored.c3).toBeNull();
    expect(restored.c4).toEqual({[first]: 'true'});
  });
});
