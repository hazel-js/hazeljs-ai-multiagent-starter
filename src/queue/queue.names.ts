/**
 * Queue Names
 *
 * Centralised constants for every BullMQ queue name used in this application.
 * Avoids magic strings scattered across workers and producers.
 */

export const QUEUE_NAMES = {
  RESEARCH: 'agent:research',
  WRITE: 'agent:write',
  EDIT: 'agent:edit',
  SEO: 'agent:seo',
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];
