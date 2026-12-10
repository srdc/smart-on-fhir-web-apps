# PPI clinician study: handover of the redesign (Dec 2026)

For: Ecem · From: Bunyamin · Status as of 10 Dec 2026

This note explains what changed in the clinician study since PR #6 (`study: Reorder P1 and P2 answer options`) and why.
Everything below is **uncommitted** on branch `study/llm-explainability-redesign` in two repos:

| Repo | What |
|---|---|
| `smart-apps-ppi` (this repo) | Angular study app (`projects/risk-prediction/src/app/study`, `results`, `research`), catalog builder script, nginx/Docker for `/study` |
| `fhir-rag-med-study` | Study API (FastAPI): participants, progress, scoring, research export, frozen LLM content |

It is deployed on **stage.testing.eu/study**, and both images are pushed to Nexus
(`stage/smart-apps:study`, `stage/fhir-rag-med:study`). It is **not** yet on stage.srdc.com.tr.

---

## 1. Why the study was redesigned

A review of the original study (8 cases, frozen LLM content, assessment items) found the design couldn't show a difference between
the two arms:

- **A null result was built in.** The static explanation panel answered the questions in *both* arms, and the LLM's initial
  explanation contained no case content. So "charts only" and "charts + LLM" saw the same information.
- **Questions about estimated values.** Several items asked whether a factor was measured or estimated. These were dropped after
  the team review (Gökçe, Mustafa): they test the data, not the explanation.
- **The LLM got numbers wrong.** Probing the study LLM (qwen3-next-80b, same follow-up pipeline as the study) with 10 questions × 8
  cases showed it was reliable on cross-referencing and conceptual questions, but wrong on units (percentage points vs
  probabilities) and arithmetic.
- **Too long.** 8 cases per participant was more than a clinician session allows.

The goal of the redesign: an open-book study where the participant can use the chart (and, in arm B, the chat) while answering,
with questions that need *reasoning over the chart*, so the LLM can actually help or mislead.

---

## 2. The study as it is now

### Cases and arms

- **4 cases instead of 8:** A1, A2 (arm A, charts only) and B1, B2 (arm B, charts + LLM).
  Matched pairs: A1↔B1 (`pair_1`), A2↔B2 (`pair_2`).
- Each arm has **one case above the baseline and one below**: A1/B1 above, A2/B2 below.
- Cases were re-selected from the WP6 synthetic cohort export so that **at most 1–2 factors are estimated, and never in the top 3**.
- **Order:** blocks are always charts-only first, then charts + LLM (`AB`). The patient sets rotate between participants
  (`XY` / `YX`), so each patient is seen with and without the LLM across participants (`ASSIGNMENT_ROTATION` in
  `fhir-rag-med-study/src/features/study/config.py`). A `BA` order is supported in the data model but not used.
- **Vignettes** (conditions, medications) were added per case. They are a draft and **need clinical review**.

### What the participant sees

- **Same chart panel in both arms:** predicted risk vs baseline, shown prominently, plus the measured patient values.
  Estimated values are marked `*` with a legend under the chart.
- **Only 6 diseases** are shown; the target disease is expanded.
- **Arm B** has no static explanation. The chatbot opens with one sentence built from the chart facts and offers
  "explain this chart in more detail" (a frozen LLM answer). Follow-up questions go to the live LLM.
- **Open-book assessment:** the questions are shown beside the chart (and the chat, in arm B).
- **Input form prefilled** from the WP6 persona rows (23–31 of 43 items instead of 8–13). Values the model estimated stay empty,
  as in the chart.
- Removed from the study view: the "x pp above/below baseline" line, the "Hide low risks" switch.
- **Questions are numbered 1, 2, 3 …** in the order shown, not P1/P3/C1. The protocol ids made gaps look like missing questions
  (see below). The researcher view and the export keep the protocol ids.

### Assessment items

