import json
from pathlib import Path

import pytest

from app.encode import physical_scene, toward_pulley
from app.schemas import Scene
from app.solver.families import solve_family

SCENES = Path(__file__).parents[2] / "scenes"


def load(name: str) -> dict:
    return json.loads((SCENES / name).read_text())


def table_scene(*, pulley_x: float, angle: float = 0) -> Scene:
    """One block on a surface (x 200 to 700 when flat) tied over a pulley to a hanging block."""
    data = load("03-incline-hanging.json")
    data["surfaces"][0].update(angleDeg=angle, x=200, y=400, length=500)
    data["pulleys"][0].update(x=pulley_x, y=300)
    return Scene.model_validate(data)


def keys(value) -> set[str]:
    if isinstance(value, dict):
        return set(value) | {k for v in value.values() for k in keys(v)}
    if isinstance(value, list):
        return {k for v in value for k in keys(v)}
    return set()


def test_scene_has_no_pixel_positions():
    for path in sorted(SCENES.glob("*.json")):
        found = keys(physical_scene(Scene.model_validate(json.loads(path.read_text()))))
        assert not found & {"x", "y", "s", "length"}, path.name


def test_incline_hanging_preset_is_described_in_physical_terms():
    described = physical_scene(Scene.model_validate(load("03-incline-hanging.json")))
    assert described["g"] == 9.8
    assert described["surfaces"] == [{"id": "s1", "angleDeg": 30.0, "muS": 0.4, "muK": 0.3}]
    assert described["bodies"] == [
        {"id": "b1", "label": "A", "massKg": 2.0, "on": "s1"},
        {"id": "b2", "label": "B", "massKg": 3.0, "hanging": True},
    ]
    assert described["ropes"] == [{"id": "r1", "joins": ["b1", "b2"], "overPulley": "p1"}]
    assert described["relations"] == [
        "Rope r1 joins b1 to b2 over pulley p1.",
        "b2 hangs straight down from the pulley.",
        "The pulley is up the slope from b1, so the rope pulls b1 up the slope along s1.",
    ]


def test_direction_to_the_pulley_matches_the_solver_on_every_preset_with_a_rope():
    checked = 0
    for path in sorted(SCENES.glob("*.json")):
        scene = Scene.model_validate(json.loads(path.read_text()))
        solution, _ = solve_family(scene)
        if solution is None or solution.family != "B1":
            continue
        pulley = scene.pulleys[0]
        assert toward_pulley(solution.body_a, solution.surface, pulley) == solution.direction_to_pulley, path.name
        checked += 1
    assert checked >= 2


@pytest.mark.parametrize("pulley_x, way", [(900, "to the right"), (120, "to the left")])
def test_flat_table_names_the_side_of_the_pulley(pulley_x, way):
    scene = table_scene(pulley_x=pulley_x)
    solution, _ = solve_family(scene)
    assert solution is not None
    assert (solution.direction_to_pulley > 0) == (way == "to the right")
    assert f"The pulley is {way} from b1, so the rope pulls b1 {way} along s1." in physical_scene(scene)["relations"]


def test_slope_with_the_pulley_downhill_says_down_the_slope():
    scene = table_scene(pulley_x=100, angle=30)
    solution, _ = solve_family(scene)
    assert solution is not None and solution.direction_to_pulley < 0
    assert "The pulley is down the slope from b1, so the rope pulls b1 down the slope along s1." in physical_scene(scene)["relations"]


def test_atwood_names_which_block_hangs_on_which_side():
    described = physical_scene(Scene.model_validate(load("04-atwood.json")))
    assert described["bodies"] == [
        {"id": "b1", "label": "A", "massKg": 2.0, "hanging": True},
        {"id": "b2", "label": "B", "massKg": 3.0, "hanging": True},
    ]
    assert described["relations"] == [
        "Rope r1 joins b1 and b2 over pulley p1.",
        "Both blocks hang straight down from the pulley, b1 on the left and b2 on the right.",
    ]


