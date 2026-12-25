import { NextResponse } from 'next/server'
import { cachedCompute } from '@/lib/cache'
import { computeCustomerInsightsLive } from '@/lib/customer-insights-live'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const brand = new URL(req.url).searchParams.get('brand') || 'DD'
    const data = await cachedCompute(['ci-live', brand], 600, () => computeCustomerInsightsLive(brand))
    return NextResponse.json(data)
  } catch (e) {
    console.error('[customer-insights-live] error:', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: 500 })
  }
}
