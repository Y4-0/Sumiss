import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { Contract } from './contract.d.js';
import contractJson from './contract.json' with { type: 'json' };

export const contract = contractFromJson<Contract>(contractJson);

export function createPrismaDb(url?: string) {
  return postgres({
    contract,
    ...(url ? { url } : {}),
  });
}

export type SumissDb = ReturnType<typeof createPrismaDb>;
