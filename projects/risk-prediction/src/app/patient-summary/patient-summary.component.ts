import { Component, OnDestroy, OnInit } from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {ActivatedRoute, Router} from '@angular/router';
import { SmartOnFhirService } from 'ng-smart-on-fhir';
import { HealthCardProfile, HealthCardProfileService, IpsDocumentService } from 'common';
import format from 'date-fns/format';
import isValid from 'date-fns/is_valid';
import {firstValueFrom} from 'rxjs';
import {StudyCaseStimulusService} from '../study/services/study-case-stimulus.service';
import {PatientSummaryItem, PatientSummarySnapshot} from './patient-summary.models';
import {PatientSummaryShellService} from './patient-summary-shell.service';
import {StudyProgressService} from '../study/services/study-progress.service';

interface StudyPatientSummaryFile {
  schemaVersion: number;
  cases: Record<string, {
    patientId: string;
    sourceCaseContentHash: string;
    patientSummary: PatientSummarySnapshot;
    fhirBundle?: {entry?: Array<{resource?: any}>};
  }>;
}

interface SummaryItem extends PatientSummaryItem {
  data?: unknown;         // the QuestionnaireResponse of survey items
}

@Component({
  selector: 'rp-patient-summary',
  templateUrl: './patient-summary.component.html',
  styleUrls: ['./patient-summary.component.scss']
})
export class PatientSummaryComponent implements OnInit, OnDestroy {
  // Raw FHIR
  patient?: fhir4.Patient;

  // Panels
  conditionItems:  SummaryItem[] = [];
  allergyItems:    SummaryItem[] = [];
  // frozen study cases (their patient summary snapshot has symptoms)
  symptomItems:    SummaryItem[] = [];
  medicationItems: SummaryItem[] = [];
  familyItems:     SummaryItem[] = [];
  labItems:        SummaryItem[] = [];
  vitalItems:      SummaryItem[] = [];
  lifestyleItems:  SummaryItem[] = [];
  surveyItems:     SummaryItem[] = [];
  historyEvents?: import('./history/history.types').HistoryEvent[];

  readonly isStudyCaseSummary: boolean;
  readonly continueRoute: string | any[];
  readonly studyCaseId: string | null;
  studyContinueError: string | null = null;
  studySummaryError: string | null = null;
  studySummaryReady = false;
  private studyQuestionnaire?: fhir4.Questionnaire;
  studyContinuePending = false;

  // Paging states
  itemsPerPage = 10;

  conditionPage = 1;
  allergyPage   = 1;
  medicationPage= 1;
  familyPage    = 1;
  vitalPage     = 1;
  labPage       = 1;
  lifestylePage = 1;
  surveyPage    = 1;


  // Sharing (IPS download / SMART Health Card)
  healthCardProfiles: HealthCardProfile[] = [];  // empty when the FHIR server does not support $health-cards-issue
  ipsLoading = false;
  /** Create Smart Health Card dialog (app-share-health-card-dialog) */
  shareDialogOpen = false;
  sharingError?: string;

  private static readonly DATE_FMT = 'DD/MM/YYYY';
  private questionnaires: { [ref: string]: fhir4.Questionnaire }|undefined;

  /** Questionnaire response shown in the dialog ("See response" of a survey item) */
  selectedResponse?: fhir4.QuestionnaireResponse;
  selectedQuestionnaire?: fhir4.Questionnaire;

  constructor(
    private http: HttpClient,
    private sof: SmartOnFhirService,
    private ipsDocuments: IpsDocumentService,
    private healthCardProfileService: HealthCardProfileService,
    private route: ActivatedRoute,
    private router: Router,
    private studyCases: StudyCaseStimulusService,
    private summaryShell: PatientSummaryShellService,
    private studyProgress: StudyProgressService
  ) {
    this.isStudyCaseSummary = this.route.snapshot.data['studyCaseSummary'] === true;
    const caseId = this.route.snapshot.paramMap.get('caseId');
    this.studyCaseId = caseId;
    this.continueRoute = this.isStudyCaseSummary && caseId
      ? ['/study/cases', caseId, 'form']
      : '/form';
  }

