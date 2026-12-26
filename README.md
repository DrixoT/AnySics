# AnySics

A vision-first 2D mechanics diagram tool. Build a situation, draw its forces,
and watch the AI's answer play out on the same diagram.

## Run

Two terminals. The default setup uses stub mode, which needs no API key or
credits and answers Analyze from the solver (Check uses the solver and its
template hints; Describe and Sketch use simple local rules):

```sh
cd backend && uv sync && ANYSICS_LLM=stub uv run uvicorn app.main:app --reload
cd frontend && pnpm install && pnpm dev
```

Open http://localhost:5173. Build and Exercise work without a key.

For the Claude-backed AI, start the backend without `ANYSICS_LLM=stub`:

```sh
cd backend && uv run uvicorn app.main:app --reload
```

The first Analyze (or Describe or Sketch) then asks for an Anthropic API key.
The key stays in the browser's localStorage and is sent with each request;
the backend never stores it.

To skip that prompt (on a study machine, say), give the backend the key
instead: create `backend/.env` (ignored by git) holding the line
`ANYSICS_ANTHROPIC_KEY=sk-ant-...`, then start the backend with

```sh
cd backend && uv run --env-file .env uvicorn app.main:app --reload
```

A key pasted in the browser still wins over the server's. The variable is
AnySics's own, so an `ANTHROPIC_API_KEY` set for other tools is never used.
The account behind the key needs credits: without them the key check passes,
but Analyze says the account is out of credits.

Events are logged to `backend/anysics.db` (override with `ANYSICS_DB`). The
Playwright config writes `backend/e2e-anysics.db`. Both are local event data:
never commit or upload them, or their `-wal`/`-shm` sidecars, and delete them
when no longer needed.

## Test

```sh
cd backend && uv run pytest
cd frontend && pnpm test && pnpm build
cd frontend && pnpm exec playwright install chromium && pnpm e2e
python3 scripts/check_release_hygiene.py --self-test
```

## Publishing source

The existing Git history has not been reviewed for release. Publish a
history-free snapshot of reviewed source only: export a reviewed commit into a
fresh directory (`mkdir ../anysics-release && git archive <commit> | tar -x -C ../anysics-release`),
initialize a new repository there, stage the tree (`git add .`), and run
`python3 scripts/check_release_hygiene.py` before the first commit or push.
Do not upload existing history, branches or local state.

Never commit or upload `.env` / `.env.*` files, API keys, browser localStorage,
SQLite databases and `-wal` / `-shm` / `-journal` sidecars, event logs or JSONL
dumps, test reports, HAR/trace captures, build caches or local tool configs.
`.gitignore` covers these, but it is not a security boundary: verify the staged
snapshot before publishing. If a key was ever exposed, revoke and rotate it in
Anthropic Console before sharing.

## License

MIT. See [LICENSE](LICENSE).
