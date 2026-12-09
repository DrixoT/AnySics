from contextlib import asynccontextmanager
import logging
import time
from typing import Literal

import anthropic
from fastapi import FastAPI, Header, HTTPException, Response
from pydantic import BaseModel, StrictFloat, StrictInt, ValidationError
from sqlalchemy import func, select
from sqlmodel import Session, SQLModel

from app import describe as describing
from app import llm
from app.drawn import read_frame
from app.log import Event, make_engine, write_event
from app.regimes import RegimeRequest, RegimeStrip, regime_strip
from app.schemas import Analysis, Finding, Scene, StudentForce, validate_scene
from app.solver import compare, solve

engine = None
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global engine
    engine = make_engine()
    SQLModel.metadata.create_all(engine)
    yield
    engine.dispose()


app = FastAPI(lifespan=lifespan)


class AnalyzeRequest(BaseModel):
    scene: Scene


class CheckRequest(BaseModel):
    scene: Scene
    studentForces: list[StudentForce]
    # The exercise step the student checks from: "forces" and "axes" judge which forces act, who exerts them and which
    # way they point, never their sizes (Axes judges the moments marked about the student's origin itself); "sizes"
    # judges the typed sizes too.
    step: Literal["forces", "sizes", "axes"] = "sizes"


class DescribeRequest(BaseModel):
    text: str = ""
    # The scene on the board, so that "make the slope steeper" can change it; anything unreadable is ignored.
    scene: dict | None = None
    # A drawing made on the board: the drawing as an image (a data URL) for the AI, its pen strokes and typed labels
    # ([x, y] points on the image), and where the image sits on the board ({left, top, scale, width, height}: the image
    # pixel (x, y) is the world point (left + x / scale, top + y / scale)), so the scene is built where it was drawn.
    # With a drawing the text is an optional caption.
    image: str | None = None
    strokes: list | None = None
    labels: list | None = None
    frame: dict | None = None


class ClientEvent(BaseModel):
    ts: StrictFloat | StrictInt
    sessionId: str
    kind: str
    payload: dict


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


def _key(header: str | None) -> str:
    """The key for this request: the one the browser sent, else the one set on the server, else none."""
    return (header or "").strip() or llm.server_key()


def _rejected_key(key: str | None) -> str:
    """The student-facing line for a key Anthropic refused (or no key at all)."""
    if not key:
        return "Add your Anthropic key to continue."
    if key == llm.server_key():
        return "Anthropic didn't accept the key in ANYSICS_ANTHROPIC_KEY, so fix it and restart the backend."
    if not key.startswith("sk-ant"):
        return "That key was rejected. Paste a key that starts with sk-ant."
    return "Anthropic didn't accept that key, so copy it again in full or make a new one in Console."


def _anthropic_failure(exc: anthropic.APIError, key: str) -> HTTPException:
    """What to tell the student when a call to Anthropic fails: fix the key, add credits, wait, or read the log."""
    logger.error("Anthropic call failed: %s: %s", type(exc).__name__, exc)
    if isinstance(exc, anthropic.AuthenticationError):
        return HTTPException(status_code=401, detail=_rejected_key(key))
    if isinstance(exc, anthropic.PermissionDeniedError):
        return HTTPException(status_code=401, detail="Anthropic won't let that key use the AI model, so check the key's workspace in Console or make a new one.")
    if isinstance(exc, anthropic.RateLimitError):
        return HTTPException(status_code=429, detail="The AI is busy right now, so wait a moment and try again.")
    if isinstance(exc, anthropic.BadRequestError) and "credit balance" in str(exc).lower():
        return HTTPException(status_code=402, detail="Your Anthropic account is out of credits, so add some in Console under Plans & Billing.")
    if isinstance(exc, anthropic.APIConnectionError):  # a timeout too
        return HTTPException(status_code=502, detail="Anthropic could not be reached. Try again in a moment.")
    if isinstance(exc, anthropic.APIStatusError) and exc.status_code >= 500:  # an outage, or overloaded (529)
        return HTTPException(status_code=502, detail="Anthropic is having trouble right now, so wait a moment and try again.")
    # Anthropic answered and refused the request itself, which waiting won't fix: the line logged above says why.
    return HTTPException(status_code=502, detail="Anthropic refused the request. The backend log says why.")


