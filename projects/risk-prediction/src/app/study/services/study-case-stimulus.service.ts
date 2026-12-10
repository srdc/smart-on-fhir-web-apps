import {HttpClient} from '@angular/common/http';
import {Injectable} from '@angular/core';
import {Observable, forkJoin, from, of, throwError} from 'rxjs';
import {catchError, map, shareReplay, switchMap} from 'rxjs/operators';
import {WaterfallData} from '../../results/llm-models';
import {
  FrozenStudyCase,
  FrozenStudyCaseCatalog,
  StudyCaseStimulus
} from '../models/frozen-study-case';
import {getStudyCaseDefinition} from '../study-sequence.config';

export class FrozenStudyCaseIntegrityError extends Error {}

/** Immutable catalog boundary. A future backend catalog can replace this service unchanged by callers. */
@Injectable({providedIn: 'root'})
export class StudyCaseStimulusService {
  // The query string makes browsers skip copies cached before the server sent no-cache for JSON (v6 catalog)
  private readonly catalogUrl = 'assets/study/study_cases.json?cache=2';
  private readonly catalog$ = this.http.get<FrozenStudyCaseCatalog>(this.catalogUrl).pipe(
    switchMap(catalog => {
      this.validateCatalog(catalog);
      return from(this.sha256(this.canonicalizeWithoutHash(catalog))).pipe(map(hash => {
        if (hash !== catalog.contentHash) {
          throw new FrozenStudyCaseIntegrityError('Frozen Study catalog failed SHA-256 content validation.');
        }
        return catalog;
      }));
    }),
    shareReplay(1)
  );
  private readonly frozenCases = new Map<string, Observable<StudyCaseStimulus>>();

  constructor(private http: HttpClient) {}

  hasCatalogEntry(caseId: string): Observable<boolean> {
    return this.catalog$.pipe(
      map(catalog => Object.prototype.hasOwnProperty.call(catalog.cases, caseId)),
      catchError(error => throwError(() => this.integrityError('Frozen Study catalog could not be loaded.', error)))
    );
  }

  getCase(caseId: string): Observable<StudyCaseStimulus> {
    return this.catalog$.pipe(switchMap(catalog => {
      const studyCase = catalog.cases[caseId];
      if (!studyCase) {
        return throwError(() => new FrozenStudyCaseIntegrityError(
          `Canonical Study case '${caseId}' is missing from catalog '${catalog.catalogVersion}'. Contact the study technical team.`
        ));
      }
      const cached = this.frozenCases.get(caseId);
      if (cached) {
        return cached;
      }
      const loaded = this.loadFrozenCase(caseId, studyCase, catalog.catalogVersion)
        .pipe(shareReplay(1));
      this.frozenCases.set(caseId, loaded);
      return loaded;
    }), catchError(error => throwError(() => error instanceof FrozenStudyCaseIntegrityError
      ? error
      : this.integrityError('Frozen Study catalog could not be loaded.', error))));
  }

  private loadFrozenCase(
    requestedCaseId: string,
    value: FrozenStudyCase,
    catalogVersion: string
  ): Observable<StudyCaseStimulus> {
    return from(Promise.resolve(value)).pipe(
      switchMap(value => {
        this.validateCase(value, requestedCaseId);
        const assetRequests = value.studyOnly ? [] : value.prediction.results.flatMap(result => {
          const assets = value.explanationAssets[result.disease];
          return [
            this.http.get(assets.beeswarmImage, {responseType: 'blob'}),
            this.http.get(assets.beeswarmData)
          ];
        });
        return forkJoin({
          hash: from(this.sha256(this.canonicalizeWithoutHash(value))),
          // RxJS forkJoin([]) completes without emitting. Target-only WP6
          // cases intentionally have no beeswarm assets, but must still
          // proceed through the same hash/schema validation path.
          assets: assetRequests.length ? forkJoin(assetRequests) : of([])
        }).pipe(map(({hash, assets}) => {
          if (hash !== value.contentHash) {
            throw new FrozenStudyCaseIntegrityError(
              `Frozen Study case '${requestedCaseId}' failed SHA-256 content validation.`
            );
          }
          const emptyImage = !value.studyOnly && assets.some((asset, index) => index % 2 === 0 && asset instanceof Blob && !asset.size);
          if (emptyImage) {
            throw new FrozenStudyCaseIntegrityError(
              `Frozen Study case '${requestedCaseId}' references an empty beeswarm image.`
            );
          }
          return {source: 'frozen', case: value, catalogVersion} as const;
        }));
      }),
      catchError(error => throwError(() => error instanceof FrozenStudyCaseIntegrityError
        ? error
        : this.integrityError(`Frozen Study case '${requestedCaseId}' could not be loaded.`, error)))
    );
  }

