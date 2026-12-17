import {
  Component,
  Input,
  OnChanges,
  OnDestroy
} from '@angular/core';

import { HttpClient } from '@angular/common/http';

import { Subscription } from 'rxjs';

import {
  ModelCardStratum,
  DiseasePerformance
} from '../../../environments/AppMetadata';

import {
  ShapBeeswarmData,
  BeeswarmPoint,
  getFeatureLabel
} from './shap-beeswarm-data';

import {
  ChartData,
  ChartOptions,
  Plugin
} from 'chart.js';

import {
  calculateBeeswarmOffsets,
  calculateFeatureColors
} from './shap-beeswarm-utils';

@Component({
  selector: 'app-shap-beeswarm',
  templateUrl: './shap-beeswarm.component.html',
  styleUrls: ['./shap-beeswarm.component.scss']
})
export class ShapBeeswarmComponent
  implements OnChanges, OnDestroy {

  @Input() stratum: ModelCardStratum | undefined;

  @Input() disease: DiseasePerformance | undefined;

  shapData: ShapBeeswarmData | undefined;

  loading = false;

  errorMessage = '';

  private wrapLabel(
    label: string,
    maxLength: number
  ): string[] {
  
    const words = label.split(' ');
    const lines: string[] = [];
  
    let currentLine = '';
  
    for (const word of words) {
  
      if (
        currentLine &&
        (currentLine + ' ' + word).length > maxLength
      ) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = currentLine
          ? currentLine + ' ' + word
          : word;
      }
  
    }
  
    if (currentLine) {
      lines.push(currentLine);
    }
  
    return lines;
  }

  private dataSubscription?: Subscription;

  readonly getFeatureLabel = getFeatureLabel;

  readonly zeroLinePlugin: Plugin<'scatter'> = {

    id: 'shapZeroLine',
  
    beforeDatasetsDraw: chart => {
  
      const { ctx, chartArea, scales } = chart;
  
      const x = scales['x'].getPixelForValue(0);
  
      if (x < chartArea.left || x > chartArea.right) {
        return;
      }
  
      ctx.save();
  
      ctx.beginPath();
  
      ctx.strokeStyle = '#9ca3af';
      ctx.lineWidth = 1.2;
  
      ctx.moveTo(x, chartArea.top);
      ctx.lineTo(x, chartArea.bottom);
  
      ctx.stroke();
  
      ctx.restore();
  
    }
  
  };
  
  readonly chartPlugins = [this.zeroLinePlugin];

  chartData: ChartData<'scatter', BeeswarmPoint[]> = {
    datasets: []
  };
  
  chartOptions: ChartOptions<'scatter'> = {};


  constructor(private http: HttpClient) {}


  ngOnChanges(): void {
    this.loadShapData();
  }


  private loadShapData(): void {

    this.dataSubscription?.unsubscribe();

    this.shapData = undefined;
    this.errorMessage = '';
    this.loading = false;

    if (!this.stratum || !this.disease) {
      return;
    }

    const stratumName = this.stratum.stratum;

    const diseaseName =
      this.disease.disease.replace(/ /g, '_');

    const assetUrl =
      'assets/model-cards/stage/shap_beeswarm/' +
      `${stratumName}/${diseaseName}.json`;

    this.loading = true;

    this.dataSubscription = this.http
      .get<ShapBeeswarmData>(assetUrl)
      .subscribe({

        next: data => {
          this.buildChart(data);
          this.shapData = data;
          this.loading = false;
        },

        error: () => {
          this.errorMessage =
            'SHAP data is unavailable for the selected model.';

          this.loading = false;
        }

      });
  }

  private buildChart(data: ShapBeeswarmData): void {

    const features = [...data.features].sort(
      (a, b) => b.mean_abs_shap - a.mean_abs_shap
    );
  
    const featureLabels = features.map(
      feature => getFeatureLabel(feature.name)
    );
  
    this.chartData = {
  
      datasets: features.map((feature, featureIndex) => {
  
        const offsets = calculateBeeswarmOffsets(
          feature.contributions
        );
  
        const colors = calculateFeatureColors(
          feature.values
        );
  
        const points: BeeswarmPoint[] =
          feature.contributions.map(
            (contribution, personaIndex) => ({
  
              x: contribution,
  
              y: featureIndex + offsets[personaIndex],
  
              featureName: featureLabels[featureIndex],
  
              contribution: contribution,
  
              featureValue: feature.values[personaIndex]
  
            })
          );
  
        return {
          label: featureLabels[featureIndex],
          data: points,
  
          backgroundColor: colors,
  
          pointRadius: 1.5,
          pointHoverRadius: 4,
          pointHitRadius: 3,
        };
  
      })
  
    };
  
    this.chartOptions =
      this.createChartOptions(featureLabels);
  
  }

  private createChartOptions(
    featureLabels: string[]
  ): ChartOptions<'scatter'> {
  
    return {
  
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
  
      interaction: {
        mode: 'nearest',
        intersect: true
      },
  
      layout: {
        padding: {
          top: 15,
          right: 15
        }
      },
  
      plugins: {
  
        legend: {
          display: false
        },
  
        tooltip: {
  
          displayColors: false,
  
          callbacks: {
  
            title: items => {
  
              const point =
                items[0]?.raw as BeeswarmPoint | undefined;
  
              return point?.featureName ?? '';
  
            },
  
            label: context => {
  
              const point = context.raw as BeeswarmPoint;
  
              const contribution =
                (point.contribution > 0 ? '+' : '') +
                point.contribution.toFixed(3);
  
              const value = point.featureValue;
  
              const formattedValue =
                value == null
                  ? 'Missing'
                  : typeof value === 'number'
                    ? Number.isFinite(value)
                      ? Number(value.toPrecision(6)).toString()
                      : 'Missing'
                    : String(value);
  
              return [
                `Contribution: ${contribution}`,
                `Value: ${formattedValue}`
              ];
  
            }
  
          }
  
        }
  
      },
  
      scales: {
  
        x: {
          type: 'linear',
  
          suggestedMin: 0,
          suggestedMax: 0,
  
          grace: '5%',
  
          title: {
            display: true,
            text: 'Contribution (log-odds)'
          },
  
          grid: {
            color: 'rgba(0, 0, 0, 0.08)'
          }
        },
  
        y: {
  
          type: 'linear',
          reverse: true,
  
          min: -0.5,
          max: Math.max(featureLabels.length - 0.5, 0.5),
  
          afterBuildTicks: scale => {
  
            scale.ticks = featureLabels.map(
              (_, index) => ({ value: index })
            ).reverse();
  
          },
  
          ticks: {
  
            autoSkip: false,
            padding: 10,
  
            font: {
              size: 11
            },
  
            callback: value =>
              this.wrapLabel(featureLabels[Number(value)] ?? '', 24)
  
          },
  
          grid: {
            display: false
          }
  
        }
  
      }
  
    };
  }


  ngOnDestroy(): void {
    this.dataSubscription?.unsubscribe();
  }

}