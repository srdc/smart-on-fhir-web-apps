import {AfterViewInit, Component, Input, OnDestroy, OnInit, QueryList, ViewChildren} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import { Router } from '@angular/router';
import {Chart, ChartData, ChartOptions, LegendItem, Scale} from "chart.js";
import {CdsHooksService} from "cds-hooks";
import {SmartOnFhirService} from "ng-smart-on-fhir";
import {MenuService} from "../menu.service";
import {
  beeswarmAssetUrl,
  BeeswarmData,
  Contributor,
  LocalPlotResponse
} from "./llm-models";
import {ChatbotComponent} from "../chatbot/chatbot.component";
import {environment} from "../../environments/environment";
import annotationPlugin from 'chartjs-plugin-annotation';
import {FrozenStudyCase} from '../study/models/frozen-study-case';

const waterfallDirectionPlugin = {
  id: 'waterfallDirectionPlugin',

  afterDatasetsDraw(chart: any) {
    const dataset = chart.data.datasets[0] as any;

    if (!dataset?.pointTypes) {
      return;
    }

    const meta = chart.getDatasetMeta(0);
    const ctx = chart.ctx;

    if (!meta?.data) {
      return;
    }

    ctx.save();

    meta.data.forEach((bar: any, index: number) => {
      const raw = dataset.data[index];

      if (!Array.isArray(raw) || raw.length !== 2) {
        return;
      }

      const [start, end] = raw;

      if (start === end) {
        return;
      }

      const direction = end > start ? '→' : '←';

      const props = bar.getProps(
        ['x', 'base', 'y'],
        true
      );

      const left = Math.min(props.x, props.base);
      const right = Math.max(props.x, props.base);
      const width = right - left;

      /*
       * Ok mümkünse barın içinde ortada.
       * Bar çok küçükse yine de oku göster:
       * barın hemen yanına koy.
       */
      let arrowX: number;

      if (width >= 24) {
        arrowX = left + width / 2;
      } else {
        arrowX = end > start
          ? right + 8
          : left - 8;
      }

      ctx.font = '700 18px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      /*
       * Büyük barlarda beyaz ok.
       * Küçük barlarda dışarı çıktığı için koyu gri.
       */
      ctx.fillStyle =
        width >= 24
          ? 'rgba(255, 255, 255, 0.95)'
          : '#495057';

      ctx.fillText(
        direction,
        arrowX,
        props.y
      );
    });

    ctx.restore();
  }
};
Chart.register(
  annotationPlugin,
  waterfallDirectionPlugin 
);

type ShapFeature = {
  name: string;
  value: number;
  displayContribution?: number;
} & Partial<Contributor>;

interface DiseaseRisk {
  diseaseId: string;
  disease: string;
  riskScore: number;
  shapFeatures: ShapFeature[];
  baselineValue: number;
  finalPrediction: number;
  otherFeaturesContribution: number;
  numOtherFeatures: number;
  expanded: boolean;
}

interface SummaryItem {
  primary: string;
  secondary?: string;
  date?: string;
  source?: string;
  linkLabel?: string;  // "Show SHAP Details"
  linkHref?: string;   // Will use this to store disease index for lookup
  diseaseIndex?: number; // Store index to find disease
}

type StudyCondition = 'A' | 'B';

