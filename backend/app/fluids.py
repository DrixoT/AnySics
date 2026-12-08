"""The fluid a scene is set in (`Scene.medium`), and what it does to each body in it.

The fluid fills the whole scene. It buoys every body up with the weight of the fluid the body displaces, B = rho V g,
and it drags a body that moves through it back against its velocity with D = b v + c v^2: the slow, viscous part
b = 3 pi mu d (Stokes's law, for a ball as big as the body) and the fast part c = 1/2 rho Cd A (the body's
cross-section A and its drag coefficient Cd). At rest a body feels no drag, so the drag grows from nothing as it speeds
up, until it balances the rest of the pull and the body moves at its terminal speed. A seesaw's plank, dominoes and
bricks are left out of the solver, and a rope, pulley or spring feels nothing.

A body is drawn as wide as a block, yet stands for a small object: its volume V (`Body.volume`, in litres, or
DEFAULT_VOLUME) sets its size in the fluid, as a cube (a block or a car), a ball, or a cylinder as long as it is wide
(a cylinder or a ring) of that volume, seen side on.
"""

from math import pi, sqrt
from typing import Literal

Medium = Literal["vacuum", "air", "water", "oil", "honey"]
MEDIA: tuple[str, ...] = ("vacuum", "air", "water", "oil", "honey")
# Density (kg/m^3) and viscosity (Pa s) of each fluid at about 20 degrees C; the oil is olive oil.
FLUIDS: dict[str, tuple[float, float]] = {
    "vacuum": (0.0, 0.0),
    "air": (1.204, 1.81e-5),
    "water": (998.0, 1.0e-3),
    "oil": (911.0, 0.081),
    "honey": (1420.0, 10.0),
}
# The volume a body has when none is set, in litres: a 1 kg block is then twice as dense as water.
DEFAULT_VOLUME = 0.5
# The smallest and largest volume a body may have, in litres.
VOLUME_RANGE = (0.01, 100000.0)
# Drag coefficient at speed, by shape: a cube face on, a ball, a cylinder side on (a ring too), a car.
DRAG_COEFFICIENT = {"block": 1.05, "ball": 0.47, "cylinder": 0.82, "ring": 0.82, "car": 0.35}


def fluid_of(scene) -> tuple[float, float]:
    """The scene's fluid as (density kg/m^3, viscosity Pa s): (0, 0) in a vacuum."""
    return FLUIDS.get(getattr(scene, "medium", "vacuum") or "vacuum", (0.0, 0.0))


def in_fluid(scene) -> bool:
    """Whether the scene is set in a fluid that pushes on its bodies (anything but a vacuum)."""
    return fluid_of(scene)[0] > 0


def litres(body) -> float:
    """A body's volume in litres: its own, or DEFAULT_VOLUME."""
    volume = getattr(body, "volume", None)
    return DEFAULT_VOLUME if volume is None else float(volume)


def _size(body) -> tuple[float, float]:
    """(cross-section A in m^2, the diameter d in m of a ball with the body's volume) for a body of its shape."""
    volume = litres(body) / 1000
    shape = getattr(body, "shape", "block") or "block"
    if shape == "ball":
        radius = (3 * volume / (4 * pi)) ** (1 / 3)
        area = pi * radius ** 2
    elif shape in ("cylinder", "ring"):
        # As long as it is wide, seen side on: a square of side 2r.
        radius = (volume / (2 * pi)) ** (1 / 3)
        area = 4 * radius ** 2
    else:
        area = volume ** (2 / 3)
    return area, (6 * volume / pi) ** (1 / 3)


def buoyancy(scene, body) -> float:
    """The fluid's push up on the body, in N: the weight of the fluid it displaces."""
    return fluid_of(scene)[0] * litres(body) / 1000 * float(scene.g)


def drag_terms(scene, body) -> tuple[float, float]:
    """(b in N s/m, c in N s^2/m^2) of the drag D = b v + c v^2 on the body moving at v through the scene's fluid."""
    density, viscosity = fluid_of(scene)
    if density <= 0:
        return 0.0, 0.0
    area, diameter = _size(body)
    shape = getattr(body, "shape", "block") or "block"
    return 3 * pi * viscosity * diameter, 0.5 * density * DRAG_COEFFICIENT.get(shape, DRAG_COEFFICIENT["block"]) * area


def drag(scene, body, speed: float) -> float:
    """The size of the drag, in N, on the body moving at `speed` m/s."""
    b, c = drag_terms(scene, body)
    speed = abs(float(speed))
    return b * speed + c * speed * speed


def terminal_speed(force: float, b: float, c: float) -> float | None:
    """The speed (m/s) at which the drag b v + c v^2 balances a steady pull of `force` N: None without one or drag."""
    if force <= 0 or (b <= 0 and c <= 0):
        return None
    if c <= 1e-15:
        return force / b
    return (-b + sqrt(b * b + 4 * c * force)) / (2 * c)


def fluid_name(scene) -> str:
    """The fluid in words, for a sentence: "the water", "the air"."""
    return f"the {getattr(scene, 'medium', 'vacuum') or 'vacuum'}"
