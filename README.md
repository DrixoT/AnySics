# AnySics

A vision-first 2D mechanics diagram tool. Build a situation, draw its forces,
and watch the AI's answer play out on the same diagram.

## Run

Two terminals:

```sh
cd backend && uv sync && uv run uvicorn app.main:app --reload
cd frontend && pnpm install && pnpm dev
```

Open http://localhost:5173. Build and Exercise work without a key; the first
Analyze (or the first Describe or Sketch, which turn a written or freehand-drawn
situation into a scene)
asks for an Anthropic API key. The key stays in the browser and is
sent with each request; the backend never stores it.

To skip that prompt (on a study machine, say), give the backend the key
instead: create `backend/.env` (git ignores it) holding the line
`ANYSICS_ANTHROPIC_KEY=sk-ant-...`, then start the backend with

```sh
cd backend && uv run --env-file .env uvicorn app.main:app --reload
```

A key pasted in the browser still wins over the server's. The variable is
AnySics's own, so an `ANTHROPIC_API_KEY` set for other tools is never used.
The account behind the key needs credits: without them the key check passes,
but Analyze says the account is out of credits.

No key? Start the backend in stub mode, which answers from the solver (and reads
only simple descriptions in Describe, and reads a drawing in Sketch by simple
rules on its strokes, without the AI):

```sh
cd backend && ANYSICS_LLM=stub uv run uvicorn app.main:app --reload
```

Events are logged to `backend/anysics.db` (override with `ANYSICS_DB`).

## Test

```sh
cd backend && uv run pytest
cd frontend && pnpm test && pnpm build
cd frontend && pnpm exec playwright install chromium && pnpm e2e
```
