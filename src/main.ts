/**
 * hazeljs-ai-multiagent-starter
 *
 * Real-world example of multi-agent AI orchestration with @hazeljs/agent.
 *
 * Three patterns demonstrated:
 *  1. AgentGraph     — deterministic sequential pipeline
 *  2. SupervisorAgent — LLM-driven routing across worker agents
 *  3. @Delegate      — agent-as-a-tool (agents calling agents)
 *
 * Quick start:
 *   cp .env.example .env          # add OPENAI_API_KEY
 *   npm install
 *   npm run dev
 *
 * Then try:
 *   curl -X POST http://localhost:3000/api/content/pipeline \
 *     -H "Content-Type: application/json" \
 *     -d '{"topic":"The future of multi-agent AI systems","tone":"informative"}'
 */

import 'reflect-metadata';
import { HazelApp, BuiltInHealthChecks } from '@hazeljs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = new HazelApp(AppModule);

  app.enableCors({ origin: '*', methods: ['GET', 'POST'] });

  // Built-in health probes
  app.registerHealthCheck(BuiltInHealthChecks.memoryCheck(512));
  app.registerHealthCheck(BuiltInHealthChecks.eventLoopCheck(100));

  const port = parseInt(process.env.PORT ?? '3000', 10);
  await app.listen(port);

  console.log(`
┌──────────────────────────────────────────────────────────────────┐
│          @hazeljs/agent — Multi-Agent AI Starter                 │
├──────────────────────────────────────────────────────────────────┤
│  Server running on http://localhost:${port}                          │
│                                                                  │
│  Synchronous endpoints (in-process):                             │
│  POST /api/content/pipeline        AgentGraph pipeline           │
│  POST /api/content/supervisor      SupervisorAgent routing       │
│  POST /api/content/orchestrator    @Delegate orchestration       │
│  POST /api/content/generate        Unified (choose mode)         │
│  POST /api/content/ask             Ask anything                  │
│  GET  /api/content/agents          List agents                   │
│                                                                  │
│  Async endpoints (BullMQ + Redis):                               │
│  POST /api/content/pipeline/async  Fire-and-forget pipeline      │
│  GET  /api/content/status/:id      Poll for completion           │
│  GET  /api/content/stream/:id      SSE live progress events      │
│                                                                  │
│  GET  /health                      Liveness probe                │
│  GET  /health/agents               Runtime metrics               │
└──────────────────────────────────────────────────────────────────┘
  `);
}

bootstrap().catch(console.error);
