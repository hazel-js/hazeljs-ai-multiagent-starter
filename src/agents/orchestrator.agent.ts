/**
 * OrchestratorAgent — @Delegate pattern demo
 *
 * This agent demonstrates `@Delegate`: each method is a delegation point
 * to a specialist worker agent.  The method bodies are **stubs** — they are
 * replaced at `runtime.registerAgentInstance()` time with real
 * `runtime.execute(targetAgent, input)` calls.
 *
 * From the LLM's perspective these show up as ordinary tools:
 *
 *   Tool: "ResearchAgent"  → calls ResearchAgent and returns its response
 *   Tool: "WriterAgent"    → calls WriterAgent  and returns its response
 *   Tool: "EditorAgent"    → calls EditorAgent  and returns its response
 *   Tool: "SEOAgent"       → calls SEOAgent     and returns its response
 *
 * The planning LLM inside OrchestratorAgent can invoke any combination of
 * these tools in any order, enabling emergent multi-step workflows.
 *
 * @example
 * ```
 * POST /api/content/orchestrator
 * { "task": "Write and optimise a blog post about TypeScript 5.5 features" }
 *
 * // The LLM might decide:
 * //   1. Call ResearchAgent("TypeScript 5.5 new features")
 * //   2. Call WriterAgent(<research findings>)
 * //   3. Call EditorAgent(<draft>)
 * //   4. Call SEOAgent(<edited article>)
 * //   5. Return final result
 * ```
 */

import { Agent, Delegate } from '@hazeljs/agent';

@Agent({
  name: 'OrchestratorAgent',
  description:
    'An orchestrator that manages the full content creation workflow by delegating ' +
    'to specialist agents: ResearchAgent, WriterAgent, EditorAgent, and SEOAgent. ' +
    'Decides autonomously which specialists to invoke and in what order.',
  systemPrompt: `You are a content production manager with access to a team of specialist agents.
Your job is to deliver high-quality, SEO-optimised articles for any topic.

Your team:
- ResearchAgent: Gathers facts, statistics, and web information
- WriterAgent: Writes article drafts from research briefs
- EditorAgent: Reviews and improves written drafts
- SEOAgent: Optimises content for search engines

Workflow for a new article:
1. Use ResearchAgent to gather information about the topic
2. Use WriterAgent to create a draft from the research
3. Use EditorAgent to improve the draft
4. Use SEOAgent to generate keywords and meta tags
5. Return the final polished article with SEO metadata

Always complete all four steps unless the user explicitly requests fewer.`,
  maxSteps: 10,
  temperature: 0.3,
  enableMemory: false,
})
export class OrchestratorAgent {
  /**
   * Delegate to ResearchAgent.
   * The LLM calls this tool when it needs to research a topic.
   *
   * At runtime this stub is replaced with:
   *   runtime.execute('ResearchAgent', input)
   */
  @Delegate({
    agent: 'ResearchAgent',
    description:
      'Research a topic in depth. Provide a clear research query as input. ' +
      'Returns a comprehensive research brief with key facts and statistics.',
    inputField: 'query',
  })
  async research(_query: string): Promise<string> {
    return ''; // replaced by runtime
  }

  /**
   * Delegate to WriterAgent.
   * The LLM calls this tool when it has research and is ready to write.
   */
  @Delegate({
    agent: 'WriterAgent',
    description:
      'Write an article based on a research brief. ' +
      'Pass the full research brief as input. ' +
      'Returns a structured article draft in markdown format.',
    inputField: 'brief',
  })
  async write(_brief: string): Promise<string> {
    return ''; // replaced by runtime
  }

  /**
   * Delegate to EditorAgent.
   * The LLM calls this after receiving a draft from WriterAgent.
   */
  @Delegate({
    agent: 'EditorAgent',
    description:
      'Edit and improve an article draft. ' +
      'Pass the full draft as input. ' +
      'Returns editorial feedback followed by the revised article.',
    inputField: 'draft',
  })
  async edit(_draft: string): Promise<string> {
    return ''; // replaced by runtime
  }

  /**
   * Delegate to SEOAgent.
   * The LLM calls this last, after the article has been edited.
   */
  @Delegate({
    agent: 'SEOAgent',
    description:
      'Optimise an article for search engines. ' +
      'Pass the final article as input. ' +
      'Returns target keywords, meta description, title tag, and on-page recommendations.',
    inputField: 'article',
  })
  async optimizeSEO(_article: string): Promise<string> {
    return ''; // replaced by runtime
  }
}
