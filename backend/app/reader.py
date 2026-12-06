"""Describe without the AI: what the backend reads from a description in stub mode.

It knows a handful of textbook situations by their words (an incline, a table, a pulley with a hanging mass, two
masses over a pulley, a stack, a spring, a push, a free fall, a block pushed against a wall, a block tied to a post or
hanging from the ceiling by a rope, and a ball, cylinder or ring in place of the first block) and takes the numbers in the order they appear, but for a pulley's own mass ("a 2 kg
pulley", "a pulley of mass 2 kg"), which it reads first. Anything
else gets an honest answer: start the backend with the AI to describe it. It exists so that the describe box can be
tried and tested without a key, as Analyze can in stub mode.
"""

import re

from app.schemas import Scene
from app.sketch import Sketch, SketchBlock, SketchNote, SketchPulley, SketchPush, SketchRope, SketchSpring, SketchSurface, SketchTether, SketchTouch

NUMBER = r"(\d+(?:[.,]\d+)?|[.,]\d+)"
UNREAD = "Stub mode reads only simple descriptions, so start the backend with the AI for this one."
# Words that name a round body.
ROUND_WORDS = {"ball": r"\b(?:balls?|spheres?|marbles?)\b", "cylinder": r"\b(?:cylinders?|discs?|disks?|wheels?)\b", "ring": r"\b(?:rings?|hoops?)\b"}


def _number(text: str) -> float:
    return float(text.replace(",", "."))


def _first(pattern: str, text: str) -> float | None:
    match = re.search(pattern, text)
    return _number(match.group(1)) if match else None


# A pulley's own mass: "a 2 kg pulley", "a pulley of mass 2 kg", "the pulley's mass is 2 kg", "a pulley (M = 2 kg)".
# Words naming something else between "pulley" and the mass ("a pulley to a hanging block of mass 2 kg") end the search.
OTHER_THING = r"\b(?:blocks?|box(?:es)?|crates?|carts?|objects?|bod(?:y|ies)|weights?|balls?|buckets?|loads?|spheres?|rings?|hoops?|hang\w*|tied|joins?|connect\w*|attached)\b"
PULLEY_MASS = (
    NUMBER + r"\s*(?:kg|kilograms?)\s+(?:(?:uniform|solid|heavy|massive|disc|disk|wheel|cylindrical)[\s-]+){0,3}pulley\b",
    r"\bpulley\b(?:(?!" + OTHER_THING + r")[^.;]){0,60}?\bmass(?:\s+is|\s+of)?\s*(?:=|:)?\s*" + NUMBER + r"\s*(?:kg|kilograms?)\b",
    r"\bpulley\b\s*\(\s*(?:m\s*=\s*)?" + NUMBER + r"\s*(?:kg|kilograms?)\s*\)",
)


def pulley_mass(text: str) -> tuple[float, str]:
    """A pulley's own mass in lowercase text (0 when none is given), and the text without the words that give it."""
    for pattern in PULLEY_MASS:
        match = re.search(pattern, text)
        if match:
            return _number(match.group(1)), text[:match.start()] + " " * (match.end() - match.start()) + text[match.end():]
    return 0.0, text


def _masses(text: str) -> list[float]:
    masses = []
    for match in re.finditer(NUMBER + r"\s*(kg|kilograms?|grams?)\b", text):
        value = _number(match.group(1))
        masses.append(value / 1000 if match.group(2).startswith("gram") else value)
    return masses


def _friction(text: str) -> tuple[float | None, float | None]:
    static = _first(r"(?:μs|mu_?s|static friction|coefficient of static friction)\D{0,20}?" + NUMBER, text)
    kinetic = _first(r"(?:μk|mu_?k|kinetic friction|coefficient of kinetic friction)\D{0,20}?" + NUMBER, text)
    either = _first(r"(?:μ|\bmu\b|coefficient of friction|friction coefficient)\s*(?:is|of|=|:)?\s*" + NUMBER, text)
    if static is None and kinetic is None and either is not None:
        return either, either
    if static is None and kinetic is not None:
        return kinetic, kinetic
    if kinetic is None and static is not None:
        return static, static
    return static, kinetic


