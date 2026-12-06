import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, RoleName } from '@prisma/client';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CreateCategoryDto,
  CreateIngredientDto,
  CreateProductDto,
  ListQueryDto,
  ReplaceRecipeDto,
  UpdateCategoryDto,
  UpdateIngredientDto,
  UpdateProductDto,
} from './catalog.dto.js';
import { convertQuantity } from '../inventory/units.js';

const productWithRecipe = {
  category: true,
  recipe: { include: { items: { include: { ingredient: true } } } },
} satisfies Prisma.ProductInclude;

const ingredientSelection = {
  id: true,
  nameUz: true,
  nameRu: true,
  unit: true,
  quantityOnHand: true,
  weightedAverageCost: true,
  costEstimated: true,
  minimumStock: true,
  active: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.IngredientSelect;

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async listCategories(query: ListQueryDto) {
    const where: Prisma.CategoryWhereInput = {
      ...(query.active === undefined ? {} : { active: query.active }),
      ...(query.search
        ? {
            OR: [
              { nameUz: { contains: query.search, mode: 'insensitive' } },
              { nameRu: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.category.findMany({
        where,
        include: { parent: { select: { id: true, nameUz: true, nameRu: true } } },
        orderBy: [{ sortOrder: 'asc' }, { nameUz: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.category.count({ where }),
    ]);
    return { data, page: query.page, pageSize: query.pageSize, total };
  }

  async createCategory(dto: CreateCategoryDto, actor: AuthenticatedUser) {
    const nameUz = this.requiredText(dto.nameUz, 'Uzbek category name');
    const nameRu = this.requiredText(dto.nameRu, 'Russian category name');

    return this.prisma.$transaction(async (transaction) => {
      await this.assertActiveParent(transaction, dto.parentId ?? null);
      const category = await transaction.category.create({
        data: {
          nameUz,
          nameRu,
          parentId: dto.parentId ?? null,
          sortOrder: dto.sortOrder ?? 0,
          active: dto.active ?? true,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'CATEGORY_CREATED',
          entityType: 'Category',
          entityId: category.id,
          afterData: {
            nameUz: category.nameUz,
            nameRu: category.nameRu,
            parentId: category.parentId,
          },
        },
      });
      return category;
    });
  }

  async updateCategory(
    id: string,
    dto: UpdateCategoryDto,
    actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.category.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Category not found');

      const parentId =
        dto.parentId === undefined ? current.parentId : dto.parentId;
      if (
        dto.active === false &&
        (await transaction.category.count({
          where: { parentId: id, active: true },
        }))
      ) {
        throw new ConflictException(
          'Deactivate active subcategories before deactivating this category',
        );
      }
      if (parentId) {
        await this.assertActiveParent(transaction, parentId, id);
      }

      const updated = await transaction.category.update({
        where: { id },
        data: {
          ...(dto.nameUz === undefined
            ? {}
            : { nameUz: this.requiredText(dto.nameUz, 'Uzbek category name') }),
          ...(dto.nameRu === undefined
            ? {}
            : { nameRu: this.requiredText(dto.nameRu, 'Russian category name') }),
          ...(dto.parentId === undefined ? {} : { parentId: dto.parentId }),
          ...(dto.sortOrder === undefined ? {} : { sortOrder: dto.sortOrder }),
          ...(dto.active === undefined ? {} : { active: dto.active }),
        },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'CATEGORY_UPDATED',
          entityType: 'Category',
          entityId: id,
          beforeData: {
            nameUz: current.nameUz,
            nameRu: current.nameRu,
            parentId: current.parentId,
            sortOrder: current.sortOrder,
            active: current.active,
          },
          afterData: {
            nameUz: updated.nameUz,
            nameRu: updated.nameRu,
            parentId: updated.parentId,
            sortOrder: updated.sortOrder,
            active: updated.active,
          },
        },
      });
      return updated;
    });
  }

  async deleteCategory(id: string, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (transaction) => {
      const category = await transaction.category.findUnique({
        where: { id },
        include: { _count: { select: { children: true, products: true } } },
      });
      if (!category) throw new NotFoundException('Category not found');
      if (category._count.children || category._count.products) {
        throw new ConflictException(
          'Category cannot be deleted while it has subcategories or products',
        );
      }
      await transaction.category.delete({ where: { id } });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'CATEGORY_DELETED',
          entityType: 'Category',
          entityId: id,
          beforeData: { nameUz: category.nameUz, nameRu: category.nameRu },
        },
      });
      return { id, deleted: true };
    });
  }

  async listProducts(query: ListQueryDto & { categoryId?: string }) {
    const where: Prisma.ProductWhereInput = {
      ...(query.active === undefined ? {} : { active: query.active }),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.search
        ? {
            OR: [
              { nameUz: { contains: query.search, mode: 'insensitive' } },
              { nameRu: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        include: productWithRecipe,
        orderBy: [{ nameUz: 'asc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);
    return { data, page: query.page, pageSize: query.pageSize, total };
  }

  async createProduct(dto: CreateProductDto, actor: AuthenticatedUser) {
    const category = await this.prisma.category.findFirst({
      where: { id: dto.categoryId, active: true },
      select: { id: true },
    });
    if (!category) throw new NotFoundException('Active category not found');

    return this.prisma.$transaction(async (transaction) => {
      const product = await transaction.product.create({
        data: {
          categoryId: dto.categoryId,
          nameUz: this.requiredText(dto.nameUz, 'Uzbek product name'),
          nameRu: this.requiredText(dto.nameRu, 'Russian product name'),
          salePrice: this.positiveDecimal(dto.salePrice, 'Sale price'),
          costPrice: this.nonNegativeDecimal(dto.costPrice, 'Cost price'),
          type: dto.type,
          unit: dto.unit,
          active: dto.active ?? true,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'PRODUCT_CREATED',
          entityType: 'Product',
          entityId: product.id,
          afterData: {
            categoryId: product.categoryId,
            nameUz: product.nameUz,
            nameRu: product.nameRu,
            salePrice: product.salePrice.toString(),
            costPrice: product.costPrice.toString(),
            type: product.type,
            unit: product.unit,
          },
        },
      });
      return product;
    });
  }

  async updateProduct(
    id: string,
    dto: UpdateProductDto,
    actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.product.findUnique({
        where: { id },
        include: { recipe: { select: { id: true } } },
      });
      if (!current) throw new NotFoundException('Product not found');
      if (dto.active === true && !current.active) {
        const inactiveRecipeIngredients = await transaction.recipeItem.count({
          where: {
            recipe: { productId: id },
            ingredient: { active: false },
          },
        });
        if (inactiveRecipeIngredients) {
          throw new ConflictException(
            'Reactivate recipe ingredients before activating the product',
          );
        }
      }
      if (dto.categoryId) {
        const category = await transaction.category.findFirst({
          where: { id: dto.categoryId, active: true },
          select: { id: true },
        });
        if (!category) throw new NotFoundException('Active category not found');
      }
      if (
        dto.costPrice !== undefined &&
        current.recipe &&
        actor.role !== RoleName.ADMIN
      ) {
        throw new ForbiddenException(
          'Only an administrator can override recipe-based cost',
        );
      }
      const updated = await transaction.product.update({
        where: { id },
        data: {
          ...(dto.categoryId ? { categoryId: dto.categoryId } : {}),
          ...(dto.nameUz === undefined
            ? {}
            : { nameUz: this.requiredText(dto.nameUz, 'Uzbek product name') }),
          ...(dto.nameRu === undefined
            ? {}
            : { nameRu: this.requiredText(dto.nameRu, 'Russian product name') }),
          ...(dto.salePrice === undefined
            ? {}
            : { salePrice: this.positiveDecimal(dto.salePrice, 'Sale price') }),
          ...(dto.costPrice === undefined
            ? {}
            : { costPrice: this.nonNegativeDecimal(dto.costPrice, 'Cost price') }),
          ...(dto.type === undefined ? {} : { type: dto.type }),
          ...(dto.unit === undefined ? {} : { unit: dto.unit }),
          ...(dto.active === undefined ? {} : { active: dto.active }),
        },
        include: productWithRecipe,
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'PRODUCT_UPDATED',
          entityType: 'Product',
          entityId: id,
          beforeData: {
            categoryId: current.categoryId,
            nameUz: current.nameUz,
            nameRu: current.nameRu,
            salePrice: current.salePrice.toString(),
            costPrice: current.costPrice.toString(),
            active: current.active,
          },
          afterData: {
            categoryId: updated.categoryId,
            nameUz: updated.nameUz,
            nameRu: updated.nameRu,
            salePrice: updated.salePrice.toString(),
            costPrice: updated.costPrice.toString(),
            active: updated.active,
          },
        },
      });
      return updated;
    });
  }

  async setProductImage(id: string, imageUrl: string, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.product.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Product not found');
      const product = await transaction.product.update({
        where: { id },
        data: { imageUrl },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'PRODUCT_IMAGE_UPDATED',
          entityType: 'Product',
          entityId: id,
          beforeData: { imageUrl: current.imageUrl },
          afterData: { imageUrl },
        },
      });
      return product;
    });
  }

  async deactivateProduct(id: string, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.product.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Product not found');
      const product = await transaction.product.update({
        where: { id },
        data: { active: false },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'PRODUCT_DEACTIVATED',
          entityType: 'Product',
          entityId: id,
          beforeData: { active: current.active },
          afterData: { active: false },
        },
      });
      return product;
    });
  }

  async listIngredients(query: ListQueryDto) {
    const where: Prisma.IngredientWhereInput = {
      ...(query.active === undefined ? {} : { active: query.active }),
      ...(query.search
        ? {
            OR: [
              { nameUz: { contains: query.search, mode: 'insensitive' } },
              { nameRu: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [ingredients, total] = await this.prisma.$transaction([
      this.prisma.ingredient.findMany({
        where,
        select: ingredientSelection,
        orderBy: [{ nameUz: 'asc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.ingredient.count({ where }),
    ]);
    return {
      data: ingredients.map((ingredient) => ({
        ...ingredient,
        isLowStock: ingredient.quantityOnHand.lessThanOrEqualTo(
          ingredient.minimumStock,
        ),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async createIngredient(dto: CreateIngredientDto, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (transaction) => {
      const initialUnitCost = this.nonNegativeDecimal(
        dto.initialUnitCost,
        'Initial unit cost estimate',
      );
      const ingredient = await transaction.ingredient.create({
        data: {
          nameUz: this.requiredText(dto.nameUz, 'Uzbek ingredient name'),
          nameRu: this.requiredText(dto.nameRu, 'Russian ingredient name'),
          unit: dto.unit,
          minimumStock:
            dto.minimumStock === undefined
              ? new Prisma.Decimal(0)
              : this.nonNegativeDecimal(dto.minimumStock, 'Minimum stock'),
          weightedAverageCost: initialUnitCost,
          lastKnownUnitCost: initialUnitCost,
          costEstimated: true,
          active: dto.active ?? true,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'INGREDIENT_CREATED',
          entityType: 'Ingredient',
          entityId: ingredient.id,
          afterData: {
            nameUz: ingredient.nameUz,
            nameRu: ingredient.nameRu,
            unit: ingredient.unit,
            minimumStock: ingredient.minimumStock.toString(),
            unitCostEstimate: initialUnitCost.toString(),
          },
        },
      });
      return ingredient;
    });
  }

  async updateIngredient(
    id: string,
    dto: UpdateIngredientDto,
    actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.ingredient.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Ingredient not found');
      const estimate =
        dto.initialUnitCost === undefined
          ? undefined
          : this.nonNegativeDecimal(
              dto.initialUnitCost,
              'Initial unit cost estimate',
            );
      if (dto.initialUnitCost !== undefined) {
        const movementCount = await transaction.stockMovement.count({
          where: { ingredientId: id },
        });
        if (movementCount || !current.quantityOnHand.isZero()) {
          throw new ConflictException(
            'The cost estimate cannot change after the first stock movement',
          );
        }
      }
      if (dto.unit && dto.unit !== current.unit) {
        const [movementCount, recipeCount] = await Promise.all([
          transaction.stockMovement.count({ where: { ingredientId: id } }),
          transaction.recipeItem.count({ where: { ingredientId: id } }),
        ]);
        if (movementCount || recipeCount) {
          throw new ConflictException(
            'Unit cannot change after the ingredient is used in stock history or a recipe',
          );
        }
      }
      if (dto.active === false) {
        const productCount = await transaction.recipeItem.count({
          where: {
            ingredientId: id,
            recipe: { product: { active: true } },
          },
        });
        if (productCount) {
          throw new ConflictException(
            'Remove the ingredient from active product recipes before deactivation',
          );
        }
      }
      const ingredient = await transaction.ingredient.update({
        where: { id },
        data: {
          ...(dto.nameUz === undefined
            ? {}
            : {
                nameUz: this.requiredText(dto.nameUz, 'Uzbek ingredient name'),
              }),
          ...(dto.nameRu === undefined
            ? {}
            : {
                nameRu: this.requiredText(dto.nameRu, 'Russian ingredient name'),
              }),
          ...(dto.unit === undefined ? {} : { unit: dto.unit }),
          ...(dto.minimumStock === undefined
            ? {}
            : {
                minimumStock: this.nonNegativeDecimal(
                  dto.minimumStock,
                  'Minimum stock',
                ),
              }),
          ...(dto.active === undefined ? {} : { active: dto.active }),
          ...(dto.initialUnitCost === undefined
            ? {}
            : {
                weightedAverageCost: estimate,
                lastKnownUnitCost: estimate,
                costEstimated: true,
              }),
        },
      });
      if (dto.initialUnitCost !== undefined) {
        await this.recalculateProductCosts(transaction, [id], actor.id);
      }
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'INGREDIENT_UPDATED',
          entityType: 'Ingredient',
          entityId: id,
          beforeData: {
            nameUz: current.nameUz,
            nameRu: current.nameRu,
            unit: current.unit,
            minimumStock: current.minimumStock.toString(),
            weightedAverageCost: current.weightedAverageCost?.toString() ?? null,
            active: current.active,
          },
          afterData: {
            nameUz: ingredient.nameUz,
            nameRu: ingredient.nameRu,
            unit: ingredient.unit,
            minimumStock: ingredient.minimumStock.toString(),
            weightedAverageCost:
              ingredient.weightedAverageCost?.toString() ?? null,
            active: ingredient.active,
          },
        },
      });
      return ingredient;
    });
  }

  async saveRecipe(
    productId: string,
    dto: ReplaceRecipeDto,
    actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const product = await transaction.product.findUnique({
        where: { id: productId },
        include: { recipe: { include: { items: true } } },
      });
      if (!product) throw new NotFoundException('Product not found');

      if (dto.items.length === 0) {
        if (product.recipe && actor.role !== RoleName.ADMIN) {
          throw new ForbiddenException(
            'Only an administrator can remove a recipe and set manual cost',
          );
        }
        if (dto.manualCost === undefined) {
          throw new ConflictException(
            'A manual cost is required when removing a recipe',
          );
        }
        const manualCost = this.nonNegativeDecimal(dto.manualCost, 'Manual cost');
        if (product.recipe) {
          await transaction.recipe.delete({ where: { productId } });
        }
        await transaction.product.update({
          where: { id: productId },
          data: { costPrice: manualCost },
        });
      } else {
        const ingredientIds = dto.items.map((item) => item.ingredientId);
        if (new Set(ingredientIds).size !== ingredientIds.length) {
          throw new ConflictException(
            'A recipe can contain each ingredient only once',
          );
        }
        const ingredients = await transaction.ingredient.findMany({
          where: { id: { in: ingredientIds }, active: true },
        });
        if (ingredients.length !== ingredientIds.length) {
          throw new NotFoundException('One or more active ingredients not found');
        }
        const byId = new Map(ingredients.map((item) => [item.id, item]));
        let cost = new Prisma.Decimal(0);
        for (const item of dto.items) {
          const ingredient = byId.get(item.ingredientId);
          if (!ingredient) throw new NotFoundException('Ingredient not found');
          const quantity = this.positiveDecimal(item.quantity, 'Recipe quantity');
          if (!ingredient.weightedAverageCost) {
            throw new ConflictException(
              `Record an initial stock cost or purchase for ${ingredient.nameUz} before using it in a recipe`,
            );
          }
          cost = cost.add(
            convertQuantity(quantity, item.unit, ingredient.unit).mul(
              ingredient.weightedAverageCost,
            ),
          );
        }

        await transaction.recipe.upsert({
          where: { productId },
          create: {
            productId,
            items: {
              create: dto.items.map((item) => ({
                ingredientId: item.ingredientId,
                quantity: this.positiveDecimal(item.quantity, 'Recipe quantity'),
                unit: item.unit,
              })),
            },
          },
          update: {
            items: {
              deleteMany: {},
              create: dto.items.map((item) => ({
                ingredientId: item.ingredientId,
                quantity: this.positiveDecimal(item.quantity, 'Recipe quantity'),
                unit: item.unit,
              })),
            },
          },
        });
        await transaction.product.update({
          where: { id: productId },
          data: { costPrice: cost },
        });
      }

      const updated = await transaction.product.findUniqueOrThrow({
        where: { id: productId },
        include: productWithRecipe,
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'PRODUCT_RECIPE_UPDATED',
          entityType: 'Product',
          entityId: productId,
          beforeData: {
            costPrice: product.costPrice.toString(),
            recipeItems: product.recipe?.items.map((item) => ({
              ingredientId: item.ingredientId,
              quantity: item.quantity.toString(),
              unit: item.unit,
            })) ?? [],
          },
          afterData: {
            costPrice: updated.costPrice.toString(),
            recipeItems: updated.recipe?.items.map((item) => ({
              ingredientId: item.ingredientId,
              quantity: item.quantity.toString(),
              unit: item.unit,
            })) ?? [],
          },
        },
      });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async recalculateProductCosts(
    transaction: Prisma.TransactionClient,
    ingredientIds: string[],
    actorId: string,
  ): Promise<void> {
    if (ingredientIds.length === 0) return;
    const recipes = await transaction.recipe.findMany({
      where: {
        items: { some: { ingredientId: { in: ingredientIds } } },
      },
      include: {
        product: true,
        items: { include: { ingredient: true } },
      },
    });
    for (const recipe of recipes) {
      let totalCost = new Prisma.Decimal(0);
      for (const item of recipe.items) {
        if (!item.ingredient.weightedAverageCost) {
          throw new ConflictException(
            `Ingredient ${item.ingredient.nameUz} has no known cost`,
          );
        }
        totalCost = totalCost.add(
          convertQuantity(
            item.quantity,
            item.unit,
            item.ingredient.unit,
          ).mul(item.ingredient.weightedAverageCost),
        );
      }
      if (!recipe.product.costPrice.equals(totalCost)) {
        await transaction.product.update({
          where: { id: recipe.productId },
          data: { costPrice: totalCost },
        });
        await transaction.auditLog.create({
          data: {
            actorId,
            action: 'PRODUCT_COST_RECALCULATED',
            entityType: 'Product',
            entityId: recipe.productId,
            beforeData: { costPrice: recipe.product.costPrice.toString() },
            afterData: { costPrice: totalCost.toString() },
          },
        });
      }
    }
  }

  private async assertActiveParent(
    transaction: Prisma.TransactionClient,
    parentId: string | null,
    categoryId?: string,
  ): Promise<void> {
    if (!parentId) return;
    if (parentId === categoryId) {
      throw new ConflictException('A category cannot be its own parent');
    }
    let parent = await transaction.category.findUnique({
      where: { id: parentId },
      select: { id: true, parentId: true, active: true },
    });
    if (!parent || !parent.active) {
      throw new NotFoundException('Active parent category not found');
    }
    while (parent) {
      if (!parent.active) {
        throw new ConflictException(
          'A category cannot be nested under an inactive category',
        );
      }
      if (parent.id === categoryId) {
        throw new ConflictException('Category nesting cannot contain a cycle');
      }
      if (!parent.parentId) break;
      parent = await transaction.category.findUnique({
        where: { id: parent.parentId },
        select: { id: true, parentId: true, active: true },
      });
    }
  }

  private positiveDecimal(value: string, label: string): Prisma.Decimal {
    const decimal = new Prisma.Decimal(value);
    if (!decimal.isPositive()) {
      throw new ConflictException(`${label} must be greater than zero`);
    }
    return decimal;
  }

  private nonNegativeDecimal(value: string, label: string): Prisma.Decimal {
    const decimal = new Prisma.Decimal(value);
    if (decimal.isNegative()) {
      throw new ConflictException(`${label} cannot be negative`);
    }
    return decimal;
  }

  private requiredText(value: string, label: string): string {
    const text = value.trim();
    if (!text) throw new ConflictException(`${label} cannot be blank`);
    return text;
  }
}
