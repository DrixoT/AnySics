# AnySics

A vision-first 2D mechanics diagram tool. Build a situation, draw its forces,
and watch the AI's answer play out on the same diagram.

## Run

Two terminals:

```sh
cd backend && uv sync && uv run uvicorn app.main:app --reload
cd frontend && pnpm install && pnpm dev
```

Open http://localhost:5173 and paste an Anthropic API key. The key stays in
the browser and is sent with each request; the backend never stores it.

No key? Start the backend in stub mode, which answers from the solver:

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
