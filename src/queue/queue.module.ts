/**
 * QueueModule
 *
 * Wires together:
 *  - GraphProducerService  — enqueues pipeline jobs from HTTP controllers
 *  - Four BullMQ workers   — process each stage of the async pipeline
 *
 * Worker lifecycle:
 *   All four worker services are registered as providers.
 *   The module implements `onModuleInit()` to call each worker's `init()`
 *   method after the DI container has resolved all dependencies.
 *   This allows the workers to receive `AgentRuntimeService`,
 *   `GraphProducerService`, and `EventsService` without circular issues.
 *
 * Dependencies:
 *   Imports `AgentsModule` to access `AgentRuntimeService`.
 *   Imports `EventsModule` to access `EventsService`.
 */

import { HazelModule, Service } from '@hazeljs/core';
import { AgentsModule, AgentRuntimeService } from '../agents/agents.module';
import { EventsModule } from '../events/events.module';
import { EventsService } from '../events/events.service';
import { GraphProducerService } from './graph.producer';
import { ResearchWorkerService } from './workers/research.worker';
import { WriteWorkerService } from './workers/write.worker';
import { EditWorkerService } from './workers/edit.worker';
import { SEOWorkerService } from './workers/seo.worker';

/**
 * Orchestrator service that starts all four workers once the DI container
 * is fully resolved.  This ensures `AgentRuntimeService` and `EventsService`
 * are available when workers register their BullMQ processor functions.
 */
@Service()
export class WorkerOrchestratorService {
  constructor(
    private readonly agentRuntime: AgentRuntimeService,
    private readonly eventsService: EventsService,
    private readonly graphProducer: GraphProducerService,
    private readonly researchWorker: ResearchWorkerService,
    private readonly writeWorker: WriteWorkerService,
    private readonly editWorker: EditWorkerService,
    private readonly seoWorker: SEOWorkerService,
  ) {}

  /** Called by the HazelJS module lifecycle after all providers are resolved. */
  async onModuleInit(): Promise<void> {
    console.log('[QueueModule] Starting BullMQ workers...');

    this.researchWorker.init(this.agentRuntime, this.eventsService, this.graphProducer);
    this.writeWorker.init(this.agentRuntime, this.eventsService, this.graphProducer);
    this.editWorker.init(this.agentRuntime, this.eventsService, this.graphProducer);
    this.seoWorker.init(this.agentRuntime, this.eventsService, this.graphProducer);

    console.log('[QueueModule] All workers started. Listening for pipeline jobs...');
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([
      this.researchWorker.onDestroy(),
      this.writeWorker.onDestroy(),
      this.editWorker.onDestroy(),
      this.seoWorker.onDestroy(),
      this.graphProducer.onDestroy(),
      this.eventsService.onDestroy(),
    ]);
  }
}

@HazelModule({
  imports: [AgentsModule, EventsModule],
  providers: [
    GraphProducerService,
    ResearchWorkerService,
    WriteWorkerService,
    EditWorkerService,
    SEOWorkerService,
    WorkerOrchestratorService,
  ],
  exports: [GraphProducerService],
})
export class QueueModule {}
