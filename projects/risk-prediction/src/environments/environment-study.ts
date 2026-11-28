// PPI clinician study build (ppi-study branch, angular.json configuration "study"): the Study alone, served at
// <host>/study/ by its own deployment (docker/ppi-study), separate from the STAGE apps. No mode selection, risk
// prediction mode, SMART login, FHIR or CDS services: the cases are frozen (assets/study), and the Study API
// (fhir-rag-med, branch study/clinician-study) is behind the same host at /study/api.
import {environment as docker} from './environment-docker';

const host = window.location.origin;

export const environment = {
  ...docker,
  // the CDS services of the STAGE FHIR repository on stage.srdc.com.tr (<host>/fhir; environment-docker has kroniq's /stage-fhir)
  cds: {...docker.cds, baseUrl: host + '/fhir', baseUrls: {[host + '/fhir']: host + '/fhir'}},
  studyApiBaseUrl: host + '/study/api',
  studyOnly: true
}
