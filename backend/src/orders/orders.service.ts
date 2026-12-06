import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  MeasurementUnit,
  OrderSource,
  OrderStatus,
  OrderType,
  Prisma,
  RoleName,
  StockMovementType,
  StockOperationType,
} from '@prisma/client';
import { compare } from 'bcryptjs';
import { createHash } from 'node:crypto';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { convertQuantity } from '../inventory/units.js';
import type {
  CancelOrderDto,
  CloseOrderDto,
  CreateOrderDto,
  CreateRefundDto,
  OfflineSyncDto,
  OrderHistoryQueryDto,
  OrderItemDto,
  ReplaceOrderItemsDto,
  UpdateOrderTypeDto,
} from './orders.dto.js';

const orderInclude = {
  items: { orderBy: { createdAt: 'asc' } },
  createdBy: { select: { id: true, name: true, email: true } },
  closedBy: { select: { id: true, name: true, email: true } },
  payment: { include: { actor: { select: { id: true, name: true } } } },
  cancellation: {
    include: { actor: { select: { id: true, name: true } } },
  },
  refunds: {
    include: { actor: { select: { id: true, name: true } } },
    orderBy: { refundedAt: 'asc' },
  },
} satisfies Prisma.OrderInclude;

type OrderRecord = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

interface RecipeConsumption {
  ingredientId: string;
  quantity: string;
  unit: MeasurementUnit;
  ingredientUnit: MeasurementUnit;
  ingredientUnitCost: string;
}

interface OfflineProductSnapshot {
  productId: string;
  nameUz: string;
  nameRu: string;
  salePrice: string;
  costPrice: string;
  unit: MeasurementUnit;
  categoryId: string;
  categoryNameUz: string;
  categoryNameRu: string;
  imageUrl: string | null;
  recipe: RecipeConsumption[];
}

interface OfflineMenuSnapshotData {
  version: 1;
  products: OfflineProductSnapshot[];
}

