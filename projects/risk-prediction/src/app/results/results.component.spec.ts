import { ResultsComponent, waterfallChartHeight, wrapAxisLabel } from './results.component';
import catalog from '../../assets/study/study_cases.json';

describe('ResultsComponent', () => {
  function createComponent(): ResultsComponent {
    return new ResultsComponent(
      jasmine.createSpyObj('Router', ['navigate']), {} as any, {} as any, {} as any, {menuItems: []} as any
    );
  }

  it('should create', () => {
    const component = createComponent();
    expect(component).toBeTruthy();
  });

  function studyComponent(caseId: keyof typeof catalog.cases, condition: 'A' | 'B' = 'A'): ResultsComponent {
    const component = createComponent();
    component.frozenStudyCase = catalog.cases[caseId] as any;
    component.studyConditionOverride = condition;
    component.ngOnInit();
    return component;
  }

  it("shows only the case's display diseases, the target first", () => {
    Object.entries(catalog.cases).forEach(([caseId, frozenCase]) => {
      const component = studyComponent(caseId as keyof typeof catalog.cases);
      const shown = component.diseases.map(disease => disease.disease);

      expect(shown[0]).withContext(caseId).toBe(frozenCase.targetDisease);
      expect([...shown].sort()).withContext(caseId).toEqual([...frozenCase.displayDiseases].sort());
      expect(component.chartData?.labels).withContext(caseId).toEqual(shown);
      expect(shown.slice(1).map(name => component.diseases.find(d => d.disease === name)!.riskScore))
        .withContext(`${caseId} others by risk`)
        .toEqual(shown.slice(1).map(name => component.diseases.find(d => d.disease === name)!.riskScore).sort((a, b) => b - a));
    });
  });

  it('lists only measured values in the study panel and marks estimated values * in the chart', () => {
    const component = studyComponent('A1');
    const target = component.diseases[0];
    const estimated = target.shapFeatures.filter(feature => feature.is_imputed === true).map(feature => feature.name);
    const labels = component.waterfallChartData[target.disease].labels as string[];

    expect(estimated.length).toBeGreaterThan(0);
    expect(component.hasEstimatedFeatures(target)).toBeTrue();
    expect(component.measuredFeatures(target).every(feature => feature.is_imputed !== true)).toBeTrue();
    expect(component.measuredFeatures(target).length).toBe(target.shapFeatures.length - estimated.length);
    estimated.forEach(name => expect(labels).toContain(`${name} *`));
    expect(labels.filter(label => label.endsWith(' *')).length).toBe(estimated.length);
  });

  it('enables chatbots for normal Risk Prediction and Study Block B, but not Block A', () => {
    const component = createComponent();

    expect(component.chatbotsEnabled).toBeTrue();

    component.studyConditionOverride = 'A';
    expect(component.chatbotsEnabled).toBeFalse();

    component.studyConditionOverride = 'B';
    expect(component.chatbotsEnabled).toBeTrue();
  });

  it('feeds the shown frozen WP6 predictions to the radar chart and disease cards', () => {
    const component = createComponent();
    component.frozenStudyCase = catalog.cases.A1 as any;

    component.ngOnInit();

    expect(component.diseases.length).toBe(catalog.cases.A1.displayDiseases.length);
    expect(component.chartData?.labels).toEqual(component.diseases.map(disease => disease.disease));
    expect(component.waterfallChartData['Hypertension']).toBeTruthy();
    expect(component.waterfallChartData['Stroke Cerebrovascular']).toBeUndefined();
    expect(component.diseases[0].disease).toBe(catalog.cases.A1.targetDisease);
  });

  it('formats clinical values for display without changing the source value', () => {
    const component = createComponent();
    const feature = catalog.cases.A1.prediction.results
      .find(result => result.disease === catalog.cases.A1.targetDisease)!
      .plots['waterfall'].waterfall_data.top_negative_contributors
      .find(contributor => contributor.display_name === 'Body fat-free mass')!;
    const raw = feature.feature_value;

    expect(component.formatWaterfallFeatureValue({...feature, name: feature.display_name, value: feature.shap_value})).toBe('51.6');
    expect(feature.feature_value).toBe(raw);
    expect(component.formatPercent(0.0671914959708525)).toBe('6.72%');
  });

  it('uses probability fractions for every WP6 target waterfall coordinate', () => {
    Object.entries(catalog.cases).forEach(([caseId, frozenCase]) => {
      const component = createComponent();
      component.frozenStudyCase = frozenCase as any;
      component.ngOnInit();

      const targetResult = frozenCase.prediction.results
        .find(result => result.disease === frozenCase.targetDisease)!;
      const sourceWaterfall = targetResult.plots.waterfall.waterfall_data;
      const dataset = component.waterfallChartData[frozenCase.targetDisease].datasets[0] as any;
      const coordinates = dataset.data as Array<[number, number]>;
      const finalCoordinate = coordinates[coordinates.length - 1][1];

      expect(dataset.baselineValue).withContext(`${caseId} baseline`).toBeCloseTo(sourceWaterfall.baseline_value, 12);
      expect(finalCoordinate).withContext(`${caseId} final raw prediction`).toBeCloseTo(sourceWaterfall.final_prediction, 12);
      expect(Math.max(...coordinates.flat())).withContext(`${caseId} coordinates remain probabilities`).toBeLessThan(1);

      const sourceFeatures = [
        ...sourceWaterfall.top_positive_contributors,
        ...sourceWaterfall.top_negative_contributors
      ];
      sourceFeatures.forEach(feature => {
        const index = dataset.features.findIndex((entry: any) => entry?.display_name === feature.display_name);
        expect(dataset.contributions[index]).withContext(`${caseId} ${feature.display_name}`).toBeCloseTo(
          feature.display_contribution / 100,
          12
        );
      });
    });
  });

  it('shows A1 waterfall normalized risk contribution without raw SHAP or feature value', () => {
    const component = createComponent();
    component.frozenStudyCase = catalog.cases.A1 as any;
    component.ngOnInit();

    const chart = component.waterfallChartData['Osteoporosis'];
    const dataset = chart.datasets[0] as any;
    const index = (chart.labels as string[]).indexOf('Body fat-free mass');
    const tooltip = (component.waterfallChartOptions as any).plugins.tooltip.callbacks;
    const lines = tooltip.label({dataset, dataIndex: index});

    expect(dataset.baselineValue).toBeCloseTo(0.03639210547696329, 12);
    expect(dataset.contributions[index]).toBeCloseTo(-0.006070744741734844, 12);
    expect(dataset.data[dataset.data.length - 1][1]).toBeCloseTo(0.0693720689361974, 12);
    expect(lines).toEqual(['Risk contribution: -0.607 percentage points']);
    expect(lines.join(' ')).not.toContain('Feature value:');
    expect(lines.join(' ')).not.toContain('SHAP value:');
  });

  it('wraps long axis labels at word boundaries', () => {
    expect(wrapAxisLabel('Diastolic blood pressure (average of automated and manual)'))
      .toEqual(['Diastolic blood pressure (average of', 'automated and manual)']);
    expect(wrapAxisLabel('Age')).toEqual(['Age']);
    expect(wrapAxisLabel('Supercalifragilisticexpialidocious-long-name x'))
      .toEqual(['Supercalifragilisticexpialidocious-long-name', 'x']);
  });

  it('makes waterfall rows tall enough for their wrapped labels', () => {
    const short = waterfallChartHeight(['Age', 'BMI']);
    const long = waterfallChartHeight(['Age', 'Diastolic blood pressure (average of automated and manual)']);
    expect(short).toBe(2 * 30 + 130);
    // every row as tall as the tallest label (Chart.js rows have one height)
    expect(long).toBe(2 * (2 * 15 + 12) + 130);
  });
});
