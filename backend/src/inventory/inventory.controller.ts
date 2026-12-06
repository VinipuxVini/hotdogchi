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
import {
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RoleName } from '@prisma/client';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import {
  CreatePurchaseDto,
  CreateReturnReceiptDto,
  CreateWriteOffDto,
  InventoryQueryDto,
  OpeningStockDto,
  UpdateInventoryCountItemDto,
} from './inventory.dto.js';
import { InventoryService } from './inventory.service.js';

@ApiTags('inventory')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleName.ADMIN, RoleName.CASHIER)
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Post('opening-stock')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Record an ingredient opening balance and cost' })
  openingStock(
    @Body() dto: OpeningStockDto,
    @Headers('idempotency-key') key: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.inventory.createOpeningStock(dto, key, actor);
  }

  @Post('purchases')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Confirm a purchase and receive stock atomically' })
  createPurchase(
    @Body() dto: CreatePurchaseDto,
    @Headers('idempotency-key') key: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.inventory.createPurchase(dto, key, actor);
  }

  @Get('purchases')
  @ApiOperation({ summary: 'List procurement records separately from expenses' })
  listPurchases(@Query() query: InventoryQueryDto) {
    return this.inventory.listPurchases(query);
  }

  @Post('write-offs')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Confirm a stock write-off at current weighted cost' })
  createWriteOff(
    @Body() dto: CreateWriteOffDto,
    @Headers('idempotency-key') key: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.inventory.createWriteOff(dto, key, actor);
  }

  @Post('returns')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Receive usable returned ingredient stock explicitly' })
  createReturn(
    @Body() dto: CreateReturnReceiptDto,
    @Headers('idempotency-key') key: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.inventory.createReturnReceipt(dto, key, actor);
  }

  @Get('counts')
  @ApiOperation({ summary: 'List inventory counts and their item snapshots' })
  listCounts(@Query() query: InventoryQueryDto) {
    return this.inventory.listInventoryCounts(query);
  }

  @Post('counts')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Start a count with current accounted balances' })
  startCount(
    @Headers('idempotency-key') key: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.inventory.createInventoryCount(key, actor);
  }

  @Patch('counts/:countId/items/:itemId')
  recordCountItem(
    @Param('countId', ParseUUIDPipe) countId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateInventoryCountItemDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.inventory.updateInventoryCountItem(
      countId,
      itemId,
      dto,
      actor,
    );
  }

  @Post('counts/:countId/confirm')
  @ApiOperation({ summary: 'Confirm count and apply stock adjustments atomically' })
  confirmCount(
    @Param('countId', ParseUUIDPipe) countId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.inventory.confirmInventoryCount(countId, actor);
  }

  @Get('movements')
  @ApiOperation({ summary: 'Search immutable stock movement history' })
  listMovements(@Query() query: InventoryQueryDto) {
    return this.inventory.listStockMovements(query);
  }
}
