"""A scene as words give it, and the drawing AnySics makes of it.

A description of a mechanics problem says what rests on what, what is tied to what and which way a slope rises; it
never gives positions on a screen. The AI turns a student's text into a Sketch (the models below), and `lay_out` turns
the sketch into a Scene the canvas draws: surface lengths, where each block sits, where each pulley is mounted and
where hanging blocks hang are chosen here, by fixed rules, so that a rope always leaves its block toward its pulley,
touching blocks touch exactly and a spring has the stretch the text gave it. `read_back` goes the other way, so that
the scene already on the board can be handed to the AI as a sketch to change.
"""

from dataclasses import dataclass, field
from math import atan2, cos, degrees, hypot, radians, sin
from typing import Literal

from pydantic import Field

from app.fluids import VOLUME_RANGE, Medium
from app.schemas import (
    BODY_SIZE, CONTACT_TOLERANCE, FULCRUM, MAX_BODIES, MAX_PIECES, MAX_PULLEYS, MAX_ROPES, PIECE_LIMITS, PIECE_SLOPE, ROLL_FACTOR,
    SEESAW_TILT, STAND_CLEAR, STAND_ROOM, TOP_SPEED, WIDEST_SWING, AppliedForce, Body, Pieces, Pulley, Rope, Scene, SchemaModel, Spring,
    Surface, Tether, is_seesaw, is_wall, pieces_span, seesaw_tilt, swing_of, validate_scene,
)

Label = Literal["A", "B", "C", "D"]
LABELS = ("A", "B", "C", "D")


class SketchSurface(SchemaModel):
    id: str = Field(description="s1, s2, s3 in the order the surfaces sit from left to right.")
    angleDeg: float = Field(description="How steep the surface is: 0 for a flat table or floor, up to 75 for an incline, 90 for an upright wall.")
    risesTo: Literal["right", "left"] = Field(description="Which way the surface goes up: its high end. Either for a flat one. A wall: right when it stands to the right of its blocks, left when it stands to their left.")
    muS: float = Field(description="Static friction coefficient between the surface and the blocks on it.")
    muK: float = Field(description="Kinetic friction coefficient, no larger than muS.")
    blocks: list[Label] = Field(description="Labels of the blocks resting on it, in order from its left end to its right end; on a wall, from the bottom up.")
    joinsPrevious: bool = Field(description="True when it starts where the previous surface in the list ends, as two slopes meet at the top of a double incline.")
    seesaw: bool = Field(default=False, description="True for a plank resting on a fulcrum that tips: a seesaw or a lever, drawn on its own. angleDeg is its tilt as it is let go (0 for level) and risesTo its high end; it tilts at most until its low end rests on its ground, about 15 degrees for a 10 m plank pivoted in its middle.")
    pivotAt: float = Field(default=0.5, description="With seesaw: where its fulcrum is along it, from 0 at its left end to 1 at its right end; 0.5 for the middle.")
    massKg: float = Field(default=0, description="With seesaw: the plank's own mass in kg; 0 for a light plank.")
    afterGap: bool = Field(default=False, description="True when it starts across an empty gap from the previous surface's end, as the platform a jump lands on; joinsPrevious is then false.")
    gapM: float | None = Field(default=None, description="With afterGap: the gap's width in m, or null to let AnySics choose one the jump clears.")
    heightM: float = Field(default=0, description="With afterGap: how much higher it starts than the previous surface ends, in m; negative when lower.")


class SketchBlock(SchemaModel):
    label: Label
    massKg: float
    on: str | None = Field(description="Id of the surface it rests on, or null.")
    onBlock: Label | None = Field(description="Label of the block it sits on top of, or null.")
    muS: float | None = Field(description="With onBlock: static friction between the two blocks; else null.")
    muK: float | None = Field(description="With onBlock: kinetic friction between the two blocks; else null.")
    shape: Literal["block", "ball", "cylinder", "ring", "car"] = Field(default="block", description="block for a box, crate or cart; ball for a solid ball or sphere; cylinder for a solid cylinder, disc, wheel or can; ring for a thin ring or hoop; car for a car, truck or toy car on wheels that turn freely. A ball, cylinder or ring rolls.")
    speedMps: float = Field(default=0, description="Its speed in m/s when the situation starts, for a body already moving (rolling, sliding, driving or thrown); 0 at rest.")
    headingDeg: float = Field(default=0, description="With speedMps: the way it moves at the start, in degrees counter-clockwise from the right (0 right, 90 up, 180 left, 270 down); on a surface only the way along it counts.")
    above: str | None = Field(default=None, description="For a body in the air (on and onBlock null) held over a surface it falls or lands on: that surface's id; else null.")
    heightM: float | None = Field(default=None, description="With above: how high the bottom of the body is above that surface, in m.")
    volumeL: float | None = Field(default=None, description="Its volume in litres when the text gives it or its size (a ball 10 cm across is 0.52 L), which sets how hard a fluid buoys it up and drags on it; null for AnySics's 0.5 L.")


class SketchPulley(SchemaModel):
    id: str = Field(description="p1, p2, p3.")
    surface: str | None = Field(description="Id of the surface whose end the pulley is mounted at; null for a pulley hung from the ceiling.")
    end: Literal["left", "right", "top", "bottom"] | None = Field(description="Which end of that surface: left or right, or top or bottom of an incline or a wall; null with a ceiling pulley.")
    massKg: float = Field(default=0, description="The pulley's mass in kg when one is given (a heavy pulley, a uniform disc that the rope turns); 0 for a massless pulley.")


class SketchRope(SchemaModel):
    id: str = Field(description="r1, r2, r3.")
    blocks: list[Label] = Field(description="The two blocks the rope joins.")
    pulley: str | None = Field(description="Id of the pulley it runs over, or null when it ties two blocks on one surface straight together.")


class SketchTouch(SchemaModel):
    blocks: list[Label] = Field(description="Two blocks side by side on one surface that press on each other.")


class SketchPush(SchemaModel):
    id: str = Field(description="f1, f2, ...")
    block: Label
    magnitudeN: float
    angleDeg: float = Field(description="Direction in degrees counter-clockwise from the right: 0 right, 90 up, 180 left, 270 down.")


class SketchSpring(SchemaModel):
    id: str = Field(description="k1.")
    block: Label
    kNPerM: float
    anchor: Literal["left", "right", "top", "bottom", "ceiling"] = Field(description="A post at that end of the block's surface, or a hook on the ceiling straight above a hanging block.")
    restM: float | None = Field(description="Natural length in m, or null when the text does not give it.")
    stretchM: float = Field(description="How much longer than its natural length the spring is at the start, in m: positive stretched, negative compressed, 0 at its natural length.")


class SketchTether(SchemaModel):
    id: str = Field(description="t1, t2, ...")
    block: Label
    anchor: Literal["left", "right", "top", "bottom", "ceiling", "stand"] = Field(description="A post at that end of the block's surface, a hook on the ceiling above a hanging block, or a hook on the arm of a stand on the ground beside a hanging block.")
    swingDeg: float = Field(default=0, description="For a hanging block (ceiling or stand): how far from straight down its rope is pulled before it is let go, in degrees, positive with the block out to the right and negative to the left; 0 hangs straight down. A pendulum that swings has one.")
    lengthM: float | None = Field(default=None, description="For a hanging block: the rope's length from the hook to the middle of the block, in m, or null.")


class SketchPieces(SchemaModel):
    id: str = Field(description="d1, d2 for rows of dominoes; w1, w2 for walls of bricks.")
    kind: Literal["dominoes", "bricks"]
    on: str = Field(description="Id of the surface they stand on: not a wall or a seesaw, and no steeper than 30 degrees.")
    count: int = Field(description="Dominoes in the row (at most 12), or bricks in each course of the wall (at most 6).")
    rows: int = Field(default=1, description="Courses of bricks one above the other (at most 8); 1 for dominoes.")
    massKg: float | None = Field(default=None, description="Each domino's or brick's mass in kg, or null.")
    at: Literal["left", "middle", "right"] = Field(default="middle", description="Where on its surface they stand: near its left end, in its middle or near its right end, as a picture of the situation shows them, clear of the blocks there.")


class SketchNote(SchemaModel):
    kind: Literal["assumed", "left out", "simplified"]
    about: str | None = Field(description="Label or id of the element the note is about, or null.")
    text: str


class Sketch(SchemaModel):
    startsFrom: Literal["nothing", "current"] = Field(description="current when the text changes the scene on the board, nothing when it describes a new situation.")
    drawable: bool
    reason: str | None
    g: float
    medium: Medium = Field(default="vacuum", description="The fluid the whole situation is in, which buoys every body up and drags on what moves through it: vacuum unless the text says otherwise; air when the text asks for air resistance or drag in air; water, oil or honey (syrup too) for a body in that liquid.")
    surfaces: list[SketchSurface]
    blocks: list[SketchBlock]
    pulleys: list[SketchPulley]
    ropes: list[SketchRope]
    touching: list[SketchTouch]
    pushes: list[SketchPush]
    springs: list[SketchSpring]
    tethers: list[SketchTether] = Field(default_factory=list, description="Ropes tied from a block to something fixed: a post at an end of its surface, the ceiling above it, or a stand beside it.")
    pieces: list[SketchPieces] = Field(default_factory=list, description="Rows of dominoes and walls of bricks that a moving body can knock over, at most three.")
    notes: list[SketchNote]


