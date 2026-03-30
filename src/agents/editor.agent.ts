/**
 * EditorAgent
 *
 * Specialist agent responsible for reviewing and improving written content.
 * Focuses on clarity, tone consistency, flow, and factual accuracy.
 *
 * The graph pipeline sends the WriterAgent's draft here as the next step.
 */

import OpenAI from 'openai';
import { Agent, Tool } from '@hazeljs/agent';

@Agent({
  name: 'EditorAgent',
  description:
    'Reviews and improves written drafts. Enhances clarity, flow, and engagement while ' +
    'fixing grammar, tightening prose, and ensuring the tone stays consistent.',
  systemPrompt:
    'You are a senior editor at a top technology publication. ' +
    'Your job is to improve drafts without changing the core message. ' +
    'Focus on clarity, conciseness, and reader engagement. ' +
    'Flag any factual-sounding claims that need verification.',
  maxSteps: 4,
  temperature: 0.3,
})
export class EditorAgent {
  private readonly client: OpenAI;
  private readonly model: string;

  constructor() {
    this.client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    this.model = process.env.TOOL_MODEL ?? 'gpt-4o-mini';
  }

  /**
   * Returns editorial feedback and a rewritten, improved version of the article.
   */
  @Tool({
    name: 'editAndImprove',
    description:
      'Review a draft article and return: (1) editorial feedback, (2) a fully revised version. ' +
      'Improves clarity, flow, and engagement without changing the core message.',
    parameters: [
      {
        name: 'draft',
        type: 'string',
        description: 'The article draft to edit',
        required: true,
      },
      {
        name: 'focus',
        type: 'string',
        description:
          'Editing focus areas: clarity, conciseness, engagement, tone, or all (default: all)',
        required: false,
      },
    ],
  })
  async editAndImprove({
    draft,
    focus = 'all',
  }: {
    draft: string;
    focus?: string;
  }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.3,
      max_tokens: 2000,
      messages: [
        {
          role: 'system',
          content:
            `You are a professional editor. Focus on: ${focus}. ` +
            'First provide 3–5 bullet points of key editorial changes made, ' +
            'then provide the fully revised article under the heading "## Revised Article". ' +
            'Preserve the markdown structure.',
        },
        {
          role: 'user',
          content: `Please edit and improve this article:\n\n${draft}`,
        },
      ],
    });

    return response.choices[0].message.content ?? '';
  }

  /**
   * Checks the article for logical consistency and structural issues.
   */
  @Tool({
    name: 'reviewStructure',
    description:
      'Analyse the article structure and return a report on logical flow, ' +
      'argument strength, and whether the conclusion matches the introduction.',
    parameters: [
      {
        name: 'article',
        type: 'string',
        description: 'The article to review',
        required: true,
      },
    ],
  })
  async reviewStructure({ article }: { article: string }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            'Analyse this article and provide a structural review covering: ' +
            '(1) logical flow between sections, ' +
            '(2) whether claims are well-supported, ' +
            '(3) introduction-to-conclusion alignment, ' +
            '(4) overall score out of 10 with justification. ' +
            'Be concise and constructive.',
        },
        {
          role: 'user',
          content: article,
        },
      ],
    });

    return response.choices[0].message.content ?? '';
  }

  /**
   * Adjusts the tone and reading level for a specific audience.
   */
  @Tool({
    name: 'adjustTone',
    description:
      'Rewrite the article adjusting tone and reading level for a specific audience ' +
      '(e.g. executives, developers, students).',
    parameters: [
      {
        name: 'article',
        type: 'string',
        description: 'The article to rewrite',
        required: true,
      },
      {
        name: 'targetAudience',
        type: 'string',
        description: 'The target audience (e.g. technical developers, C-suite executives)',
        required: true,
      },
    ],
  })
  async adjustTone({
    article,
    targetAudience,
  }: {
    article: string;
    targetAudience: string;
  }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.5,
      max_tokens: 1800,
      messages: [
        {
          role: 'system',
          content:
            `Rewrite the article for a ${targetAudience} audience. ` +
            'Adjust vocabulary, examples, and level of technical detail accordingly. ' +
            'Preserve the core information and structure.',
        },
        {
          role: 'user',
          content: article,
        },
      ],
    });

    return response.choices[0].message.content ?? '';
  }
}
