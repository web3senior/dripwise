import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { scoreSentiment } from '@/lib/ai'

const BodySchema = z.object({
  token: z.string().trim().min(1).max(20),
  headlines: z.array(z.string().trim().min(1).max(300)).min(1).max(20),
})

// Only the agent calls this. Without the shared secret it would be an open proxy onto the
// paid model key, which is exactly why Hup retired its old /api/ai routes.
const authorized = (request) => {
  const secret = process.env.AGENT_API_SECRET
  const given = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  if (!secret || given.length !== secret.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret))
}

export async function POST(request) {
  if (!authorized(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const body = BodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) return Response.json({ error: 'Invalid body', issues: body.error.issues }, { status: 400 })

  try {
    const result = await scoreSentiment({ ...body.data, signal: request.signal })
    return Response.json(result)
  } catch (error) {
    console.error('[sentiment]', error)
    return Response.json({ error: 'Scoring failed' }, { status: 502 })
  }
}
