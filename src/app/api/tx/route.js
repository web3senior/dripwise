import { NextResponse } from 'next/server'
import { TRANSACTION_ID, getTransactionResult } from '@/lib/ledger'

/** GET /api/tx?id=0.0.123@1700000000.123456789: {result} once the mirror node has the transaction, else {result: null} */
export async function GET(request) {
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!TRANSACTION_ID.test(id)) return NextResponse.json({ error: 'Expected a transaction ID like 0.0.123@1700000000.123456789' }, { status: 400 })
  try {
    return NextResponse.json({ result: await getTransactionResult(id) }, { headers: { 'cache-control': 'no-store' } })
  } catch (error) {
    return NextResponse.json({ error: `Could not reach the Hedera mirror node: ${error.message}` }, { status: 502 })
  }
}
