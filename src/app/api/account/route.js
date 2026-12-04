import { NextResponse } from 'next/server'
import { ACCOUNT_ID, getAccountData } from '@/lib/ledger'

/** GET /api/account?id=0.0.1234: the connected wallet's plan, decisions, allowance and tokens */
export async function GET(request) {
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!ACCOUNT_ID.test(id)) return NextResponse.json({ error: 'Expected a Hedera account ID like 0.0.1234' }, { status: 400 })
  try {
    return NextResponse.json(await getAccountData(id), { headers: { 'cache-control': 'no-store' } })
  } catch (error) {
    return NextResponse.json({ error: `Could not reach the Hedera mirror node: ${error.message}` }, { status: 502 })
  }
}
