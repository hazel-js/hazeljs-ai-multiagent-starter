/**
 * ContentService
 *
 * Business logic for all three multi-agent orchestration patterns:
 *
 *  1. runGraphPipeline()   — Sequential AgentGraph
 *                            Research → Write → Edit → SEO (in order, every time)
 *
 *  2. runSupervisor()      — LLM-driven SupervisorAgent
 *                            The supervisor LLM decides which agents to call and
 *                            in what order based on the task.
 *
 *  3. runOrchestrator()    — Single @Delegate-based OrchestratorAgent
 *                            The orchestrator's planning LLM calls specialist
 *                            agents as tools via @Delegate-patched methods.
 */

import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { Service } from '@hazeljs/core';
import { END } from '@hazeljs/agent';
import { AgentRuntimeService } from '../agents/agents.module';
import { GraphProducerService } from '../queue/graph.producer';
import {
  GenerateContentDto,
  GenerateContentResponse,
  AskResponse,
  ArticleSection,
  AsyncJobResponse,
  AsyncStatusResponse,
} from './dto/content.dto';

@Service()
export class ContentService {
  constructor(
    private readonly agentRuntime: AgentRuntimeService,
    private readonly graphProducer: GraphProducerService,
  ) {}

  // ---------------------------------------------------------------------------
  // Pattern 1 — AgentGraph (deterministic sequential pipeline)
  // ---------------------------------------------------------------------------

  /**
   * Run the full content pipeline as a compiled AgentGraph.
   *
   * Node order is fixed: Research → Write → Edit → SEO
   * Each node's output becomes the next node's input via `inputMapper`.
   *
   * This is the most predictable pattern — use it when you always want
   * all four agents to run in the same sequence.
   */
  async runGraphPipeline(dto: GenerateContentDto): Promise<GenerateContentResponse> {
    const runtime = this.agentRuntime.getRuntime();
    const { topic, targetAudience = 'general readers', tone = 'informative' } = dto;

    const graph = runtime
      .createGraph('content-pipeline')

      // ── Node 1: Research ──────────────────────────────────────────────────
      .addNode('research', {
        type: 'agent',
        agentName: 'ResearchAgent',
        // The researcher receives the original topic as its task
        inputMapper: (state) =>
          `Research this topic thoroughly for a ${targetAudience} audience: ${state.input}`,
        // Store research output in state.data for downstream nodes
        outputMapper: (result, state) => ({
          output: result.response ?? '',
          data: { ...state.data, research: result.response ?? '' },
          messages: [
            ...state.messages,
            { role: 'assistant' as const, content: result.response ?? '', nodeId: 'research' },
          ],
        }),
      })

      // ── Node 2: Write ─────────────────────────────────────────────────────
      .addNode('write', {
        type: 'agent',
        agentName: 'WriterAgent',
        // The writer receives the research brief
        inputMapper: (state) =>
          `Write a ${tone} article for ${targetAudience} based on this research:\n\n${state.data.research}`,
        outputMapper: (result, state) => ({
          output: result.response ?? '',
          data: { ...state.data, draft: result.response ?? '' },
          messages: [
            ...state.messages,
            { role: 'assistant' as const, content: result.response ?? '', nodeId: 'write' },
          ],
        }),
      })

      // ── Node 3: Edit ──────────────────────────────────────────────────────
      .addNode('edit', {
        type: 'agent',
        agentName: 'EditorAgent',
        inputMapper: (state) =>
          `Edit and improve this ${tone} article for ${targetAudience}:\n\n${state.data.draft}`,
        outputMapper: (result, state) => ({
          output: result.response ?? '',
          data: { ...state.data, editedArticle: result.response ?? '' },
          messages: [
            ...state.messages,
            { role: 'assistant' as const, content: result.response ?? '', nodeId: 'edit' },
          ],
        }),
      })

      // ── Node 4: SEO ───────────────────────────────────────────────────────
      .addNode('seo', {
        type: 'agent',
        agentName: 'SEOAgent',
        inputMapper: (state) =>
          `Perform full SEO optimisation for this article about "${topic}":\n\n${state.data.editedArticle}`,
        outputMapper: (result, state) => ({
          output: state.data.editedArticle as string,   // final article unchanged
          data: { ...state.data, seoAnalysis: result.response ?? '' },
          messages: [
            ...state.messages,
            { role: 'assistant' as const, content: result.response ?? '', nodeId: 'seo' },
          ],
        }),
      })

      // ── Edges ─────────────────────────────────────────────────────────────
      .addEdge('research', 'write')
      .addEdge('write', 'edit')
      .addEdge('edit', 'seo')
      .addEdge('seo', END)
      .setEntryPoint('research')
      .compile();

    const result = await graph.execute(topic, {
      initialData: { topic, targetAudience, tone },
    });

    return this.buildGraphResponse(result, topic, 'graph');
  }

  // ---------------------------------------------------------------------------
  // Pattern 2 — SupervisorAgent (LLM-driven routing)
  // ---------------------------------------------------------------------------

