// PPI clinician study build (ppi-study branch, angular.json configuration "study"): the Study alone, served at
// <host>/ppi-study/ by its own deployment (docker/ppi-study), separate from the STAGE apps. No mode selection, risk
// prediction mode, SMART login, FHIR or CDS services: the cases are frozen (assets/study), and the Study API
// (fhir-rag-med, branch study/clinician-study) is behind the same host at /ppi-study/api.
import {environment as docker} from './environment-docker';

const host = window.location.origin;

export const environment = {
  ...docker,
  studyApiBaseUrl: host + '/ppi-study/api',
  studyOnly: true
}
