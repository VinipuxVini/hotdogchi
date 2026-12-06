import { BadRequestException } from '@nestjs/common';
import { MeasurementUnit, Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { convertQuantity, convertUnitPrice } from '../src/inventory/units.js';
import { calculateWeightedAverage } from '../src/inventory/weighted-average.js';

describe('inventory calculations', () => {
  it('converts only compatible units without floating-point values', () => {
    expect(convertQuantity('1.25', MeasurementUnit.KILOGRAM, MeasurementUnit.GRAM).toString()).toBe('1250');
    expect(convertQuantity('1.5', MeasurementUnit.LITER, MeasurementUnit.MILLILITER).toString()).toBe('1500');
    expect(convertUnitPrice('5000', MeasurementUnit.KILOGRAM, MeasurementUnit.GRAM).toString()).toBe('5');
    expect(() =>
      convertQuantity('1', MeasurementUnit.PIECE, MeasurementUnit.GRAM),
    ).toThrow(BadRequestException);
  });

  it('uses the quantity-weighted price for positive stock', () => {
    const result = calculateWeightedAverage({
      balanceBefore: new Prisma.Decimal('2'),
      quantityReceived: new Prisma.Decimal('3'),
      previousUnitCost: new Prisma.Decimal('10'),
      lastKnownUnitCost: new Prisma.Decimal('10'),
      receivedUnitCost: new Prisma.Decimal('20'),
    });

    expect(result.balanceAfter.toString()).toBe('5');
    expect(result.weightedAverageCost.toString()).toBe('16');
  });

  it('does not blend negative stock and reprices only the positive remainder', () => {
    const partialCompensation = calculateWeightedAverage({
      balanceBefore: new Prisma.Decimal('-4'),
      quantityReceived: new Prisma.Decimal('3'),
      previousUnitCost: new Prisma.Decimal('12'),
      lastKnownUnitCost: new Prisma.Decimal('12'),
      receivedUnitCost: new Prisma.Decimal('20'),
    });
    expect(partialCompensation.balanceAfter.toString()).toBe('-1');
    expect(partialCompensation.weightedAverageCost.toString()).toBe('12');

    const overCompensation = calculateWeightedAverage({
      balanceBefore: new Prisma.Decimal('-4'),
      quantityReceived: new Prisma.Decimal('6'),
      previousUnitCost: new Prisma.Decimal('12'),
      lastKnownUnitCost: new Prisma.Decimal('12'),
      receivedUnitCost: new Prisma.Decimal('20'),
    });
    expect(overCompensation.balanceAfter.toString()).toBe('2');
    expect(overCompensation.weightedAverageCost.toString()).toBe('20');
  });

  it('uses the actual incoming price when negative stock has no known cost', () => {
    const result = calculateWeightedAverage({
      balanceBefore: new Prisma.Decimal('-1'),
      quantityReceived: new Prisma.Decimal('0.5'),
      previousUnitCost: null,
      lastKnownUnitCost: null,
      receivedUnitCost: new Prisma.Decimal('8.75'),
    });

    expect(result.weightedAverageCost.toString()).toBe('8.75');
    expect(result.lastKnownUnitCost.toString()).toBe('8.75');
  });
});
