import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { OrderStatus, OrderType, PaymentMethod } from '@prisma/client';
import { ListQueryDto } from '../catalog/catalog.dto.js';

export class OrderItemDto {
  @IsUUID()
  productId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateOrderDto {
  @IsUUID()
  clientId!: string;

  @IsEnum(OrderType)
  type!: OrderType;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  tableNumber?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique((item: OrderItemDto) => item.productId)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];
}

export class ReplaceOrderItemsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique((item: OrderItemDto) => item.productId)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];
}

export class UpdateOrderTypeDto {
  @IsEnum(OrderType)
  type!: OrderType;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  tableNumber?: string;
}

export class CloseOrderDto {
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;
}

export class CancelOrderDto {
  @IsString()
  @MaxLength(128)
  password!: string;

  @IsString()
  @MaxLength(1000)
  reason!: string;
}

const MONEY_PATTERN = /^\d{1,12}(?:\.\d{1,2})?$/;

export class CreateRefundDto {
  @Matches(MONEY_PATTERN)
  amount!: string;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @IsString()
  @MaxLength(1000)
  reason!: string;
}

export class OfflineSyncDto {
  @IsUUID()
  clientId!: string;

  @IsUUID()
  snapshotId!: string;

  @IsEnum(OrderType)
  type!: OrderType;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  tableNumber?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique((item: OrderItemDto) => item.productId)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];

  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsDateString()
  closedAt!: string;
}

export class OrderHistoryQueryDto extends ListQueryDto {
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @IsOptional()
  @IsEnum(OrderType)
  type?: OrderType;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}
