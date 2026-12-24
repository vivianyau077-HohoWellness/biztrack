import { fetchLarkRecordsSearch } from './lark'

// Brand-generic, live-from-Lark Customer Insights (all-time, phone-deduped).
// Replaces the stale internal-DB source so Customer Insights shows real numbers
// for DD, Juji and NE. READ-ONLY: only reads Lark, never writes.

type TableCfg = { id: string; phone: string; name: string }
type BrandCfg = { app: string; tables: TableCfg[]; beauty: string[]; repair: string[] }

const BRANDS: Record<string, BrandCfg> = {
  DD: {
    app: 'S8XXb8PT2a82ouslzQWjBaYap2g',
    tables: [
      { id: 'tblpMwKyxbddnXNG', phone: 'Phone Number', name: 'Name' }, // 2026
      { id: 'tblEy6fdbsuXhS6L', phone: 'Phone Number', name: 'Name' }, // 2025
    ],
    beauty: ['【焕肤】FB ', '【焕肤】FB', '焕肤 ENG'],
    repair: ['【伤口】FB', '伤口 ENG', '新【钻石露】FB'],
  },
  Juji: {
    app: 'QV2vbeAyIaDiu2skeFojbNhspnh',
    tables: [{ id: 'tblIb0g8xEeRGsbe', phone: 'Phone Number', name: 'Name' }],
    beauty: [], repair: [],
  },
  NE: {
    app: 'Q50NbFCftaDPTgs6sgNjzeNrpNh',
    tables: [
      { id: 'tblCgCKSZ3zALx6t', phone: 'Phone Number', name: 'Name' }, // 2026
      { id: 'tbl7fjGsvklEaCh6', phone: 'Phone Key', name: 'FB Name' },  // 2025 (different cols)
    ],
    beauty: [], repair: [],
  },
}
export function customerInsightsBrandSupported(brand: string): boolean { return brand in BRANDS }

function fnum(v: unknown): number {
  if (v == null) return 0
  if (typeof v === 'number') return v
  if (typeof v === 'string') { const n = Number(v.replace(/[^0-9.\-]/g, '')); return isNaN(n) ? 0 : n }
  if (Array.isArray(v)) { for (const x of v) { const n = fnum(x); if (n) return n } return 0 }
  const o = v as { value?: unknown }
  if (o && o.value !== undefined) return fnum(o.value)
  return 0
}
function fstr(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number') return String(v)
  if (Array.isArray(v)) return v.map(x => (typeof x === 'string' ? x : ((x as { text?: string; name?: string })?.text ?? (x as { name?: string })?.name ?? ''))).join('').trim()
  const o = v as { value?: unknown; text?: string; name?: string }
  if (Array.isArray(o.value)) return o.value.map(x => (typeof x === 'string' ? x : ((x as { text?: string; name?: string })?.text ?? (x as { name?: string })?.name ?? ''))).join('').trim()
  if (o.text) return String(o.text).trim()
  if (o.name) return String(o.name).trim()
  return ''
}
function fdateMs(v: unknown): number {
  if (typeof v === 'number') return v
  if (Array.isArray(v) && typeof v[0] === 'number') return v[0] as number
  const o = v as { value?: unknown }
  if (o && Array.isArray(o.value) && typeof o.value[0] === 'number') return o.value[0] as number
  if (o && typeof o.value === 'number') return o.value
  return 0
}
const monthKey = (ms: number) => (ms ? new Date(ms + 28800000).toISOString().slice(0, 7) : '')
const dayKey = (ms: number) => (ms ? new Date(ms + 28800000).toISOString().slice(0, 10) : '')

// N/R formula single-select may come back as option IDs on some reads; fall back to the raw string.
const NR_ID: Record<string, string> = {
  optjM3sSTm: 'New', opt5RJTkyU: 'Repeat', opt1A1ejf7: 'No',
  optnOzTNMN: 'Repeat', optv9zKXrm: 'New', opt5GHBswq: 'No',
}
function nrOf(v: unknown): 'New' | 'Repeat' | 'No' {
  let s = fstr(v); if (NR_ID[s]) s = NR_ID[s]
  const l = s.toLowerCase()
  if (l === 'new') return 'New'
  if (l === 'repeat') return 'Repeat'
  return 'No'
}
function isActiveVip(v: unknown): boolean {
  const s = fstr(v)
  return /VIP/i.test(s) && !/Inactive/i.test(s)
}
function normPhone(raw: string, sg = false): string {
  let d = (raw || '').replace(/[^0-9]/g, '')
  if (!d) return ''
  if (d.startsWith('60') || d.startsWith('65')) return d
  if (sg) return '65' + d
  if (d.startsWith('0')) d = '6' + d
  else d = '60' + d
  return d
}