  private validateCatalog(value: FrozenStudyCaseCatalog): FrozenStudyCaseCatalog {
    if (!value || value.schemaVersion !== 1 || !value.catalogVersion || !value.cases
        || typeof value.cases !== 'object' || Array.isArray(value.cases)
        || !value.integrity || value.integrity.algorithm !== 'SHA-256'
        || value.integrity.caseCount !== Object.keys(value.cases).length
        || !this.isSha256(value.contentHash)) {
      throw new FrozenStudyCaseIntegrityError('Frozen Study catalog has an invalid schema.');
    }
    for (const [caseId, studyCase] of Object.entries(value.cases)) {
      if (!/^[AB][1-4]$/.test(caseId) || studyCase?.caseId !== caseId || !this.isSha256(studyCase?.contentHash)) {
        throw new FrozenStudyCaseIntegrityError(`Frozen Study catalog entry '${caseId}' is invalid.`);
      }
    }
    return value;
  }

  private validateCase(value: FrozenStudyCase, requestedCaseId: string): void {
    const definition = getStudyCaseDefinition(requestedCaseId);
    if (!value || value.schemaVersion !== 1 || value.caseId !== requestedCaseId
        || !definition || value.condition !== definition.block
        || value.matchedPairId !== definition.matchedPairId
        || !value.patientProfile || value.patientProfile.resourceType !== 'Patient'
        || !this.validPatientSummary(value.patientSummary)
        || !value.questionnaireAnswers || typeof value.questionnaireAnswers !== 'object'
        || Array.isArray(value.questionnaireAnswers)
        || !value.targetDisease || !value.prediction?.results?.length
        || !this.validDisplayDiseases(value)
        || !this.validAssessmentConfig(value)
        || !value.prediction?.resolved_stratum
        || !value.predictionSnapshot || !Array.isArray(value.predictionSnapshot.expectedDiseases)
        || !value.predictionSnapshot.expectedDiseases.length
        || value.predictionSnapshot.expectedDiseases.some(disease => typeof disease !== 'string' || !disease)
        || !['complete', 'development-partial'].includes(value.predictionSnapshot.status)
        || !value.predictionSnapshot.source
        || !value.explanationAssets || typeof value.explanationAssets !== 'object'
        || Array.isArray(value.explanationAssets)
        || !value.integrity || value.integrity.algorithm !== 'SHA-256'
        || !Number.isFinite(value.integrity.shapTolerance) || value.integrity.shapTolerance < 0
        || !Number.isFinite(value.integrity.maxReconstructionError)
        || value.integrity.maxReconstructionError > value.integrity.shapTolerance
        || !Array.isArray(value.integrity.mappingWarnings)
        || !this.isSha256(value.contentHash)) {
      throw new FrozenStudyCaseIntegrityError(`Frozen Study case '${requestedCaseId}' has an invalid schema or identity.`);
    }
    const diseases = value.prediction.results.map(result => result.disease);
    const expectedDiseases = value.predictionSnapshot.expectedDiseases;
    const diseaseSet = new Set(diseases);
    const expectedDiseaseSet = new Set(expectedDiseases);
    const completeDiseaseSetIsExact = diseases.length === expectedDiseases.length
      && diseaseSet.size === diseases.length
      && expectedDiseaseSet.size === expectedDiseases.length
      && expectedDiseases.every(disease => diseaseSet.has(disease));
    if (!diseases.includes(value.targetDisease) || diseaseSet.size !== diseases.length
        || expectedDiseaseSet.size !== expectedDiseases.length
        || diseases.some(disease => !expectedDiseaseSet.has(disease))
        || (value.predictionSnapshot.status === 'complete' && !completeDiseaseSetIsExact)) {
      throw new FrozenStudyCaseIntegrityError(`Frozen Study case '${requestedCaseId}' has inconsistent prediction data.`);
    }
    for (const result of value.prediction.results) {
      const waterfall = result.plots?.['waterfall']?.waterfall_data;
      const assets = value.explanationAssets[result.disease];
      const shapTable = result.local_shap_table;
      const studyRawScore: number = value.studyOnly ? (result.prediction.raw_score ?? NaN) : result.prediction.risk_score;
      const rawExpectedValue: number = value.studyOnly ? ((waterfall as any)?.raw_expected_value_log_odds ?? NaN) : NaN;
      const rawOtherContribution: number = value.studyOnly
        ? ((waterfall as any)?.raw_other_features_log_odds ?? NaN) : (waterfall?.other_features_contribution ?? NaN);
      const rawMargin = Number.isFinite(studyRawScore) && studyRawScore > 0 && studyRawScore < 1
        ? Math.log((studyRawScore as number) / (1 - (studyRawScore as number))) : NaN;
      const rawShapSum = Array.isArray(shapTable)
        ? shapTable.reduce((sum, item) => sum + item.shap_value, 0) : NaN;
      const displayedRawShapSum = waterfall
        ? [...waterfall.top_positive_contributors, ...waterfall.top_negative_contributors]
          .reduce((sum, item) => sum + item.shap_value, 0) : NaN;
      if (!result.disease || !Number.isFinite(result.prediction?.risk_score)
          || (value.studyOnly ? !Number.isFinite(studyRawScore) : Math.abs(result.prediction.risk_score - waterfall.final_prediction) > 1e-6)
          || !this.validWaterfall(waterfall)
          || !Array.isArray(shapTable) || !shapTable.length
          || shapTable.some(item => !item || typeof item.feature_name !== 'string'
            || !Number.isFinite(item.shap_value)
            || !['observed', 'estimated', 'unknown'].includes(item.provenance))
          || (value.studyOnly
            ? !Number.isFinite(rawExpectedValue) || !Number.isFinite(rawOtherContribution)
              || Math.abs(rawExpectedValue + rawShapSum - rawMargin) > value.integrity.shapTolerance
              || Math.abs(rawExpectedValue + displayedRawShapSum + rawOtherContribution - rawMargin) > value.integrity.shapTolerance
            : Math.abs(waterfall.baseline_value + rawShapSum - (studyRawScore as number)) > value.integrity.shapTolerance
              || Math.abs(waterfall.baseline_value + displayedRawShapSum
                + waterfall.other_features_contribution - waterfall.final_prediction) > value.integrity.shapTolerance)
          || (!value.studyOnly && (!assets?.beeswarmImage?.startsWith('assets/beeswarm/')
            || !assets?.beeswarmData?.startsWith('assets/beeswarm/')))) {
        throw new FrozenStudyCaseIntegrityError(
          `Frozen Study case '${requestedCaseId}' has incomplete data for disease '${result.disease}'.`
        );
      }
    }
  }

