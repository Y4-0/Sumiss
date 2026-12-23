import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import { AnalyzerService, ALLOWED_TAGS } from './analyzer/analyzer.service.js';
import { RateLimitService } from './rate-limit.service.js';
import { sanitizeKeywords, sanitizeSourceName, sanitizeUsername } from './security.js';

export type DateOrder = 'DMY' | 'MDY' | 'YMD';

const WHATSAPP_LINE_REGEX =
  /^(?:\[)?(\d{1,4})([-/.])(\d{1,2})\2(\d{1,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([aApP][mM])?(?:\])?\s*[-]?\s*([^:]+):\s*(.*)/;
const FALLBACK_SENDER_REGEX = /^([A-Za-z0-9~+@._ -]{1,40}):\s+(.+)$/;

export const MAX_MESSAGES_PER_UPLOAD = 5000;
const SUMMARY_TAG_SET = new Set<string>(ALLOWED_TAGS);
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function toStringArray(value: readonly (string | null)[] | null | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string');
}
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
    await this.prisma.db.transaction(async (tx) => {
      await tx.orm.public.Message.where((m) => m.createdAt.lt(cutoff)).deleteAll();
      await tx.orm.public.Summary.where((s) => s.updatedAt.lt(cutoff)).deleteAll();
    });
  }

  async checkDbHealth(): Promise<boolean> {
    await this.prisma.db.query(
      this.prisma.db.raw.sql`SELECT 1 AS ok`.returnsRow({ ok: 'pg/int4@1' }).build(),
    );
    return true;
  }

  getQuotaInfo(ip: string) {
    return {
      geminiConfigured: this.analyzer.isGeminiConfigured(),
      quota: this.rateLimit.getGeminiQuota(ip),
    };
  }

  async getMessages(sessionId: string) {
    const rows = await this.prisma.db.orm.public.Message
      .where({ sessionId })
      .orderBy((m) => m.timestamp.desc())
      .all();

    return rows.map((row) => ({
      ...row,
      tags: toStringArray(row.tags),
      datesExtracted: toStringArray(row.datesExtracted),
    }));
  }

  async getSummary(
    sessionId: string,
    ip: string,
    forceRefresh = false,
    preferredEngine?: string,
  ) {
    const quotaInfo = this.getQuotaInfo(ip);
    const useGemini =
      preferredEngine === 'gemini' && this.analyzer.isGeminiConfigured();
    const requestedEngine = useGemini ? 'gemini' : 'lexical';

    if (!forceRefresh) {
      const cached = await this.prisma.db.orm.public.Summary
        .where({ sessionId })
        .first();
      if (cached && (!preferredEngine || cached.engine === requestedEngine)) {
        return {
          summary: cached.content,
          engineUsed: cached.engine,
          cached: true,
          updatedAt: cached.updatedAt,
          ...quotaInfo,
        };
      }
    }

    const candidates = await this.prisma.db.orm.public.Message
      .where((m) => m.sessionId.eq(sessionId))
      .where((m) => m.score.gt(0))
      .orderBy((m) => m.timestamp.asc())
      .all();

    const messages = candidates
      .map((row) => ({
        ...row,
        tags: toStringArray(row.tags),
        datesExtracted: toStringArray(row.datesExtracted),
      }))
      .filter((m) => m.tags.some((t) => SUMMARY_TAG_SET.has(t)));

    if (messages.length === 0) {
      return {
        summary: 'No messages available to summarize.',
        cached: false,
        engineUsed: requestedEngine,
        ...quotaInfo,
      };
    }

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

      const existing = await this.prisma.db.orm.public.Summary
        .where({ sessionId })
        .first();
      const saved = existing
        ? await this.prisma.db.orm.public.Summary
            .where({ sessionId })
            .updateFirst({ content: summaryText, engine: requestedEngine })
        : await this.prisma.db.orm.public.Summary.create({
            sessionId,
            content: summaryText,
            engine: requestedEngine,
          });

      return {
        summary: saved?.content ?? summaryText,
        cached: false,
        engineUsed: saved?.engine ?? requestedEngine,
        updatedAt: saved?.updatedAt ?? new Date(),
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
    await this.prisma.db.transaction(async (tx) => {
      await tx.orm.public.Message.where({ sessionId, sourceName }).deleteAll();
      await tx.orm.public.Summary.where({ sessionId }).deleteAll();
    });
    return { success: true };
  }

  async deleteSessionData(sessionId: string) {
    await this.prisma.db.transaction(async (tx) => {
      await tx.orm.public.Message.where({ sessionId }).deleteAll();
      await tx.orm.public.Summary.where({ sessionId }).deleteAll();
    });
    return { success: true };
  }

  async processChat(sessionId: string, content: string, rawSourceName: string) {
    const sourceName = sanitizeSourceName(rawSourceName);
    const lines = content.split(/\r?\n/);
    const dateOrder = detectDateOrder(lines);

    let currentMessage = '';
    let currentSender = '';
    let currentTimestamp = new Date();
    let whatsappMatches = 0;

    let rawMessages: { rawText: string; sender: string; timestamp: Date }[] = [];

    const flushRawMessage = () => {
      if (currentMessage.trim()) {
        rawMessages.push({
          rawText: currentMessage.trim(),
          sender: currentSender || 'Unknown',
          timestamp: currentTimestamp,
        });
      }
    };

    for (const rawLine of lines) {
      const line = normalizeLine(rawLine);
      const match = WHATSAPP_LINE_REGEX.exec(line);
      if (match) {
        if (whatsappMatches > 0 || currentMessage.trim()) {
          flushRawMessage();
        }
        whatsappMatches++;
        currentTimestamp = parseWhatsAppDate(match, dateOrder);
        currentSender = match[9].trim().slice(0, 120);
        currentMessage = match[10];
      } else if (whatsappMatches > 0) {
        currentMessage += '\n' + line;
      }
    }
    if (whatsappMatches > 0) {
      flushRawMessage();
    } else {
      // Fallback parser for plain "Sender: message" transcripts (Slack/Discord/notes)
      rawMessages = [];
      let fallbackSender = '';
      let fallbackBody = '';
      let fallbackCount = 0;
      const baseTime = Date.now();

      const flushFallback = () => {
        if (fallbackBody.trim() && fallbackSender) {
          rawMessages.push({
            rawText: fallbackBody.trim(),
            sender: fallbackSender.slice(0, 120),
            // Preserve chronological order with 1s spacing
            timestamp: new Date(baseTime - (lines.length - fallbackCount) * 1000),
          });
        }
      };

      for (let i = 0; i < lines.length; i++) {
        const line = normalizeLine(lines[i]).trim();
        if (!line) continue;
        const m = FALLBACK_SENDER_REGEX.exec(line);
        const candidateSender = m?.[1]?.trim() ?? '';
        const looksLikeUrlOrTime =
          /^(https?|ftp|mailto|\d{1,2})$/i.test(candidateSender);
        if (m && !looksLikeUrlOrTime) {
          flushFallback();
          fallbackSender = candidateSender;
          fallbackBody = m[2];
          fallbackCount = i;
        } else if (fallbackSender) {
          fallbackBody += '\n' + line;
        }
      }
      flushFallback();

      if (rawMessages.length === 0) {
        throw new BadRequestException(
          'Could not detect any chat messages. Upload a WhatsApp .txt/.zip export or paste lines formatted as "Name: message".',
        );
      }
    }

    const totalParsed = rawMessages.length;
    const truncated = totalParsed > MAX_MESSAGES_PER_UPLOAD;
    const cappedMessages = truncated
      ? rawMessages.slice(-MAX_MESSAGES_PER_UPLOAD)
      : rawMessages;

    const messagesToSave = cappedMessages.map((msg) => ({
      id: randomUUID(),
      sessionId,
      rawText: msg.rawText,
      sender: msg.sender,
      timestamp: msg.timestamp,
      isMention: false,
      score: -999,
      tags: [] as string[],
      datesExtracted: [] as string[],
      semanticColor: '#333333',
      sourceName,
      createdAt: new Date(),
    }));

    await this.prisma.db.transaction(async (tx) => {
      await tx.orm.public.Message.where({ sessionId, sourceName }).deleteAll();
      if (messagesToSave.length > 0) {
        const insertChunkSize = 500;
        for (let i = 0; i < messagesToSave.length; i += insertChunkSize) {
          const chunk = messagesToSave.slice(i, i + insertChunkSize);
          await tx.execute(tx.sql.public.Message.insert(chunk).build());
        }
      }
      await tx.orm.public.Summary.where({ sessionId }).deleteAll();
    });

    return {
      success: true,
      count: messagesToSave.length,
      totalParsed,
      truncated,
      maxAllowed: MAX_MESSAGES_PER_UPLOAD,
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
    const messages = await this.prisma.db.orm.public.Message
      .where({ sessionId, sourceName })
      .orderBy((m) => m.timestamp.asc())
      .all();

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
      this.rateLimit.consumeGeminiQuota(ip, chunksNeeded);
    }

    const config = {
      username: sanitizeUsername(rawUsername),
      customKeywords: sanitizeKeywords(rawCustomKeywords),
    };

    let requestsUsed = 0;

    try {
      for (let i = 0; i < messages.length; i += chunkSize) {
        const chunk = messages.slice(i, i + chunkSize);
        const inputs = chunk.map((msg) => ({
          text: msg.rawText,
          timestamp: msg.timestamp,
        }));
        const analyses = useGemini
          ? await this.analyzer.analyzeMessagesBatch(inputs, config)
          : await this.analyzer.analyzeMessagesBatchLexical(inputs, config);

        if (useGemini) requestsUsed++;

        await this.prisma.db.transaction(async (tx) => {
          for (let j = 0; j < chunk.length; j++) {
            const msg = chunk[j];
            const analysis = analyses[j] || {
              isMention: false,
              score: 0,
              tags: [],
              datesExtracted: [],
              semanticColor: '#888888',
            };

            await tx.orm.public.Message
              .where({ id: msg.id })
              .updateFirst({
                isMention: analysis.isMention,
                score: analysis.score,
                tags: analysis.tags,
                datesExtracted: Array.isArray(analysis.datesExtracted)
                  ? analysis.datesExtracted
                  : [],
                semanticColor: analysis.semanticColor,
              });
          }
        });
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
    await this.prisma.db.orm.public.Summary.where({ sessionId }).deleteAll();

    return {
      success: true,
      count: messages.length,
      geminiRequestsUsed: requestsUsed,
      engineUsed: useGemini ? 'gemini' : 'lexical',
      ...this.getQuotaInfo(ip),
    };
  }
}