export type Tag = 'New' | 'Repeat' | 'VIP' | 'Dormant' | 'Lost'
export type TopCustomer = { name: string; phone: string; tag: Tag; total_orders: number; total_spent: number }
export type InactiveCustomer = { phone: string; name: string; package: string; spend: number; lastMs: number }
export type RetBucket = { num: number; denom: number; rate: number }
export type RetentionMetrics = {
  d60: RetBucket; d90: RetBucket; d120: RetBucket; d365: RetBucket
  beauty: { d90: RetBucket; d120: RetBucket }
  repair: { d90: RetBucket; d120: RetBucket }
}

export type CustomerInsightsLive = {
  brand: string
  total: number
  newThisMonth: number
  retentionCount: number
  retentionRate: number
  vipCount: number
  customerLtv: number
  unique2025: number
  unique2026: number
  churnCount: number
  churnRate: number
  inactive90: number
  inactiveCustomers: InactiveCustomer[]
  yearlyRetention: { retained: number; base: number; rate: number }
  retentionMetrics: RetentionMetrics
  byTag: { tag: Tag; count: number }[]
  newVsRepeatByDay: { date: string; new: number; repeat: number }[]
  monthlyTrend: { month: string; newAov: number; repeatAov: number; retentionRate: number }[]
  top10: TopCustomer[]
  followUps: never[]
  asOf: string
}

type Cust = {
  orders: number; spend: number; firstMs: number; lastMs: number; has26: boolean; vip: boolean; name: string; phone: string; lastPkg: string
  bp90: boolean; bn90: boolean; bp120: boolean; bn120: boolean
  rp90: boolean; rn90: boolean; rp120: boolean; rn120: boolean
  p60: boolean; n60: boolean; p90: boolean; n90: boolean; p120: boolean; n120: boolean
}
const MAXMS = Number.MAX_SAFE_INTEGER