/** Splits an axis label into lines of at most maxChars at word boundaries (a longer word gets its own line) */
export function wrapAxisLabel(label: string, maxChars = 36): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of label.split(/\s+/).filter(Boolean)) {
    if (line && (line + ' ' + word).length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = line ? line + ' ' + word : word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [label];
}

/**
 * Height of a waterfall chart: Chart.js gives every row the same height, so every row gets the height of the
 * tallest wrapped label; plus the space above the bars (baseline and prediction labels), the x axis and the
 * legend. The height doesn't depend on the width, so wrapped labels can't overlap on narrow screens.
 */
export function waterfallChartHeight(labels: unknown[] | undefined): number {
  const rows = labels ?? [];
  const maxLines = Math.max(1, ...rows.map(label => wrapAxisLabel(String(label)).length));
  return rows.length * Math.max(30, maxLines * 15 + 12) + 130;
}

function formatDisplayPercent(value: number): string {
  const percent = value * 100;
  const maximumFractionDigits = Math.abs(percent) >= 10 ? 1 : Math.abs(percent) >= 1 ? 2 : 3;
  return new Intl.NumberFormat('en-GB', {maximumFractionDigits}).format(percent) + '%';
}

function formatSignedPercentagePoints(probabilityContribution: number): string {
  const percentagePoints = probabilityContribution * 100;
  const maximumFractionDigits = Math.abs(percentagePoints) >= 10 ? 1 : 3;
  const magnitude = new Intl.NumberFormat('en-GB', {maximumFractionDigits}).format(Math.abs(percentagePoints));
  return `${percentagePoints >= 0 ? '+' : '-'}${magnitude} percentage points`;
}

function formatClinicalDisplayValue(value: string | number | boolean, unit = '', featureName = ''): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value !== 'number') return String(value);

  const feature = featureName.toLowerCase();
  const normalizedUnit = unit.toLowerCase();
  const maximumFractionDigits = feature.includes('age') || feature.includes('blood pressure') || normalizedUnit === 'mmhg'
    ? 0
    : feature.includes('hba1c')
      ? 1
      : feature.includes('creatinine') || normalizedUnit === 'µmol/l' || normalizedUnit === 'umol/l'
        ? 2
        : normalizedUnit === 'mg/l' || Math.abs(value) < 10
          ? 2
          : Math.abs(value) >= 100 ? 0 : 1;
  return new Intl.NumberFormat('en-GB', {maximumFractionDigits}).format(value);
}

interface QuestionnaireResultContext {
  questionnaireId?: string;
  qrId?: string;
  studyMode: boolean;
  studyCondition: StudyCondition;
}

// Waterfall bars (and their legend): features that increase the predicted risk in red-orange, those that decrease it in
// blue, as in SHAP's own plots. The chart description sent to the LLM (chatbot.component.ts) names these colors.
export const WATERFALL_INCREASE_COLOR = '#e34a33';
export const WATERFALL_DECREASE_COLOR = '#0d6efd';

@Component({
  selector: 'app-results',
  templateUrl: './results.component.html',
  styleUrls: ['./results.component.scss']
})
export class ResultsComponent implements OnInit, OnDestroy, AfterViewInit {
  /** Explanation boxes (beeswarm and waterfall of every disease); their explanations are requested one disease at a time */
  @ViewChildren(ChatbotComponent) chatbots!: QueryList<ChatbotComponent>;
  /** diseases the user expanded, explained before the others */
  private explanationPriority: string[] = [];
  private explanationQueueRunning = false;
  private destroyed = false;


  @Input() showBackControls: boolean = true;
  @Input() studyConditionOverride: StudyCondition | null = null;
  @Input() frozenStudyCase: FrozenStudyCase | null = null;

  diseases: DiseaseRisk[] = [];
  /** diseases shown in the radar chart, the predictions list, the details and the menu (all, or only the non-low ones) */
  visibleDiseases: DiseaseRisk[] = [];
  /** Hide the diseases with a risk of at most LOW_RISK_THRESHOLD */
  hideLowRisks = false;
  static readonly LOW_RISK_THRESHOLD = 0.01;
  overallRiskScore: number = 0;
  loading: boolean = true;
  error: string | null = null;

  // Summary panel items
  highRiskItems: SummaryItem[] = [];
  moderateRiskItems: SummaryItem[] = [];
  lowRiskItems: SummaryItem[] = [];