| Protocol id (stored id) | Question | Notes |
|---|---|---|
| P1 (`p1`) | Which factor moved this prediction upward the most? | Only in cases **above** baseline (A1, B1) |
| P2 (`p2`) | Which factor moved this prediction downward the most? | Only in cases **below** baseline (A2, B2) |
| P3 (`p3`) | What is the baseline? | Only in the first case of each block |
| P4 (`p4`) | Is the predicted risk above or below the baseline? | |
| P5 (`p5`) | Does this factor cause the increased risk? | Factor chosen per case |
| C1 (`c2`) | Without its two largest factors, still on the same side of the baseline? | |
| C2 (`c3`) | Do the two largest upward factors outweigh all downward factors? | |
| C3 (`c4`) | True/false statements about the chart | 3 statements from a pool; each template can be true or false |
| S1 (`s1`) | Confidence, 1–7 | Unnumbered, at the end |

- **Why P1 *or* P2:** they were too similar to ask both. Tying the question to the side of the baseline gives each arm one of
  each, and the matched pairs ask the same type.
- **Why the C items keep the ids `c2`–`c4`:** the old `c1` (estimated factors) was retired. The stored ids stay stable so
  answers saved earlier still load; they are labelled C1–C3.
- **Retired:** P6 (measured vs estimated), the old C1. They are still accepted in old drafts but dropped on completion.
- **Timing:** each item stores first-answered time, last-changed time and the number of changes (`itemTimings`). These are in
  the export.

---

## 3. Code changes by area

### Frontend (`smart-apps-ppi`)

- **`study/`**
  - Case sequence: 4 cases (`study-sequence.config.ts`).
  - Assessment form: open-book layout, item timings, P1/P2 per case, numbered questions (`assessment/`).
  - Validator for the frozen catalog: P1 or P2 per case, P5, C items (`services/study-case-stimulus.service.ts`).
  - The catalog URL has `?cache=2`. Browsers had kept an old catalog that the new validator rejected
    ("Frozen Study case 'B1' has an invalid schema"). nginx now also sends `no-cache` for JSON, so this shouldn't happen again.
  - **Session expiry (task 48):** the study token now lasts 4 h (was 1 h). When it expires, the participant is sent to the login
    page with "session expired, your answers have been saved". This happens by timer, on a 401, or when an expired token is read.
    Before, submit failed silently. See `auth/study-auth.service.ts`.
- **`results/`** (shared with the normal app)
  - Study panel: risk vs baseline plus measured values only.
  - `*` marks estimated values.
  - Chart and description columns are `col-md-8` / `col-md-4`.
  - **Waterfall chart:** long y-axis labels wrap at about 28 characters. The chart height follows its rows instead of a fixed
    aspect ratio, which stops wrapped labels from overlapping on narrow screens. Minimum width is 480px (was 750px).
    **Not yet checked in a browser at different widths.** A first version with wrapping but a fixed aspect ratio overlapped
    and was reverted.
- **`chatbot/`:** study-mode opening line and the "explain this chart in more detail" prompt.
- **`research/`**
  - Dashboard: condition-order column.
  - Participant view: C3 has one row per statement, with the participant's answer, the expected answer and correct/incorrect
    (it showed "Not scored" before). P1/P2 rows appear only for the question the case asked.
- **`scripts/study/build-study-catalog.mjs` (new):** a reproducible build of `assets/study/study_cases.json`. Details in section 4.

### Backend (`fhir-rag-med-study`)

- **Scoring and answer keys:** answer keys for the new items; the required answers are only the questions the case asks
  (`features/study/answer_key.py`, `service.py`).
- **Chart facts for the LLM:** `derived_facts.py` computes the chart's numbers in code: risk in %, contributions in pp, sums,
  comparisons. A prompt addendum (`data/study/prompts/study_followup_system_prompt_addendum.txt`) tells the LLM to quote those
  numbers and never compute or convert. This fixes the unit and arithmetic errors.
  - The addendum also forbids level words ("higher HbA1c") and clinical judgements.
- **Frozen LLM content:** `data/study/frozen_llm_content.json`, version `wp6-study-v6`.
  - Contains the initial explanation, the "more detail" answer and the suggested questions.
  - Each case is tied to the catalog case's content hash.
  - Built by `scripts/generate_study_frozen_llm_content.py`.
- **Database:** new columns `study_participant_progress.block_order` and `study_interactions.case_phase`. These record whether a
  chat question was asked during inspection or during answering. They are added automatically at startup (`study_database.py`).
