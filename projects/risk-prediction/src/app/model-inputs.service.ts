import {Injectable} from '@angular/core';
import {CdsHooksService} from 'cds-hooks';
import {SmartOnFhirService} from 'ng-smart-on-fhir';

/** A disease the risk can be calculated for (risk_prediction_diseases) */
export interface AvailableDisease {
  id: string;        // sent to risk_prediction (ML service disease name)
  name: string;
  group?: string;
}

/** The model input a question of the risk questionnaire answers (risk_prediction_diseases 'inputs') */
export interface QuestionModelInput {
  input: string;        // model input name
  type: 'numeric' | 'categorical';
  diseases: string[];   // diseases whose model uses it (ids of AvailableDisease)
  /** Range the model was trained on (patient's sex/age stratum); the model clips values outside it */
  min?: number;
  max?: number;
  unit?: string;
  /** UB feature category (blood_marker, urinalysis, anthropometry, ...) */
  category?: string;
  /** Disease ids for which this model input is required. */
  requiredBy: string[];
  /** Disease ids for which this model input is suggested. */
  suggestedBy: string[];
}

export interface RiskModelInfo {
  diseases: AvailableDisease[];
  /** By questionnaire linkId; empty when the ML service does not describe its inputs */
  questions: { [linkId: string]: QuestionModelInput };
  rangeSource?: string;
}

/** localStorage key of the diseases selected last (pre-selected on the disease page, mandatory inputs on the form) */
export const SELECTED_DISEASES_KEY = 'risk_prediction_selected_diseases';

/**
 * The diseases of the risk models and the questions the models use, from the risk_prediction_diseases CDS service
 * (which asks the ML service for the patient's sex/age stratum). Loaded once per patient.
 */
@Injectable({providedIn: 'root'})
export class ModelInputsService {
  private cache?: { patientId: string, info: Promise<RiskModelInfo> };

  constructor(private cds: CdsHooksService<any>, private sof: SmartOnFhirService) {}

  load(patient: fhir4.Patient): Promise<RiskModelInfo> {
    if (!this.cache || this.cache.patientId !== patient.id) {
      const info = this.fetch(patient);
      this.cache = {patientId: patient.id!, info};
      info.catch(() => this.cache = undefined);  // try again next time
    }
    return this.cache.info;
  }

  private async fetch(patient: fhir4.Patient): Promise<RiskModelInfo> {
    const client = await this.sof.getClient();
    const response = await this.cds.callService({
      serviceId: 'risk_prediction_diseases',
      language: 'en',
      // The CDS services read the patient's data with the app's FHIR access token
      fhirServer: client?.state?.serverUrl,
      fhirAuthorization: client?.state?.tokenResponse,
      context: {patientId: patient.id},
      prefetch: {patient}
    });
    const detail = response?.cards?.[0]?.detail;
    const json = detail ? JSON.parse(decodeHtml(detail)) : {};

    const questions: Record<string, QuestionModelInput> | undefined =
      json.inputs?.questions;

    if (!questions ||
        Object.keys(questions).length === 0 ||
        Object.values(questions).some(input =>
          !input ||
          !Array.isArray(input.requiredBy) ||
          !Array.isArray(input.suggestedBy)
        )) {
      throw new Error('Model input priorities are unavailable.');
    }

    return {
      diseases: json.diseases ?? [],
      questions,
      rangeSource: json.inputs?.rangeSource
    };
  }

  /** The diseases selected last, or undefined (none saved yet) */
  static loadSelection(): string[] | undefined {
    try {
      const saved = localStorage.getItem(SELECTED_DISEASES_KEY);
      return saved ? JSON.parse(saved) : undefined;
    } catch (e) {
      return undefined;
    }
  }

  static saveSelection(ids: string[]): void {
    try {
      localStorage.setItem(SELECTED_DISEASES_KEY, JSON.stringify(ids));
    } catch (e) {
      // ignore (storage not available)
    }
  }
}

/** The card detail is HTML-escaped JSON (mustache template) */
function decodeHtml(text: string): string {
  const textarea = document.createElement('textarea');
  textarea.innerHTML = text;
  return textarea.value;
}
