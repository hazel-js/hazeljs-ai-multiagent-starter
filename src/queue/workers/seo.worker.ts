/**
 * SEOWorkerService
 *
 * BullMQ worker that consumes jobs from the `agent:seo` queue.
 * This is the last node in the async pipeline — it:
 *   1. Runs the SEOAgent on the edited article
 *   2. Assembles the final `PipelineResult` object
 *   3. Persists it to Redis (`pipeline:result:{executionId}`)
 *   4. Marks the pipeline status as "completed"
 *   5. Publishes a final SSE event with `final: true` to close open streams
 *
 * Concurrency defaults to 3. Configurable via SEO_CONCURRENCY env var.
 */

import { Service } from '@hazeljs/core';
import { Worker, type Job } from 'bullmq';
import { getBullMQConnectionOptions } from '../queue.config';
import { QUEUE_NAMES } from '../queue.names';
import type { PipelineJobData } from '../queue.types';
import type { AgentRuntimeService } from '../../agents/agents.module';
import type { EventsService } from '../../events/events.service';
import type { GraphProducerService } from '../graph.producer';

@Service()
export class SEOWorkerService {
  private worker: Worker | null = null;

  private agentRuntime!: AgentRuntimeService;
  private eventsService!: EventsService;
  private graphProducer!: GraphProducerService;

  init(
    agentRuntime: AgentRuntimeService,
    eventsService: EventsService,
    graphProducer: GraphProducerService,
  ): void {
    this.agentRuntime = agentRuntime;
    this.eventsService = eventsService;
    this.graphProducer = graphProducer;

    const concurrency = Number(process.env.SEO_CONCURRENCY ?? 3);

    this.worker = new Worker<PipelineJobData>(
      QUEUE_NAMES.SEO,
      (job) => this.process(job),
      {
        ...getBullMQConnectionOptions(),
        concurrency,
      },
    );

    this.worker.on('failed', (job, err) => {
      if (job) {
        console.error(`[SEOWorker] Job ${job.id} failed:`, err.message);
      }
    });
  }

  private async process(job: Job<PipelineJobData>): Promise<void> {
    const { executionId, state, startedAt } = job.data;

    await this.eventsService.publish(executionId, {
      executionId,
      nodeId: 'seo',
      status: 'started',
      timestamp: new Date().toISOString(),
    });

    try {
      const runtime = this.agentRuntime.getRuntime();
      const editedArticle = state.editedDraft ?? state.draft ?? '';
      const input =
        `Perform full SEO optimisation for this article about "${state.topic}":\n\n${editedArticle}`;

      const result = await runtime.execute('SEOAgent', input);
      const seoAnalysis = result.response ?? '';

      // ── Extract SEO metadata from the SEOAgent's response ─────────────────
      const keywords = this.extractSection(seoAnalysis, 'keywords');
      const metaData = this.extractSection(seoAnalysis, 'meta');

      // ── Strip editorial notes from the final article ───────────────────────
      const finalArticle = this.extractRevisedArticle(editedArticle);

      const duration = Date.now() - startedAt;

      await this.graphProducer.setResult(executionId, {
        executionId,
        success: true,
        topic: state.topic,
        finalArticle,
        seo: {
          keywords,
          metaData,
          recommendations: seoAnalysis,
        },
        steps: [
          { label: 'Research Brief', content: state.research ?? '' },
          { label: 'First Draft', content: state.draft ?? '' },
          { label: 'Edited Article', content: editedArticle },
          { label: 'SEO Analysis', content: seoAnalysis },
        ],
        duration,
      });

      await this.graphProducer.setStatus(executionId, 'completed');

      await this.eventsService.publish(executionId, {
        executionId,
        nodeId: 'seo',
        status: 'completed',
        final: true,
        timestamp: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);

      await this.eventsService.publish(executionId, {
        executionId,
        nodeId: 'seo',
        status: 'failed',
        error: message,
        final: true,
        timestamp: new Date().toISOString(),
      });

      await this.graphProducer.setStatus(executionId, 'failed');
      await this.graphProducer.setError(executionId, message);

      throw err;
    }
  }

  // ── Private helpers (mirror ContentService) ────────────────────────────────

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
    const match = text.match(/(?:title tag|meta description)[:\s]+(.+?)(?:\n|$)/i);
    return match?.[1]?.trim() ?? '';
  }

  async onDestroy(): Promise<void> {
    await this.worker?.close();
  }
}
