import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createPrismaDb, type SumissDb } from './prisma/db.js';

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  readonly db: SumissDb;

  constructor() {
    this.db = createPrismaDb(process.env['DATABASE_URL']);
  }

  async onModuleInit() {
    const url = process.env['DATABASE_URL'];
    if (url) {
      await this.db.connect({ url });
    }
  }

  async onModuleDestroy() {
    await this.db.close();
  }
}