def _block(label: str, mass: float, on: str | None = None, on_block: str | None = None, mu: tuple[float, float] | None = None) -> SketchBlock:
    return SketchBlock(label=label, massKg=mass, on=on, onBlock=on_block, muS=mu[0] if mu else None, muK=mu[1] if mu else None)


def read(text: str, current: Scene | None = None) -> Sketch:
    sketch = _read(text, current)
    _, words = pulley_mass(text.lower())
    # Beside a pulley, a disc or a wheel is the pulley itself.
    patterns = {**ROUND_WORDS, "cylinder": r"\bcylinders?\b"} if "pulley" in text.lower() else ROUND_WORDS
    named = [(kind, re.search(pattern, words).group(0)) for kind, pattern in patterns.items() if re.search(pattern, words)]
    first = sketch.blocks[0] if sketch.drawable and sketch.blocks else None
    # The one round thing the text names is the first block, unless that block stacks or hangs from the spring.
    if first is not None and len(named) == 1 and first.onBlock is None and not any(b.onBlock == first.label for b in sketch.blocks) and not sketch.springs:
        first.shape = named[0][0]
        sketch.notes.append(SketchNote(kind="assumed", about=first.label, text=f"The {named[0][1]} is {first.label}."))
    return sketch


def _read(text: str, current: Scene | None = None) -> Sketch:
    words = text.lower().replace("°", " degrees").replace("º", " degrees")
    notes = [SketchNote(kind="simplified", about=None, text="Read without the AI, so check every value.")]
    wheel, unwheeled = pulley_mass(words)
    masses = _masses(unwheeled)
    angle = _first(NUMBER + r"\s*(?:degrees?|deg)\b", words)
    force = _first(NUMBER + r"\s*(?:n|newtons?)\b(?!\s*/)", words)
    k = _first(NUMBER + r"\s*(?:n\s*/\s*m|newtons? per met(?:er|re))", words)
    g = _first(r"\bg\s*=\s*" + NUMBER, words) or 9.8
    mu_s, mu_k = _friction(words)
    incline = any(word in words for word in ("incline", "slope", "ramp"))
    table = any(word in words for word in ("table", "floor", "ground", "horizontal", "flat", "level surface"))
    pulley = "pulley" in words
    hanging = any(word in words for word in ("hang", "suspend", "dangl"))
    spring = "spring" in words
    stacked = "on top of" in words or "stacked" in words
    touching = any(word in words for word in ("side by side", "touching", "in contact", "next to each other"))
    tied = any(word in words for word in ("rope", "string", "cord", "tied", "connected"))
    pushed = force is not None and any(word in words for word in ("push", "pull", "force", "applied"))
    falling = any(word in words for word in ("free fall", "dropped", "falls", "falling"))
    wall = re.search(r"\bwalls?\b", words) is not None
    # A rope tied to something fixed: a post, peg or nail, the wall beside a table, the top of a slope, or the ceiling.
    fixed = re.search(r"\b(?:posts?|pegs?|nails?)\b", words) is not None or re.search(
        r"\b(?:tied|attached|fastened|anchored|fixed)\s+to\s+(?:the\s+|a\s+)?(?:top|bottom|foot|wall|ceiling|end)\b", words) is not None \
        or re.search(r"\bheld\b[^.]*\bby\s+(?:a|the)\s+(?:rope|string|cord)\b", words) is not None
    tethered = tied and not pulley and not spring and (fixed or (wall and (incline or table)) or "ceiling" in words)

    if not masses and not (incline or table or pulley or spring or falling or wall):
        return Sketch(startsFrom="nothing", drawable=False, reason=UNREAD, g=9.8, surfaces=[], blocks=[], pulleys=[], ropes=[],
                      touching=[], pushes=[], springs=[], notes=[])
    if not masses:
        masses = [2.0]
        notes.append(SketchNote(kind="assumed", about="A", text="No mass is given, so A is 2 kg."))
    masses = masses[:4]
    sketch = dict(startsFrom="nothing", drawable=True, reason=None, g=g, surfaces=[], blocks=[], pulleys=[], ropes=[], touching=[],
                  pushes=[], springs=[], notes=notes)

    if wall and not (incline or pulley or spring or (tethered and table)):
        # A block held against a wall by a push, and a second block pressed against the first one from outside.
        friction = (mu_s or 0.0, mu_k or 0.0)
        if mu_s is None and "frictionless" not in words and "smooth" not in words:
            notes.append(SketchNote(kind="assumed", about="s1", text="No friction is given, so the wall is frictionless."))
        blocks = [_block("A", masses[0], on="s1")]
        if len(masses) > 1:
            blocks.append(_block("B", masses[1], on_block="A", mu=(0.4, 0.3)))
            notes.append(SketchNote(kind="assumed", about="B", text="B is pressed against A, and μs is 0.40 and μk 0.30 between them."))
        sketch["surfaces"] = [SketchSurface(id="s1", angleDeg=90, risesTo="right", muS=max(friction), muK=friction[1], blocks=["A"], joinsPrevious=False)]
        sketch["blocks"] = blocks
        if force is not None:
            tilt = angle if angle is not None and angle < 90 else 0.0
            direction = 360 - tilt if tilt and ("below" in words or "downward" in words) else tilt
            sketch["pushes"] = [SketchPush(id="f1", block=blocks[-1].label, magnitudeN=force, angleDeg=direction % 360)]
        return Sketch(**sketch)

    if incline or table:
        slope = 0.0
        if incline:
            slope = angle if angle is not None else 30.0
            if angle is None:
                notes.append(SketchNote(kind="assumed", about="s1", text="No angle is given, so the slope is 30°."))
        friction = (mu_s or 0.0, mu_k or 0.0)
        if mu_s is None and "frictionless" not in words and "smooth" not in words:
            notes.append(SketchNote(kind="assumed", about="s1", text="No friction is given, so the surface is frictionless."))
        on_surface = ["A"]
        blocks = [_block("A", masses[0], on="s1")]
        if len(masses) > 1 and (pulley or hanging):
            blocks.append(_block("B", masses[1]))
            sketch["pulleys"] = [SketchPulley(id="p1", surface="s1", end="top" if incline else "right", massKg=wheel)]
            sketch["ropes"] = [SketchRope(id="r1", blocks=["A", "B"], pulley="p1")]
        elif len(masses) > 1 and stacked:
            # "A 1 kg block on top of a 4 kg block": the block named first sits on the second one.
            mentions = [match.start() for match in re.finditer(NUMBER + r"\s*(?:kg|kilograms?|grams?)\b", words)]
            phrase = words.find("on top of")
            first_on_top = len(mentions) > 1 and mentions[0] < phrase < mentions[1]
            top, base = ("A", "B") if first_on_top else ("B", "A")
            blocks = [_block("A", masses[0], on="s1" if base == "A" else None, on_block="B" if top == "A" else None, mu=(0.4, 0.3) if top == "A" else None),
                      _block("B", masses[1], on="s1" if base == "B" else None, on_block="A" if top == "B" else None, mu=(0.4, 0.3) if top == "B" else None)]
            on_surface = [base]
            notes.append(SketchNote(kind="assumed", about=top, text="Between the blocks μs is 0.40 and μk is 0.30."))
        elif len(masses) > 1:
            blocks.append(_block("B", masses[1], on="s1"))
            on_surface.append("B")
            if touching or not tied:
                sketch["touching"] = [SketchTouch(blocks=["A", "B"])]
            else:
                sketch["ropes"] = [SketchRope(id="r1", blocks=["A", "B"], pulley=None)]
        sketch["surfaces"] = [SketchSurface(id="s1", angleDeg=slope, risesTo="right", muS=max(friction), muK=friction[1], blocks=on_surface, joinsPrevious=False)]
        sketch["blocks"] = blocks
        if spring and k is not None and len(blocks) == 1:
            stretch = _first(r"(?:stretched|extended)\D{0,10}" + NUMBER, words)
            squeeze = _first(r"(?:compressed|squeezed)\D{0,10}" + NUMBER, words)
            centimetres = re.search(r"(?:stretched|extended|compressed|squeezed)\D{0,10}" + NUMBER + r"\s*cm", words) is not None
            amount = (stretch if stretch is not None else -(squeeze or 0.0)) / (100 if centimetres else 1)
            sketch["springs"] = [SketchSpring(id="k1", block="A", kNPerM=k, anchor="left" if not incline else "bottom", restM=None, stretchM=amount)]
        if tethered and len(blocks) == 1:
            if incline:
                anchor = "bottom" if re.search(r"\b(?:bottom|foot|base)\b", words) else "top"
            else:
                anchor = "right" if re.search(r"\b(?:post|peg|nail|wall)\b[^.]{0,20}\bright\b|\bright\b[^.]{0,20}\b(?:post|peg|nail|wall)\b", words) else "left"
            sketch["tethers"] = [SketchTether(id="t1", block="A", anchor=anchor)]
        if pushed:
            direction = 0.0
            if incline:
                direction = 180 + slope if "down the" in words else slope
            elif sketch.get("tethers"):
                # Away from the post the block is tied to, unless the text says toward it.
                away = 180.0 if sketch["tethers"][0].anchor == "right" else 0.0
                direction = 180.0 - away if re.search(r"\btowards?\s+the\s+(?:post|peg|nail|wall)\b", words) else away
            elif "left" in words:
                direction = 180.0
            # On a stack the push goes to the block on the surface unless the text says the top one.
            target = on_surface[0] if stacked and "top one" not in words and "top block" not in words else "A"
            sketch["pushes"] = [SketchPush(id="f1", block=target, magnitudeN=force, angleDeg=direction)]
        return Sketch(**sketch)

    if pulley and len(masses) > 1:
        sketch["blocks"] = [_block("A", masses[0]), _block("B", masses[1])]
        sketch["pulleys"] = [SketchPulley(id="p1", surface=None, end=None, massKg=wheel)]
        sketch["ropes"] = [SketchRope(id="r1", blocks=["A", "B"], pulley="p1")]
        return Sketch(**sketch)
    sketch["blocks"] = [_block("A", masses[0])]
    if tethered and "ceiling" in words:
        sketch["tethers"] = [SketchTether(id="t1", block="A", anchor="ceiling")]
        if pushed:
            sketch["pushes"] = [SketchPush(id="f1", block="A", magnitudeN=force, angleDeg=270.0 if "down" in words else 90.0)]
    elif spring and k is not None:
        if any(word in words for word in ("equilibrium", "at rest", "hangs still")):
            stretch = masses[0] * g / k
        else:
            stretch = _first(r"(?:stretched|extended|pulled down)\D{0,10}" + NUMBER, words) or 0.0
        sketch["springs"] = [SketchSpring(id="k1", block="A", kNPerM=k, anchor="ceiling", restM=None, stretchM=round(stretch, 4))]
    elif pushed:
        sketch["pushes"] = [SketchPush(id="f1", block="A", magnitudeN=force, angleDeg=270.0 if "down" in words else 90.0)]
    elif not falling:
        return Sketch(startsFrom="nothing", drawable=False, reason=UNREAD, g=9.8, surfaces=[], blocks=[], pulleys=[], ropes=[],
                      touching=[], pushes=[], springs=[], notes=[])
    return Sketch(**sketch)
