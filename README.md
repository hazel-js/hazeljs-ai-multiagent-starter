# hazeljs-ai-multiagent-starter

A production-ready starter that demonstrates all three multi-agent orchestration patterns from `@hazeljs/agent` **plus a BullMQ + Redis async layer** — built around a real-world **AI content pipeline** that researches, writes, edits, and SEO-optimises articles end-to-end.

## What this starter shows

| Pattern | Class | When to use |
|---|---|---|
| **AgentGraph** | `CompiledGraph` | You always want the same agents in the same order |
| **SupervisorAgent** | `SupervisorAgent` | You want the LLM to decide which agents to use and when |
| **@Delegate** | `OrchestratorAgent` | One agent should own the workflow and call others as tools |
| **Async pipeline** | `BullMQ + Redis` | Fire-and-forget with live SSE progress and horizontal scaling |

All three patterns drive the same four specialist agents:

```
ResearchAgent  →  researches topics (searchWeb, extractKeyFacts, findStatistics)
WriterAgent    →  writes drafts     (createOutline, writeDraft, writeIntroduction)
EditorAgent    →  improves content  (editAndImprove, reviewStructure, adjustTone)
SEOAgent       →  optimises for SEO (extractKeywords, generateMetaData, onPageRecommendations)
```

---

## Quick start

```bash
# 1. Clone / copy the starter
cd hazeljs-ai-multiagent-starter

# 2. Set your OpenAI API key
cp .env.example .env
# edit .env → set OPENAI_API_KEY=sk-...

# 3. (Optional) Start Redis for the async pipeline
docker run -d -p 6379:6379 --name hazel-redis redis:7-alpine
# Without Redis, all synchronous endpoints still work fine.

# 4. Install dependencies
npm install

# 5. Run in dev mode
npm run dev
```

The server starts on **http://localhost:3000**.

---

## API endpoints

**Synchronous (in-process — connection stays open until done)**

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/content/pipeline` | AgentGraph — sequential Research → Write → Edit → SEO |
| `POST` | `/api/content/supervisor` | SupervisorAgent — LLM decides which agents to call |
| `POST` | `/api/content/orchestrator` | OrchestratorAgent — single agent, delegates via `@Delegate` |
| `POST` | `/api/content/generate` | Unified endpoint — choose `mode` in the request body |
| `POST` | `/api/content/ask` | Ask anything — supervisor routes to the right agent |
| `GET` | `/api/content/agents` | List all registered agents |

**Async (BullMQ + Redis — returns immediately)**

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/content/pipeline/async` | Enqueue a pipeline job, get back `executionId` in < 5 ms |
| `GET` | `/api/content/stream/:executionId` | SSE stream of per-node progress events |
| `GET` | `/api/content/status/:executionId` | Poll status: `pending` → `running` → `completed` / `failed` |

**Health**

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Liveness probe |
| `GET` | `/health/agents` | Runtime metrics, circuit breaker, rate limiter status |

---

## Pattern 1 — AgentGraph (deterministic pipeline)

`POST /api/content/pipeline`

The graph executes **four nodes in a fixed sequence**. Each node's output is passed as the next node's input via `inputMapper`. The workflow is compiled once at startup and runs the same way every time — fully predictable, no LLM routing required.

```
Research ──► Write ──► Edit ──► SEO ──► END
```

**Request:**

```json
{
  "topic": "The rise of multi-agent AI systems",
  "targetAudience": "software engineers",
  "tone": "informative"
}
```

**Response:**

```json
{
  "success": true,
  "mode": "graph",
  "topic": "The rise of multi-agent AI systems",
  "executionId": "graph_abc123",
  "duration": 18420,
  "article": "## The Rise of Multi-Agent AI Systems\n\n...",
  "seo": {
    "keywords": "multi-agent AI, LLM orchestration, autonomous agents",
    "metaData": "The Rise of Multi-Agent AI Systems | A Deep Dive",
    "recommendations": "TITLE TAG: The Rise of Multi-Agent AI Systems...\nMETA DESCRIPTION: ..."
  },
  "steps": [
    { "label": "Research Brief", "content": "..." },
    { "label": "First Draft",    "content": "..." },
    { "label": "Edited Article", "content": "..." },
    { "label": "SEO Analysis",   "content": "..." }
  ]
}
```

