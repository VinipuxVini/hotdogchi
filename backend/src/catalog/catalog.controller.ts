import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RoleName } from '@prisma/client';
import { FileInterceptor } from '@nestjs/platform-express';
import { fileTypeFromBuffer } from 'file-type';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import {
  CreateCategoryDto,
  CreateIngredientDto,
  CreateProductDto,
  ListQueryDto,
  ProductListQueryDto,
  ReplaceRecipeDto,
  UpdateCategoryDto,
  UpdateIngredientDto,
  UpdateProductDto,
} from './catalog.dto.js';
import { validateImageBuffer } from './image-validation.js';
import { CatalogService } from './catalog.service.js';

interface UploadedImage {
  buffer: Buffer;
  size: number;
}

const imageTypes = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const;

@ApiTags('categories')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleName.ADMIN, RoleName.CASHIER)
@Controller('categories')
export class CategoriesController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  @ApiOperation({ summary: 'List categories, including nested parents' })
  list(@Query() query: ListQueryDto) {
    return this.catalog.listCategories(query);
  }

  @Post()
  create(
    @Body() dto: CreateCategoryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.catalog.createCategory(dto, actor);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.catalog.updateCategory(id, dto, actor);
  }

  @Delete(':id')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.catalog.deleteCategory(id, actor);
  }
}

@ApiTags('products')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleName.ADMIN, RoleName.CASHIER)
@Controller('products')
export class ProductsController {
  private readonly uploadDirectory: string;

  constructor(
    private readonly catalog: CatalogService,
    config: ConfigService,
  ) {
    this.uploadDirectory = path.resolve(
      config.get<string>('UPLOAD_DIRECTORY') ?? './uploads',
    );
  }

  @Get()
  @ApiOperation({ summary: 'List products with category and recipe details' })
  list(@Query() query: ProductListQueryDto) {
    return this.catalog.listProducts(query);
  }

  @Post()
  create(
    @Body() dto: CreateProductDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.catalog.createProduct(dto, actor);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.catalog.updateProduct(id, dto, actor);
  }

  @Delete(':id')
  deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.catalog.deactivateProduct(id, actor);
  }

  @Put(':id/recipe')
  saveRecipe(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceRecipeDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.catalog.saveRecipe(id, dto, actor);
  }

  @Post(':id/image')
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { image: { type: 'string', format: 'binary' } },
      required: ['image'],
    },
  })
  @ApiOperation({ summary: 'Upload a JPEG, PNG, or WebP product image' })
  async uploadImage(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedImage | undefined,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    if (!file || file.size === 0 || file.size > 5 * 1024 * 1024) {
      throw new BadRequestException('Image must be non-empty and no larger than 5 MB');
    }
    const detectedType = await fileTypeFromBuffer(file.buffer);
    if (!detectedType || !(detectedType.mime in imageTypes)) {
      throw new BadRequestException('Only JPEG, PNG, and WebP images are allowed');
    }
    await validateImageBuffer(file.buffer, detectedType.mime);

    const extension =
      imageTypes[detectedType.mime as keyof typeof imageTypes];
    const filename = `${randomUUID()}.${extension}`;
    const destination = path.join(this.uploadDirectory, filename);
    await mkdir(this.uploadDirectory, { recursive: true });
    await writeFile(destination, file.buffer, { flag: 'wx' });
    try {
      const product = await this.catalog.setProductImage(
        id,
        `/uploads/${filename}`,
        actor,
      );
      return product;
    } catch (error) {
      await unlink(destination);
      throw error;
    }
  }
}

@ApiTags('ingredients')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleName.ADMIN, RoleName.CASHIER)
@Controller('ingredients')
export class IngredientsController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  @ApiOperation({ summary: 'List ingredients and low-stock warnings' })
  list(@Query() query: ListQueryDto) {
    return this.catalog.listIngredients(query);
  }

  @Post()
  create(
    @Body() dto: CreateIngredientDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.catalog.createIngredient(dto, actor);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIngredientDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.catalog.updateIngredient(id, dto, actor);
  }

  @Delete(':id')
  deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.catalog.updateIngredient(
      id,
      { active: false },
      actor,
    );
  }
}

