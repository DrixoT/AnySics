import os
import re
import json
import logging

import anthropic

from app.encode import physical_scene
from app.schemas import Analysis, Finding, Scene
from app.hints import templates

logger = logging.getLogger(__name__)

MODEL = "claude-sonnet-5-5"
# Claude Sonnet 5.5 refuses forced tool use (a tool_choice of "tool" or "any" is a 400), so each answer comes back as
# JSON text: a structured output holds it to a JSON schema, or for a schema too large to compile, the prompt carries
# the schema (see `schema_text`). Thinking is on by default on this model and counts against max_tokens, so the limits
# leave room for it.
ANALYSIS_MAX_TOKENS = 16000
HINT_MAX_TOKENS = 4000


def _every_field_required(node):
    """The schema with every property of every object required and no defaults, so the model decides each field.

    A default would otherwise reach the model as a hint in the description (the SDK moves it there): "{default: static}".
    """
    if isinstance(node, list):
        return [_every_field_required(item) for item in node]
    if not isinstance(node, dict):
        return node
    out = {}
    for key, value in node.items():
        if key == "default":
            continue
        if key in ("properties", "$defs") and isinstance(value, dict):
            out[key] = {name: _every_field_required(sub) for name, sub in value.items()}
        else:
            out[key] = _every_field_required(value)
    if out.get("type") == "object" and isinstance(out.get("properties"), dict):
        out["required"] = list(out["properties"])
    return out


def answer_format(schema) -> dict:
    """The output_config format for a JSON answer; the SDK's transform drops what the API can't constrain."""
    if isinstance(schema, type):
        schema = schema.model_json_schema()
    return {"type": "json_schema", "schema": anthropic.transform_schema(_every_field_required(schema))}


def _untitled(node):
    """The schema without its titles, which only repeat the field names (a field called title is kept)."""
    if isinstance(node, list):
        return [_untitled(item) for item in node]
    if not isinstance(node, dict):
        return node
    return {key: {name: _untitled(sub) for name, sub in value.items()} if key in ("properties", "$defs") and isinstance(value, dict)
            else _untitled(value) for key, value in node.items() if key != "title"}


def schema_text(schema) -> str:
    """A JSON answer's schema written into the prompt, on one line, with every field required.

    For an answer too complex for a structured output: the API refuses to compile the grammar of a large schema ("The
    compiled grammar is too large"), so the prompt carries the schema and the answer is checked once it arrives.
    """
    if isinstance(schema, type):
        schema = schema.model_json_schema()
    return json.dumps(_untitled(_every_field_required(schema)), ensure_ascii=False, separators=(",", ":"))