  continueStudyCase(): void {
    if (!this.isStudyCaseSummary || !this.studyCaseId ||
        this.studyContinuePending || !this.studySummaryReady) return;
    this.studyContinuePending = true;
    this.studyContinueError = null;
    this.studyProgress.beginForm(this.studyCaseId).subscribe({
      next: () => void this.router.navigate(
        ['/study/cases', this.studyCaseId, 'form'],
        {replaceUrl: true}
      ),
      error: error => {
        this.studyContinuePending = false;
        this.studyContinueError = this.studyProgress.participantFacingError(error, 'Case setup transition');
      }
    });
  }

  async ngOnInit(): Promise<void> {
    this.healthCardProfileService.profiles().then(profiles => this.healthCardProfiles = profiles);
    try {
      if (this.isStudyCaseSummary) {
        const caseId = this.route.snapshot.paramMap.get('caseId');
        if (!caseId) throw new Error('Study case summary route is missing caseId.');
        const stimulus = await firstValueFrom(this.studyCases.getCase(caseId));
        this.patient = stimulus.case.patientProfile;
        const summaryFile = await firstValueFrom(
          this.http.get<StudyPatientSummaryFile>(
            'assets/study/study_patient_summaries.json?cache=1'
          )
        );

        const entry = summaryFile?.cases?.[caseId];
        const patientId = stimulus.case.prediction.patient_id;

        if (
          summaryFile.schemaVersion !== 1 ||
          !entry ||
          entry.patientId !== patientId ||
          entry.patientId !== this.patient?.id ||
          entry.sourceCaseContentHash !== stimulus.case.contentHash
        ) {
          throw new Error(
            `Study Patient Summary does not match case ${caseId}.`
          );
        }

        const snapshot = entry.patientSummary;

        const panels: (keyof PatientSummarySnapshot)[] = [
          'conditionItems',
          'symptomItems',
          'medicationItems',
          'familyItems',
          'labItems',
          'vitalItems',
          'lifestyleItems',
          'surveyItems',
          'historyEvents'
        ];

        if (!snapshot || panels.some(panel => !Array.isArray(snapshot[panel]))) {
          throw new Error(
            `Study Patient Summary is incomplete for case ${caseId}.`
          );
        }
        const resources = (entry.fhirBundle?.entry ?? [])
          .map(item => item.resource)
          .filter(Boolean);

        const questionnaires = resources.filter(
          resource => resource.resourceType === 'Questionnaire'
        );
        const responses = resources.filter(
          resource => resource.resourceType === 'QuestionnaireResponse'
        );

        if (questionnaires.length !== 1 || responses.length !== 1) {
          throw new Error(
            `Study case ${caseId} must contain exactly one Questionnaire and QuestionnaireResponse.`
          );
        }

        const questionnaire = questionnaires[0] as fhir4.Questionnaire;
        const response = responses[0] as fhir4.QuestionnaireResponse;

        if (
          response.subject?.reference !== `Patient/${patientId}` ||
          !Array.isArray(questionnaire.item) ||
          !Array.isArray(response.item) ||
          questionnaire.resourceType !== 'Questionnaire' ||
          response.resourceType !== 'QuestionnaireResponse'
        ) {
          throw new Error(
            `Study Questionnaire resources are invalid for case ${caseId}.`
          );
        }

        this.studyQuestionnaire = questionnaire;

        this.conditionItems = this.presentFrozenItems(snapshot.conditionItems);
        this.symptomItems = this.presentFrozenItems(snapshot.symptomItems);
        this.medicationItems = this.presentFrozenItems(snapshot.medicationItems);
        this.familyItems = this.presentFrozenItems(snapshot.familyItems);
        this.labItems = this.presentFrozenItems(snapshot.labItems);
        this.vitalItems = this.presentFrozenItems(snapshot.vitalItems);
        // Study display only: hide raw ordinal model codes.
        // Preserve the underlying patient data and prediction inputs.
        this.lifestyleItems = this.presentFrozenItems(
          snapshot.lifestyleItems.filter(
            item => !/\bordinal\b/i.test(item.secondary ?? '')
          )
        );
        this.surveyItems = [{
          primary: questionnaire.title || 'Patient Questionnaire',
          linkLabel: 'See response',
          linkHref: '#',
          data: response
        }];
        this.historyEvents = snapshot.historyEvents;
        const frozenAge = Number(stimulus.case.questionnaireAnswers['21003']);
        this.summaryShell.setStudyPatient(this.patient, frozenAge);
        this.studySummaryReady = true;
        return;
      }

      // 1) Patient
      this.patient = await this.sof.getPatient();
      const subjectRef = this.patient?.id ? `Patient/${this.patient.id}` : undefined;
      const patientId  = this.patient?.id;

      // 2) Latest Visit
      const lastVisit = subjectRef ? await this.fetchLastVisit(subjectRef) : '';

      // 3) Parallel resource fetches
      let conditionsB: fhir4.Bundle<fhir4.Condition> | undefined;
      let allergiesB:  fhir4.Bundle<fhir4.AllergyIntolerance> | undefined;
      let medsB:
        fhir4.Bundle<fhir4.MedicationStatement | fhir4.MedicationRequest>
        | undefined;
      let famB:        fhir4.Bundle<fhir4.FamilyMemberHistory> | undefined;
      let vitalsB:     fhir4.Bundle<fhir4.Observation> | undefined;
      let labsB:       fhir4.Bundle<fhir4.Observation> | undefined;
      let lifestyleB:  fhir4.Bundle<fhir4.Observation> | undefined;
      let surveyB:     fhir4.Bundle<fhir4.QuestionnaireResponse> | undefined;

      if (subjectRef && patientId) {
        const results = await Promise.allSettled([
          this.sof.search<fhir4.Condition>('Condition', { patient: subjectRef }),
          this.fetchMedications(patientId),
          this.sof.search<fhir4.FamilyMemberHistory>('FamilyMemberHistory', { patient: patientId, _count: 50 }),
          this.sof.search<fhir4.Observation>('Observation', { patient: subjectRef, category: 'vital-signs',   _count: 50, _sort: '-date' }),
          this.sof.search<fhir4.Observation>('Observation', { patient: subjectRef, category: 'laboratory',    _count: 50, _sort: '-date' }),
          this.sof.search<fhir4.Observation>('Observation', { patient: subjectRef, category: 'social-history', _count: 50, _sort: '-date' }),
          this.safeQRSearch(patientId),
          this.sof.search<fhir4.AllergyIntolerance>('AllergyIntolerance', { patient: subjectRef, _count: 50 })
        ]);

        if (results[0].status === 'fulfilled') conditionsB = results[0].value;
        if (results[1].status === 'fulfilled') medsB       = results[1].value;
        if (results[2].status === 'fulfilled') famB        = results[2].value;
        if (results[3].status === 'fulfilled') vitalsB     = results[3].value;
        if (results[4].status === 'fulfilled') labsB       = results[4].value;
        if (results[5].status === 'fulfilled') lifestyleB  = results[5].value as any;
        if (results[6].status === 'fulfilled') surveyB     = results[6].value as any;
        if (results[7].status === 'fulfilled') allergiesB  = results[7].value as any;
      }

      // 4) Transform FHIR -> UI inputs
      this.conditionItems = this.buildConditionItems(conditionsB);
      this.allergyItems   = this.buildAllergyItems(allergiesB);
      this.medicationItems= this.buildMedicationItems(medsB);
      this.familyItems    = this.buildFamilyItems(famB);

      this.vitalItems     = this.buildObservationItems('vitals', vitalsB);
      this.labItems       = this.buildObservationItems('labs',   labsB);

      this.lifestyleItems = this.buildLifestyleItems(lifestyleB);
      this.surveyItems    = this.buildSurveyItems(surveyB);
    } catch (err) {
      console.error('Error loading FHIR data', err);
      if (this.isStudyCaseSummary) {
        this.studySummaryError =
          'The Study Patient Summary could not be loaded or verified. ' +
          'Please contact the study technical team.';
      }
      this.conditionItems  = [];
      this.allergyItems    = [];
      this.medicationItems = [];
      this.familyItems     = [];
      this.vitalItems      = [];
      this.labItems        = [];
      this.lifestyleItems  = [];
      this.surveyItems     = [];
    }
  }