class DrawnPoint(SchemaModel):
    x: float = Field(description="Pixels from the left edge of the image.")
    y: float = Field(description="Pixels from the top edge of the image.")


class DrawnPlace(SchemaModel):
    of: str = Field(description="The id or label of the element drawn there: s1, A, p1, k1 or t1.")
    points: list[DrawnPoint] = Field(description="Where it is drawn on the image: a surface's two ends (left end first; a wall's foot first), the middle of a block's box (of its circle, for a ball, cylinder or ring) or of a pulley's circle, a spring's or a tether's two ends (its post or hook end first).")


class DrawnSketch(Sketch):
    """A sketch read from a drawing: the situation, and where on the image each of its elements is drawn, so that the
    board can be built where the student drew it (see `app.drawn`)."""
    drawn: list[DrawnPlace] = Field(description="Where each surface, block, pulley, spring and tether of the sketch is drawn on the image.")


# World units, as the canvas draws them.
UNITS_PER_METRE = 40
HALF = BODY_SIZE / 2
GAP = 96  # free space between two blocks on a surface that do not touch
ROOM = 150  # free run between the outermost block and the end of its surface
LONE = 420  # shortest surface on its own
WALL, WALL_ROOM = 300, 100  # a wall's shortest height, and the free run above and below its blocks
WALL_FROM = 82.5  # a surface steeper than this stands upright, as a wall
JOINED = 320  # shortest surface that meets another one
RADIUS, AIR_RADIUS = 20, 32  # a pulley's wheel, and the bigger wheel of a pulley both of whose blocks hang or on top of a wall
DROP, AIR_DROP = 160, 180  # how far below its pulley a hanging block hangs (as in the presets)
FLOOR = 480  # where the lowest point of the surfaces sits
LEFT = 200  # where the drawing starts
APART = 140  # between two groups that do not touch
DEFAULT_REST = 3.0  # a post spring's natural length when the text gives none (m)
HOOK_REST = 1.5  # a ceiling spring's natural length when the text gives none (m)
SHORTEST_SPRING = 0.6  # the canvas draws a spring at least 24 units (0.6 m) long
HOOK_ROPE = 100  # how far above its block the hook of a rope tied to the ceiling is
RANGES = {"mass": (0.1, 100000.0), "angle": (0.0, 75.0), "mu": (0.0, 1.5), "force": (0.0, 1000.0), "k": (1.0, 2000.0), "g": (0.0, 100.0),
          "speed": (0.0, TOP_SPEED), "rope": (1.2, 6.0), "height": (0.5, 10.0), "gap": (0.5, 20.0), "rise": (-6.0, 6.0),
          "piece": (0.01, 1000.0), "pivot": (0.05, 0.95), "plank": (0.0, 100000.0)}
PIECE_GAP = 2 * GAP  # free run between a body and a row of dominoes or a wall of bricks on one surface
NEAR_END = 20  # between a lone ball, car or moving body and the end of its surface it starts from
SEESAW_END = 20  # between a seesaw's end and the block nearest it
HOOK_Y = 232  # where a hook on the ceiling hangs (as a rope tied to the ceiling has it in the presets)
PENDULUM = 4.0  # a pendulum's rope, hook to the block's middle, when the text gives none (m)
STAND_BASE = 24  # half the width of a stand's foot
DROP_HEIGHT = 5.0  # how high above its surface a dropped body starts when the text gives none (m)
SHORT_GAP = 2.0  # a jump's gap when AnySics cannot tell how far the jump goes (m)
PIECE_MASS = {"dominoes": 0.1, "bricks": 0.5}  # each piece's mass when the text gives none (kg)


@dataclass
class Note:
    kind: str
    text: str
    elementId: str | None = None

    def dump(self) -> dict:
        return {"kind": self.kind, "text": self.text, "elementId": self.elementId}


@dataclass
class Drawing:
    """The scene laid out from a sketch; `problems` are what the AI should fix (an inconsistent sketch, or a scene the
    validator refuses), in the sketch's own words; `notes` are for the student. `ids` maps each sketch id or label to
    its scene id, and `mounts` each mounted pulley (scene id) to its surface (scene id) and end (0 its start, 1 its
    end), for `app.drawn` to move the scene where it was drawn."""
    scene: Scene
    notes: list[Note] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)
    ids: dict[str, str] = field(default_factory=dict)
    mounts: dict[str, tuple[str, int]] = field(default_factory=dict)


def _clamp(value: float, kind: str) -> float:
    low, high = RANGES[kind]
    return min(high, max(low, float(value)))


def _upright(spec: SketchSurface) -> bool:
    """Whether a sketch's surface stands up as a wall (see `schemas.is_wall`)."""
    return abs(float(spec.angleDeg)) > WALL_FROM


def _end_point(surface: Surface) -> tuple[float, float]:
    angle = radians(float(surface.angleDeg))
    return float(surface.x) + float(surface.length) * cos(angle), float(surface.y) - float(surface.length) * sin(angle)


def _round(value: float) -> float:
    return round(float(value), 2)


def _plain(text: str, limit: int = 160) -> str:
    """A note as AnySics shows it: one line, no em or en dashes, not too long."""
    line = " ".join(text.split()).replace(" — ", ", ").replace(" – ", ", ").replace("—", ", ").replace("–", "-")
    return line if len(line) <= limit else line[: limit - 1].rstrip(" ,;") + "…"


