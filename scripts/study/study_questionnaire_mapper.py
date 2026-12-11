"""Convert frozen Study answers to a FHIR R4 QuestionnaireResponse."""

import copy


def make_questionnaire_response(questionnaire, answers, patient_id, case_id):
    used = set()

    def make_answer(question, raw):
        kind = question["type"]

        if kind == "choice":
            options = [
                option["valueCoding"]
                for option in question.get("answerOption", [])
                if "valueCoding" in option
            ]
            matching = [
                coding for coding in options
                if str(coding.get("code")) == str(raw)
            ]
            if len(matching) != 1:
                raise ValueError(
                    f"{case_id}: invalid choice {raw!r} "
                    f"for {question['linkId']}"
                )
            return {"valueCoding": copy.deepcopy(matching[0])}

        if kind == "boolean":
            if not isinstance(raw, bool):
                raise ValueError(f"{case_id}: invalid boolean answer")
            return {"valueBoolean": raw}

        if kind == "integer":
            if isinstance(raw, bool) or not isinstance(raw, int):
                raise ValueError(f"{case_id}: invalid integer answer")
            return {"valueInteger": raw}

        if kind == "decimal":
            if isinstance(raw, bool) or not isinstance(raw, (int, float)):
                raise ValueError(f"{case_id}: invalid decimal answer")
            return {"valueDecimal": raw}

        if kind in ("string", "text"):
            if not isinstance(raw, str):
                raise ValueError(f"{case_id}: invalid text answer")
            return {"valueString": raw}

        if kind == "date":
            if not isinstance(raw, str):
                raise ValueError(f"{case_id}: invalid date answer")
            return {"valueDate": raw}

        raise ValueError(
            f"{case_id}: unsupported question type {kind}"
        )

    def convert(items):
        result = []

        for question in items:
            link_id = question["linkId"]
            children = convert(question.get("item", []))

            if link_id not in answers:
                if children:
                    result.append({
                        "linkId": link_id,
                        "item": children,
                    })
                continue

            used.add(link_id)
            raw = answers[link_id]

            if raw is None:
                continue

            values = raw if isinstance(raw, list) else [raw]

            if not values:
                continue

            entry = {
                "linkId": link_id,
                "answer": [
                    make_answer(question, value)
                    for value in values
                ],
            }

            if children:
                entry["item"] = children

            result.append(entry)

        return result

    items = convert(questionnaire.get("item", []))

    unexpected = set(answers) - used
    if unexpected:
        raise ValueError(
            f"{case_id}: answers not found in Questionnaire: "
            f"{sorted(unexpected)}"
        )

    response = {
        "resourceType": "QuestionnaireResponse",
        "id": f"study-qr-{case_id.lower()}",
        "status": "in-progress",
        "subject": {
            "reference": f"Patient/{patient_id}"
        },
        "item": items,
    }

    # Do not invent a canonical Questionnaire URL.
    if questionnaire.get("url"):
        response["questionnaire"] = questionnaire["url"]

    # Do not invent an authored timestamp.
    return response