  /** Build the International Patient Summary of the patient and download it as a FHIR document Bundle */
  async downloadIPS(): Promise<void> {
    if (!this.patient) return;
    this.ipsLoading = true;
    this.sharingError = undefined;
    try {
      const ips = await this.ipsDocuments.generate(this.patient);
      this.ipsDocuments.download(ips, `IPS-${this.patient.id}.json`);
    } catch (err) {
      console.error('IPS could not be generated', err);
      this.sharingError = 'The patient summary (IPS) could not be generated.';
    } finally {
      this.ipsLoading = false;
    }
  }

  ngOnDestroy(): void {
    if (this.isStudyCaseSummary) this.summaryShell.clearStudyPatient();
  }

  private presentFrozenItems(items: PatientSummaryItem[]): PatientSummaryItem[] {
    return items.map(item => ({
      ...item,
      secondary: this.formatFrozenSecondary(item.primary, item.secondary),
      source: undefined
    }));
  }

  private formatFrozenSecondary(label: string, secondary?: string): string | undefined {
    if (!secondary) return secondary;
    const match = secondary.match(/^(-?\d+(?:\.\d+)?)(.*)$/);
    if (!match) return secondary;

    const decimals: Record<string, number> = {
      'Age': 0,
      'Pulse': 0,
      'BMI': 2,
      'Standing height': 1,
      'Waist circumference': 1,
      'Hip circumference': 1,
      'Systolic blood pressure': 1,
      'Diastolic blood pressure': 1,
      'Sleep duration': 1
    };
    const precision = decimals[label] ?? 2;
    const value = Number(match[1]);
    if (!Number.isFinite(value)) return secondary;
    const displayed = label === 'Age' ? Math.floor(value).toString() : value.toFixed(precision);
    return `${displayed}${match[2]}`;
  }

