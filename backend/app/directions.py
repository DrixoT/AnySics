"""Directions in words, as a student reads them off the diagram: straight down, up the slope, out of the surface.

Angles are in degrees counter-clockwise from +x with y up, as the solver gives them. A direction within a few degrees
of a line the scene makes plain (straight up or down, level, along or across the slope a body rests on) is named by
that line; any other is named by its quarter (up and to the left).
"""

from math import cos, radians, sin

from app.schemas import Body, Scene, Surface, is_wall

# How far from a named line a direction may be and still take its name; the check itself allows 10°.
NEAR = 4.0


def angle_gap(first: float, second: float) -> float:
    """The angle between two directions, 0 to 180."""
    return abs((float(first) - float(second) + 180) % 360 - 180)


def support_surface(scene: Scene, body: Body | None) -> Surface | None:
    """The surface a body moves along: its own, or the one under the block it sits on."""
    if body is None:
        return None
    holder = body
    if body.onBodyId is not None:
        holder = next((other for other in scene.bodies if other.id == body.onBodyId), body)
    return next((surface for surface in scene.surfaces if surface.id == holder.surfaceId), None)


def _tilted(surface: Surface | None) -> bool:
    return surface is not None and not is_wall(surface) and angle_gap(float(surface.angleDeg) % 180, 0) > 0.5


def direction_words(angle: float, scene: Scene, body: Body | None = None) -> str:
    """A direction in words, read against the slope `body` rests on when it rests on one."""
    angle = float(angle) % 360
    surface = support_surface(scene, body)
    if _tilted(surface):
        theta = float(surface.angleDeg)
        for along in (theta, theta + 180):
            if angle_gap(angle, along) <= NEAR:
                return "up the slope" if sin(radians(along)) > 0 else "down the slope"
        if angle_gap(angle, theta + 90) <= NEAR:
            return "straight out of the slope"
        if angle_gap(angle, theta - 90) <= NEAR:
            return "into the slope"
    for line, words in ((270, "straight down"), (90, "straight up"), (0, "to the right"), (180, "to the left")):
        if angle_gap(angle, line) <= NEAR:
            return words
    up, right = sin(radians(angle)) > 0, cos(radians(angle)) > 0
    return f"{'up' if up else 'down'} and to the {'right' if right else 'left'}"


def motion_words(scene: Scene, body: Body | None, direction: float) -> str:
    """How a body starts to move, in words: "slides down the slope", "falls straight down", "moves up and to the left"."""
    words = direction_words(direction, scene, body)
    if body is not None and body.shape in ("ball", "cylinder", "ring") and support_surface(scene, body) is not None:
        verb = "rolls"
    elif words == "straight down" and support_surface(scene, body) is None:
        verb = "falls"
    elif words == "straight up" and support_surface(scene, body) is None:
        verb = "rises"
    elif support_surface(scene, body) is not None:
        verb = "slides"
    else:
        verb = "moves"
    return f"{verb} {words}"
