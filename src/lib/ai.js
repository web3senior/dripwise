/**
 * @file lib/ai.js
 * @description The model client, ported from Hup's hupiModel: AIML API exposes an
 * OpenAI-compatible surface, so the `openai` SDK is reused with another baseURL. Server-only.
 */

import 'server-only'
import OpenAI from 'openai'
import { z } from 'zod'

const AIML_BASE_URL = 'https://api.aimlapi.com/v1'
// Any model AIML serves works here; sentiment scoring is short and cheap, so default small.
const DEFAULT_MODEL = 'openai/gpt-5-nano-2025-08-07'

/** @returns {{client: OpenAI, model: string}|null} Null when no API key is configured. */
export const createModelClient = () => {
  const apiKey = process.env.AIMLAPI_API_KEY
  if (!apiKey) return null
  return { client: new OpenAI({ apiKey, baseURL: AIML_BASE_URL }), model: process.env.AIMLAPI_MODEL || DEFAULT_MODEL }
}

const SentimentSchema = z.object({
  score: z.number().min(-1).max(1),
  reason: z.string().max(280),
})

const SENTIMENT_PROMPT = `You score crypto news for a dollar-cost-averaging agent.
Given a token symbol and recent headlines, reply with JSON only: {"score": number from -1 to 1, "reason": "one sentence"}.
-1 means a serious negative event (hack, exploit, delisting, enforcement action). 0 means nothing material. 1 means strong, concrete positive news.
Ignore price predictions, hype and opinion pieces. If headlines are unrelated to the token, score 0.`

/**
 * Scores headlines for one token. The score is advice to the sizing rules, never an amount.
 * AIML reports spend as `meta.usage.credits_used` (2,000,000 credits to the dollar); it is passed
 * through so the agent's cost ledger can record it.
 * @param {{token: string, headlines: string[], signal?: AbortSignal}} input
 * @returns {Promise<{score: number, reason: string, model: string, creditsUsed: number}>}
 */
export const scoreSentiment = async ({ token, headlines, signal }) => {
  const model = createModelClient()
  if (!model) throw new Error('AIMLAPI_API_KEY is not set')

  const completion = await model.client.chat.completions.create(
    {
      model: model.model,
      messages: [
        { role: 'system', content: SENTIMENT_PROMPT },
        { role: 'user', content: JSON.stringify({ token, headlines }) },
      ],
      response_format: { type: 'json_object' },
      max_completion_tokens: 600,
      ...(/gpt-5/.test(model.model) ? { reasoning_effort: 'minimal' } : {}),
    },
    { signal },
  )

  const text = completion.choices?.[0]?.message?.content ?? ''
  const parsed = SentimentSchema.parse(JSON.parse(text))
  return { ...parsed, model: model.model, creditsUsed: Number(completion.meta?.usage?.credits_used) || 0 }
}
