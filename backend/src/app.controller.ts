import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { AppService } from './app.service.js';
import { RateLimitService } from './rate-limit.service.js';
import { getClientIp, resolveSessionId, sanitizeSourceName } from './security.js';
import {
  extractChatTextFromZip,
  MAX_UPLOAD_BYTES,
  validateUtf8Text,
} from './zip-utils.js';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

interface UploadedChatFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly rateLimit: RateLimitService,
  ) {}

  @Get('health')
  health() {
    return { status: 'ok' };
  }

  @Get('health/ready')
  async healthReady() {
    try {
      await this.appService.checkDbHealth();
      return { status: 'ready', db: 'up' };
    } catch {
      throw new ServiceUnavailableException('Database connection unavailable.');
    }
  }

  @Get('quota')
  getQuota(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    resolveSessionId(req, res);
    const ip = getClientIp(req);
    return this.appService.getQuotaInfo(ip);
  }

  @Get('messages')
  getMessages(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const sessionId = resolveSessionId(req, res);
    const ip = getClientIp(req);
    this.rateLimit.consume(`messages:${ip}`, 60, MINUTE_MS);
    return this.appService.getMessages(sessionId);
  }

  @Get('summary')
  getSummary(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query('refresh') refresh?: string,
    @Query('engine') engine?: string,
  ) {
    const sessionId = resolveSessionId(req, res);
    const ip = getClientIp(req);
    const forceRefresh = refresh === 'true' || refresh === '1';

    if (forceRefresh) {
      this.rateLimit.consume(
        `summary-refresh:${ip}`,
        20,
        HOUR_MS,
        1,
        'Summary refresh limit reached. Please try again later.',
      );
    } else {
      this.rateLimit.consume(`summary:${ip}`, 60, MINUTE_MS);
    }

    return this.appService.getSummary(sessionId, ip, forceRefresh, engine);
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
    }),
  )
  uploadFile(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @UploadedFile() file: UploadedChatFile | undefined,
  ) {
    const sessionId = resolveSessionId(req, res);
    const ip = getClientIp(req);
    this.rateLimit.consume(
      `upload:${ip}`,
      20,
      HOUR_MS,
      1,
      'Upload limit reached. Please try again later.',
    );

    if (!file) {
      throw new BadRequestException('No file provided.');
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new BadRequestException('File exceeds the 2 MB size limit.');
    }

    const originalName = sanitizeSourceName(file.originalname || 'chat.txt');
    const lowerName = originalName.toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();

    try {
      let content: string;
      let sourceName = originalName;

      if (lowerName.endsWith('.zip')) {
        const extracted = extractChatTextFromZip(file.buffer);
        content = extracted.content;
        sourceName = originalName;
      } else if (lowerName.endsWith('.txt')) {
        if (
          mime &&
          mime !== 'text/plain' &&
          mime !== 'application/octet-stream' &&
          !mime.startsWith('text/')
        ) {
          throw new BadRequestException('Only plain text (.txt) or WhatsApp (.zip) files are allowed.');
        }
        content = validateUtf8Text(file.buffer);
      } else {
        throw new BadRequestException(
          'Unsupported file type. Please upload a .txt or .zip WhatsApp export.',
        );
      }

      if (!content.trim()) {
        throw new BadRequestException('The uploaded chat file is empty.');
      }

      return this.appService.processChat(sessionId, content, sourceName);
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(err?.message || 'Failed to parse uploaded file.');
    }
  }

  @Post('paste')
  pasteChat(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body('content') content: string,
    @Body('sourceName') sourceName?: string,
  ) {
    const sessionId = resolveSessionId(req, res);
    const ip = getClientIp(req);
    this.rateLimit.consume(
      `upload:${ip}`,
      20,
      HOUR_MS,
      1,
      'Upload limit reached. Please try again later.',
    );

    if (typeof content !== 'string' || !content.trim()) {
      throw new BadRequestException('Please paste some chat text first.');
    }
    if (Buffer.byteLength(content, 'utf-8') > MAX_UPLOAD_BYTES) {
      throw new BadRequestException('Pasted chat text exceeds the 2 MB size limit.');
    }

    const cleanName = sanitizeSourceName(sourceName || 'Pasted_Chat.txt');
    return this.appService.processChat(sessionId, content, cleanName);
  }

  @Post('analyze')
  async analyzeSource(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body('sourceName') sourceName: string,
    @Body('engine') engine?: string,
    @Body('username') username?: string,
    @Body('customKeywords') customKeywords?: string[] | string,
  ) {
    const sessionId = resolveSessionId(req, res);
    const ip = getClientIp(req);
    this.rateLimit.consume(
      `analyze:${ip}`,
      30,
      HOUR_MS,
      1,
      'Analysis rate limit reached. Please try again later.',
    );

    if (!sourceName || typeof sourceName !== 'string') {
      throw new BadRequestException('No source provided.');
    }

    try {
      return await this.appService.analyzeSource(
        sessionId,
        ip,
        sourceName,
        engine,
        username,
        customKeywords,
      );
    } catch (err: any) {
      if (err?.getStatus?.()) throw err;
      throw new BadRequestException(err?.message || 'Analysis failed.');
    }
  }

  @Delete('sources/:name')
  deleteSource(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('name') name: string,
  ) {
    const sessionId = resolveSessionId(req, res);
    const ip = getClientIp(req);
    this.rateLimit.consume(`delete:${ip}`, 60, MINUTE_MS);
    return this.appService.deleteSource(sessionId, name);
  }

  @Delete('session')
  deleteSession(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const sessionId = resolveSessionId(req, res);
    const ip = getClientIp(req);
    this.rateLimit.consume(`delete:${ip}`, 60, MINUTE_MS);
    return this.appService.deleteSessionData(sessionId);
  }
}