  /** Latest Encounter fetch */
  private async fetchLastVisit(subject: string): Promise<string> {
    try {
      const b = await this.sof.search<fhir4.Encounter>('Encounter', {
        patient: subject,
        _sort: '-date',
        _count: 1
      });

      const e = b?.entry?.[0]?.resource as fhir4.Encounter | undefined;
      const d = e?.period?.start ?? e?.period?.end ?? e?.meta?.lastUpdated ?? '';

      // format DD/MM/YYYY
      return d ? this.formatDate(d as string) : '';
    } catch {
      return '';
    }
  }

  /** Decide per-item source */
  private resolveSourceFor(r: { meta?: fhir4.Meta }): { source: string } {
    const isPatientGen = /patient-generated|patient|abacus/i.test(r.meta?.source || '')

    return isPatientGen
      ? { source: 'Patient' }
      : { source: 'EHR' };
  }

  private async fetchMedications(patientId: string) {
    try {
      return await this.sof.search<fhir4.MedicationStatement>(
        'MedicationStatement',
        { patient: 'Patient/' + patientId, _count: 50 }
      );
    } catch (e: any) {
      if (e?.status === 404) {
        return await this.sof.search<fhir4.MedicationRequest>(
          'MedicationRequest',
          { patient: 'Patient/' + patientId, _count: 50 }
        );
      }
      throw e;
    }
  }

  private medName(r: fhir4.MedicationStatement | fhir4.MedicationRequest): string {
    const cc = (r as any).medicationCodeableConcept;
    const ref = (r as any).medicationReference;

    const byCC =
      cc?.coding?.[0]?.display ??
      cc?.text;

    const byRef =
      ref?.display;

    const name = (byCC || byRef || '').trim();
    return name || 'Medication';
  }

  private cleanTxt(s?: string): string {
    if (!s) return '';
    return s
      .replace(/\b(Print|Historical Med)\b/gi, '') // vendor noise
      .replace(/\s*,\s*,+/g, ', ')                 // double commas
      .replace(/\s{2,}/g, ' ')                     // extra spaces
      .replace(/\s*,\s*$/,'')                      // trailing comma
      .trim();
  }

  private fmtDosePart(d?: fhir4.Dosage): string {
    if (!d) return '';

    if (d.text) return this.cleanTxt(d.text);

    const parts: string[] = [];

    const dr = d.doseAndRate?.[0];
    const dq = (d as any).doseQuantity || dr?.doseQuantity;
    if (dq?.value !== undefined) {
      parts.push(`${dq.value}${dq.unit ? ' ' + dq.unit : ''}`);
    }

    const routeDisp =
      d.route?.coding?.[0]?.display || d.route?.text;
    if (routeDisp) parts.push(routeDisp);

    const t = d.timing;
    const rep = t?.repeat;
    if (rep?.frequency && rep?.period && rep?.periodUnit) {
      parts.push(`${rep.frequency} × ${rep.period} per ${rep.periodUnit}`);
    }

    return this.cleanTxt(parts.filter(Boolean).join(', '));
  }

