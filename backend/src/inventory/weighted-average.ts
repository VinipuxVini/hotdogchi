import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface WeightedAverageInput {
  balanceBefore: Prisma.Decimal;
  quantityReceived: Prisma.Decimal;
  previousUnitCost: Prisma.Decimal | null;
  lastKnownUnitCost: Prisma.Decimal | null;
  receivedUnitCost: Prisma.Decimal;
}

export interface WeightedAverageResult {
  balanceAfter: Prisma.Decimal;
  weightedAverageCost: Prisma.Decimal;
  lastKnownUnitCost: Prisma.Decimal;
}

export function calculateWeightedAverage(
  input: WeightedAverageInput,
): WeightedAverageResult {
  if (!input.quantityReceived.isPositive()) {
    throw new ConflictException('Received quantity must be greater than zero');
  }

  const balanceAfter = input.balanceBefore.add(input.quantityReceived);
  let weightedAverageCost: Prisma.Decimal;

  if (input.balanceBefore.isNegative()) {
    weightedAverageCost =
      balanceAfter.isPositive()
        ? input.receivedUnitCost
        : (input.previousUnitCost ??
          input.lastKnownUnitCost ??
          input.receivedUnitCost);
  } else if (input.balanceBefore.isZero()) {
    weightedAverageCost = input.receivedUnitCost;
  } else {
    if (!input.previousUnitCost) {
      throw new ConflictException(
        'Positive stock has no weighted-average unit cost',
      );
    }

    weightedAverageCost = input.balanceBefore
      .mul(input.previousUnitCost)
      .add(input.quantityReceived.mul(input.receivedUnitCost))
      .div(balanceAfter);
  }

  return {
    balanceAfter,
    weightedAverageCost,
    lastKnownUnitCost: weightedAverageCost,
  };
}
