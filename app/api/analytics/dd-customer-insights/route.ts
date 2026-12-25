import { NextResponse } from 'next/server'
import { cachedCompute } from '@/lib/cache'
import { computeDdCustomerInsights } from '@/lib/dd-customer-insights'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const data = await cachedCompute(['dd-ci'], 600, () => computeDdCustomerInsights())
    return NextResponse.json(data)
  } catch (e) {
    console.error('[dd-customer-insights] error:', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: 500 })
  }
}
