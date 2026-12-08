import json
from math import atan, degrees
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import main
from app.regimes import RegimeRequest, regime_strip, with_value
from app.schemas import Scene

SCENES = Path(__file__).parents[2] / "scenes"


def load(name: str) -> Scene:
    return Scene.model_validate(json.loads((SCENES / name).read_text()))


def test_a_block_on_a_slope_starts_to_slide_where_tan_theta_reaches_mu_s():
    scene = load("02-incline-slide.json")
    surface = scene.surfaces[0]
    strip = regime_strip(RegimeRequest(scene=scene, elementId=surface.id, field="angleDeg", low=0, high=75))
    assert [(s.regime, s.way) for s in strip.segments] == [("static", None), ("moving", "down the slope")]
    assert strip.segments[0].end == pytest.approx(degrees(atan(float(surface.muS))), abs=0.15)


def test_the_hanging_mass_holds_the_block_still_between_two_values():
    """Preset 3: block A (2 kg, 30°, μs 0.4) tied to block B. B's weight holds A still for 9.8 ± 6.79 N."""
    scene = load("03-incline-hanging.json")
    hanging = next(b for b in scene.bodies if b.surfaceId is None)
    strip = regime_strip(RegimeRequest(scene=scene, elementId=hanging.id, field="mass", low=0.1, high=10))
    assert strip.bodyId == hanging.id
    assert [(s.regime, s.way) for s in strip.segments] == [("moving", "up"), ("static", None), ("moving", "down")]
    low, high = (9.8 - 6.79) / 9.8, (9.8 + 6.79) / 9.8
    assert strip.segments[0].end == pytest.approx(low, abs=0.02)
    assert strip.segments[1].end == pytest.approx(high, abs=0.02)


def test_lowering_mu_s_lowers_mu_k_with_it():
    scene = load("03-incline-hanging.json")
    surface = scene.surfaces[0]
    changed = with_value(scene, surface.id, "muS", 0.1)
    assert changed.surfaces[0].muS == 0.1 and changed.surfaces[0].muK == 0.1


def test_the_route_answers_without_a_key(tmp_path, monkeypatch):
    monkeypatch.delenv("ANYSICS_LLM", raising=False)
    monkeypatch.delenv("ANYSICS_ANTHROPIC_KEY", raising=False)
    monkeypatch.setenv("ANYSICS_DB", f"sqlite:///{tmp_path / 'test.db'}")
    scene = json.loads((SCENES / "02-incline-slide.json").read_text())
    with TestClient(main.app) as client:
        response = client.post("/api/regimes", json={"scene": scene, "elementId": scene["surfaces"][0]["id"], "field": "muS", "low": 0, "high": 1.5})
    assert response.status_code == 200
    segments = response.json()["segments"]
    assert segments[0]["regime"] == "moving" and segments[-1]["regime"] == "static"


def test_an_angle_sweep_keeps_slope_words_from_zero():
    scene = load("03-incline-hanging.json")
    strip = regime_strip(RegimeRequest(scene=scene, elementId=scene.surfaces[0].id, field="angleDeg", low=0, high=75))
    assert [(s.regime, s.way) for s in strip.segments] == [("moving", "up the slope")]


def test_a_log_sweep_finds_the_same_band_with_more_samples_at_small_masses():
    scene = load("03-incline-hanging.json")
    hanging = next(b for b in scene.bodies if b.surfaceId is None)
    strip = regime_strip(RegimeRequest(scene=scene, elementId=hanging.id, field="mass", low=0.1, high=10, scale="log"))
    assert [(s.regime, s.way) for s in strip.segments] == [("moving", "up"), ("static", None), ("moving", "down")]
    assert strip.segments[0].end == pytest.approx((9.8 - 6.79) / 9.8, abs=0.01)


def test_a_narrow_window_at_rest_between_three_blocks_still_shows():
    """Preset 10: C hangs against A (3 kg) across B on the table (2 kg, μs 0.2), so C at rest for 3 ± 0.4 kg."""
    scene = load("10-hanging-table-hanging.json")
    strip = regime_strip(RegimeRequest(scene=scene, elementId="b3", field="mass", low=0.1, high=20, scale="log"))
    assert [(s.regime, s.way) for s in strip.segments] == [("moving", "up"), ("static", None), ("moving", "down")]
    assert strip.segments[0].end == pytest.approx(2.6, abs=0.02)
    assert strip.segments[1].end == pytest.approx(3.4, abs=0.02)


def test_a_push_on_the_base_of_a_stack_moves_both_past_the_floors_grip():
    scene = load("13-stack-push-base.json")
    strip = regime_strip(RegimeRequest(scene=scene, elementId="f1", field="magnitude", low=0, high=100))
    assert [(s.regime, s.way) for s in strip.segments] == [("static", None), ("moving", "to the right")]
    assert strip.segments[0].end == pytest.approx(0.2 * 5 * 9.8, abs=0.05)


def test_a_block_left_behind_while_others_move_reads_at_rest():
    """Preset 13: with no friction between them, the base slides out from under block B, which stays where it is."""
    scene = load("13-stack-push-base.json")
    strip = regime_strip(RegimeRequest(scene=scene, elementId="b2", field="muS", low=0, high=1.5))
    assert [(s.regime, s.way) for s in strip.segments] == [("static", None), ("moving", "to the right")]
    assert strip.segments[0].end == pytest.approx(0, abs=0.01)
