/**
 * @file lib/sentiment.js
 * @description News scoring shared by the web app and the agent. Plain ESM with no Next.js or
 * `server-only` imports, so the Node agent can load it directly. The caller supplies the client.
 */

import OpenAI from 'openai'
import { z } from 'zod'

export const AIML_BASE_URL = 'https://api.aimlapi.com/v1'
// Any model AIML serves works here; sentiment scoring is short and cheap, so default small.
export const DEFAULT_MODEL = 'openai/gpt-5-nano-2025-08-07'
// AIML reports spend in credits; 2,000,000 credits to the dollar
export const CREDITS_PER_USD = 2_000_000

/** @returns {{client: OpenAI, model: string}|null} Null when no API key is configured. */
export const createModelClient = (env = process.env) => {
  const apiKey = env.AIMLAPI_API_KEY
  if (!apiKey) return null
  return { client: new OpenAI({ apiKey, baseURL: AIML_BASE_URL }), model: env.AIMLAPI_MODEL || DEFAULT_MODEL }
}

const SentimentSchema = z.object({
  score: z.number().min(-1).max(1),
  reason: z.string().max(280),
})

const SENTIMENT_PROMPT = `You score crypto news for a dollar-cost-averaging agent. Reply in English, with JSON only:
{"score": number from -1 to 1, "reason": "one short sentence"}

Scale: -1 a serious negative event for the token (hack, exploit, delisting, enforcement action). 0 nothing material. 1 strong, concrete positive news for the token.
Headlines about the token itself weigh most. General crypto-market headlines still count, at most half as much (stay within -0.5 to 0.5):
a broad crash, record fear or a systemic failure is negative (about -0.3 to -0.5); a broad, concrete recovery is mildly positive.
Ignore price predictions, hype and opinion pieces.`

/**
 * Scores headlines for one token. The score is advice to the sizing rules, never an amount.
 * @param {{client: OpenAI, model: string}} modelClient
 * @param {{token: string, headlines: string[], signal?: AbortSignal}} input
 * @returns {Promise<{score: number, reason: string, model: string, costUsd: number}>}
 */
export const scoreSentiment = async (modelClient, { token, headlines, signal }) => {
  const completion = await modelClient.client.chat.completions.create(
    {
      model: modelClient.model,
      messages: [
        { role: 'system', content: SENTIMENT_PROMPT },
        { role: 'user', content: JSON.stringify({ token, headlines }) },
      ],
      response_format: { type: 'json_object' },
      max_completion_tokens: 600,
      ...(/gpt-5/.test(modelClient.model) ? { reasoning_effort: 'minimal' } : {}),
    },
    { signal },
  )

  const text = completion.choices?.[0]?.message?.content ?? ''
  const parsed = SentimentSchema.parse(JSON.parse(text))
  const credits = Number(completion.meta?.usage?.credits_used) || 0
  return { ...parsed, model: modelClient.model, costUsd: credits / CREDITS_PER_USD }
}
