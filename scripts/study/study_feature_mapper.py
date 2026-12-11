"""Lossless WP6 persona-to-mapping transformation for the isolated Study."""

from collections import defaultdict
from openpyxl import load_workbook

CASE_BOOLEAN_FEATURES = {
    "Smoking early onset": "Started smoking before age 18",
    "pain_any": "Pain: any site",
    "pain_musculoskeletal": "Pain: musculoskeletal (back, neck/shoulder, hip, knee)",
    "pain_visceral": "Pain: visceral (chest, abdominal)",
    "pain_head_or_facial": "Pain: head or facial",
}

CASE_COUNT_FEATURES = {
    "leisure_count": "Leisure/social activities",
    "dental_problems_count": "Dental problems",
}

UNIT_PREFIX = "http://unitsofmeasure.org|"


def load_feature_mappings(workbook_path):
    """Index the Features sheet by exact model input name."""
    workbook = load_workbook(
        workbook_path, read_only=True, data_only=True
    )
    sheet = workbook["Features"]
    rows = sheet.iter_rows(values_only=True)
    headers = next(rows)

    index = defaultdict(list)

    for row_number, values in enumerate(rows, start=2):
        row = dict(zip(headers, values))
        name = str(row.get("Model Input Name") or "").strip()

        if not name:
            continue

        raw_unit = str(row.get("Observation Unit") or "").strip()

        if raw_unit.startswith(UNIT_PREFIX):
            unit = raw_unit[len(UNIT_PREFIX):]
        else:
            unit = raw_unit or None

        index[name].append({
            "workbookRow": row_number,
            "modelInputName": name,
            "modelDisplayName": row.get("Model Display Name"),
            "resourceType": row.get("Resource Type"),
            "code": row.get("Code"),
            "unit": unit,
            "mapping": row.get("Mapping"),
            "modelMapping": row.get("Model mapping"),
            "path": row.get("Path"),
            "dataType": row.get("Data Type"),
            "modelDataType": row.get("Model data type"),
            "aggregation": row.get("Model aggregation"),
            "notes": row.get("Notes"),
        })

    workbook.close()
    return dict(index)


def verified_interpretation(name, value, mappings):
    """
    Interpret only explicitly verified WP6 derived feature families.
    Do not infer diagnoses or reconstruct source FHIR resources.
    """
    if len(mappings) != 1:
        return None

    mapping = mappings[0]
    resource_type = str(mapping.get("resourceType") or "").strip()

    if name in CASE_BOOLEAN_FEATURES and resource_type == "Derived":
        try:
            numeric = float(value)
        except (TypeError, ValueError):
            return None

        if numeric in (0.0, 1.0):
            return {
                "displayValue": "Yes" if numeric == 1 else "No",
                "interpretationType": "derived_boolean",
                "summaryLabel": CASE_BOOLEAN_FEATURES[name],
            }

    if name in CASE_COUNT_FEATURES:
        try:
            numeric = float(value)
        except (TypeError, ValueError):
            return None

        if numeric.is_integer() and numeric >= 0:
            return {
                "displayValue": str(int(numeric)),
                "interpretationType": "derived_count",
                "summaryLabel": CASE_COUNT_FEATURES[name],
            }

    return None


def map_persona_features(values, feature_mappings):
    """Retain every original persona feature, including unmapped ones."""
    result = {}

    for name, value in sorted(values.items()):
        mappings = feature_mappings.get(name, [])

        if not mappings:
            status = "unmapped"
        elif len(mappings) == 1:
            status = "mapped"
        else:
            status = "ambiguous"

        result[name] = {
            "rawValue": value,
            "mappingStatus": status,
            "workbookMappings": mappings,
            "interpretation": verified_interpretation(
                name, value, mappings
            ),
        }

    return result


def apply_verified_interpretations(summary, mapped_features):
    """
    Update display strings only for source-confirmed interpretations.
    Do not remove, relocate or create clinical records.
    """
    for feature in mapped_features.values():
        interpretation = feature["interpretation"]

        if interpretation is None:
            continue

        label = interpretation["summaryLabel"]
        displayed = interpretation["displayValue"]

        for panel_name in ("lifestyleItems", "surveyItems"):
            for item in summary[panel_name]:
                if item.get("primary") == label:
                    item["secondary"] = displayed

    return summary
