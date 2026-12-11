import argparse
import copy
import hashlib
import json
import re
from pathlib import Path

from openpyxl import load_workbook
from study_questionnaire_mapper import make_questionnaire_response
from study_feature_mapper import (
    load_feature_mappings,
    map_persona_features,
    apply_verified_interpretations,
)

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / "projects/risk-prediction/src/assets/study/study_cases.json"
PERSONAS = ROOT / "scripts/study/study-personas.json"
OUTPUT = ROOT / "projects/risk-prediction/src/assets/study/study_patient_summaries.json"

CASE_IDS = ("A1", "B1", "A2", "B2")

# Only direct clinical measurements. Derived/model-only features and
# categorical encodings are deliberately excluded from FHIR Observations.
DIRECT_MEASUREMENTS = {
    "BMI 0.0",
    "Weight 0.0",
    "Standing height 0.0",
    "Waist circumference 0.0",
    "Hip circumference 0.0",
    "Sitting height 0.0",
    "Pulse rate, automated reading 0.0",
    "Cholesterol 0.0",
    "HDL cholesterol 0.0",
    "Triglycerides 0.0",
    "Glucose 0.0",
    "HbA1c 0.0",
    "C-reactive protein 0.0",
    "Cystatin C 0.0",
    "Gamma glutamyltransferase 0.0",
}

VITAL_PREFIXES = (
    "BMI", "Weight", "Standing height", "Waist circumference",
    "Hip circumference", "Sitting height", "Pulse rate",
)

def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))

def stable_id(prefix, value):
    digest = hashlib.sha256(value.encode("utf-8")).hexdigest()[:20]
    return f"{prefix}-{digest}"

def load_mappings(workbook):
    sheet = load_workbook(
        workbook, read_only=True, data_only=True
    )["Features"]

    rows = sheet.iter_rows(values_only=True)
    headers = next(rows)
    mapping = {}

    for values in rows:
        row = dict(zip(headers, values))
        model_name = str(row.get("Model Input Name") or "").strip()

        if model_name not in DIRECT_MEASUREMENTS:
            continue

        resource_type = str(row.get("Resource Type") or "").strip()
        code = str(row.get("Code") or "").strip()
        raw_unit = str(row.get("Observation Unit") or "").strip()

        if raw_unit.startswith("http://unitsofmeasure.org|"):
            unit = raw_unit.split("|", 1)[1]
        else:
            unit = raw_unit

        if resource_type != "Observation":
            continue

        # The workbook supplies system|code. Do not invent codes.
        if not code.startswith("http://loinc.org|"):
            continue

        loinc = code.partition("|")[2].strip()
        if not re.fullmatch(r"\d+-\d+", loinc):
            continue

        if not unit or unit.lower() in {"none", "nan"}:
            continue

        candidate = {
            "loinc": loinc,
            "unit": unit,
            "label": str(row.get("UKBB Name") or model_name),
        }

        if model_name in mapping and mapping[model_name] != candidate:
            raise ValueError(f"Ambiguous mapping: {model_name}")

        mapping[model_name] = candidate

    return mapping

def make_observations(patient_id, values, mappings):
    observations = []

    for model_name in sorted(DIRECT_MEASUREMENTS):
        if model_name not in values or model_name not in mappings:
            continue

        try:
            value = float(values[model_name])
        except (TypeError, ValueError):
            continue

        if not (-float("inf") < value < float("inf")):
            continue

        mapping = mappings[model_name]
        is_vital = model_name.startswith(VITAL_PREFIXES)

        observation = {
            "resourceType": "Observation",
            "id": stable_id("obs", f"{patient_id}:{model_name}"),
            "status": "final",
            "category": [{
                "coding": [{
                    "system": "http://terminology.hl7.org/CodeSystem/observation-category",
                    "code": "vital-signs" if is_vital else "laboratory"
                }]
            }],
            "code": {
                "coding": [{
                    "system": "http://loinc.org",
                    "code": mapping["loinc"]
                }],
                "text": mapping["label"]
            },
            "subject": {"reference": f"Patient/{patient_id}"},
            "valueQuantity": {
                "value": value,
                "unit": mapping["unit"],
                "system": "http://unitsofmeasure.org",
                "code": mapping["unit"]
            }
        }

        # No effectiveDateTime: the source provides no observation dates.
        observations.append(observation)

    return observations


def display_unit(unit):
    """Use readable labels without changing canonical FHIR UCUM codes."""
    return {
        "kg/m2": "kg/m²",
        "/min": "bpm",
        "mm[Hg]": "mmHg",
    }.get(unit, unit)