export async function computeCustomerInsightsLive(brand: string): Promise<CustomerInsightsLive> {
  const cfg = BRANDS[brand]
  if (!cfg) throw new Error(`Customer Insights not set up for ${brand}`)

  const perTable = await Promise.all(cfg.tables.map(async t => {
    const fields = ['Channel', 'Date', 'Total Price', 'Price Domain', 'Package', 'AUTO VIP', 'AUTO N/R', t.phone, t.name]
    const recs = await fetchLarkRecordsSearch(t.id, cfg.app, Array.from(new Set(fields)))
    return { recs, cfg: t }
  }))

  const NOW = Date.now(), DAY = 86400000
  const oneYearAgo = NOW - 365 * DAY
  const ninetyAgo = NOW - 90 * DAY
  const nowMonth = monthKey(NOW)
  const win = (X: number) => ({ pS: NOW - 2 * X * DAY, pE: NOW - X * DAY, nE: NOW })
  const W = { d60: win(60), d90: win(90), d120: win(120) }

  const map = new Map<string, Cust>()
  const y2025 = new Set<string>()
  const y2026 = new Set<string>()
  // daily new/repeat orders (last 60 days) and monthly aggregates (last 6 months)
  const dayNR = new Map<string, { n: number; r: number }>()
  const monthAgg = new Map<string, { newSum: number; newCnt: number; repSum: number; repCnt: number; nOrd: number; rOrd: number }>()
  const sixMonthsAgo = NOW - 183 * DAY

  for (const { recs, cfg: t } of perTable) {
    for (const r of recs) {
      const f = r.fields
      const channel = fstr(f['Channel'])
      if (channel === 'Return') continue
      const ms = fdateMs(f['Date'])
      const price = fnum(f['Total Price']) || fnum(f['Price Domain'])
      const nm = fstr(f[t.name])
      const pkg = fstr(f['Package'])
      const phoneRaw = fstr(f[t.phone])
      const chL = channel.toLowerCase()
      const isSg = chL.indexOf('sg') >= 0
      let key = normPhone(phoneRaw, isSg)
      if (!key) {
        const marketplace = chL.indexOf('shopee') >= 0 || chL.indexOf('lazada') >= 0
        if (marketplace && nm) key = 'name:' + nm.toLowerCase()
        else continue
      }
      let c = map.get(key)
      if (!c) { c = { orders: 0, spend: 0, firstMs: MAXMS, lastMs: 0, has26: false, vip: false, name: '', phone: '', lastPkg: '', bp90: false, bn90: false, bp120: false, bn120: false, rp90: false, rn90: false, rp120: false, rn120: false, p60: false, n60: false, p90: false, n90: false, p120: false, n120: false }; map.set(key, c) }
      c.orders++
      c.spend += price
      if (nm && !c.name) c.name = nm
      if (phoneRaw && !c.phone) c.phone = phoneRaw
      if (ms && ms < c.firstMs) c.firstMs = ms
      if (ms >= c.lastMs) { c.lastMs = ms; if (pkg) c.lastPkg = pkg }
      if (isActiveVip(f['AUTO VIP'])) c.vip = true
      if (ms) {
        if (ms >= W.d60.pS && ms < W.d60.pE) c.p60 = true; if (ms >= W.d60.pE && ms <= W.d60.nE) c.n60 = true
        if (ms >= W.d90.pS && ms < W.d90.pE) c.p90 = true; if (ms >= W.d90.pE && ms <= W.d90.nE) c.n90 = true
        if (ms >= W.d120.pS && ms < W.d120.pE) c.p120 = true; if (ms >= W.d120.pE && ms <= W.d120.nE) c.n120 = true
      }
      const inBeauty = cfg.beauty.indexOf(channel) >= 0
      const inRepair = cfg.repair.indexOf(channel) >= 0
      if (inBeauty && ms) { if (ms >= W.d90.pS && ms < W.d90.pE) c.bp90 = true; if (ms >= W.d90.pE && ms <= W.d90.nE) c.bn90 = true; if (ms >= W.d120.pS && ms < W.d120.pE) c.bp120 = true; if (ms >= W.d120.pE && ms <= W.d120.nE) c.bn120 = true }
      if (inRepair && ms) { if (ms >= W.d90.pS && ms < W.d90.pE) c.rp90 = true; if (ms >= W.d90.pE && ms <= W.d90.nE) c.rn90 = true; if (ms >= W.d120.pS && ms < W.d120.pE) c.rp120 = true; if (ms >= W.d120.pE && ms <= W.d120.nE) c.rn120 = true }
      const yk = monthKey(ms).slice(0, 4)
      if (yk === '2025') y2025.add(key)
      else if (yk === '2026') { y2026.add(key); c.has26 = true }

      // order-level N/R for daily + monthly charts
      const nr = nrOf(f['AUTO N/R'])
      if (ms && ms >= NOW - 60 * DAY) {
        const dk = dayKey(ms); const d = dayNR.get(dk) ?? { n: 0, r: 0 }
        if (nr === 'New') d.n++; else if (nr === 'Repeat') d.r++
        dayNR.set(dk, d)
      }
      if (ms && ms >= sixMonthsAgo) {
        const mk = monthKey(ms); const a = monthAgg.get(mk) ?? { newSum: 0, newCnt: 0, repSum: 0, repCnt: 0, nOrd: 0, rOrd: 0 }
        if (nr === 'New') { a.newSum += price; a.newCnt++; a.nOrd++ }
        else if (nr === 'Repeat') { a.repSum += price; a.repCnt++; a.rOrd++ }
        monthAgg.set(mk, a)
      }
    }
  }

  // ── Customer-level rollups ──
  let total = 0, newM = 0, retention = 0, vip = 0, spendSum = 0, churnCount = 0, inactive90 = 0
  const inactiveList: InactiveCustomer[] = []
  const tagCount: Record<Tag, number> = { New: 0, Repeat: 0, VIP: 0, Dormant: 0, Lost: 0 }
  const tagOf = (c: Cust): Tag => {
    if (c.vip) return 'VIP'
    if (c.lastMs && c.lastMs < oneYearAgo) return 'Lost'
    if (c.lastMs && c.lastMs < ninetyAgo) return 'Dormant'
    return c.orders >= 2 ? 'Repeat' : 'New'
  }
  const custArr = Array.from(map.values())
  for (const c of custArr) {
    total++
    spendSum += c.spend
    if (c.orders >= 2) retention++
    if (c.vip) vip++
    if (c.firstMs !== MAXMS && monthKey(c.firstMs) === nowMonth) newM++
    if (c.lastMs && c.lastMs < oneYearAgo) churnCount++
    if (c.has26 && c.lastMs && c.lastMs < ninetyAgo) {
      inactive90++
      inactiveList.push({ phone: c.phone || '(no phone)', name: c.name || '(no name)', package: c.lastPkg || '—', spend: Math.round(c.spend), lastMs: c.lastMs })
    }
    tagCount[tagOf(c)]++
  }

  const overlapRB = (pKey: keyof Cust, nKey: keyof Cust): RetBucket => {
    let num = 0, denom = 0
    for (const c of custArr) { if (c[pKey]) { denom++; if (c[nKey]) num++ } }
    return { num, denom, rate: denom ? Math.round((num / denom) * 1000) / 10 : 0 }
  }
  let bothYears = 0
  for (const k of Array.from(y2025)) if (y2026.has(k)) bothYears++
  const yearlyRetention = { retained: bothYears, base: y2025.size, rate: y2025.size ? Math.round((bothYears / y2025.size) * 1000) / 10 : 0 }
  const retentionMetrics: RetentionMetrics = {
    d60: overlapRB('p60', 'n60'), d90: overlapRB('p90', 'n90'), d120: overlapRB('p120', 'n120'),
    d365: { num: bothYears, denom: y2025.size, rate: yearlyRetention.rate },
    beauty: { d90: overlapRB('bp90', 'bn90'), d120: overlapRB('bp120', 'bn120') },
    repair: { d90: overlapRB('rp90', 'rn90'), d120: overlapRB('rp120', 'rn120') },
  }

  // byTag (drop empty groups)
  const byTag = (Object.keys(tagCount) as Tag[]).map(tag => ({ tag, count: tagCount[tag] })).filter(t => t.count > 0)

  // newVsRepeatByDay (last 60 days, chronological)
  const newVsRepeatByDay = Array.from(dayNR.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, v]) => ({ date: date.slice(5), new: v.n, repeat: v.r }))

  // monthlyTrend (last 6 months)
  const monthlyTrend = Array.from(monthAgg.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([mk, a]) => ({
      month: mk.slice(5) + '/' + mk.slice(2, 4),
      newAov: a.newCnt ? Math.round(a.newSum / a.newCnt) : 0,
      repeatAov: a.repCnt ? Math.round(a.repSum / a.repCnt) : 0,
      retentionRate: (a.nOrd + a.rOrd) ? Math.round((a.rOrd / (a.nOrd + a.rOrd)) * 1000) / 10 : 0,
    }))
    .slice(-6)

  // top 10 by spend
  const top10: TopCustomer[] = custArr
    .map(c => ({ name: c.name || '(no name)', phone: c.phone || '', tag: tagOf(c), total_orders: c.orders, total_spent: Math.round(c.spend) }))
    .sort((a, b) => b.total_spent - a.total_spent)
    .slice(0, 10)

  return {
    brand,
    total,
    newThisMonth: newM,
    retentionCount: retention,
    retentionRate: total ? Math.round((retention / total) * 1000) / 10 : 0,
    vipCount: vip,
    customerLtv: total ? Math.round(spendSum / total) : 0,
    unique2025: y2025.size,
    unique2026: y2026.size,
    churnCount,
    churnRate: total ? Math.round((churnCount / total) * 100) : 0,
    inactive90,
    inactiveCustomers: inactiveList.sort((a, b) => b.spend - a.spend).slice(0, 500),
    yearlyRetention,
    retentionMetrics,
    byTag,
    newVsRepeatByDay,
    monthlyTrend,
    top10,
    followUps: [],
    asOf: new Date().toISOString(),
  }
}