class _Layout:
    """One pass from a sketch to a scene; the methods run in order and share what they find."""

    def __init__(self, sketch: Sketch):
        self.sketch = sketch
        self.notes: list[Note] = []
        self.problems: list[str] = []
        self.ids: dict[str, str] = {}  # sketch id or label -> scene id

    # Notes and problems ---------------------------------------------------------------------------------------------

    def note(self, kind: str, text: str, about: str | None = None) -> None:
        self.notes.append(Note(kind, text, about))

    def problem(self, text: str) -> None:
        if text not in self.problems:
            self.problems.append(text)

    # Blocks ---------------------------------------------------------------------------------------------------------

    def read_blocks(self) -> None:
        self.blocks: dict[str, SketchBlock] = {}
        for spec in self.sketch.blocks:
            if spec.label in self.blocks:
                self.problem(f"Block {spec.label} is listed twice.")
                continue
            if len(self.blocks) == MAX_BODIES:
                self.problem("AnySics draws four blocks at most.")
                continue
            self.blocks[spec.label] = spec
        for index, label in enumerate(sorted(self.blocks)):
            self.ids[label] = f"b{index + 1}"
        self.mass = {}
        for label, spec in self.blocks.items():
            mass = _clamp(spec.massKg, "mass")
            if abs(mass - spec.massKg) > 1e-9:
                self.note("simplified", f"Block {label} is drawn at {mass:g} kg, the closest AnySics allows.", label)
            self.mass[label] = mass

    # Surfaces and what rests on them --------------------------------------------------------------------------------

    def read_surfaces(self) -> None:
        self.surfaces: list[SketchSurface] = []
        seen = set()
        for spec in self.sketch.surfaces:
            if spec.id in seen:
                self.problem(f"Surface {spec.id} is listed twice.")
                continue
            seen.add(spec.id)
            self.surfaces.append(spec)
        for index, spec in enumerate(self.surfaces):
            self.ids[spec.id] = f"s{index + 1}"
        known = {spec.id for spec in self.surfaces}
        # A block's own fields say where it is (on a surface, on a block, or in the air); a surface's list gives the order.
        self.base: dict[str, str] = {}
        self.resting: dict[str, list[str]] = {spec.id: [] for spec in self.surfaces}
        for label, spec in self.blocks.items():
            if spec.onBlock is not None:
                if spec.onBlock not in self.blocks or spec.onBlock == label:
                    self.problem(f"Block {label} sits on block {spec.onBlock}, which is not in the sketch.")
                else:
                    self.base[label] = spec.onBlock
                continue
            if spec.on is not None and spec.on not in known:
                self.problem(f"Block {label} rests on surface {spec.on}, which is not in the sketch.")
        for surface in self.surfaces:
            for label in surface.blocks:
                block = self.blocks.get(label)
                if block is None or label in self.base:
                    continue
                if block.on != surface.id:
                    # A block's own `on` decides where it is; a list that disagrees goes back to the AI.
                    where = f"rests on {block.on}" if block.on else "is in the air (on is null)"
                    self.problem(f"Block {label} {where} but is listed on {surface.id}.")
                    continue
                if label in self.resting[surface.id]:
                    continue
                if any(label in others for others in self.resting.values()):
                    self.problem(f"Block {label} is listed on two surfaces.")
                    continue
                self.resting[surface.id].append(label)
        for label, spec in self.blocks.items():
            if label not in self.base and spec.on in self.resting and label not in self.resting[spec.on]:
                self.resting[spec.on].append(label)
        for spec in self.surfaces:
            if _upright(spec) and spec.risesTo == "left":
                # A wall to the left of its blocks runs down from its top, but the sketch lists them from the foot up.
                self.resting[spec.id].reverse()
        self.surface_of = {label: surface_id for surface_id, labels in self.resting.items() for label in labels}
        for index, spec in enumerate(self.surfaces):
            if spec.seesaw and index > 0 and (spec.joinsPrevious or spec.afterGap):
                self.note("simplified", "A seesaw is drawn on its own.", spec.id)
            elif spec.afterGap and index > 0 and not self.gapped(index):
                self.note("simplified", "A wall or seesaw has no gap before it.", spec.id)

    def in_air(self, label: str) -> bool:
        return label not in self.surface_of and label not in self.base

    def joins(self, index: int) -> bool:
        """Whether the surface at `index` starts where the previous one ends (a seesaw stands on its own)."""
        if index == 0:
            return False
        spec, before = self.surfaces[index], self.surfaces[index - 1]
        return spec.joinsPrevious and not spec.afterGap and not spec.seesaw and not before.seesaw

    def gapped(self, index: int) -> bool:
        """Whether the surface at `index` starts across an empty gap from the previous one's end: a jump's landing."""
        if index == 0:
            return False
        spec, before = self.surfaces[index], self.surfaces[index - 1]
        return spec.afterGap and not spec.seesaw and not before.seesaw and not _upright(spec) and not _upright(before)

    # Ropes and pulleys ----------------------------------------------------------------------------------------------

    def read_ropes(self) -> None:
        self.pulleys: dict[str, SketchPulley] = {}
        for spec in self.sketch.pulleys:
            if spec.id in self.pulleys:
                self.problem(f"Pulley {spec.id} is listed twice.")
            elif len(self.pulleys) == MAX_PULLEYS:
                self.problem("AnySics draws three pulleys at most.")
            else:
                self.pulleys[spec.id] = spec
        self.ropes: list[SketchRope] = []
        for spec in self.sketch.ropes:
            if len(spec.blocks) != 2 or any(label not in self.blocks for label in spec.blocks):
                self.problem(f"Rope {spec.id} must join two blocks of the sketch.")
                continue
            if spec.pulley is not None and spec.pulley not in self.pulleys:
                self.problem(f"Rope {spec.id} runs over pulley {spec.pulley}, which is not in the sketch.")
                continue
            if len(self.ropes) == MAX_ROPES:
                self.problem("AnySics draws three ropes at most.")
                continue
            self.ropes.append(spec)
        self.rope_over = {rope.pulley: rope for rope in self.ropes if rope.pulley is not None}
        used = set(self.rope_over)
        for index, pulley_id in enumerate([p for p in self.pulleys if p in used] + [p for p in self.pulleys if p not in used]):
            self.ids[pulley_id] = f"p{index + 1}"
        for index, rope in enumerate(self.ropes):
            self.ids[rope.id] = f"r{index + 1}"
        # Where each pulley is mounted: (surface id, 0 for its left end or 1 for its right end), or None on the ceiling.
        self.mount: dict[str, tuple[str, int] | None] = {}
        for pulley_id, spec in self.pulleys.items():
            rope = self.rope_over.get(pulley_id)
            hanging = [label for label in (rope.blocks if rope else []) if self.in_air(label)]
            if rope is not None and len(hanging) == 2:
                if spec.surface is not None:
                    self.note("simplified", "Both blocks hang, so their pulley hangs from the ceiling.", pulley_id)
                self.mount[pulley_id] = None
                continue
            surface = next((s for s in self.surfaces if s.id == spec.surface), None)
            if surface is not None and spec.end is not None:
                self.mount[pulley_id] = (surface.id, self.end_index(surface, spec.end))
                continue
            # A pulley left on the ceiling (or with no end) while its rope leaves a block on a surface: mount it at the
            # end of that block's surface, on the side the block is nearest.
            resting = next((label for label in (rope.blocks if rope else []) if label in self.surface_of), None)
            if resting is None:
                self.mount[pulley_id] = None
                if rope is None:
                    self.note("left out", "A pulley with no rope over it is left out.", None)
                continue
            surface_id = self.surface_of[resting]
            order = self.resting[surface_id]
            end = 0 if order.index(resting) == 0 and len(order) > 1 else 1
            taken = {self.mount.get(other) for other in self.mount}
            if (surface_id, end) in taken:
                end = 1 - end
            self.mount[pulley_id] = (surface_id, end)
            self.note("simplified", f"The pulley is drawn at the {'right' if end else 'left'} end of the surface under {resting}.", pulley_id)
        mounted = [mount for mount in self.mount.values() if mount is not None]
        if len(mounted) != len(set(mounted)):
            self.problem("Two pulleys are mounted at the same end of one surface.")

    def end_index(self, surface: SketchSurface, end: str) -> int:
        """0 for the surface's left end, 1 for its right end; top and bottom follow the way it rises. A wall has no
        left or right end, so either one is read as its top (where a pulley or a post on a wall sits)."""
        if _upright(surface) and end in ("left", "right"):
            end = "top"
        if end in ("left", "right"):
            return 0 if end == "left" else 1
        top = 1 if surface.risesTo == "right" else 0
        if float(surface.angleDeg) == 0:
            # A flat surface has no top: its right end stands in for it.
            top = 1
        return top if end == "top" else 1 - top

    def pulley_mass(self, pulley_id: str) -> float:
        """A pulley's mass in kg (0 when massless); a negative one is noted and left out."""
        mass = float(self.pulleys[pulley_id].massKg)
        if mass < 0:
            self.note("left out", "A pulley's mass must be zero or more, so it is massless.", pulley_id)
            return 0.0
        return _round(mass)

    def pulley_ends(self, pulley_id: str) -> list[tuple[str, int]]:
        """Every (surface, end) a mounted pulley sits at: its own, and where two surfaces meet, the other one's too."""
        mount = self.mount.get(pulley_id)
        if mount is None:
            return []
        ends = [mount]
        index = next(i for i, spec in enumerate(self.surfaces) if spec.id == mount[0])
        if mount[1] == 1 and index + 1 < len(self.surfaces) and self.joins(index + 1):
            ends.append((self.surfaces[index + 1].id, 0))
        if mount[1] == 0 and self.joins(index):
            ends.append((self.surfaces[index - 1].id, 1))
        return ends

    def order_for_pulleys(self) -> None:
        """A block tied over a pulley at one end of its surface is the last block on that side, so its rope never runs
        through another block."""
        for rope in self.ropes:
            for surface_id, end in self.pulley_ends(rope.pulley) if rope.pulley else []:
                order = self.resting[surface_id]
                for label in rope.blocks:
                    if label in order and len(order) > 1:
                        order.remove(label)
                        if end == 1:
                            order.append(label)
                        else:
                            order.insert(0, label)

    # Ropes tied to a post -------------------------------------------------------------------------------------------

    def read_tethers(self) -> None:
        """Ropes from a block to a post at an end of its surface, or to the ceiling above it: one per block, and none
        beside a spring, which works with its block alone."""
        self.tethers: list[SketchTether] = []
        tied: set[str] = set()
        for spec in self.sketch.tethers:
            if spec.block not in self.blocks:
                self.problem(f"Tether {spec.id} holds block {spec.block}, which is not in the sketch.")
                continue
            if self.sketch.springs:
                self.note("left out", "A spring works with its block alone, so the rope to the post is left out.", spec.block)
                continue
            if spec.anchor in ("ceiling", "stand") and not self.in_air(spec.block):
                where = "the ceiling" if spec.anchor == "ceiling" else "a stand"
                self.problem(f"Tether {spec.id} is tied to {where}, so block {spec.block} hangs in the air (on and onBlock null).")
                continue
            if spec.anchor not in ("ceiling", "stand") and spec.block not in self.surface_of:
                self.problem(f"Tether {spec.id} is tied to a post at an end of a surface, so block {spec.block} rests on that surface.")
                continue
            if spec.block in tied:
                self.note("left out", f"A block is tied to one post at most, so a second rope on {spec.block} is left out.", spec.block)
                continue
            tied.add(spec.block)
            self.ids[spec.id] = f"t{len(self.tethers) + 1}"
            self.tethers.append(spec)
        # How far each hanging block's rope is pulled from straight down (a pendulum), and how long it is (world units).
        self.swing: dict[str, float] = {}
        self.rope_length: dict[str, float] = {}
        for spec in self.tethers:
            if spec.anchor not in ("ceiling", "stand"):
                continue
            swing = float(spec.swingDeg or 0)
            if abs(swing) > WIDEST_SWING:
                swing = WIDEST_SWING if swing > 0 else -WIDEST_SWING
                self.note("simplified", f"The pendulum is pulled out {WIDEST_SWING:g}°, the widest AnySics draws.", spec.id)
            self.swing[spec.id] = round(swing, 4) if abs(swing) >= 1 else 0.0
            if spec.lengthM is not None and spec.lengthM > 0:
                length = _clamp(spec.lengthM, "rope")
                if abs(length - spec.lengthM) > 1e-9:
                    self.note("simplified", f"The rope is drawn {length:g} m long, the closest AnySics allows.", spec.id)
                self.rope_length[spec.id] = length * UNITS_PER_METRE
            elif self.swing[spec.id] or spec.anchor == "stand":
                self.rope_length[spec.id] = PENDULUM * UNITS_PER_METRE
            else:
                self.rope_length[spec.id] = HOOK_ROPE + HALF

    def order_for_tethers(self) -> None:
        """A block tied to a post is the last block on the post's side of its surface, so its rope runs clear of the
        other blocks; the post's end of the surface has no pulley."""
        claimed: dict[tuple[str, int], str] = {}
        for spec in self.tethers:
            if spec.anchor in ("ceiling", "stand"):
                continue
            surface_id = self.surface_of[spec.block]
            end = self.end_index(next(s for s in self.surfaces if s.id == surface_id), spec.anchor)
            if (surface_id, end) in claimed:
                self.problem(f"Blocks {claimed[surface_id, end]} and {spec.block} are tied to the same end of {surface_id}; only the block nearest a post can be tied to it.")
                continue
            if any(mount == (surface_id, end) for mount in self.mount.values()):
                self.problem(f"Tether {spec.id} is tied to the end of {surface_id} where a pulley is mounted; tie it to the other end.")
                continue
            claimed[surface_id, end] = spec.block
            order = self.resting[surface_id]
            order.remove(spec.block)
            if end == 1:
                order.append(spec.block)
            else:
                order.insert(0, spec.block)

    # Contacts, pushes and the spring --------------------------------------------------------------------------------

    def read_contacts(self) -> None:
        self.touching: set[frozenset[str]] = set()
        for touch in self.sketch.touching:
            pair = touch.blocks
            if len(pair) != 2 or pair[0] == pair[1] or any(label not in self.blocks for label in pair):
                self.problem("Each touching pair names two different blocks of the sketch.")
                continue
            first, second = pair
            surface_id = self.surface_of.get(first)
            if surface_id is None or self.surface_of.get(second) != surface_id:
                if {self.base.get(first), self.base.get(second)} & {first, second}:
                    continue  # a block stacked on the other already touches it
                self.problem(f"Blocks {first} and {second} touch, so they rest on the same surface.")
                continue
            order = self.resting[surface_id]
            if abs(order.index(first) - order.index(second)) != 1:
                self.problem(f"Blocks {first} and {second} touch, so list them next to each other on {surface_id}.")
                continue
            self.touching.add(frozenset(pair))

    def read_pushes(self) -> None:
        self.pushes: list[tuple[str, SketchPush, float, float]] = []
        pushed = set()
        for spec in self.sketch.pushes:
            if spec.block not in self.blocks:
                self.problem(f"Push {spec.id} is on block {spec.block}, which is not in the sketch.")
                continue
            if spec.block in pushed:
                self.note("left out", f"AnySics gives each block one push, so a second push on {spec.block} is left out.", spec.block)
                continue
            magnitude = _clamp(spec.magnitudeN, "force")
            if magnitude <= 0:
                self.note("left out", f"A push of 0 N on {spec.block} is left out.", spec.block)
                continue
            if abs(magnitude - spec.magnitudeN) > 1e-9:
                self.note("simplified", f"The push on {spec.block} is drawn at {magnitude:g} N, the most AnySics allows.", spec.id)
            angle = float(spec.angleDeg) % 360
            if self.in_air(spec.block):
                upright = 90.0 if sin(radians(angle)) >= 0 else 270.0
                if abs((angle - upright + 180) % 360 - 180) > 1:
                    self.note("simplified", f"A push on a block in the air points straight {'up' if upright == 90 else 'down'}.", spec.id)
                angle = upright
            pushed.add(spec.block)
            self.ids[spec.id] = f"f{len(self.pushes) + 1}"
            self.pushes.append((spec.id, spec, magnitude, round(angle, 4)))

    def read_spring(self) -> None:
        self.spring: SketchSpring | None = None
        for spec in self.sketch.springs:
            if self.spring is not None:
                self.note("left out", "AnySics draws one spring, so the others are left out.", spec.id)
                continue
            if spec.block not in self.blocks:
                self.problem(f"Spring {spec.id} holds block {spec.block}, which is not in the sketch.")
                continue
            if spec.anchor == "ceiling" and not self.in_air(spec.block):
                self.problem(f"Spring {spec.id} hangs from the ceiling, so block {spec.block} hangs in the air (on and onBlock null).")
                continue
            if spec.anchor != "ceiling" and spec.block not in self.surface_of:
                self.problem(f"Spring {spec.id} is fixed to a post at an end of a surface, so block {spec.block} rests on that surface.")
                continue
            self.spring = spec
            self.ids[spec.id] = "k1"
        if self.spring is None:
            return
        spec = self.spring
        self.k = _clamp(spec.kNPerM, "k")
        if abs(self.k - spec.kNPerM) > 1e-9:
            self.note("simplified", f"The spring is drawn with k = {self.k:g} N/m, the closest AnySics allows.", spec.id)
        stretch = float(spec.stretchM)
        rest = spec.restM if spec.restM is not None and spec.restM > 0 else None
        if rest is None:
            rest = max(HOOK_REST if spec.anchor == "ceiling" else DEFAULT_REST, SHORTEST_SPRING + 0.4 - stretch)
        elif rest + stretch < SHORTEST_SPRING:
            # Only the stretch acts on the block, so a longer natural length leaves the physics as the text gave it.
            rest = SHORTEST_SPRING - stretch
            self.note("simplified", "The spring is drawn longer so it fits; its stretch is as given.", spec.id)
        self.rest, self.stretch = round(rest, 4), round(stretch, 4)
        self.spring_length = (self.rest + self.stretch) * UNITS_PER_METRE

    def read_shapes(self) -> None:
        """A ball, cylinder or ring rolls; one that sits on a block, carries one or holds the spring is drawn as a block, and
        so is a car that does any of that, though a car may hold a spring to a post along its surface."""
        self.shape: dict[str, str] = {}
        carried = set(self.base.values())
        for label, spec in self.blocks.items():
            shape = spec.shape
            if shape != "block" and (label in self.base or label in carried):
                self.note("simplified", f"The {shape} {label} is drawn as a block, since only blocks stack.", label)
                shape = "block"
            elif shape != "block" and self.spring is not None and self.spring.block == label and (shape != "car" or self.spring.anchor == "ceiling"):
                why = "only a block hangs from a spring" if self.spring.anchor == "ceiling" else "a spring holds only a block or a car"
                self.note("simplified", f"The {shape} {label} is drawn as a block, since {why}.", label)
                shape = "block"
            self.shape[label] = shape

    def tied(self, posts: bool = True) -> set[str]:
        """Blocks a rope, a tether or the spring holds; without `posts`, not the block a spring to a post holds."""
        held = {label for rope in self.ropes for label in rope.blocks} | {spec.block for spec in self.tethers}
        if self.spring is not None and (posts or self.spring.anchor == "ceiling"):
            held.add(self.spring.block)
        return held

    def read_air(self) -> None:
        """Bodies in the air held over a surface (dropped or thrown onto it) and how high, and the speed and heading of
        every body that already moves. Only a body that nothing ties, carries or rests on moves at the start, though a spring
        to a post along its surface may hold it (a car pulling the spring)."""
        tied, carried = self.tied(), set(self.base.values())
        surfaces = {spec.id: spec for spec in self.surfaces}
        self.above: dict[str, str] = {}
        self.height: dict[str, float] = {}
        for label, spec in self.blocks.items():
            if spec.above is None or not self.in_air(label) or label in tied:
                continue
            surface = surfaces.get(spec.above)
            if surface is None:
                self.problem(f"Block {label} is above surface {spec.above}, which is not in the sketch.")
                continue
            if _upright(surface) or surface.seesaw:
                self.note("simplified", f"{label} is drawn in the air on its own, not above a wall or a seesaw.", label)
                continue
            if spec.heightM is None or spec.heightM <= 0:
                height = DROP_HEIGHT
                self.note("assumed", f"{label} starts {DROP_HEIGHT:g} m above the surface.", label)
            else:
                height = _clamp(spec.heightM, "height")
                if abs(height - spec.heightM) > 1e-9:
                    self.note("simplified", f"{label} starts {height:g} m above the surface, the closest AnySics allows.", label)
            self.above[label] = surface.id
            self.height[label] = height
        self.velocity: dict[str, tuple[float, float]] = {}
        for label, spec in self.blocks.items():
            speed, heading = float(spec.speedMps or 0), float(spec.headingDeg or 0)
            if speed < 0:
                speed, heading = -speed, heading + 180
            if speed < 0.01:
                continue
            if label in self.tied(posts=False) or label in self.base or label in carried:
                self.note("left out", f"A tied, hung or stacked block starts at rest, so the speed of {label} is left out.", label)
                continue
            top = RANGES["speed"][1]
            if speed > top:
                self.note("simplified", f"{label} starts at {top:g} m/s, the fastest AnySics draws.", label)
                speed = top
            self.velocity[label] = (round(speed, 4), heading % 360)

    def read_pieces(self) -> None:
        """Rows of dominoes and walls of bricks: on a surface that holds them, within AnySics's limits."""
        self.pieces: list[SketchPieces] = []
        self.piece_size: dict[str, tuple[int, int, float]] = {}  # sketch id -> (count, rows, mass of each)
        surfaces = {spec.id: spec for spec in self.surfaces}
        counts = {"dominoes": 0, "bricks": 0}
        spring_surface = self.surface_of.get(self.spring.block) if self.spring is not None and self.spring.anchor != "ceiling" else None
        for spec in self.sketch.pieces:
            surface = surfaces.get(spec.on)
            what = "dominoes" if spec.kind == "dominoes" else "bricks"
            if surface is None:
                self.problem(f"The {what} {spec.id} stand on surface {spec.on}, which is not in the sketch.")
                continue
            if len(self.pieces) == MAX_PIECES:
                self.note("left out", "AnySics draws three rows of dominoes or walls of bricks at most.", None)
                continue
            if _upright(surface) or surface.seesaw or abs(float(surface.angleDeg)) > PIECE_SLOPE:
                self.note("left out", f"The {what} stand only on a surface no steeper than {PIECE_SLOPE:g}°, so they are left out.", None)
                continue
            if surface.id == spring_surface:
                self.note("left out", f"The {what} beside the spring are left out.", None)
                continue
            most, courses = PIECE_LIMITS[spec.kind]
            count = min(most, max(1, int(spec.count)))
            rows = 1 if spec.kind == "dominoes" else min(courses, max(1, int(spec.rows)))
            if count != spec.count or (spec.kind == "bricks" and rows != spec.rows):
                limit = f"{most} dominoes in a row" if spec.kind == "dominoes" else f"walls {most} bricks long and {courses} high"
                self.note("simplified", f"AnySics draws up to {limit}.", None)
            if spec.massKg is None or spec.massKg <= 0:
                mass = PIECE_MASS[spec.kind]
                self.note("assumed", f"Each {'domino' if spec.kind == 'dominoes' else 'brick'} is {mass:g} kg.", None)
            else:
                mass = _clamp(spec.massKg, "piece")
            counts[spec.kind] += 1
            self.ids[spec.id] = f"{'d' if spec.kind == 'dominoes' else 'w'}{counts[spec.kind]}"
            self.pieces.append(spec)
            self.piece_size[spec.id] = (count, rows, round(mass, 4))

    def span_of(self, pieces_id: str) -> float:
        spec = next(item for item in self.pieces if item.id == pieces_id)
        count, rows, mass = self.piece_size[pieces_id]
        return pieces_span(Pieces(id="x", kind=spec.kind, surfaceId="x", s=0.5, count=count, rows=rows, mass=mass))[0]

    # Geometry -------------------------------------------------------------------------------------------------------

    def surface_angle(self, spec: SketchSurface) -> float:
        steep = abs(float(spec.angleDeg))
        if spec.seesaw:
            return self.signed_angle(spec)
        if _upright(spec):
            if steep != 90:
                self.note("simplified", "The surface is so steep that it is drawn as an upright wall.", spec.id)
            angle = 90.0
        else:
            angle = _clamp(steep, "angle")
            if abs(angle - steep) > 1e-9:
                self.note("simplified", f"The slope is drawn at {angle:g}°, the steepest AnySics allows.", spec.id)
        return angle if spec.risesTo == "right" or angle == 0 else -angle

    def friction(self, mu_s: float | None, mu_k: float | None, about: str) -> tuple[float, float]:
        s, k = _clamp(mu_s or 0.0, "mu"), _clamp(mu_k or 0.0, "mu")
        if k > s:
            self.note("simplified", "Kinetic friction can't exceed static friction, so μs is raised to μk.", about)
            s = k
        return round(s, 4), round(k, 4)

    def signed_angle(self, spec: SketchSurface) -> float:
        """The surface's angle as `surface_angle` draws it, without notes (a slope rising to the left is negative); a
        seesaw's is its tilt, which `build` keeps within what its ground allows."""
        if spec.seesaw:
            tilt = min(SEESAW_TILT, abs(float(spec.angleDeg)))
            return tilt if spec.risesTo == "right" or tilt == 0 else -tilt
        steep = 90.0 if _upright(spec) else min(RANGES["angle"][1], abs(float(spec.angleDeg)))
        return steep if spec.risesTo == "right" or steep == 0 else -steep

    def mover_way(self, label: str, spec: SketchSurface) -> int:
        """Which way along its surface a lone body sets off: +1 toward its right end, -1 toward its left end, 0 when it
        stays put or nothing says. A body that already moves goes the way of its heading; a ball, cylinder, ring or car
        at rest on a slope rolls down it."""
        if label in self.tied() or any(push.block == label for _, push, _, _ in self.pushes) or _upright(spec) or spec.seesaw:
            return 0
        theta = radians(self.signed_angle(spec))
        if label in self.velocity:
            return 1 if cos(radians(self.velocity[label][1]) - theta) >= 0 else -1
        if self.shape[label] != "block" and theta != 0:
            return -1 if theta > 0 else 1
        return 0

    def arrange(self, spec: SketchSurface, length: float | None = None, after: float = 0.0) -> None:
        """Where the middle of each block resting on the surface or held over it sits and where each row of dominoes or
        wall of bricks stands, measured from its left end; and the surface's length (at least `length`). With `after`,
        everything stands at least that far from its left end (past where a jump lands on it)."""
        order = self.resting[spec.id]
        over = [label for label in sorted(self.above) if self.above[label] == spec.id]
        rows = [item for item in self.pieces if item.on == spec.id]
        alone = not order and not over
        first_rows = [item for item in rows if item.at == "left" and not alone]
        last_rows = [item for item in rows if item not in first_rows]
        items = [(item.id, self.span_of(item.id), "pieces") for item in first_rows] + [(label, BODY_SIZE, "block") for label in order] \
            + [(label, BODY_SIZE, "over") for label in over] + [(item.id, self.span_of(item.id), "pieces") for item in last_rows]
        gaps = []
        for (first, _, kind), (second, _, other) in zip(items, items[1:]):
            if kind == other == "block":
                gaps.append(0.0 if frozenset((first, second)) in self.touching else GAP)
            else:
                gaps.append(PIECE_GAP if "pieces" in (kind, other) else GAP)
        total = sum(width for _, width, _ in items) + sum(gaps)
        index = self.surfaces.index(spec)
        joined = self.joins(index) or (index + 1 < len(self.surfaces) and self.joins(index + 1))
        if _upright(spec):
            size = max(WALL, total + 2 * WALL_ROOM)
        elif spec.seesaw:
            size = max(LONE, total + 2 * SEESAW_END)
        else:
            size = max(JOINED if joined else LONE, total + 2 * ROOM, after + total + ROOM)
        size = max(size, length or 0.0)
        start = (size - total) / 2
        spring_block = self.spring.block if self.spring is not None and self.spring.anchor != "ceiling" else None
        if spring_block in order:
            # The spring's post is at an end of the surface: its block sits as far from it as the spring is long.
            end = self.end_index(spec, self.spring.anchor)
            reach = self.spring_length
            size = max(size, reach + total + ROOM)
            start = reach if end == 0 else size - reach - total
        elif len(items) == 1 and items[0][2] == "block" and self.mover_way(order[0], spec):
            # A lone ball, car or moving body starts near the end it comes from, so it has the whole surface to run.
            start = NEAR_END if self.mover_way(order[0], spec) > 0 else size - NEAR_END - BODY_SIZE
        elif alone and len(rows) == 1:
            start = {"left": ROOM, "right": size - ROOM - total}.get(rows[0].at, start)
        start = max(start, after)
        self.length[spec.id] = round(size, 2)
        positions, edge = [], start
        for index, (name, width, kind) in enumerate(items):
            if index:
                edge += gaps[index - 1]
            positions.append((name, edge + width / 2, kind))
            edge += width
        if spec.seesaw and len(order) >= 1 and not any(frozenset(pair) in self.touching for pair in zip(order, order[1:])):
            # On a seesaw the blocks sit out at its ends (a single block at its right end), the others evenly between.
            low, high = SEESAW_END + HALF, size - SEESAW_END - HALF
            spots = [high] if len(order) == 1 else [low + (high - low) * i / (len(order) - 1) for i in range(len(order))]
            positions = [(label, spot, "block") for label, spot in zip(order, spots)]
        for name, centre, kind in positions:
            if kind == "pieces":
                self.piece_centre[name] = centre
            else:
                self.centre[name] = centre

    def place_on_surfaces(self) -> None:
        """Each surface's length, and where everything on it or over it sits (see `arrange`)."""
        self.length: dict[str, float] = {}
        self.centre: dict[str, float] = {}
        self.piece_centre: dict[str, float] = {}
        for spec in self.surfaces:
            self.arrange(spec)

    def plan_jumps(self) -> None:
        """Each gap a body jumps: its width (the sketch's, or one the jump clears) and how high its landing is, in world
        units; a landing long enough to hold where the jump comes down, with what stands on it beyond that."""
        self.gap: dict[str, tuple[float, float]] = {}
        for index, spec in enumerate(self.surfaces):
            if not self.gapped(index):
                continue
            rise = _clamp(spec.heightM or 0.0, "rise")
            jump = self.jump(index, rise)
            reach = jump[0] if jump is not None else None
            if spec.gapM is not None and spec.gapM > 0:
                gap = _clamp(spec.gapM, "gap")
            elif reach is None:
                gap = SHORT_GAP
                self.note("assumed", f"The gap is {gap:g} m wide.", spec.id)
            else:
                gap = _clamp(round(reach / 2, 1), "gap")
                self.note("assumed", f"The gap is {gap:g} m wide, so the jump clears it.", spec.id)
            self.gap[spec.id] = (gap * UNITS_PER_METRE, rise * UNITS_PER_METRE)
            if jump is not None and reach > gap:
                # Room past where it lands for a little of its run (Analyze plays half a second of it after the landing).
                landing = (reach - gap) * UNITS_PER_METRE
                run = max(ROOM, 0.6 * jump[1] * UNITS_PER_METRE)
                self.arrange(spec, length=landing + BODY_SIZE + run, after=landing + BODY_SIZE + GAP)

    def jump(self, index: int, rise: float) -> tuple[float, float] | None:
        """How far past the end of the surface before `index` a body that runs off it comes down at the height `rise` (m,
        up), and how fast it leaves, from its speed there (its start speed and how far it dropped, without friction);
        None when nothing runs off that end or the jump cannot reach that height."""
        run = [index - 1]
        while self.joins(run[0]):
            run.insert(0, run[0] - 1)
        x = y = 0.0
        ends: dict[str, tuple[float, float, float]] = {}
        for at in run:
            spec = self.surfaces[at]
            theta = radians(self.signed_angle(spec))
            ends[spec.id] = (x, y, theta)
            x, y = x + self.length[spec.id] * cos(theta), y + self.length[spec.id] * sin(theta)
        g = float(self.sketch.g) if 0 < float(self.sketch.g) <= RANGES["g"][1] else 9.8
        for at in run:
            spec = self.surfaces[at]
            for label in self.resting[spec.id]:
                if self.mover_way(label, spec) <= 0:
                    continue
                sx, sy, theta = ends[spec.id]
                along = self.centre[label]
                drop = (sy + along * sin(theta) - y) / UNITS_PER_METRE
                speed = self.velocity.get(label, (0.0, 0.0))[0]
                roll = ROLL_FACTOR.get(self.shape[label], 0.0) if float(spec.muS or 0) > 0 else 0.0
                v2 = speed ** 2 + 2 * g * drop / (1 + roll)
                if v2 < 0.25:
                    return None
                launch = radians(self.signed_angle(self.surfaces[index - 1]))
                vx, vy = v2 ** 0.5 * cos(launch), v2 ** 0.5 * sin(launch)
                disc = vy * vy - 2 * g * rise
                if disc < 0 or vx <= 0:
                    return None
                return vx * (vy + disc ** 0.5) / g, v2 ** 0.5
        return None

    def velocity_of(self, label: str, angle: float | None) -> dict:
        """vx, vy (m/s, y up) for a body that already moves: along its surface (at `angle`, signed degrees) the way its
        heading points, or as its heading says in the air."""
        if label not in self.velocity:
            return {}
        speed, heading = self.velocity[label]
        h = radians(heading)
        if angle is None:
            vx, vy = speed * cos(h), speed * sin(h)
        else:
            theta = radians(angle)
            sign = 1.0 if cos(h - theta) >= 0 else -1.0
            vx, vy = sign * speed * cos(theta), sign * speed * sin(theta)
        return {"vx": round(vx, 4) + 0.0, "vy": round(vy, 4) + 0.0}

    def chains(self) -> list[list[SketchSurface]]:
        runs: list[list[SketchSurface]] = []
        for index, spec in enumerate(self.surfaces):
            if self.joins(index) or self.gapped(index):
                runs[-1].append(spec)
            else:
                runs.append([spec])
        return runs

    def build(self) -> Scene:
        surfaces: list[Surface] = []
        bodies: dict[str, Body] = {}
        pulleys: dict[str, Pulley] = {}
        cursor = LEFT

        def body(label: str, angle: float | None = None, **where) -> Body:
            fields = {"surfaceId": None, "s": 0.0, "x": 0.0, "y": 0.0, **where, **self.velocity_of(label, angle), **self.volume_of(label)}
            return Body(id=self.ids[label], label=label, mass=round(self.mass[label], 4), shape=self.shape[label], **fields)

        for run in self.chains():
            # The run's surfaces end to end from (0, 0) (or across a gap from the previous one's end); then pulleys at
            # their ends and blocks hanging from them.
            placed: list[Surface] = []
            x = y = 0.0
            for spec in run:
                mu_s, mu_k = self.friction(spec.muS, spec.muK, spec.id)
                extra: dict = {}
                if spec.id in self.gap and placed:
                    gap, rise = self.gap[spec.id]
                    x, y = x + gap, y - rise
                    extra["gapFrom"] = placed[-1].id
                if spec.seesaw:
                    extra["pivot"] = round(_clamp(spec.pivotAt, "pivot"), 4)
                    if abs(extra["pivot"] - float(spec.pivotAt)) > 1e-9:
                        self.note("simplified", "The seesaw's fulcrum is drawn a little in from its end.", spec.id)
                    extra["mass"] = round(_clamp(spec.massKg, "plank"), 4)
                angle = self.surface_angle(spec)
                if spec.seesaw and angle != 0:
                    # Tilted at most until its low end rests on its ground.
                    low, high = seesaw_tilt(Surface(id="x", x=0, y=0, length=self.length[spec.id], angleDeg=0, muS=0, muK=0, pivot=extra["pivot"]))
                    kept = round(min(high, max(low, angle)), 4)
                    if abs(kept - angle) > 1e-6:
                        self.note("simplified", f"The seesaw is drawn tilted {abs(kept):.0f}°, as far as its low end resting on its ground.", spec.id)
                    angle = kept
                surface = Surface(id=self.ids[spec.id], x=x, y=y, length=self.length[spec.id], angleDeg=angle, muS=mu_s, muK=mu_k, **extra)
                placed.append(surface)
                x, y = _end_point(surface)
            ids = {spec.id: surface for spec, surface in zip(run, placed)}
            local_pulleys: dict[str, tuple[float, float]] = {}
            for pulley_id, mount in self.mount.items():
                if mount is None or mount[0] not in ids:
                    continue
                surface = ids[mount[0]]
                local_pulleys[pulley_id] = (float(surface.x), float(surface.y)) if mount[1] == 0 else _end_point(surface)
            hanging: dict[str, tuple[float, float]] = {}
            for pulley_id, (px, py) in local_pulleys.items():
                rope = self.rope_over.get(pulley_id)
                if rope is None:
                    continue
                surface_id, end = self.mount[pulley_id]
                wall = next(spec for spec in run if spec.id == surface_id)
                if _upright(wall):
                    # Over the top of a wall: the block hangs on the far side from the wall's blocks, clear of the wall.
                    side, radius = (1 if wall.risesTo == "right" else -1), AIR_RADIUS
                else:
                    side, radius = (1 if end == 1 else -1), RADIUS
                for label in rope.blocks:
                    if self.in_air(label):
                        hanging[label] = (px + side * (radius + 1), py + DROP)
            xs = [p for surface in placed for p in (float(surface.x), _end_point(surface)[0])]
            xs += [hx + sign * (HALF + 2) for hx, _ in hanging.values() for sign in (-1, 1)]
            for spec, surface in zip(run, placed):
                if _upright(spec) and self.resting[spec.id]:
                    # Blocks against a wall stand out from it, on their side.
                    xs.append(float(surface.x) + (-1 if spec.risesTo == "right" else 1) * (BODY_SIZE + 2))
            # A seesaw's fulcrum stands on a ground of its own, FULCRUM below the plank's pivot.
            lowest = max(_pivot_y(surface) + FULCRUM if is_seesaw(surface) else p for surface in placed for p in (float(surface.y), _end_point(surface)[1]))
            dx, dy = cursor - min(xs), FLOOR - lowest
            for surface in placed:
                surface.x, surface.y = _round(float(surface.x) + dx), _round(float(surface.y) + dy)
                surfaces.append(surface)
            for pulley_id, (px, py) in local_pulleys.items():
                pulleys[pulley_id] = Pulley(id=self.ids[pulley_id], x=_round(px + dx), y=_round(py + dy), mass=self.pulley_mass(pulley_id))
            for label, (hx, hy) in hanging.items():
                bodies[label] = body(label, x=_round(hx + dx), y=_round(hy + dy))
            for spec, surface in zip(run, placed):
                for label in self.resting[spec.id]:
                    bodies[label] = body(label, float(surface.angleDeg), surfaceId=self.ids[spec.id], s=round(self.centre[label] / self.length[spec.id], 9))
                theta = radians(float(surface.angleDeg))
                for label in sorted(label for label, over in self.above.items() if over == spec.id):
                    # Held over its surface: the bottom of the body is its height above the surface, straight below.
                    along = self.centre[label]
                    sx, sy = float(surface.x) + along * cos(theta), float(surface.y) - along * sin(theta)
                    bodies[label] = body(label, x=_round(sx), y=_round(sy - HALF - self.height[label] * UNITS_PER_METRE))
            cursor = max(xs) + dx + APART

        # Pulleys on the ceiling with both their blocks hanging (an Atwood machine), then blocks alone in the air.
        for pulley_id, mount in self.mount.items():
            rope = self.rope_over.get(pulley_id)
            if mount is not None or rope is None:
                continue
            hanging_labels = [label for label in rope.blocks if self.in_air(label) and label not in bodies]
            px = cursor + AIR_RADIUS + HALF + 2
            pulleys[pulley_id] = Pulley(id=self.ids[pulley_id], x=_round(px), y=160.0, mass=self.pulley_mass(pulley_id))
            for sign, label in zip((-1, 1), hanging_labels):
                bodies[label] = body(label, x=_round(px + sign * (AIR_RADIUS + 1)), y=160.0 + AIR_DROP)
            cursor = px + AIR_RADIUS + HALF + 2 + APART
        self.hooks: dict[str, tuple[float, float]] = {}
        for label in sorted(self.blocks):
            if label in bodies or label in self.base:
                continue
            tether = next((spec for spec in self.tethers if spec.block == label and spec.anchor in ("ceiling", "stand")), None)
            if tether is not None:
                # Hung from a hook on the ceiling or on a stand's arm, pulled out by its swing: a pendulum.
                length, swing = self.rope_length[tether.id], radians(self.swing[tether.id])
                out, down = length * sin(swing), length * cos(swing)
                if tether.anchor == "stand":
                    hook_y = FLOOR - (length + HALF + STAND_CLEAR)
                    hook_x = cursor + STAND_BASE + abs(out) + HALF + STAND_ROOM
                else:
                    hook_y = min(HOOK_Y, FLOOR - length - HALF - 20)
                    hook_x = cursor + abs(out) + HALF + 2
                self.hooks[tether.id] = (_round(hook_x), _round(hook_y))
                bodies[label] = body(label, x=_round(hook_x + out), y=_round(hook_y + down))
                cursor = hook_x + abs(out) + HALF + 2 + APART
                continue
            x = cursor + HALF + 2
            hooked = self.spring is not None and self.spring.anchor == "ceiling" and self.spring.block == label
            bodies[label] = body(label, x=_round(x), y=360.0 if hooked else 260.0)
            cursor = x + HALF + 2 + APART
        for label, base in self.base.items():
            mu_s, mu_k = self.friction(self.blocks[label].muS, self.blocks[label].muK, label)
            bodies[label] = body(label, onBodyId=self.ids[base], muS=mu_s, muK=mu_k)

        ropes = [Rope(id=self.ids[rope.id], fromBodyId=self.ids[rope.blocks[0]], toBodyId=self.ids[rope.blocks[1]], pulleyId=self.ids[rope.pulley] if rope.pulley else None) for rope in self.ropes]
        forces = [AppliedForce(id=self.ids[sketch_id], bodyId=self.ids[spec.block], magnitude=round(magnitude, 4), angleDeg=angle) for sketch_id, spec, magnitude, angle in self.pushes]
        springs = []
        if self.spring is not None and self.spring.block in bodies:
            spec, holder = self.spring, bodies[self.spring.block]
            if spec.anchor == "ceiling":
                springs.append(Spring(id="k1", bodyId=holder.id, end="hook", k=self.k, rest=self.rest, hookY=_round(float(holder.y) - HALF - self.spring_length)))
            else:
                surface_spec = next(s for s in self.surfaces if s.id == self.surface_of[spec.block])
                springs.append(Spring(id="k1", bodyId=holder.id, end=self.end_index(surface_spec, spec.anchor), k=self.k, rest=self.rest))
        tethers = []
        for spec in self.tethers:
            holder = bodies.get(spec.block)
            if holder is None:
                continue
            if spec.anchor in ("ceiling", "stand"):
                hook_x, hook_y = self.hooks.get(spec.id, (float(holder.x), float(holder.y) - self.rope_length[spec.id]))
                tethers.append(Tether(id=self.ids[spec.id], bodyId=holder.id, end="hook", hookY=_round(hook_y),
                                      hookX=_round(hook_x) if self.swing[spec.id] else None, stand=spec.anchor == "stand"))
            else:
                surface_spec = next(s for s in self.surfaces if s.id == self.surface_of[spec.block])
                tethers.append(Tether(id=self.ids[spec.id], bodyId=holder.id, end=self.end_index(surface_spec, spec.anchor)))
        g = float(self.sketch.g)
        if not 0 < g <= RANGES["g"][1]:
            self.note("simplified", "Gravity is drawn at 9.8 m/s².", None)
            g = 9.8
        ordered = [bodies[label] for label in sorted(bodies)]
        rows = []
        for spec in self.pieces:
            count, courses, mass = self.piece_size[spec.id]
            rows.append(Pieces(id=self.ids[spec.id], kind=spec.kind, surfaceId=self.ids[spec.on], s=round(self.piece_centre[spec.id] / self.length[spec.on], 9),
                               count=count, rows=courses, mass=mass))
        return Scene(version=2, g=round(g, 4), surfaces=surfaces, bodies=ordered, pulleys=[pulleys[p] for p in sorted(pulleys, key=lambda p: self.ids[p])],
                     ropes=ropes, appliedForces=forces, springs=springs, tethers=tethers, pieces=rows, medium=self.sketch.medium)

    def volume_of(self, label: str) -> dict:
        """A body's volume, when the sketch gives one, kept within what AnySics allows."""
        spec = self.blocks.get(label)
        if spec is None or spec.volumeL is None:
            return {}
        volume = min(VOLUME_RANGE[1], max(VOLUME_RANGE[0], float(spec.volumeL)))
        if abs(volume - float(spec.volumeL)) > 1e-9:
            self.note("simplified", f"{label}'s volume is drawn at {volume:g} L, within what AnySics allows.", label)
        return {"volume": round(volume, 4)}

    def run(self) -> Drawing:
        self.read_blocks()
        self.read_surfaces()
        self.read_ropes()
        self.order_for_pulleys()
        self.read_tethers()
        self.order_for_tethers()
        self.read_contacts()
        self.read_pushes()
        self.read_spring()
        self.read_shapes()
        self.read_air()
        self.read_pieces()
        self.place_on_surfaces()
        self.plan_jumps()
        scene = self.build()
        # The sketch's notes, kept to one short line without dashes, pointed at the scene's elements.
        notes = [Note(note.kind, _plain(note.text), note.about.upper() if note.about and len(note.about) == 1 else note.about)
                 for note in self.sketch.notes if note.text.strip()] + self.notes
        for note in notes:
            note.elementId = self.ids.get(note.elementId) if note.elementId is not None else None
        scene_ids = {value: key for key, value in self.ids.items()}
        for issue in validate_scene(scene):
            named = scene_ids.get(issue.elementId) if issue.elementId else None
            self.problem(f"{issue.message} ({named})" if named else issue.message)
        placed = {pulley.id for pulley in scene.pulleys}
        mounts = {self.ids[pulley_id]: (self.ids[mount[0]], mount[1]) for pulley_id, mount in self.mount.items()
                  if mount is not None and self.ids.get(pulley_id) in placed}
        return Drawing(scene=scene, notes=notes, problems=self.problems, ids=dict(self.ids), mounts=mounts)


