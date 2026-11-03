# AnySics: agent guide

A vision-first 2D mechanics diagram tool, built as a university HCI course project. A student builds a mechanics situation by direct manipulation, then either draws the forces (Exercise mode, checked against a SymPy reference) or presses Analyze and watches the LLM's structured answer play out on the same diagram. The thesis: a manipulable diagram is less ambiguous than a prompt, and an AI misreading becomes visible on the canvas instead of hidden in fluent prose.

## Read first
- `docs/plans/2026-10-24-ui-anysics-mvp.md`: scope, the decisions from the owner's questioning round, and the calls already made.
- `DESIGN.md`: the visual contract (precision instrument, warm neutrals, semantic force colours). Don't invent tokens.
- `README.md`: how to run, test, and use stub mode without an API key.
- The owner's cross-project rules are in `~/AGENTS.md` / `~/.claude/CLAUDE.md` ("How I work").

## Layout
| Path | What |
|---|---|
| `frontend/` | Vite + React + Konva canvas app, `pnpm`; Playwright e2e in `frontend/e2e/` |
| `backend/` | FastAPI + SymPy solver + SQLModel event log (`backend/anysics.db`), `uv` |
| `scenes/` | preset problem bank |

## Commands
```bash
cd backend && uv sync && uv run uvicorn app.main:app --reload --port <free port>
cd backend && ANYSICS_LLM=stub uv run uvicorn app.main:app --reload   # no API key: answers from the solver
cd frontend && pnpm install && pnpm dev --port <free port>
cd backend && uv run pytest
cd frontend && pnpm test && pnpm build && pnpm e2e
```

## Rules
- **Stay inside the scope of the initial documents.** Problem families are a single block (flat surface or incline, friction, optional applied force) and the two-body Atwood/pulley case. Springs, stacked blocks and a chat panel are out. Don't go overboard; propose additions instead of building them.
- **Vision-first, near-zero text.** The only words on screen are the wordmark, one feedback line, a one-word tooltip on hover or focus, and textbook physics notation. Everything else is shape, colour, icon and motion.
- **Apply Fitts' law and Hick's law to every control:** large targets near where the eye already is, and few choices at a time.
- **Every step can be undone and redone.** Each build and exercise step gets undo, with redo beside it.
- **Numbers read like a textbook:** round scrubber values sensibly (never six decimals), show idealizations as values, and never leave a control locked without a visible way to unlock it.
- **The student's Anthropic key** stays in the browser (localStorage) and travels per request in a header; the backend never stores or logs it.
- **No course codes** (or other course identifiers) in code, comments, commits or the UI.
- **Other contributors will join:** keep commits small and plainly worded, with no AI or tool attribution.
- **Review before the PR:** run both servers, share screenshots at 1280 and 768 in light and dark, and wait for the owner's OK. The creative-director score must reach 9.2.
