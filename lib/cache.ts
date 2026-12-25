import { unstable_cache } from 'next/cache'

// Persistent compute cache (Vercel Data Cache) so the heavy live-from-Lark analytics are
// computed once and reused across requests + serverless instances for `ttl` seconds —
// instead of re-pulling thousands of Lark rows on every tab view.
//
// Safety: if the cached path ever throws (e.g. a caching-layer incompatibility), we fall back
// to computing live, so this can only make things faster or equal — never break a page.
export async function cachedCompute<T>(keyParts: string[], ttlSeconds: number, fn: () => Promise<T>): Promise<T> {
  try {
    return await unstable_cache(fn, keyParts, { revalidate: ttlSeconds })()
  } catch {
    return await fn()
  }
}
