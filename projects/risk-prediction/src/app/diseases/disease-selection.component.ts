import {Component, OnInit} from '@angular/core';
import {Router} from '@angular/router';
import {SmartOnFhirService} from 'ng-smart-on-fhir';
import {AvailableDisease, ModelInputsService} from '../model-inputs.service';

interface SelectableDisease extends AvailableDisease {
  selected: boolean;
}

/** Select the diseases before completing the risk questionnaire. */
@Component({
  selector: 'rp-disease-selection',
  templateUrl: './disease-selection.component.html'
})
export class DiseaseSelectionComponent implements OnInit {
  patient?: fhir4.Patient;
  diseases: SelectableDisease[] = [];
  groups: { name: string, diseases: SelectableDisease[] }[] = [];
  loading = true;
  error: string | undefined;

  constructor(private sof: SmartOnFhirService, private router: Router,
              private modelInputs: ModelInputsService) {}

  get selectedCount(): number {
    return this.diseases.filter(d => d.selected).length;
  }

  async ngOnInit(): Promise<void> {
    try {
      this.patient = await this.sof.getPatient();
      const info = await this.modelInputs.load(this.patient!);
      if (!info.diseases.length) {
        this.error = 'The list of diseases could not be retrieved from the risk prediction service.';
        return;
      }
      const previous = ModelInputsService.loadSelection();
      this.diseases = info.diseases.map(d => ({
        ...d,
        selected: previous ? previous.includes(d.id) : true
      }));

      for (const d of this.diseases) {
        const name = d.group || 'Other';
        let group = this.groups.find(g => g.name === name);
        if (!group) {
          group = {name, diseases: []};
          this.groups.push(group);
        }
        group.diseases.push(d);
      }
    } catch (e) {
      console.error('Error loading the disease list:', e);
      this.error = 'The disease list or questionnaire input priorities could not be retrieved. Please try again.';
    } finally {
      this.loading = false;
    }
  }

  setAll(selected: boolean): void {
    this.diseases.forEach(d => d.selected = selected);
    this.saveSelection();
  }

  setGroup(group: { diseases: SelectableDisease[] }, selected: boolean): void {
    group.diseases.forEach(d => d.selected = selected);
    this.saveSelection();
  }

  toggle(disease: SelectableDisease, selected: boolean): void {
    disease.selected = selected;
    this.saveSelection();
  }

  /** Kept also when going back: the questionnaire then marks the questions of these diseases' models */
  private saveSelection(): void {
    ModelInputsService.saveSelection(this.diseases.filter(d => d.selected).map(d => d.id));
  }

  continueToQuestionnaire(): void {
    if (!this.selectedCount) return;

    this.saveSelection();
    this.router.navigate(['/form']);
  }

  backToSummary(): void {
    this.router.navigate(['/summary']);
  }
}
