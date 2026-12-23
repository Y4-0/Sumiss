import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma.service.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const mockCollection = () => ({
      where: () => ({
        deleteAll: async () => undefined,
        first: async () => null,
        orderBy: () => ({ all: async () => [] }),
      }),
    });
    const txMock = {
      orm: {
        public: {
          Message: mockCollection(),
          Summary: mockCollection(),
        },
      },
    };
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        db: {
          connect: async () => undefined,
          close: async () => undefined,
          query: async () => [{ ok: 1 }],
          raw: {
            sql: () => ({
              returnsRow: () => ({ build: () => ({}) }),
            }),
          },
          transaction: async (fn: (tx: typeof txMock) => Promise<void>) => fn(txMock),
          orm: txMock.orm,
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/health (GET)', () => {
    return request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok' });
  });

  it('/health/ready (GET)', () => {
    return request(app.getHttpServer())
      .get('/health/ready')
      .expect(200)
      .expect({ status: 'ready', db: 'up' });
  });

  afterEach(async () => {
    await app.close();
  });
});
