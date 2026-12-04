/**
 * @file lib/ai.js
 * @description Server-only entry for the web app. The scoring itself lives in lib/sentiment.js so
 * the Node agent can share it; this file adds the server-only guard and the env-bound client.
 */

import 'server-only'
import { createModelClient, scoreSentiment as score } from './sentiment.js'

export { createModelClient }

export const scoreSentiment = async (input) => {
  const model = createModelClient()
  if (!model) throw new Error('AIMLAPI_API_KEY is not set')
  return score(model, input)
}
