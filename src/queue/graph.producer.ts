/**
 * GraphProducerService
 *
 * The single entry-point for enqueueing async pipeline jobs and querying
 * their status / results.  Controllers call this; workers are the consumers.
 *
 * Responsibilities:
 *  1. Enqueue the first job into RESEARCH_QUEUE to kick off the pipeline.
 *  2. Read the final result stored by the SEO worker in Redis.
 *  3. Return a structured status response (pending / running / completed / failed).
 */

import { Service } from '@hazeljs/core';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { createRedisConnection, DEFAULT_JOB_OPTIONS, getBullMQConnectionOptions } from './queue.config';
import { QUEUE_NAMES } from './queue.names';
import type { PipelineJobData, PipelineResult } from './queue.types';
import type { GenerateContentDto, AsyncJobResponse, AsyncStatusResponse } from '../content/dto/content.dto';

@Service()
export class GraphProducerService {
  private readonly researchQueue: Queue<PipelineJobData>;
  private readonly redis: Redis;

  constructor() {
    this.researchQueue = new Queue<PipelineJobData>(QUEUE_NAMES.RESEARCH, getBullMQConnectionOptions());
    this.redis = createRedisConnection();
  }

  /**
   * Enqueue a new pipeline run.  Returns immediately after adding the job —
   * the actual agent execution happens asynchronously in the workers.
   */
  async enqueue(dto: GenerateContentDto, executionId: string): Promise<AsyncJobResponse> {
    const jobData: PipelineJobData = {
      executionId,
      dto,
      state: {
        topic: dto.topic,
        targetAudience: dto.targetAudience ?? 'general readers',
        tone: dto.tone ?? 'informative',
      },
      startedAt: Date.now(),
    };

    await this.researchQueue.add(`pipeline:${executionId}`, jobData, {
      ...DEFAULT_JOB_OPTIONS,
      jobId: `research:${executionId}`, // deterministic ID allows idempotent retries
    });

    // Mark the job as "pending" so status polling works immediately
    await this.redis.set(
      `pipeline:status:${executionId}`,
      'pending',
      'EX',
      86_400, // 24 h TTL
    );

    return {
      executionId,
      statusUrl: `/api/content/status/${executionId}`,
      streamUrl: `/api/content/stream/${executionId}`,
    };
  }

  /**
   * Poll the result stored by the SEO worker once the pipeline is complete.
   * Returns a structured status + optional result payload.
   */
  async getStatus(executionId: string): Promise<AsyncStatusResponse> {
    const status = await this.redis.get(`pipeline:status:${executionId}`);

    if (!status) {
      return { status: 'pending' };
    }

    if (status === 'pending' || status === 'running') {
      return { status: status as 'pending' | 'running' };
    }

    if (status === 'failed') {
      const errorRaw = await this.redis.get(`pipeline:error:${executionId}`);
      return { status: 'failed', error: errorRaw ?? 'Unknown error' };
    }

    // status === 'completed'
    const resultRaw = await this.redis.get(`pipeline:result:${executionId}`);
    if (!resultRaw) {
      return { status: 'running' }; // race: status flipped but result not yet written
    }

    const pipelineResult: PipelineResult = JSON.parse(resultRaw);

    return {
      status: 'completed',
      result: {
        success: pipelineResult.success,
        mode: 'graph-async',
        topic: pipelineResult.topic,
        executionId: pipelineResult.executionId,
        duration: pipelineResult.duration,
        article: pipelineResult.finalArticle,
        seo: pipelineResult.seo,
        steps: pipelineResult.steps,
      },
    };
  }

  /** Called by workers to update the centralised status key. */
  async setStatus(executionId: string, status: 'running' | 'completed' | 'failed'): Promise<void> {
    await this.redis.set(`pipeline:status:${executionId}`, status, 'EX', 86_400);
  }

  /** Called by the SEO worker to persist the final assembled result. */
  async setResult(executionId: string, result: PipelineResult): Promise<void> {
    await this.redis.set(
      `pipeline:result:${executionId}`,
      JSON.stringify(result),
      'EX',
      86_400,
    );
  }

  /** Called by any worker on unrecoverable failure. */
  async setError(executionId: string, error: string): Promise<void> {
    await this.redis.set(`pipeline:error:${executionId}`, error, 'EX', 86_400);
  }

  async onDestroy(): Promise<void> {
    await this.researchQueue.close();
    this.redis.disconnect();
  }
}
