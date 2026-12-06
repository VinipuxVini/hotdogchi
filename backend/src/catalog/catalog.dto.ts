import { PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MeasurementUnit, ProductType } from '@prisma/client';

const DECIMAL_PATTERN = /^\d{1,10}(?:\.\d{1,6})?$/;
const SALE_PRICE_PATTERN = /^\d{1,10}(?:\.\d{1,2})?$/;
const COST_PRICE_PATTERN = /^\d{1,10}(?:\.\d{1,4})?$/;

export class ListQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  active?: boolean;
}

export class CreateCategoryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  nameUz!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  nameRu!: string;

  @ValidateIf((_object, value: unknown) => value !== undefined && value !== null)
  @IsUUID()
  parentId?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder = 0;

  @IsOptional()
  @IsBoolean()
  active = true;
}

export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}

export class CreateProductDto {
  @IsUUID()
  categoryId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(160)
  nameUz!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(160)
  nameRu!: string;

  @Matches(SALE_PRICE_PATTERN)
  salePrice!: string;

  @Matches(COST_PRICE_PATTERN)
  costPrice!: string;

  @IsEnum(ProductType)
  type!: ProductType;

  @IsEnum(MeasurementUnit)
  unit!: MeasurementUnit;

  @IsOptional()
  @IsBoolean()
  active = true;
}

export class UpdateProductDto extends PartialType(CreateProductDto) {}

export class ProductListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  categoryId?: string;
}

export class CreateIngredientDto {
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  nameUz!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(160)
  nameRu!: string;

  @IsEnum(MeasurementUnit)
  unit!: MeasurementUnit;

  @Matches(DECIMAL_PATTERN)
  initialUnitCost!: string;

  @IsOptional()
  @Matches(DECIMAL_PATTERN)
  minimumStock?: string;

  @IsOptional()
  @IsBoolean()
  active = true;
}

export class UpdateIngredientDto extends PartialType(CreateIngredientDto) {}

export class RecipeItemDto {
  @IsUUID()
  ingredientId!: string;

  @Matches(DECIMAL_PATTERN)
  quantity!: string;

  @IsEnum(MeasurementUnit)
  unit!: MeasurementUnit;
}

export class ReplaceRecipeDto {
  @IsArray()
  @ArrayMinSize(0)
  @ValidateNested({ each: true })
  @Type(() => RecipeItemDto)
  items!: RecipeItemDto[];

  @IsOptional()
  @Matches(DECIMAL_PATTERN)
  manualCost?: string;
}
