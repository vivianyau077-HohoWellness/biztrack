import { NextResponse } from 'next/server'
import { cachedCompute } from '@/lib/cache'
import { computeJujiRfm } from '@/lib/juji-rfm'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const data = await cachedCompute(['juji-rfm'], 600, () => computeJujiRfm())
    return NextResponse.json(data)
  } catch (e) {
    console.error('[juji-rfm] error:', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: 500 })
  }
}
