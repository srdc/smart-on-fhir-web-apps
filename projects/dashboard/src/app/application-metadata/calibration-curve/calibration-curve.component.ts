import {
  Component,
  Input,
  OnChanges
} from '@angular/core';

import {
  ChartData,
  ChartOptions,
  Plugin
} from 'chart.js';

import {
  DiseasePerformance,
  CalibrationBin
} from '../../../environments/AppMetadata';


interface CalibrationPoint {
  x: number;
  y: number;

  bin?: number;
  lower?: number;
  upper?: number;
}


@Component({
  selector: 'app-calibration-curve',
  templateUrl: './calibration-curve.component.html',
  styleUrls: ['./calibration-curve.component.scss']
})
export class CalibrationCurveComponent implements OnChanges {

  @Input() disease: DiseasePerformance | undefined;

  hasData = false;

  chartData: ChartData<'scatter', CalibrationPoint[]> = {
    datasets: []
  };

  chartOptions: ChartOptions<'scatter'> = {};


  // Update the chart when the selected model changes

  ngOnChanges(): void {
    this.buildChart();
  }


  // Validate calibration bins

  private isValidBin(bin: CalibrationBin): boolean {

    return [
      bin.mean_pred,
      bin.obs_rate,
      bin.obs_ci_95_lo,
      bin.obs_ci_95_hi
    ].every(value =>
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= 1
    ) &&
      bin.obs_ci_95_lo <= bin.obs_rate &&
      bin.obs_rate <= bin.obs_ci_95_hi;
  }


  // Build chart from model card data

  private buildChart(): void {

    const bins = (this.disease?.calibration_curve?.bins ?? [])
      .filter(bin => this.isValidBin(bin))
      .sort((a, b) => a.mean_pred - b.mean_pred);

    this.hasData = bins.length > 0;

    if (!this.hasData) {
      this.chartData = { datasets: [] };
      return;
    }

    const points: CalibrationPoint[] = bins.map(bin => ({
      x: bin.mean_pred,
      y: bin.obs_rate,
      bin: bin.bin,
      lower: bin.obs_ci_95_lo,
      upper: bin.obs_ci_95_hi
    }));

    const largestValue = Math.max(
      ...points.map(point => Math.max(
        point.x,
        point.y,
        point.upper ?? 0
      ))
    );

    const axisMax = Math.min(
      1,
      Math.max(
        0.01,
        Math.ceil(largestValue * 1.08 * 100) / 100
      )
    );


    this.chartData = {
      datasets: [

        // Perfect calibration reference

        {
          label: 'Perfect calibration',

          data: [
            { x: 0, y: 0 },
            { x: axisMax, y: axisMax }
          ],

          showLine: true,
          borderColor: '#cbd5e1',
          borderDash: [6, 6],
          borderWidth: 1,
          pointRadius: 0,
          pointHoverRadius: 0,
          pointHitRadius: 0,
          tension: 0
        },

        // Observed calibration curve

        {
          label: 'Model calibration',

          data: points,

          showLine: true,
          borderColor: '#1e3a5f',
          backgroundColor: '#1e3a5f',

          borderWidth: 2,

          pointRadius: 4,
          pointHoverRadius: 6,
          pointHitRadius: 8,

          tension: 0
        }

      ]
    };


    this.chartOptions = {

      responsive: true,
      maintainAspectRatio: false,
      animation: false,

      interaction: {
        mode: 'nearest',
        intersect: true
      },

      layout: {
        padding: {
          top: 10,
          right: 15
        }
      },

      plugins: {

        legend: {
          display: false
        },

        tooltip: {

          filter: item => item.datasetIndex === 1,

          callbacks: {

            title: items => {

              const point =
                items[0]?.raw as CalibrationPoint;

              return point?.bin !== undefined
                ? `Risk decile ${point.bin + 1}`
                : 'Risk bin';
            },

            label: context => {

              const point =
                context.raw as CalibrationPoint;

              const lines = [
                `Predicted risk: ${this.formatPercentage(point.x)}`,
                `Observed rate: ${this.formatPercentage(point.y)}`
              ];

              if (
                point.lower !== undefined &&
                point.upper !== undefined
              ) {
                lines.push(
                  `95% CI: ${this.formatPercentage(point.lower)} – ${this.formatPercentage(point.upper)}`
                );
              }

              return lines;
            }
          }
        }
      },

      scales: {

        x: {
          type: 'linear',
          min: 0,
          max: axisMax,

          title: {
            display: true,
            text: 'Predicted risk',
            color: '#1e3a5f'
          },

          ticks: {
            callback: value =>
              this.formatPercentage(Number(value))
          },

          grid: {
            color: '#e5e7eb'
          }
        },

        y: {
          type: 'linear',
          min: 0,
          max: axisMax,

          title: {
            display: true,
            text: 'Observed rate',
            color: '#1e3a5f'
          },

          ticks: {
            callback: value =>
              this.formatPercentage(Number(value))
          },

          grid: {
            color: '#e5e7eb'
          }
        }

      }
    };
  }


  // Convert probability to percentage

  private formatPercentage(value: number): string {
    return `${Number((value * 100).toFixed(2))}%`;
  }


  // Draw vertical confidence intervals

  private readonly confidenceIntervalPlugin: Plugin<'scatter'> = {

    id: 'calibrationConfidenceIntervals',

    beforeDatasetsDraw: chart => {

      const { ctx, scales } = chart;

      const xScale = scales['x'];
      const yScale = scales['y'];

      const points =
        chart.data.datasets[1]?.data as
          CalibrationPoint[] | undefined;

      if (!xScale || !yScale || !points) {
        return;
      }

      ctx.save();

      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;

      const capWidth = 4;

      for (const point of points) {

        if (
          point.lower === undefined ||
          point.upper === undefined
        ) {
          continue;
        }

        const x =
          xScale.getPixelForValue(point.x);

        const lowerY =
          yScale.getPixelForValue(point.lower);

        const upperY =
          yScale.getPixelForValue(point.upper);

        ctx.beginPath();

        // Vertical confidence interval

        ctx.moveTo(x, lowerY);
        ctx.lineTo(x, upperY);

        // Lower cap

        ctx.moveTo(x - capWidth, lowerY);
        ctx.lineTo(x + capWidth, lowerY);

        // Upper cap

        ctx.moveTo(x - capWidth, upperY);
        ctx.lineTo(x + capWidth, upperY);

        ctx.stroke();
      }

      ctx.restore();
    }
  };


  readonly chartPlugins = [
    this.confidenceIntervalPlugin
  ];

}