  // Track which disease SHAP is showing
  selectedDiseaseForShap: DiseaseRisk | null = null;
  allItems: SummaryItem[] = [];
  chartData: ChartData|undefined;
  chartOptions: ChartOptions | undefined = {
    // fills its box (.risk-chart-radar), whose height follows the screen
    maintainAspectRatio: false,
    plugins: {
      tooltip: {
        backgroundColor: 'rgba(144, 144, 255, 0.5)',
      },
      legend: {
        position: 'bottom'
      }
    }
  };
  /** Chart of the disease risks shown, the user switches between them */
  riskChartType: 'radar' | 'bar' = 'radar';
  /** The app's page in the dashboard: how well the models predict */
  readonly dashboardDetailsUrl = environment.riskPrediction.dashboardDetailsUrl;
  /** Colour of each disease (by diseaseId) in the bar chart and the disease details: a tone of the primary colour by its rank */
  diseaseColors: {[diseaseId: string]: string} = {};
  /** Same data as the radar chart, one horizontal bar per disease, from high risk to low */
  barChartData: ChartData<'bar'> | undefined;
  barChartOptions: ChartOptions<'bar'> = {
    // fills its box, whose height follows the number of bars (barChartHeight)
    maintainAspectRatio: false,
    indexAxis: 'y',
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: { label: ctx => `${(ctx.raw as number).toFixed(1)}%` }
      }
    },
    scales: {
      x: { beginAtZero: true, title: { display: true, text: 'Disease Risk (%)' } },
      y: { ticks: { autoSkip: false } }
    }
  };
  /** Same bar thickness on every screen: a fixed height per bar, plus the x axis and its title */
  get barChartHeight(): number {
    return Math.max(this.visibleDiseases.length, 4) * 28 + 70;
  }
  waterfallChartData: {[diseaseId: string]: ChartData} = {}
  /** Height of the disease's waterfall chart, from its rows (see waterfallChartHeight) */
  waterfallHeight(diseaseId: string): number {
    return waterfallChartHeight(this.waterfallChartData[diseaseId]?.labels);
  }
  private _studyWaterfallChartOptions?: ChartOptions;

  get studyWaterfallChartOptions(): ChartOptions {
    return this._studyWaterfallChartOptions ??= {
      ...this.waterfallChartOptions,
      plugins: {
        ...this.waterfallChartOptions.plugins,
        tooltip: {
          ...this.waterfallChartOptions.plugins?.tooltip,
          enabled: false,
          external: ({chart, tooltip}) => {
            const panel = chart.canvas
              .closest('.waterfall-chart')
              ?.parentElement
              ?.querySelector('.study-waterfall-hover');

            if (!(panel instanceof HTMLElement)) return;

            if (!tooltip.opacity || !tooltip.dataPoints?.length) {
              panel.textContent = '';
              return;
            }

            const title = tooltip.title ?? [];
            const details = (tooltip.body ?? []).flatMap(item => item.lines);

            panel.textContent = [...title, ...details].join('\n');
          }
        }
      }
    };
  }

  waterfallChartOptions: ChartOptions = {
    // fills its box, whose height follows the rows (waterfallHeight)
    maintainAspectRatio: false,
    indexAxis: 'y',
  
    layout: {
      padding: {
        top: 32
      }
    },  

    plugins: {
      tooltip: {
        callbacks: {
          title: (contexts: any[]) => {
            return contexts[0]?.label ?? '';
          },
      
          label: (context: any) => {
            const dataset = context.dataset as any;
            const contribution = dataset.contributions?.[context.dataIndex] ?? 0;
            const type = dataset.pointTypes?.[context.dataIndex];

            if (type === 'other') {
              return [
                `Risk contribution: ${formatSignedPercentagePoints(contribution)}`,
                `${dataset.numOtherFeatures} other features combined`
              ];
            }
            return [`Risk contribution: ${formatSignedPercentagePoints(contribution)}`];
          }
        }
      },
  
      legend: {
        display: true,
        position: 'bottom',

        labels: {
          generateLabels(chart: Chart): LegendItem[] {
            return [
              {
                text: 'Increases prediction',
                fillStyle: WATERFALL_INCREASE_COLOR,
                strokeStyle: WATERFALL_INCREASE_COLOR
              },
              {
                text: 'Decreases prediction',
                fillStyle: WATERFALL_DECREASE_COLOR,
                strokeStyle: WATERFALL_DECREASE_COLOR
              },
              {
                text: 'Other features',
                fillStyle: '#adb5bd',
                strokeStyle: '#adb5bd'
              }
            ];
          }
        }
      },
      annotation: {
        clip: false,
        annotations: {
          baselineLine: {
            type: 'line',
      
            xMin: (ctx: any) =>
              (ctx.chart.data.datasets[0] as any).baselineValue,
      
            xMax: (ctx: any) =>
              (ctx.chart.data.datasets[0] as any).baselineValue,
      
            borderColor: '#6c757d',
            borderWidth: 2,
            borderDash: [6, 6],
      
            label: {
              display: true,
              content: (ctx: any) => {
                const value =
                  (ctx.chart.data.datasets[0] as any).baselineValue;
      
                return `Baseline ${formatDisplayPercent(value)}`;
              },
              position: 'start',
              backgroundColor: 'rgba(255,255,255,0.9)',
              color: '#495057'
            }
          },
      
          finalPredictionLine: {
            type: 'line',
      
            xMin: (ctx: any) =>
              (ctx.chart.data.datasets[0] as any).finalPrediction,
      
            xMax: (ctx: any) =>
              (ctx.chart.data.datasets[0] as any).finalPrediction,
      
            borderColor: '#212529',
            borderWidth: 2,
      
            label: {
              display: true,
              content: (ctx: any) => {
                const value =
                  (ctx.chart.data.datasets[0] as any).finalPrediction;
            
                return `Patient prediction ${formatDisplayPercent(value)}`;
              },
              position: 'end',
              yAdjust: -24,
              backgroundColor: 'rgba(255,255,255,0.9)',
              color: '#212529'
            }
          }
        }
      },
    },
  
    backgroundColor: (ctx: any) => {
      const dataset = ctx.dataset as any;
      const type = dataset.pointTypes?.[ctx.dataIndex];
      const contribution =
        dataset.contributions?.[ctx.dataIndex];
  
      if (type === 'other') {
        return '#adb5bd';
      }
  
      return contribution >= 0
        ? WATERFALL_INCREASE_COLOR
        : WATERFALL_DECREASE_COLOR;
    },
  
    borderColor: (ctx: any) => {
      const dataset = ctx.dataset as any;
      const type = dataset.pointTypes?.[ctx.dataIndex];
      const contribution =
        dataset.contributions?.[ctx.dataIndex];
  
      if (type === 'other') {
        return '#adb5bd';
      }
  
      return contribution >= 0
        ? WATERFALL_INCREASE_COLOR
        : WATERFALL_DECREASE_COLOR;
    },
  
    scales: {
      x: {
        beginAtZero: false,
        ticks: {
          callback: (value: any) =>
            (Number(value) * 100).toFixed(2) + '%'
        },
        title: {
          display: true,
          text: 'Predicted risk'
        }
      },
  
      y: {
        ticks: {
          autoSkip: false,
          // long feature names wrap instead of widening the axis (the tooltip keeps the full name)
          callback(this: Scale, value: string | number) {
            return wrapAxisLabel(String(this.getLabelForValue(Number(value))));
          }
        }
      }
    }
  };
  llmSessionId: string|undefined;
  private studyChartSessionIds: Record<string, string> = {};
  chat: {[diseaseId: string]: boolean} = {};
  riskObservations: { [diseaseId: string]: fhir4.Observation } = {};
  localPlotResponse!: LocalPlotResponse;
  resolvedStratum: string = '';
  beeswarmData: { [disease: string]: BeeswarmData } = {};
  studyMode: boolean = false;
  studyCondition: StudyCondition = 'A';

  /** Beeswarm image of the disease for the patient's model stratum */
  beeswarmUrl(disease: string): string {
    return beeswarmAssetUrl(this.localPlotResponse?.resolved_stratum, disease);
  }

  get effectiveStudyMode(): boolean {
    return this.studyConditionOverride !== null || this.studyMode;
  }

  get effectiveStudyCondition(): StudyCondition {
    return this.studyConditionOverride ?? this.studyCondition;
  }

  get chatbotsEnabled(): boolean {
    return !this.effectiveStudyMode || this.effectiveStudyCondition === 'B';
  }

  /** The chart's factors whose values were measured for this patient, largest contribution first (study panel). */
  measuredFeatures(disease: DiseaseRisk): ShapFeature[] {
    return this.getTopShapFeatures(disease.shapFeatures, disease.shapFeatures.length)
      .filter(feature => feature.is_imputed !== true);
  }

  /** Whether the chart shows an estimated value (marked * in its labels, explained by the legend). */
  hasEstimatedFeatures(disease: DiseaseRisk): boolean {
    return disease.shapFeatures.some(feature => feature.is_imputed === true);
  }

  studyChatSession(chart: 'waterfall' | 'beeswarm', disease: string): string | undefined {
    if (!this.effectiveStudyMode || this.effectiveStudyCondition !== 'B' || !this.frozenStudyCase) {
      return this.llmSessionId;
    }
    const key = `${this.frozenStudyCase.caseId}:${disease}:${chart}`;
    return this.studyChartSessionIds[key] ??= `study-${this.frozenStudyCase.caseId}-${disease}-${chart}-${this.newSessionId()}`;
  }

  trackByDisease(_index: number, disease: DiseaseRisk): string {
    return disease.diseaseId || disease.disease;
  }

  constructor(private router: Router, private sof: SmartOnFhirService, private http: HttpClient,
              private cds: CdsHooksService<fhir4.Resource>, private menuService: MenuService) {}

  ngOnInit() {
    this.loadResults();
    this.loading = false;
  }

  ngAfterViewInit() {
    this.chatbots.changes.subscribe(() => this.runExplanationQueue());
    this.runExplanationQueue();
  }

  /** The user expanded a disease: explain it next (after the disease currently being explained) */
  prioritizeExplanation(disease: string) {
    this.explanationPriority = [disease, ...this.explanationPriority.filter(d => d !== disease)];
  }

  /**
   * Request the LLM explanations disease by disease, in the order of the risk (or the order the user expanded them):
   * the next disease starts when both explanations (beeswarm and waterfall) of the previous one are received.
   */
  private async runExplanationQueue() {
    // in the study, the chatbots start their (stored) conversations themselves
    if (this.effectiveStudyMode || this.explanationQueueRunning || !this.chatbots?.length) return;
    this.explanationQueueRunning = true;
    try {
      while (!this.destroyed) {
        const pending = (disease: string) => this.chatbots.filter(c => c.disease === disease && !c.started);
        const order = [...this.explanationPriority, ...this.diseases.map(d => d.disease)];
        const next = order.find(disease => pending(disease).length);
        if (!next) break;
        await Promise.all(pending(next).map(chatbot => chatbot.init()));
      }
    } finally {
      this.explanationQueueRunning = false;
    }
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.menuService.menuItems = []
  }

  private loadResults() {
    try {
      if (this.frozenStudyCase) {
        this.studyMode = true;
        // StudyCaseInspection supplies the persisted participant block via
        // studyConditionOverride. A frozen case's legacy A/B label identifies
        // its patient set and must never grant LLM access by itself.
        // A frozen case owns its explanation conversation. Never reuse the
        // normal-mode session or another Study case's session.
        this.llmSessionId = `study-${this.frozenStudyCase.caseId}-${this.newSessionId()}`;
        this.processLocalPlotResponse(this.frozenStudyCase.prediction);
        this.prepareSummaryPanels();
        return;
      }
      const saved = localStorage.getItem('questionnaire_results');
      const savedContext = localStorage.getItem('questionnaire_result_context');
      if (savedContext) {
        const context = JSON.parse(savedContext) as QuestionnaireResultContext;
        this.studyMode = context.studyMode === true;
        if (context.studyCondition === 'A' || context.studyCondition === 'B') {
          this.studyCondition = context.studyCondition;
        }
      }
      this.llmSessionId = sessionStorage.getItem('llm_session_id') || undefined;
      if (saved) {
        const cards = JSON.parse(saved);
        this.processLocalPlotCards(cards);
        this.prepareSummaryPanels();
      } else {
        this.error = 'No prediction data available. Please complete the questionnaire first.';
      }
    } catch (e) {
      console.error('Error loading results:', e);
      this.error = 'Error loading prediction results';
    }
  }

  private processLocalPlotCards(cards: any[]) {
    try {
      this.processLocalPlotResponse(<LocalPlotResponse>JSON.parse(
        cards[0].detail.replaceAll("&quot;", '"')
      ));
    } catch (err) {
      console.error(err)
      this.error = 'Error processing prediction results';
    }
  }

  /** In the study, only the case's diseases are shown, the target disease first. */
  private get studyDisplayDiseases(): string[] | null {
    return this.frozenStudyCase?.displayDiseases?.length ? this.frozenStudyCase.displayDiseases : null;
  }

  /** Highest risk first; in the study, the target disease before all others. */
  private diseaseOrder(a: DiseaseRisk, b: DiseaseRisk): number {
    const target = this.frozenStudyCase?.targetDisease;
    if (target && (a.disease === target) !== (b.disease === target)) {
      return a.disease === target ? -1 : 1;
    }
    return b.riskScore - a.riskScore;
  }

  private processLocalPlotResponse(response: LocalPlotResponse): void {
    try {
      const diseases: DiseaseRisk[] = [];
      this.localPlotResponse = response;
      this.resolvedStratum =
        this.localPlotResponse.resolved_stratum
        || this.localPlotResponse.model_name;
      this.localPlotResponse.results.forEach(result => {
        const disease = result.disease;
        if (this.studyDisplayDiseases && !this.studyDisplayDiseases.includes(disease)) {
          return;
        }
        const riskScore = result.prediction.risk_score || 0;
        if (this.frozenStudyCase) {
          this.riskObservations[disease] = this.frozenObservation(result);
        }
        if (this.chatbotsEnabled && !this.frozenStudyCase?.studyOnly) {
          this.loadBeeswarmData(disease);
        }

        const waterfallData =
        result.plots['waterfall'].waterfall_data;

        const baselineValue =
          waterfallData.baseline_value;

        const finalPrediction =
          waterfallData.final_prediction;

        const otherFeaturesContribution =
          waterfallData.other_features_contribution ?? 0;

        const numOtherFeatures =
          waterfallData.num_other_features ?? 0;

        const shapFeatures: ShapFeature[] = [
          ...waterfallData.top_positive_contributors,
          ...waterfallData.top_negative_contributors,
        ].map(contributor => ({
          ...contributor,
          name: contributor.display_name,
          value: contributor.shap_value,
          displayContribution: contributor.display_contribution
        }));

        const diseaseRisk: DiseaseRisk = {
          diseaseId: disease.replaceAll(" ", "_"),
          disease,
          riskScore,
          shapFeatures,
          baselineValue,
          finalPrediction,
          otherFeaturesContribution,
          numOtherFeatures,
          expanded: false
        };
        diseases.push(diseaseRisk);
        this.diseases = diseases.sort((a, b) => this.diseaseOrder(a, b));
        this.diseases.forEach(disease => {
          this.waterfallChartData[disease.disease] = this.getWaterfallChartData(disease)
        })

        if (this.diseases.length > 0) {
          const top3 = this.diseases.slice(0, 3);
          this.overallRiskScore = top3.reduce((sum, d) => sum + d.riskScore, 0) / top3.length;
        }
      })
    } catch (err) {
      console.error(err)
      this.error = 'Error processing prediction results';
    }
  }

  beeswarmImageFor(disease: string): string {
    if (this.frozenStudyCase) {
      return this.frozenStudyCase.explanationAssets[disease]?.beeswarmImage ?? '';
    }
    return beeswarmAssetUrl(this.resolvedStratum, disease);
  }

  private loadBeeswarmData(disease: string): void {
    const dataUrl = this.frozenStudyCase
      ? this.frozenStudyCase.explanationAssets[disease]?.beeswarmData
      : beeswarmAssetUrl(this.resolvedStratum, disease, 'json');
    if (!dataUrl) {
      this.error = `Frozen explanation data is missing for ${disease}.`;
      return;
    }
    this.http.get<BeeswarmData>(
      dataUrl
    ).subscribe(data => {
      this.beeswarmData[disease] = data;
    });
  }

  private prepareSummaryPanels() {
    const high: SummaryItem[] = [];
    const moderate: SummaryItem[] = [];
    const low: SummaryItem[] = [];

    this.diseases.forEach((disease, index) => {
      const riskPercent = (disease.riskScore * 100).toFixed(2) + '%';

      const topFeatures = disease.shapFeatures
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
        .slice(0, 3)
        .map(f => {
          const impact = f.value > 0 ? '↑' : '↓';
          const cleanName = f.name.replace(' 0.0', '').trim();
          return `${cleanName} ${impact}`;
        })
        .join(', ');

      const item: SummaryItem = {
        primary: disease.disease,
        secondary: topFeatures || 'No contributing factors identified',
        date: riskPercent,
        source: this.getRiskLevelText(disease.riskScore),
        linkLabel: disease.shapFeatures.length > 0 ? 'Show SHAP Details' : undefined,
        linkHref: disease.shapFeatures.length > 0 ? `#disease-${index}` : undefined,
        diseaseIndex: index
      };

      if (disease.riskScore >= 0.15) {
        high.push(item);
      } else if (disease.riskScore >= 0.05) {
        moderate.push(item);
      } else {
        low.push(item);
      }
    });

    this.highRiskItems = high;
    this.moderateRiskItems = moderate;
    this.lowRiskItems = low;
    this.allItems = [...this.highRiskItems, ...this.moderateRiskItems, ...this.lowRiskItems];
    this.applyRiskFilter();
  }

  isHidden(disease: DiseaseRisk): boolean {
    return this.hideLowRisks && disease.riskScore <= ResultsComponent.LOW_RISK_THRESHOLD;
  }

  setHideLowRisks(hide: boolean) {
    this.hideLowRisks = hide;
    this.applyRiskFilter();
  }

  /** Update the radar chart, the predictions list and the menu with the diseases passing the filter */
  private applyRiskFilter() {
    this.visibleDiseases = this.diseases.filter(disease => !this.isHidden(disease));
    this.chartData = {
      labels: this.visibleDiseases.map(disease => disease.disease),
      datasets: [{
        label: 'Disease Risk (%)',
        data: this.visibleDiseases.map(disease => disease.riskScore * 100)
      }]
    }
    // no risk level thresholds: the primary colour, slightly lighter from the top (highest risk) to the bottom
    const primaryRgb = getComputedStyle(document.documentElement).getPropertyValue('--bs-primary-rgb').trim() || '13, 110, 253';
    const count = this.visibleDiseases.length;
    const colors = this.visibleDiseases.map((_, i) =>
      `rgba(${primaryRgb}, ${(1 - 0.45 * (count > 1 ? i / (count - 1) : 0)).toFixed(2)})`);
    this.visibleDiseases.forEach((disease, i) => this.diseaseColors[disease.diseaseId] = colors[i]);
    this.barChartData = {
      labels: this.visibleDiseases.map(disease => disease.disease),
      datasets: [{
        label: 'Disease Risk (%)',
        data: this.visibleDiseases.map(disease => disease.riskScore * 100),
        backgroundColor: colors,
        borderColor: colors
      }]
    }
    setTimeout(() => {
      this.menuService.menuItems.splice(0, this.menuService.menuItems.length, ...[{
        label: 'Diseases',
        header: true
      }, ...this.visibleDiseases.map(disease => ({
        label: disease.disease,
        callback: () => {
          const accordionBtn = document.getElementById('accordion-btn-' + disease.diseaseId)
          accordionBtn?.scrollIntoView({ behavior: 'smooth' });
          if (accordionBtn?.classList.contains('collapsed')) {
            accordionBtn?.click()
          }
        }
      }))])
    })
  }

  /**
   * Show SHAP details for a specific disease
   * Called when user clicks "Show SHAP Details" link in summary panel
   */
  showShapDetails(diseaseIndex: number, event?: Event) {
    if (event) {
      event.preventDefault();
    }

    const disease = this.diseases[diseaseIndex];
    if (disease) {
      this.selectedDiseaseForShap = disease;
      // Scroll to SHAP modal
      setTimeout(() => {
        document.getElementById('shap-modal')?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
  }

  /**
   * Close SHAP details
   */
  closeShapDetails() {
    this.selectedDiseaseForShap = null;
  }

  getRiskLevelClass(riskScore: number): string {
    if (riskScore >= 0.30) return 'risk-critical';
    if (riskScore >= 0.15) return 'risk-high';
    if (riskScore >= 0.05) return 'risk-moderate';
    return 'risk-low';
  }

  getRiskLevelText(riskScore: number): string {
    if (riskScore >= 0.30) return 'Very High Risk';
    if (riskScore >= 0.15) return 'High Risk';
    if (riskScore >= 0.05) return 'Moderate Risk';
    return 'Low Risk';
  }

  formatPercent(value: number): string {
    return formatDisplayPercent(value);
  }

  getTopShapFeatures(features: ShapFeature[], n: number = 10): ShapFeature[] {
    return [...features]
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
      .slice(0, n);
  }

  getShapImpact(value: number): string {
    return value > 0 ? '↑ Increases' : '↓ Decreases';
  }

  getShapImpactClass(value: number): string {
    return value > 0 ? 'shap-positive' : 'shap-negative';
  }

  /** Back to the disease selection (same saved questionnaire response) */
  changeDiseases() {
    this.router.navigate(['/diseases']);
  }

  formatWaterfallFeatureValue(feature: ShapFeature): string | null {
    const value = feature.is_imputed === true
      ? feature.imputed_value
      : feature.feature_value;

    if (value === null || value === undefined) {
      return null;
    }

    return formatClinicalDisplayValue(value, feature.feature_unit, feature.display_name || feature.name);
  }

  private formatSignedImpact(value: number): string {
    const magnitude = Number(Math.abs(value).toFixed(6)).toString();
    return `${value >= 0 ? '+' : '-'}${magnitude}`;
  }

  goBack() {
    this.router.navigate([this.effectiveStudyMode ? '/study' : '/form']);
  }

  /** On to intervention planning: the modifiable risk factors and the interventions to suggest to the patient */
  manageInterventions() {
    this.router.navigate(['/interventions']);
  }

  getWaterfallChartData(disease: DiseaseRisk): ChartData {
    const features = [...disease.shapFeatures]
      .sort((a, b) =>
        Math.abs(b.displayContribution ?? b.value * 100) -
        Math.abs(a.displayContribution ?? a.value * 100)
      );
  
    const labels: string[] = [];
    const data: [number, number][] = [];
    const contributions: number[] = [];
    const pointTypes: string[] = [];
    const tooltipFeatures: Array<ShapFeature | null> = [];
  
    let currentValue = disease.baselineValue;
  
    features.forEach(feature => {
      const start = currentValue;
      // Frozen WP6 display_contribution is expressed in percentage points;
      // waterfall coordinates are probabilities. Raw SHAP values stay in
      // log-odds and are shown only in the tooltip.
      const contribution = feature.displayContribution === undefined
        ? feature.value
        : feature.displayContribution / 100;
      const end = start + contribution;
  
      // study: estimated values are marked * (explained by the legend under the chart)
      labels.push(this.effectiveStudyMode && feature.is_imputed === true ? `${feature.name} *` : feature.name);
      data.push([start, end]);
      contributions.push(contribution);
      pointTypes.push('feature');
      tooltipFeatures.push(feature);
  
      currentValue = end;
    });
  
    if (disease.numOtherFeatures > 0) {
      const start = currentValue;
      const end = start + disease.otherFeaturesContribution;
  
      labels.push('Other features');
      data.push([start, end]);
      contributions.push(disease.otherFeaturesContribution);
      pointTypes.push('other');
      tooltipFeatures.push(null);
  
      currentValue = end;
    }
  
    return {
      labels,
      datasets: [{
        label: 'Prediction',
        data,
        // taller rows (wrapped labels) don't make thicker bars
        maxBarThickness: 26,
        contributions,
        pointTypes,
        features: tooltipFeatures,
        shapValues: tooltipFeatures.map(feature => feature?.value),
        baselineValue: disease.baselineValue,
        finalPrediction: disease.finalPrediction,
        numOtherFeatures: disease.numOtherFeatures
      } as any]
    };
  }

  private async getShapExplanation(resource: fhir4.Bundle<fhir4.Observation>) {
    const patient = await this.sof.getPatient()
    const client = await this.sof.getClient();
    this.cds.callService({
      language: 'en',
      serviceId: 'shap_explain',
      // The CDS services read the patient's data with the app's FHIR access token
      fhirServer: client?.state?.serverUrl,
      fhirAuthorization: client?.state?.tokenResponse,
      context: {
        patientId: patient?.id,
      },
      prefetch: {
        patient,
        risk_predictions: resource
      }
    }).then(response => {
      this.llmSessionId = response.cards?.at(0)?.summary
      sessionStorage.setItem('llm_session_id', <string>this.llmSessionId)
    }, console.error)
  }

  private newSessionId(): string {
    return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  /**
   * The CDS contract expects a FHIR Observation in prefetch. Frozen Study
   * already contains the prediction and contributors, so this is only an
   * adapter envelope; it never recalculates the stimulus.
   */
  private frozenObservation(result: any): fhir4.Observation {
    const waterfall = result.plots?.waterfall?.waterfall_data;
    const contributors = [
      ...(waterfall?.top_positive_contributors ?? []),
      ...(waterfall?.top_negative_contributors ?? [])
    ];
    return {
      resourceType: 'Observation',
      id: `${this.frozenStudyCase?.caseId}-${result.disease.replace(/\s+/g, '-')}`,
      status: 'final',
      code: {text: result.disease},
      subject: {reference: `Patient/${this.frozenStudyCase?.patientProfile.id ?? this.localPlotResponse.patient_id}`},
      valueQuantity: {value: result.prediction.risk_score},
      component: contributors.map((contributor: any) => ({
        code: {text: contributor.display_name ?? contributor.feature_name},
        valueQuantity: {value: contributor.shap_value}
      }))
    } as fhir4.Observation;
  }

}
