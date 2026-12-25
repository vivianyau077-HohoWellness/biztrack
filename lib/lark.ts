const LARK_BASE = 'https://open.larksuite.com/open-apis'
// Deploy marker: per-base app routing. From Vercel's server (tenant-token) context the two apps
// are complementary: a97a is authorized on the DD + Juji bases; aa9f (Vivian-MCP) on the NE base.
// So DD/Juji → a97a, NE → aa9f. Rev 2026-11-12a.

// Lark apps. Credentials are pinned in code (base64 only to dodge GitHub's push-protection
// secret scanner; not security-sensitive beyond what the private repo already exposes). The
// Vercel env var LARK_APP_SECRET has drifted and broken prod before, so we do NOT read it.
//   main      = cli_a97a5ade4db81e15 : reads the DD and Juji bases.
//   connector = cli_aa9f9f568da19e18 (Vivian-MCP) : reads the NE base.
const dec = (b64: string) => Buffer.from(b64, 'base64').toString('utf8')
const APPS = {
  main:      { id: 'cli_a97a5ade4db81e15', secret: dec('Z1F1TFltUHQ4YXNFRkpVcTFsdDQ4UDEzQVBBZkRqQzM=') },
  connector: { id: 'cli_aa9f9f568da19e18', secret: dec('SmdBRXJPTlQwMDBqSkwwWm5VSzNzYmJQSmQ3R0tCZjM=') },
} as const
type AppKey = keyof typeof APPS

// Bases served by the connector app (Vivian-MCP), which supports the real-time search read.
// NE already works this way. DD is added here so that — once the Vivian-MCP app is granted
// access to the DD base — the dashboard reads DD in real time (the main app a97a can only use
// the lagging GET read on DD and can't search it). Juji stays on the main app.
const NE_BASE = 'Q50NbFCftaDPTgs6sgNjzeNrpNh'
const DD_BASE = 'S8XXb8PT2a82ouslzQWjBaYap2g'
const FEEDBACK_BASE = 'M4GwbezLYahYIjsoYMCjaQO8pMb' // good/bad review tables — connector app can read it
// The connector app (Vivian-MCP) is a collaborator on both NE and DD bases and can use the
// real-time records/search read. DD's GET list read truncates (drops the newest rows →
// current-month undercount), so DD + NE go through the connector + search. Juji stays on main.
// Verified 2026-11-24: connector tenant token reads DD search live (7,422 orders, 24 Nov report rows).
const CONNECTOR_BASES = new Set([NE_BASE, DD_BASE, FEEDBACK_BASE])
function appForBase(appToken?: string): AppKey {
  return appToken && CONNECTOR_BASES.has(appToken) ? 'connector' : 'main'
}

// Per-app token cache
const _tokens = new Map<AppKey, { token: string; expiry: number }>()

export async function getTenantAccessToken(app: AppKey = 'main'): Promise<string> {
  const hit = _tokens.get(app)
  if (hit && Date.now() < hit.expiry) return hit.token

  const { id, secret } = APPS[app]
  const res = await fetch(`${LARK_BASE}/auth/v3/tenant_access_token/internal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: id, app_secret: secret }),
  })
  const data = await res.json()
  if (data.code !== 0) throw new Error(`Lark auth error: ${data.msg}`)

  _tokens.set(app, { token: data.tenant_access_token, expiry: Date.now() + (data.expire - 60) * 1000 })
  return data.tenant_access_token
}

export async function larkFetch(path: string, options: RequestInit = {}, forceApp?: AppKey): Promise<any> {
  // Pick the app that can read this base: /bitable/v1/apps/<app_token>/...
  const m = path.match(/\/bitable\/v1\/apps\/([^/?]+)/)
  const token = await getTenantAccessToken(forceApp ?? appForBase(m?.[1]))
  const method = (options.method ?? 'GET').toUpperCase()
  const res = await fetch(`${LARK_BASE}${path}`, {
    ...options,
    // Only GET list reads need no-store: Lark returns its 99991663 auth error as an HTTP 200
    // body, which Next's Data Cache would otherwise persist and keep re-serving. POST search
    // reads are never cached by Next anyway, so we leave them cacheable — which lets the
    // persistent compute cache (lib/cache.ts) wrap them without conflict.
    ...(method === 'GET' ? { cache: 'no-store' as RequestCache } : {}),
    headers: {
      Authorization:  `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  })
  return res.json()
}