  private medDate(r: fhir4.MedicationStatement | fhir4.MedicationRequest): string | undefined {
    const raw =
      (r as fhir4.MedicationStatement).effectiveDateTime as string ||
      (r as fhir4.MedicationStatement).effectivePeriod?.start as string ||
      (r as fhir4.MedicationStatement).dateAsserted as string ||
      (r as fhir4.MedicationRequest).authoredOn as string ||
      '';
    return raw ? this.formatDate(raw) : undefined;
  }

  private safeQRSearch(patientId: string): Promise<fhir4.Bundle<fhir4.QuestionnaireResponse> | undefined> {
    return this.sof
      .search<fhir4.QuestionnaireResponse|fhir4.Questionnaire>('QuestionnaireResponse', { patient: patientId, _count: 50, _include: '*' })
      .then(response => {
        this.questionnaires = response.entry?.filter(entry => entry.resource?.resourceType === 'Questionnaire')
          .map(entry => <fhir4.Questionnaire>entry.resource)
          .reduce((o, q) => {
            o['Questionnaire/' + q.id] = q
            return o;
          }, {} as {[ref: string]: fhir4.Questionnaire})
        response.entry = response.entry?.filter(entry => entry.resource?.resourceType === 'QuestionnaireResponse')
        return <fhir4.Bundle<fhir4.QuestionnaireResponse>>response;
      })
      .catch((e: any) => {
        if (e?.status === 403 || e?.status === 404) return undefined;
        throw e;
      });
  }

  /** ---------- Helpers for Observations ---------- */

  /** Stable key per observation; prefer code, then display, then text */
  private obsKey(o: fhir4.Observation): string {
    return (
      o.code?.coding?.[0]?.code ??
      o.code?.coding?.[0]?.display ??
      o.code?.text ??
      ''
    ).trim().toLowerCase();
  }

  /** Compact value formatter used by vitals/labs/lifestyle */
  private fmtObsValue(o: fhir4.Observation): string {
    const q = o.valueQuantity;
    if (q && (q.value !== undefined || q.unit)) {
      const v = (q.value ?? '').toString();
      const u = q.unit || q.code || q.system || '';
      return [v, u].filter(Boolean).join(' ');
    }
    return (
      o.valueString ??
      o.valueCodeableConcept?.coding?.[0]?.display ??
      o.valueCodeableConcept?.text ??
      ''
    );
  }

  /** Format date string as DD/MM/YYYY */
  private formatDate(dateStr?: string): string {
    // if (!dateStr) return '';
    //
    // const date = new Date(dateStr);
    //
    // return isValid(date)
    //   ? format(date, 'dd/MM/yyyy')
    //   : '';
    return dateStr || '';
  }

  /** ---------- Builders ---------- */

  private isSymptom(c: fhir4.Condition) {
    const cats = c.category?.flatMap(cat => cat.coding ?? []) ?? [];
    const catHit = cats.some(cd =>
      /symptom|complaint/i.test(cd.code || '') || /symptom|complaint/i.test(cd.display || '')
    );
    const codeTxt = (c.code?.text || c.code?.coding?.[0]?.display || '').toLowerCase();
    return catHit || /pain|ache|cough|fever|toothache|back pain|symptom/.test(codeTxt);
  };

  private buildConditionItems(bundle?: fhir4.Bundle<fhir4.Condition>): PatientSummaryItem[] {
    const entries = bundle?.entry ?? [];
    if (!entries.length) return [];
    return entries
      .map(e => e.resource as fhir4.Condition)
      .filter(c => !this.isSymptom(c))
      .map(c => {
      const primary =
        c?.code?.coding?.[0]?.display ?? c?.code?.text ?? 'Unknown Condition';
      const secondary =
        c?.clinicalStatus?.coding?.[0]?.code ??
        c?.verificationStatus?.coding?.[0]?.code ??
        c?.code?.coding?.[0]?.code ??
        undefined;
      const date = c?.recordedDate ? this.formatDate(c.recordedDate) : undefined;
      const { source } = this.resolveSourceFor(c || {});
      return { primary, secondary, date, source };
    });
  }

