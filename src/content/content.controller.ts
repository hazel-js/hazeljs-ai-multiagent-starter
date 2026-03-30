/**
 * ContentController
 *
 * REST API that exposes three multi-agent orchestration patterns:
 *
 *  POST /api/content/pipeline      — Sequential AgentGraph
 *  POST /api/content/supervisor    — LLM-routed SupervisorAgent
 *  POST /api/content/orchestrator  — @Delegate-based OrchestratorAgent
 *  POST /api/content/generate      — Unified endpoint (choose mode via body)
 *  POST /api/content/ask           — Ask the supervisor any content question
 *  GET  /api/content/agents        — List all registered agents
 *
 * All endpoints accept JSON and return JSON.
 *
 * Example (cURL):
 *   curl -X POST http://localhost:3000/api/content/pipeline \
 *     -H "Content-Type: application/json" \
 *     -d '{"topic": "The rise of multi-agent AI systems"}'
 */

import { Controller, Get, Post, Body, Param } from '@hazeljs/core';
import { ContentService } from './content.service';
import {
  GenerateContentDto,
  GenerateContentResponse,
  AskDto,
  AskResponse,
  AgentInfoResponse,
  AsyncJobResponse,
  AsyncStatusResponse,
} from './dto/content.dto';

@Controller({ path: '/api/content' })
export class ContentController {
  constructor(private readonly contentService: ContentService) {}

  // ---------------------------------------------------------------------------
  // Pattern 1 — AgentGraph pipeline
  // ---------------------------------------------------------------------------

  /**
   * POST /api/content/pipeline
   *
   * Runs the deterministic four-node AgentGraph:
   *   ResearchAgent → WriterAgent → EditorAgent → SEOAgent
   *
   * Best for: when you always want all four agents to run in sequence.
   *
   * Body:
   *   { "topic": "string", "targetAudience"?: "string", "tone"?: "string" }
   */
  @Post('/pipeline')
  async runPipeline(@Body() dto: GenerateContentDto): Promise<GenerateContentResponse> {
    if (!dto.topic?.trim()) {
      throw new Error('topic is required');
    }
    return this.contentService.runGraphPipeline(dto);
  }

  // ---------------------------------------------------------------------------
  // Pattern 2 — SupervisorAgent
  // ---------------------------------------------------------------------------

  /**
   * POST /api/content/supervisor
   *
   * Routes the task to an LLM-driven SupervisorAgent.
   * The supervisor decides which worker agents to call and in what order.
   *
   * Best for: open-ended tasks where the ideal workflow is unclear upfront.
   *
   * Body:
   *   { "task": "string" }
   */
  @Post('/supervisor')
  async runSupervisor(@Body() dto: AskDto): Promise<AskResponse> {
    if (!dto.task?.trim()) {
      throw new Error('task is required');
    }
    return this.contentService.runSupervisor(dto.task);
  }

  // ---------------------------------------------------------------------------
  // Pattern 3 — OrchestratorAgent (@Delegate)
  // ---------------------------------------------------------------------------

  /**
   * POST /api/content/orchestrator
   *
   * Runs the OrchestratorAgent, which uses @Delegate methods to call
   * specialist agents as tools from within its own planning loop.
   *
   * Best for: structured workflows where you want a single agent to own
   * the end-to-end process and decide when to invoke sub-agents.
   *
   * Body:
   *   { "task": "string" }
   */
  @Post('/orchestrator')
  async runOrchestrator(@Body() dto: AskDto): Promise<AskResponse> {
    if (!dto.task?.trim()) {
      throw new Error('task is required');
    }
    return this.contentService.runOrchestrator(dto.task);
  }

  // ---------------------------------------------------------------------------
  // Unified endpoint
  // ---------------------------------------------------------------------------

