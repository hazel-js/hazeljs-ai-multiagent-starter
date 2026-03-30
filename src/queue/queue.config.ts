/**
 * Queue Config
 *
 * Single shared IORedis connection factory used by every BullMQ Queue,
 * Worker, and QueueEvents instance in the application.
 *
 * BullMQ requires separate connections for subscribers (workers) vs
 * publishers (queues), so we export a factory rather than a singleton.
 *
 * IORedis automatically reconnects on failure, handles AUTH, and supports
 * both `redis://` and `rediss://` (TLS) URLs.
 */

import Redis from 'ioredis';

export function createRedisConnection(): Redis {
  const url = process.env.REDIS_URL ?? 'redis://localhost:6379';

  return new Redis(url, {
    maxRetriesPerRequest: null, // required by BullMQ
    enableReadyCheck: false,    // required by BullMQ
    lazyConnect: false,
  });
}

/**
 * Shared options passed to every BullMQ Queue and Worker.
 * Keeps the connection config DRY.
 */
export function getBullMQConnectionOptions() {
  return {
    connection: createRedisConnection(),
  };
}

/**
 * Default job options applied to every queue.add() call.
 * Individual workers can override per-job.
 */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 3,
  backoff: {
    type: 'exponential' as const,
    delay: 1_000, // 1s → 2s → 4s
  },
  removeOnComplete: { count: 500 }, // keep last 500 completed jobs for debugging
  removeOnFail: { count: 200 },     // keep last 200 failed jobs for post-mortem
};
