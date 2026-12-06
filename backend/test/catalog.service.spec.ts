import { ConflictException } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../src/auth/auth.types.js';
import { CatalogService } from '../src/catalog/catalog.service.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';

describe('CatalogService', () => {
  it('does not activate a product while its recipe uses inactive ingredients', async () => {
    const transaction = {
      product: {
        findUnique: vi.fn().mockResolvedValue({ id: 'product-id', active: false }),
      },
      recipeItem: {
        count: vi.fn().mockResolvedValue(1),
      },
    };
    const prisma = {
      $transaction: vi.fn(
        async (callback: (transaction: typeof transaction) => Promise<unknown>) =>
          callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new CatalogService(prisma);
    const actor: AuthenticatedUser = {
      id: 'user-id',
      email: 'cashier@example.invalid',
      name: 'Cashier',
      role: RoleName.CASHIER,
      sessionId: 'session-id',
    };

    await expect(
      service.updateProduct('product-id', { active: true }, actor),
    ).rejects.toThrow(ConflictException);
  });
});
