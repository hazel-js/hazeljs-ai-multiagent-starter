/**
 * AgentsModule
 *
 * Central configuration module that:
 *  1. Creates the AgentRuntime with the OpenAI LLM provider
 *  2. Registers all agent classes (metadata)
 *  3. Instantiates and registers agent instances (with dependencies)
 *  4. Exposes AgentRuntimeService for use by ContentService
 *
 * Dependency injection:
 *   AgentRuntimeService is registered as a @Service, so it can be injected
 *   into ContentService via constructor injection.
 */

import { HazelModule, Service } from '@hazeljs/core';
import { AgentRuntime, AgentRuntimeConfig } from '@hazeljs/agent';
import { OpenAILLMProvider } from '../llm/openai-llm.provider';
import { ResearchAgent } from './research.agent';
import { WriterAgent } from './writer.agent';
import { EditorAgent } from './editor.agent';
import { SEOAgent } from './seo.agent';
import { OrchestratorAgent } from './orchestrator.agent';

/**
 * Injectable wrapper around AgentRuntime.
 *
 * Creates the runtime once and exposes it for injection into services.
 * All five agents are registered here with their tool methods wired up.
 */
@Service()
export class AgentRuntimeService {
  private readonly runtime: AgentRuntime;

  constructor() {
    const llmProvider = new OpenAILLMProvider({
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.AGENT_MODEL ?? 'gpt-4o-mini',
    });

    const runtimeConfig: AgentRuntimeConfig = {
      llmProvider,
      defaultMaxSteps: 10,
      defaultTimeout: 300_000, // 5 minutes per execution
      enableMetrics: true,
      enableRetry: true,
      enableCircuitBreaker: true,
      rateLimitPerMinute: 30,
    };

    this.runtime = new AgentRuntime(runtimeConfig);
    this.registerAgents();
  }

  getRuntime(): AgentRuntime {
    return this.runtime;
  }

  // ---------------------------------------------------------------------------
  // Private: agent registration
  // ---------------------------------------------------------------------------

  private registerAgents(): void {
    // Step 1: register class metadata (validates @Agent decorator)
    this.runtime.registerAgent(ResearchAgent);
    this.runtime.registerAgent(WriterAgent);
    this.runtime.registerAgent(EditorAgent);
    this.runtime.registerAgent(SEOAgent);
    this.runtime.registerAgent(OrchestratorAgent);

    // Step 2: register instances so the runtime can invoke @Tool methods.
    //   Each agent constructor reads its own config from env vars.
    this.runtime.registerAgentInstance('ResearchAgent', new ResearchAgent());
    this.runtime.registerAgentInstance('WriterAgent', new WriterAgent());
    this.runtime.registerAgentInstance('EditorAgent', new EditorAgent());
    this.runtime.registerAgentInstance('SEOAgent', new SEOAgent());

    // Step 3: register the OrchestratorAgent — registerAgentInstance() will
    //   automatically patch @Delegate methods to call the target agents above.
    this.runtime.registerAgentInstance('OrchestratorAgent', new OrchestratorAgent());
  }
}

@HazelModule({
  providers: [AgentRuntimeService],
  exports: [AgentRuntimeService],
})
export class AgentsModule {}
