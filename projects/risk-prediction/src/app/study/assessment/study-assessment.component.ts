import {Component, ElementRef, OnDestroy, OnInit} from '@angular/core';
import {ActivatedRoute, Router} from '@angular/router';
import {Observable, of, Subject} from 'rxjs';
import {debounceTime, takeUntil} from 'rxjs/operators';
import {
  StudyAssessmentAnswers,
  StudyAssessmentItemTiming,
  StudyBlockId
} from '../models/study-case-progress';
import {StudyProgressService} from '../services/study-progress.service';
import {StudyCaseStimulusService} from '../services/study-case-stimulus.service';
import {FrozenStudyCase} from '../models/frozen-study-case';
import {assignedCasePosition, studySection, StudySectionMetadata} from '../study-section.config';
import {
  CANNOT_TELL_FROM_CHART,
  STUDY_ASSESSMENT_CONFIDENCE_QUESTION,
  STUDY_ASSESSMENT_QUESTIONS,
  STUDY_STATEMENT_OPTIONS,
  StudyAssessmentQuestion,
  StudyAssessmentQuestionId
} from './study-assessment-questions';

type SingleAnswerId = 'p1' | 'p2' | 'p3' | 'p4' | 'p5' | 'c2' | 'c3';

interface AssessmentFormValue {
  p1: string;
  p2: string;
  p3: string | null;
  p4: string | null;
  p5: string | null;
  c2: string | null;
  c3: string | null;
  c4: Record<string, string>;
  s1: number | null;
}

const SINGLE_ANSWER_IDS: readonly SingleAnswerId[] = ['p1', 'p2', 'p3', 'p4', 'p5', 'c2', 'c3'];

@Component({
  selector: 'app-study-assessment',
  templateUrl: './study-assessment.component.html',
  styleUrls: ['./study-assessment.component.scss']
})
export class StudyAssessmentComponent implements OnInit, OnDestroy {
  questions: StudyAssessmentQuestion[] = [...STUDY_ASSESSMENT_QUESTIONS];
  readonly confidenceQuestion = STUDY_ASSESSMENT_CONFIDENCE_QUESTION;
  readonly statementOptions = STUDY_STATEMENT_OPTIONS;

  caseId: string | null = null;
  /** The case and its explanation stay visible next to the questions (open-book assessment). */
  frozenCase: FrozenStudyCase | null = null;
  studyCondition: StudyBlockId | null = null;
  error: string | null = null;
  draftError: string | null = null;
  submissionError: string | null = null;
  caseCompleted = false;
  completionDestination: string[] | null = null;
  completionSection: StudySectionMetadata | null = null;
  completionCaseNumber = 1;
  completionTotalCases = 1;
  submitted = false;
  touchedQuestions = new Set<StudyAssessmentQuestionId>();
  answers: AssessmentFormValue = this.emptyAnswers();
  itemTimings: Record<string, StudyAssessmentItemTiming> = {};