  /**
   * POST /api/content/generate
   *
   * Unified endpoint — choose which orchestration pattern to use via `mode`.
   *
   * Body:
   *   {
   *     "topic": "string",
   *     "mode": "graph" | "supervisor" | "orchestrator",  // default: "graph"
   *     "targetAudience"?: "string",
   *     "tone"?: "informative" | "conversational" | "persuasive" | "authoritative"
   *   }
   */
  @Post('/generate')
  async generate(
    @Body() dto: GenerateContentDto
  ): Promise<GenerateContentResponse | AskResponse> {
    if (!dto.topic?.trim()) {
      throw new Error('topic is required');
    }

    switch (dto.mode ?? 'graph') {
      case 'supervisor':
        return this.contentService.runSupervisor(
          `Write a ${dto.tone ?? 'informative'} article about "${dto.topic}" ` +
            `for ${dto.targetAudience ?? 'general readers'}.`
        );

      case 'orchestrator':
        return this.contentService.runOrchestrator(
          `Write a ${dto.tone ?? 'informative'} article about "${dto.topic}" ` +
            `for ${dto.targetAudience ?? 'general readers'}.`
        );

      case 'graph':
      default:
        return this.contentService.runGraphPipeline(dto);
    }
  }

  // ---------------------------------------------------------------------------
  // Ask anything
  // ---------------------------------------------------------------------------

  /**
   * POST /api/content/ask
   *
   * Ask the SupervisorAgent any content-related question or task.
   * The supervisor will route to the best worker(s) as needed.
   *
   * Body:
   *   { "task": "string" }
   *
   * Examples:
   *   { "task": "Edit this paragraph for clarity: ..." }
   *   { "task": "What are the top SEO keywords for 'TypeScript 5.5'?" }
   *   { "task": "Summarise the main points about React Server Components" }
   */
  @Post('/ask')
  async ask(@Body() dto: AskDto): Promise<AskResponse> {
    if (!dto.task?.trim()) {
      throw new Error('task is required');
    }
    return this.contentService.runSupervisor(dto.task);
  }

  // ---------------------------------------------------------------------------
  // Async pipeline (BullMQ + Redis)
  // ---------------------------------------------------------------------------

  /**
   * POST /api/content/pipeline/async
   *
   * Fire-and-forget variant of the AgentGraph pipeline.
   * Returns immediately with an `executionId` and tracking URLs.
   * The Research → Write → Edit → SEO chain runs asynchronously via BullMQ.
   *
   * Next steps for the client:
   *  1. Subscribe to `streamUrl` (SSE) for live progress events
   *  2. Poll `statusUrl` for the final result once the stream ends
   *
   * Body: same as POST /api/content/pipeline
   *
   * Example response:
   *   {
   *     "executionId": "graph_abc123",
   *     "statusUrl": "/api/content/status/graph_abc123",
   *     "streamUrl": "/api/content/stream/graph_abc123"
   *   }
   */
  @Post('/pipeline/async')
  async runPipelineAsync(@Body() dto: GenerateContentDto): Promise<AsyncJobResponse> {
    if (!dto.topic?.trim()) {
      throw new Error('topic is required');
    }
    return this.contentService.runGraphPipelineAsync(dto);
  }

  /**
   * GET /api/content/status/:executionId
   *
   * Poll the status and (once complete) the full result of an async pipeline job.
   *
   * Response shape:
   *   { "status": "pending" | "running" | "completed" | "failed", "result"?: {...}, "error"?: "..." }
   *
   * Example (cURL):
   *   curl http://localhost:3000/api/content/status/graph_abc123
   */
  @Get('/status/:executionId')
  async getAsyncStatus(@Param('executionId') executionId: string): Promise<AsyncStatusResponse> {
    if (!executionId?.trim()) {
      throw new Error('executionId is required');
    }
    return this.contentService.getAsyncStatus(executionId);
  }

  // ---------------------------------------------------------------------------
  // Agent info
  // ---------------------------------------------------------------------------

  /**
   * GET /api/content/agents
   *
   * Returns a list of all registered agents and their descriptions.
   */
  @Get('/agents')
  listAgents(): AgentInfoResponse {
    const names = this.contentService.getAgentNames();
    return {
      agents: names.map((name) => ({ name })),
    };
  }
}