def _require_key(header: str | None) -> str:
    key = _key(header)
    if not key and not llm.stub_mode():
        raise HTTPException(status_code=401, detail="Add your Anthropic key to continue.")
    return key


def _record_analyze(scene: Scene, answer: Analysis, reference: Analysis) -> None:
    agree = answer.regime == reference.regime and abs(answer.acceleration - reference.acceleration) <= max(0.05, 0.02 * abs(reference.acceleration))
    write_event(engine, time.time(), "server", "analyze", {"scene": scene.model_dump(), "answer": answer.model_dump(), "reference": reference.model_dump(), "agree": agree})


@app.get("/api/key/status")
def key_status():
    """Whether the server has its own key, so the browser need not ask the student for one."""
    return {"serverKey": bool(llm.server_key())}


@app.post("/api/key/check")
def key_check(x_anthropic_key: str | None = Header(default=None, alias="X-Anthropic-Key")):
    key = _key(x_anthropic_key)
    if not key:
        raise HTTPException(status_code=401, detail=_rejected_key(key))
    if llm.stub_mode():
        return {"ok": True}
    try:
        llm.client_for_key(key).models.list(limit=1)
        return {"ok": True}
    except anthropic.APIError as exc:
        raise _anthropic_failure(exc, key)


@app.post("/api/analyze")
def analyze(request: AnalyzeRequest, x_anthropic_key: str | None = Header(default=None, alias="X-Anthropic-Key")):
    key = _require_key(x_anthropic_key)
    issues = validate_scene(request.scene)
    if issues:
        raise HTTPException(status_code=422, detail=[issue.model_dump() for issue in issues])
    reference = solve(request.scene)
    if not reference.supported:
        _record_analyze(request.scene, reference, reference)
        return {"answer": reference}
    try:
        answer = llm.analyze(request.scene, key, reference)
    except anthropic.APIError as exc:
        raise _anthropic_failure(exc, key)
    except Exception as exc:
        # A malformed answer (ValueError, ValidationError) or anything else: the log says which and why.
        logger.error("LLM analyze failed: %s: %s", type(exc).__name__, str(exc)[:500])
        raise HTTPException(status_code=502, detail="The AI answer was malformed. Try again.")
    _record_analyze(request.scene, answer, reference)
    return {"answer": answer}


# The note that opens the advice when the AI, not the solver, gave the correct forces.
AI_CHECKED = "The AI checked this setup, since the solver doesn't cover it yet."


def _ai_reference(scene: Scene, key: str, reason: str | None) -> Analysis | None:
    """The AI's forces for a scene the solver cannot settle, when there is a key; None without one, in the stub, or
    when the AI cannot settle it either (its failure is logged, and Check then gives the solver's reason)."""
    if not key or llm.stub_mode() or not scene.bodies:
        return None
    try:
        return llm.analyze_unsolved(scene, key, reason)
    except Exception as exc:
        logger.warning("The AI could not check a scene the solver cannot settle: %s: %s", type(exc).__name__, str(exc)[:300])
        return None