interface PreparedLine {
  productId: string;
  productNameUz: string;
  productNameRu: string;
  quantity: number;
  unit: MeasurementUnit;
  saleUnitPrice: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  costUnitPrice: Prisma.Decimal;
  lineCost: Prisma.Decimal;
  recipe: RecipeConsumption[];
}

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async listOrders(query: OrderHistoryQueryDto, actor: AuthenticatedUser) {
    const dateRange = query.from || query.to
      ? {
          ...(query.from ? { gte: new Date(query.from) } : {}),
          ...(query.to ? { lte: new Date(query.to) } : {}),
        }
      : undefined;
    const orderNumber = query.search?.trim() ? Number(query.search) : NaN;
    const where: Prisma.OrderWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.paymentMethod ? { payment: { method: query.paymentMethod } } : {}),
      ...(dateRange
        ? {
            OR: [
              { closedAt: dateRange },
              { closedAt: null, createdAt: dateRange },
            ],
          }
        : {}),
      ...(query.search?.trim()
        ? {
            AND: [
              {
                OR: [
                  ...(Number.isSafeInteger(orderNumber) && orderNumber > 0
                    ? [{ orderNumber }]
                    : []),
                  { createdBy: { name: { contains: query.search.trim(), mode: 'insensitive' } } },
                  {
                    items: {
                      some: {
                        OR: [
                          { productNameUz: { contains: query.search.trim(), mode: 'insensitive' } },
                          { productNameRu: { contains: query.search.trim(), mode: 'insensitive' } },
                        ],
                      },
                    },
                  },
                ],
              },
            ],
          }
        : {}),
    };
    const [orders, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: orderInclude,
        orderBy: [{ closedAt: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.order.count({ where }),
    ]);
    return {
      data: orders.map((order) => this.presentOrder(order, actor)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async getOrder(id: string, actor: AuthenticatedUser) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: orderInclude,
    });
    if (!order) throw new NotFoundException('Order not found');
    return this.presentOrder(order, actor);
  }

  async createOrder(dto: CreateOrderDto, actor: AuthenticatedUser) {
    this.validateOrderType(dto.type, dto.tableNumber);
    this.assertUniqueProducts(dto.items);
    const requestHash = this.hashRequest({
      type: dto.type,
      tableNumber: this.tableNumber(dto.type, dto.tableNumber),
      items: this.normalizedItems(dto.items),
    });
    const existing = await this.prisma.order.findUnique({
      where: { clientId: dto.clientId },
      include: orderInclude,
    });
    if (existing) {
      return this.replayOrder(existing, actor, requestHash, OrderSource.ONLINE);
    }

    try {
      const order = await this.serializable(async (transaction) => {
        const lines = await this.prepareOnlineLines(transaction, dto.items);
        const totalAmount = this.totalAmount(lines);
        const created = await transaction.order.create({
          data: {
            clientId: dto.clientId,
            clientRequestHash: requestHash,
            type: dto.type,
            tableNumber: this.tableNumber(dto.type, dto.tableNumber),
            totalAmount,
            createdById: actor.id,
            items: {
              create: lines.map((line) => this.orderItemData(line)),
            },
          },
          include: orderInclude,
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: 'ORDER_CREATED',
            entityType: 'Order',
            entityId: created.id,
            afterData: {
              source: OrderSource.ONLINE,
              type: created.type,
              itemCount: created.items.length,
            },
          },
        });
        return created;
      });
      return this.presentOrder(order, actor);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        const replay = await this.prisma.order.findUnique({
          where: { clientId: dto.clientId },
          include: orderInclude,
        });
        if (replay) {
          return this.replayOrder(replay, actor, requestHash, OrderSource.ONLINE);
        }
      }
      throw this.translateTransactionError(error);
    }
  }

  async replaceOrderItems(
    id: string,
    dto: ReplaceOrderItemsDto,
    actor: AuthenticatedUser,
  ) {
    this.assertUniqueProducts(dto.items);
    const order = await this.serializable(async (transaction) => {
      const current = await transaction.order.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Order not found');
      if (current.status !== OrderStatus.OPEN) {
        throw new ConflictException('Only open orders can be edited');
      }
      if (current.source !== OrderSource.ONLINE) {
        throw new ConflictException('Offline orders cannot be edited on the server');
      }
      const lines = await this.prepareOnlineLines(transaction, dto.items);
      await transaction.orderItem.deleteMany({ where: { orderId: id } });
      await transaction.orderItem.createMany({
        data: lines.map((line) => ({ ...this.orderItemData(line), orderId: id })),
      });
      const updated = await transaction.order.update({
        where: { id },
        data: { totalAmount: this.totalAmount(lines) },
        include: orderInclude,
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'ORDER_ITEMS_UPDATED',
          entityType: 'Order',
          entityId: id,
          afterData: { itemCount: lines.length, totalAmount: updated.totalAmount.toString() },
        },
      });
      return updated;
    });
    return this.presentOrder(order, actor);
  }

  async updateOrderType(
    id: string,
    dto: UpdateOrderTypeDto,
    actor: AuthenticatedUser,
  ) {
    this.validateOrderType(dto.type, dto.tableNumber);
    const order = await this.serializable(async (transaction) => {
      const current = await transaction.order.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Order not found');
      if (current.status !== OrderStatus.OPEN) {
        throw new ConflictException('Only open orders can be edited');
      }
      const updated = await transaction.order.update({
        where: { id },
        data: {
          type: dto.type,
          tableNumber: this.tableNumber(dto.type, dto.tableNumber),
        },
        include: orderInclude,
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'ORDER_TYPE_UPDATED',
          entityType: 'Order',
          entityId: id,
          beforeData: { type: current.type, tableNumber: current.tableNumber },
          afterData: { type: updated.type, tableNumber: updated.tableNumber },
        },
      });
      return updated;
    });
    return this.presentOrder(order, actor);
  }

  async closeOrder(
    id: string,
    dto: CloseOrderDto,
    idempotencyKey: string,
    actor: AuthenticatedUser,
  ) {
    const key = this.validateIdempotencyKey(idempotencyKey);
    const requestHash = this.hashRequest({
      orderId: id,
      paymentMethod: dto.paymentMethod,
      actorId: actor.id,
    });
    const priorPayment = await this.prisma.payment.findUnique({
      where: { idempotencyKey: key },
      select: { orderId: true, actorId: true, requestHash: true },
    });
    if (priorPayment) {
      this.assertPaymentReplay(priorPayment, id, actor.id, requestHash);
      return this.getOrderWithWarnings(id, actor);
    }

    try {
      const result = await this.serializable(async (transaction) => {
        const order = await transaction.order.findUnique({
          where: { id },
          include: { items: true },
        });
        if (!order) throw new NotFoundException('Order not found');
        if (order.status !== OrderStatus.OPEN) {
          throw new ConflictException('Only open orders can be closed');
        }

        const lines = await this.prepareOnlineLines(
          transaction,
          order.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
          })),
        );
        if (lines.length === 0) {
          throw new ConflictException('Add at least one product before closing');
        }
        const totalAmount = this.totalAmount(lines);
        await transaction.orderItem.deleteMany({ where: { orderId: id } });
        await transaction.orderItem.createMany({
          data: lines.map((line) => ({ ...this.orderItemData(line), orderId: id })),
        });
        await transaction.payment.create({
          data: {
            orderId: id,
            actorId: actor.id,
            method: dto.paymentMethod,
            amount: totalAmount,
            paidAt: new Date(),
            idempotencyKey: key,
            requestHash,
          },
        });
        const warnings = await this.consumeRecipeStock(
          transaction,
          id,
          actor.id,
          lines,
        );
        const closed = await transaction.order.update({
          where: { id },
          data: {
            status: OrderStatus.CLOSED,
            totalAmount,
            closedById: actor.id,
            closedAt: new Date(),
          },
          include: orderInclude,
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: 'ORDER_CLOSED',
            entityType: 'Order',
            entityId: id,
            afterData: {
              totalAmount: totalAmount.toString(),
              paymentMethod: dto.paymentMethod,
              paymentId: closed.payment?.id,
              stockWarningCount: warnings.length,
            },
          },
        });
        return { order: closed, warnings };
      });
      return {
        ...this.presentOrder(result.order, actor),
        inventoryWarnings: result.warnings,
      };
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        const replay = await this.prisma.payment.findUnique({
          where: { idempotencyKey: key },
          select: { orderId: true, actorId: true, requestHash: true },
        });
        if (replay) {
          this.assertPaymentReplay(replay, id, actor.id, requestHash);
          return this.getOrderWithWarnings(id, actor);
        }
      }
      throw this.translateTransactionError(error);
    }
  }

  async cancelOrder(
    id: string,
    dto: CancelOrderDto,
    actor: AuthenticatedUser,
  ) {
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('Cancellation reason is required');
    const user = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { passwordHash: true, active: true },
    });
    if (!user?.active || !(await compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Password confirmation failed');
    }

    const order = await this.serializable(async (transaction) => {
      const current = await transaction.order.findUnique({
        where: { id },
        include: { cancellation: true },
      });
      if (!current) throw new NotFoundException('Order not found');
      if (current.status === OrderStatus.CANCELLED && current.cancellation) {
        if (
          current.cancellation.actorId === actor.id &&
          current.cancellation.reason === reason
        ) {
          return transaction.order.findUniqueOrThrow({
            where: { id },
            include: orderInclude,
          });
        }
        throw new ConflictException('Order has already been cancelled');
      }
      if (current.status !== OrderStatus.CLOSED) {
        throw new ConflictException('Only closed orders can be cancelled');
      }
      const cancelledAt = new Date();
      await transaction.orderCancellation.create({
        data: { orderId: id, actorId: actor.id, reason, cancelledAt },
      });
      const updated = await transaction.order.update({
        where: { id },
        data: { status: OrderStatus.CANCELLED, cancelledAt },
        include: orderInclude,
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'ORDER_CANCELLED',
          entityType: 'Order',
          entityId: id,
          beforeData: { status: OrderStatus.CLOSED },
          afterData: { status: OrderStatus.CANCELLED, reason },
          reason,
        },
      });
      return updated;
    });
    return this.presentOrder(order, actor);
  }

  async createRefund(
    orderId: string,
    dto: CreateRefundDto,
    idempotencyKey: string,
    actor: AuthenticatedUser,
  ) {
    const key = this.validateIdempotencyKey(idempotencyKey);
    const amount = new Prisma.Decimal(dto.amount);
    if (!amount.isPositive()) {
      throw new BadRequestException('Refund amount must be greater than zero');
    }
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('Refund reason is required');
    const requestHash = this.hashRequest({
      orderId,
      amount: amount.toFixed(2),
      method: dto.method,
      reason,
      actorId: actor.id,
    });
    const replay = await this.prisma.orderRefund.findUnique({
      where: { idempotencyKey: key },
      select: { orderId: true, actorId: true, requestHash: true },
    });
    if (replay) {
      this.assertRefundReplay(replay, orderId, actor.id, requestHash);
      return this.getOrder(orderId, actor);
    }

    try {
      const order = await this.serializable(async (transaction) => {
        const current = await transaction.order.findUnique({
          where: { id: orderId },
          include: { payment: true },
        });
        if (!current) throw new NotFoundException('Order not found');
        if (
          current.status === OrderStatus.OPEN ||
          !current.payment
        ) {
          throw new ConflictException('Only paid orders can be refunded');
        }
        const refunds = await transaction.orderRefund.aggregate({
          where: { orderId },
          _sum: { amount: true },
        });
        const alreadyRefunded = refunds._sum.amount ?? new Prisma.Decimal(0);
        if (alreadyRefunded.add(amount).greaterThan(current.payment.amount)) {
          throw new ConflictException(
            'Refund amount cannot exceed the remaining paid amount',
          );
        }
        await transaction.orderRefund.create({
          data: {
            orderId,
            actorId: actor.id,
            method: dto.method,
            amount,
            reason,
            refundedAt: new Date(),
            idempotencyKey: key,
            requestHash,
          },
        });
        const updated = await transaction.order.findUniqueOrThrow({
          where: { id: orderId },
          include: orderInclude,
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: 'ORDER_REFUNDED',
            entityType: 'Order',
            entityId: orderId,
            afterData: {
              amount: amount.toString(),
              method: dto.method,
              refundedTotal: alreadyRefunded.add(amount).toString(),
            },
            reason,
          },
        });
        return updated;
      });
      return this.presentOrder(order, actor);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        const prior = await this.prisma.orderRefund.findUnique({
          where: { idempotencyKey: key },
          select: { orderId: true, actorId: true, requestHash: true },
        });
        if (prior) {
          this.assertRefundReplay(prior, orderId, actor.id, requestHash);
          return this.getOrder(orderId, actor);
        }
      }
      throw this.translateTransactionError(error);
    }
  }

  async getOfflineMenu(actor: AuthenticatedUser) {
    const [categories, products] = await this.prisma.$transaction([
      this.prisma.category.findMany({
        where: { active: true },
        select: {
          id: true,
          parentId: true,
          nameUz: true,
          nameRu: true,
          sortOrder: true,
        },
        orderBy: [{ sortOrder: 'asc' }, { nameUz: 'asc' }],
      }),
      this.prisma.product.findMany({
        where: { active: true, category: { active: true } },
        include: {
          category: {
            select: { id: true, nameUz: true, nameRu: true },
          },
          recipe: { include: { items: { include: { ingredient: true } } } },
        },
        orderBy: [{ category: { sortOrder: 'asc' } }, { nameUz: 'asc' }],
      }),
    ]);
    const snapshotProducts: OfflineProductSnapshot[] = products.map((product) => ({
      productId: product.id,
      nameUz: product.nameUz,
      nameRu: product.nameRu,
      salePrice: product.salePrice.toString(),
      costPrice: product.costPrice.toString(),
      unit: product.unit,
      categoryId: product.category.id,
      categoryNameUz: product.category.nameUz,
      categoryNameRu: product.category.nameRu,
      imageUrl: product.imageUrl,
      recipe: (product.recipe?.items ?? []).map((item) => ({
        ingredientId: item.ingredientId,
        quantity: item.quantity.toString(),
        unit: item.unit,
        ingredientUnit: item.ingredient.unit,
        ingredientUnitCost: (
          item.ingredient.weightedAverageCost ??
          item.ingredient.lastKnownUnitCost ??
          new Prisma.Decimal(0)
        ).toString(),
      })),
    }));
    const snapshotData: Prisma.InputJsonValue = {
      version: 1,
      products: snapshotProducts.map((product) => ({
        productId: product.productId,
        nameUz: product.nameUz,
        nameRu: product.nameRu,
        salePrice: product.salePrice,
        costPrice: product.costPrice,
        unit: product.unit,
        categoryId: product.categoryId,
        categoryNameUz: product.categoryNameUz,
        categoryNameRu: product.categoryNameRu,
        imageUrl: product.imageUrl,
        recipe: product.recipe.map((item) => ({
          ingredientId: item.ingredientId,
          quantity: item.quantity,
          unit: item.unit,
          ingredientUnit: item.ingredientUnit,
          ingredientUnitCost: item.ingredientUnitCost,
        })),
      })),
    };
    const latestSnapshot = await this.prisma.offlineMenuSnapshot.findFirst({
      where: { actorId: actor.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, snapshotData: true },
    });
    const snapshot =
      latestSnapshot &&
      JSON.stringify(latestSnapshot.snapshotData) === JSON.stringify(snapshotData)
        ? latestSnapshot
        : await this.prisma.offlineMenuSnapshot.create({
            data: { actorId: actor.id, snapshotData },
            select: { id: true, createdAt: true },
          });
    return {
      snapshotId: snapshot.id,
      downloadedAt: snapshot.createdAt,
      categories,
      products: snapshotProducts.map((product) => ({
        id: product.productId,
        nameUz: product.nameUz,
        nameRu: product.nameRu,
        salePrice: product.salePrice,
        unit: product.unit,
        categoryId: product.categoryId,
        categoryNameUz: product.categoryNameUz,
        categoryNameRu: product.categoryNameRu,
        imageUrl: product.imageUrl,
      })),
    };
  }

  async syncOfflineOrder(dto: OfflineSyncDto, actor: AuthenticatedUser) {
    this.validateOrderType(dto.type, dto.tableNumber);
    this.assertUniqueProducts(dto.items);
    const requestHash = this.hashRequest({
      snapshotId: dto.snapshotId,
      type: dto.type,
      tableNumber: this.tableNumber(dto.type, dto.tableNumber),
      items: this.normalizedItems(dto.items),
      paymentMethod: dto.paymentMethod,
      closedAt: new Date(dto.closedAt).toISOString(),
    });
    const existing = await this.prisma.order.findUnique({
      where: { clientId: dto.clientId },
      include: orderInclude,
    });
    if (existing) {
      const order = this.replayOrder(existing, actor, requestHash, OrderSource.OFFLINE);
      return { ...order, inventoryWarnings: [] };
    }

    try {
      const result = await this.serializable(async (transaction) => {
        const snapshot = await transaction.offlineMenuSnapshot.findFirst({
          where: { id: dto.snapshotId, actorId: actor.id },
          select: { id: true, snapshotData: true },
        });
        if (!snapshot) {
          throw new ConflictException(
            'Offline menu snapshot is unavailable for this user',
          );
        }
        const menu = this.parseSnapshot(snapshot.snapshotData);
        const byProductId = new Map(
          menu.products.map((product) => [product.productId, product]),
        );
        const lines = dto.items.map((item) => {
          const product = byProductId.get(item.productId);
          if (!product) {
            throw new ConflictException(
              'An offline order item is not present in its saved menu snapshot',
            );
          }
          return this.prepareSnapshotLine(product, item.quantity);
        });
        const totalAmount = this.totalAmount(lines);
        const order = await transaction.order.create({
          data: {
            clientId: dto.clientId,
            clientRequestHash: requestHash,
            source: OrderSource.OFFLINE,
            type: dto.type,
            tableNumber: this.tableNumber(dto.type, dto.tableNumber),
            status: OrderStatus.CLOSED,
            totalAmount,
            createdById: actor.id,
            closedById: actor.id,
            offlineSnapshotId: snapshot.id,
            closedAt: new Date(dto.closedAt),
            items: { create: lines.map((line) => this.orderItemData(line)) },
          },
        });
        await transaction.payment.create({
          data: {
            orderId: order.id,
            actorId: actor.id,
            method: dto.paymentMethod,
            amount: totalAmount,
            paidAt: new Date(dto.closedAt),
            idempotencyKey: `offline:${dto.clientId}`,
            requestHash,
          },
        });
        const warnings = await this.consumeRecipeStock(
          transaction,
          order.id,
          actor.id,
          lines,
        );
        const resultOrder = await transaction.order.findUniqueOrThrow({
          where: { id: order.id },
          include: orderInclude,
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: 'OFFLINE_ORDER_SYNCHRONIZED',
            entityType: 'Order',
            entityId: order.id,
            afterData: {
              clientId: dto.clientId,
              totalAmount: totalAmount.toString(),
              paymentMethod: dto.paymentMethod,
              stockWarningCount: warnings.length,
            },
          },
        });
        return { order: resultOrder, warnings };
      });
      return {
        ...this.presentOrder(result.order, actor),
        inventoryWarnings: result.warnings,
      };
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        const replay = await this.prisma.order.findUnique({
          where: { clientId: dto.clientId },
          include: orderInclude,
        });
        if (replay) {
          const order = this.replayOrder(
            replay,
            actor,
            requestHash,
            OrderSource.OFFLINE,
          );
          return { ...order, inventoryWarnings: [] };
        }
      }
      throw this.translateTransactionError(error);
    }
  }

  private async prepareOnlineLines(
    transaction: Prisma.TransactionClient,
    items: OrderItemDto[],
  ): Promise<PreparedLine[]> {
    const products = await transaction.product.findMany({
      where: {
        id: { in: items.map((item) => item.productId) },
        active: true,
        category: { active: true },
      },
      include: {
        recipe: { include: { items: { include: { ingredient: true } } } },
      },
    });
    const byId = new Map(products.map((product) => [product.id, product]));
    if (byId.size !== items.length) {
      throw new NotFoundException('One or more active products were not found');
    }
    return items.map((item) => {
      const product = byId.get(item.productId);
      if (!product) throw new NotFoundException('Active product not found');
      return {
        productId: product.id,
        productNameUz: product.nameUz,
        productNameRu: product.nameRu,
        quantity: item.quantity,
        unit: product.unit,
        saleUnitPrice: product.salePrice,
        lineTotal: product.salePrice.mul(item.quantity).toDecimalPlaces(2),
        costUnitPrice: product.costPrice,
        lineCost: product.costPrice.mul(item.quantity).toDecimalPlaces(4),
        recipe: (product.recipe?.items ?? []).map((recipe) => ({
          ingredientId: recipe.ingredientId,
          quantity: recipe.quantity.toString(),
          unit: recipe.unit,
          ingredientUnit: recipe.ingredient.unit,
          ingredientUnitCost: (
            recipe.ingredient.weightedAverageCost ??
            recipe.ingredient.lastKnownUnitCost ??
            new Prisma.Decimal(0)
          ).toString(),
        })),
      };
    });
  }

  private prepareSnapshotLine(
    product: OfflineProductSnapshot,
    quantity: number,
  ): PreparedLine {
    const saleUnitPrice = new Prisma.Decimal(product.salePrice);
    const costUnitPrice = new Prisma.Decimal(product.costPrice);
    return {
      productId: product.productId,
      productNameUz: product.nameUz,
      productNameRu: product.nameRu,
      quantity,
      unit: product.unit,
      saleUnitPrice,
      lineTotal: saleUnitPrice.mul(quantity).toDecimalPlaces(2),
      costUnitPrice,
      lineCost: costUnitPrice.mul(quantity).toDecimalPlaces(4),
      recipe: product.recipe,
    };
  }

  private async consumeRecipeStock(
    transaction: Prisma.TransactionClient,
    orderId: string,
    actorId: string,
    lines: PreparedLine[],
  ) {
    const required = new Map<
      string,
      { quantity: Prisma.Decimal; unit: MeasurementUnit }
    >();
    for (const line of lines) {
      for (const recipe of line.recipe) {
        const quantity = convertQuantity(
          new Prisma.Decimal(recipe.quantity).mul(line.quantity),
          recipe.unit,
          recipe.ingredientUnit,
        );
        const prior = required.get(recipe.ingredientId);
        required.set(recipe.ingredientId, {
          quantity: (prior?.quantity ?? new Prisma.Decimal(0)).add(quantity),
          unit: recipe.ingredientUnit,
        });
      }
    }

    const operation = await transaction.stockOperation.create({
      data: {
        type: StockOperationType.SALE_CONSUMPTION,
        actorId,
        occurredAt: new Date(),
        comment: `Order ${orderId}`,
        idempotencyKey: `sale:${orderId}`,
        requestHash: this.hashRequest({ orderId, action: 'sale-consumption' }),
        orderId,
      },
    });
    if (required.size === 0) return [];

    const ingredients = await transaction.ingredient.findMany({
      where: { id: { in: [...required.keys()] } },
    });
    const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
    if (byId.size !== required.size) {
      throw new ConflictException('A recipe ingredient no longer exists');
    }
    const warnings: Array<{
      ingredientId: string;
      nameUz: string;
      balanceAfter: string;
    }> = [];
    for (const [ingredientId, consumption] of [...required.entries()].sort(
      ([left], [right]) => left.localeCompare(right),
    )) {
      const ingredient = byId.get(ingredientId);
      if (!ingredient) throw new ConflictException('A recipe ingredient no longer exists');
      if (ingredient.unit !== consumption.unit) {
        throw new ConflictException('Recipe ingredient unit changed unexpectedly');
      }
      const unitCost =
        ingredient.weightedAverageCost ??
        ingredient.lastKnownUnitCost ??
        new Prisma.Decimal(0);
      const balanceAfter = ingredient.quantityOnHand.sub(consumption.quantity);
      await transaction.ingredient.update({
        where: { id: ingredientId },
        data: { quantityOnHand: balanceAfter },
      });
      await transaction.stockMovement.create({
        data: {
          operationId: operation.id,
          ingredientId,
          type: StockMovementType.SALE_CONSUMPTION,
          unit: ingredient.unit,
          quantityDelta: consumption.quantity.negated(),
          balanceBefore: ingredient.quantityOnHand,
          balanceAfter,
          unitCost,
          totalCost: consumption.quantity.mul(unitCost).toDecimalPlaces(4),
        },
      });
      if (balanceAfter.isNegative()) {
        warnings.push({
          ingredientId,
          nameUz: ingredient.nameUz,
          balanceAfter: balanceAfter.toString(),
        });
      }
    }
    return warnings;
  }

  private async getOrderWithWarnings(id: string, actor: AuthenticatedUser) {
    const order = await this.getOrder(id, actor);
    const warnings = await this.prisma.stockMovement.findMany({
      where: {
        type: StockMovementType.SALE_CONSUMPTION,
        operation: { orderId: id },
        balanceAfter: { lt: 0 },
      },
      include: { ingredient: { select: { id: true, nameUz: true } } },
    });
    return {
      ...order,
      inventoryWarnings: warnings.map((movement) => ({
        ingredientId: movement.ingredient.id,
        nameUz: movement.ingredient.nameUz,
        balanceAfter: movement.balanceAfter.toString(),
      })),
    };
  }

  private presentOrder(order: OrderRecord, actor: AuthenticatedUser) {
    if (actor.role === RoleName.ADMIN) return order;
    return {
      ...order,
      items: order.items.map(({ costUnitPrice: _costUnitPrice, lineCost: _lineCost, ...item }) => item),
    };
  }

  private replayOrder(
    order: OrderRecord,
    actor: AuthenticatedUser,
    requestHash: string,
    source: OrderSource,
  ) {
    if (
      order.createdById !== actor.id ||
      order.source !== source ||
      order.clientRequestHash !== requestHash
    ) {
      throw new ConflictException(
        'Client order ID was already used for a different order',
      );
    }
    return this.presentOrder(order, actor);
  }

  private assertPaymentReplay(
    payment: { orderId: string; actorId: string; requestHash: string },
    orderId: string,
    actorId: string,
    requestHash: string,
  ) {
    if (
      payment.orderId !== orderId ||
      payment.actorId !== actorId ||
      payment.requestHash !== requestHash
    ) {
      throw new ConflictException(
        'Idempotency key was already used for a different payment',
      );
    }
  }

  private assertRefundReplay(
    refund: { orderId: string; actorId: string; requestHash: string },
    orderId: string,
    actorId: string,
    requestHash: string,
  ) {
    if (
      refund.orderId !== orderId ||
      refund.actorId !== actorId ||
      refund.requestHash !== requestHash
    ) {
      throw new ConflictException(
        'Idempotency key was already used for a different refund',
      );
    }
  }

  private validateOrderType(type: OrderType, tableNumber?: string) {
    if (type === OrderType.DINE_IN && !tableNumber?.trim()) {
      throw new BadRequestException('A table number is required for dine-in orders');
    }
  }

  private tableNumber(type: OrderType, value?: string) {
    return type === OrderType.DINE_IN ? value?.trim() || null : null;
  }

  private assertUniqueProducts(items: OrderItemDto[]) {
    if (new Set(items.map((item) => item.productId)).size !== items.length) {
      throw new BadRequestException(
        'Each product may appear only once; combine its quantity',
      );
    }
  }

  private normalizedItems(items: OrderItemDto[]) {
    return [...items]
      .map(({ productId, quantity }) => ({ productId, quantity }))
      .sort((left, right) => left.productId.localeCompare(right.productId));
  }

  private orderItemData(line: PreparedLine) {
    return {
      productId: line.productId,
      productNameUz: line.productNameUz,
      productNameRu: line.productNameRu,
      quantity: line.quantity,
      unit: line.unit,
      saleUnitPrice: line.saleUnitPrice,
      lineTotal: line.lineTotal,
      costUnitPrice: line.costUnitPrice,
      lineCost: line.lineCost,
    };
  }

  private totalAmount(lines: PreparedLine[]) {
    return lines
      .reduce(
        (sum, line) => sum.add(line.lineTotal),
        new Prisma.Decimal(0),
      )
      .toDecimalPlaces(2);
  }

  private hashRequest(input: unknown) {
    return createHash('sha256').update(JSON.stringify(input)).digest('hex');
  }

  private validateIdempotencyKey(value: string) {
    const key = value?.trim();
    if (!key || key.length > 100) {
      throw new BadRequestException(
        'A non-empty Idempotency-Key header of at most 100 characters is required',
      );
    }
    return key;
  }

  private isUniqueViolation(error: unknown) {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }

  private async serializable<T>(
    work: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      throw this.translateTransactionError(error);
    }
  }

  private translateTransactionError(error: unknown): Error {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2034') {
        return new ConflictException(
          'Order or stock changed concurrently; retry the operation',
        );
      }
      if (error.code === 'P2002') {
        return new ConflictException('This operation was already recorded');
      }
    }
    return error instanceof Error ? error : new Error('Order operation failed');
  }

  private parseSnapshot(value: Prisma.JsonValue): OfflineMenuSnapshotData {
    if (!this.isJsonObject(value) || value.version !== 1 || !Array.isArray(value.products)) {
      throw new ConflictException('Saved offline menu snapshot is invalid');
    }
    const products = value.products.map((entry) => this.parseProductSnapshot(entry));
    return { version: 1, products };
  }

  private parseProductSnapshot(value: Prisma.JsonValue): OfflineProductSnapshot {
    if (!this.isJsonObject(value) || !Array.isArray(value.recipe)) {
      throw new ConflictException('Saved offline product snapshot is invalid');
    }
    const imageUrl = value.imageUrl;
    if (imageUrl !== null && typeof imageUrl !== 'string') {
      throw new ConflictException('Saved offline product image is invalid');
    }
    return {
      productId: this.jsonString(value.productId),
      nameUz: this.jsonString(value.nameUz),
      nameRu: this.jsonString(value.nameRu),
      salePrice: this.jsonString(value.salePrice),
      costPrice: this.jsonString(value.costPrice),
      unit: this.jsonUnit(value.unit),
      categoryId: this.jsonString(value.categoryId),
      categoryNameUz: this.jsonString(value.categoryNameUz),
      categoryNameRu: this.jsonString(value.categoryNameRu),
      imageUrl,
      recipe: value.recipe.map((entry) => {
        if (!this.isJsonObject(entry)) {
          throw new ConflictException('Saved offline recipe snapshot is invalid');
        }
        return {
          ingredientId: this.jsonString(entry.ingredientId),
          quantity: this.jsonString(entry.quantity),
          unit: this.jsonUnit(entry.unit),
          ingredientUnit: this.jsonUnit(entry.ingredientUnit),
          ingredientUnitCost: this.jsonString(entry.ingredientUnitCost),
        };
      }),
    };
  }

  private isJsonObject(value: Prisma.JsonValue): value is Prisma.JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  private jsonString(value: Prisma.JsonValue | undefined) {
    if (typeof value !== 'string') {
      throw new ConflictException('Saved offline menu snapshot is invalid');
    }
    return value;
  }

  private jsonUnit(value: Prisma.JsonValue | undefined) {
    if (
      typeof value !== 'string' ||
      !Object.values(MeasurementUnit).includes(value as MeasurementUnit)
    ) {
      throw new ConflictException('Saved offline unit is invalid');
    }
    return value as MeasurementUnit;
  }
}