  private validWaterfall(value: WaterfallData): boolean {
    return Number.isFinite(value.baseline_value) && Number.isFinite(value.final_prediction)
      && Array.isArray(value.top_positive_contributors) && Array.isArray(value.top_negative_contributors)
      && [...value.top_positive_contributors, ...value.top_negative_contributors].every(contributor =>
        !!contributor && typeof contributor.feature_name === 'string'
        && typeof contributor.display_name === 'string' && typeof contributor.is_imputed === 'boolean'
        && Number.isFinite(contributor.shap_value))
      && Number.isFinite(value.other_features_contribution) && Number.isInteger(value.num_other_features);
  }

  private validAssessmentConfig(value: FrozenStudyCase): boolean {
    const config = value.assessmentConfig;
    const result = value.prediction?.results?.find(item => item.disease === value.targetDisease);
    const waterfall = result?.plots?.['waterfall']?.waterfall_data;
    if (!config || !waterfall) return false;

    const contributors = [...waterfall.top_positive_contributors, ...waterfall.top_negative_contributors];
    const featureName = (item: any): string => item.feature_name;
    const contributorNames = new Set(contributors.map(featureName));
    const expectedP4 = waterfall.final_prediction > waterfall.baseline_value
      ? 'above' : waterfall.final_prediction < waterfall.baseline_value ? 'below' : 'about_same';
    // P1 and P2 mirror each other: a case asks P1 (upward) above the baseline, P2 (downward) below.
    const rankItem = expectedP4 === 'above' ? config.p1 : config.p2;
    if (!rankItem || (expectedP4 === 'above' ? config.p2 : config.p1)) return false;
    if (!config.p5?.feature || !contributorNames.has(config.p5.feature)
      || !rankItem.feature || !contributorNames.has(rankItem.feature)) return false;
    if (rankItem.correctAnswer !== rankItem.feature || config.p5.correctAnswer !== 'no'
      || !rankItem.options?.includes(rankItem.correctAnswer)
      || !rankItem.options?.includes('Cannot tell from this chart')
      || config.p3.correctAnswer !== 'reference_model_output'
      || config.p4.correctAnswer !== expectedP4) return false;
    if (new Set(rankItem.options).size !== rankItem.options.length
      || rankItem.excludedFeatures?.some(feature => rankItem.options?.includes(feature))
      || (rankItem.optionLabels && rankItem.options.some(option => option !== 'Cannot tell from this chart'
        && typeof rankItem.optionLabels?.[option] !== 'string'))) return false;

    const rank = rankItem.answerRank ?? 1;
    const rankedNames = (expectedP4 === 'above'
      ? waterfall.top_positive_contributors : waterfall.top_negative_contributors).map(featureName);
    if (rank < 1 || rank > rankedNames.length || rankItem.feature !== rankedNames[rank - 1]
      || JSON.stringify(rankItem.excludedFeatures ?? []) !== JSON.stringify(rankedNames.slice(0, rank - 1))) return false;

    // P5 (does this factor cause the increased risk?): the first measured upward factor ranked
    // below the second (the P1 rank); failing that, any measured upward factor but the second.
    const p1Rank = config.p1?.answerRank ?? 2;
    const positiveNames = waterfall.top_positive_contributors.map(featureName);
    const measuredUpward = (accept: (index: number) => boolean) => waterfall.top_positive_contributors
      .find((item, index) => accept(index) && item.is_imputed !== true)?.feature_name;
    const expectedP5 = measuredUpward(index => index >= p1Rank)
      ?? measuredUpward(index => index !== p1Rank - 1)
      ?? positiveNames[0];
    if (config.p5.feature !== expectedP5) return false;

    return this.validExplainabilityItems(value.assessmentConfig, waterfall);
  }