  private buildAllergyItems(bundle?: fhir4.Bundle<fhir4.AllergyIntolerance>): SummaryItem[] {
    const entries = bundle?.entry ?? [];
    if (!entries.length) return [];
    return entries
      .map(e => e.resource as fhir4.AllergyIntolerance)
      .filter(a => a?.resourceType === 'AllergyIntolerance'
        && !a.verificationStatus?.coding?.some(cd => cd.code === 'entered-in-error'))
      .map(a => {
        const primary = a.code?.coding?.[0]?.display ?? a.code?.text ?? 'Unknown Allergy';
        // reaction manifestations, otherwise criticality / clinical status
        const manifestations = (a.reaction ?? [])
          .flatMap(r => r.manifestation ?? [])
          .map(m => m.coding?.[0]?.display ?? m.text)
          .filter((m): m is string => !!m);
        const secondary = manifestations.length
          ? manifestations.join(', ')
          : (a.criticality ? `criticality: ${a.criticality}` : a.clinicalStatus?.coding?.[0]?.code);
        const d = a.recordedDate ?? a.onsetDateTime ?? '';
        const date = d ? this.formatDate(d) : undefined;
        const { source } = this.resolveSourceFor(a || {});
        return { primary, secondary, date, source };
      });
  }

  private buildMedicationItems(
    bundle?: fhir4.Bundle<fhir4.MedicationStatement | fhir4.MedicationRequest>
  ): PatientSummaryItem[] {
    const entries = bundle?.entry ?? [];
    if (!entries.length) return [];

    return entries.map(e => {
      const r = e.resource as fhir4.MedicationStatement | fhir4.MedicationRequest;

      const primary = this.medName(r);

      // dosage: MedicationStatement.dosage[] OR MedicationRequest.dosageInstruction[]
      const d1 = (r as fhir4.MedicationStatement).dosage?.[0];
      const d2 = (r as fhir4.MedicationRequest).dosageInstruction?.[0] as fhir4.Dosage | undefined;
      const secondaryRaw = this.fmtDosePart(d1 || d2);
      const secondary = this.cleanTxt(secondaryRaw) || undefined;

      const date = this.medDate(r);

      const { source } = this.resolveSourceFor(r || {});
      return { primary, secondary, date, source };
    });
  }

  private buildFamilyItems(bundle?: fhir4.Bundle<fhir4.FamilyMemberHistory>): PatientSummaryItem[] {
    const entries = bundle?.entry ?? [];
    if (!entries.length) return [];
    return entries.map(e => {
      const f = e.resource as fhir4.FamilyMemberHistory;
      const relation = f.relationship?.coding?.[0]?.display ?? f.relationship?.text ?? 'Relative';
      const cond = f.condition?.[0];
      const condName =
        cond?.code?.coding?.[0]?.display ?? cond?.code?.text ?? 'Condition';
      const primary = condName;
      const secondary = relation + (cond?.onsetString ? ` — ${cond.onsetString}` : '');
      const raw = (f.meta?.lastUpdated as string) ?? '';
      const date = raw ? this.formatDate(raw) : undefined;
      const { source } = this.resolveSourceFor(f || {});
      return { primary, secondary, date, source };
    });
  }

  private buildObservationItems(
    kind: 'vitals' | 'labs',
    bundle?: fhir4.Bundle<fhir4.Observation>
  ): PatientSummaryItem[] {
    const entries = bundle?.entry ?? [];
    if (!entries.length) return [];

    const seen = new Set<string>();
    const out: PatientSummaryItem[] = [];

    for (const e of entries) {
      const o = e.resource as fhir4.Observation;
      const key = this.obsKey(o);
      if (!key || seen.has(key)) continue;  // keep only the newest observation per key
      seen.add(key);

      const primary =
        o.code?.coding?.[0]?.display ??
        o.code?.text ??
        (kind === 'vitals' ? 'Vital' : 'Lab');

      const secondary = this.fmtObsValue(o) || undefined;

      const d =
        (o.effectiveDateTime as string) ??
        (o.effectivePeriod?.start as string) ??
        (o.issued as string) ??
        '';
      const date = d ? this.formatDate(d) : undefined;

      const { source } = this.resolveSourceFor(o || {});
      out.push({ primary, secondary, date, source });
    }

    return out;
  }

