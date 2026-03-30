/**
 * EventsService
 *
 * Thin wrapper around IORedis Pub/Sub for real-time pipeline progress events.
 *
 * Design:
 *  - One dedicated IORedis connection per subscriber (Redis Pub/Sub mode is
 *    single-purpose — a subscribed client cannot issue regular commands).
 *  - A separate publisher connection is used by workers to send events.
 *  - The SSE controller subscribes per SSE client, not per channel, so
 *    individual subscriptions are cleaned up on disconnect.
 *
 * Channel naming: `pipeline:{executionId}`
 */

import { Service } from '@hazeljs/core';
import Redis from 'ioredis';
import { createRedisConnection } from '../queue/queue.config';
import type { PipelineProgressEvent } from '../queue/queue.types';

type ProgressCallback = (event: PipelineProgressEvent) => void;

@Service()
export class EventsService {
  /** Dedicated connection used only for PUBLISH commands. */
  private readonly publisher: Redis;

  /** One subscriber client shared across all active SSE channels. */
  private readonly subscriber: Redis;

  /** Registry of active callbacks keyed by executionId. */
  private readonly callbacks = new Map<string, Set<ProgressCallback>>();

  constructor() {
    this.publisher = createRedisConnection();
    this.subscriber = createRedisConnection();

    this.subscriber.on('message', (channel: string, message: string) => {
      // channel format: "pipeline:{executionId}"
      const executionId = channel.replace('pipeline:', '');
      const cbs = this.callbacks.get(executionId);
      if (!cbs?.size) return;

      try {
        const event: PipelineProgressEvent = JSON.parse(message);
        for (const cb of cbs) {
          cb(event);
        }
      } catch {
        // malformed message — ignore
      }
    });
  }

  /**
   * Publish a progress event on the pipeline's channel.
   * Called by BullMQ workers after each agent node completes.
   */
  async publish(executionId: string, event: PipelineProgressEvent): Promise<void> {
    await this.publisher.publish(`pipeline:${executionId}`, JSON.stringify(event));
  }

  /**
   * Subscribe to progress events for a given execution.
   * Each SSE connection registers its own callback.
   * Returns an unsubscribe function to call on client disconnect.
   */
  subscribe(executionId: string, callback: ProgressCallback): () => void {
    const channel = `pipeline:${executionId}`;

    if (!this.callbacks.has(executionId)) {
      this.callbacks.set(executionId, new Set());
      // Subscribe to the Redis channel once per executionId
      this.subscriber.subscribe(channel).catch((err) => {
        console.error(`[EventsService] Failed to subscribe to ${channel}:`, err);
      });
    }

    this.callbacks.get(executionId)!.add(callback);

    return () => this.unsubscribe(executionId, callback);
  }

  private unsubscribe(executionId: string, callback: ProgressCallback): void {
    const cbs = this.callbacks.get(executionId);
    if (!cbs) return;

    cbs.delete(callback);

    if (cbs.size === 0) {
      this.callbacks.delete(executionId);
      const channel = `pipeline:${executionId}`;
      this.subscriber.unsubscribe(channel).catch(() => {/* best-effort */});
    }
  }

  async onDestroy(): Promise<void> {
    this.publisher.disconnect();
    this.subscriber.disconnect();
  }
}
