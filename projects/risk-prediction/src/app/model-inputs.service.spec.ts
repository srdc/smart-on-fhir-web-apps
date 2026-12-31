import { CdsHooksService } from 'cds-hooks';
import { SmartOnFhirService } from 'ng-smart-on-fhir';
import { ModelInputsService } from './model-inputs.service';

describe('ModelInputsService', () => {
  let service: ModelInputsService;
  let cds: jasmine.SpyObj<CdsHooksService<any>>;

  const patient: fhir4.Patient = {
    resourceType: 'Patient',
    id: 'test-patient'
  };

  beforeEach(() => {
    cds = jasmine.createSpyObj('CdsHooksService', ['callService']);

    const sof = jasmine.createSpyObj<SmartOnFhirService>(
      'SmartOnFhirService', ['getClient']
    );

    sof.getClient.and.resolveTo(undefined);

    service = new ModelInputsService(cds, sof);
  });

  function respondWith(payload: object): void {
    cds.callService.and.resolveTo({
      cards: [{ detail: JSON.stringify(payload) }]
    } as any);
  }

  it('should reject a response without model inputs', async () => {
    respondWith({
      diseases: [{ id: 'Hypertension', name: 'Hypertension' }]
    });

    await expectAsync(service.load(patient))
      .toBeRejectedWithError('Model input priorities are unavailable.');
  });

  it('should reject an input without priority fields', async () => {
    respondWith({
      inputs: {
        questions: {
          '123': { diseases: ['Hypertension'] }
        }
      }
    });

    await expectAsync(service.load(patient))
      .toBeRejectedWithError('Model input priorities are unavailable.');
  });

  it('should accept an optional input with empty priority lists', async () => {
    respondWith({
      diseases: [{ id: 'Hypertension', name: 'Hypertension' }],
      inputs: {
        questions: {
          '123': {
            input: 'Example input',
            type: 'numeric',
            diseases: ['Hypertension'],
            requiredBy: [],
            suggestedBy: []
          }
        }
      }
    });

    const info = await service.load(patient);

    expect(info.questions['123'].requiredBy).toEqual([]);
    expect(info.questions['123'].suggestedBy).toEqual([]);
  });
});