def build_summary(original_summary, observations, persona_values):
    """Combine FHIR-coded measurements with preserved study narratives."""
    summary = copy.deepcopy(original_summary)

    def normalize(label):
        return re.sub(r"\\s+", " ", label.strip()).casefold()

    def upsert(panel, primary, secondary, source):
        items = summary[panel]
        matches = [
            item for item in items
            if normalize(item["primary"]) == normalize(primary)
        ]

        if len(matches) > 1:
            raise ValueError(f"Duplicate summary label: {primary}")

        if matches:
            matches[0]["secondary"] = secondary
            matches[0]["source"] = source
        else:
            items.append({
                "primary": primary,
                "secondary": secondary,
                "source": source,
            })

    # Build display values from the generated FHIR Observations.
    for observation in observations:
        quantity = observation["valueQuantity"]
        raw_label = observation["code"]["text"]

        label = {
            "Waist Circumference": "Waist circumference",
        }.get(raw_label, raw_label)

        panel = (
            "vitalItems"
            if observation["category"][0]["coding"][0]["code"] == "vital-signs"
            else "labItems"
        )

        unit = display_unit(quantity["code"])
        displayed_value = f'{quantity["value"]:.2f} {unit}'

        upsert(
            panel,
            label,
            displayed_value,
            "WP6 synthetic cohort (FHIR-coded measurement)",
        )

    # WP6 provides derived BP averages, not the original dated readings.
    blood_pressure = (
        ("Systolic", "Systolic blood pressure_average"),
        ("Diastolic", "Diastolic blood pressure_average"),
    )

    for name, column in blood_pressure:
        raw_value = persona_values.get(column)

        if raw_value is None or raw_value == "":
            continue

        try:
            value = float(raw_value)
        except (TypeError, ValueError):
            raise ValueError(f"Invalid blood pressure value: {column}")

        if not (-float("inf") < value < float("inf")):
            raise ValueError(f"Non-finite blood pressure value: {column}")

        label = f"{name} blood pressure (average of automated and manual)"

        upsert(
            "vitalItems",
            label,
            f"{value:.1f} mmHg",
            "WP6 synthetic cohort (derived blood pressure average)",
        )

    return summary


def main():
    parser = argparse.ArgumentParser(
        description="Generate frozen Study Patient Summaries."
    )
    parser.add_argument(
        "--workbook",
        required=True,
        type=Path,
        help="Path to the FHIR feature-mapping Excel workbook.",
    )
    args = parser.parse_args()
    workbook = args.workbook.expanduser().resolve()

    if not workbook.is_file():
        parser.error(f"Workbook not found: {workbook}")

    catalog = read_json(CATALOG)
    personas = read_json(PERSONAS)["personas"]
    questionnaire = read_json(
        ROOT / "projects/risk-prediction/src/assets/lr_study_questionnaire.json"
    )
    mappings = load_mappings(workbook)
    feature_mappings = load_feature_mappings(workbook)

    output = {
        "schemaVersion": 1,
        "sourceCatalogVersion": catalog["catalogVersion"],
        "cases": {}
    }

    for case_id in CASE_IDS:
        case = catalog["cases"][case_id]
        patient_id = case["prediction"]["patient_id"]

        if case["patientProfile"]["id"] != patient_id:
            raise ValueError(f"{case_id}: Patient ID mismatch")

        if patient_id not in personas:
            raise ValueError(f"{case_id}: Missing persona")

        persona = personas[patient_id]

        if persona["stratum"] != case["prediction"]["resolved_stratum"]:
            raise ValueError(f"{case_id}: Stratum mismatch")

        patient = copy.deepcopy(case["patientProfile"])
        observations = make_observations(
            patient_id, persona["values"], mappings
        )

        questionnaire_response = make_questionnaire_response(
            questionnaire,
            case["questionnaireAnswers"],
            patient_id,
            case_id,
        )

        bundle = {
            "resourceType": "Bundle",
            "type": "collection",
            "entry": [
                {"resource": patient},
                *[{"resource": observation} for observation in observations],
                {"resource": copy.deepcopy(questionnaire)},
                {"resource": questionnaire_response}
            ]
        }

        summary = build_summary(
            case["patientSummary"],
            observations,
            persona["values"],
        )

        mapped_features = map_persona_features(
            persona["values"], feature_mappings
        )
        summary = apply_verified_interpretations(
            summary, mapped_features
        )

        output["cases"][case_id] = {
            "patientId": patient_id,
            "sourceCaseContentHash": case["contentHash"],
            "mappedFeatures": mapped_features,
            "patientSummary": summary,
            "fhirBundle": bundle
        }

        print(
            f"{case_id}: {patient_id} | "
            f"{len(observations)} coded FHIR observations | "
            f"{sum(len(v) for v in case['patientSummary'].values())} "
            f"existing summary items preserved"
        )

    if set(output["cases"]) != set(CASE_IDS):
        raise ValueError("Expected exactly four study cases")

    OUTPUT.write_text(
        json.dumps(output, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8"
    )

    print(f"\nCreated: {OUTPUT}")
    print("Original study_cases.json was not modified.")

if __name__ == "__main__":
    main()
