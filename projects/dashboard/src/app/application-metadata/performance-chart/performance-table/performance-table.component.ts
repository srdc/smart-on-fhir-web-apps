import { Component, Input, OnChanges } from '@angular/core';

import {
  ModelCardStratum,
  DiseasePerformance
} from '../../../../environments/AppMetadata';

import {
  PERFORMANCE_TABLE_COLUMNS,
  PerformanceTableColumn
} from './performance-table-columns';


interface MetricFilter {
  columnId: string;
  operator: 'gt' | 'lt' | 'gte' | 'lte';
  value: number | null;
}


@Component({
  selector: 'app-performance-table',
  templateUrl: './performance-table.component.html',
  styleUrls: ['./performance-table.component.scss']
})
export class PerformanceTableComponent implements OnChanges {

  @Input() stratum: ModelCardStratum | undefined;

  readonly columns = PERFORMANCE_TABLE_COLUMNS;

  readonly numericColumns = this.columns.filter(
    column => column.numeric
  );


  // Condition search

  searchTerm = '';

  setSearch(event: Event): void {
    this.searchTerm =
      (event.target as HTMLInputElement).value;
    this.resetPage();
  }


  // Sorting

  sortColumnId = 'auc';
  sortDirection: 'asc' | 'desc' = 'desc';

  get sortColumn(): PerformanceTableColumn | undefined {
    return this.columns.find(
      column => column.id === this.sortColumnId
    );
  }

  setSortColumn(columnId: string): void {

    this.sortColumnId = columnId;
  
    this.sortDirection =
      this.sortColumn?.numeric ? 'desc' : 'asc';

    this.resetPage();
  
  }
  
  setSortDirection(direction: 'asc' | 'desc'): void {
  
    this.sortDirection = direction;
    this.resetPage();
  
  }

  // Metric filters

  metricFilters: MetricFilter[] = [];

  addFilter(): void {
    this.metricFilters.push({
      columnId: 'auc',
      operator: 'gt',
      value: null
    });
  }

  removeFilter(index: number): void {
    this.metricFilters.splice(index, 1);
    this.resetPage();
  }

  clearFilters(): void {
    this.searchTerm = '';
    this.metricFilters = [];
    this.resetPage();
  }

  setFilterColumn(index: number, event: Event): void {
    this.metricFilters[index].columnId =
      (event.target as HTMLSelectElement).value;

    this.metricFilters[index].value = null;
    this.resetPage();
  }

  setFilterOperator(index: number, event: Event): void {
    const value =
      (event.target as HTMLSelectElement).value;

    this.metricFilters[index].operator =
      value as MetricFilter['operator'];
    this.resetPage();
  }

  setFilterValue(index: number, event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = input.valueAsNumber;

    this.metricFilters[index].value =
      Number.isFinite(value) ? value : null;
    this.resetPage();
  }

  private matchesMetricFilter(
    disease: DiseasePerformance,
    filter: MetricFilter
  ): boolean {

    if (filter.value === null) {
      return true;
    }

    const column = this.columns.find(
      c => c.id === filter.columnId
    );

    const value = column?.getValue(disease);

    if (
      typeof value !== 'number' ||
      !Number.isFinite(value)
    ) {
      return false;
    }

    switch (filter.operator) {
      case 'gt':
        return value > filter.value;

      case 'lt':
        return value < filter.value;

      case 'gte':
        return value >= filter.value;

      case 'lte':
        return value <= filter.value;

      default:
        return false;
    }
  }


  // Filtering and sorting

  get displayedDiseases(): DiseasePerformance[] {

    const search =
      this.searchTerm.trim().toLowerCase();

    const diseases = (this.stratum?.per_disease ?? [])
      .filter(disease =>
        disease.disease.toLowerCase().includes(search)
      )
      .filter(disease =>
        this.metricFilters.every(filter =>
          this.matchesMetricFilter(disease, filter)
        )
      );

    const column = this.sortColumn;

    if (!column) {
      return diseases;
    }

    return diseases.sort((a, b) => {

      const valueA = column.getValue(a);
      const valueB = column.getValue(b);

      const missingA =
        valueA == null ||
        (typeof valueA === 'number' &&
          !Number.isFinite(valueA));

      const missingB =
        valueB == null ||
        (typeof valueB === 'number' &&
          !Number.isFinite(valueB));

      if (missingA && missingB) return 0;
      if (missingA) return 1;
      if (missingB) return -1;

      let comparison: number;

      if (
        typeof valueA === 'number' &&
        typeof valueB === 'number'
      ) {
        comparison = valueA - valueB;
      } else {
        comparison = String(valueA).localeCompare(
          String(valueB)
        );
      }

      return this.sortDirection === 'asc'
        ? comparison
        : -comparison;
    });
  }

  get totalConditions(): number {
    return this.stratum?.per_disease.length ?? 0;
  }

  // Pagination

  readonly pageSize = 12;
  currentPage = 1;

  get totalPages(): number {
    return Math.max(
      1,
      Math.ceil(this.displayedDiseases.length / this.pageSize)
    );
  }

  get paginatedDiseases(): DiseasePerformance[] {
    const start = (this.currentPage - 1) * this.pageSize;

    return this.displayedDiseases.slice(
      start,
      start + this.pageSize
    );
  }

  get pageStart(): number {
    return this.displayedDiseases.length === 0
      ? 0
      : (this.currentPage - 1) * this.pageSize + 1;
  }

  get pageEnd(): number {
    return Math.min(
      this.currentPage * this.pageSize,
      this.displayedDiseases.length
    );
  }

  previousPage(): void {
    if (this.currentPage > 1) {
      this.currentPage--;
    }
  }

  nextPage(): void {
    if (this.currentPage < this.totalPages) {
      this.currentPage++;
    }
  }

  private resetPage(): void {
    this.currentPage = 1;
  }

  // Value formatting

  formatValue(
    disease: DiseasePerformance,
    column: PerformanceTableColumn
  ): string {

    const value = column.getValue(disease);

    if (value == null) {
      return '—';
    }

    if (typeof value === 'number') {

      if (!Number.isFinite(value)) {
        return '—';
      }

      return value.toFixed(column.decimals ?? 3);
    }

    return value;
  }


  // AUROC tier colors

  getCellClass(
    disease: DiseasePerformance,
    column: PerformanceTableColumn
  ): string {

    if (column.id !== 'auc') {
      return '';
    }

    switch (
      disease.flags?.discrimination_tier?.toLowerCase()
    ) {
      case 'high':
        return 'auc-high';

      case 'moderate':
        return 'auc-moderate';

      case 'low':
        return 'auc-low';

      default:
        return '';
    }
  }


  // Reset filters when stratum changes

  ngOnChanges(): void {
    this.clearFilters();
  }
}