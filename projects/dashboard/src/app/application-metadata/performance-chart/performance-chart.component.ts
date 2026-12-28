import { Component, Input, OnChanges } from '@angular/core';

import { ModelCardStratum } from '../../../environments/AppMetadata';

import {
  PERFORMANCE_METRICS,
  PerformanceMetric,
  PerformancePoint
} from './performance-metrics';

import {
  ChartData,
  ChartOptions,
  Plugin
} from 'chart.js';

@Component({
  selector: 'app-performance-chart',
  templateUrl: './performance-chart.component.html',
  styleUrls: ['./performance-chart.component.scss']
})
export class PerformanceChartComponent implements OnChanges {

  @Input() stratum: ModelCardStratum | undefined;

  readonly metrics = PERFORMANCE_METRICS;

  selectedMetricId = 'auc';

  performancePoints: PerformancePoint[] = [];

  chartData: ChartData<'scatter'> = { datasets: [] };

  chartOptions: ChartOptions<'scatter'> = {};

  ngOnChanges(): void {
    this.buildChart();
  }

  // Built only when the stratum or the metric changes, not on every change detection
  private buildChart(): void {
    this.performancePoints = this.getPerformancePoints();
    this.chartData = this.createChartData();
    this.chartOptions = this.createChartOptions();
  }

  get selectedMetric(): PerformanceMetric {
    return this.metrics.find(
      metric => metric.id === this.selectedMetricId
    ) ?? this.metrics[0];
  }

  selectMetric(metricId: string): void {
    this.selectedMetricId = metricId;
    this.buildChart();
  }

  private getPerformancePoints(): PerformancePoint[] {
    const diseases = this.stratum?.per_disease ?? [];
    const metric = this.selectedMetric;

    const points: PerformancePoint[] = [];

    for (const disease of diseases) {
      const value = metric.getValue(disease);

      if (
        typeof value !== 'number' ||
        !Number.isFinite(value)
      ) {
        continue;
      }

      points.push({
        disease: disease.disease,
        value: value,
        interval: metric.getInterval?.(disease),
        tier: disease.flags?.discrimination_tier
      });
    }

    return points.sort(
      (a, b) => b.value - a.value
    );
  }

  private getPointColor(point: PerformancePoint): string {
    if (!this.selectedMetric.useTierColors) {
      return '#1e3a5f';
    }
  
    switch (point.tier?.toLowerCase()) {
      case 'high':
        return '#2f9e44';
  
      case 'moderate':
        return '#1971c2';
  
      case 'low':
        return '#f08c00';
  
      default:
        return '#64748b';
    }
  } 

  private createChartData(): ChartData<'scatter'> {
    const points = this.performancePoints;
  
    return {
      datasets: [
        {
          label: this.selectedMetric.label,
  
          data: points.map((point, index) => ({
            x: point.value,
            y: index
          })),
  
          backgroundColor: points.map(
            point => this.getPointColor(point)
          ),
  
          pointRadius: 5,
          pointHoverRadius: 7
        }
      ]
    };
  }  

  private createChartOptions(): ChartOptions<'scatter'> {
    const points = this.performancePoints;
    const metric = this.selectedMetric;
  
    const axisValues: number[] = [];
  
    for (const point of points) {
      axisValues.push(point.value);
  
      if (point.interval) {
        axisValues.push(
          point.interval.lower,
          point.interval.upper
        );
      }
    }
  
    for (const line of metric.referenceLines) {
      axisValues.push(line.value);
    }
  
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
  
      layout: {
        padding: {
          top: 35,
          right: 20
        }
      },
  
      plugins: {
        legend: {
          display: false
        },
  
        tooltip: {
          callbacks: {
            title: items =>
              points[items[0]?.dataIndex]?.disease ?? '',
  
            label: context => {
              const point = points[context.dataIndex];
  
              if (!point) {
                return '';
              }
  
              const tierLabel =
                metric.id === 'auc' && point.tier
                  ? ` (${point.tier})`
                  : '';
              
              const labels = [
                `${metric.label}: ${point.value.toFixed(3)}${tierLabel}`
              ];
  
              if (point.interval) {
                labels.push(
                  `95% CI: ${point.interval.lower.toFixed(3)} – ${point.interval.upper.toFixed(3)}`
                );
              }
  
              return labels;
            }
          }
        }
      },
  
      scales: {
        x: {
          type: 'linear',
  
          suggestedMin: Math.min(...axisValues),
          suggestedMax: Math.max(...axisValues),
  
          grace: '5%',
  
          title: {
            display: true,
            text: metric.axisLabel
          },
  
          grid: {
            color: 'rgba(0, 0, 0, 0.08)'
          }
        },
  
        y: {
          type: 'linear',
          reverse: true,
  
          min: -0.5,
          max: Math.max(points.length - 0.5, 0.5),
  
          afterBuildTicks: scale => {
            scale.ticks = points.map((_, index) => ({
              value: index
            })).reverse();
          },
  
          ticks: {
            autoSkip: false,
            padding: 8,
  
            font: {
              size: 11
            },
  
            callback: value =>
              points[Number(value)]?.disease ?? ''
          },
  
          grid: {
            display: true,
            color: 'rgba(0, 0, 0, 0.08)'
          }
        }
      }
    };
  }  

  readonly forestPlotPlugin: Plugin<'scatter'> = {
    id: 'forestPlot',
  
    beforeDatasetsDraw: chart => {
      const { ctx, chartArea, scales } = chart;
  
      const points = this.performancePoints;
      const metric = this.selectedMetric;
  
      const xScale = scales['x'];
      const yScale = scales['y'];
  
      ctx.save();
  
      // Draw vertical reference lines
  
      for (const line of metric.referenceLines) {
        const x = xScale.getPixelForValue(line.value);
  
        ctx.beginPath();
        ctx.strokeStyle = line.color;
        ctx.lineWidth = line.dashed ? 1 : 1.5;
  
        ctx.setLineDash(
          line.dashed ? [6, 6] : []
        );
  
        ctx.moveTo(x, chartArea.top);
        ctx.lineTo(x, chartArea.bottom);
        ctx.stroke();
  
        // Reference line label
  
        ctx.setLineDash([]);
        ctx.fillStyle = line.color;
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'center';
  
        ctx.fillText(
          line.label,
          x,
          chartArea.top - 10
        );
      }
  
      // Draw horizontal confidence intervals
  
      ctx.setLineDash([]);
      ctx.strokeStyle = '#9ca3af';
      ctx.lineWidth = 1;
  
      points.forEach((point, index) => {
        if (!point.interval) {
          return;
        }
  
        const y = yScale.getPixelForValue(index);
  
        const lowerX = xScale.getPixelForValue(
          point.interval.lower
        );
  
        const upperX = xScale.getPixelForValue(
          point.interval.upper
        );
  
        const capHeight = 3;
  
        ctx.beginPath();
  
        // Horizontal interval
  
        ctx.moveTo(lowerX, y);
        ctx.lineTo(upperX, y);
  
        // Lower cap
  
        ctx.moveTo(lowerX, y - capHeight);
        ctx.lineTo(lowerX, y + capHeight);
  
        // Upper cap
  
        ctx.moveTo(upperX, y - capHeight);
        ctx.lineTo(upperX, y + capHeight);
  
        ctx.stroke();
      });
  
      ctx.restore();
    }
  };
  
  readonly chartPlugins = [this.forestPlotPlugin];  

}