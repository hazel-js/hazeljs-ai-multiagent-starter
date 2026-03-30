/**
 * SEOAgent
 *
 * Specialist agent responsible for SEO analysis and optimisation.
 * Analyses the final edited article and returns actionable SEO metadata
 * and keyword recommendations that make the content discoverable.
 */

import OpenAI from 'openai';
import { Agent, Tool } from '@hazeljs/agent';

@Agent({
  name: 'SEOAgent',
  description:
    'Analyses articles for SEO performance and returns optimised keywords, ' +
    'meta descriptions, title tags, and on-page recommendations.',
  systemPrompt:
    'You are an SEO expert. Your job is to maximise organic search visibility for content. ' +
    'Focus on search intent alignment, keyword density, and compelling meta copy. ' +
    'All suggestions must be practical and directly actionable.',
  maxSteps: 4,
  temperature: 0.2,
})
export class SEOAgent {
  private readonly client: OpenAI;
  private readonly model: string;

  constructor() {
    this.client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    this.model = process.env.TOOL_MODEL ?? 'gpt-4o-mini';
  }

  /**
   * Extracts target keywords and assigns intent + competition level to each.
   */
  @Tool({
    name: 'extractKeywords',
    description:
      'Extract primary and secondary SEO keywords from an article. ' +
      'Returns keywords with search intent (informational/commercial/navigational) ' +
      'and estimated competition (low/medium/high).',
    parameters: [
      {
        name: 'article',
        type: 'string',
        description: 'The article text to analyse',
        required: true,
      },
      {
        name: 'count',
        type: 'number',
        description: 'Number of keywords to return (default: 10)',
        required: false,
      },
    ],
  })
  async extractKeywords({
    article,
    count = 10,
  }: {
    article: string;
    count?: number;
  }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.1,
      messages: [
        {
          role: 'system',
          content:
            `Extract ${count} SEO keywords from this article. ` +
            'For each keyword provide: keyword phrase, monthly search volume estimate, ' +
            'competition level (Low/Medium/High), search intent ' +
            '(Informational/Commercial/Transactional/Navigational). ' +
            'Format: "keyword | volume | competition | intent". ' +
            'List primary keyword first, then long-tail variants.',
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
   * Generates an SEO-optimised meta description and title tag.
   */
  @Tool({
    name: 'generateMetaData',
    description:
      'Generate an SEO-optimised title tag (<60 chars) and meta description (150–160 chars). ' +
      'Incorporates primary keyword and a clear value proposition.',
    parameters: [
      {
        name: 'article',
        type: 'string',
        description: 'The article text',
        required: true,
      },
      {
        name: 'primaryKeyword',
        type: 'string',
        description: 'The primary keyword to optimise for',
        required: true,
      },
    ],
  })
  async generateMetaData({
    article,
    primaryKeyword,
  }: {
    article: string;
    primaryKeyword: string;
  }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.4,
      messages: [
        {
          role: 'system',
          content:
            'Generate SEO metadata for this article. Return EXACTLY this format:\n\n' +
            'TITLE TAG: [under 60 chars, include primary keyword near the start]\n' +
            'META DESCRIPTION: [150–160 chars, include keyword, strong CTA]\n' +
            'URL SLUG: [lowercase, hyphens, keyword-rich, max 5 words]\n' +
            'FOCUS KEYWORD: [exact keyword to target]\n' +
            'SECONDARY KEYWORDS: [3 related keywords, comma-separated]',
        },
        {
          role: 'user',
          content: `Primary keyword: ${primaryKeyword}\n\nArticle:\n${article.slice(0, 1500)}`,
        },
      ],
    });

    return response.choices[0].message.content ?? '';
  }

  /**
   * Provides on-page SEO recommendations for the article.
   */
  @Tool({
    name: 'onPageRecommendations',
    description:
      'Analyse the article and provide specific on-page SEO recommendations: ' +
      'heading structure, internal linking opportunities, content gaps, and readability score.',
    parameters: [
      {
        name: 'article',
        type: 'string',
        description: 'The article to analyse',
        required: true,
      },
      {
        name: 'targetKeywords',
        type: 'string',
        description: 'Comma-separated list of target keywords',
        required: true,
      },
    ],
  })
  async onPageRecommendations({
    article,
    targetKeywords,
  }: {
    article: string;
    targetKeywords: string;
  }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            'Provide a structured on-page SEO audit with these sections:\n' +
            '1. Keyword density analysis (are target keywords used enough but not too much?)\n' +
            '2. Heading structure (H1/H2/H3 usage)\n' +
            '3. Readability score estimate and suggestions\n' +
            '4. Content gaps (what subtopics are missing?)\n' +
            '5. Top 3 priority fixes\n' +
            'Be specific and actionable.',
        },
        {
          role: 'user',
          content: `Target keywords: ${targetKeywords}\n\nArticle:\n${article}`,
        },
      ],
    });

    return response.choices[0].message.content ?? '';
  }
}
