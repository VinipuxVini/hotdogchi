import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleName } from '@prisma/client';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import {
  CancelOrderDto,
  CloseOrderDto,
  CreateOrderDto,
  CreateRefundDto,
  OfflineSyncDto,
  OrderHistoryQueryDto,
  ReplaceOrderItemsDto,
  UpdateOrderTypeDto,
} from './orders.dto.js';
import { OrdersService } from './orders.service.js';

@ApiTags('orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleName.ADMIN, RoleName.CASHIER)
@Controller()
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get('offline/menu')
  @ApiOperation({ summary: 'Download the latest signed-by-storage offline menu snapshot' })
  offlineMenu(@CurrentUser() actor: AuthenticatedUser) {
    return this.orders.getOfflineMenu(actor);
  }

  @Post('offline/orders/sync')
  @ApiOperation({ summary: 'Idempotently synchronize an offline closed order' })
  syncOfflineOrder(
    @Body() dto: OfflineSyncDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.orders.syncOfflineOrder(dto, actor);
  }

  @Get('orders')
  @ApiOperation({ summary: 'List orders with date, status, type, and tender filters' })
  list(
    @Query() query: OrderHistoryQueryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.orders.listOrders(query, actor);
  }

  @Post('orders')
  @ApiOperation({ summary: 'Create an editable online order' })
  create(
    @Body() dto: CreateOrderDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.orders.createOrder(dto, actor);
  }

  @Patch('orders/:id/items')
  @ApiOperation({ summary: 'Replace lines on an open order' })
  replaceItems(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceOrderItemsDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.orders.replaceOrderItems(id, dto, actor);
  }

  @Patch('orders/:id/type')
  @ApiOperation({ summary: 'Change type or table number on an open order' })
  updateType(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderTypeDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.orders.updateOrderType(id, dto, actor);
  }

  @Post('orders/:id/close')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Close order, take full tender, and consume recipe stock atomically' })
  close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseOrderDto,
    @Headers('idempotency-key') key: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.orders.closeOrder(id, dto, key, actor);
  }

  @Post('orders/:id/cancel')
  @ApiOperation({ summary: 'Cancel a closed order after password confirmation' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelOrderDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.orders.cancelOrder(id, dto, actor);
  }

  @Post('orders/:id/refunds')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Record a separate cash or card refund' })
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateRefundDto,
    @Headers('idempotency-key') key: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.orders.createRefund(id, dto, key, actor);
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'Get an order and its payment, cancellation, and refund history' })
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.orders.getOrder(id, actor);
  }
}
