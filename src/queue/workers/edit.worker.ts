/**
 * EditWorkerService
 *
 * BullMQ worker that consumes jobs from the `agent:edit` queue.
 * Receives the written draft, runs the EditorAgent for quality improvements,
 * and forwards the edited article to the `agent:seo` queue.
 *
 * Concurrency defaults to 3. Configurable via EDIT_CONCURRENCY env var.
 */

import { Service } from '@hazeljs/core';
import { Worker, Queue, type Job } from 'bullmq';
import { getBullMQConnectionOptions, DEFAULT_JOB_OPTIONS } from '../queue.config';
import { QUEUE_NAMES } from '../queue.names';
import type { PipelineJobData } from '../queue.types';
import type { AgentRuntimeService } from '../../agents/agents.module';
import type { EventsService } from '../../events/events.service';
import type { GraphProducerService } from '../graph.producer';

@Service()
export class EditWorkerService {
  private worker: Worker | null = null;
  private seoQueue: Queue<PipelineJobData> | null = null;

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

    this.seoQueue = new Queue<PipelineJobData>(QUEUE_NAMES.SEO, getBullMQConnectionOptions());

    const concurrency = Number(process.env.EDIT_CONCURRENCY ?? 3);

    this.worker = new Worker<PipelineJobData>(
      QUEUE_NAMES.EDIT,
      (job) => this.process(job),
      {
        ...getBullMQConnectionOptions(),
        concurrency,
      },
    );

    this.worker.on('failed', (job, err) => {
      if (job) {
        console.error(`[EditWorker] Job ${job.id} failed:`, err.message);
      }
    });
  }

  private async process(job: Job<PipelineJobData>): Promise<void> {
    const { executionId, state } = job.data;

    await this.eventsService.publish(executionId, {
      executionId,
      nodeId: 'edit',
      status: 'started',
      timestamp: new Date().toISOString(),
    });

    try {
      const runtime = this.agentRuntime.getRuntime();
      const input =
        `Edit and improve this ${state.tone} article for ${state.targetAudience}:\n\n${state.draft ?? ''}`;

      const result = await runtime.execute('EditorAgent', input);
      const editedDraft = result.response ?? '';

      const nextState: PipelineJobData = {
        ...job.data,
        state: { ...state, editedDraft },
      };

      await this.eventsService.publish(executionId, {
        executionId,
        nodeId: 'edit',
        status: 'completed',
        timestamp: new Date().toISOString(),
      });

      await this.seoQueue!.add(`pipeline:${executionId}:seo`, nextState, {
        ...DEFAULT_JOB_OPTIONS,
        jobId: `seo:${executionId}`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);

      await this.eventsService.publish(executionId, {
        executionId,
        nodeId: 'edit',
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

  async onDestroy(): Promise<void> {
    await this.worker?.close();
    await this.seoQueue?.close();
  }
}
