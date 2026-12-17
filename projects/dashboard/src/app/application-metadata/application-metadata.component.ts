import { Component } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { SmartAuthService } from "ng-smart-on-fhir";

import { environment } from "../../environments/environment";
import {
  AppMetadata,
  SmartAppMetadata,
  ModelCardMetadata,
  ModelCardPipeline,
  ModelCardStratum,
  DiseasePerformance,
  FairnessResult
} from "../../environments/AppMetadata";

@Component({
  selector: 'app-application-metadata',
  templateUrl: './application-metadata.component.html',
  styleUrls: [
    './application-metadata.component.scss',
    './model_facts.css'
  ]
})
export class ApplicationMetadataComponent {

  app: AppMetadata | undefined;
  appMetadata: SmartAppMetadata | undefined;
  // logged in without a patient (e.g. a clinician logged in to EHR): the apps that need one are not opened
  noPatient = false;

  // Loaded model-card JSON will be stored here
  modelCard: ModelCardMetadata | undefined;

  // Loaded pipeline performance JSON will be stored here
  modelCardPipeline: ModelCardPipeline | undefined;

  // Feature sets supported by the dashboard
  readonly supportedFeatureSets: string[] = ['srdc_poc'];

  // User-selected performance stratum
  selectedSex = '';
  selectedAgeGroup = '';
  selectedFeatureSet = '';
  selectedDiseaseName = '';
  selectedFairnessDiseaseName = '';
  selectedFairnessAttribute = '';
  // Model Facts accordion state
  expandedModelFactSection: string | null = null;

  constructor(
    private route: ActivatedRoute,
    private http: HttpClient,
    auth: SmartAuthService
  ) {
    if (auth.isLoggedIn()) {
      auth.getPatient().then(patient => this.noPatient = !patient);
    }
    this.route.params.subscribe(params => {
      this.setApp(params['id']);
    });
  }

  private setApp(id: string) {

    this.app = environment.appSections
      .flatMap(section => section.apps)
      .find(app => app.id === id);

    this.appMetadata = this.app?.metadata || undefined;

    // Reset when navigating between applications
    this.modelCard = undefined;

    this.modelCardPipeline = undefined;
    this.selectedSex = '';
    this.selectedAgeGroup = '';
    this.selectedFeatureSet = '';
    this.selectedDiseaseName = '';
    this.selectedFairnessDiseaseName = '';
    this.selectedFairnessAttribute = '';
    this.expandedModelFactSection = null;

    // Load model card only if this application has one
    if (this.appMetadata?.modelCardUrl) {
      this.loadModelCard(this.appMetadata.modelCardUrl);
    }

    if (this.appMetadata?.modelCardPipelineUrl) {
      this.loadModelCardPipeline(this.appMetadata.modelCardPipelineUrl);
    }

    console.log(this.app, this.appMetadata);
  }

  private loadModelCard(url: string) {

    this.http.get<ModelCardMetadata>(url).subscribe({
      next: modelCard => {
        this.modelCard = modelCard;
        console.log('Model card loaded:', modelCard);
      },
      error: error => {
        console.error('Failed to load model card:', error);
        this.modelCard = undefined;
      }
    });
  }

  private loadModelCardPipeline(url: string) {

    this.http.get<ModelCardPipeline>(url).subscribe({
      next: modelCardPipeline => {
        this.modelCardPipeline = modelCardPipeline;
  
        this.initializeModelSelection();
  
        console.log('Model card pipeline loaded:', modelCardPipeline);
      },
      error: error => {
        console.error('Failed to load model card pipeline:', error);
        this.modelCardPipeline = undefined;
      }
    });
  }

  private initializeModelSelection(): void {
    const defaultStratum =
      this.deployedStrata.find(stratum =>
        stratum.sex.toLowerCase() === 'male' &&
        stratum.age_group === '60plus' &&
        stratum.feature_set === 'srdc_poc'
      ) ?? this.deployedStrata[0];
  
    if (!defaultStratum) {
      return;
    }
  
    this.selectedSex = defaultStratum.sex;
    this.selectedAgeGroup = defaultStratum.age_group;
    this.selectedFeatureSet = defaultStratum.feature_set;
  
    const defaultDisease =
      defaultStratum.per_disease.find(
        disease => disease.disease === 'Diabetes Mellitus'
      ) ?? defaultStratum.per_disease[0];
  
    this.selectedDiseaseName = defaultDisease?.disease ?? '';
  }

  get availableSexes(): string[] {
    return this.uniqueValues(
      this.deployedStrata.map(stratum => stratum.sex)
    );
  }
  
  get availableAgeGroups(): string[] {
    return this.uniqueValues(
      this.deployedStrata.map(stratum => stratum.age_group)
    );
  }
  
  get availableFeatureSets(): string[] {
    return this.uniqueValues(
      this.deployedStrata.map(stratum => stratum.feature_set)
    );
  }
  
  get selectedStratum(): ModelCardStratum | undefined {
    if (
      !this.selectedSex ||
      !this.selectedAgeGroup ||
      !this.selectedFeatureSet
    ) {
      return undefined;
    }
  
    return this.deployedStrata.find(stratum =>
      stratum.sex === this.selectedSex &&
      stratum.age_group === this.selectedAgeGroup &&
      stratum.feature_set === this.selectedFeatureSet
    );
  }

  get availableDiseases(): DiseasePerformance[] {
    return this.selectedStratum?.per_disease || [];
  }

  get selectedDisease(): DiseasePerformance | undefined {
    return this.availableDiseases.find(
      disease => disease.disease === this.selectedDiseaseName
    );
  }

