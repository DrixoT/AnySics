import os
import re
import json

import anthropic

from app.schemas import Analysis, Finding, Scene
from app.hints import templates

MODEL = "claude-sonnet-5-5"
ANALYSIS_TOOL = {"name": "report_analysis", "description": "Return the complete mechanics analysis.", "input_schema": Analysis.model_json_schema()}
HINT_TOOL = {
    "name": "phrase_hints", "description": "Phrase hints for the listed findings.",
    "input_schema": {"type": "object", "properties": {"hints": {"type": "array", "items": {
        "type": "object", "properties": {"question": {"type": "string"}, "explanation": {"type": "string"}},
        "required": ["question", "explanation"], "additionalProperties": False,
    }}}, "required": ["hints"], "additionalProperties": False},
}
ANALYSIS_SYSTEM = (
    "You are solving a 2D Newtonian mechanics problem described as a JSON scene graph. "
    "Angles are measured from +x counter-clockwise, y points up, the surface rises to the right at angleDeg, "
    "s is position along the surface, and g is given. Return every force on every body, drive, maxStaticFriction, "
    "regime, acceleration, tension, motion and a one-sentence hint for a high school student, with no dashes. "
    "A spring ties a block to a post at one end of its surface (end 0 is the start, 1 the far end). There are 40 canvas units "
    "per metre and blocks are 56 units wide, so the spring's length is |s - end| * surface length - 28 units and its stretch "
    "x = length / 40 - rest metres, positive when stretched. Its force is k|x| along the surface, toward the post when "
    "stretched and away from it when compressed; report it as type spring exerted by the spring id, and give acceleration "
    "at the instant of release."
)
HINT_SYSTEM = (
    "The solver has already established that the student is wrong about each listed force. Do not contradict it. "
    "Return one question and one explanation for each finding in the same order. Each must be ONE short sentence "
    "for a high school student, with no dashes. The question must not give away the answer."
)


def stub_mode() -> bool:
    return os.getenv("ANYSICS_LLM") == "stub"


def client_for_key(key: str):
    return anthropic.Anthropic(api_key=key)


def _tool_input(response, tool_name: str):
    block = next((block for block in response.content if getattr(block, "type", None) == "tool_use" and getattr(block, "name", None) == tool_name), None)
    if block is None:
        raise ValueError("missing tool use")
    return block.input


def _one_clean_sentence(value: str) -> bool:
    return not any(mark in value for mark in ("—", "–")) and len(re.findall(r"[.!?](?:\s|$)", value.strip())) <= 1


def analyze(scene: Scene, key: str, reference: Analysis) -> Analysis:
    if stub_mode():
        return reference
    response = client_for_key(key).messages.create(
        model=MODEL, max_tokens=2000, system=ANALYSIS_SYSTEM,
        messages=[{"role": "user", "content": scene.model_dump_json()}],
        tools=[ANALYSIS_TOOL], tool_choice={"type": "tool", "name": "report_analysis"},
    )
    return Analysis.model_validate(_tool_input(response, "report_analysis"))


def phrase(findings: list[Finding], reference: Analysis, scene: Scene, key: str) -> list[dict[str, str]]:
    fallback = templates(findings, reference, scene)
    if stub_mode() or not findings:
        return fallback
    try:
        response = client_for_key(key).messages.create(
            model=MODEL, max_tokens=2000, system=HINT_SYSTEM,
            messages=[{"role": "user", "content": json.dumps([f.model_dump() for f in findings])}],
            tools=[HINT_TOOL], tool_choice={"type": "tool", "name": "phrase_hints"},
        )
        hints = _tool_input(response, "phrase_hints")["hints"]
        if len(hints) != len(findings) or any(
            not isinstance(h, dict) or not isinstance(h.get("question"), str) or
            not isinstance(h.get("explanation"), str) or
            not _one_clean_sentence(h["question"]) or not _one_clean_sentence(h["explanation"])
            for h in hints
        ):
            return fallback
        return hints
    except Exception:
        return fallback
