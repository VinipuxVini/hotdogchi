import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { MeasurementUnit } from '@prisma/client';

const unitDefinition: Record<
  MeasurementUnit,
  { dimension: 'count' | 'mass' | 'volume'; baseUnits: number }
> = {
  PIECE: { dimension: 'count', baseUnits: 1 },
  GRAM: { dimension: 'mass', baseUnits: 1 },
  KILOGRAM: { dimension: 'mass', baseUnits: 1000 },
  MILLILITER: { dimension: 'volume', baseUnits: 1 },
  LITER: { dimension: 'volume', baseUnits: 1000 },
};

function assertCompatible(
  from: MeasurementUnit,
  to: MeasurementUnit,
): void {
  if (unitDefinition[from].dimension !== unitDefinition[to].dimension) {
    throw new BadRequestException(
      `Cannot convert ${from} to incompatible unit ${to}`,
    );
  }
}

export function convertQuantity(
  quantity: Prisma.Decimal | string,
  from: MeasurementUnit,
  to: MeasurementUnit,
): Prisma.Decimal {
  assertCompatible(from, to);
  return new Prisma.Decimal(quantity)
    .mul(unitDefinition[from].baseUnits)
    .div(unitDefinition[to].baseUnits);
}

export function convertUnitPrice(
  price: Prisma.Decimal | string,
  from: MeasurementUnit,
  to: MeasurementUnit,
): Prisma.Decimal {
  assertCompatible(from, to);
  return new Prisma.Decimal(price)
    .mul(unitDefinition[to].baseUnits)
    .div(unitDefinition[from].baseUnits);
}