  get aucPositionPercent(): number | undefined {
    const auc = this.selectedDisease?.discrimination?.auc;
  
    return auc == null
      ? undefined
      : this.scaleToPercentage(auc, 0, 1);
  }
  
  get aucCiStartPercent(): number | undefined {
    const lowerBound =
      this.selectedDisease?.discrimination?.ci_95_lo;
  
    return lowerBound == null
      ? undefined
      : this.scaleToPercentage(lowerBound, 0, 1);
  }
  
  get aucCiWidthPercent(): number | undefined {
    const lowerBound =
      this.selectedDisease?.discrimination?.ci_95_lo;
  
    const upperBound =
      this.selectedDisease?.discrimination?.ci_95_hi;
  
    if (lowerBound == null || upperBound == null) {
      return undefined;
    }
  
    const start =
      this.scaleToPercentage(lowerBound, 0, 1);
  
    const end =
      this.scaleToPercentage(upperBound, 0, 1);
  
    return Math.max(0, end - start);
  }

  get selectedDiseaseImdrfCategory(): string {
    if (!this.selectedDiseaseName) {
      return '-';
    }

    const categories =
      this.modelCard?.imdrf_risk_classification?.per_disease;

    if (
      categories?.category_I_non_serious_inform?.includes(
        this.selectedDiseaseName
      )
    ) {
      return 'Category I — non-serious condition, inform';
    }

    if (
      categories?.category_II_serious_inform?.includes(
        this.selectedDiseaseName
      )
    ) {
      return 'Category II — serious condition, inform';
    }

    return '-';
  }

  getDiseaseImdrfCategory(diseaseName: string): string {
    const perDisease =
      this.modelCard?.imdrf_risk_classification?.per_disease;

    if (!perDisease) {
      return '-';
    }

    if (
      perDisease.category_I_non_serious_inform?.includes(diseaseName)
    ) {
      return 'Category I — non-serious condition, inform';
    }

    if (
      perDisease.category_II_serious_inform?.includes(diseaseName)
    ) {
      return 'Category II — serious condition, inform';
    }

    return '-';
  }

  get selectedDiseaseAgeFairness(): FairnessResult[] {
    if (!this.selectedFairnessDiseaseName) {
      return [];
    }

    return (this.selectedStratum?.fairness?.['by_age'] || []).filter(
      result => result.disease === this.selectedFairnessDiseaseName
    );
  }

  get selectedDiseaseEthnicityFairness(): FairnessResult[] {
    if (!this.selectedFairnessDiseaseName) {
      return [];
    }

    return (this.selectedStratum?.fairness?.['by_ethnicity'] || []).filter(
      result => result.disease === this.selectedFairnessDiseaseName
    );
  }

  private updateDiseaseSelection(): void {
    const diseaseStillAvailable = this.availableDiseases.some(
      disease => disease.disease === this.selectedDiseaseName
    );
  
    if (!diseaseStillAvailable) {
      this.selectedDiseaseName =
        this.availableDiseases[0]?.disease ?? '';
    }
  
    this.selectedFairnessDiseaseName = '';
    this.selectedFairnessAttribute = '';
  }

  onSexChange(event: Event): void {
    this.selectedSex = (event.target as HTMLSelectElement).value;
    this.updateDiseaseSelection();
  }
  
  onAgeGroupChange(event: Event): void {
    this.selectedAgeGroup = (event.target as HTMLSelectElement).value;
    this.updateDiseaseSelection();
  }
  
  onFeatureSetChange(event: Event): void {
    this.selectedFeatureSet = (event.target as HTMLSelectElement).value;
    this.updateDiseaseSelection();
  }

  toggleModelFactSection(section: string): void {
    this.expandedModelFactSection =
      this.expandedModelFactSection === section
        ? null
        : section;
  }

  onDiseaseChange(event: Event): void {
    this.selectedDiseaseName =
      (event.target as HTMLSelectElement).value;
  }

  onFairnessDiseaseChange(event: Event): void {
    this.selectedFairnessDiseaseName =
      (event.target as HTMLSelectElement).value;
  }

  get predictionHorizonLabel(): string {
    const horizon = this.modelCard?.training_data?.follow_up_horizon;
  
    if (!horizon) {
      return '';
    }
  
    const match = horizon.match(/^(\d+)\s+years?\b/i);
  
    return match ? `${match[1]}-year` : horizon;
  }  

  getFeatureSetLabel(featureSet: string): string {
    const labels: Record<string, string> = {
      srdc_poc: 'Clinical records',
      abacus_poc: 'Self-reported only'
    };
  
    return labels[featureSet] ?? featureSet;
  }
  
  getAgeGroupLabel(ageGroup: string): string {
    const labels: Record<string, string> = {
      under60: 'Under 60',
      '60plus': '60+',
      all: 'All ages (reference)'
    };
  
    return labels[ageGroup] ?? ageGroup;
  }  

  private get pipelineStrata(): ModelCardStratum[] {
    return Object.values(this.modelCardPipeline?.strata || {});
  }
  
  private get deployedStrata(): ModelCardStratum[] {
    return this.pipelineStrata.filter(
      stratum =>
        stratum.deployed === true &&
        this.supportedFeatureSets.includes(stratum.feature_set)
    );
  }

  private scaleToPercentage(
    value: number,
    minimum: number,
    maximum: number
  ): number {
    const clampedValue =
      Math.min(Math.max(value, minimum), maximum);

    return (
      (clampedValue - minimum) /
      (maximum - minimum)
    ) * 100;
  }

  private uniqueValues(values: string[]): string[] {
    return [...new Set(values)].sort();
  }

}