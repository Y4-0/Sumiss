import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 10_000;

export interface QuotaStatus {
  used: number;
  limit: number;
  remaining: number;
  resetAt: string;
}

@Injectable()
export class RateLimitService {
  private readonly buckets = new Map<string, Bucket>();
  private lastPruneAt = Date.now();

  private getDefaultGeminiDailyLimit(): number {
    const parsed = parseInt(process.env.GEMINI_DAILY_LIMIT ?? '10', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
  }

  private getNextUtcMidnight(): number {
    const now = new Date();
    return Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 1,
      0,
      0,
      0,
      0,
    );
  }

  private pruneExpired(now: number): void {
    if (now - this.lastPruneAt >= 5 * 60 * 1000 || this.buckets.size >= MAX_BUCKETS / 2) {
      this.lastPruneAt = now;
      for (const [key, bucket] of this.buckets.entries()) {
        if (bucket.resetAt <= now) {
          this.buckets.delete(key);
        }
      }
    }

    // Hard memory cap against spoofed-IP floods: evict oldest entries first
    while (this.buckets.size >= MAX_BUCKETS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  /**
   * Checks and consumes `cost` hits in a fixed time window.
   * Throws HTTP 429 when the limit is exceeded.
   */
  consume(
    key: string,
    limit: number,
    windowMs: number,
    cost = 1,
    errorMessage = 'Rate limit exceeded. Please try again later.',
  ): { remaining: number; resetAt: number; limit: number } {
    const now = Date.now();
    this.pruneExpired(now);

    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
    }

    if (bucket.count + cost > limit) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: errorMessage,
          retryAfter: retryAfterSec,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    bucket.count += cost;
    return {
      limit,
      remaining: Math.max(0, limit - bucket.count),
      resetAt: bucket.resetAt,
    };
  }

  getGeminiQuota(ip: string): QuotaStatus {
    const now = Date.now();
    this.pruneExpired(now);
    const limit = this.getDefaultGeminiDailyLimit();
    const key = `gemini-daily:${ip}`;
    const bucket = this.buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      const resetAt = this.getNextUtcMidnight();
      return {
        used: 0,
        limit,
        remaining: limit,
        resetAt: new Date(resetAt).toISOString(),
      };
    }

    return {
      used: bucket.count,
      limit,
      remaining: Math.max(0, limit - bucket.count),
      resetAt: new Date(bucket.resetAt).toISOString(),
    };
  }

  consumeGeminiQuota(ip: string, cost = 1): QuotaStatus {
    const now = Date.now();
    this.pruneExpired(now);
    const limit = this.getDefaultGeminiDailyLimit();
    const key = `gemini-daily:${ip}`;

    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: this.getNextUtcMidnight() };
      this.buckets.set(key, bucket);
    }

    if (bucket.count + cost > limit) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: `Daily Gemini AI quota reached (${limit} requests/day). Switch to Lexical (Local) mode or try again after reset.`,
          retryAfter: retryAfterSec,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    bucket.count += cost;
    return {
      used: bucket.count,
      limit,
      remaining: Math.max(0, limit - bucket.count),
      resetAt: new Date(bucket.resetAt).toISOString(),
    };
  }

  refundGeminiQuota(ip: string, amount = 1): void {
    if (amount <= 0) return;
    const key = `gemini-daily:${ip}`;
    const bucket = this.buckets.get(key);
    if (!bucket) return;
    bucket.count = Math.max(0, bucket.count - amount);
  }
}
