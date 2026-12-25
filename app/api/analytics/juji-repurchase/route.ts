import { NextResponse } from 'next/server'
import { cachedCompute } from '@/lib/cache'
import { computeJujiRepurchase } from '@/lib/juji-repurchase'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const data = await cachedCompute(['juji-repurch'], 600, () => computeJujiRepurchase())
    return NextResponse.json(data)
  } catch (e) {
    console.error('[juji-repurchase] error:', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: 500 })
  }
}