- **Export:** the new items, the item timings, block order, case phase, and one row per C3 statement (`research_export.py`).
- **Token lifetime:** `STUDY_ACCESS_TOKEN_EXPIRE_SECONDS`, default 4 h, below the 6 h Redis TTL (`config.py`).

---

## 4. Rebuilding the case catalog and frozen LLM content

The catalog is **generated, never edited by hand**. Each case's `contentHash` is checked by the app and the API.

1. **Build the catalog:** `node scripts/study/build-study-catalog.mjs` (in `smart-apps-ppi`).
   - It reads the original 8-case WP6 export (git commit `fba68d5`, `SOURCE_COMMIT` in the script) and `scripts/study/study-personas.json` (persona rows used
     to prefill the form; the source commit is in its `_source` field).
   - The output is `projects/risk-prediction/src/assets/study/study_cases.json`, currently `wp6-study-cases-v6`.
   - It picks P1 or P2 by the side of the baseline, the P5 factor, and the C answer keys.
   - It maps persona columns to the form's linkIds (`FORM_FROM_PERSONA`). The own/rent mapping for item 680
     (owner → own outright, renter → private landlord) is an **assumption**.
2. **Frozen LLM content.** In `fhir-rag-med-study`, run
   `python scripts/generate_study_frozen_llm_content.py --content-version <version>`.
   - It needs a catalog whose hashes match, and it calls the LLM.
   - If only the catalog *hashes* changed and the case content didn't, the existing answers can be re-stamped without LLM calls.
     Ask me; I did this for v6.
3. **The API needs the same catalog** (`STUDY_CASE_CATALOG_PATH`). In Docker, `study_cases.json` sits next to the compose file.
   If it differs from the app's copy, the API rejects answers ("incompatible with the active case").

---

## 5. Build and deploy

See `docker/ppi-study/README.md`. In short:

```bash
# smart-apps-ppi: the Dockerfile copies dist/, so build first
MSYS_NO_PATHCONV=1 npx ng build risk-prediction --configuration production,study \
  --output-path dist/ppi-study --base-href /study/ --deploy-url /study/
docker build -f docker/ppi-study/Dockerfile -t nexus.srdc.com.tr:18445/stage/smart-apps:study .
# fhir-rag-med-study
docker build -t nexus.srdc.com.tr:18445/stage/fhir-rag-med:study .
```

On the server (folder with `docker-compose.yml`):

```bash
docker compose pull
docker compose up -d ppi-study
docker cp ppi-study:/usr/share/nginx/html/study/assets/study/study_cases.json .   # the API gets the same catalog
docker compose up -d --force-recreate ppi-study ppi-study-api
```

- Use `--force-recreate`: a plain `up -d` didn't always replace the app container.
- **Participants who started on an older catalog may not be able to finish.** Use new participant IDs after a catalog change.
- Participants: `docker exec ppi-study-api python -m src.features.study.provision_participant <participant id> --generate-pin`
  (prints the PIN).

---

## 6. Testing

- **Frontend:** `npx ng test risk-prediction --watch=false --browsers=ChromeHeadless --include='**/study/**/*.spec.ts' --include='**/research/*.spec.ts' --include='**/results/*.spec.ts'`
  - All 51 pass.
  - The full suite has **5 failures from before the redesign**: AppComponent, CarePlanComponent and InterventionsComponent
    (missing providers), ChatbotComponent resume, FormComponent.
- **Backend:** an end-to-end smoke flow (login → cases → assessment → submit → export). Run it from the backend root with
  `STUDY_CASE_CATALOG_PATH` set to the catalog. Ask me for the script; it isn't in the repo yet.
- **Manual check still needed** on stage.testing.eu with a fresh participant:
  - The waterfall chart at phone, tablet, laptop and wide-screen widths (use B1, which has "Diastolic blood pressure (average of
    automated and manual)").
  - The numbered questions.
  - One full run through both arms.

---

## 7. Open items

- [ ] Clinical review of the case vignettes (conditions, medications) and of the own/rent mapping (item 680).
- [ ] Browser check of the waterfall chart and the numbered questions (section 6).
- [ ] Review and commit both branches; open the PRs.
- [ ] Deploy to stage.srdc.com.tr (section 5) and provision fresh participants.
- [ ] Decide whether to keep the `?cache=2` catalog URL or replace it with a build-time version.
