import { ComponentFixture, TestBed } from '@angular/core/testing';

import { QuestionComponent } from './question.component';

describe('QuestionComponent', () => {
  let component: QuestionComponent;
  let fixture: ComponentFixture<QuestionComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [QuestionComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(QuestionComponent);
    component = fixture.componentInstance;
    component.q = { linkId: '1180', text: 'Chronotype', type: 'choice', answerOption: [
      { valueCoding: { code: 'A0', display: 'Evening' } }, { valueCoding: { code: 'A1', display: 'Morning' } }] };
    // as the form does
    component.answerChanged.subscribe(e => component.answers = { ...component.answers, [e.linkId]: e.value });
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  const inputs = (): HTMLInputElement[] => Array.from(fixture.nativeElement.querySelectorAll('input'));
  const clearButton = (): HTMLButtonElement | null => fixture.nativeElement.querySelector('button');
  const click = (element: HTMLElement) => { element.click(); fixture.detectChanges(); };

  it('should clear a single choice and let the same option be selected again', () => {
    expect(clearButton()).toBeNull();
    click(inputs()[0]);
    expect(inputs()[0].checked).toBeTrue();
    click(clearButton()!);
    expect(component.answers['1180']).toBeNull();
    expect(inputs().some(i => i.checked)).toBeFalse();
    expect(clearButton()).toBeNull();
    click(inputs()[0]);
    expect(component.answers['1180']).toBe('A0');
    expect(inputs()[0].checked).toBeTrue();
  });

  it('should clear a yes / no answer, also No', () => {
    component.q = { linkId: '2247', text: 'Hearing difficulty', type: 'boolean' };
    fixture.detectChanges();
    click(inputs()[1]);
    expect(component.answers['2247']).toBeFalse();
    click(clearButton()!);
    expect(component.answers['2247']).toBeNull();
    expect(inputs().some(i => i.checked)).toBeFalse();
  });

  it('should not offer Clear for multiple choice questions', () => {
    component.q = { ...component.q, repeats: true };
    component.answers = { '1180': ['A0'] };
    fixture.detectChanges();
    expect(clearButton()).toBeNull();
  });

  it('should show either the strict limit or the range of the model, not both', () => {
    component.q = { linkId: '21003', text: 'Age', type: 'integer', extension: [
      { url: 'http://hl7.org/fhir/StructureDefinition/minValue', valueInteger: 0 },
      { url: 'http://hl7.org/fhir/StructureDefinition/maxValue', valueInteger: 120 }] };
    component.modelInput = { min: 40, max: 70 } as any;
    const check = (value: number) => {
      component.answers = { '21003': value };
      return [component.numericError, component.clippedTo];
    };
    expect(check(-5)).toEqual(['Minimum allowed value: 0.', undefined]);
    expect(check(130)).toEqual(['Maximum allowed value: 120.', undefined]);
    expect(check(80)).toEqual([undefined, 70]);
    expect(check(0)).toEqual([undefined, 40]);
    expect(check(55)).toEqual([undefined, undefined]);
  });

  it('should preserve different priorities across selected diseases', () => {
    component.requiredBy = ['Diabetes Mellitus'];
    component.suggestedBy = ['Hypertension'];

    expect(component.mandatory).toBeTrue();
    expect(component.suggested).toBeTrue();

    expect(component.requiredByTitle)
      .toBe('Required for: Diabetes Mellitus');

    expect(component.suggestedByTitle)
      .toContain('Suggested for: Hypertension');
  });

  it('should not treat a suggested-only input as mandatory', () => {
    component.requiredBy = [];
    component.suggestedBy = ['Hypertension'];

    expect(component.mandatory).toBeFalse();
    expect(component.suggested).toBeTrue();
    expect(component.missing).toBeFalse();
  });
});