ANALYSIS_FORMAT = answer_format(Analysis)
HINT_FORMAT = answer_format({"type": "object", "properties": {"hints": {"type": "array", "items": {
    "type": "object", "properties": {"question": {"type": "string"}, "explanation": {"type": "string"}},
    "required": ["question", "explanation"], "additionalProperties": False,
}}}, "required": ["hints"], "additionalProperties": False})
ANALYSIS_SYSTEM = (
    "You solve a 2D Newtonian mechanics problem for a high school student. Your answer is one JSON object in the "
    "required format.\n\n"
    "The user message is a JSON scene in a physical frame: x points right, y points UP, and every angle, in the scene "
    "and in your answer, is in degrees counter-clockwise from +x (0 is right, 90 is up, 180 is left, 270 is down). "
    "Positions on the screen do not matter and are not given. g is in m/s^2.\n"
    "Scene fields: surfaces (angleDeg: the surface rises to the right at this angle, falls to the right when negative, "
    "0 is horizontal, and 90 or -90 is an upright wall, see relations; muS and muK are the static and kinetic friction "
    "coefficients), bodies (massKg; \"on\" is the "
    "surface a block rests on; \"onBlock\" is the block another block sits on, with muS and muK between the two; "
    "\"hanging\": true is a block held up by a rope or a spring; \"free\": true is a block in the air that nothing "
    "holds), pulleys and ropes (massless, inextensible ropes, each over one frictionless pulley, massless unless it has "
    "massKg, or with overPulley null tied straight between two blocks on one surface), appliedForces (a push or pull on a block, "
    "magnitudeN at angleDeg), springs (a massless spring that ties a block to a fixed post along its surface, or hangs "
    "a block from a fixed hook above it: kNPerM is its stiffness, restM its natural length, stretchM its stretch in m, "
    "positive when stretched and negative when squeezed, and post the side the post or hook is on), tethers (a massless "
    "rope that ties a block to a fixed post at one end of its surface, or a hanging block to a fixed hook above it; post "
    "says which way the post or hook is from the block) and relations "
    "(plain statements of which way each rope or spring pulls each block, which blocks touch and can push each other, "
    "and which block sits on which). Treat blocks as particles. Without medium there is no air: ignore it.\n"
    "medium, when given, is the fluid the whole scene is in (its name, densityKgPerM3 and viscosityPaS), and each body "
    "then carries fluid: its volumeL, its buoyancyN (density times volume times g) and the drag coefficients "
    "dragLinearNsPerM (b) and dragQuadraticNs2PerM2 (c). The fluid pushes every body straight up with buoyancyN, so use "
    "m g minus buoyancyN as the body's weight wherever its weight pulls or presses (normal forces, the pull along a "
    "slope, a hanging or falling body, drive, a pendulum, a seesaw), while its mass, the inertia that resists "
    "acceleration, stays m: a body in the air with nothing holding it starts at (m g minus buoyancyN) / m, upward when "
    "buoyancyN is the larger. The fluid also drags a body that moves against its velocity with b v + c v^2, so a body "
    "at rest feels no drag. A seesaw's plank feels no fluid.\n"
    "A body with shape ball, cylinder or ring is round, with I = k m r^2 about its centre (k is 2/5, 1/2 or 1). On a "
    "surface it rolls: friction at its contact point turns it as well as pushing it. While it rolls without slipping "
    "(a = r alpha), friction is static and of size k m a, so the body accelerates at the net pull along the surface over "
    "(1 + k) m; it slips when that would take more than muS times N, and then friction is kinetic, muK times N, against "
    "the slip of its contact point. Friction is zero on a round body at rest, so friction never holds one still on a "
    "slope.\n"
    "A pulley with massKg M is a uniform disc, I = 1/2 M r^2, that the rope turns without slipping. Turning it takes "
    "1/2 M a, so while it turns the tension is larger by 1/2 M a on the side the rope runs toward, and the blocks "
    "accelerate at the net pull over their masses plus 1/2 M. At rest both sides pull equally. Give each block its own "
    "tension.\n"
    "A tether pulls its block only toward its post or hook, never pushes, and is slack (no force) while the block stays "
    "put or moves toward it on its own. It is tied snug, not stretched: it pulls only when friction alone cannot hold "
    "the block at rest, and then only what friction cannot hold, with static friction at muS times N; those two forces "
    "are then optional.\n"
    "A body with shape car runs on light wheels that turn freely: its surface pushes on it but gives it no friction "
    "along it, whatever muS and muK say.\n"
    "A body with velocityMps (its speed's parts to the right and up) already moves as the scene is let go. Its speed changes no force at that instant "
    "but the drag of a medium (none without one): report the forces, and its acceleration, as for a body at rest with "
    "nothing rubbing it, plus that drag against its velocity, and give in motion the direction of its acceleration, "
    "which may slow it down. With no acceleration at all the regime is \"static\" even though it moves.\n"
    "A tether with swingDeg is a pendulum: its hook is beside the block, the rope swingDeg from straight down, and the "
    "block is let go from rest. Nothing moves toward the hook yet, so the tension is m g cos(swingDeg) along the rope "
    "toward the hook, and the block starts along its arc, perpendicular to the rope and downward, at g sin(swingDeg).\n"
    "A surface with seesaw is a plank that turns about a fixed fulcrum, pivotAt along it from its left end, with "
    "plankMassKg spread evenly over plankLengthM; it is let go from rest at its angleDeg (0 is level). Treat each body "
    "on it as a point on the plank's top line, which runs through the pivot, at its distance x from the pivot along the "
    "plank (positive toward the plank's right end, see relations), with W its weight (m g, less buoyancyN in a medium). "
    "The weights' torques about the pivot give the plank an angular acceleration alpha = torque / I, counter-clockwise "
    "positive, with torque = -cos(angleDeg) (sum of W x + plankMassKg g d) and I = plankMassKg (L^2 / 12 + d^2) + sum "
    "of m x^2, where d is the distance along the plank of its middle from the pivot; when restsOnGround names the end "
    "that torque would push further down, the ground holds the plank and alpha is 0. Each body starts across the plank "
    "(at angleDeg + 90) at alpha x, and the plank pushes it with N = W cos(angleDeg) + m alpha x at angleDeg + 90 (a "
    "body whose N would be negative leaves the plank and falls on its own, and the plank turns without it). Along a "
    "tilted plank a block needs a friction of W sin(angleDeg) up the plank to stay put: static when that is at most "
    "muS N, else kinetic, muK N up the plank, while the block slides down it at the rest of that pull over m; a ball, "
    "cylinder or ring rolls down it as on a slope, and a car feels no friction. Friction acts along the line through "
    "the pivot, so it never turns the plank. A body's motion is the direction and size of the sum of its acceleration "
    "across the plank and along it. When nothing moves the regime is \"static\".\n"
    "pieces are dominoes or bricks standing still until something hits them: they are not bodies, so report nothing "
    "for them.\n\n"
    "Report, using the exact ids from the scene for every bodyId and exertedBy:\n"
    "- forces: every force on every body. gravity (exertedBy \"earth\", straight down), normal (exertedBy the surface id, "
    "perpendicular to the surface; between two touching or stacked blocks, exertedBy the other block's id, each block "
    "pushed away from the other), friction (exertedBy the surface id, or the other block's id between stacked blocks, "
    "along the surface; omit it when it is zero), tension (exertedBy the rope id or the tether id, along the rope, one per rope on a "
    "block, a tether's toward its post or hook), spring (exertedBy the spring id, toward the post or hook when stretched and away from it when squeezed, "
    "of size kNPerM times the size of stretchM), applied (exertedBy \"hand\"), and in a medium buoyancy (exertedBy "
    "\"fluid\", straight up, of size buoyancyN, on every body) and drag (exertedBy \"fluid\", against the velocity of a "
    "body that already moves; omit it at rest). magnitude is in N and never "
    "negative; angleDeg is in [0, 360). Friction carries regime \"static\" or \"kinetic\"; every other force has "
    "regime null. optional is true only for a force whose size Newton's laws leave open (two rough blocks tied "
    "together at rest share their friction in many ways, and so do friction and a tether that both hold a block), else "
    "false.\n"
    "- drive: the size in N, never negative, of the net pull of everything except friction along the line of possible "
    "motion of the blocks that move together (weight components along the slopes, hanging weights, applied "
    "components, spring force). For two hanging blocks it is the difference of their weights. 0 when blocks slip on "
    "each other or move separately, and 0 with a pendulum or a seesaw.\n"
    "- maxStaticFriction: muS times the normal force, summed over the surfaces under those blocks, in N; 0 without a "
    "surface, or when drive is 0 for that reason.\n"
    "- regime: \"static\" when nothing moves (friction can hold everything at rest, drive no larger than "
    "maxStaticFriction; two hanging blocks of equal weight; a tether holds the block), otherwise \"moving\" (a round body that rolls is moving). Friction is static and equals what is needed to hold while "
    "nothing moves, and kinetic, muK times the normal force, while a block slides.\n"
    "- acceleration: the size in m/s^2 of the acceleration of the first moving block by label, 0 when static.\n"
    "- tension: the tension in N of the first rope in the scene, on the side of the first block it joins (the first "
    "tether's when there is no rope, 0 when it is slack), or null without a rope or a tether.\n"
    "- motion: when moving, one entry per accelerating body with directionDeg, the direction of its acceleration (the "
    "way it moves from rest), and "
    "acceleration, the size of that body's own acceleration in m/s^2 (blocks that slip on each other differ); empty "
    "when static.\n"
    "- With a spring, every value is the one at the instant the scene is let go: from rest, or for a body that already "
    "moves along its surface (a car pulling the spring, say), at its starting speed.\n"
    "- supported true, reason null.\n"
    "- hint: one short sentence a high school student can follow, with no dashes."
)
HINT_SYSTEM = (
    "The solver has already established that the student is wrong about each listed force. Do not contradict it. "
    "An optional finding is not a mistake and must not be worded as one. "
    "The user message holds the scene (same conventions as the solver: y up, angles in degrees counter-clockwise "
    "from +x), the solver's correct forces, and the findings. "
    "Answer with JSON in the required format: one hint per finding, each with one question and one explanation, in "
    "the same order as the findings. Each must be ONE short sentence "
    "for a high school student, with no dashes. The question must not give away the answer. "
    "Fit each sentence to this scene (a slope, a rope, a surface without friction), and say directions in words "
    "such as straight down, up the slope or straight out of the surface, never as an angle in degrees."
)


