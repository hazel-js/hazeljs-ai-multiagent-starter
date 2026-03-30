/**
 * ResearchWorkerService
 *
 * BullMQ worker that consumes jobs from the `agent:research` queue.
 * It executes the ResearchAgent, merges the result into the shared pipeline
 * state, forwards the enriched state to the `agent:write` queue, and
 * publishes a progress event so SSE clients can react in real time.
 *
 * Concurrency defaults to 3 — configurable via RESEARCH_CONCURRENCY env var.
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
export class ResearchWorkerService {
  private worker: Worker | null = null;
  private writeQueue: Queue<PipelineJobData> | null = null;

  private agentRuntime!: AgentRuntimeService;
  private eventsService!: EventsService;
  private graphProducer!: GraphProducerService;

  /** Called by QueueModule after DI resolves all dependencies. */
  init(
    agentRuntime: AgentRuntimeService,
    eventsService: EventsService,
    graphProducer: GraphProducerService,
  ): void {
    this.agentRuntime = agentRuntime;
    this.eventsService = eventsService;
    this.graphProducer = graphProducer;

    this.writeQueue = new Queue<PipelineJobData>(QUEUE_NAMES.WRITE, getBullMQConnectionOptions());

    const concurrency = Number(process.env.RESEARCH_CONCURRENCY ?? 3);

    this.worker = new Worker<PipelineJobData>(
      QUEUE_NAMES.RESEARCH,
      (job) => this.process(job),
      {
        ...getBullMQConnectionOptions(),
        concurrency,
      },
    );

    this.worker.on('failed', (job, err) => {
      if (job) {
        console.error(`[ResearchWorker] Job ${job.id} failed:`, err.message);
      }
    });
  }

  private async process(job: Job<PipelineJobData>): Promise<void> {
    const { executionId, dto, state, startedAt } = job.data;

    await this.graphProducer.setStatus(executionId, 'running');
    await this.eventsService.publish(executionId, {
      executionId,
      nodeId: 'research',
      status: 'started',
      timestamp: new Date().toISOString(),
    });

    try {
      const runtime = this.agentRuntime.getRuntime();
      const input =
        `Research this topic thoroughly for a ${state.targetAudience} audience: ${state.topic}`;

      const result = await runtime.execute('ResearchAgent', input);
      const research = result.response ?? '';

      const nextState: PipelineJobData = {
        ...job.data,
        state: { ...state, research },
      };

      await this.eventsService.publish(executionId, {
        executionId,
        nodeId: 'research',
        status: 'completed',
        timestamp: new Date().toISOString(),
      });

      await this.writeQueue!.add(`pipeline:${executionId}:write`, nextState, {
        ...DEFAULT_JOB_OPTIONS,
        jobId: `write:${executionId}`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);

      await this.eventsService.publish(executionId, {
        executionId,
        nodeId: 'research',
        status: 'failed',
        error: message,
        final: true,
        timestamp: new Date().toISOString(),
      });

      await this.graphProducer.setStatus(executionId, 'failed');
      await this.graphProducer.setError(executionId, message);

      throw err; // let BullMQ handle retries
    }
  }

  async onDestroy(): Promise<void> {
    await this.worker?.close();
    await this.writeQueue?.close();
  }
}