  private readonly draftChanges = new Subject<void>();
  private readonly destroy$ = new Subject<void>();
  private assessmentReady = false;
  private timingStarted = false;
  private formReadyAt: number | null = null;
  private logoutFlushStarted = false;
  private unregisterLogoutFlusher: (() => void) | null = null;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private progressService: StudyProgressService,
    private elementRef: ElementRef<HTMLElement>,
    private stimuli: StudyCaseStimulusService
  ) {
    this.draftChanges.pipe(
      debounceTime(300),
      takeUntil(this.destroy$)
    ).subscribe(() => {
      if (!this.progressService.isLogoutFlushInProgress()) {
        this.persistDraft();
      }
    });
  }

  ngOnInit(): void {
    this.caseId = this.route.snapshot.paramMap.get('caseId')
      ?? this.route.snapshot.data['studyCaseId'];
    if (!this.caseId) {
      this.error = 'Invalid or unavailable study case.';
      return;
    }
    const cached = this.progressService.getCachedCase(this.caseId);
    if (cached?.status !== 'completed' && cached?.phase === 'assessment') {
      this.startAssessmentTiming();
    }
    this.progressService.loadCase(this.caseId).subscribe({
      next: progress => {
        if (progress.status === 'completed' || progress.phase !== 'assessment') {
          this.error = 'Invalid or unavailable study case.';
          return;
        }
        this.stimuli.getCase(this.caseId!).subscribe({
          next: stimulus => {
            const block = progress.block;
            this.completionSection = studySection(block);
            const position = assignedCasePosition(
              this.progressService.getParticipantProgress(), block, this.caseId!
            );
            this.completionCaseNumber = position.number;
            this.completionTotalCases = position.total;
            this.configureQuestions(stimulus.case, position.number === 1);
            if (this.error) return;
            // The persisted case block is the participant's experimental condition.
            this.frozenCase = stimulus.case;
            this.studyCondition = block;
            this.answers = this.answersFromProgress(progress.assessmentAnswers ?? {});
            this.itemTimings = this.timingsFromProgress(progress.assessmentAnswers ?? {});
            try {
              this.startAssessmentTiming();
              this.formReadyAt = this.now() - this.resumeOffsetMs();
              this.assessmentReady = true;
              this.unregisterLogoutFlusher = this.progressService.registerLogoutFlusher(
                () => {
                  this.logoutFlushStarted = true;
                  return this.persistDraft$();
                }
              );
            } catch (error) {
              this.error = this.progressService.participantFacingError(error, 'Case assessment');
            }
          },
          error: error => this.error = error instanceof Error ? error.message : 'Study case catalog could not be loaded.'
        });
      },
      error: error => this.error = this.progressService.participantFacingError(error, 'Case assessment')
    });
  }

  private startAssessmentTiming(): void {
    if (!this.timingStarted && this.caseId) {
      this.progressService.enterPhase(this.caseId, 'assessment');
      this.timingStarted = true;
    }
  }

  ngOnDestroy(): void {
    this.unregisterLogoutFlusher?.();
    this.unregisterLogoutFlusher = null;
    if (this.assessmentReady && !this.caseCompleted && !this.logoutFlushStarted
      && !this.progressService.isLogoutFlushInProgress()) {
      this.persistDraft();
    }
    this.destroy$.next();
    this.destroy$.complete();
    this.draftChanges.complete();
    this.progressService.leavePhase();
  }

  answerChanged(id: SingleAnswerId | 's1', value: string | number): void {
    if (id === 's1') {
      this.answers.s1 = Number(value);
    } else {
      this.answers[id] = String(value);
    }
    this.afterChange(id);
  }

  statementChanged(statementId: string, value: string): void {
    this.answers.c4 = {...this.answers.c4, [statementId]: value};
    this.afterChange('c4');
  }

  private afterChange(id: StudyAssessmentQuestionId): void {
    this.recordTiming(id);
    this.draftError = null;
    this.submissionError = null;
    this.draftChanges.next();
  }

  private recordTiming(id: StudyAssessmentQuestionId): void {
    if (this.formReadyAt === null) return;
    const elapsed = Math.max(0, Math.round(this.now() - this.formReadyAt));
    const existing = this.itemTimings[id];
    this.itemTimings = {
      ...this.itemTimings,
      [id]: existing
        ? {...existing, lastChangedMs: elapsed, changes: existing.changes + 1}
        : {firstAnsweredMs: elapsed, lastChangedMs: elapsed, changes: 1}
    };
  }

  /** On resume, continue the timeline after the latest recorded change rather than restarting at 0. */
  private resumeOffsetMs(): number {
    return Object.values(this.itemTimings)
      .reduce((latest, timing) => Math.max(latest, timing.lastChangedMs), 0);
  }

  private now(): number {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  }

  private configureQuestions(studyCase: FrozenStudyCase, includeP3: boolean): void {
    const config = studyCase.assessmentConfig;
    if (!config || !config.c2 || !config.c3 || !config.c4) {
      this.error = 'This study case is missing its assessment configuration.';
      return;
    }
    this.questions = STUDY_ASSESSMENT_QUESTIONS
      .filter(question => question.id !== 'p3' || includeP3)
      // a case asks P1 or P2, whichever its assessment configuration has
      .filter(question => (question.id !== 'p1' && question.id !== 'p2') || !!config[question.id])
      .map(question => {
        switch (question.id) {
          case 'c2':
          case 'c3':
            return {...question, prompt: config[question.id].prompt || question.prompt};
          case 'c4':
            return {
              ...question,
              prompt: config.c4.prompt || question.prompt,
              statements: config.c4.statements.map(statement => ({id: statement.id, text: statement.text}))
            };
          default:
            return this.configurePQuestion(question, config);
        }
      });
  }

  private configurePQuestion(
    question: StudyAssessmentQuestion,
    config: FrozenStudyCase['assessmentConfig']
  ): StudyAssessmentQuestion {
    const configured = config[question.id as 'p1' | 'p2' | 'p3' | 'p4' | 'p5'];
    if (!configured) return question;
    let prompt = question.prompt;
    if (configured.prompt) {
      prompt = configured.prompt;
    } else if (question.id === 'p5') {
      prompt = `Based on this explanation alone, can we conclude that ${configured.displayLabel ?? configured.feature} causes an increase in this patient's risk?`;
    }
    let options = configured.options ? [...configured.options] : undefined;

    if (options && (question.id === 'p1' || question.id === 'p2')) {
      const features = options.filter(option => option !== CANNOT_TELL_FROM_CHART);

      if (features.length > 1) {
        const seed = (question.id + features.join('|'))
          .split('')
          .reduce((sum, char) => sum + char.charCodeAt(0), 0);

        const shift = 1 + (seed % (features.length - 1));

        const reordered = [
          ...features.slice(shift),
          ...features.slice(0, shift)
        ];

        options = [
          ...reordered,
          ...(options.includes(CANNOT_TELL_FROM_CHART) ? [CANNOT_TELL_FROM_CHART] : [])
        ];
      }
    }

    return {
      ...question,
      prompt,
      ...(options ? {
        options: options.map(option => ({
          value: option,
          label: configured.optionLabels?.[option] ?? option
        }))
      } : {})
    };
  }

  /**
   * Number shown to the participant: the question's position on this form (1, 2, 3, ...), so that questions
   * not asked for this case (P1 or P2, P3) don't leave gaps. The protocol ids (P1, C1, ...) stay in the
   * researcher view and the export.
   */
  questionLabel(id: StudyAssessmentQuestionId): string {
    const index = this.questions.findIndex(question => question.id === id);
    return index < 0 ? '' : `${index + 1}.`;
  }

  singleValue(id: StudyAssessmentQuestionId): string | null {
    return SINGLE_ANSWER_IDS.includes(id as SingleAnswerId) ? this.answers[id as SingleAnswerId] : null;
  }

  markTouched(id: StudyAssessmentQuestionId): void {
    this.touchedQuestions.add(id);
  }

  showValidation(id: StudyAssessmentQuestionId): boolean {
    return (this.submitted || this.touchedQuestions.has(id)) && !this.isAnswerValid(id);
  }

  submit(): void {
    if (!this.caseId || this.error || this.caseCompleted) {
      return;
    }

    this.submitted = true;
    const firstInvalid = this.allQuestionIds().find(id => !this.isAnswerValid(id));

    if (firstInvalid) {
      this.submissionError = 'Please answer all required questions before submitting.';
      setTimeout(() => this.focusQuestion(firstInvalid));
      return;
    }

    const finalAnswers = this.toStudyAssessmentAnswers();
    this.progressService.completeCase(this.caseId, finalAnswers).subscribe({
      next: destination => {
        this.caseCompleted = true;
        this.assessmentReady = false;
        this.submissionError = null;
        this.completionDestination = destination;
      },
      error: error => this.submissionError = this.progressService.participantFacingError(
        error, 'Your answers'
      )
    });
  }

  continueAfterCompletion(): void {
    if (this.completionDestination) {
      this.router.navigate(this.completionDestination, {replaceUrl: true});
    }
  }

  get isSectionComplete(): boolean {
    return this.completionCaseNumber >= this.completionTotalCases;
  }

  private persistDraft(): void {
    this.persistDraft$().subscribe({
      next: () => this.draftError = null,
      error: error => this.draftError = this.progressService.participantFacingError(
        error, 'Your draft'
      )
    });
  }

  private persistDraft$(): Observable<unknown> {
    if (!this.caseId || !this.assessmentReady || this.caseCompleted || this.error) {
      return of(undefined);
    }

    return this.progressService.saveAssessmentDraft(
      this.caseId,
      this.toDraftAssessmentAnswers()
    );
  }

  private toDraftAssessmentAnswers(): StudyAssessmentAnswers {
    const draft: StudyAssessmentAnswers = {};
    for (const id of SINGLE_ANSWER_IDS) {
      const value = this.answers[id];
      if (typeof value === 'string' && value.length > 0) {
        draft[id] = value;
      }
    }
    if (Object.keys(this.answers.c4).length) {
      draft.c4 = {...this.answers.c4};
    }
    if (typeof this.answers.s1 === 'number' && Number.isInteger(this.answers.s1)) {
      draft.s1 = this.answers.s1;
    }
    if (Object.keys(this.itemTimings).length) {
      draft.itemTimings = {...this.itemTimings};
    }
    return draft;
  }

  private isAnswerValid(id: StudyAssessmentQuestionId): boolean {
    if (id === 's1') {
      const value = this.answers.s1;
      return Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 7;
    }

    const question = this.questions.find(candidate => candidate.id === id);
    if (!question) return true;
    if (question.type === 'statements') {
      return (question.statements ?? []).length > 0
        && (question.statements ?? []).every(statement =>
          ['true', 'false'].includes(this.answers.c4[statement.id]));
    }
    const value = this.singleValue(id);
    if (question.type === 'single-choice') {
      return question.options?.some(option => option.value === value) === true;
    }
    return typeof value === 'string' && value.trim().length > 0;
  }

  private focusQuestion(id: StudyAssessmentQuestionId): void {
    const question = this.elementRef.nativeElement.querySelector<HTMLElement>(
      `[data-question-id="${id}"]`
    );
    question?.scrollIntoView?.({block: 'center'});
    question?.querySelector<HTMLElement>('input, textarea, button')?.focus();
  }

  private toStudyAssessmentAnswers(): StudyAssessmentAnswers {
    const answers: StudyAssessmentAnswers = {
      p4: this.answers.p4,
      p5: this.answers.p5,
      c2: this.answers.c2,
      c3: this.answers.c3,
      c4: {...this.answers.c4},
      s1: this.answers.s1,
      itemTimings: {...this.itemTimings}
    };
    for (const id of ['p1', 'p2', 'p3'] as const) {
      if (this.questions.some(question => question.id === id)) {
        answers[id] = this.answers[id];
      }
    }
    return answers;
  }

  private answersFromProgress(saved: StudyAssessmentAnswers): AssessmentFormValue {
    const answers = this.emptyAnswers();
    for (const id of SINGLE_ANSWER_IDS) {
      const value = saved[id];
      const question = this.questions.find(candidate => candidate.id === id);
      if (typeof value === 'string'
        && (question?.type !== 'single-choice' || question.options?.some(option => option.value === value))) {
        answers[id] = value;
      }
    }
    const statementIds = new Set(
      (this.questions.find(question => question.id === 'c4')?.statements ?? []).map(statement => statement.id)
    );
    if (saved.c4 && typeof saved.c4 === 'object' && !Array.isArray(saved.c4)) {
      for (const [statementId, value] of Object.entries(saved.c4 as Record<string, unknown>)) {
        if (statementIds.has(statementId) && (value === 'true' || value === 'false')) {
          answers.c4[statementId] = value;
        }
      }
    }
    if (typeof saved.s1 === 'number' && saved.s1 >= 1 && saved.s1 <= 7) {
      answers.s1 = saved.s1;
    }
    return answers;
  }

  private timingsFromProgress(saved: StudyAssessmentAnswers): Record<string, StudyAssessmentItemTiming> {
    const timings: Record<string, StudyAssessmentItemTiming> = {};
    for (const [id, timing] of Object.entries(saved.itemTimings ?? {})) {
      if (timing && Number.isFinite(timing.firstAnsweredMs) && Number.isFinite(timing.lastChangedMs)
        && Number.isInteger(timing.changes)) {
        timings[id] = {...timing};
      }
    }
    return timings;
  }

  private emptyAnswers(): AssessmentFormValue {
    return {
      p1: '',
      p2: '',
      p3: null,
      p4: null,
      p5: null,
      c2: null,
      c3: null,
      c4: {},
      s1: null
    };
  }

  private allQuestionIds(): StudyAssessmentQuestionId[] {
    return [...this.questions.map(question => question.id), this.confidenceQuestion.id];
  }
}