def test_applied_force_is_kept_in_the_same_angle_frame():
    described = physical_scene(Scene.model_validate(load("01-flat-push.json")))
    assert described["appliedForces"] == [{"id": "f1", "onBody": "b1", "magnitudeN": 15.0, "angleDeg": 0.0}]
    assert described["relations"] == []


def test_a_rope_with_missing_ends_is_left_undescribed_instead_of_failing():
    data = load("03-incline-hanging.json")
    data["ropes"][0]["toBodyId"] = "nobody"
    # No rope line; the block the rope no longer reaches is described as free in the air.
    assert physical_scene(Scene.model_validate(data))["relations"] == ["b2 is in the air with nothing holding it."]


@pytest.mark.parametrize("name", ["07-spring-flat.json", "08-spring-incline-held.json"])
def test_spring_stretch_matches_the_solver(name):
    """kNPerM times stretchM is the solver's spring force, and the post is on the side the solver pulls toward."""
    scene = Scene.model_validate(load(name))
    from app.solver import solve

    spring = physical_scene(scene)["springs"][0]
    force = next(f for f in solve(scene).forces if f.type == "spring")
    assert spring["kNPerM"] * abs(spring["stretchM"]) == pytest.approx(force.magnitude, abs=1e-3)
    surface_angle = float(scene.surfaces[0].angleDeg)
    toward_post_angle = surface_angle if spring["post"] in ("up the slope", "to the right") else surface_angle + 180
    pulls_toward_post = spring["stretchM"] > 0
    expected = toward_post_angle if pulls_toward_post else toward_post_angle + 180
    assert (force.angleDeg - expected) % 360 == pytest.approx(0, abs=1e-6)


def test_spring_presets_say_which_way_the_spring_acts():
    flat = physical_scene(Scene.model_validate(load("07-spring-flat.json")))
    assert flat["springs"] == [{"id": "k1", "onBody": "b1", "kNPerM": 10.0, "restM": 3.3, "stretchM": 1.0, "post": "to the left"}]
    assert "Spring k1 is stretched by 1.000 m, so it pulls b1 to the left." in flat["relations"]
    held = physical_scene(Scene.model_validate(load("08-spring-incline-held.json")))
    assert "Spring k1 is stretched by 0.400 m, so it pulls b1 up the slope." in held["relations"]


def test_squeezed_spring_pushes_away_from_its_post():
    data = load("07-spring-flat.json")
    data["springs"][0]["rest"] = 5.0  # longer than the 4.3 m it has: squeezed by 0.7 m
    described = physical_scene(Scene.model_validate(data))
    assert described["springs"][0]["stretchM"] == pytest.approx(-0.7)
    assert "Spring k1 is squeezed by 0.700 m, so it pushes b1 to the right." in described["relations"]


def test_new_setups_are_described_without_screen_positions():
    from tests.test_system import double_incline, hanging_table_hanging, hook, pushed_pair, stack
    for built in (hanging_table_hanging(), double_incline(), pushed_pair(), stack(10, "b"), hook(0)):
        described = physical_scene(built)
        assert not keys(described) & {"x", "y", "s", "length", "hookY"}
        assert described["relations"]


def test_hanging_table_hanging_names_both_ropes():
    from tests.test_system import hanging_table_hanging
    relations = physical_scene(hanging_table_hanging())["relations"]
    assert "The pulley is to the left from b, so the rope pulls b to the left along s1." in relations
    assert "The pulley is to the right from b, so the rope pulls b to the right along s1." in relations


def test_double_incline_says_up_each_slope():
    from tests.test_system import double_incline
    relations = physical_scene(double_incline())["relations"]
    assert "The pulley is up the slope from a, so the rope pulls a up the slope along s1." in relations
    assert "The pulley is up the slope from b, so the rope pulls b up the slope along s2." in relations