**cURL:**

```bash
curl -X POST http://localhost:3000/api/content/pipeline \
  -H "Content-Type: application/json" \
  -d '{
    "topic": "The rise of multi-agent AI systems",
    "targetAudience": "software engineers",
    "tone": "informative"
  }'
```

**How the graph is built in code** (`content.service.ts`):

```typescript
const graph = runtime
  .createGraph('content-pipeline')
  .addNode('research', {
    type: 'agent',
    agentName: 'ResearchAgent',
    inputMapper: (state) => `Research for ${targetAudience}: ${state.input}`,
    outputMapper: (result, state) => ({
      output: result.response ?? '',
      data: { ...state.data, research: result.response ?? '' },
    }),
  })
  .addNode('write', {
    type: 'agent',
    agentName: 'WriterAgent',
    inputMapper: (state) => `Write based on:\n${state.data.research}`,
    outputMapper: (result, state) => ({
      output: result.response ?? '',
      data: { ...state.data, draft: result.response ?? '' },
    }),
  })
  .addNode('edit', { type: 'agent', agentName: 'EditorAgent', /* ... */ })
  .addNode('seo',  { type: 'agent', agentName: 'SEOAgent',    /* ... */ })
  .addEdge('research', 'write')
  .addEdge('write',    'edit')
  .addEdge('edit',     'seo')
  .addEdge('seo',      END)
  .setEntryPoint('research')
  .compile();

const result = await graph.execute(topic);
```

> **AgentGraph also supports:**
> - **Conditional routing** — `addConditionalEdge(from, routerFn)` — route to different agents based on content type, user role, or any runtime state
> - **Parallel fan-out** — `addNode('parallel', { type: 'parallel', branches: ['AgentA', 'AgentB'] })` — run multiple agents concurrently and merge results
> - **Streaming** — `graph.stream(input)` — yields a chunk after each node completes

---

## Pattern 2 — SupervisorAgent (LLM-driven routing)

`POST /api/content/supervisor`

The supervisor is an **LLM that decides which worker agents to call and in what order**. Unlike the graph, the workflow is emergent — the supervisor can skip agents, run them multiple times, ask follow-up questions, or handle edge cases that a rigid pipeline cannot.

```
User task
    │
    ▼
SupervisorAgent (LLM)
    │
    ├─► ResearchAgent("multi-agent AI") ──► result back to Supervisor
    │
    ├─► WriterAgent(<research>)          ──► result back to Supervisor
    │
    ├─► EditorAgent(<draft>)             ──► result back to Supervisor
    │
    ├─► SEOAgent(<article>)              ──► result back to Supervisor
    │
    └─► finish: return final article
```

**Request:**

```json
{
  "task": "Write a short blog post about TypeScript 5.5 features for junior developers"
}
```

**Response:**

```json
{
  "success": true,
  "response": "## TypeScript 5.5: What Junior Devs Need to Know\n\n...",
  "rounds": 5,
  "duration": 22100
}
```

**cURL:**

```bash
curl -X POST http://localhost:3000/api/content/supervisor \
  -H "Content-Type: application/json" \
  -d '{"task": "Write a short blog post about TypeScript 5.5 features for junior developers"}'
```

**How the supervisor is created in code** (`content.service.ts`):

```typescript
const supervisor = runtime.createSupervisor({
  name: 'ContentDirector',
  workers: ['ResearchAgent', 'WriterAgent', 'EditorAgent', 'SEOAgent'],
  systemPrompt: `You are a content director...`,
  maxRounds: 8,
  temperature: 0,
});

const result = await supervisor.run(task);
```

The supervisor LLM produces routing decisions in this format at each round:

```json
// Delegate to a worker
{ "action": "delegate", "worker": "WriterAgent", "subtask": "Write a draft based on: ...", "thought": "Research is complete, now write the draft." }

// Or finish when done
{ "action": "finish", "response": "Here is the complete article: ..." }
```

---

## Pattern 3 — @Delegate (agent-as-a-tool)

`POST /api/content/orchestrator`

The `OrchestratorAgent` is a **single agent whose `@Delegate`-decorated methods let it call other agents as tools**. The stub method bodies are replaced at runtime by `AgentRuntime.registerAgentInstance()` — which patches them to call `runtime.execute(targetAgent, input)`.

From the LLM's perspective, the orchestrator has four tools: `ResearchAgent`, `WriterAgent`, `EditorAgent`, and `SEOAgent`. It calls them in whatever order its system prompt and reasoning dictate.

**Request:**

```json
{
  "task": "Write and fully optimise a blog post about React Server Components"
}
```

**Response:**

```json
{
  "success": true,
  "response": "## React Server Components: The Complete Guide\n\n...",
  "duration": 25800
}
```

**cURL:**

```bash
curl -X POST http://localhost:3000/api/content/orchestrator \
  -H "Content-Type: application/json" \
  -d '{"task": "Write and fully optimise a blog post about React Server Components"}'
```

**How `@Delegate` is defined** (`orchestrator.agent.ts`):

```typescript
@Agent({
  name: 'OrchestratorAgent',
  systemPrompt: `You are a content production manager...`,
  maxSteps: 10,
})
export class OrchestratorAgent {

  // The LLM sees this as a tool called "ResearchAgent"
  @Delegate({
    agent: 'ResearchAgent',
    description: 'Research a topic in depth. Returns key facts and statistics.',
    inputField: 'query',
  })
  async research(_query: string): Promise<string> {
    return ''; // stub — replaced by runtime
  }

  @Delegate({ agent: 'WriterAgent',  description: '...', inputField: 'brief'   })
  async write(_brief: string): Promise<string>   { return ''; }

  @Delegate({ agent: 'EditorAgent',  description: '...', inputField: 'draft'   })
  async edit(_draft: string): Promise<string>    { return ''; }

  @Delegate({ agent: 'SEOAgent',     description: '...', inputField: 'article' })
  async optimizeSEO(_article: string): Promise<string> { return ''; }
}
```

**How the patching works** — when you call `runtime.registerAgentInstance('OrchestratorAgent', instance)`, the runtime:
1. Scans the instance for `@Delegate` metadata
2. Replaces each stub method with a real call to `runtime.execute(targetAgent, input)`
3. Registers the patched methods as `@Tool` entries so the LLM can call them

---

## Pattern 4 — Async pipeline (BullMQ + Redis)

`POST /api/content/pipeline/async`

The synchronous pipeline blocks the HTTP connection for 30–120 seconds. The async variant **returns in under 5 ms** and runs the same Research → Write → Edit → SEO chain in background BullMQ workers. Use this in production whenever latency or connection limits matter.

### Step 1 — Fire the job

```bash
curl -X POST http://localhost:3000/api/content/pipeline/async \
  -H "Content-Type: application/json" \
  -d '{"topic": "The rise of multi-agent AI systems", "tone": "informative"}'
```

**Response (< 5 ms):**

```json
{
  "executionId": "graph_550e8400-e29b-41d4-a716-446655440000",
  "statusUrl": "/api/content/status/graph_550e8400...",
  "streamUrl": "/api/content/stream/graph_550e8400..."
}
```

### Step 2 — Subscribe to live progress (SSE)

```bash
curl -N "http://localhost:3000/api/content/stream/graph_550e8400..."
```

Events stream in real time as each agent node completes:

