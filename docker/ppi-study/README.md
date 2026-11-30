# PPI clinician study deployment

The PPI study (practitioners evaluate the risk prediction explanations on frozen cases) runs as its own stack,
separate from the STAGE apps, and is removed after the study. It lives on the `ppi-study` branch only.

- **App**: a study-only build of risk-prediction (`environment-study.ts`, angular.json configuration `study`): no mode
  selection, no risk prediction mode, no SMART login, FHIR or CDS services. Participants log in with a participant ID
  and PIN; researchers at `/study/research/login`.
- **Study API**: fhir-rag-med of branch `study/clinician-study`, behind the app's nginx at `/study/api/` (same
  host, no CORS). Participants, progress and answers in SQLite (volume `study-db`); condition B conversations call
  its LLM provider (OpenRouter) on the internet.

## Build

```
# smart-apps, branch ppi-study (Git Bash: export MSYS_NO_PATHCONV=1 first); libraries first if they changed
npx ng build risk-prediction --configuration production,study --output-path dist/ppi-study --base-href /study/ --deploy-url /study/
docker build -t nexus.srdc.com.tr:18445/stage/smart-apps:study -f docker/ppi-study/Dockerfile .

# fhir-rag-med, branch study/clinician-study
docker build -t nexus.srdc.com.tr:18445/stage/fhir-rag-med:study .
```

## Run

`.env` next to `docker-compose.yml` (gitignored) with a random `PPI_STUDY_JWT_SECRET`, and `study_cases.json`, the
frozen case catalog the Study API checks the answers and the frozen LLM content against (`STUDY_CASE_CATALOG_PATH`):
the app's copy, so that both use the same version. Without it the frozen conversations fail ("Frozen study content is
incompatible with the active case"); copy it again after deploying an app image with other cases.

```
docker compose up -d ppi-study
docker cp ppi-study:/usr/share/nginx/html/study/assets/study/study_cases.json .
docker compose up -d
```

The host's nginx forwards the path to the app container (port 7720):

```
location /study {
    proxy_pass http://127.0.0.1:7720;
}
```

Locally, stage.testing.eu has this location (stage-fhir-repository `deploy/testing/nginx`, to `host.docker.internal`):
https://stage.testing.eu/study/

## Participants and researchers

```
docker exec ppi-study-api python -m src.features.study.provision_participant <participant id> --generate-pin
docker exec ppi-study-api python -m src.features.study.provision_researcher <username> --generate-password
```

(Git Bash: `export MSYS_NO_PATHCONV=1` first.) Exports: the researcher pages, or the `study-db` volume.

## Remove after the study

Export the data, then `docker compose down -v` (deletes the study database), remove the host nginx location and the
images `stage/smart-apps:study`, `stage/fhir-rag-med:study`.
