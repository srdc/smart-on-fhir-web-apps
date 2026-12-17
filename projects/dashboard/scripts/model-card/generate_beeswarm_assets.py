import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd


def load_json(path):
    return json.loads(path.read_text())


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)

    with path.open("w") as file:
        json.dump(
            data,
            file,
            ensure_ascii=False,
            allow_nan=False,
            separators=(",", ":"),
        )


def get_deployed_strata(pipeline):
    return {
        name: data
        for name, data in pipeline["strata"].items()
        if data.get("deployed") is True
    }


def get_feature_values(feature, personas, transformed):
    if feature in personas.columns:
        return personas[feature]

    if feature in transformed.columns:
        return transformed[feature]

    raise KeyError(f"Feature not found: {feature}")


def serialize_values(values):
    result = []

    for value in values:
        if pd.isna(value):
            result.append(None)
        elif isinstance(value, np.generic):
            result.append(value.item())
        else:
            result.append(value)

    return result


def generate_disease_asset(
    disease,
    stratum,
    shap_dir,
    personas,
    transformed,
    shap_scale,
    top_k,
):
    stem = disease.replace(" ", "_")

    feature_names = load_json(
        shap_dir / f"{stem}_feature_names.json"
    )

    suffix = (
        "_shap_values_cal.npy"
        if shap_scale == "calibrated"
        else "_shap_values.npy"
    )

    contributions = np.load(
        shap_dir / f"{stem}{suffix}"
    )

    expected_shape = (len(personas), len(feature_names))

    if contributions.shape != expected_shape:
        raise ValueError(
            f"{stratum}/{disease}: unexpected SHAP shape "
            f"{contributions.shape}, expected {expected_shape}"
        )

    if not np.isfinite(contributions).all():
        raise ValueError(
            f"{stratum}/{disease}: non-finite SHAP values"
        )

    importance = np.abs(contributions).mean(axis=0)

    top_indices = np.argsort(
        -importance, kind="stable"
    )[:top_k]

    features = []

    for index in top_indices:
        feature = feature_names[index]

        values = get_feature_values(
            feature, personas, transformed
        )

        features.append({
            "name": feature,
            "mean_abs_shap": float(importance[index]),
            "contributions": contributions[:, index].tolist(),
            "values": serialize_values(values),
        })

    return {
        "stratum": stratum,
        "disease": disease,
        "shap_scale": shap_scale,
        "contribution_unit": "log_odds",
        "n_personas": len(personas),
        "features": features,
    }


def main():
    parser = argparse.ArgumentParser()

    parser.add_argument(
        "--stage-repo",
        type=Path,
        required=True,
    )

    parser.add_argument(
        "--shap-root",
        type=Path,
        required=True,
    )

    parser.add_argument(
        "--output",
        type=Path,
        required=True,
    )

    parser.add_argument(
        "--shap-scale",
        choices=["raw", "calibrated"],
        required=True,
    )

    parser.add_argument(
        "--top-k",
        type=int,
        default=12,
    )

    args = parser.parse_args()

    stage_repo = args.stage_repo.resolve()

    sys.path.insert(0, str(stage_repo / "deploy"))

    from predict import StagePredictor

    pipeline = load_json(
        stage_repo / "deploy/model_card_pipeline.json"
    )

    deployed_strata = get_deployed_strata(pipeline)

    total = 0

    for stratum, stratum_data in deployed_strata.items():

        print(f"\nProcessing {stratum}")

        personas = pd.read_csv(
            stage_repo
            / "deploy/synthetic_cohort"
            / stratum
            / "synthetic_personas.csv"
        )

        generated_predictions = pd.read_csv(
            args.shap_root / stratum / "predictions.csv"
        )

        if (
            generated_predictions["persona"].tolist()
            != personas["persona_id"].tolist()
        ):
            raise ValueError(
                f"{stratum}: persona order mismatch"
            )

        predictor = StagePredictor(
            stratum=stratum,
            project_root=stage_repo,
            verbose=False,
        )

        transformed = predictor.transform(personas)

        shap_dir = args.shap_root / stratum / "shap"

        for disease_data in stratum_data["per_disease"]:

            disease = disease_data["disease"]

            asset = generate_disease_asset(
                disease=disease,
                stratum=stratum,
                shap_dir=shap_dir,
                personas=personas,
                transformed=transformed,
                shap_scale=args.shap_scale,
                top_k=args.top_k,
            )

            stem = disease.replace(" ", "_")

            write_json(
                args.output / stratum / f"{stem}.json",
                asset,
            )

            total += 1

            print(f"  Generated: {disease}")

    print(f"\nGenerated {total} beeswarm assets.")


if __name__ == "__main__":
    main()