  /**
   * Run a task through the SupervisorAgent.
   *
   * The supervisor LLM decides which worker agents to invoke and in what
   * order.  Unlike the graph pipeline, the workflow is emergent — the LLM
   * can skip agents, run them multiple times, or combine them creatively.
   *
   * Use this pattern when the task is ambiguous or when you want the AI to
   * decide the best approach.
   */
  async runSupervisor(task: string): Promise<AskResponse> {
    const runtime = this.agentRuntime.getRuntime();
    const startTime = Date.now();

    const supervisor = runtime.createSupervisor({
      name: 'ContentDirector',
      workers: ['ResearchAgent', 'WriterAgent', 'EditorAgent', 'SEOAgent'],
      systemPrompt: `You are a content director managing a team of specialist AI agents.
Your goal is to produce high-quality, SEO-optimised content.

Available workers:
  • ResearchAgent  — researches topics, gathers facts and statistics
  • WriterAgent    — writes article drafts from research briefs
  • EditorAgent    — improves drafts for clarity, flow, and engagement
  • SEOAgent       — generates keywords, meta descriptions, and optimisation tips

Workflow:
1. Always start with ResearchAgent unless the task is editing/SEO only
2. Pass research findings to WriterAgent
3. Pass drafts to EditorAgent
4. Run SEOAgent on the final edited article
5. When all steps are complete, respond with the full article + SEO metadata

Be concise in your reasoning. Delegate one step at a time.`,
      maxRounds: 8,
      temperature: 0,
    });

    const result = await supervisor.run(task);

    return {
      success: result.success,
      response: result.response,
      rounds: result.rounds.length,
      duration: result.totalDuration,
      error: result.error?.message,
    };
  }

  // ---------------------------------------------------------------------------
  // Pattern 3 — OrchestratorAgent with @Delegate
  // ---------------------------------------------------------------------------

  /**
   * Run a task through the OrchestratorAgent.
   *
   * The orchestrator is a single agent whose @Delegate methods let it call
   * other agents as tools.  The planning LLM decides which specialist to
   * call at each step, but execution always flows through one agent's loop.
   *
   * This is more tightly controlled than the supervisor — the orchestrator
   * has its own system prompt that guides the workflow.
   */
  async runOrchestrator(task: string): Promise<AskResponse> {
    const runtime = this.agentRuntime.getRuntime();
    const startTime = Date.now();

    const result = await runtime.execute('OrchestratorAgent', task);

    return {
      success: result.state.toString() === 'completed',
      response: result.response ?? '',
      duration: result.duration,
      error: result.error?.message,
    };
  }

  // ---------------------------------------------------------------------------
  // Async pipeline (BullMQ + Redis)
  // ---------------------------------------------------------------------------

  /**
   * Enqueue a pipeline job and return immediately with tracking URLs.
   *
   * This is the fire-and-forget variant of `runGraphPipeline()`.  The actual
   * Research → Write → Edit → SEO chain runs asynchronously in BullMQ workers.
   * Clients can:
   *  - Poll `GET /api/content/status/:executionId` for completion
   *  - Subscribe to `GET /api/content/stream/:executionId` for live SSE progress
   */
  async runGraphPipelineAsync(dto: GenerateContentDto): Promise<AsyncJobResponse> {
    const executionId = `graph_${randomUUID()}`;
    return this.graphProducer.enqueue(dto, executionId);
  }

  /**
   * Return the current status (and final result when done) for an async job.
   */
  async getAsyncStatus(executionId: string): Promise<AsyncStatusResponse> {
    return this.graphProducer.getStatus(executionId);
  }

  // ---------------------------------------------------------------------------
  // Agent info
  // ---------------------------------------------------------------------------

  getAgentNames(): string[] {
    return this.agentRuntime.getRuntime().getAgents();
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private buildGraphResponse(
    result: Awaited<ReturnType<ReturnType<typeof Object.create>['execute']>>,
    topic: string,
    mode: string
  ): GenerateContentResponse {
    const data = result.state?.data ?? {};
    const steps: ArticleSection[] = [];

    // Collect node outputs in pipeline order
    const nodeOrder = ['research', 'write', 'edit', 'seo'];
    const nodeLabels: Record<string, string> = {
      research: 'Research Brief',
      write: 'First Draft',
      edit: 'Edited Article',
      seo: 'SEO Analysis',
    };

    for (const nodeId of nodeOrder) {
      const nodeResult = result.nodeExecutions?.[nodeId];
      if (nodeResult?.response) {
        steps.push({ label: nodeLabels[nodeId] ?? nodeId, content: nodeResult.response });
      }
    }

    // The final article is the edited version (before SEO)
    const article = (data.editedArticle as string) || (data.draft as string) || result.response || '';

    return {
      success: result.success,
      mode,
      topic,
      executionId: result.executionId,
      duration: result.duration,
      article: this.extractRevisedArticle(article),
      seo: {
        keywords: this.extractSection(data.seoAnalysis as string, 'keywords'),
        metaData: this.extractSection(data.seoAnalysis as string, 'meta'),
        recommendations: data.seoAnalysis as string,
      },
      steps,
      error: result.error?.message,
    };
  }

  /**
   * The EditorAgent prefixes its output with editorial notes.
   * Extract just the "## Revised Article" section if present.
   */
  private extractRevisedArticle(text: string): string {
    const marker = '## Revised Article';
    const idx = text.indexOf(marker);
    return idx !== -1 ? text.slice(idx + marker.length).trim() : text;
  }

  private extractSection(text: string, type: 'keywords' | 'meta'): string {
    if (!text) return '';
    if (type === 'keywords') {
      const match = text.match(/(?:primary keyword|keywords?)[:\s]+(.+?)(?:\n|$)/i);
      return match?.[1]?.trim() ?? '';
    }
    if (type === 'meta') {
      const match = text.match(/(?:title tag|meta description)[:\s]+(.+?)(?:\n|$)/i);
      return match?.[1]?.trim() ?? '';
    }
    return '';
  }
}
