/**
 * SSEController
 *
 * Provides Server-Sent Events (SSE) streaming for async pipeline progress.
 *
 * GET /api/content/stream/:executionId
 *
 *   Opens a persistent SSE connection and forwards every Redis Pub/Sub
 *   progress event for the given execution as an `data:` frame.
 *   The stream closes automatically when the pipeline emits `final: true`
 *   (either successful completion or a terminal failure) or when the client
 *   disconnects.
 *
 * Example (browser EventSource):
 *   const src = new EventSource('/api/content/stream/graph_abc123');
 *   src.onmessage = (e) => console.log(JSON.parse(e.data));
 *
 * Example (cURL):
 *   curl -N http://localhost:3000/api/content/stream/graph_abc123
 *
 * Implementation note — raw ServerResponse access:
 *   HazelJS's `@Res()` injects a `HazelExpressResponse` wrapper that
 *   hardcodes `Content-Type: text/plain` on the first `write()` call.
 *   For proper SSE we need `text/event-stream` and the ability to flush
 *   individual data frames. We reach through the wrapper chain to access
 *   the raw Node.js `ServerResponse` directly.
 *   Chain: HazelExpressResponse → HttpResponse (private .res) → ServerResponse (private .res)
 */

import { Controller, Get, Param, Req, Res } from '@hazeljs/core';
import type { IncomingMessage, ServerResponse } from 'http';
import { EventsService } from './events.service';

@Controller({ path: '/api/content' })
export class SSEController {
  constructor(private readonly eventsService: EventsService) {}

  /**
   * GET /api/content/stream/:executionId
   *
   * Streams pipeline progress events as Server-Sent Events.
   * Keep-alive comments are sent every 15 s to prevent proxy timeouts.
   */
  @Get('/stream/:executionId')
  streamExecution(
    @Param('executionId') executionId: string,
    @Req() req: IncomingMessage,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    @Res() hazelRes: any,
  ): void {
    // ── Reach through the HazelJS wrapper to the raw Node.js ServerResponse ──
    // HazelExpressResponse.res → HttpResponse; HttpResponse.res → ServerResponse
    const rawRes: ServerResponse = hazelRes?.res?.res ?? hazelRes?.res ?? hazelRes;

    rawRes.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',  // disable nginx buffering
    });

    // Flush initial frame so the client knows the stream is open
    rawRes.write(`: connected to pipeline ${executionId}\n\n`);

    // ── Keep-alive heartbeat ──────────────────────────────────────────────────
    const heartbeat = setInterval(() => {
      if (!rawRes.writableEnded) {
        rawRes.write(': heartbeat\n\n');
      }
    }, 15_000);

    // ── Subscribe to Redis Pub/Sub progress events ────────────────────────────
    const unsubscribe = this.eventsService.subscribe(executionId, (event) => {
      if (rawRes.writableEnded) return;

      rawRes.write(`data: ${JSON.stringify(event)}\n\n`);

      if (event.final) {
        cleanup();
      }
    });

    // ── Cleanup on client disconnect or stream close ──────────────────────────
    const cleanup = () => {
      clearInterval(heartbeat);
      unsubscribe();
      if (!rawRes.writableEnded) {
        rawRes.write('data: {"type":"stream_closed"}\n\n');
        rawRes.end();
      }
    };

    req.on('close', cleanup);
    req.on('aborted', cleanup);
  }
}
