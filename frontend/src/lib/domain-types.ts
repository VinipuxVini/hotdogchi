export type Unit =
  | 'PIECE'
  | 'GRAM'
  | 'KILOGRAM'
  | 'MILLILITER'
  | 'LITER';

export type ProductType = 'FOOD' | 'DRINK' | 'GOODS' | 'OTHER';

export type PaymentMethod = 'CASH' | 'CARD';
export type OrderStatus = 'OPEN' | 'CLOSED' | 'CANCELLED';
export type OrderType = 'DINE_IN' | 'TAKEAWAY';
export type OrderSource = 'ONLINE' | 'OFFLINE';

export type MovementType =
  | 'INITIAL_STOCK'
  | 'PURCHASE'
  | 'SALE_CONSUMPTION'
  | 'WRITE_OFF'
  | 'INVENTORY_SURPLUS'
  | 'INVENTORY_SHORTAGE'
  | 'RETURN_TO_STOCK';

export interface PageResponse<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface Category {
  id: string;
  parentId: string | null;
  parent?: Pick<Category, 'id' | 'nameUz' | 'nameRu'> | null;
  nameUz: string;
  nameRu: string;
  sortOrder: number;
  active: boolean;
}

export interface Product {
  id: string;
  categoryId: string;
  category: Category;
  nameUz: string;
  nameRu: string;
  imageUrl: string | null;
  salePrice: string;
  costPrice: string;
  type: ProductType;
  unit: Unit;
  active: boolean;
  recipe?: {
    items: Array<{
      id: string;
      ingredientId: string;
      quantity: string;
      unit: Unit;
      ingredient: Ingredient;
    }>;
  } | null;
}

export interface Ingredient {
  id: string;
  nameUz: string;
  nameRu: string;
  unit: Unit;
  quantityOnHand: string;
  weightedAverageCost: string | null;
  costEstimated?: boolean;
  minimumStock: string;
  active: boolean;
  isLowStock?: boolean;
}

export interface StockMovement {
  id: string;
  ingredientId: string;
  ingredient: Ingredient;
  type: MovementType;
  unit: Unit;
  quantityDelta: string;
  balanceBefore: string;
  balanceAfter: string;
  unitCost: string;
  totalCost: string;
  createdAt: string;
  operation: {
    id: string;
    type: string;
    idempotencyKey: string;
    actor: { id: string; name: string };
  };
}

export interface Purchase {
  id: string;
  paymentMethod: PaymentMethod;
  totalAmount: string;
  purchasedAt: string;
  operation: {
    actor: { id: string; name: string };
  };
  items: Array<{
    id: string;
    ingredient: Ingredient;
    quantity: string;
    unit: Unit;
    unitPrice: string;
    totalAmount: string;
  }>;
}

export interface InventoryCountItem {
  id: string;
  ingredientId: string;
  ingredient: Ingredient;
  accountedQuantity: string;
  actualQuantity: string | null;
  difference: string | null;
  unitCost: string | null;
}

export interface InventoryCount {
  id: string;
  status: 'DRAFT' | 'CONFIRMED';
  countedAt: string;
  confirmedAt: string | null;
  items: InventoryCountItem[];
}

export interface OrderItem {
  id: string;
  productId: string;
  productNameUz: string;
  productNameRu: string;
  quantity: number;
  unit: Unit;
  saleUnitPrice: string;
  lineTotal: string;
  costUnitPrice?: string;
  lineCost?: string;
}

export interface Order {
  id: string;
  orderNumber: number;
  clientId: string;
  source: OrderSource;
  type: OrderType;
  tableNumber: string | null;
  status: OrderStatus;
  totalAmount: string;
  createdAt: string;
  createdBy: { id: string; name: string; email: string };
  closedBy: { id: string; name: string; email: string } | null;
  closedAt: string | null;
  cancelledAt: string | null;
  items: OrderItem[];
  payment: {
    id: string;
    method: PaymentMethod;
    amount: string;
    paidAt: string;
    actor: { id: string; name: string };
  } | null;
  cancellation: {
    id: string;
    reason: string;
    cancelledAt: string;
    actor: { id: string; name: string };
  } | null;
  refunds: Array<{
    id: string;
    method: PaymentMethod;
    amount: string;
    reason: string;
    refundedAt: string;
    actor: { id: string; name: string };
  }>;
  inventoryWarnings?: Array<{
    ingredientId: string;
    nameUz: string;
    balanceAfter: string;
  }>;
}