```
data: {"nodeId":"research","status":"started","timestamp":"..."}
data: {"nodeId":"research","status":"completed","timestamp":"..."}
data: {"nodeId":"write","status":"started","timestamp":"..."}
data: {"nodeId":"write","status":"completed","timestamp":"..."}
data: {"nodeId":"edit","status":"started","timestamp":"..."}
data: {"nodeId":"edit","status":"completed","timestamp":"..."}
data: {"nodeId":"seo","status":"started","timestamp":"..."}
data: {"nodeId":"seo","status":"completed","final":true,"timestamp":"..."}
```

`final: true` signals the stream is done. From a browser use `EventSource`:

```javascript
const src = new EventSource('/api/content/stream/graph_abc123');
src.onmessage = (e) => {
  const event = JSON.parse(e.data);
  console.log(`[${event.nodeId}] ${event.status}`);
  if (event.final) { src.close(); fetchResult(); }
};
```

### Step 3 — Poll for the result

```bash
curl "http://localhost:3000/api/content/status/graph_550e8400..."
```

Returns `{ "status": "pending" | "running" | "completed" | "failed", "result"?: {...} }`.  The `result` field contains the same shape as `POST /pipeline` once status is `"completed"`.

### Architecture

Four BullMQ queues chain together. Each worker executes one agent then forwards the enriched state to the next queue:

```
agent:research  ──►  agent:write  ──►  agent:edit  ──►  agent:seo
(concur: 3)          (concur: 5)       (concur: 3)       (concur: 3)
     │                    │                 │                  │
     └────────────────────┴─────────────────┴──────────────────┘
                   Redis Pub/Sub: pipeline:{executionId}
                              │
                    GET /stream/:executionId (SSE)
```

Every `queue.add()` uses `{ attempts: 3, backoff: { type: 'exponential', delay: 1000 } }`. Failed jobs after all retries land in BullMQ's built-in failed set.

---

## Unified endpoint

`POST /api/content/generate` — choose which pattern to use via the `mode` field:

```json
{
  "topic": "GraphQL vs REST API",
  "mode": "graph",
  "targetAudience": "backend developers",
  "tone": "authoritative"
}
```

| `mode` | Pattern used |
|---|---|
| `"graph"` (default) | AgentGraph sequential pipeline |
| `"supervisor"` | SupervisorAgent LLM routing |
| `"orchestrator"` | OrchestratorAgent @Delegate |

---

## Ask anything

`POST /api/content/ask` — routes any open-ended content task through the SupervisorAgent:

```bash
# Edit a paragraph
curl -X POST http://localhost:3000/api/content/ask \
  -H "Content-Type: application/json" \
  -d '{"task": "Improve this paragraph for clarity: AI is changing how we work and things."}'

# SEO analysis only
curl -X POST http://localhost:3000/api/content/ask \
  -H "Content-Type: application/json" \
  -d '{"task": "What are the best SEO keywords for an article about Kubernetes cost optimisation?"}'

# Quick research
curl -X POST http://localhost:3000/api/content/ask \
  -H "Content-Type: application/json" \
  -d '{"task": "Summarise the key features of the Bun JavaScript runtime"}'
```

---

## Project structure

