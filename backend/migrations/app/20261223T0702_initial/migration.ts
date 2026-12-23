#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/ccc6d0fcf3ed16282a94216275c92bcce02f5a7d966556c171e16d8a02d5d78d/contract';
import endContract from '../../snapshots/ccc6d0fcf3ed16282a94216275c92bcce02f5a7d966556c171e16d8a02d5d78d/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'Message',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('datesExtracted', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('isMention', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('rawText', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('score', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('semanticColor', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sender', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sessionId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sourceName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('tags', 'text[]', { codecRef: { codecId: 'pg/text@1', many: true } }),
          col('timestamp', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'], { name: 'Message_pkey' })],
      }),
      this.createTable({
        schema: 'public',
        table: 'Summary',
        columns: [
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('engine', 'text', {
            notNull: true,
            default: lit('lexical'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('sessionId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['sessionId'], { name: 'Summary_pkey' })],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Message',
        index: 'Message_createdAt_idx',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Message',
        index: 'Message_sessionId_sourceName_idx',
        columns: ['sessionId', 'sourceName'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Message',
        index: 'Message_sessionId_timestamp_idx',
        columns: ['sessionId', 'timestamp'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Summary',
        index: 'Summary_updatedAt_idx',
        columns: ['updatedAt'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
