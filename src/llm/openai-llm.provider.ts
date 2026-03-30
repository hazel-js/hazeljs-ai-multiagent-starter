/**
 * OpenAI LLM Provider
 *
 * Implements the `LLMProvider` interface required by `@hazeljs/agent`'s AgentRuntime.
 * This adapter is used for the agent's *planning loop* — deciding which tools to call
 * and when to respond.  Individual @Tool methods may also call OpenAI directly for
 * specialised content generation tasks.
 *
 * Supports both OpenAI-hosted models and OpenAI-compatible endpoints (e.g. Ollama).
 */

import OpenAI from 'openai';
import {
  LLMProvider,
  LLMChatRequest,
  LLMChatResponse,
  LLMToolCall,
} from '@hazeljs/agent';

export interface OpenAILLMProviderOptions {
  /** OpenAI API key. Defaults to OPENAI_API_KEY env var. */
  apiKey?: string;
  /** Default model for agent planning. Defaults to AGENT_MODEL env var or 'gpt-4o-mini'. */
  model?: string;
  /**
   * Base URL for an OpenAI-compatible API (e.g. Ollama, Together AI, LM Studio).
   * Leave unset to use the standard OpenAI API.
   */
  baseURL?: string;
}

export class OpenAILLMProvider implements LLMProvider {
  private readonly client: OpenAI;
  private readonly model: string;

  constructor(options: OpenAILLMProviderOptions = {}) {
    this.client = new OpenAI({
      apiKey: options.apiKey ?? process.env.OPENAI_API_KEY,
      baseURL: options.baseURL,
    });

    this.model = options.model ?? process.env.AGENT_MODEL ?? 'gpt-4o-mini';
  }

  async chat(request: LLMChatRequest): Promise<LLMChatResponse> {
    const response = await this.client.chat.completions.create({
      model: request.model ?? this.model,
      messages: request.messages as OpenAI.Chat.ChatCompletionMessageParam[],
      tools: request.tools as OpenAI.Chat.ChatCompletionTool[] | undefined,
      temperature: request.temperature ?? 0.2,
      max_tokens: request.maxTokens,
    });

    const choice = response.choices[0];
    const message = choice.message;

    // Map OpenAI tool calls to the @hazeljs/agent format
    const toolCalls: LLMToolCall[] | undefined = message.tool_calls?.map((tc) => ({
      id: tc.id,
      type: 'function' as const,
      function: {
        name: tc.function.name,
        arguments: tc.function.arguments,
      },
    }));

    return {
      content: message.content ?? '',
      tool_calls: toolCalls,
      usage: response.usage
        ? {
            promptTokens: response.usage.prompt_tokens,
            completionTokens: response.usage.completion_tokens,
            totalTokens: response.usage.total_tokens,
          }
        : undefined,
      finishReason: choice.finish_reason ?? undefined,
    };
  }

  async isAvailable(): Promise<boolean> {
    try {
      await this.client.models.list();
      return true;
    } catch {
      return false;
    }
  }

  getSupportedModels(): string[] {
    return [
      'gpt-4o',
      'gpt-4o-mini',
      'gpt-4-turbo',
      'gpt-3.5-turbo',
    ];
  }
}