  private buildLifestyleItems(bundle?: fhir4.Bundle<fhir4.Observation>): PatientSummaryItem[] {
    const entries = bundle?.entry ?? [];
    if (!entries.length) return [];

    const wanted = /steps|sleep|alcohol|smoking|tobacco|cigarette|drink|exercise|activity/i;

    const seen = new Set<string>();
    const out: PatientSummaryItem[] = [];

    for (const e of entries) {
      const o = (e.resource as fhir4.Observation);
      const name = o.code?.coding?.[0]?.display || o.code?.text || '';
      if (!wanted.test(name)) continue;

      const key = this.obsKey(o);
      if (!key || seen.has(key)) continue; // newest-first; keep first per key
      seen.add(key);

      const primary =
        o.code?.coding?.[0]?.display ?? o.code?.text ?? 'Lifestyle';

      const secondary = this.fmtObsValue(o) || undefined;

      const d =
        (o.effectiveDateTime as string) ??
        (o.effectivePeriod?.start as string) ??
        (o.issued as string) ??
        '';
      const date = d ? this.formatDate(d) : undefined;

      const { source } = this.resolveSourceFor(o || {});
      out.push({ primary, secondary, date, source });
    }

    return out;
  }

  private buildSurveyItems(bundle?: fhir4.Bundle<fhir4.QuestionnaireResponse>): SummaryItem[] {
    const entries = bundle?.entry ?? [];
    if (!entries.length) return [];

    const titleFrom = (qr: fhir4.QuestionnaireResponse) => {
      const q = qr.questionnaire as string | undefined;
      if (q && this.questionnaires && this.questionnaires[q]?.title) {
        return <string>this.questionnaires[q].title;
      }
      return 'Questionnaire';
    };

    // Keep only the newest per questionnaire
    const seen = new Set<string>();
    const out: SummaryItem[] = [];

    for (const e of entries) {
      const qr = e.resource as fhir4.QuestionnaireResponse;
      const canonical = (qr.questionnaire as string) || titleFrom(qr); // stable key
      const key = (canonical || '').toLowerCase();
      if (!key || seen.has(key)) continue;  // already have the newest for this questionnaire
      seen.add(key);

      const primary = titleFrom(qr);
      const raw =
        (qr.authored as string) ||
        (qr.meta?.lastUpdated as string) ||
        '';
      const date = raw ? this.formatDate(raw) : undefined;

      const { source } = this.resolveSourceFor(qr || {});
      out.push({
        primary,
        date,
        source,
        linkLabel: 'See response',  // opens the response dialog (openResponse)
        linkHref: e.fullUrl || '#',
        data: qr
      });
    }

    return out;
  }

  /** Opens the questionnaire response dialog of a survey item ("See response") */
  openResponse(item: { data?: unknown }): void {
    const qr = item.data as fhir4.QuestionnaireResponse | undefined;
    if (qr?.resourceType !== 'QuestionnaireResponse') return;
    if (this.isStudyCaseSummary && this.studyQuestionnaire) {
      // Clean display labels in a copy; do not modify the FHIR resource.
      const displayQuestionnaire = structuredClone(this.studyQuestionnaire);

      const cleanLabels = (items: fhir4.QuestionnaireItem[]): void => {
        for (const question of items) {
          if (['decimal', 'integer'].includes(question.type) && question.text) {
            question.text = question.text.replace(/\s+0\.0$/, '');
          }
          if (question.item?.length) {
            cleanLabels(question.item);
          }
        }
      };

      cleanLabels(displayQuestionnaire.item ?? []);
      this.selectedQuestionnaire = displayQuestionnaire;
    } else {
      this.selectedQuestionnaire = this.questionnaireFor(qr);
    }

    this.selectedResponse = qr;
  }

  closeResponse(): void {
    this.selectedResponse = undefined;
    this.selectedQuestionnaire = undefined;
  }

  /** The included questionnaire answered by the response: referenced by id, or by its canonical URL */
  private questionnaireFor(qr: fhir4.QuestionnaireResponse): fhir4.Questionnaire | undefined {
    const ref = qr.questionnaire;
    if (!ref || !this.questionnaires) return undefined;
    const [url, version] = ref.split('|');
    return this.questionnaires[ref] || Object.values(this.questionnaires)
      .find(q => q.url === url && (!version || q.version === version))
      || this.questionnaires['Questionnaire/' + url.split('/').pop()];
  }

  /** Build full name if name.text missing */
  private buildHumanName(p: fhir4.Patient): string {
    const given = p.name?.[0]?.given?.join(' ') ?? '';
    const family = p.name?.[0]?.family ?? '';
    return `${given} ${family}`.trim();
  }

  /** Calculate age safely */
  private calculateAge(birthDate?: string): string {
    if (!birthDate) return '';
    const dob = new Date(birthDate);
    if (Number.isNaN(dob.getTime())) return '';
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const m = today.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
    return `${age} years`;
  }
}
