# Destination Vancouver Sim Team

This repo now includes:

- interactive chat mode
- configurable multi-agent registry (strategy + execution roles)
- per-agent trace logging (inputs, outputs, decisions, structured outputs)
- local document ingestion and persistent memory retrieval
- policy gates for ingestion/memory/trace behavior
- markdown knowledge retrieval from `docs/` and `data/`
- persistent profile memory (`memory/profiles/`)
- optional web research step (policy-controlled, citation-aware)
- evaluation scoring per run
- stage-level parallel agent execution
- role-specific guardrails
- simulation action generation (dry-run action plans with estimated effort/cost)
- web dashboard for runs, traces, and scores
- PDF ingestion (direct parse required)

All outputs are simulation drafts, not real-world execution.

## Setup

```powershell
npm install
Copy-Item .env.example .env
npm run bootstrap
```

Set `.env`:

```text
OPENAI_API_KEY=...
OPENAI_MODEL=gpt-4o-mini
```

## Commands

One-shot run:

```powershell
npm run start -- "Create a draft bid narrative for a 1,000-person conference."
```

Interactive chat:

```powershell
npm run chat
```

Ingest documents (from `data/` by default):

```powershell
npm run ingest -- data
```

Ingest with explicit classification defaults (if sidecar metadata is absent):

```powershell
npm run ingest -- data --classification "Internal or Confidential" --approvedForTypeB true
```

View session trace:

```powershell
npm run trace -- <session_id>
```

View evaluation:

```powershell
npm run evaluate -- <session_id>
```

Start dashboard:

```powershell
npm run dashboard -- --port 4173
```

Start service entrypoint (for process managers / Cloud Run):

```powershell
npm run server:start
```

Run in Docker:

```powershell
docker build -t dv-agent-team .
docker run -p 8080:8080 --env-file .env dv-agent-team
```

List agents:

```powershell
npm run agents:list
```

Add an agent:

```powershell
npm run agents:add -- --id web_research --name "Web Research" --stage research --prompt "You are a web research specialist..."
```

Enable/disable/remove an agent:

```powershell
npm run agents:enable -- writer
npm run agents:disable -- writer
npm run agents:remove -- writer
```

Bootstrap workspace defaults (profiles and knowledge template):

```powershell
npm run bootstrap
```

Bootstrap broad strategy/execution agent team:

```powershell
npm run agents:bootstrap
```

## PDF ingestion

PDFs are ingested only when the tool can parse the PDF directly (or when a pre-extracted sidecar is present).

- Preferred parser: `pdftotext` (Poppler)
- Fallback parser: Python `pypdf`
- Offline fallback: create `<file>.pdf.sidecar` (UTF-8 text) and ingestion will use it

If neither is available, ingestion fails with an explicit error and does not silently substitute content.

## Key Files

- `src/cli.js`: command entrypoint
- `src/lib/workflow.js`: pipeline execution and logs
- `src/lib/memory.js`: ingestion and retrieval
- `src/lib/agents.js`: dynamic agent registry
- `agents/registry.json`: current agent definitions
- `policies/policy.json`: policy controls
- `docs/DV_POLICY_BASELINE_2026-01-09.md`: captured DVan policy baseline
- `memory/profiles/brand_voice.md`: persistent brand voice memory
- `memory/profiles/positioning.md`: persistent positioning memory
- `runs/<session_id>/events.jsonl`: step-by-step trace
- `runs/<session_id>/decisions.jsonl`: extracted decisions
- `runs/<session_id>/pipeline.json`: structured output artifact for pipelines
- `runs/<session_id>/evaluation.json`: scorecard and pass/fail threshold result
- Simulated actions are embedded in `runs/<session_id>/pipeline.json` under `simulation`

## Policy Controls

`policies/policy.json` controls:

- `ingestion.enabled`
- `ingestion.allowedRoots`
- `memory.enabled`
- `memory.profilesEnabled`
- `memory.profileFiles`
- `knowledge.enabled`
- `knowledge.roots`
- `knowledge.includeExtensions`
- `knowledge.maxRetrievedChunks`
- `trace.logInputs`
- `trace.logOutputs`
- `webResearch.enabled`
- `webResearch.model`
- `webResearch.citationRequired`
- `webResearch.allowedDomains`
- `classification.allowedClassifications`
- `classification.blockedClassifications`
- `prohibitedUseCases`
- `workflow.qaGateEnabled`
- `workflow.maxQaRevisionLoops`
- `workflow.parallelStages`
- `agentGuardrails.<stage>`
- `evaluation.minOverallScoreToPass`

If ingestion is disabled or path is outside allowed roots, ingest command is blocked.

## Infrastructure Mode (Firebase-ready)

The dashboard/API can run with two persistence backends:

- `DATA_BACKEND=file` (default): local files in `runs/`
- `DATA_BACKEND=firestore`: Firestore-backed sessions/messages/run snapshots

### Firestore env

Set:

```text
DATA_BACKEND=firestore
FIRESTORE_NAMESPACE=dv_agent
GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
```

If Firestore is unavailable and you want hard failure instead of fallback:

```text
DATA_BACKEND_STRICT=true
```

### Health check

`GET /health` returns service status JSON.

## Dashboard Security + Reliability

- Optional password gate: set `DASHBOARD_PASSWORD` in `.env`
- Optional API key gate for run requests: set `DASHBOARD_API_KEY`
- `POST /api/message` now enqueues a job (non-blocking)
- `GET /api/job/<job_id>` returns `queued|running|done|failed`
- Dashboard polls job status and updates UI state
