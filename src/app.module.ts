import 'reflect-metadata';
import { HazelModule } from '@hazeljs/core';
import { ConfigModule } from '@hazeljs/config';
import { ContentModule } from './content/content.module';
import { AgentsModule } from './agents/agents.module';
import { QueueModule } from './queue/queue.module';
import { EventsModule } from './events/events.module';
import { HealthController } from './health/health.controller';

@HazelModule({
  imports: [
    // Load .env / .env.local before any service reads process.env
    ConfigModule.forRoot({ envFilePath: ['.env', '.env.local'] }),

    // Registers all agents with the AgentRuntime
    AgentsModule,

    // REST API for all three orchestration patterns
    ContentModule,

    // BullMQ workers + GraphProducerService (async pipeline)
    QueueModule,

    // Redis Pub/Sub + SSE streaming (GET /api/content/stream/:id)
    EventsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
