import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  InventoryCountStatus,
  Prisma,
  StockMovementType,
  StockOperationType,
} from '@prisma/client';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CreatePurchaseDto,
  CreateReturnReceiptDto,
  CreateWriteOffDto,
  InventoryQueryDto,
  OpeningStockDto,
  UpdateInventoryCountItemDto,
} from './inventory.dto.js';
import { convertQuantity, convertUnitPrice } from './units.js';
import { calculateWeightedAverage } from './weighted-average.js';

const stockOperationInclude = {
  actor: { select: { id: true, name: true, email: true } },
  movements: { include: { ingredient: true } },
  purchase: { include: { items: { include: { ingredient: true } } } },
  writeOff: { include: { ingredient: true } },
  returnReceipt: { include: { ingredient: true } },
  inventoryCount: true,
} satisfies Prisma.StockOperationInclude;

const purchaseInclude = {
  items: { include: { ingredient: true } },
  operation: {
    include: {
      actor: { select: { id: true, name: true, email: true } },
      movements: true,
    },
  },
} satisfies Prisma.PurchaseInclude;

interface StockOperationReplay {
  type: StockOperationType;
  actorId: string;
  requestHash: string;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
  ) {}

  async createOpeningStock(
    dto: OpeningStockDto,
    idempotencyKey: string,
    actor: AuthenticatedUser,
  ) {
    const key = this.validateIdempotencyKey(idempotencyKey);
    const requestHash = this.hashRequest(dto);
    const existing = await this.findOperation(key);
    if (existing) {
      this.assertReplay(existing, StockOperationType.INITIAL_STOCK, requestHash, actor.id);
      return existing;
    }

    return this.stockTransaction(
      async (transaction) => {
        const ingredient = await this.getActiveIngredient(
          transaction,
          dto.ingredientId,
        );
        if (ingredient.openingStockRecorded) {
          throw new ConflictException(
            'Initial stock has already been recorded for this ingredient',
          );
        }
        const priorMovements = await transaction.stockMovement.count({
          where: { ingredientId: ingredient.id },
        });
        if (priorMovements) {
          throw new ConflictException(
            'Opening stock must be the first stock movement for an ingredient',
          );
        }
        const quantity = this.positiveDecimal(dto.quantity, 'Quantity');
        const unitCost = this.nonNegativeDecimal(dto.unitCost, 'Unit cost');
        const stockQuantity = convertQuantity(quantity, dto.unit, ingredient.unit);
        const stockUnitCost = convertUnitPrice(
          unitCost,
          dto.unit,
          ingredient.unit,
        );
        if (ingredient.quantityOnHand.isNegative()) {
          throw new ConflictException(
            'Opening stock can only be recorded before other stock movements',
          );
        }
        if (!ingredient.quantityOnHand.isZero()) {
          throw new ConflictException(
            'Opening stock can only be recorded when the balance is zero',
          );
        }

        const operation = await transaction.stockOperation.create({
          data: {
            type: StockOperationType.INITIAL_STOCK,
            actorId: actor.id,
            occurredAt: new Date(dto.occurredAt),
            comment: dto.comment?.trim() || null,
            idempotencyKey: key,
            requestHash,
          },
        });
        const totalCost = stockQuantity.mul(stockUnitCost).toDecimalPlaces(4);
        await transaction.ingredient.update({
          where: { id: ingredient.id },
          data: {
            quantityOnHand: stockQuantity,
            weightedAverageCost: stockUnitCost,
            lastKnownUnitCost: stockUnitCost,
            openingStockRecorded: true,
            costEstimated: false,
          },
        });
        await transaction.stockMovement.create({
          data: {
            operationId: operation.id,
            ingredientId: ingredient.id,
            type: StockMovementType.INITIAL_STOCK,
            unit: ingredient.unit,
            quantityDelta: stockQuantity,
            balanceBefore: ingredient.quantityOnHand,
            balanceAfter: stockQuantity,
            unitCost: stockUnitCost,
            totalCost,
          },
        });
        await this.catalog.recalculateProductCosts(
          transaction,
          [ingredient.id],
          actor.id,
        );
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: 'INITIAL_STOCK_RECORDED',
            entityType: 'StockOperation',
            entityId: operation.id,
            afterData: {
              ingredientId: ingredient.id,
              quantity: stockQuantity.toString(),
              unit: ingredient.unit,
              unitCost: stockUnitCost.toString(),
              totalCost: totalCost.toString(),
            },
          },
        });
        return transaction.stockOperation.findUniqueOrThrow({
          where: { id: operation.id },
          include: stockOperationInclude,
        });
      },
    );
  }

  async createPurchase(
    dto: CreatePurchaseDto,
    idempotencyKey: string,
    actor: AuthenticatedUser,
  ) {
    const key = this.validateIdempotencyKey(idempotencyKey);
    const requestHash = this.hashRequest(dto);
    const existing = await this.findOperation(key);
    if (existing) {
      this.assertReplay(existing, StockOperationType.PURCHASE, requestHash, actor.id);
      const replayedPurchase = await this.prisma.purchase.findUnique({
        where: { operationId: existing.id },
        include: purchaseInclude,
      });
      if (!replayedPurchase) {
        throw new ConflictException(
          'The recorded purchase operation has no purchase record',
        );
      }
      return replayedPurchase;
    }
    this.assertUniqueIngredients(dto.items.map((item) => item.ingredientId));

    return this.stockTransaction(
      async (transaction) => {
        const prepared = [];
        for (const item of dto.items) {
          const ingredient = await this.getActiveIngredient(
            transaction,
            item.ingredientId,
          );
          const requestedQuantity = this.positiveDecimal(
            item.quantity,
            'Purchase quantity',
          );
          const purchaseUnitPrice = this.nonNegativeDecimal(
            item.unitPrice,
            'Purchase unit price',
          );
          const quantity = convertQuantity(
            requestedQuantity,
            item.unit,
            ingredient.unit,
          );
          const unitCost = convertUnitPrice(
            purchaseUnitPrice,
            item.unit,
            ingredient.unit,
          );
          const totals = calculateWeightedAverage({
            balanceBefore: ingredient.quantityOnHand,
            quantityReceived: quantity,
            previousUnitCost: ingredient.weightedAverageCost,
            lastKnownUnitCost: ingredient.lastKnownUnitCost,
            receivedUnitCost: unitCost,
          });
          prepared.push({
            ingredient,
            requestedQuantity,
            requestedUnit: item.unit,
            purchaseUnitPrice,
            quantity,
            unitCost,
            totals,
            lineTotal: requestedQuantity
              .mul(purchaseUnitPrice)
              .toDecimalPlaces(2),
          });
        }

        const totalAmount = prepared
          .reduce((sum, item) => sum.add(item.lineTotal), new Prisma.Decimal(0))
          .toDecimalPlaces(2);
        const operation = await transaction.stockOperation.create({
          data: {
            type: StockOperationType.PURCHASE,
            actorId: actor.id,
            occurredAt: new Date(dto.purchasedAt),
            comment: dto.comment?.trim() || null,
            idempotencyKey: key,
            requestHash,
          },
        });
        const purchase = await transaction.purchase.create({
          data: {
            operationId: operation.id,
            paymentMethod: dto.paymentMethod,
            totalAmount,
            purchasedAt: new Date(dto.purchasedAt),
          },
        });

        for (const item of prepared) {
          const totalCost = item.quantity
            .mul(item.unitCost)
            .toDecimalPlaces(4);
          await transaction.ingredient.update({
            where: { id: item.ingredient.id },
            data: {
              quantityOnHand: item.totals.balanceAfter,
              weightedAverageCost: item.totals.weightedAverageCost,
              lastKnownUnitCost: item.totals.lastKnownUnitCost,
              costEstimated: false,
            },
          });
          await transaction.purchaseItem.create({
            data: {
              purchaseId: purchase.id,
              ingredientId: item.ingredient.id,
              quantity: item.requestedQuantity,
              unit: item.requestedUnit,
              unitPrice: item.purchaseUnitPrice,
              totalAmount: item.lineTotal,
            },
          });
          await transaction.stockMovement.create({
            data: {
              operationId: operation.id,
              ingredientId: item.ingredient.id,
              type: StockMovementType.PURCHASE,
              unit: item.ingredient.unit,
              quantityDelta: item.quantity,
              balanceBefore: item.ingredient.quantityOnHand,
              balanceAfter: item.totals.balanceAfter,
              unitCost: item.unitCost,
              totalCost,
            },
          });
        }
        await this.catalog.recalculateProductCosts(
          transaction,
          prepared.map((item) => item.ingredient.id),
          actor.id,
        );
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: 'PURCHASE_CONFIRMED',
            entityType: 'Purchase',
            entityId: purchase.id,
            afterData: {
              operationId: operation.id,
              paymentMethod: dto.paymentMethod,
              totalAmount: totalAmount.toString(),
              itemCount: prepared.length,
            },
          },
        });
        return transaction.purchase.findUniqueOrThrow({
          where: { id: purchase.id },
          include: purchaseInclude,
        });
      },
    );
  }

  async createWriteOff(
    dto: CreateWriteOffDto,
    idempotencyKey: string,
    actor: AuthenticatedUser,
  ) {
    const key = this.validateIdempotencyKey(idempotencyKey);
    const requestHash = this.hashRequest(dto);
    const existing = await this.findOperation(key);
    if (existing) {
      this.assertReplay(existing, StockOperationType.WRITE_OFF, requestHash, actor.id);
      return existing;
    }

    return this.stockTransaction(
      async (transaction) => {
        const ingredient = await this.getActiveIngredient(
          transaction,
          dto.ingredientId,
        );
        const requestedQuantity = this.positiveDecimal(dto.quantity, 'Quantity');
        const quantity = convertQuantity(
          requestedQuantity,
          dto.unit,
          ingredient.unit,
        );
        const unitCost = this.currentCost(ingredient);
        const balanceAfter = ingredient.quantityOnHand.sub(quantity);
        const operation = await transaction.stockOperation.create({
          data: {
            type: StockOperationType.WRITE_OFF,
            actorId: actor.id,
            occurredAt: new Date(dto.occurredAt),
            comment: dto.comment?.trim() || null,
            idempotencyKey: key,
            requestHash,
          },
        });
        const writeOff = await transaction.stockWriteOff.create({
          data: {
            operationId: operation.id,
            ingredientId: ingredient.id,
            quantity: requestedQuantity,
            unit: dto.unit,
            reason: dto.reason,
            performedAt: new Date(dto.occurredAt),
          },
        });
        const totalCost = quantity.mul(unitCost).toDecimalPlaces(4);
        await transaction.ingredient.update({
          where: { id: ingredient.id },
          data: { quantityOnHand: balanceAfter },
        });
        await transaction.stockMovement.create({
          data: {
            operationId: operation.id,
            ingredientId: ingredient.id,
            type: StockMovementType.WRITE_OFF,
            unit: ingredient.unit,
            quantityDelta: quantity.negated(),
            balanceBefore: ingredient.quantityOnHand,
            balanceAfter,
            unitCost,
            totalCost,
          },
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: 'STOCK_WRITTEN_OFF',
            entityType: 'StockWriteOff',
            entityId: writeOff.id,
            afterData: {
              ingredientId: ingredient.id,
              quantity: quantity.toString(),
              unit: ingredient.unit,
              reason: dto.reason,
              totalCost: totalCost.toString(),
            },
            reason: dto.comment?.trim() || dto.reason,
          },
        });
        return transaction.stockOperation.findUniqueOrThrow({
          where: { id: operation.id },
          include: stockOperationInclude,
        });
      },
    );
  }

  async createReturnReceipt(
    dto: CreateReturnReceiptDto,
    idempotencyKey: string,
    actor: AuthenticatedUser,
  ) {
    const key = this.validateIdempotencyKey(idempotencyKey);
    const requestHash = this.hashRequest(dto);
    const existing = await this.findOperation(key);
    if (existing) {
      this.assertReplay(existing, StockOperationType.RETURN_TO_STOCK, requestHash, actor.id);
      return existing;
    }

    return this.stockTransaction(
      async (transaction) => {
        const ingredient = await this.getActiveIngredient(
          transaction,
          dto.ingredientId,
        );
        const requestedQuantity = this.positiveDecimal(dto.quantity, 'Quantity');
        const quantity = convertQuantity(
          requestedQuantity,
          dto.unit,
          ingredient.unit,
        );
        const unitCost = this.currentCost(ingredient);
        const balanceAfter = ingredient.quantityOnHand.add(quantity);
        const operation = await transaction.stockOperation.create({
          data: {
            type: StockOperationType.RETURN_TO_STOCK,
            actorId: actor.id,
            occurredAt: new Date(dto.occurredAt),
            comment: dto.comment?.trim() || null,
            idempotencyKey: key,
            requestHash,
          },
        });
        const receipt = await transaction.returnStockReceipt.create({
          data: {
            operationId: operation.id,
            ingredientId: ingredient.id,
            quantity: requestedQuantity,
            unit: dto.unit,
            reason: dto.reason.trim(),
            receivedAt: new Date(dto.occurredAt),
          },
        });
        const totalCost = quantity.mul(unitCost).toDecimalPlaces(4);
        await transaction.ingredient.update({
          where: { id: ingredient.id },
          data: { quantityOnHand: balanceAfter },
        });
        await transaction.stockMovement.create({
          data: {
            operationId: operation.id,
            ingredientId: ingredient.id,
            type: StockMovementType.RETURN_TO_STOCK,
            unit: ingredient.unit,
            quantityDelta: quantity,
            balanceBefore: ingredient.quantityOnHand,
            balanceAfter,
            unitCost,
            totalCost,
          },
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: 'RETURNED_STOCK_RECEIVED',
            entityType: 'ReturnStockReceipt',
            entityId: receipt.id,
            afterData: {
              ingredientId: ingredient.id,
              quantity: quantity.toString(),
              unit: ingredient.unit,
              unitCost: unitCost.toString(),
            },
            reason: dto.reason.trim(),
          },
        });
        return transaction.stockOperation.findUniqueOrThrow({
          where: { id: operation.id },
          include: stockOperationInclude,
        });
      },
    );
  }

  async createInventoryCount(idempotencyKey: string, actor: AuthenticatedUser) {
    const key = this.validateIdempotencyKey(idempotencyKey);
    const requestHash = this.hashRequest({ actorId: actor.id, action: 'start-count' });
    const existing = await this.prisma.inventoryCount.findUnique({
      where: { idempotencyKey: key },
      include: this.countInclude(),
    });
    if (existing) {
      if (existing.createdById !== actor.id || existing.requestHash !== requestHash) {
        throw new ConflictException(
          'Idempotency key was already used for a different request',
        );
      }
      return existing;
    }

    return this.stockTransaction(
      async (transaction) => {
        const ingredients = await transaction.ingredient.findMany({
          where: { active: true },
          orderBy: { nameUz: 'asc' },
        });
        if (ingredients.length === 0) {
          throw new ConflictException(
            'Create at least one active ingredient before starting an inventory count',
          );
        }
        const count = await transaction.inventoryCount.create({
          data: {
            idempotencyKey: key,
            requestHash,
            createdById: actor.id,
            items: {
              create: ingredients.map((ingredient) => ({
                ingredientId: ingredient.id,
                accountedQuantity: ingredient.quantityOnHand,
                unitCost:
                  ingredient.weightedAverageCost ??
                  ingredient.lastKnownUnitCost,
              })),
            },
          },
          include: this.countInclude(),
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: 'INVENTORY_COUNT_STARTED',
            entityType: 'InventoryCount',
            entityId: count.id,
            afterData: { itemCount: count.items.length },
          },
        });
        return count;
      },
    );
  }

  async listInventoryCounts(query: InventoryQueryDto) {
    const where: Prisma.InventoryCountWhereInput =
      query.from || query.to
        ? {
            countedAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {};
    const [data, total] = await this.prisma.$transaction([
      this.prisma.inventoryCount.findMany({
        where,
        include: this.countInclude(),
        orderBy: { countedAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.inventoryCount.count({ where }),
    ]);
    return { data, page: query.page, pageSize: query.pageSize, total };
  }

  async updateInventoryCountItem(
    countId: string,
    itemId: string,
    dto: UpdateInventoryCountItemDto,
    actor: AuthenticatedUser,
  ) {
    const actualQuantity = this.nonNegativeDecimal(
      dto.actualQuantity,
      'Actual quantity',
    );
    return this.stockTransaction(async (transaction) => {
      const item = await transaction.inventoryCountItem.findFirst({
        where: { id: itemId, inventoryCountId: countId },
        include: { inventoryCount: true, ingredient: true },
      });
      if (!item) throw new NotFoundException('Inventory count item not found');
      if (item.inventoryCount.status !== InventoryCountStatus.DRAFT) {
        throw new ConflictException('Confirmed inventory counts are immutable');
      }
      const difference = actualQuantity.sub(item.accountedQuantity);
      const updated = await transaction.inventoryCountItem.update({
        where: { id: itemId },
        data: {
          actualQuantity,
          difference,
          unitCost:
            item.ingredient.weightedAverageCost ??
            item.ingredient.lastKnownUnitCost,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'INVENTORY_COUNT_QUANTITY_RECORDED',
          entityType: 'InventoryCountItem',
          entityId: itemId,
          beforeData: { actualQuantity: item.actualQuantity?.toString() ?? null },
          afterData: { actualQuantity: actualQuantity.toString() },
        },
      });
      return updated;
    });
  }

  async confirmInventoryCount(
    countId: string,
    actor: AuthenticatedUser,
  ) {
    return this.stockTransaction(
      async (transaction) => {
        const count = await transaction.inventoryCount.findUnique({
          where: { id: countId },
          include: this.countInclude(),
        });
        if (!count) throw new NotFoundException('Inventory count not found');
        if (count.status === InventoryCountStatus.CONFIRMED) return count;
        if (
          count.items.length === 0 ||
          count.items.some((item) => item.actualQuantity === null)
        ) {
          throw new ConflictException(
            'Enter actual quantities for every ingredient before confirmation',
          );
        }

        const changes = [];
        for (const item of count.items) {
          const ingredient = await transaction.ingredient.findUnique({
            where: { id: item.ingredientId },
          });
          if (!ingredient) throw new NotFoundException('Ingredient not found');
          if (!ingredient.quantityOnHand.equals(item.accountedQuantity)) {
            throw new ConflictException(
              `${ingredient.nameUz} stock changed during counting; create a new count`,
            );
          }
          const difference = item.actualQuantity!.sub(item.accountedQuantity);
          if (difference.isZero()) continue;
          const unitCost = this.currentCost(ingredient);
          changes.push({ item, ingredient, difference, unitCost });
        }

        const operation = await transaction.stockOperation.create({
          data: {
            type: StockOperationType.INVENTORY_COUNT,
            actorId: actor.id,
            occurredAt: new Date(),
            comment: `Inventory count ${count.id}`,
            idempotencyKey: `inventory-count:${count.id}`,
            requestHash: this.hashRequest({
              countId: count.id,
              action: 'confirm-count',
            }),
          },
        });
        for (const change of changes) {
          const balanceAfter = change.ingredient.quantityOnHand.add(
            change.difference,
          );
          const type = change.difference.isPositive()
            ? StockMovementType.INVENTORY_SURPLUS
            : StockMovementType.INVENTORY_SHORTAGE;
          const totalCost = change.difference
            .abs()
            .mul(change.unitCost)
            .toDecimalPlaces(4);
          await transaction.ingredient.update({
            where: { id: change.ingredient.id },
            data: { quantityOnHand: balanceAfter },
          });
          await transaction.stockMovement.create({
            data: {
              operationId: operation.id,
              ingredientId: change.ingredient.id,
              type,
              unit: change.ingredient.unit,
              quantityDelta: change.difference,
              balanceBefore: change.ingredient.quantityOnHand,
              balanceAfter,
              unitCost: change.unitCost,
              totalCost,
            },
          });
          await transaction.inventoryCountItem.update({
            where: { id: change.item.id },
            data: {
              difference: change.difference,
              unitCost: change.unitCost,
            },
          });
        }
        const confirmed = await transaction.inventoryCount.update({
          where: { id: count.id },
          data: {
            status: InventoryCountStatus.CONFIRMED,
            confirmedById: actor.id,
            confirmedAt: new Date(),
            stockOperationId: operation.id,
          },
          include: this.countInclude(),
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: 'INVENTORY_COUNT_CONFIRMED',
            entityType: 'InventoryCount',
            entityId: count.id,
            afterData: {
              movementCount: changes.length,
              operationId: operation.id,
            },
          },
        });
        return confirmed;
      },
    );
  }

  async listPurchases(query: InventoryQueryDto) {
    const where: Prisma.PurchaseWhereInput = {
      ...(query.from || query.to
        ? {
            purchasedAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            items: {
              some: {
                ingredient: {
                  OR: [
                    { nameUz: { contains: query.search, mode: 'insensitive' } },
                    { nameRu: { contains: query.search, mode: 'insensitive' } },
                  ],
                },
              },
            },
          }
        : {}),
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.purchase.findMany({
        where,
        include: purchaseInclude,
        orderBy: { purchasedAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.purchase.count({ where }),
    ]);
    return { data, page: query.page, pageSize: query.pageSize, total };
  }

  async listStockMovements(query: InventoryQueryDto) {
    const where: Prisma.StockMovementWhereInput = {
      ...(query.ingredientId ? { ingredientId: query.ingredientId } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.from || query.to
        ? {
            operation: {
              occurredAt: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            },
          }
        : {}),
      ...(query.search
        ? {
            ingredient: {
              OR: [
                { nameUz: { contains: query.search, mode: 'insensitive' } },
                { nameRu: { contains: query.search, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.stockMovement.findMany({
        where,
        include: {
          ingredient: true,
          operation: {
            include: {
              actor: { select: { id: true, name: true, email: true } },
              purchase: true,
              writeOff: true,
              returnReceipt: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return { data, page: query.page, pageSize: query.pageSize, total };
  }

  private countInclude(): Prisma.InventoryCountInclude {
    return {
      createdBy: { select: { id: true, name: true, email: true } },
      confirmedBy: { select: { id: true, name: true, email: true } },
      items: {
        include: {
          ingredient: {
            select: {
              id: true,
              nameUz: true,
              nameRu: true,
              unit: true,
              quantityOnHand: true,
              weightedAverageCost: true,
              minimumStock: true,
            },
          },
        },
        orderBy: { ingredient: { nameUz: 'asc' } },
      },
    };
  }

  private async getActiveIngredient(
    transaction: Prisma.TransactionClient,
    id: string,
  ) {
    const ingredient = await transaction.ingredient.findFirst({
      where: { id, active: true },
    });
    if (!ingredient) throw new NotFoundException('Active ingredient not found');
    return ingredient;
  }

  private async stockTransaction<T>(
    work: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2034') {
          throw new ConflictException(
            'Stock changed concurrently; retry the operation',
          );
        }
        if (error.code === 'P2002') {
          throw new ConflictException(
            'This operation was already recorded; retry with the same idempotency key to retrieve it',
          );
        }
      }
      throw error;
    }
  }

  private currentCost(ingredient: {
    weightedAverageCost: Prisma.Decimal | null;
    lastKnownUnitCost: Prisma.Decimal | null;
    nameUz: string;
  }): Prisma.Decimal {
    const cost = ingredient.weightedAverageCost ?? ingredient.lastKnownUnitCost;
    if (!cost) {
      throw new ConflictException(
        `Record an initial stock or purchase cost for ${ingredient.nameUz} first`,
      );
    }
    return cost;
  }

  private async findOperation(idempotencyKey: string) {
    return this.prisma.stockOperation.findUnique({
      where: { idempotencyKey },
      include: stockOperationInclude,
    });
  }

  private assertReplay(
    existing: StockOperationReplay,
    expectedType: StockOperationType,
    requestHash: string,
    actorId: string,
  ): void {
    if (
      existing.type !== expectedType ||
      existing.actorId !== actorId ||
      existing.requestHash !== requestHash
    ) {
      throw new ConflictException(
        'Idempotency key was already used for a different request',
      );
    }
  }

  private hashRequest(input: unknown): string {
    return createHash('sha256')
      .update(String(JSON.stringify(input)))
      .digest('hex');
  }

  private validateIdempotencyKey(value: string): string {
    const key = value?.trim();
    if (!key || key.length > 100) {
      throw new BadRequestException(
        'A non-empty Idempotency-Key header of at most 100 characters is required',
      );
    }
    return key;
  }

  private assertUniqueIngredients(ingredientIds: string[]): void {
    if (new Set(ingredientIds).size !== ingredientIds.length) {
      throw new BadRequestException(
        'Each ingredient can appear only once in a purchase',
      );
    }
  }

  private positiveDecimal(value: string, label: string): Prisma.Decimal {
    const decimal = new Prisma.Decimal(value);
    if (!decimal.isPositive()) {
      throw new BadRequestException(`${label} must be greater than zero`);
    }
    return decimal;
  }

  private nonNegativeDecimal(value: string, label: string): Prisma.Decimal {
    const decimal = new Prisma.Decimal(value);
    if (decimal.isNegative()) {
      throw new BadRequestException(`${label} cannot be negative`);
    }
    return decimal;
  }
}
