import {TestBed} from '@angular/core/testing';
import {FormsModule} from '@angular/forms';
import {SmartOnFhirService} from 'ng-smart-on-fhir';
import {LIVA_SOURCE} from '../demo-patient.service';
import {LivaSimulatorComponent} from './liva-simulator.component';

const WEIGHT = 'http://loinc.org|29463-7';

/** The LIVA screen with an accepted weight goal; the created observations are returned by the next search */
async function open(suggestedValues: Record<string, number | string>) {
  const created: any[] = [];
  const plan = {resourceType: 'CarePlan', id: 'plan', status: 'active'};
  const goal = {resourceType: 'Goal', id: 'g1', lifecycleStatus: 'active', description: {text: 'Weight'},
    target: [{measure: {coding: [{system: 'http://loinc.org', code: '29463-7', display: 'Body weight'}]}}]};
  const sof = {
    search: async (type: string) => ({entry: (type === 'CarePlan' ? [plan, goal] : created).map(resource => ({resource}))}),
    create: async (o: any) => { created.unshift({...o, id: 'o' + created.length}); }
  };
  await TestBed.configureTestingModule({declarations: [LivaSimulatorComponent], imports: [FormsModule],
    providers: [{provide: SmartOnFhirService, useValue: sof}]}).compileComponents();
  const fixture = TestBed.createComponent(LivaSimulatorComponent);
  Object.assign(fixture.componentInstance, {patientId: 'p', patientName: 'Sarah Mitchell', suggestedValues});
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return {fixture, created, component: fixture.componentInstance, text: () => fixture.nativeElement.textContent.replace(/\s+/g, ' ')};
}

describe('LivaSimulatorComponent', () => {
  it('says that everything on the LIVA side is simulated', async () => {
    const {fixture, component, text} = await open({'29463-7': 84});
    expect(text()).toContain('In the live integration');
    expect(text()).toContain('no data comes from Liva or from any real patient');
    await component.post(component.measurements[0]);
    fixture.detectChanges();
    expect(text()).toContain('Simulated LIVA measurements');
    expect(text()).not.toContain('Sent by LIVA');
  });

  it('offers the realistic value of the story, and only once', async () => {
    const {component, created} = await open({'29463-7': 84});
    expect(component.values[WEIGHT]).toBe(84);
    await component.post(component.measurements[0]);
    expect(created.length).toBe(1);
    expect(created[0].meta.source).toBe(LIVA_SOURCE);
    expect(created[0].valueQuantity).toEqual(jasmine.objectContaining({value: 84, unit: 'kg'}));
    expect(component.values[WEIGHT]).toBeUndefined();
  });

  it('leaves the field empty without a value of the story', async () => {
    const {component} = await open({});
    expect(component.values[WEIGHT]).toBeUndefined();
  });
});
