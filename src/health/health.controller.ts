/**
 * HealthController
 *
 * GET /health — lightweight liveness probe
 * GET /health/agents — runtime metrics and agent status
 */

import { Controller, Get } from '@hazeljs/core';
import { AgentRuntimeService } from '../agents/agents.module';

@Controller({ path: '/health' })
export class HealthController {
  constructor(private readonly agentRuntime: AgentRuntimeService) {}

  @Get('/')
  ping(): { status: string; timestamp: string } {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }

  @Get('/agents')
  async agentStatus(): Promise<object> {
    const runtime = this.agentRuntime.getRuntime();

    const [health, metrics, circuitBreaker, rateLimiter] = await Promise.all([
      runtime.healthCheck(),
      Promise.resolve(runtime.getMetrics()),
      Promise.resolve(runtime.getCircuitBreakerStatus()),
      Promise.resolve(runtime.getRateLimiterStatus()),
    ]);

    return {
      health,
      agents: runtime.getAgents(),
      metrics: metrics
        ? {
            totalExecutions: metrics.executions.total,
            successRate: `${(metrics.executions.successRate * 100).toFixed(1)}%`,
            averageLatency: `${metrics.performance.averageDuration.toFixed(0)}ms`,
            p95Latency: `${metrics.performance.p95Duration.toFixed(0)}ms`,
          }
        : null,
      circuitBreaker,
      rateLimiter,
    };
  }
}
