/**
 * EventsModule
 *
 * Provides Redis Pub/Sub event streaming infrastructure:
 *  - EventsService  — publish/subscribe for pipeline progress events
 *  - SSEController  — GET /api/content/stream/:executionId (Server-Sent Events)
 */

import { HazelModule } from '@hazeljs/core';
import { EventsService } from './events.service';
import { SSEController } from './sse.controller';

@HazelModule({
  controllers: [SSEController],
  providers: [EventsService],
  exports: [EventsService],
})
export class EventsModule {}
