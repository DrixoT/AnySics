"""The regime strip: whether the scene stays at rest or moves, and which way, as one value sweeps its range.

Every point comes from the solver itself (the same one that decides Analyze's reference answer), so the strip can never
disagree with what Analyze then plays. Each change between two samples is narrowed down by bisection.
"""

from math import cos, radians, sin
from typing import Literal

from pydantic import BaseModel, Field, StrictStr

from app.schemas import Body, Number, Scene, is_wall, validate_scene
from app.solver import is_classic, solve

RegimeField = Literal["mass", "angleDeg", "muS", "magnitude", "k"]
SAMPLES = 16
FINE_SAMPLES = 48
BISECTIONS = 6


class RegimeRequest(BaseModel):
    scene: Scene
    elementId: StrictStr
    field: RegimeField
    low: Number
    high: Number
    # A mass or a stiffness spans orders of magnitude: sampled (and drawn) on a log scale.
    scale: Literal["linear", "log"] = "linear"


class RegimeSegment(BaseModel):
    start: float
    end: float
    regime: Literal["static", "moving", "unsupported"]
    # Which way the block moves, in words ("down the slope"); None at rest or outside what the solver handles.
    way: str | None = None


class RegimeStrip(BaseModel):
    bodyId: str | None
    label: str | None
    segments: list[RegimeSegment] = Field(default_factory=list)


def with_value(scene: Scene, element_id: str, field: RegimeField, value: float) -> Scene:
    """The scene with one element's field set to `value`; a lower μs pulls μk down with it, as the scrubber does."""
    data = scene.model_dump()
    for group in ("bodies", "surfaces", "appliedForces", "springs"):
        for item in data[group]:
            if item["id"] == element_id and field in item:
                item[field] = value
                if field == "muS" and item.get("muK") is not None:
                    item["muK"] = min(item["muK"], value)
    return Scene.model_validate(data)


def subject(scene: Scene, element_id: str) -> Body | None:
    """The block whose motion the strip describes: the one edited, else the first resting on a surface, else the first."""
    return next((b for b in scene.bodies if b.id == element_id), None) \
        or next((b for b in scene.bodies if b.surfaceId is not None), None) \
        or (scene.bodies[0] if scene.bodies else None)


def _support(scene: Scene, body: Body):
    """The surface a block moves along: its own, or the one under the block it sits on."""
    base = next((b for b in scene.bodies if b.id == body.onBodyId), None)
    return next((s for s in scene.surfaces if s.id == (base.surfaceId if base is not None else body.surfaceId)), None)


def _way(scene: Scene, body: Body, direction_deg: float, slope: bool) -> str:
    """The motion in words. `slope` keeps slope words even at 0°, so an angle sweep does not change words at the start."""
    surface = _support(scene, body)
    if surface is None:
        return "up" if sin(radians(direction_deg)) > 0 else "down"
    if surface.pivot is not None:
        # On a seesaw a load that grips the plank rides round with it, across the plank: it goes up or down. One that
        # slides or rolls goes along the plank.
        along = cos(radians(direction_deg - float(surface.angleDeg)))
        if abs(along) < 0.7:
            return "up" if sin(radians(direction_deg)) > 0 else "down"
        rises = along * (1 if float(surface.angleDeg) >= 0 else -1) > 0
        return "up the plank" if rises else "down the plank"
    if not slope:
        return "to the right" if cos(radians(direction_deg)) > 0 else "to the left"
    # Up the slope is the way that climbs, whichever way the surface leans.
    along = cos(radians(direction_deg - float(surface.angleDeg)))
    rises = along * (1 if float(surface.angleDeg) >= 0 else -1) > 0
    if is_wall(surface):
        return "up the wall" if rises else "down the wall"
    return "up the slope" if rises else "down the slope"


def state(scene: Scene, element_id: str, field: RegimeField, value: float) -> tuple[str, str | None]:
    changed = with_value(scene, element_id, field, value)
    if validate_scene(changed):
        return "unsupported", None
    analysis = solve(changed)
    if not analysis.supported:
        return "unsupported", None
    if analysis.regime == "static":
        return "static", None
    body = subject(changed, element_id)
    motion = next((m for m in analysis.motion if body is not None and m.bodyId == body.id), None)
    if body is None or motion is None:
        # Other blocks move, but the strip's own block stays put (a top block on a frictionless base, a base that holds).
        return "static", None
    surface = _support(changed, body)
    slope = field == "angleDeg" or (surface is not None and float(surface.angleDeg) != 0)
    return "moving", _way(changed, body, motion.directionDeg, slope)


def regime_strip(request: RegimeRequest) -> RegimeStrip:
    low, high = float(request.low), float(request.high)
    body = subject(request.scene, request.elementId)
    if high <= low:
        return RegimeStrip(bodyId=body.id if body else None, label=body.label if body else None)
    at = lambda value: state(request.scene, request.elementId, request.field, value)  # noqa: E731
    # The general solver is quick, so the scenes it solves are swept finer: a narrow window at rest between three blocks still shows.
    samples = SAMPLES if is_classic(request.scene) else FINE_SAMPLES
    if request.scale == "log" and low > 0:
        values = [low * (high / low) ** (index / (samples - 1)) for index in range(samples)]
    else:
        values = [low + (high - low) * index / (samples - 1) for index in range(samples)]
    states = [at(value) for value in values]
    segments: list[RegimeSegment] = []
    start = low
    for index in range(1, samples):
        if states[index] == states[index - 1]:
            continue
        # The change lies between two samples: halve the gap until it is a 64th of a step.
        left, right = values[index - 1], values[index]
        for _ in range(BISECTIONS):
            middle = (left + right) / 2
            if at(middle) == states[index - 1]:
                left = middle
            else:
                right = middle
        boundary = (left + right) / 2
        segments.append(RegimeSegment(start=start, end=boundary, regime=states[index - 1][0], way=states[index - 1][1]))
        start = boundary
    segments.append(RegimeSegment(start=start, end=high, regime=states[-1][0], way=states[-1][1]))
    return RegimeStrip(bodyId=body.id if body else None, label=body.label if body else None, segments=segments)