```
src/
├── main.ts                           Bootstrap and startup banner
├── app.module.ts                     Root HazelJS module
│
├── llm/
│   └── openai-llm.provider.ts        LLMProvider adapter (OpenAI → @hazeljs/agent)
│                                     Swap this file to use Anthropic, Gemini, or Ollama
│
├── agents/
│   ├── agents.module.ts              AgentRuntime setup + DI wiring
│   ├── research.agent.ts             @Tool: searchWeb, extractKeyFacts, findStatistics
│   ├── writer.agent.ts               @Tool: createOutline, writeDraft, writeIntroduction
│   ├── editor.agent.ts               @Tool: editAndImprove, reviewStructure, adjustTone
│   ├── seo.agent.ts                  @Tool: extractKeywords, generateMetaData, onPageRecommendations
│   └── orchestrator.agent.ts         @Delegate → ResearchAgent, WriterAgent, EditorAgent, SEOAgent
│
├── content/
│   ├── content.controller.ts         REST endpoints (9 routes, incl. async)
│   ├── content.service.ts            runGraphPipeline / runSupervisor / runOrchestrator
│   │                                 runGraphPipelineAsync / getAsyncStatus
│   ├── content.module.ts
│   └── dto/content.dto.ts            Request / response types incl. AsyncJobResponse
│
├── queue/                            ── BullMQ async pipeline ──────────────────────
│   ├── graph.producer.ts             GraphProducerService — enqueue jobs, read results
│   ├── queue.config.ts               Shared IORedis connection factory + default job opts
│   ├── queue.module.ts               QueueModule + WorkerOrchestratorService (onModuleInit)
│   ├── queue.names.ts                Queue name constants
│   ├── queue.types.ts                PipelineJobData, PipelineResult, PipelineProgressEvent
│   └── workers/
│       ├── research.worker.ts        concur: 3 — runs ResearchAgent, enqueues agent:write
│       ├── write.worker.ts           concur: 5 — runs WriterAgent, enqueues agent:edit
│       ├── edit.worker.ts            concur: 3 — runs EditorAgent, enqueues agent:seo
│       └── seo.worker.ts             concur: 3 — runs SEOAgent, stores result, publishes final
│
├── events/                           ── SSE + Redis Pub/Sub ────────────────────────
│   ├── events.service.ts             publish() / subscribe() — thin Pub/Sub wrapper
│   ├── events.module.ts              EventsModule — exports EventsService
│   └── sse.controller.ts             GET /api/content/stream/:executionId (SSE)
│
└── health/
    └── health.controller.ts          GET /health and GET /health/agents
```

---

## Environment variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `OPENAI_API_KEY` | **Yes** | — | OpenAI API key |
| `AGENT_MODEL` | No | `gpt-4o-mini` | Model for agent planning loops |
| `TOOL_MODEL` | No | `gpt-4o-mini` | Model used inside `@Tool` methods |
| `PORT` | No | `3000` | HTTP server port |
| `REDIS_URL` | No* | `redis://localhost:6379` | Redis connection URL for async pipeline |
| `RESEARCH_CONCURRENCY` | No | `3` | Parallel ResearchAgent worker slots |
| `WRITE_CONCURRENCY` | No | `5` | Parallel WriterAgent worker slots |
| `EDIT_CONCURRENCY` | No | `3` | Parallel EditorAgent worker slots |
| `SEO_CONCURRENCY` | No | `3` | Parallel SEOAgent worker slots |

\* Required only for `POST /pipeline/async`, `GET /stream/:id`, and `GET /status/:id`.

Copy `.env.example` to `.env` and fill in at minimum `OPENAI_API_KEY`.

### Using a local model (Ollama)

Replace the provider in `src/llm/openai-llm.provider.ts`:

```typescript
new OpenAILLMProvider({
  apiKey: 'ollama',                      // any non-empty string
  model: 'llama3.2',
  baseURL: 'http://localhost:11434/v1',  // Ollama OpenAI-compatible endpoint
})
```

---

## How agent tools work

Each agent's `@Tool` methods make a focused LLM call to simulate a real-world operation.  In production you would replace the LLM simulation with actual external APIs:

| Tool | Production replacement |
|---|---|
| `ResearchAgent.searchWeb` | [Exa](https://exa.ai), [Tavily](https://tavily.com), SerpAPI, Bing Search |
| `ResearchAgent.findStatistics` | Statista, World Bank API, custom data warehouse |
| `WriterAgent.writeDraft` | Keep as-is — LLM writing is the intended behaviour |
| `EditorAgent.editAndImprove` | Keep as-is or add grammar APIs (LanguageTool, Grammarly) |
| `SEOAgent.extractKeywords` | Ahrefs API, SEMrush API, Google Keyword Planner |

---

## Adding a new agent

1. Create `src/agents/my-agent.ts` with `@Agent` + `@Tool` decorators
2. Register it in `src/agents/agents.module.ts`
3. Add it to the content pipeline, supervisor workers list, or OrchestratorAgent `@Delegate` methods
4. Add a route in `content.controller.ts` if needed

```typescript
// 1. Define the agent
@Agent({ name: 'TranslatorAgent', description: 'Translates articles into any language' })
export class TranslatorAgent {
  @Tool({ description: 'Translate text to a target language' })
  async translate({ text, targetLanguage }: { text: string; targetLanguage: string }) {
    // ...
  }
}

// 2. Register in agents.module.ts
this.runtime.registerAgent(TranslatorAgent);
this.runtime.registerAgentInstance('TranslatorAgent', new TranslatorAgent());

// 3. Add to the graph
graph.addNode('translate', { type: 'agent', agentName: 'TranslatorAgent' })
     .addEdge('seo', 'translate')
     .addEdge('translate', END)
```

---

## Health and observability

```bash
# Liveness probe
GET /health
# → { "status": "ok", "timestamp": "2026-03-05T12:00:00.000Z" }

# Runtime metrics
GET /health/agents
# → {
#     "health": { "status": "HEALTHY", ... },
#     "agents": ["ResearchAgent", "WriterAgent", "EditorAgent", "SEOAgent", "OrchestratorAgent"],
#     "metrics": {
#       "totalExecutions": 42,
#       "successRate": "97.6%",
#       "averageLatency": "4210ms",
#       "p95Latency": "18900ms"
#     },
#     "circuitBreaker": { "enabled": true, "state": "CLOSED" },
#     "rateLimiter": { "enabled": true, "availableTokens": 28 }
#   }
```

The AgentRuntime has **circuit breaking** (opens after 5 consecutive failures, resets after 30 s) and **rate limiting** (30 requests/minute by default, configurable in `agents.module.ts`).

---

## Comparing all four patterns

```
┌──────────────────┬───────────────────────┬───────────────────────┬──────────────────────┬──────────────────────┐
│                  │ AgentGraph            │ SupervisorAgent       │ @Delegate            │ Async (BullMQ)       │
├──────────────────┼───────────────────────┼───────────────────────┼──────────────────────┼──────────────────────┤
│ Workflow control │ You (code)            │ LLM                   │ LLM (single agent)   │ You (code)           │
│ HTTP response    │ 30–120 s (blocks)     │ 30–120 s (blocks)     │ 30–120 s (blocks)    │ < 5 ms (immediate)   │
│ Durability       │ Lost on restart       │ Lost on restart       │ Lost on restart      │ Persisted in Redis   │
│ Scaling          │ Single process        │ Single process        │ Single process       │ Horizontal (N procs) │
│ Live progress    │ graph.stream()        │ Not yet               │ Not yet              │ SSE real-time        │
│ Predictability   │ High                  │ Low (emergent)        │ Medium               │ High                 │
│ Routing cost     │ Zero extra LLM calls  │ 1 LLM call per round  │ Agent planning loop  │ Zero extra           │
│ Best for         │ Dev / short pipelines │ Open-ended tasks      │ Structured flexible  │ Production jobs      │
└──────────────────┴───────────────────────┴───────────────────────┴──────────────────────┴──────────────────────┘
```

---

## Dependencies

| Package | Role |
|---|---|
| `@hazeljs/agent` | AgentRuntime, AgentGraph, SupervisorAgent, @Agent, @Tool, @Delegate |
| `@hazeljs/ai` | AIEnhancedService — used inside @Tool methods for LLM completions |
| `@hazeljs/core` | HazelApp, HazelModule, @Service, @Controller, @Get, @Post |
| `@hazeljs/config` | ConfigModule — loads .env before any service reads process.env |
| `openai` | OpenAI SDK — used by OpenAILLMProvider and agent @Tool methods |
| `bullmq` | Job queue engine — powers the async pipeline workers |
| `ioredis` | Redis client — used for BullMQ connections and Pub/Sub |

---

## License

Apache-2.0 © HazelJS