  /**
   * The chart-reasoning items (ids c2-c4, shown as C1-C3): structure, plus the answer keys that
   * follow unambiguously from the target waterfall.
   */
  private validExplainabilityItems(config: FrozenStudyCase['assessmentConfig'], waterfall: WaterfallData): boolean {
    const {c2, c3, c4} = config;
    if (!c2 || !c3 || !c4) return false;
    const nonEmpty = (text: unknown): boolean => typeof text === 'string' && text.trim().length > 0;
    if (![c2.prompt, c3.prompt, c4.prompt].every(nonEmpty)) return false;

    const positives = waterfall.top_positive_contributors;
    const contribution = (item: WaterfallData['top_positive_contributors'][number]): number =>
      item.display_contribution ?? item.shap_value;

    // c2: without the two largest factors in the direction of the prediction, is it still on the same side of the baseline?
    const finalPct = waterfall.final_prediction * 100;
    const baselinePct = waterfall.baseline_value * 100;
    const above = finalPct > baselinePct;
    const leading = (above ? positives : waterfall.top_negative_contributors).slice(0, 2);
    const withoutLeading = finalPct - leading.reduce((sum, item) => sum + contribution(item), 0);
    if (JSON.stringify(c2.leadingFeatures) !== JSON.stringify(leading.map(item => item.feature_name))
      || c2.correctAnswer !== ((withoutLeading > baselinePct) === above ? 'yes' : 'no')) return false;

    // c3: the two largest upward contributions against all downward contributions, in display points.
    const topTwoUp = positives.slice(0, 2).reduce((sum, item) => sum + contribution(item), 0);
    const allDown = -waterfall.top_negative_contributors.reduce((sum, item) => sum + contribution(item), 0);
    if (c3.correctAnswer !== (topTwoUp > allDown ? 'yes' : 'no')) return false;

    // c4: exactly three statements, one conceptual (protective or bar_meaning) and two about the chart's data.
    const statements = c4.statements;
    if (!Array.isArray(statements) || statements.length !== 3) return false;
    const ids = statements.map(statement => statement?.id);
    const conceptual = ['protective', 'bar_meaning'];
    const data = ['top_factors', 'other_features', 'feature_direction', 'risk_ratio'];
    if (new Set(ids).size !== 3
      || ids.filter(id => conceptual.includes(id)).length !== 1
      || ids.filter(id => data.includes(id)).length !== 2) return false;
    return statements.every(statement => nonEmpty(statement.text)
      && (statement.correctAnswer === 'true' || statement.correctAnswer === 'false'));
  }