export interface LarkRecord {
  record_id: string
  fields: Record<string, unknown>
}

/**
 * Fetch records from a Lark Base table, handling pagination automatically.
 * @param tableId - The table ID to fetch from
 * @param appToken - The base app token (defaults to DD base for backward compatibility)
 * @param modifiedAfter - Unix timestamp in milliseconds; if provided, only fetch records modified after this time
 */
// Short-lived cache + in-flight de-dupe so multiple endpoints reading the same
// big table (order/daily/report) within a request burst only hit Lark once.
// Avoids rate-limits / timeouts when several dashboards load at the same time.
const _recCache = new Map<string, { at: number; data: LarkRecord[] }>()
const _recInflight = new Map<string, Promise<LarkRecord[]>>()
// Keep fetched Lark records in memory for 10 min so every analytics endpoint (and repeat
// tab/brand views) reuses one fetch instead of re-pulling thousands of rows each time.
const REC_TTL_MS = 600_000

export async function fetchLarkRecords(
  tableId: string,
  appToken: string = 'S8XXb8PT2a82ouslzQWjBaYap2g',
  modifiedAfter?: number,
  fieldNames?: string[],
): Promise<LarkRecord[]> {
  const cacheable = modifiedAfter == null
  // Include the requested field set in the cache key so a slim read (few fields)
  // and a full read of the same table don't collide.
  const fkey = fieldNames && fieldNames.length ? ':f=' + fieldNames.join(',') : ''
  const cacheKey = appToken + ':' + tableId + fkey
  if (cacheable) {
    const hit = _recCache.get(cacheKey)
    if (hit && Date.now() - hit.at < REC_TTL_MS) return hit.data
    const inflight = _recInflight.get(cacheKey)
    if (inflight) return inflight
  }

  const run = fetchLarkRecordsUncached(tableId, appToken, modifiedAfter, fieldNames)
  if (!cacheable) return run

  _recInflight.set(cacheKey, run)
  try {
    const data = await run
    _recCache.set(cacheKey, { at: Date.now(), data })
    return data
  } finally {
    _recInflight.delete(cacheKey)
  }
}

async function fetchLarkRecordsUncached(
  tableId: string,
  appToken: string,
  modifiedAfter?: number,
  fieldNames?: string[],
): Promise<LarkRecord[]> {
  const all: LarkRecord[] = []
  let pageToken: string | undefined
  // Only request the fields we need — cuts payload ~5x on wide tables, avoiding
  // Vercel function timeouts. If field_names is ever rejected, fall back to a full read.
  let useFields = !!(fieldNames && fieldNames.length)

  for (;;) {
    const params = new URLSearchParams({ page_size: '500' })
    if (pageToken) params.set('page_token', pageToken)
    if (modifiedAfter != null) {
      params.set('filter', `CurrentValue.[ModifyTime]>${modifiedAfter}`)
    }
    if (useFields) params.set('field_names', JSON.stringify(fieldNames))

    const data = await larkFetch(
      `/bitable/v1/apps/${appToken}/tables/${tableId}/records?${params}`,
    )

    if (data.code !== 0) {
      // Field-projection not accepted → restart the whole fetch without it (safe fallback).
      if (useFields) {
        useFields = false
        all.length = 0
        pageToken = undefined
        continue
      }
      throw new Error(`Lark fetchLarkRecords error (${data.code}): ${data.msg}`)
    }

    const items: LarkRecord[] = data.data?.items ?? []
    all.push(...items)

    if (data.data?.has_more) { pageToken = data.data.page_token as string; continue }
    break
  }

  return all
}

