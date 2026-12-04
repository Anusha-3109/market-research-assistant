"""Scores saved Ask answers with DeepEval. Started by `npm run eval:deepeval`
(scripts/deepeval-run.ts), which writes the input file and passes the
OpenRouter key in the environment; this script never reads .env files.

    python score.py <input.json> <output.json>

Questions the report covers get three metrics: faithfulness (against
everything Ask was given), answer relevancy, and contextual relevancy (the
facts the answer cites). Questions it does not cover are not scored here.
"""

import json
import os
import sys

os.environ["DEEPEVAL_DISABLE_DOTENV"] = "1"
os.environ["DEEPEVAL_TELEMETRY_OPT_OUT"] = "1"

import deepeval  # noqa: E402
from deepeval.metrics import (  # noqa: E402
    AnswerRelevancyMetric,
    ContextualRelevancyMetric,
    FaithfulnessMetric,
)
from deepeval.models import OpenRouterModel  # noqa: E402
from deepeval.test_case import LLMTestCase  # noqa: E402


def measure(metric, test_case):
    try:
        metric.measure(test_case)
        return {"score": float(metric.score), "reason": metric.reason, "error": None}, metric.evaluation_cost
    except Exception as error:  # one failed metric must not stop the others
        return {"score": None, "reason": None, "error": type(error).__name__}, None


def main(input_path, output_path):
    with open(input_path, encoding="utf-8") as f:
        job = json.load(f)
    model = OpenRouterModel(
        model=job["judge"],
        api_key=os.environ["OPENROUTER_API_KEY"],
        base_url=job["baseUrl"],
        temperature=0,
        cost_per_input_token=job.get("pricePrompt"),
        cost_per_output_token=job.get("priceCompletion"),
    )
    options = {"threshold": job["threshold"], "model": model, "include_reason": True, "async_mode": False}
    items, cost, cost_known = [], 0.0, True
    for n, c in enumerate(job["cases"], start=1):
        item = {
            "caseId": c["caseId"],
            "question": c["question"],
            "expect": c["expect"],
            "notInReport": c["notInReport"],
            "faithfulness": None,
            "answerRelevancy": None,
            "contextualRelevancy": None,
        }
        if c["expect"] == "answered":
            runs = [
                ("faithfulness", FaithfulnessMetric(**options), c["context"]),
                ("answerRelevancy", AnswerRelevancyMetric(**options), None),
            ]
            # Contextual relevancy needs the facts the answer cites; an answer citing none is not scored.
            if c["cited"]:
                runs.append(("contextualRelevancy", ContextualRelevancyMetric(**options), c["cited"]))
            for name, metric, context in runs:
                test_case = LLMTestCase(input=c["question"], actual_output=c["answer"], retrieval_context=context)
                result, spent = measure(metric, test_case)
                item[name] = result
                if spent is not None:
                    cost += spent
                elif result["error"] is None:
                    cost_known = False  # scored, but no price known for the judge
        items.append(item)
        print(f"  {n}/{len(job['cases'])} {c['caseId']}: {c['question']}", flush=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump({"items": items, "costUsd": round(cost, 6) if cost_known else None, "deepevalVersion": deepeval.__version__}, f, indent=1)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: python score.py <input.json> <output.json>")
    main(sys.argv[1], sys.argv[2])
