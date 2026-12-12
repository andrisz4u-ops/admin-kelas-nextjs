import { prisma } from "@/lib/prisma"

interface RateLimitRecord {
    count: number
    resetTime: number
}

export interface RateLimitResult {
    success: boolean
    limit: number
    remaining: number
    reset: number
}

const MAX_CACHE_ENTRIES = 5000

// In-memory bounded LRU / sliding window cache
const ipCache = new Map<string, RateLimitRecord>()

// Cleanup interval every 5 minutes to prevent memory leaks (unref so CLI/tests exit cleanly)
if (typeof setInterval !== "undefined") {
    const timer = setInterval(() => {
        const now = Date.now()
        for (const [key, record] of ipCache.entries()) {
            if (now > record.resetTime) {
                ipCache.delete(key)
            }
        }
    }, 5 * 60 * 1000)
    if (typeof timer === "object" && timer !== null && "unref" in timer && typeof timer.unref === "function") {
        timer.unref()
    }
}

export interface RateLimitOptions {
    intervalMs: number // window duration in ms
    maxRequests: number // max allowed requests within window
}

function evictIfNeeded(now: number) {
    if (ipCache.size < MAX_CACHE_ENTRIES) return
    // First sweep expired entries
    for (const [k, rec] of ipCache.entries()) {
        if (now > rec.resetTime) {
            ipCache.delete(k)
        }
    }
    // If still at/above cap, evict oldest entries (Map preserves insertion order)
    while (ipCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = ipCache.keys().next().value
        if (oldestKey === undefined) break
        ipCache.delete(oldestKey)
    }
}

export function rateLimit(
    identifier: string,
    options: RateLimitOptions = { intervalMs: 60 * 1000, maxRequests: 30 }
): RateLimitResult {
    const now = Date.now()
    const record = ipCache.get(identifier)

    if (!record || now > record.resetTime) {
        if (record) {
            ipCache.delete(identifier)
        } else {
            evictIfNeeded(now)
        }
        ipCache.set(identifier, {
            count: 1,
            resetTime: now + options.intervalMs,
        })
        return {
            success: true,
            limit: options.maxRequests,
            remaining: options.maxRequests - 1,
            reset: Math.ceil((now + options.intervalMs) / 1000),
        }
    }

    // Refresh LRU recency on hit
    ipCache.delete(identifier)
    ipCache.set(identifier, record)

    if (record.count >= options.maxRequests) {
        return {
            success: false,
            limit: options.maxRequests,
            remaining: 0,
            reset: Math.ceil(record.resetTime / 1000),
        }
    }

    record.count += 1
    return {
        success: true,
        limit: options.maxRequests,
        remaining: options.maxRequests - record.count,
        reset: Math.ceil(record.resetTime / 1000),
    }
}

/**
 * Distributed PostgreSQL-backed rate limiter via atomic upsert on "RateLimitBucket".
 * Gracefully falls back to bounded in-memory `rateLimit` if DB is unavailable or mocked.
 */
export async function rateLimitDistributed(
    key: string,
    limit: number,
    windowMs: number
): Promise<RateLimitResult> {
    try {
        if (typeof prisma?.$queryRaw !== "function") {
            return rateLimit(key, { maxRequests: limit, intervalMs: windowMs })
        }

        const now = new Date()
        const nextReset = new Date(now.getTime() + windowMs)

        const rows = await prisma.$queryRaw<Array<{ count: number | bigint; resetAt: Date | string }>>`
            INSERT INTO "RateLimitBucket" ("key", "count", "resetAt", "updatedAt")
            VALUES (${key}, 1, ${nextReset}, ${now})
            ON CONFLICT ("key") DO UPDATE SET
              "count" = CASE WHEN "RateLimitBucket"."resetAt" <= ${now} THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
              "resetAt" = CASE WHEN "RateLimitBucket"."resetAt" <= ${now} THEN ${nextReset} ELSE "RateLimitBucket"."resetAt" END,
              "updatedAt" = ${now}
            RETURNING "count", "resetAt"
        `

        if (!Array.isArray(rows) || rows.length === 0 || rows[0] == null) {
            return rateLimit(key, { maxRequests: limit, intervalMs: windowMs })
        }

        const count = Number(rows[0].count)
        const resetDate = rows[0].resetAt instanceof Date ? rows[0].resetAt : new Date(rows[0].resetAt)
        if (!Number.isFinite(count) || Number.isNaN(resetDate.getTime())) {
            return rateLimit(key, { maxRequests: limit, intervalMs: windowMs })
        }

        return {
            success: count <= limit,
            limit,
            remaining: Math.max(0, limit - count),
            reset: Math.ceil(resetDate.getTime() / 1000),
        }
    } catch {
        return rateLimit(key, { maxRequests: limit, intervalMs: windowMs })
    }
}

export function getClientIp(req: Request): string {
    const forwarded = req.headers.get("x-forwarded-for")
    if (forwarded) {
        return forwarded.split(",")[0].trim()
    }
    const realIp = req.headers.get("x-real-ip")
    if (realIp) {
        return realIp.trim()
    }
    return "127.0.0.1"
}