def test_touching_and_stacked_blocks_are_spelled_out():
    from tests.test_system import pushed_pair, stack
    assert physical_scene(pushed_pair())["relations"] == ["a and b touch on s1, b to the right from a: each can push the other but not pull it."]
    described = physical_scene(stack(10, "b"))
    assert described["bodies"][1] == {"id": "a", "label": "A", "massKg": 1.0, "onBlock": "b", "muS": 0.5, "muK": 0.3}
    assert "a sits on top of b; between them muS is 0.5 and muK is 0.3." in described["relations"]


def test_free_block_and_hook_spring():
    from tests.test_system import hook, scene, block
    assert physical_scene(scene(bodies=[block("a", "A", 2, None, x=1, y=1)]))["bodies"][0]["free"] is True
    described = physical_scene(hook(0.5))
    assert described["springs"][0]["stretchM"] == 0.5
    assert "Spring k1 is stretched by 0.500 m, so it pulls a up." in described["relations"]


def test_a_wall_says_which_side_it_stands_on_and_what_presses_on_it():
    from tests.test_system import against_wall
    described = physical_scene(against_wall((50, 0)))
    assert described["surfaces"][0]["angleDeg"] == 90
    assert described["relations"] == ["s1 is an upright wall to the right of a: it can only push a to the left, and only a "
                                      "push toward the wall presses a against it; a can slide up or down along it."]
    assert "to the left of a" in physical_scene(against_wall((50, 180), angle=-90))["relations"][0]


def test_a_round_body_says_what_it_is_and_that_it_rolls():
    from tests.test_system import rolling
    described = physical_scene(rolling("cylinder"))
    assert described["bodies"][0] == {"id": "a", "label": "A", "massKg": 2.0, "shape": "cylinder", "on": "s1"}
    assert described["relations"] == ["a is a solid cylinder (I = 1/2 m r^2 about its centre) that can roll along s1: friction "
                                      "at its contact point turns it as well as pushing it, and a rope or push on it acts at its centre."]
    assert "shape" not in physical_scene(rolling("block"))["bodies"][0]


def test_a_pulley_with_mass_says_its_mass_and_that_the_rope_turns_it():
    from tests.test_system import atwood
    described = physical_scene(atwood(2, 3, 2))
    assert described["pulleys"] == [{"id": "p1", "massKg": 2.0}]
    assert described["relations"][-1] == ("Pulley p1 has a mass of 2.0 kg: it is a uniform disc (I = 1/2 M r^2) that the rope turns "
                                          "without slipping, so while it turns the rope pulls harder on one side of it than on the other.")
    assert physical_scene(atwood(2, 3, 0))["pulleys"] == [{"id": "p1"}]


def test_a_rope_tied_to_a_post_says_which_way_it_can_pull():
    from tests.test_system import tied, scene, block
    described = physical_scene(tied(1, mu_s=0.3, mu_k=0.2))
    assert described["tethers"] == [{"id": "t1", "onBody": "a", "post": "up the slope from the block"}]
    assert described["relations"] == ["Rope t1 ties a to a fixed post up the slope from it, along s1: it can pull a up the slope, never "
                                      "push, and it goes slack if a moves up the slope. It is tied snug, not stretched, so it pulls only "
                                      "when friction alone cannot hold a, and then only what friction cannot hold."]
    assert physical_scene(tied(0, angle=0))["tethers"][0]["post"] == "to the left from the block"
    hooked = physical_scene(scene(bodies=[block("a", "A", 2, None, x=400, y=300)], tethers=[{"id": "t1", "bodyId": "a", "end": "hook", "hookY": 150}]))
    assert hooked["bodies"][0]["hanging"] is True  # held, not free
    assert hooked["tethers"][0]["post"] == "a hook straight above the block"
    assert hooked["relations"] == ["Rope t1 ties a to a fixed hook straight above it: it can pull a up, never push, and it goes slack if a moves up."]
