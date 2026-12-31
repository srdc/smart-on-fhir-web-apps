import { ComponentFixture, TestBed } from '@angular/core/testing';

import { configureAppTestingModule } from '../testing';
import { FormComponent } from './form.component';

describe('FormComponent', () => {
  let component: FormComponent;
  let fixture: ComponentFixture<FormComponent>;

  beforeEach(async () => {
    await configureAppTestingModule();

    fixture = TestBed.createComponent(FormComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should not save while an answer is outside its strict limits', async () => {
    await fixture.whenStable();

    component.loading = false;
    component.prefillLoading = false;
    component.selectedDiseaseNames = {
      'Hypertension': 'Hypertension'
    };

    component.modelInfo = {
      diseases: [
        { id: 'Hypertension', name: 'Hypertension' }
      ],
      questions: {}
    };
    const minValue = { url: 'http://hl7.org/fhir/StructureDefinition/minValue', valueInteger: 0 };
    component.groups = [{ linkId: 'g', type: 'group', item: [{ linkId: '21003', type: 'integer', extension: [minValue] }] }];
    const generate = spyOn(component, 'generateResponse').and.returnValue(null);
    spyOn(window, 'alert');
    component.answers = { '21003': -5 };
    await component.save();
    expect(generate).not.toHaveBeenCalled();
    component.answers = { '21003': 66 };
    await component.save();
    expect(generate).toHaveBeenCalled();
  });
});
