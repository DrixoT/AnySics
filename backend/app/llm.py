import os
import re
import json
import logging

import anthropic

from app.directions import direction_words
from app.encode import physical_scene
from app.schemas import Analysis, Finding, Scene, StudentForce
from app.hints import advice_template, diagnosis, situation, templates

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
HINT_FORMAT = answer_format({"type": "object", "properties": {
    "hints": {"type": "array", "items": {
        "type": "object", "properties": {"question": {"type": "string"}, "explanation": {"type": "string"}},
        "required": ["question", "explanation"], "additionalProperties": False,
    }},
    "advice": {"type": "string"},
}, "required": ["hints", "advice"], "additionalProperties": False})
ANALYSIS_RULES = (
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
)
ANALYSIS_HINT = "- hint: one short sentence a high school student can follow, with no dashes."
ANALYSIS_SYSTEM = ANALYSIS_RULES + "- supported true, reason null.\n" + ANALYSIS_HINT
# For a scene the solver cannot settle: Check then judges the student's arrows against the AI's own forces.
UNSOLVED_SYSTEM = (
    ANALYSIS_RULES
    + "- supported: true when Newton's laws settle every force at that instant, else false, with reason, one short "
      "sentence for the student on why (the scene leaves out a value the forces need, say).\n"
    + ANALYSIS_HINT + "\n\n"
    "AnySics's own solver could not settle this scene, and the second part of the user message says why. Work the "
    "forces out yourself from the rules above, for the instant the scene is let go. A body that a push lifts off its "
    "surface, or that a fluid floats up off it, no longer touches it, so that surface gives it no normal force and no "
    "friction; a rope that would go slack pulls with no force, so leave its tension out; a body in the air feels only "
    "its weight, the hand and the fluid; a body that already moves along a curve (a pendulum, a seesaw) still feels "
    "only the forces of the objects that touch it, the rope or the plank then also turning its path. A student's "
    "free-body diagram is checked against the directions and agents of your forces, not their sizes, so list every "
    "force that acts, each pointing the right way, and no other."
)
HINT_SYSTEM = (
    "You are a physics tutor for a high school student who is drawing the free-body diagram of a 2D mechanics scene "
    "and has just pressed Check. The checker has already decided which of the student's arrows are right and what is "
    "wrong with the others (the findings). Do not contradict it. An optional finding is not a mistake and must not be "
    "worded as one: the student may draw that force or leave it out. An arrow with no object named yet (exertedBy "
    "null) is judged on its direction alone, so never call it wrong for that. Beside its forces the student draws each "
    "body's acceleration as an arrow of type acceleration (a), which is no force: it has no object behind it and its "
    "size is in m/s². A body that accelerates takes one a arrow, pointing the way its forces add up to (the net "
    "force), with size ΣF/m; a body whose forces cancel (at rest, or at a steady speed) has a = 0 and takes none. "
    "Findings on an a arrow are about the body's acceleration, never about a force.\n\n"
    "The user message is JSON: the scene (same conventions as the solver: x right, y up, angles in degrees "
    "counter-clockwise from +x), the situation (each body in words: what it rests on, what holds or pushes it, how it "
    "starts to move), the correct forces, the student's arrows, the findings, and for each finding a diagnosis in "
    "words: what the student drew, what is right, and a plain baseline hint. checkedBy is \"solver\", or \"ai\" "
    "when the solver could not settle the scene and the correct forces are an AI's answer: sizes are then not "
    "judged and Play is off, so suggest neither. step is the exercise step the student checked from: \"forces\" "
    "(only which forces act, which way each points and, once named, what exerts it are judged, and which way each "
    "a points; sizes come in the next step, Sizes), \"sizes\" (the typed sizes are judged too, a's in m/s²) or "
    "\"axes\" (the student turns the axes and marks each force's moment about their origin, which the app judges "
    "itself; as in forces, sizes are not judged).\n\n"
    "Answer with JSON in the required format.\n"
    "- hints: one per finding, in the same order as the findings, each with one question and one explanation. The "
    "question nudges the student toward what to look at (what the body touches, which way it would slide, where the "
    "rope runs) and must not give the answer away. The explanation gives the answer and its physical reason. Improve "
    "on the baseline: fit it to this scene and to the arrow the student actually drew, and when the mistake is a common "
    "misconception, name the idea that fixes it (motion is not a force; a surface pushes straight out of itself, so N "
    "equals mg only on level ground with nothing else pressing; friction acts against the slide, or the slide there "
    "would be without it; static friction is only as large as it must be; a rope only pulls, along itself; weight "
    "points straight down even on a slope; a fluid buoys every body in it up and drags only on one that moves; the "
    "acceleration points along the net force, which need not be the way the body moves).\n"
    "- advice: the single most useful next step for the whole diagram, at most two short sentences, as a tutor would "
    "say it beside the Check button: start from the most basic force still wrong (the weight, then what touches the "
    "body, then ropes and springs, then the hand and the fluid, and the acceleration last) and say how to find it, "
    "without giving away what a question asks. With no findings, or only optional ones, say briefly that the diagram is right and suggest the "
    "next step: in forces, naming what exerts each arrow that names no object yet (tap it and pick), then going on to "
    "Sizes to give each force its size; in sizes, giving each force its size (and a its size in m/s²) where "
    "one has none, else going on to Axes or pressing Play my forces to see the motion; in axes, marking each force's "
    "moment about their origin and pressing Play my forces to see ΣF = m·a written on their axes.\n"
    "Each question and each explanation must be ONE short sentence for a high school student; write warmly and "
    "directly, with no dashes and no lists. Fit each sentence to this scene (a slope, a rope, a surface without "
    "friction), name bodies as the scene labels them (block A), use only the symbols mg, N, f, T, F, Fs, Fb, Fd and a, "
    "and say directions in words such as straight down, up the slope or straight out of the surface, never as an "
    "angle in degrees."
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


def _clean_sentences(value, most: int) -> bool:
    """A non-empty string of at most `most` sentences, with no dashes."""
    return isinstance(value, str) and bool(value.strip()) and not any(mark in value for mark in ("—", "–")) \
        and len(re.findall(r"[.!?](?:\s|$)", value.strip())) <= most


def _one_clean_sentence(value: str) -> bool:
    return _clean_sentences(value, 1)


def analyze(scene: Scene, key: str, reference: Analysis) -> Analysis:
    if stub_mode():
        return reference
    response = client_for_key(key).messages.create(
        model=MODEL, max_tokens=ANALYSIS_MAX_TOKENS, system=ANALYSIS_SYSTEM,
        messages=[{"role": "user", "content": json.dumps(physical_scene(scene))}],
        output_config={"format": ANALYSIS_FORMAT},
    )
    return Analysis.model_validate(_lowercase_labels(_json_answer(response)))


def analyze_unsolved(scene: Scene, key: str, reason: str | None) -> Analysis | None:
    """The AI's own forces for a scene the solver cannot settle, so Check can still judge the student's arrows; None
    when the AI cannot settle it either. Forces on a body the scene lacks are dropped, and an answer left with none is
    no answer. Getting every force right matters more here than speed, so it takes medium effort."""
    response = client_for_key(key).messages.create(
        model=MODEL, max_tokens=ANALYSIS_MAX_TOKENS, system=UNSOLVED_SYSTEM,
        messages=[{"role": "user", "content": [
            {"type": "text", "text": json.dumps(physical_scene(scene))},
            {"type": "text", "text": f"The solver stopped with: {reason or 'no reason given'}"},
        ]}],
        output_config={"effort": "medium", "format": ANALYSIS_FORMAT},
    )
    answer = Analysis.model_validate(_lowercase_labels(_json_answer(response)))
    bodies = {body.id for body in scene.bodies}
    forces = [force for force in answer.forces if force.bodyId in bodies]
    if not answer.supported or not forces:
        return None
    return answer.model_copy(update={"forces": forces, "motion": [item for item in answer.motion if item.bodyId in bodies], "reason": None})


def hint_request(findings: list[Finding], reference: Analysis, scene: Scene, student_forces: list[StudentForce] = (), judge: str = "solver",
                 step: str = "sizes") -> str:
    """What the hint writer sees: the scene and what happens in it, the correct forces and the student's arrows (each
    with its direction in words), the findings to word, and each finding's diagnosis with its written baseline."""
    bodies = {body.id: body for body in scene.bodies}
    forces = [
        {"bodyId": f.bodyId, "type": f.type, "magnitudeN": f.magnitude, "angleDeg": f.angleDeg, "exertedBy": f.exertedBy,
         "direction": direction_words(f.angleDeg, scene, bodies.get(f.bodyId)), **({"optional": True} if f.optional else {})}
        for f in reference.forces
    ]
    # The student's `a` arrow has no agent, and its size is in m/s².
    drawn = [
        {"id": f.id, "bodyId": f.bodyId, "type": f.type, "angleDeg": f.angleDeg, "direction": direction_words(f.angleDeg, scene, bodies.get(f.bodyId)),
         **({"accelerationMs2": f.magnitude} if f.type == "acceleration" else {"exertedBy": f.exertedBy or None, "magnitudeN": f.magnitude})}
        for f in student_forces
    ]
    return json.dumps({
        "scene": physical_scene(scene), "situation": situation(reference, scene), "checkedBy": judge, "step": step,
        "correctForces": forces, "studentForces": drawn, "findings": [f.model_dump() for f in findings],
        "diagnosis": [diagnosis(f, reference, scene, student_forces) for f in findings],
    }, ensure_ascii=False)


def feedback(findings: list[Finding], reference: Analysis, scene: Scene, key: str, student_forces: list[StudentForce] = (),
             judge: str = "solver", step: str = "sizes") -> tuple[list[dict[str, str]], str]:
    """The hints for the findings, in their order, and one line of advice for the whole diagram.

    The AI words both when there is a key; the written ones stand in for whatever part of its reply fails the checks
    (a hint per finding, one clean sentence each; advice of at most two), and for all of it without a key.
    """
    hints = templates(findings, reference, scene, student_forces)
    advice = advice_template(findings, reference, scene, student_forces, judge, step)
    if stub_mode() or not key:
        return hints, advice
    try:
        # Two sentences per finding and a line of advice need little thought, and the student is waiting on Check.
        response = client_for_key(key).messages.create(
            model=MODEL, max_tokens=HINT_MAX_TOKENS, system=HINT_SYSTEM,
            messages=[{"role": "user", "content": hint_request(findings, reference, scene, student_forces, judge, step)}],
            output_config={"effort": "low", "format": HINT_FORMAT},
        )
        answer = _json_answer(response)
    except Exception as exc:
        logger.warning("LLM hints fell back to templates: %s: %s", type(exc).__name__, exc)
        return hints, advice
    worded = answer.get("hints") if isinstance(answer, dict) else None
    if not isinstance(worded, list) or len(worded) != len(findings) or any(
        not isinstance(h, dict) or not _one_clean_sentence(h.get("question")) or not _one_clean_sentence(h.get("explanation"))
        for h in worded
    ):
        logger.warning("LLM hints fell back to templates: %s hints for %d findings, or one is not a single clean sentence",
                       len(worded) if isinstance(worded, list) else "no", len(findings))
    else:
        hints = [{"question": h["question"].strip(), "explanation": h["explanation"].strip()} for h in worded]
    said = answer.get("advice") if isinstance(answer, dict) else None
    if _clean_sentences(said, 2):
        advice = said.strip()
    else:
        logger.warning("LLM advice fell back to the written one: %r", said)
    return hints, advice


def phrase(findings: list[Finding], reference: Analysis, scene: Scene, key: str) -> list[dict[str, str]]:
    """The hints alone, as `feedback` words them."""
    return feedback(findings, reference, scene, key)[0]