  /** The diseases shown on the results page: the target first, each with a prediction. */
  private validDisplayDiseases(value: FrozenStudyCase): boolean {
    const shown = value.displayDiseases;
    const predicted = new Set((value.prediction?.results ?? []).map(result => result.disease));
    return Array.isArray(shown) && shown.length > 0 && shown[0] === value.targetDisease
      && new Set(shown).size === shown.length
      && shown.every(disease => typeof disease === 'string' && predicted.has(disease));
  }

  private validPatientSummary(value: FrozenStudyCase['patientSummary']): boolean {
    if (!value || typeof value !== 'object') return false;
    const panels = [
      value.conditionItems,
      value.symptomItems,
      value.medicationItems,
      value.familyItems,
      value.labItems,
      value.vitalItems,
      value.lifestyleItems,
      value.surveyItems
    ];
    if (panels.some(items => !Array.isArray(items)
      || items.some(item => !item || typeof item.primary !== 'string'))) {
      return false;
    }
    return Array.isArray(value.historyEvents) && value.historyEvents.every(event =>
      !!event && typeof event.id === 'string' && typeof event.kind === 'string'
      && typeof event.subtype === 'string' && typeof event.title === 'string'
      && typeof event.date === 'string' && typeof event.iconKey === 'string');
  }

  private canonicalizeWithoutHash(value: FrozenStudyCase | FrozenStudyCaseCatalog): string {
    const {contentHash: _contentHash, ...payload} = value;
    return JSON.stringify(this.sortKeys(payload));
  }

  private sortKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(item => this.sortKeys(item));
    if (value && typeof value === 'object') {
      return Object.keys(value as object).sort().reduce<Record<string, unknown>>((result, key) => {
        result[key] = this.sortKeys((value as Record<string, unknown>)[key]);
        return result;
      }, {});
    }
    return value;
  }

  private async sha256(value: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  }

  private isSha256(value: string): boolean {
    return /^[a-f0-9]{64}$/.test(value ?? '');
  }

  private integrityError(message: string, cause: unknown): FrozenStudyCaseIntegrityError {
    console.error(message, cause);
    return new FrozenStudyCaseIntegrityError(`${message} Contact the study technical team.`);
  }
}
