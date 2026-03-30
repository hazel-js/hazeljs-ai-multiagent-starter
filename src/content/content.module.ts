import { HazelModule } from '@hazeljs/core';
import { AgentsModule } from '../agents/agents.module';
import { QueueModule } from '../queue/queue.module';
import { ContentService } from './content.service';
import { ContentController } from './content.controller';

@HazelModule({
  imports: [
    AgentsModule,
    QueueModule, // provides GraphProducerService for ContentService
  ],
  controllers: [ContentController],
  providers: [ContentService],
})
export class ContentModule {}
