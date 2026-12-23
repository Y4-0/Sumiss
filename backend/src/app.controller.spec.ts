import { deflateRawSync } from 'node:zlib';
import { BadRequestException, HttpException } from '@nestjs/common';
import { AnalyzerService } from './analyzer/analyzer.service.js';
import {
  AppService,
  MAX_MESSAGES_PER_UPLOAD,
  detectDateOrder,
  parseWhatsAppDate,
} from './app.service.js';
import { RateLimitService } from './rate-limit.service.js';
import { extractChatTextFromZip, validateUtf8Text } from './zip-utils.js';

const WHATSAPP_REGEX =
  /^(?:\[)?(\d{1,4})([-/.])(\d{1,2})\2(\d{1,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([aApP][mM])?(?:\])?\s*[-]?\s*([^:]+):\s*(.*)/;

function makeZip(
  entries: { name: string; data: string | Buffer; method?: number; flags?: number }[],
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const { name, data, method = 8, flags = 0 } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.from(data);
    const compBuf = method === 8 ? deflateRawSync(rawBuf) : rawBuf;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(compBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    localParts.push(local, nameBuf, compBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(compBuf.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + compBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

describe('WhatsApp date parsing', () => {
  it('detects MDY (US) exports and parses 12-hour AM/PM correctly', () => {
    const lines = [
      '03/15/2026, 2:30 PM - Alice: Hello',
      '03/05/2026, 12:05 AM - Bob: Midnight',
    ];
    expect(detectDateOrder(lines)).toBe('MDY');
    const m1 = WHATSAPP_REGEX.exec(lines[0])!;
    const d1 = parseWhatsAppDate(m1, 'MDY');
    expect([d1.getFullYear(), d1.getMonth() + 1, d1.getDate(), d1.getHours(), d1.getMinutes()]).toEqual([
      2026, 3, 15, 14, 30,
    ]);
    const m2 = WHATSAPP_REGEX.exec(lines[1])!;
    const d2 = parseWhatsAppDate(m2, 'MDY');
    expect([d2.getFullYear(), d2.getMonth() + 1, d2.getDate(), d2.getHours(), d2.getMinutes()]).toEqual([
      2026, 3, 5, 0, 5,
    ]);
  });

  it('detects DMY (EU/IN) exports and dot separators', () => {
    const lines = ['15/03/2026, 14:30 - Alice: Hello', '05/03/2026, 09:00 - Bob: Hi'];
    expect(detectDateOrder(lines)).toBe('DMY');
    const d = parseWhatsAppDate(WHATSAPP_REGEX.exec(lines[0])!, 'DMY');
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate()]).toEqual([2026, 3, 15]);
    expect(detectDateOrder(['15.03.2026, 14:30 - Anna: Hallo'])).toBe('DMY');
  });

  it('detects ISO YMD exports with optional seconds', () => {
    const lines = ['[2026-03-15, 09:05:45] Alice: ISO test'];
    expect(detectDateOrder(lines)).toBe('YMD');
    const d = parseWhatsAppDate(WHATSAPP_REGEX.exec(lines[0])!, 'YMD');
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getSeconds()]).toEqual([
      2026, 3, 15, 45,
    ]);
  });
});

describe('zip-utils', () => {
  it('prefers _chat.txt and ignores __MACOSX entries', () => {
    const zip = makeZip([
      { name: '__MACOSX/._chat.txt', data: 'junk', method: 0 },
      { name: 'notes.txt', data: 'other file' },
      { name: '_chat.txt', data: '[12/22/2026, 9:00 AM] Alex: Real export' },
    ]);
    const extracted = extractChatTextFromZip(zip);
    expect(extracted.entryName).toBe('_chat.txt');
    expect(extracted.content).toContain('Real export');
  });

  it('rejects encrypted archives, >2 MB zip bombs, and binary NUL bytes', () => {
    const encrypted = makeZip([{ name: '_chat.txt', data: 'secret', flags: 1 }]);
    expect(() => extractChatTextFromZip(encrypted)).toThrow(/Encrypted/i);

    const bomb = makeZip([{ name: '_chat.txt', data: Buffer.alloc(2 * 1024 * 1024 + 100, 0x41) }]);
    expect(() => extractChatTextFromZip(bomb)).toThrow(/2 MB/i);

    expect(() => validateUtf8Text(Buffer.from([0x61, 0x00, 0x62]))).toThrow(/binary/i);
  });
});

describe('RateLimitService', () => {
  it('enforces fixed-window limits and refunds daily Gemini quota', () => {
    const limiter = new RateLimitService();
    limiter.consume('ip:1', 2, 60_000);
    limiter.consume('ip:1', 2, 60_000);
    expect(() => limiter.consume('ip:1', 2, 60_000)).toThrow(HttpException);

    const before = limiter.getGeminiQuota('1.2.3.4').limit;
    limiter.consumeGeminiQuota('1.2.3.4', 2);
    expect(limiter.getGeminiQuota('1.2.3.4').remaining).toBe(before - 2);
    limiter.refundGeminiQuota('1.2.3.4', 1);
    expect(limiter.getGeminiQuota('1.2.3.4').remaining).toBe(before - 1);
  });
});

describe('AnalyzerService (Lexical)', () => {
  const analyzer = new AnalyzerService();

  it('filters invite spam, caps @other messages, prioritizes custom keywords, and anchors dates', async () => {
    const results = await analyzer.analyzeMessagesBatchLexical(
      [
        {
          text: 'Follow this link to join my WhatsApp group: https://chat.whatsapp.com/ABC123',
          timestamp: '2026-11-24T10:00:00.000Z',
        },
        {
          text: 'Hey @Rahul please review the PR before tomorrow at 5 PM',
          timestamp: '2026-11-24T10:00:00.000Z',
        },
        {
          text: 'Schedule for upcoming exams posted tomorrow',
          timestamp: '2026-11-12T06:00:00.000Z',
        },
        {
          text: 'Can someone download the updated PDF?',
          timestamp: '2026-11-12T06:00:00.000Z',
        },
      ],
      { username: 'Alex', customKeywords: ['exam'] },
    );

    expect(results[0].score).toBe(-100);
    expect(results[1].score).toBeLessThanOrEqual(10);
    expect(results[2].tags).toContain('CustomKeyword');
    expect(results[2].score).toBeGreaterThanOrEqual(50);
    expect(results[2].datesExtracted[0]).toMatch(/^2026-11-13/);
    expect(results[3].tags).not.toContain('Urgent');
  });
});

describe('AppService processChat', () => {
  const makeService = () => {
    const mockCollection = () => ({
      where: () => ({
        deleteAll: async () => undefined,
      }),
    });
    const txMock = {
      orm: {
        public: {
          Message: mockCollection(),
          Summary: mockCollection(),
        },
      },
      sql: {
        public: {
          Message: {
            insert: () => ({ build: () => ({}) }),
          },
        },
      },
      execute: async () => ({ affectedRows: 0 }),
    };
    const prismaMock: any = {
      db: {
        transaction: async (fn: (tx: typeof txMock) => Promise<void>) => fn(txMock),
      },
    };
    return new AppService(prismaMock, new AnalyzerService(), new RateLimitService());
  };

  it('supports fallback Sender: message transcripts and rejects unstructured prose', async () => {
    const svc = makeService();
    const res = await svc.processChat(
      'system-test-session-1234',
      'Alice: Standup moved to 11 AM\nBob: Sounds good, I will update the deck',
      'notes.txt',
    );
    expect(res.count).toBe(2);
    expect(res.truncated).toBe(false);

    await expect(
      svc.processChat('system-test-session-1234', 'just a random paragraph with no senders', 'bad.txt'),
    ).rejects.toThrow(BadRequestException);
  });

  it('caps huge uploads at MAX_MESSAGES_PER_UPLOAD and flags truncated=true', async () => {
    const svc = makeService();
    const manyLines = Array.from(
      { length: MAX_MESSAGES_PER_UPLOAD + 12 },
      (_, i) => `[12/20/2026, 9:00 AM] User: msg ${i}`,
    ).join('\n');
    const res = await svc.processChat('system-test-session-1234', manyLines, 'huge.txt');
    expect(res.count).toBe(MAX_MESSAGES_PER_UPLOAD);
    expect(res.totalParsed).toBe(MAX_MESSAGES_PER_UPLOAD + 12);
    expect(res.truncated).toBe(true);
  });
});
