/**
 * Queue Types
 *
 * Typed payload shapes for every BullMQ job in this application.
 * Using explicit interfaces prevents silent payload mismatches between
 * producers and workers.
 */

import type { GenerateContentDto } from '../content/dto/content.dto';

/**
 * Shared state object passed between pipeline nodes via BullMQ jobs.
 * Each worker reads the previous node's output from here and writes its own.
 */
export interface PipelineGraphState {
  topic: string;
  targetAudience: string;
  tone: string;
  /** Raw output from the ResearchAgent */
  research?: string;
  /** Outline + draft produced by the WriterAgent */
  draft?: string;
  /** Edited article from the EditorAgent */
  editedDraft?: string;
  /** SEO keywords from the SEOAgent */
  keywords?: string;
  /** Meta title/description from the SEOAgent */
  metaData?: string;
  /** On-page SEO recommendations from the SEOAgent */
  seoRecommendations?: string;
  /** Final assembled article (populated by the SEO worker after merging all outputs) */
  finalArticle?: string;
}

/**
 * Job payload carried through every queue in the content pipeline.
 *
 * The same shape is used for all four queues (research → write → edit → seo).
 * Each worker reads the fields it needs and adds its own results before
 * forwarding to the next queue.
 */
export interface PipelineJobData {
  /** Unique identifier for this end-to-end pipeline run. */
  executionId: string;
  /** The original request DTO from the HTTP client. */
  dto: GenerateContentDto;
  /** Accumulated graph state — grows with each completed node. */
  state: PipelineGraphState;
  /** Wall-clock timestamp when the job was first enqueued (ms since epoch). */
  startedAt: number;
}

/**
 * Shape stored under `pipeline:result:{executionId}` in Redis once
 * the full pipeline finishes.
 */
export interface PipelineResult {
  executionId: string;
  success: boolean;
  topic: string;
  finalArticle: string;
  seo: {
    keywords?: string;
    metaData?: string;
    recommendations?: string;
  };
  steps: Array<{ label: string; content: string }>;
  duration: number;
  error?: string;
}

/**
 * Shape published to the Redis Pub/Sub channel
 * `pipeline:{executionId}` after each node completes.
 */
export interface PipelineProgressEvent {
  executionId: string;
  nodeId: 'research' | 'write' | 'edit' | 'seo';
  status: 'started' | 'completed' | 'failed';
  /** True only on the last event in the pipeline. */
  final?: boolean;
  error?: string;
  /** ISO-8601 timestamp */
  timestamp: string;
}