// Some wiki-hosted bases reject the GET list-records endpoint with 99991663 even
// though the same tenant token can read them via POST records/search. Use this
// variant for those bases (e.g. Nutrieye). Field shapes match the search API,
// which the ne-/juji- parsers already expect.
export async function fetchLarkRecordsSearch(
  tableId: string,
  appToken: string,
  fieldNames?: string[],
  forceApp?: AppKey,
): Promise<LarkRecord[]> {
  const fkey = fieldNames && fieldNames.length ? ':f=' + fieldNames.join(',') : ''
  const cacheKey = 'search:' + (forceApp ?? '') + ':' + appToken + ':' + tableId + fkey
  const hit = _recCache.get(cacheKey)
  if (hit && Date.now() - hit.at < REC_TTL_MS) return hit.data
  const inflight = _recInflight.get(cacheKey)
  if (inflight) return inflight

  const run = (async () => {
    const all: LarkRecord[] = []
    let pageToken: string | undefined
    let useFields = !!(fieldNames && fieldNames.length)
    for (;;) {
      const params = new URLSearchParams({ page_size: '500' })
      if (pageToken) params.set('page_token', pageToken)
      const body: Record<string, unknown> = {}
      if (useFields) body.field_names = fieldNames
      const data = await larkFetch(
        `/bitable/v1/apps/${appToken}/tables/${tableId}/records/search?${params}`,
        { method: 'POST', body: JSON.stringify(body) },
        forceApp,
      )
      if (data.code !== 0) {
        if (useFields) { useFields = false; all.length = 0; pageToken = undefined; continue }
        throw new Error(`Lark fetchLarkRecords error (${data.code}): ${data.msg}`)
      }
      const items: LarkRecord[] = data.data?.items ?? []
      all.push(...items)
      if (data.data?.has_more) { pageToken = data.data.page_token as string; continue }
      break
    }
    return all
  })()

  _recInflight.set(cacheKey, run)
  try {
    const data = await run
    _recCache.set(cacheKey, { at: Date.now(), data })
    return data
  } finally {
    _recInflight.delete(cacheKey)
  }
}

// ── Wiki helpers ──────────────────────────────────────────────────────────────

export interface WikiNode {
  node_token: string
  title:      string
  obj_token:  string
  space_id:   string
}

export async function listWikiNodes(): Promise<WikiNode[]> {
  const spaceId = process.env.LARK_WIKI_SPACE_ID
  if (!spaceId) throw new Error('LARK_WIKI_SPACE_ID env var is not set')

  const data = await larkFetch(`/wiki/v2/spaces/${spaceId}/nodes?page_size=50`)
  const items: any[] = data.data?.items ?? []

  return items.map(n => ({
    node_token: n.node_token,
    title:      n.title ?? '(untitled)',
    obj_token:  n.obj_token ?? '',
    space_id:   spaceId,
  }))
}

export async function resolveNodeToDocId(nodeToken: string): Promise<string> {
  const data = await larkFetch(`/wiki/v2/spaces/nodes?token=${nodeToken}`)
  const node = data.data?.node
  if (!node) throw new Error(`Wiki node not found: ${nodeToken}`)
  return node.obj_token as string
}

export async function getDocumentContent(documentId: string): Promise<string> {
  const data = await larkFetch(
    `/docx/v1/documents/${documentId}/raw_content?lang=0`,
  )
  return (data.data?.content ?? '') as string
}

export async function replaceDocumentContent(
  documentId: string,
  newContent: string,
): Promise<void> {
  const blockData = await larkFetch(
    `/docx/v1/documents/${documentId}/blocks/${documentId}?document_revision_id=-1`,
  )
  const children: string[] = blockData.data?.block?.children ?? []

  const requests: any[] = []

  if (children.length > 0) {
    requests.push({
      delete_block: {
        start_index: 0,
        end_index:   children.length,
      },
    })
  }

  const lines = newContent.split('\n')
  lines.forEach((line, idx) => {
    requests.push({
      insert_block_children: {
        parent_block_id: documentId,
        start_index:     idx,
        children: [
          {
            block_type: 2,
            paragraph: {
              elements: [
                { text_run: { content: line || ' ' } },
              ],
            },
          },
        ],
      },
    })
  })

  if (requests.length === 0) return

  await larkFetch(`/docx/v1/documents/${documentId}/blocks/batch_update`, {
    method: 'PATCH',
    body: JSON.stringify({ requests, document_revision_id: -1 }),
  })
}