def lay_out(sketch: Sketch) -> Drawing:
    """The scene a sketch describes, its notes for the student, and what is wrong with the sketch, if anything."""
    return _Layout(sketch).run()


def read_back(scene: Scene) -> Sketch:
    """The sketch of a scene, in the form the AI writes: what the board shows, without positions."""
    starts = {surface.id: (float(surface.x), float(surface.y)) for surface in scene.surfaces}
    ends = {surface.id: _end_point(surface) for surface in scene.surfaces}
    near = lambda a, b: hypot(a[0] - b[0], a[1] - b[1]) <= 2  # noqa: E731
    follows = {second.id: first.id for first in scene.surfaces for second in scene.surfaces if first.id != second.id and near(ends[first.id], starts[second.id])}
    # A surface across a gap from another one's end (a jump's landing) comes right after it, like one that meets it.
    gaps = {surface.id: surface.gapFrom for surface in scene.surfaces if surface.gapFrom in starts and surface.id not in follows and surface.gapFrom != surface.id}
    leads = {first: second for second, first in {**follows, **gaps}.items()}
    runs = []
    for surface in sorted(scene.surfaces, key=lambda item: float(item.x)):
        if (surface.id in follows and follows[surface.id] != surface.id) or surface.id in gaps:
            continue
        run, current = [], surface.id
        while current is not None and current not in run:
            run.append(current)
            current = leads.get(current)
        runs.append(run)
    order = [surface_id for run in runs for surface_id in run]
    order += [surface.id for surface in scene.surfaces if surface.id not in order]
    names = {surface_id: f"s{index + 1}" for index, surface_id in enumerate(order)}
    by_id = {surface.id: surface for surface in scene.surfaces}
    labels = {body.id: body.label for body in scene.bodies}
    surfaces = []
    for surface_id in order:
        surface = by_id[surface_id]
        resting = sorted((body for body in scene.bodies if body.surfaceId == surface_id), key=lambda body: float(body.s))
        if is_wall(surface) and float(surface.angleDeg) < 0:
            resting.reverse()  # a wall to the left of its blocks runs down from its top; the sketch goes from the foot up
        gap = {}
        if surface_id in gaps and order.index(gaps[surface_id]) == order.index(surface_id) - 1:
            launch = ends[gaps[surface_id]]
            gap = {"afterGap": True, "gapM": round((float(surface.x) - launch[0]) / UNITS_PER_METRE, 2),
                   "heightM": round((launch[1] - float(surface.y)) / UNITS_PER_METRE, 2)}
        seesaw = {"seesaw": True, "pivotAt": float(surface.pivot), "massKg": float(surface.mass)} if is_seesaw(surface) else {}
        surfaces.append(SketchSurface(
            id=names[surface_id], angleDeg=abs(float(surface.angleDeg)), risesTo="left" if float(surface.angleDeg) < 0 else "right",
            muS=float(surface.muS), muK=float(surface.muK), blocks=[body.label for body in resting],
            joinsPrevious=surface_id in follows and order.index(follows[surface_id]) == order.index(surface_id) - 1, **gap, **seesaw,
        ))
    blocks = []
    held = {rope.fromBodyId for rope in scene.ropes} | {rope.toBodyId for rope in scene.ropes} | {item.bodyId for item in (*scene.springs, *scene.tethers)}
    for body in sorted(scene.bodies, key=lambda item: item.label):
        stacked = body.onBodyId is not None and body.onBodyId in labels
        extra: dict = {}
        speed = hypot(float(body.vx), float(body.vy))
        if speed > 1e-9:
            extra.update(speedMps=round(speed, 4), headingDeg=round(degrees(atan2(float(body.vy), float(body.vx))) % 360, 2))
        if body.surfaceId is None and body.onBodyId is None and body.id not in held:
            under = _surface_under(scene, body)
            if under is not None:
                extra.update(above=names[under[0]], heightM=round(under[1] / UNITS_PER_METRE, 2))
        if body.volume is not None:
            extra["volumeL"] = float(body.volume)
        blocks.append(SketchBlock(
            label=body.label, massKg=float(body.mass), on=names.get(body.surfaceId) if body.surfaceId else None,
            onBlock=labels[body.onBodyId] if stacked else None,
            muS=float(body.muS or 0) if stacked else None, muK=float(body.muK or 0) if stacked else None, shape=body.shape, **extra,
        ))
    pulley_names = {pulley.id: f"p{index + 1}" for index, pulley in enumerate(scene.pulleys)}
    pulleys = []
    for pulley in scene.pulleys:
        spot = (float(pulley.x), float(pulley.y))
        mount = next(((surface_id, "left") for surface_id in order if near(starts[surface_id], spot)), None)
        mount = next(((surface_id, "right") for surface_id in order if near(ends[surface_id], spot)), mount)
        if mount is not None and is_wall(by_id[mount[0]]):
            # A wall's start is its foot at 90° and its top at -90°.
            mount = (mount[0], "bottom" if (mount[1] == "left") == (float(by_id[mount[0]].angleDeg) > 0) else "top")
        pulleys.append(SketchPulley(id=pulley_names[pulley.id], surface=names[mount[0]] if mount else None, end=mount[1] if mount else None,
                                    massKg=float(pulley.mass)))
    ropes = [SketchRope(id=f"r{index + 1}", blocks=[labels.get(rope.fromBodyId, "A"), labels.get(rope.toBodyId, "A")], pulley=pulley_names.get(rope.pulleyId) if rope.pulleyId else None)
             for index, rope in enumerate(scene.ropes)]
    touching = []
    for surface in scene.surfaces:
        resting = sorted((body for body in scene.bodies if body.surfaceId == surface.id), key=lambda body: float(body.s))
        for first, second in zip(resting, resting[1:]):
            if abs((float(second.s) - float(first.s)) * float(surface.length) - BODY_SIZE) <= CONTACT_TOLERANCE:
                touching.append(SketchTouch(blocks=[first.label, second.label]))
    pushes = [SketchPush(id=f"f{index + 1}", block=labels.get(force.bodyId, "A"), magnitudeN=float(force.magnitude), angleDeg=float(force.angleDeg))
              for index, force in enumerate(scene.appliedForces)]
    springs = []
    for spring in scene.springs[:1]:
        holder = next((body for body in scene.bodies if body.id == spring.bodyId), None)
        if holder is None:
            continue
        if spring.end == "hook":
            if spring.hookY is None:
                continue
            stretch = (float(holder.y) - HALF - float(spring.hookY)) / UNITS_PER_METRE - float(spring.rest)
            anchor = "ceiling"
        else:
            surface = by_id.get(holder.surfaceId or "")
            if surface is None:
                continue
            stretch = (abs(float(holder.s) - spring.end) * float(surface.length) - HALF) / UNITS_PER_METRE - float(spring.rest)
            anchor = "right" if spring.end == 1 else "left"
            if is_wall(surface):
                anchor = "bottom" if (spring.end == 0) == (float(surface.angleDeg) > 0) else "top"
        springs.append(SketchSpring(id="k1", block=holder.label, kNPerM=float(spring.k), anchor=anchor, restM=float(spring.rest), stretchM=round(stretch, 4)))
    tethers = []
    for tether in scene.tethers:
        holder = next((body for body in scene.bodies if body.id == tether.bodyId), None)
        surface = by_id.get(holder.surfaceId or "") if holder is not None else None
        if holder is None or (tether.end != "hook" and surface is None):
            continue
        extra = {}
        if tether.end == "hook":
            anchor = "stand" if tether.stand else "ceiling"
            if tether.hookY is not None:
                hook_x = float(tether.hookX) if tether.hookX is not None else float(holder.x)
                reach = hypot(float(holder.x) - hook_x, float(holder.y) - float(tether.hookY))
                extra = {"swingDeg": round(swing_of(scene, tether) or 0.0, 2), "lengthM": round(reach / UNITS_PER_METRE, 2)}
        elif is_wall(surface):
            anchor = "bottom" if (tether.end == 0) == (float(surface.angleDeg) > 0) else "top"
        else:
            anchor = "right" if tether.end == 1 else "left"
        tethers.append(SketchTether(id=f"t{len(tethers) + 1}", block=holder.label, anchor=anchor, **extra))
    pieces = []
    for item in scene.pieces:
        if item.surfaceId not in names:
            continue
        beside = [float(body.s) for body in scene.bodies if body.surfaceId == item.surfaceId]
        if beside:
            at = "left" if float(item.s) < min(beside) else "right"
        else:
            at = "left" if float(item.s) < 0.4 else "right" if float(item.s) > 0.6 else "middle"
        pieces.append(SketchPieces(id=item.id, kind=item.kind, on=names[item.surfaceId], count=item.count, rows=item.rows, massKg=float(item.mass), at=at))
    return Sketch(startsFrom="nothing", drawable=True, reason=None, g=float(scene.g), medium=scene.medium, surfaces=surfaces, blocks=blocks,
                  pulleys=pulleys, ropes=ropes, touching=touching, pushes=pushes, springs=springs, tethers=tethers, pieces=pieces, notes=[])


def _pivot_y(surface: Surface) -> float:
    """How high a seesaw's pivot is on the screen (y down): its fulcrum's ground lies FULCRUM below it."""
    return float(surface.y) - float(surface.pivot) * float(surface.length) * sin(radians(float(surface.angleDeg)))


def _surface_under(scene: Scene, body: Body) -> tuple[str, float] | None:
    """The surface straight below a body in the air, and how far its bottom is above it (world units); None when none is."""
    best = None
    for surface in scene.surfaces:
        if is_wall(surface):
            continue
        theta = radians(float(surface.angleDeg))
        dx = float(body.x) - float(surface.x)
        along = dx / cos(theta)
        if not 0 <= along <= float(surface.length):
            continue
        gap = float(surface.y) - along * sin(theta) - (float(body.y) + HALF)
        if gap > 0 and (best is None or gap < best[1]):
            best = (surface.id, gap)
    return best
