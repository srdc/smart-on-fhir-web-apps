import {APP_BASE_HREF} from '@angular/common';
import {HttpClientTestingModule} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {SmartOnFhirService} from 'ng-smart-on-fhir';
import {AppModule} from './app.module';

/** The app's module for component tests: nobody is logged in, no patient is selected and no request is sent */
export function configureAppTestingModule() {
  const sof = {
    getClient: () => Promise.resolve(undefined),
    getPatient: () => Promise.resolve(undefined),
    getUser: () => Promise.resolve(undefined),
    canSelectPatient: () => false
  };
  return TestBed.configureTestingModule({
    imports: [AppModule, HttpClientTestingModule],
    providers: [{provide: APP_BASE_HREF, useValue: '/'}, {provide: SmartOnFhirService, useValue: sof}]
  }).compileComponents();
}
