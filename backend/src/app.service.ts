import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import { AnalyzerService, ALLOWED_TAGS } from './analyzer/analyzer.service.js';
import { RateLimitService } from './rate-limit.service.js';
import { sanitizeKeywords, sanitizeSourceName, sanitizeUsername } from './security.js';

export type DateOrder = 'DMY' | 'MDY' | 'YMD';

const WHATSAPP_LINE_REGEX =
  /^(?:\[)?(\d{1,4})([-/.])(\d{1,2})\2(\d{1,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([aApP][mM])?(?:\])?\s*[-]?\s*([^:]+):\s*(.*)/;

const SUMMARY_TAGS = [...ALLOWED_TAGS];
const DEFAULT_CUSTOM_KEYWORDS = ['deployment', 'bug', 'urgent', 'release'];
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

function normalizeLine(line: string): string {
  return line
    .replace(/^\uFEFF/, '')
    .replace(/^[\u200E\u200F]+/, '')
    .replace(/[\u00A0\u202F]/g, ' ');
}

function buildValidDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): Date | null {
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }
  const date = new Date(year, month - 1, day, hour, minute, second);
  if (
    isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export function detectDateOrder(lines: string[]): DateOrder {
  let hasDmyClue = false;
  let hasMdyClue = false;
  let hasDotSeparator = false;

  for (const rawLine of lines) {
    const match = WHATSAPP_LINE_REGEX.exec(normalizeLine(rawLine));
    if (!match) continue;

    const [, part1, sep, part2] = match;
    if (part1.length === 4) {
      return 'YMD';
    }
    if (sep === '.') {
      hasDotSeparator = true;
    }

    const n1 = parseInt(part1, 10);
    const n2 = parseInt(part2, 10);
    if (n1 > 12 && n2 <= 12) hasDmyClue = true;
    if (n2 > 12 && n1 <= 12) hasMdyClue = true;
  }

  if (hasMdyClue && !hasDmyClue) return 'MDY';
  if (hasDmyClue && !hasMdyClue) return 'DMY';
  if (hasDotSeparator) return 'DMY';
  return 'DMY';
}

export function parseWhatsAppDate(match: RegExpExecArray, dateOrder: DateOrder): Date {
  const [, part1, , part2, part3, hourStr, minStr, secStr, ampm] = match;

  let hour = parseInt(hourStr, 10);
  const minute = parseInt(minStr, 10);
  const second = secStr ? parseInt(secStr, 10) : 0;

  if (ampm) {
    const upper = ampm.toUpperCase();
    if (upper === 'PM' && hour < 12) hour += 12;
    if (upper === 'AM' && hour === 12) hour = 0;
  }

  const expandYear = (y: number, raw: string) =>
    raw.length <= 2 ? (y < 70 ? 2000 + y : 1900 + y) : y;

  const n1 = parseInt(part1, 10);
  const n2 = parseInt(part2, 10);
  const n3 = parseInt(part3, 10);

  if (part1.length === 4 || dateOrder === 'YMD') {
    const isoDate = buildValidDate(expandYear(n1, part1), n2, n3, hour, minute, second);
    return isoDate ?? new Date();
  }

  const year = expandYear(n3, part3);
  const primary =
    dateOrder === 'MDY'
      ? buildValidDate(year, n1, n2, hour, minute, second)
      : buildValidDate(year, n2, n1, hour, minute, second);
  if (primary) return primary;

  const fallback =
    dateOrder === 'MDY'
      ? buildValidDate(year, n2, n1, hour, minute, second)
      : buildValidDate(year, n1, n2, hour, minute, second);
  return fallback ?? new Date();
}

@Injectable()
export class AppService implements OnModuleInit, OnModuleDestroy {
  private cleanupTimer?: NodeJS.Timeout;

  constructor(
    private prisma: PrismaService,
    private analyzer: AnalyzerService,
    private rateLimit: RateLimitService,
  ) {}

  onModuleInit() {
    this.cleanupExpiredSessions().catch((err) => {
      console.error('Initial session cleanup failed:', err?.message || err);
    });
    this.cleanupTimer = setInterval(() => {
      this.cleanupExpiredSessions().catch((err) => {
        console.error('Scheduled session cleanup failed:', err?.message || err);
      });
    }, CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref();
  }

  onModuleDestroy() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
    }
  }

  async cleanupExpiredSessions() {
    const cutoff = new Date(Date.now() - SESSION_TTL_MS);
    await this.prisma.$transaction([
      this.prisma.message.deleteMany({
        where: { createdAt: { lt: cutoff } },
      }),
      this.prisma.summary.deleteMany({
        where: { updatedAt: { lt: cutoff } },
      }),
    ]);
  }

  getQuotaInfo(ip: string) {
    return {
      geminiConfigured: this.analyzer.isGeminiConfigured(),
      quota: this.rateLimit.getGeminiQuota(ip),
    };
  }

  async getMessages(sessionId: string) {
    return this.prisma.message.findMany({
      where: { sessionId },
      orderBy: { timestamp: 'desc' },
    });
  }

  async getSummary(
    sessionId: string,
    ip: string,
    forceRefresh = false,
    preferredEngine?: string,
  ) {
    const quotaInfo = this.getQuotaInfo(ip);

    if (!forceRefresh) {
      const cached = await this.prisma.summary.findUnique({
        where: { sessionId },
      });
      if (cached) {
        return {
          summary: cached.content,
          cached: true,
          updatedAt: cached.updatedAt,
          ...quotaInfo,
        };
      }
    }

    const messages = await this.prisma.message.findMany({
      where: {
        sessionId,
        score: { gt: 0 },
        tags: {
          hasSome: SUMMARY_TAGS,
        },
      },
      orderBy: { timestamp: 'asc' },
    });

    if (messages.length === 0) {
      return {
        summary: 'No messages available to summarize.',
        cached: false,
        ...quotaInfo,
      };
    }

    const useGemini =
      preferredEngine === 'gemini' && this.analyzer.isGeminiConfigured();
    let consumedGemini = false;

    try {
      let summaryText: string;
      let updatedQuota = quotaInfo.quota;

      if (useGemini) {
        updatedQuota = this.rateLimit.consumeGeminiQuota(ip, 1);
        consumedGemini = true;
        summaryText = await this.analyzer.generateSummary(messages);
      } else {
        summaryText = this.analyzer.generateSummaryLexical(messages);
      }

      const saved = await this.prisma.summary.upsert({
        where: { sessionId },
        create: { sessionId, content: summaryText },
        update: { content: summaryText },
      });

      return {
        summary: saved.content,
        cached: false,
        engineUsed: useGemini ? 'gemini' : 'lexical',
        updatedAt: saved.updatedAt,
        geminiConfigured: quotaInfo.geminiConfigured,
        quota: updatedQuota,
      };
    } catch (e: any) {
      if (e?.getStatus?.() === 429) throw e;
      if (consumedGemini) {
        this.rateLimit.refundGeminiQuota(ip, 1);
      }
      console.error(e?.message || e);
      return {
        summary: 'An error occurred while generating the summary.',
        cached: false,
        error: true,
        ...this.getQuotaInfo(ip),
      };
    }
  }

  async deleteSource(sessionId: string, rawSourceName: string) {
    const sourceName = sanitizeSourceName(rawSourceName);
    await this.prisma.$transaction([
      this.prisma.message.deleteMany({
        where: { sessionId, sourceName },
      }),
      this.prisma.summary.deleteMany({
        where: { sessionId },
      }),
    ]);
    return { success: true };
  }

  async deleteSessionData(sessionId: string) {
    await this.prisma.$transaction([
      this.prisma.message.deleteMany({ where: { sessionId } }),
      this.prisma.summary.deleteMany({ where: { sessionId } }),
    ]);
    return { success: true };
  }

  async processChat(sessionId: string, content: string, rawSourceName: string) {
    const sourceName = sanitizeSourceName(rawSourceName);
    const lines = content.split(/\r?\n/);
    const dateOrder = detectDateOrder(lines);

    let currentMessage = '';
    let currentSender = '';
    let currentTimestamp = new Date();

    const rawMessages: { rawText: string; sender: string; timestamp: Date }[] = [];

    const flushRawMessage = () => {
      if (currentMessage.trim()) {
        rawMessages.push({
          rawText: currentMessage,
          sender: currentSender || 'Unknown',
          timestamp: currentTimestamp,
        });
      }
    };

    for (const rawLine of lines) {
      const line = normalizeLine(rawLine);
      const match = WHATSAPP_LINE_REGEX.exec(line);
      if (match) {
        flushRawMessage();
        currentTimestamp = parseWhatsAppDate(match, dateOrder);
        currentSender = match[9].trim().slice(0, 120);
        currentMessage = match[10];
      } else {
        currentMessage += '\n' + line;
      }
    }
    flushRawMessage();

    const messagesToSave = rawMessages.map((msg) => ({
      sessionId,
      rawText: msg.rawText,
      sender: msg.sender,
      timestamp: msg.timestamp,
      isMention: false,
      score: -999,
      tags: [],
      datesExtracted: [],
      semanticColor: '#333333',
      sourceName,
    }));

    const ops: any[] = [
      this.prisma.message.deleteMany({ where: { sessionId, sourceName } }),
    ];
    if (messagesToSave.length > 0) {
      ops.push(this.prisma.message.createMany({ data: messagesToSave }));
    }
    ops.push(this.prisma.summary.deleteMany({ where: { sessionId } }));

    await this.prisma.$transaction(ops);

    return {
      success: true,
      count: messagesToSave.length,
      sourceName,
    };
  }

  async analyzeSource(
    sessionId: string,
    ip: string,
    rawSourceName: string,
    engine?: string,
    rawUsername?: string,
    rawCustomKeywords?: unknown,
  ) {
    const sourceName = sanitizeSourceName(rawSourceName);
    const messages = await this.prisma.message.findMany({
      where: { sessionId, sourceName },
      orderBy: { timestamp: 'asc' },
    });

    if (messages.length === 0) {
      return {
        success: true,
        count: 0,
        geminiRequestsUsed: 0,
        ...this.getQuotaInfo(ip),
      };
    }

    const useGemini = engine === 'gemini';
    const chunkSize = 100;
    const chunksNeeded = Math.ceil(messages.length / chunkSize);

    if (useGemini) {
      if (!this.analyzer.isGeminiConfigured()) {
        throw new Error(
          'Gemini AI is not configured on this server. Please use Lexical (Local) mode.',
        );
      }
      // Enforce daily Gemini quota before sending any LLM requests
      this.rateLimit.consumeGeminiQuota(ip, chunksNeeded);
    }

    const config = {
      username: sanitizeUsername(rawUsername),
      customKeywords:
        rawCustomKeywords === undefined
          ? DEFAULT_CUSTOM_KEYWORDS
          : sanitizeKeywords(rawCustomKeywords),
    };

    let requestsUsed = 0;

    try {
      for (let i = 0; i < messages.length; i += chunkSize) {
        const chunk = messages.slice(i, i + chunkSize);
        const analyses = useGemini
          ? await this.analyzer.analyzeMessagesBatch(
              chunk.map((msg) => msg.rawText),
              config,
            )
          : await this.analyzer.analyzeMessagesBatchLexical(
              chunk.map((msg) => msg.rawText),
              config,
            );

        if (useGemini) requestsUsed++;

        const updates = chunk.map((msg, j) => {
          const analysis = analyses[j] || {
            isMention: false,
            score: 0,
            tags: [],
            datesExtracted: [],
            semanticColor: '#888888',
          };

          return this.prisma.message.update({
            where: { id: msg.id },
            data: {
              isMention: analysis.isMention,
              score: analysis.score,
              tags: analysis.tags,
              datesExtracted: Array.isArray(analysis.datesExtracted)
                ? analysis.datesExtracted
                : [],
              semanticColor: analysis.semanticColor,
            },
          });
        });

        await this.prisma.$transaction(updates);
      }
    } catch (err) {
      if (useGemini) {
        const unused = Math.max(0, chunksNeeded - requestsUsed);
        if (unused > 0) {
          this.rateLimit.refundGeminiQuota(ip, unused);
        }
      }
      throw err;
    }

    // Invalidate cached summary so the next GET /summary reflects fresh analysis
    await this.prisma.summary.deleteMany({
      where: { sessionId },
    });

    return {
      success: true,
      count: messages.length,
      geminiRequestsUsed: requestsUsed,
      engineUsed: useGemini ? 'gemini' : 'lexical',
      ...this.getQuotaInfo(ip),
    };
  }
}