@app.post("/api/check")
def check(request: CheckRequest, x_anthropic_key: str | None = Header(default=None, alias="X-Anthropic-Key")):
    # The solver decides every finding, so Check works without a key; the AI words the hints and the advice when there
    # is one, and gives the correct forces itself for a scene the solver cannot settle (their sizes are then not judged).
    key = _key(x_anthropic_key)
    issues = validate_scene(request.scene)
    if issues:
        raise HTTPException(status_code=422, detail=[issue.model_dump() for issue in issues])
    drawn = [force.model_dump() for force in request.studentForces]
    reference, judge = solve(request.scene), "solver"
    if not reference.supported:
        answer = _ai_reference(request.scene, key, reference.reason)
        if answer is None:
            write_event(engine, time.time(), "server", "check", {"scene": request.scene.model_dump(), "studentForces": drawn, "findings": []})
            return {"findings": [], "reference": reference, "supported": False, "reason": reference.reason or "This scene cannot be evaluated.",
                    "advice": None, "judge": None}
        reference, judge = answer, "ai"
    findings = compare(reference, request.studentForces, sizes=judge == "solver" and request.step == "sizes")
    hints, advice = llm.feedback(findings, reference, request.scene, key, request.studentForces, judge, request.step)
    if judge == "ai":
        advice = f"{AI_CHECKED} {advice}"
    rows = [{**finding.model_dump(), "question": hint["question"], "explanation": hint["explanation"]} for finding, hint in zip(findings, hints)]
    write_event(engine, time.time(), "server", "check", {"scene": request.scene.model_dump(), "studentForces": drawn, "findings": rows, "advice": advice, "judge": judge, "step": request.step})
    return {"findings": rows, "reference": reference, "supported": True, "reason": None, "advice": advice, "judge": judge}


@app.post("/api/describe")
def describe(request: DescribeRequest, x_anthropic_key: str | None = Header(default=None, alias="X-Anthropic-Key")):
    """A scene from the student's words: the AI sketches it, AnySics lays it out, and notes say what was assumed."""
    text = request.text.strip()
    drawn = bool(request.image or request.strokes)
    if not text and not drawn:
        raise HTTPException(status_code=422, detail="Describe the situation in a few words first.")
    if len(text) > describing.MAX_TEXT:
        raise HTTPException(status_code=422, detail=f"Keep the description under {describing.MAX_TEXT} characters.")
    image = None
    if request.image:
        if len(request.image) > describing.MAX_IMAGE_CHARS:
            raise HTTPException(status_code=422, detail="The drawing is too large to send, so clear part of it and try again.")
        try:
            image = describing.read_image(request.image)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc))
    elif request.strokes and not llm.stub_mode():
        raise HTTPException(status_code=422, detail="The drawing did not come through, so draw it again.")
    key = _require_key(x_anthropic_key)
    try:
        current = Scene.model_validate(request.scene) if request.scene else None
    except ValidationError:
        current = None
    try:
        result = describing.describe(text, current, key, image=image, strokes=request.strokes, labels=request.labels,
                                     frame=read_frame(request.frame) if drawn else None)
    except anthropic.APIError as exc:
        raise _anthropic_failure(exc, key)
    except Exception as exc:
        # A reply that is not a sketch even after the second try, or anything else: the log says which and why.
        logger.error("LLM describe failed: %s: %s", type(exc).__name__, str(exc)[:500])
        raise HTTPException(status_code=502, detail="The AI's sketch came back malformed. Try again.")
    write_event(engine, time.time(), "server", "describe", {
        "text": text, "drawn": drawn, "strokes": request.strokes if drawn else None, "labels": request.labels if drawn else None,
        "frame": request.frame if drawn else None, "drawable": result.drawable, "reason": result.reason, "startsFrom": result.startsFrom,
        "attempts": result.attempts, "problems": result.problems, "sketch": result.sketch.model_dump() if result.sketch else None,
        "scene": result.scene.model_dump() if result.scene else None, "notes": [note.dump() for note in result.notes],
    })
    return result.response()


@app.post("/api/regimes", response_model=RegimeStrip)
def regimes(request: RegimeRequest):
    """For the regime strip in Build: where, as one value sweeps its range, the scene stays at rest or moves, and which way."""
    return regime_strip(request)


@app.post("/api/events", status_code=204)
def events(batch: list[ClientEvent]):
    for event in batch:
        write_event(engine, event.ts, event.sessionId, event.kind, event.payload)
    return Response(status_code=204)


@app.get("/api/events/count")
def event_count():
    if not llm.stub_mode():
        raise HTTPException(status_code=404, detail="Not found")
    with Session(engine) as session:
        count = session.exec(select(func.count()).select_from(Event)).one()[0]
    return {"count": count}
