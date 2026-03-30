/**
 * Request / Response DTOs for the content API
 */

// ---------------------------------------------------------------------------
// Request DTOs
// ---------------------------------------------------------------------------

export interface GenerateContentDto {
  /** The topic to research and write about */
  topic: string;
  /**
   * Target audience for the article.
   * @default "general readers"
   */
  targetAudience?: string;
  /**
   * Writing tone.
   * @default "informative"
   */
  tone?: 'informative' | 'conversational' | 'persuasive' | 'authoritative';
  /**
   * Which pipeline mode to use:
   * - "graph"        — sequential AgentGraph (Research → Write → Edit → SEO)
   * - "supervisor"   — LLM-routed SupervisorAgent
   * - "orchestrator" — @Delegate-based OrchestratorAgent (single agent, multi-tool)
   * @default "graph"
   */
  mode?: 'graph' | 'supervisor' | 'orchestrator';
}

export interface AskDto {
  /** The task or question to send to the supervisor */
  task: string;
}

// ---------------------------------------------------------------------------
// Response DTOs
// ---------------------------------------------------------------------------

export interface ArticleSection {
  label: string;
  content: string;
}

export interface GenerateContentResponse {
  success: boolean;
  mode: string;
  topic: string;
  executionId: string;
  duration: number;
  /** The final assembled article */
  article: string;
  /** SEO metadata extracted from the SEO step */
  seo?: {
    keywords?: string;
    metaData?: string;
    recommendations?: string;
  };
  /** Raw results from each pipeline step keyed by node/agent name */
  steps: ArticleSection[];
  error?: string;
}

export interface AskResponse {
  success: boolean;
  response: string;
  rounds?: number;
  duration: number;
  error?: string;
}

export interface AgentInfoResponse {
  agents: Array<{
    name: string;
    description?: string;
  }>;
}

// ---------------------------------------------------------------------------
// Async pipeline DTOs (BullMQ + Redis)
// ---------------------------------------------------------------------------

/**
 * Returned immediately from POST /api/content/pipeline/async.
 * The client uses `statusUrl` to poll for completion and
 * `streamUrl` to subscribe to real-time SSE progress events.
 */
export interface AsyncJobResponse {
  /** Unique identifier for this pipeline run */
  executionId: string;
  /** Polling endpoint: GET /api/content/status/:executionId */
  statusUrl: string;
  /** SSE streaming endpoint: GET /api/content/stream/:executionId */
  streamUrl: string;
}

/**
 * Returned by GET /api/content/status/:executionId.
 * The `result` field is populated once status is "completed".
 * The `error` field is populated once status is "failed".
 */
export interface AsyncStatusResponse {
  status: 'pending' | 'running' | 'completed' | 'failed';
  /** Full pipeline result — only present when status === "completed" */
  result?: GenerateContentResponse;
  /** Error message — only present when status === "failed" */
  error?: string;
}
