import json
import os
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import Column, JSON
from sqlmodel import Field, Session, SQLModel, create_engine


class Event(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    ts: float
    session_id: str
    kind: str
    payload: dict = Field(sa_column=Column(JSON, nullable=False))
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


def make_engine():
    default_db = Path(__file__).resolve().parents[1] / "anysics.db"
    return create_engine(os.getenv("ANYSICS_DB", f"sqlite:///{default_db}"), connect_args={"check_same_thread": False})


def write_event(engine, ts: float, session_id: str, kind: str, payload: dict) -> None:
    with Session(engine) as session:
        session.add(Event(ts=ts, session_id=session_id, kind=kind, payload=json.loads(json.dumps(payload))))
        session.commit()
