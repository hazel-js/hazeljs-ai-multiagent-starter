/**
 * ResearchAgent
 *
 * Specialist agent responsible for gathering information about a topic.
 * Its @Tool methods each make a focused LLM call to simulate a real-world
 * research action (web search, fact extraction, statistics retrieval).
 *
 * In production you would replace the LLM simulation inside each tool with
 * actual external API calls — e.g. Exa, Tavily, SerpAPI, or Wikipedia.
 */

import OpenAI from 'openai';
import { Agent, Tool } from '@hazeljs/agent';

@Agent({
  name: 'ResearchAgent',
  description:
    'Researches any topic by searching the web, extracting facts, and gathering statistics. ' +
    'Returns a structured research brief ready for a writer.',
  systemPrompt:
    'You are an expert research analyst. Your job is to gather accurate, relevant information ' +
    'about a topic and present it in a structured, concise format. ' +
    'Always cite key claims and provide actionable findings.',
  maxSteps: 5,
  temperature: 0.2,
})
export class ResearchAgent {
  private readonly client: OpenAI;
  private readonly model: string;

  constructor() {
    this.client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    this.model = process.env.TOOL_MODEL ?? 'gpt-4o-mini';
  }

  /**
   * Simulates a web search and returns a structured summary of findings.
   * Replace with Exa / Tavily / SerpAPI in production.
   */
  @Tool({
    name: 'searchWeb',
    description:
      'Search the web for up-to-date information on a topic. ' +
      'Returns a bullet-point summary of the most relevant findings.',
    parameters: [
      {
        name: 'query',
        type: 'string',
        description: 'The specific search query',
        required: true,
      },
    ],
  })
  async searchWeb({ query }: { query: string }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.3,
      messages: [
        {
          role: 'system',
          content:
            'You are a web research tool. Given a search query, produce a realistic ' +
            'structured summary of what the top search results would say. ' +
            'Include 5–7 key findings as bullet points, with brief explanations. ' +
            'Be specific and factual.',
        },
        {
          role: 'user',
          content: `Search query: "${query}"\n\nProvide a research summary as if you searched the web.`,
        },
      ],
    });

    return response.choices[0].message.content ?? '';
  }

  /**
   * Extracts the most important facts from a block of raw research text.
   */
  @Tool({
    name: 'extractKeyFacts',
    description:
      'Extract the most important facts, claims, and data points from raw research text. ' +
      'Returns a numbered list of key facts.',
    parameters: [
      {
        name: 'text',
        type: 'string',
        description: 'The raw research text to analyse',
        required: true,
      },
      {
        name: 'topic',
        type: 'string',
        description: 'The topic being researched — helps filter relevance',
        required: true,
      },
    ],
  })
  async extractKeyFacts({ text, topic }: { text: string; topic: string }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.1,
      messages: [
        {
          role: 'system',
          content:
            'You are a fact-extraction tool. Extract the most important, ' +
            'specific, and verifiable facts from the provided text. ' +
            'Return a numbered list of 5–8 facts, each on its own line.',
        },
        {
          role: 'user',
          content: `Topic: ${topic}\n\nText to analyse:\n${text}\n\nExtract key facts:`,
        },
      ],
    });

    return response.choices[0].message.content ?? '';
  }

  /**
   * Finds relevant statistics, numbers, and data points for a topic.
   */
  @Tool({
    name: 'findStatistics',
    description:
      'Find relevant statistics, market data, and numerical facts about a topic. ' +
      'Returns specific figures that can be cited in an article.',
    parameters: [
      {
        name: 'topic',
        type: 'string',
        description: 'The topic to find statistics for',
        required: true,
      },
    ],
  })
  async findStatistics({ topic }: { topic: string }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            'You are a statistics research tool. Provide realistic, plausible ' +
            'statistics, percentages, market sizes, growth rates, and other numerical ' +
            'data that would appear in reputable reports about the given topic. ' +
            'Format each stat as: "Stat: [description] — [source type]".',
        },
        {
          role: 'user',
          content: `Find statistics and numerical data about: ${topic}`,
        },
      ],
    });

    return response.choices[0].message.content ?? '';
  }
}