def stub_mode() -> bool:
    return os.getenv("ANYSICS_LLM") == "stub"


def server_key() -> str:
    """A key set where the backend runs, used when the browser sends none (a study machine, say).

    The name is AnySics's own so that an ANTHROPIC_API_KEY exported for other tools is never billed by accident.
    """
    return os.getenv("ANYSICS_ANTHROPIC_KEY", "").strip()


def client_for_key(key: str):
    return anthropic.Anthropic(api_key=key)


class NotJSON(ValueError):
    """The reply holds no JSON object."""


def _json_answer(response) -> dict:
    """The JSON object the reply's text holds. Thinking blocks come first on this model, so blocks are read by type.

    With a structured output the text is the object alone. An answer whose schema is only in the prompt can come
    wrapped in a sentence or a code fence, so the first object in the text is taken.
    """
    text = "".join(getattr(block, "text", "") for block in response.content if getattr(block, "type", None) == "text")
    stop = getattr(response, "stop_reason", None)
    if not text.strip():
        raise NotJSON(f"the reply has no answer text (stop_reason {stop})")
    decoder, start = json.JSONDecoder(), text.find("{")
    while start != -1:
        try:
            return decoder.raw_decode(text, start)[0]
        except json.JSONDecodeError:
            start = text.find("{", start + 1)
    raise NotJSON(f"the reply text holds no JSON object (stop_reason {stop})")


