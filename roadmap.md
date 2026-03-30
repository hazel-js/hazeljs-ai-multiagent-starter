@hazeljs/ai — What to Add
1. Structured Output / JSON Schema Enforcement
OpenAI's response_format: { type: "json_schema" } and Anthropic's tool-forcing are the current gold standard. The package has functionCall in types but no actual schema-enforcement pipeline. Add a structured<T>(schema: ZodSchema | JSONSchema, request) method on AIEnhancedService that enforces typed, validated output. This is probably the single most-requested feature in any AI SDK right now.
2. Model Routing & Cost Optimizer
Route requests to the cheapest/fastest model based on task complexity. For example: simple classification → Gemini Flash, complex reasoning → Claude. A SmartRouter that scores task complexity from the prompt and selects the optimal provider+model automatically. Competitors don't have this built-in — it's a huge differentiator.
3. Multi-Modal Support (Vision + Audio)
OpenAI Vision, Gemini Vision, and Whisper transcription exist in provider SDKs. Add analyzeImage(imageUrl | Buffer, prompt) and transcribe(audio) to the IAIProvider interface. The speech() method is already on OpenAIProvider but not exposed on the service level.
4. Provider Fallback Chains
AIModule.register({  fallbackChain: ['openai', 'anthropic', 'gemini']})
If OpenAI fails or rate-limits, automatically retry on Anthropic. No competitor does this elegantly at the module level.
5. Prompt Caching (Anthropic + Gemini)
Anthropic's cache_control: { type: "ephemeral" } and Gemini's context caching can cut costs by 90% for repeated system prompts. This needs a cacheable flag on messages and special handling per-provider.
6. Prompt Template Engine
A proper template system with variables, partials, and versioning. Beyond the current simple {{variable}} substitution — think typed templates with defaults, conditionals, and a PromptRegistry that can load from files or a database.
7. VectorService is a stub — wire it to @hazeljs/rag
The VectorService in @hazeljs/ai is commented-out mock code. It should delegate to @hazeljs/rag's vector stores rather than being a dead-end.
@hazeljs/agent — What to Add
1. Multi-Agent Orchestration (Biggest Gap)
This is the biggest competitive gap. LangGraph, CrewAI, AutoGen all have this. You need:
Agent-as-a-Tool: Register one agent as a @Tool on another agent
Supervisor agent: An orchestrator that delegates tasks to specialized sub-agents
Parallel agent execution: Fan-out tasks to multiple agents, collect and merge results
AgentGraph: DAG-based workflow where nodes are agents, edges define information flow
2. Planning Strategies (ReAct / ToT / CoT)
The executor currently runs a generic thinking → tool → thinking loop. Making the planning strategy pluggable — ReActPlanner, TreeOfThoughtPlanner, ChainOfThoughtPlanner — and injectable into AgentRuntime would be a major differentiator. Most frameworks hard-code ReAct.
3. OpenTelemetry Tracing
The MetricsCollector is in-process only. Full OTEL traces with spans for each step, tool call, LLM call, and memory retrieval would make this enterprise-ready. Include a @Traced decorator that auto-instruments agent methods.
4. Agent Evaluation Framework
An AgentEvaluator that runs an agent against a test dataset and scores it on: task completion rate, tool accuracy, step efficiency, and cost. No competitor has this cleanly integrated into the runtime itself.
5. Scheduled / Event-Driven Agents
@Agent({ trigger: { cron: '0 9 * * *' } })class DailyReportAgent { ... }
Agents that wake up on a schedule, on webhooks, or on queue messages. This bridges the gap between one-shot agents and long-running background workers.
6. Agent Checkpointing & Replay
The Redis and Database state managers persist state, but there's no way to replay or rewind an agent's execution history. Add checkpoint(executionId) and replayFrom(executionId, stepIndex) for debugging and recovery.
7. Sub-Agent Spawning at Runtime
@Tool()async delegateResearch(topic: string) {  const subAgent = await this.runtime.spawn('ResearchAgent', { input: topic });  return subAgent.result;}
Dynamic creation of specialized agents from within a tool. AutoGen's ConversableAgent does this, and it enables very powerful workflows.
8. Typed Tool Schemas with Zod
The @Tool decorator's parameters config is a plain object array. Replace with Zod schema validation so tool inputs are type-safe, auto-validated, and generate JSON schemas automatically for the LLM.
@hazeljs/rag — What to Add
1. Document Loaders (Huge Practical Gap)
There are zero document loaders. Every real RAG app needs to load from:
PDF (pdf-parse or pdfjs-dist)
Word/DOCX (mammoth)
HTML/Markdown/CSV
Web scraping (Cheerio/Playwright)
YouTube transcripts
GitHub repos
A DocumentLoader base class with a @Loader decorator would be a killer feature.
2. Reranking (Stub Exists, Needs Implementation)
RAGService has a rerank stub marked TODO. Implement cross-encoder reranking via:
Cohere Rerank API (already a dependency)
A CrossEncoderReranker using a local model via @xenova/transformers
Reranking typically improves retrieval quality by 15–30% and is a standard feature in every competing RAG framework.
3. GraphRAG / Knowledge Graph Integration
Microsoft's GraphRAG is trending massively. Add a GraphStore abstraction (backed by Neo4j or an in-memory graph) that extracts entities and relationships from documents, then traverses the graph during retrieval. This enables multi-hop reasoning that vector search alone cannot do.
4. RAG Evaluation (RAGAS-style Metrics)
const metrics = await ragPipeline.evaluate(testSet, {  metrics: ['faithfulness', 'answerRelevancy', 'contextRecall', 'contextPrecision']});
No other NestJS-style RAG library has this. It would require an LLM-as-judge pattern internally.
5. More Embedding Providers
MistralEmbeddings — Mistral's mistral-embed model
VoyageEmbeddings — Voyage AI (best-in-class for code/legal/medical)
LocalEmbeddings — @xenova/transformers for offline/edge use (BGE, E5 models)
OllamaEmbeddings — already have Ollama in @hazeljs/ai, easy win
6. Parent-Child / Hierarchical Chunking
Store small chunks for retrieval precision but return the parent chunk (larger context) to the LLM. This is a well-known pattern that dramatically improves RAG quality with minimal effort:
new RecursiveTextSplitter({   childChunkSize: 200,   parentChunkSize: 1500 })
7. Streaming RAG
RAGPipeline.query() returns Promise<RAGResponse> — blocking until the LLM finishes. Add streamQuery(query) that returns an AsyncGenerator so the first tokens arrive while retrieval is still resolving.
8. Multi-Tenancy / Namespace Isolation
Enterprise RAG needs strict tenant isolation. Add a namespace or tenantId to all vector store operations so multiple tenants can share one Pinecone/Qdrant index without data leakage.
9. @Embeddable on Class Properties
The @Embeddable decorator exists but its full implementation isn't clear. Make it auto-index when a service method saves an entity:
@Embeddable({ fields: ['title', 'body'] })class Article { title: string; body: string; }
Essentially, ORM-style auto-indexing into the vector store on save.
Cross-Package — Things That Tie It All Together
1. @hazeljs/guardrails Package (Referenced but Missing)
@hazeljs/agent already references IGuardrailsService with an injection token. Build out the actual package with:
Prompt injection detection
PII detection and redaction
Toxicity/safety filters
Output grounding checks (hallucination detection)
2. @hazeljs/observability Package
Single package that wraps OpenTelemetry and provides a unified dashboard-ready trace format across @hazeljs/ai, @hazeljs/agent, and @hazeljs/rag. Export to Langfuse, LangSmith, or any OTEL backend.
3. Prompt Versioning & A/B Testing
A PromptRegistry that stores prompt versions, supports rollout percentages, and tracks which prompt version produced which output. Competitors (LangSmith, PromptLayer) offer this as external tools — having it built into the framework is unique.
4. HuggingFaceProvider (Listed in Types, Not Implemented)
AIProvider type includes 'huggingface' but there's no HuggingFaceProvider. HuggingFace Inference API covers thousands of models and is the go-to for open-source.
Priority Order (Biggest Impact First)
Priority	Feature	Package	Why
1	Multi-agent orchestration + AgentGraph	agent	Biggest competitive gap vs LangGraph/CrewAI
2	Document loaders	rag	Every real app needs this immediately
3	Structured output enforcement	ai	Most-requested AI SDK feature
4	Reranking (implement the existing stub)	rag	High quality improvement, low effort
5	Model routing / cost optimizer	ai	Unique differentiator
6	GraphRAG	rag	Trending, no competitor has it built-in
7	RAG evaluation metrics	rag	Enterprise sales requirement
8	OpenTelemetry tracing	agent	Enterprise adoption blocker
9	Provider fallback chains	ai	Production reliability
10	@hazeljs/guardrails	new pkg	Safety is becoming a compliance requirement
The multi-agent orchestration with a graph-based workflow is the single feature that would most dramatically separate HazelJS from every NestJS-adjacent AI library out there right now. LangGraph is popular but Python-first; a TypeScript-native, DI-friendly graph runtime for agents built on top of the existing @Agent / @Tool decorator system would be the strongest possible differentiator.