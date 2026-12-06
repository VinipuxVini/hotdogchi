import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  MeasurementUnit,
  PaymentMethod,
  StockMovementType,
  WriteOffReason,
} from '@prisma/client';
import { ListQueryDto } from '../catalog/catalog.dto.js';

const DECIMAL_PATTERN = /^\d{1,10}(?:\.\d{1,6})?$/;

export class StockOperationDto {
  @IsUUID()
  ingredientId!: string;

  @Matches(DECIMAL_PATTERN)
  quantity!: string;

  @IsEnum(MeasurementUnit)
  unit!: MeasurementUnit;

  @IsDateString()
  occurredAt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class OpeningStockDto extends StockOperationDto {
  @Matches(DECIMAL_PATTERN)
  unitCost!: string;
}

export class PurchaseItemDto {
  @IsUUID()
  ingredientId!: string;

  @Matches(DECIMAL_PATTERN)
  quantity!: string;

  @IsEnum(MeasurementUnit)
  unit!: MeasurementUnit;

  @Matches(DECIMAL_PATTERN)
  unitPrice!: string;
}

export class CreatePurchaseDto {
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsDateString()
  purchasedAt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PurchaseItemDto)
  items!: PurchaseItemDto[];
}

export class CreateWriteOffDto extends StockOperationDto {
  @IsEnum(WriteOffReason)
  reason!: WriteOffReason;
}

export class CreateReturnReceiptDto extends StockOperationDto {
  @IsString()
  @MaxLength(240)
  reason!: string;
}

export class InventoryQueryDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  ingredientId?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsEnum(StockMovementType)
  type?: StockMovementType;
}

export class UpdateInventoryCountItemDto {
  @Matches(DECIMAL_PATTERN)
  actualQuantity!: string;
}