def _lowercase_labels(answer):
    """Structured outputs don't guarantee the case of enum values, so a "Moving" regime is read as "moving"."""
    if not isinstance(answer, dict):
        return answer
    items = [answer] + [force for force in answer.get("forces") or [] if isinstance(force, dict)]
    for item in items:
        for key in ("type", "regime"):
            if isinstance(item.get(key), str):
                item[key] = item[key].lower()
    return answer


def _one_clean_sentence(value: str) -> bool:
    return not any(mark in value for mark in ("—", "–")) and len(re.findall(r"[.!?](?:\s|$)", value.strip())) <= 1


def analyze(scene: Scene, key: str, reference: Analysis) -> Analysis:
    if stub_mode():
        return reference
    response = client_for_key(key).messages.create(
        model=MODEL, max_tokens=ANALYSIS_MAX_TOKENS, system=ANALYSIS_SYSTEM,
        messages=[{"role": "user", "content": json.dumps(physical_scene(scene))}],
        output_config={"format": ANALYSIS_FORMAT},
    )
    return Analysis.model_validate(_lowercase_labels(_json_answer(response)))


def hint_request(findings: list[Finding], reference: Analysis, scene: Scene) -> str:
    """What the hint writer sees: the scene, the solver's correct forces, and the findings to phrase."""
    forces = [
        {"bodyId": f.bodyId, "type": f.type, "magnitudeN": f.magnitude, "angleDeg": f.angleDeg, "exertedBy": f.exertedBy}
        for f in reference.forces
    ]
    return json.dumps({"scene": physical_scene(scene), "correctForces": forces, "findings": [f.model_dump() for f in findings]})


def phrase(findings: list[Finding], reference: Analysis, scene: Scene, key: str) -> list[dict[str, str]]:
    fallback = templates(findings, reference, scene)
    if stub_mode() or not findings or not key:
        return fallback
    try:
        # Phrasing two sentences needs little thought, and the student is waiting on Check: low effort.
        response = client_for_key(key).messages.create(
            model=MODEL, max_tokens=HINT_MAX_TOKENS, system=HINT_SYSTEM,
            messages=[{"role": "user", "content": hint_request(findings, reference, scene)}],
            output_config={"effort": "low", "format": HINT_FORMAT},
        )
        hints = _json_answer(response)["hints"]
    except Exception as exc:
        logger.warning("LLM hints fell back to templates: %s: %s", type(exc).__name__, exc)
        return fallback
    if not isinstance(hints, list) or len(hints) != len(findings) or any(
        not isinstance(h, dict) or not isinstance(h.get("question"), str) or
        not isinstance(h.get("explanation"), str) or
        not _one_clean_sentence(h["question"]) or not _one_clean_sentence(h["explanation"])
        for h in hints
    ):
        logger.warning("LLM hints fell back to templates: %s hints for %d findings, or one is not a single clean sentence",
                       len(hints) if isinstance(hints, list) else "no", len(findings))
        return fallback
    return hints
