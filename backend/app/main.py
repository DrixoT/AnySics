from contextlib import asynccontextmanager
import logging
import time

import anthropic
from fastapi import FastAPI, Header, HTTPException, Response
from pydantic import BaseModel, StrictFloat, StrictInt, ValidationError
from sqlalchemy import func, select
from sqlmodel import Session, SQLModel

from app import llm
from app.log import Event, make_engine, write_event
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


class ClientEvent(BaseModel):
    ts: StrictFloat | StrictInt
    sessionId: str
    kind: str
    payload: dict


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


def _rejected_key(key: str | None) -> str:
    """The student-facing line for a key Anthropic refused (or no key at all)."""
    if not key:
        return "Add your Anthropic key to continue."
    if not key.startswith("sk-ant"):
        return "That key was rejected. Paste a key that starts with sk-ant."
    return "Anthropic didn't accept that key, so copy it again in full or make a new one in Console."


def _require_key(key: str | None) -> str:
    if not key and not llm.stub_mode():
        raise HTTPException(status_code=401, detail="Add your Anthropic key to continue.")
    return key or ""


def _record_analyze(scene: Scene, answer: Analysis, reference: Analysis) -> None:
    agree = answer.regime == reference.regime and abs(answer.acceleration - reference.acceleration) <= max(0.05, 0.02 * abs(reference.acceleration))
    write_event(engine, time.time(), "server", "analyze", {"scene": scene.model_dump(), "answer": answer.model_dump(), "reference": reference.model_dump(), "agree": agree})


@app.post("/api/key/check")
def key_check(x_anthropic_key: str = Header(default="", alias="X-Anthropic-Key")):
    if not x_anthropic_key:
        raise HTTPException(status_code=401, detail=_rejected_key(x_anthropic_key))
    if llm.stub_mode():
        return {"ok": True}
    try:
        llm.client_for_key(x_anthropic_key).models.list(limit=1)
        return {"ok": True}
    except anthropic.AuthenticationError:
        raise HTTPException(status_code=401, detail=_rejected_key(x_anthropic_key))
    except anthropic.APIError:
        raise HTTPException(status_code=502, detail="Anthropic could not be reached. Try again in a moment.")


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
    except anthropic.AuthenticationError as exc:
        logger.error("LLM analyze failed: %s", type(exc).__name__)
        raise HTTPException(status_code=401, detail=_rejected_key(key))
    except anthropic.APIError as exc:
        logger.error("LLM analyze failed: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Anthropic could not be reached. Try again in a moment.")
    except (ValidationError, ValueError) as exc:
        logger.error("LLM analyze failed: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="The AI answer was malformed. Try again.")
    except Exception as exc:
        logger.error("LLM analyze failed: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="The AI answer was malformed. Try again.")
    _record_analyze(request.scene, answer, reference)
    return {"answer": answer}


@app.post("/api/check")
def check(request: CheckRequest, x_anthropic_key: str | None = Header(default=None, alias="X-Anthropic-Key")):
    key = _require_key(x_anthropic_key)
    issues = validate_scene(request.scene)
    if issues:
        raise HTTPException(status_code=422, detail=[issue.model_dump() for issue in issues])
    reference = solve(request.scene)
    if not reference.supported:
        write_event(engine, time.time(), "server", "check", {"scene": request.scene.model_dump(), "studentForces": [force.model_dump() for force in request.studentForces], "findings": []})
        return {"findings": [], "reference": reference, "supported": False, "reason": reference.reason or "This scene cannot be evaluated."}
    findings = compare(reference, request.studentForces)
    hints = llm.phrase(findings, reference, request.scene, key)
    rows = [{**finding.model_dump(), "question": hint["question"], "explanation": hint["explanation"]} for finding, hint in zip(findings, hints)]
    write_event(engine, time.time(), "server", "check", {"scene": request.scene.model_dump(), "studentForces": [force.model_dump() for force in request.studentForces], "findings": rows})
    return {"findings": rows, "reference": reference, "supported": True, "reason": None}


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
