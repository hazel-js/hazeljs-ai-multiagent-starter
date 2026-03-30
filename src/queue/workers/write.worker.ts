/**
 * WriteWorkerService
 *
 * BullMQ worker that consumes jobs from the `agent:write` queue.
 * Receives the research output from the previous node, runs the WriterAgent,
 * and forwards the draft to the `agent:edit` queue.
 *
 * Concurrency defaults to 5 (WriterAgent is the typical bottleneck — most tokens).
 * Configurable via WRITE_CONCURRENCY env var.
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
export class WriteWorkerService {
  private worker: Worker | null = null;
  private editQueue: Queue<PipelineJobData> | null = null;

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

    this.editQueue = new Queue<PipelineJobData>(QUEUE_NAMES.EDIT, getBullMQConnectionOptions());

    const concurrency = Number(process.env.WRITE_CONCURRENCY ?? 5);

    this.worker = new Worker<PipelineJobData>(
      QUEUE_NAMES.WRITE,
      (job) => this.process(job),
      {
        ...getBullMQConnectionOptions(),
        concurrency,
      },
    );

    this.worker.on('failed', (job, err) => {
      if (job) {
        console.error(`[WriteWorker] Job ${job.id} failed:`, err.message);
      }
    });
  }

  private async process(job: Job<PipelineJobData>): Promise<void> {
    const { executionId, state } = job.data;

    await this.eventsService.publish(executionId, {
      executionId,
      nodeId: 'write',
      status: 'started',
      timestamp: new Date().toISOString(),
    });

    try {
      const runtime = this.agentRuntime.getRuntime();
      const input =
        `Write a ${state.tone} article for ${state.targetAudience} based on this research:\n\n${state.research ?? ''}`;

      const result = await runtime.execute('WriterAgent', input);
      const draft = result.response ?? '';

      const nextState: PipelineJobData = {
        ...job.data,
        state: { ...state, draft },
      };

      await this.eventsService.publish(executionId, {
        executionId,
        nodeId: 'write',
        status: 'completed',
        timestamp: new Date().toISOString(),
      });

      await this.editQueue!.add(`pipeline:${executionId}:edit`, nextState, {
        ...DEFAULT_JOB_OPTIONS,
        jobId: `edit:${executionId}`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);

      await this.eventsService.publish(executionId, {
        executionId,
        nodeId: 'write',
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
    await this.editQueue?.close();
  }
}
