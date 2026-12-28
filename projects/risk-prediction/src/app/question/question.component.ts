import {Component, EventEmitter, Input, Output} from '@angular/core';
import {QuestionModelInput} from '../model-inputs.service';
import {
  getNumericBound,
  numericAnswerError
} from '../questionnaire-validation';

@Component({
  selector: 'rp-question',
  templateUrl: './question.component.html',
  styleUrl: './question.component.scss'
})
export class QuestionComponent {
  @Input() q: any;                    // Questionnaire item
  @Input() answers: any = {};         // Full answer object from parent form
  @Input() isPrefilled: boolean = false;  // NEW: Is this answer pre-filled?
  /** The model input this question answers (risk_prediction_diseases), if any */
  @Input() modelInput?: QuestionModelInput;
  /** Names of the selected diseases whose model uses this question: it is mandatory if any */
  @Input() requiredBy: string[] = [];
  /** Names of the selected diseases whose model uses this question as a suggested input (lab result) */
  @Input() suggestedBy: string[] = [];
  /** Highlight the question if mandatory and not answered (after a save attempt) */
  @Input() showMissing = false;
  @Output() answerChanged = new EventEmitter<{ linkId: string, value: any }>();

  enabled = true;

  get mandatory(): boolean {
    return !!this.q?.required || this.requiredBy.length > 0;
  }

  get missing(): boolean {
    const value = this.answers?.[this.q.linkId];
    return this.mandatory && (value === undefined || value === null || value === '' ||
      (Array.isArray(value) && !value.length));
  }

  get requiredByTitle(): string {
    return this.requiredBy.length ? 'Used by the risk model of: ' + this.requiredBy.join(', ') : '';
  }

  /** A lab result the selected models use: suggested, not required */
  get suggested(): boolean {
    return !this.mandatory && this.suggestedBy.length > 0;
  }

  get suggestedByTitle(): string {
    return 'Lab result used by the risk model of ' + this.suggestedBy.length + ' selected disease' +
      (this.suggestedBy.length === 1 ? '' : 's') + ': ' + this.suggestedBy.join(', ') +
      '. Fill it in if available; otherwise the model uses a population value.';
  }

  get minValue(): number | undefined {
    return getNumericBound(this.q, 'minValue');
  }

  get maxValue(): number | undefined {
    return getNumericBound(this.q, 'maxValue');
  }

  get numericError(): string | undefined {
    return numericAnswerError(
      this.q,
      this.answers[this.q.linkId]
    );
  }

  /** The model's range, for numeric questions that have one */
  get hasRange(): boolean {
    return (this.q.type === 'decimal' || this.q.type === 'integer') &&
      (this.modelInput?.min !== undefined || this.modelInput?.max !== undefined);
  }

  /** The bound the model clips the answer to, if the answer is outside the model's range */
  get clippedTo(): number | undefined {
    const raw = this.answers?.[this.q.linkId];
    if (!this.hasRange || raw === undefined || raw === null || raw === '') return undefined;
    if (this.numericError) return undefined; // not accepted at all: the model never gets it
    const value = Number(raw);
    if (Number.isNaN(value)) return undefined;
    if (this.modelInput!.min !== undefined && value < this.modelInput!.min) return this.modelInput!.min;
    if (this.modelInput!.max !== undefined && value > this.modelInput!.max) return this.modelInput!.max;
    return undefined;
  }

  // Answer options of yes/no (boolean) questions
  readonly booleanOptions = [{ value: true, label: 'Yes' }, { value: false, label: 'No' }];

  isExclusiveOption(code: string): boolean {
    return !isNaN(Number(code)) && Number(code) < 0;
  }

  //checkbox
  toggleOption(optionCode: string, isExclusive: boolean) {
    console.log("toggleOption:", optionCode, "exclusive:", isExclusive);

    // Single-answer question (non-repeating)
    if (!this.q.repeats) {
      this.answerChanged.emit({ linkId: this.q.linkId, value: optionCode });
      return;
    }

    let current = this.answers[this.q.linkId] ?? [];

    // If user clicks an exclusive option → override all
    if (isExclusive) {
      current = [optionCode];
    } else {
      // Remove exclusive answers
      current = current.filter((c: string) => !this.isExclusiveOption(c));

      // Toggle this option
      if (current.includes(optionCode)) {
        current = current.filter((c: string) => c !== optionCode);
      } else {
        current.push(optionCode);
      }
    }

    this.answerChanged.emit({ linkId: this.q.linkId, value: current });
  }

  isChecked(code: any) {
    const a = this.answers[this.q.linkId];
    if (a === undefined || a === null) return false;
    return Array.isArray(a)
      ? a.some((x: any) => String(x) === String(code))
      : String(a) === String(code);
  }

  //numeric input
  onNumericChange(value: any) {
    const num = value === '' ? null : Number(value);
    this.answerChanged.emit({ linkId: this.q.linkId, value: num });
  }

  //yes / no input
  onBooleanChange(value: boolean) {
    this.answerChanged.emit({ linkId: this.q.linkId, value });
  }

  /** Single-answer choice and yes / no questions (radio buttons) with an answer */
  get clearable(): boolean {
    const value = this.answers?.[this.q.linkId];
    const radio = this.q.type === 'boolean' || (this.q.type === 'choice' && !this.q.repeats);
    return radio && value !== undefined && value !== null && value !== '';
  }

  clearAnswer() {
    this.answerChanged.emit({ linkId: this.q.linkId, value: null });
  }

  //free text / date input
  onTextChange(value: string) {
    this.answerChanged.emit({ linkId: this.q.linkId, value: value === '' ? null : value });
  }

}
