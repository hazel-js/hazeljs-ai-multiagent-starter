/**
 * WriterAgent
 *
 * Specialist agent responsible for transforming research briefs into
 * well-structured, engaging written content.
 *
 * The agent's planning loop receives the research brief from the graph state
 * and uses its @Tool methods to build the article section by section.
 */

import OpenAI from 'openai';
import { Agent, Tool } from '@hazeljs/agent';

@Agent({
  name: 'WriterAgent',
  description:
    'Transforms research briefs into well-structured, engaging articles and blog posts. ' +
    'Creates outlines, writes individual sections, and produces polished drafts.',
  systemPrompt:
    'You are a professional content writer specialising in technology and business topics. ' +
    'Write in a clear, authoritative, and engaging style. ' +
    'Structure content logically with strong introductions, well-supported body paragraphs, ' +
    'and compelling conclusions. Aim for ~800 words unless instructed otherwise.',
  maxSteps: 6,
  temperature: 0.7,
})
export class WriterAgent {
  private readonly client: OpenAI;
  private readonly model: string;

  constructor() {
    this.client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    this.model = process.env.TOOL_MODEL ?? 'gpt-4o-mini';
  }

  /**
   * Creates a structured outline for an article based on research.
   */
  @Tool({
    name: 'createOutline',
    description:
      'Create a detailed article outline with sections and sub-points based on the research. ' +
      'Returns a structured outline that guides the full writing process.',
    parameters: [
      {
        name: 'topic',
        type: 'string',
        description: 'The article topic',
        required: true,
      },
      {
        name: 'research',
        type: 'string',
        description: 'The research brief to base the outline on',
        required: true,
      },
      {
        name: 'targetAudience',
        type: 'string',
        description: 'Who the article is written for (e.g. developers, executives)',
        required: false,
      },
    ],
  })
  async createOutline({
    topic,
    research,
    targetAudience = 'general readers',
  }: {
    topic: string;
    research: string;
    targetAudience?: string;
  }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.5,
      messages: [
        {
          role: 'system',
          content:
            `Create a detailed article outline for a ${targetAudience} audience. ` +
            'Include: title, introduction hook, 3–4 main sections with sub-points, ' +
            'and a conclusion. Be specific about what each section will cover.',
        },
        {
          role: 'user',
          content: `Topic: ${topic}\n\nResearch brief:\n${research}\n\nCreate a detailed outline:`,
        },
      ],
    });

    return response.choices[0].message.content ?? '';
  }

  /**
   * Writes a complete article draft from an outline and research.
   */
  @Tool({
    name: 'writeDraft',
    description:
      'Write a complete article draft based on an outline and research brief. ' +
      'Returns a full, publication-ready draft (~800 words).',
    parameters: [
      {
        name: 'outline',
        type: 'string',
        description: 'The article outline to follow',
        required: true,
      },
      {
        name: 'research',
        type: 'string',
        description: 'Research facts and statistics to weave into the article',
        required: true,
      },
      {
        name: 'tone',
        type: 'string',
        description: 'Writing tone: informative, persuasive, conversational, or authoritative',
        required: false,
      },
    ],
  })
  async writeDraft({
    outline,
    research,
    tone = 'informative',
  }: {
    outline: string;
    research: string;
    tone?: string;
  }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.7,
      max_tokens: 1500,
      messages: [
        {
          role: 'system',
          content:
            `You are an expert content writer. Write a ${tone} article following the provided ` +
            'outline and incorporating the research facts naturally. ' +
            'Use markdown formatting with ## headings. ' +
            'Make it engaging, specific, and well-structured. Aim for 800–1000 words.',
        },
        {
          role: 'user',
          content:
            `Outline:\n${outline}\n\n` +
            `Research and facts to include:\n${research}\n\n` +
            'Write the complete article:',
        },
      ],
    });

    return response.choices[0].message.content ?? '';
  }

  /**
   * Writes a compelling introduction for an article.
   */
  @Tool({
    name: 'writeIntroduction',
    description:
      'Write a compelling introduction that hooks the reader immediately. ' +
      'Includes a hook, context, and a clear thesis statement.',
    parameters: [
      {
        name: 'topic',
        type: 'string',
        description: 'The article topic',
        required: true,
      },
      {
        name: 'keyPoints',
        type: 'string',
        description: 'The key points the article will cover',
        required: true,
      },
    ],
  })
  async writeIntroduction({
    topic,
    keyPoints,
  }: {
    topic: string;
    keyPoints: string;
  }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.8,
      messages: [
        {
          role: 'system',
          content:
            'Write a compelling 2–3 paragraph article introduction. ' +
            'Start with a surprising fact, provocative question, or bold statement. ' +
            'Provide context and end with a clear thesis that sets up what follows.',
        },
        {
          role: 'user',
          content: `Topic: ${topic}\nKey points to preview: ${keyPoints}\n\nWrite the introduction:`,
        },
      ],
    });

    return response.choices[0].message.content ?? '';
  }
}
