import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api';
import type {
  Category,
  Ingredient,
  PageResponse,
  Product,
  ProductType,
  Unit,
} from '../../lib/domain-types';
import { useAuthStore } from '../../stores/auth-store';
import {
  DataTable,
  DomainField,
  DomainInput,
  DomainSelect,
  FormNotice,
  localizedName,
  PageFrame,
  SearchPager,
  SelectOptions,
  unitNames,
  units,
  useDomainText,
  usePagedData,
} from './shared';

const productTypeOptions: Array<{ value: ProductType; labelKey: 'food' | 'drink' | 'goods' | 'other' }> = [
  { value: 'FOOD', labelKey: 'food' },
  { value: 'DRINK', labelKey: 'drink' },
  { value: 'GOODS', labelKey: 'goods' },
  { value: 'OTHER', labelKey: 'other' },
];

function useCategoriesOptions() {
  return useQuery({
    queryKey: ['category-options'],
    queryFn: () =>
      apiRequest<PageResponse<Category>>(
        '/categories?page=1&pageSize=100&active=true',
      ),
  });
}

function useIngredientOptions() {
  return useQuery({
    queryKey: ['ingredient-options'],
    queryFn: () =>
      apiRequest<PageResponse<Ingredient>>(
        '/ingredients?page=1&pageSize=100&active=true',
      ),
  });
}

export function CategoriesPage() {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const queryClient = useQueryClient();
  const categoryOptions = useCategoriesOptions();
  const list = usePagedData<Category>('categories', '/categories');
  const [selected, setSelected] = useState<Category | null>(null);
  const [nameUz, setNameUz] = useState('');
  const [nameRu, setNameRu] = useState('');
  const [parentId, setParentId] = useState('');
  const [sortOrder, setSortOrder] = useState('0');
  const [active, setActive] = useState(true);
  const [success, setSuccess] = useState('');
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      selected
        ? apiRequest<Category>(`/categories/${selected.id}`, {
            method: 'PATCH',
            body: JSON.stringify(body),
          })
        : apiRequest<Category>('/categories', {
            method: 'POST',
            body: JSON.stringify(body),
          }),
    onSuccess: async () => {
      setSuccess(t.createSuccess);
      setSelected(null);
      setNameUz('');
      setNameRu('');
      setParentId('');
      setSortOrder('0');
      setActive(true);
      await queryClient.invalidateQueries({ queryKey: ['categories'] });
      await queryClient.invalidateQueries({ queryKey: ['category-options'] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/categories/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['categories'] }),
  });

  function choose(category: Category) {
    setSelected(category);
    setNameUz(category.nameUz);
    setNameRu(category.nameRu);
    setParentId(category.parentId ?? '');
    setSortOrder(String(category.sortOrder));
    setActive(category.active);
    setSuccess('');
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSuccess('');
    save.mutate({
      nameUz,
      nameRu,
      parentId: parentId || null,
      sortOrder: Number(sortOrder),
      active,
    });
  }

  return (
    <PageFrame title={t.categories} description={t.parentCategory}>
      <form className="domain-card domain-form" onSubmit={submit}>
        <h2>{selected ? t.edit : t.newCategory}</h2>
        <div className="form-grid">
          <DomainInput label={t.nameUz} value={nameUz} onChange={setNameUz} required />
          <DomainInput label={t.nameRu} value={nameRu} onChange={setNameRu} required />
          <DomainField label={t.parentCategory}>
            <select value={parentId} onChange={(event) => setParentId(event.target.value)}>
              <option value="">{t.select}</option>
              {(categoryOptions.data?.data ?? [])
                .filter((category) => category.id !== selected?.id)
                .map((category) => (
                  <option key={category.id} value={category.id}>
                    {localizedName(category, language)}
                  </option>
                ))}
            </select>
          </DomainField>
          <DomainInput
            label={t.sortOrder}
            type="number"
            min="0"
            value={sortOrder}
            onChange={setSortOrder}
            required
          />
          <DomainField label={t.active}>
            <input
              type="checkbox"
              checked={active}
              onChange={(event) => setActive(event.target.checked)}
            />
          </DomainField>
        </div>
        <FormNotice error={save.error} success={success} />
        <div className="form-actions">
          <button className="primary-button" disabled={save.isPending}>
            {t.save}
          </button>
          {selected && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => setSelected(null)}
            >
              {t.cancel}
            </button>
          )}
        </div>
      </form>

      <section className="domain-card">
        <SearchPager
          search={list.search}
          onSearch={list.setSearch}
          page={list.page}
          pageSize={list.query.data?.pageSize ?? 10}
          total={list.query.data?.total ?? 0}
          onPage={list.setPage}
        />
        <FormNotice error={remove.error} />
        <DataTable
          rows={list.query.data?.data ?? []}
          empty={t.empty}
          columns={[
            { key: 'nameUz', label: t.nameUz, value: (row) => row.nameUz, render: (row) => row.nameUz },
            { key: 'nameRu', label: t.nameRu, value: (row) => row.nameRu, render: (row) => row.nameRu },
            {
              key: 'parent',
              label: t.parentCategory,
              value: (row) => row.parent?.nameUz ?? '',
              render: (row) => row.parent?.nameUz ?? '—',
            },
            {
              key: 'sortOrder',
              label: t.sortOrder,
              value: (row) => row.sortOrder,
              render: (row) => row.sortOrder,
            },
            {
              key: 'active',
              label: t.active,
              value: (row) => row.active ? 1 : 0,
              render: (row) => row.active ? t.active : t.inactive,
            },
            {
              key: 'actions',
              label: '',
              value: () => '',
              render: (row) => (
                <div className="row-actions">
                  <button type="button" className="text-button" onClick={() => choose(row)}>
                    {t.edit}
                  </button>
                  <button
                    type="button"
                    className="text-button danger-button"
                    onClick={() => {
                      if (window.confirm(`${row.nameUz}: ${t.delete}?`)) {
                        remove.mutate(row.id);
                      }
                    }}
                  >
                    {t.delete}
                  </button>
                </div>
              ),
            },
          ]}
        />
      </section>
    </PageFrame>
  );
}

interface ProductForm {
  categoryId: string;
  nameUz: string;
  nameRu: string;
  salePrice: string;
  costPrice: string;
  type: ProductType | '';
  unit: Unit | '';
  active: boolean;
}

const emptyProductForm: ProductForm = {
  categoryId: '',
  nameUz: '',
  nameRu: '',
  salePrice: '',
  costPrice: '',
  type: '',
  unit: '',
  active: true,
};

export function ProductsPage() {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const role = useAuthStore((state) => state.user?.role);
  const queryClient = useQueryClient();
  const categoryOptions = useCategoriesOptions();
  const [categoryFilter, setCategoryFilter] = useState('');
  const list = usePagedData<Product>(
    'products',
    '/products',
    categoryFilter ? `categoryId=${categoryFilter}` : '',
  );
  const [selected, setSelected] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductForm>(emptyProductForm);
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [success, setSuccess] = useState('');
  useEffect(() => {
    if (imagePreview?.startsWith('blob:')) {
      return () => URL.revokeObjectURL(imagePreview);
    }
  }, [imagePreview]);
  const save = useMutation({
    mutationFn: async () => {
      const body = {
        categoryId: form.categoryId,
        nameUz: form.nameUz,
        nameRu: form.nameRu,
        salePrice: form.salePrice,
        ...(selected?.recipe && role !== 'ADMIN'
          ? {}
          : { costPrice: form.costPrice }),
        active: form.active,
        ...(form.type ? { type: form.type } : {}),
        ...(form.unit ? { unit: form.unit } : {}),
      };
      const saved = selected
        ? await apiRequest<Product>(`/products/${selected.id}`, {
            method: 'PATCH',
            body: JSON.stringify(body),
          })
        : await apiRequest<Product>('/products', {
            method: 'POST',
            body: JSON.stringify(body),
          });
      if (!image) return { saved, imageError: null };
      const upload = new FormData();
      upload.append('image', image);
      try {
        await apiRequest(`/products/${saved.id}/image`, {
          method: 'POST',
          body: upload,
        });
        return { saved, imageError: null };
      } catch (error) {
        return {
          saved,
          imageError: error instanceof Error ? error.message : String(error),
        };
      }
    },
    onSuccess: async ({ saved, imageError }) => {
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      if (imageError) {
        setSelected(saved);
        setSuccess(`${t.createSuccess}. ${t.imageUploadFailed}: ${imageError}`);
        return;
      }
      setSuccess(t.createSuccess);
      setSelected(null);
      setForm(emptyProductForm);
      setImage(null);
      setImagePreview(null);
    },
  });
  const deactivate = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/products/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['products'] }),
  });

  function choose(product: Product) {
    setSelected(product);
    setImage(null);
    setImagePreview(product.imageUrl ?? null);
    setSuccess('');
    setForm({
      categoryId: product.categoryId,
      nameUz: product.nameUz,
      nameRu: product.nameRu,
      salePrice: product.salePrice,
      costPrice: product.costPrice,
      type: product.type,
      unit: product.unit,
      active: product.active,
    });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSuccess('');
    save.mutate();
  }

  return (
    <PageFrame title={t.products} description={t.salePrice}>
      <form className="domain-card domain-form" onSubmit={submit}>
        <h2>{selected ? t.edit : t.newProduct}</h2>
        <div className="form-grid">
          <DomainSelect
            label={t.category}
            value={form.categoryId}
            onChange={(value) => setForm({ ...form, categoryId: value })}
            required
            options={(categoryOptions.data?.data ?? []).map((category) => ({
              value: category.id,
              label: localizedName(category, language),
            }))}
          />
          <DomainInput label={t.nameUz} value={form.nameUz} onChange={(value) => setForm({ ...form, nameUz: value })} required />
          <DomainInput label={t.nameRu} value={form.nameRu} onChange={(value) => setForm({ ...form, nameRu: value })} required />
          <DomainInput label={t.salePrice} value={form.salePrice} onChange={(value) => setForm({ ...form, salePrice: value })} type="number" step="0.01" min="0.01" required />
          {(!selected?.recipe || role === 'ADMIN') && (
            <DomainInput
              label={t.costPrice}
              value={form.costPrice}
              onChange={(value) => setForm({ ...form, costPrice: value })}
              type="number"
              step="0.000001"
              min="0"
              required
            />
          )}
          <DomainSelect
            label={t.type}
            value={form.type}
            onChange={(value) => setForm({ ...form, type: value as ProductType })}
            required
            options={productTypeOptions.map((option) => ({
              value: option.value,
              label: t[option.labelKey],
            }))}
          />
          <DomainSelect
            label={t.unit}
            value={form.unit}
            onChange={(value) => setForm({ ...form, unit: value as Unit })}
            required
            options={units.map((unit) => ({ value: unit, label: t[unitNames[unit]] }))}
          />
          <div className="product-image-field">
            {imagePreview ? (
              <img src={imagePreview} alt="" className="product-image-preview" />
            ) : (
              <div className="product-image-preview product-image-placeholder">H</div>
            )}
            <DomainField label={t.image}>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  setImage(file);
                  setImagePreview(
                    file ? URL.createObjectURL(file) : selected?.imageUrl ?? null,
                  );
                }}
              />
            </DomainField>
          </div>
          <DomainField label={t.active}>
            <input
              type="checkbox"
              checked={form.active}
              onChange={(event) =>
                setForm({ ...form, active: event.target.checked })
              }
            />
          </DomainField>
        </div>
        <FormNotice error={save.error} success={success} />
        <div className="form-actions">
          <button className="primary-button" disabled={save.isPending}>
            {t.save}
          </button>
          {selected && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setSelected(null);
                setForm(emptyProductForm);
                setImage(null);
                setImagePreview(null);
              }}
            >
              {t.cancel}
            </button>
          )}
        </div>
      </form>

      <section className="domain-card">
        <div className="filter-row">
          <DomainSelect
            label={t.category}
            value={categoryFilter}
            onChange={(value) => setCategoryFilter(value)}
            options={[
              { value: '', label: t.allCategories },
              ...(categoryOptions.data?.data ?? []).map((category) => ({
                value: category.id,
                label: localizedName(category, language),
              })),
            ]}
          />
        </div>
        <SearchPager
          search={list.search}
          onSearch={list.setSearch}
          page={list.page}
          pageSize={list.query.data?.pageSize ?? 10}
          total={list.query.data?.total ?? 0}
          onPage={list.setPage}
        />
        <FormNotice error={deactivate.error} />
        <DataTable
          rows={list.query.data?.data ?? []}
          empty={t.empty}
          columns={[
            {
              key: 'nameUz',
              label: t.products,
              value: (row) => row.nameUz,
              render: (row) => (
                <div className="product-cell">
                  {row.imageUrl && <img src={row.imageUrl} alt="" />}
                  <span>{localizedName(row, language)}</span>
                </div>
              ),
            },
            { key: 'category', label: t.category, value: (row) => localizedName(row.category, language), render: (row) => localizedName(row.category, language) },
            { key: 'salePrice', label: t.salePrice, value: (row) => Number(row.salePrice), render: (row) => row.salePrice },
            { key: 'costPrice', label: t.costPrice, value: (row) => Number(row.costPrice), render: (row) => row.costPrice },
            { key: 'unit', label: t.unit, value: (row) => row.unit, render: (row) => t[unitNames[row.unit]] },
            { key: 'active', label: t.active, value: (row) => row.active ? 1 : 0, render: (row) => row.active ? t.active : t.inactive },
            {
              key: 'actions',
              label: '',
              value: () => '',
              render: (row) => (
                <div className="row-actions">
                  <button type="button" className="text-button" onClick={() => choose(row)}>{t.edit}</button>
                  {row.active && (
                    <button
                      type="button"
                      className="text-button danger-button"
                      onClick={() => {
                        if (window.confirm(`${row.nameUz}: ${t.deactivate}?`)) {
                          deactivate.mutate(row.id);
                        }
                      }}
                    >
                      {t.deactivate}
                    </button>
                  )}
                  {row.recipe && role === 'ADMIN' && (
                    <span className="role-hint">ADMIN</span>
                  )}
                </div>
              ),
            },
          ]}
        />
      </section>
    </PageFrame>
  );
}

interface IngredientForm {
  nameUz: string;
  nameRu: string;
  unit: Unit | '';
  initialUnitCost: string;
  minimumStock: string;
  active: boolean;
}

export function IngredientsPage() {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const queryClient = useQueryClient();
  const list = usePagedData<Ingredient>('ingredients', '/ingredients');
  const [editing, setEditing] = useState<Ingredient | null>(null);
  const [form, setForm] = useState<IngredientForm>({
    nameUz: '',
    nameRu: '',
    unit: '',
    initialUnitCost: '',
    minimumStock: '0',
    active: true,
  });
  const [success, setSuccess] = useState('');
  const save = useMutation({
    mutationFn: () =>
      editing
        ? apiRequest<Ingredient>(`/ingredients/${editing.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              nameUz: form.nameUz,
              nameRu: form.nameRu,
              minimumStock: form.minimumStock,
              active: form.active,
            }),
          })
        : apiRequest<Ingredient>('/ingredients', {
            method: 'POST',
            body: JSON.stringify(form),
          }),
    onSuccess: async () => {
      setSuccess(t.createSuccess);
      setEditing(null);
      setForm({
        nameUz: '',
        nameRu: '',
        unit: '',
        initialUnitCost: '',
        minimumStock: '0',
        active: true,
      });
      await queryClient.invalidateQueries({ queryKey: ['ingredients'] });
      await queryClient.invalidateQueries({ queryKey: ['ingredient-options'] });
    },
  });
  const deactivate = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/ingredients/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ingredients'] }),
  });

  const columns = useMemo(
    () => [
      { key: 'nameUz', label: t.ingredients, value: (row: Ingredient) => localizedName(row, language), render: (row: Ingredient) => localizedName(row, language) },
      { key: 'quantity', label: t.stock, value: (row: Ingredient) => Number(row.quantityOnHand), render: (row: Ingredient) => `${row.quantityOnHand} ${t[unitNames[row.unit]]}` },
      { key: 'cost', label: t.averageCost, value: (row: Ingredient) => Number(row.weightedAverageCost ?? 0), render: (row: Ingredient) => row.weightedAverageCost ?? '—' },
      { key: 'minimum', label: t.minimumStock, value: (row: Ingredient) => Number(row.minimumStock), render: (row: Ingredient) => `${row.minimumStock} ${t[unitNames[row.unit]]}` },
      { key: 'warning', label: t.lowStock, value: (row: Ingredient) => row.isLowStock ? 1 : 0, render: (row: Ingredient) => row.isLowStock ? <span className="warning-badge">{t.lowStock}</span> : '—' },
      {
        key: 'actions',
        label: '',
        value: () => '',
        render: (row: Ingredient) => (
          <div className="row-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setEditing(row);
                setForm({
                  nameUz: row.nameUz,
                  nameRu: row.nameRu,
                  unit: row.unit,
                  initialUnitCost: '',
                  minimumStock: row.minimumStock,
                  active: row.active,
                });
              }}
            >
              {t.edit}
            </button>
            {row.active && (
              <button
                type="button"
                className="text-button danger-button"
                onClick={() => {
                  if (window.confirm(`${row.nameUz}: ${t.deactivate}?`)) {
                    deactivate.mutate(row.id);
                  }
                }}
              >
                {t.deactivate}
              </button>
            )}
          </div>
        ),
      },
    ],
    [deactivate, language, t],
  );

  return (
    <PageFrame title={t.ingredients} description={t.lowStock}>
      <form
        className="domain-card domain-form"
        onSubmit={(event) => {
          event.preventDefault();
          setSuccess('');
          save.mutate();
        }}
      >
        <h2>{editing ? t.edit : t.newIngredient}</h2>
        <div className="form-grid">
          <DomainInput label={t.nameUz} value={form.nameUz} onChange={(value) => setForm({ ...form, nameUz: value })} required />
          <DomainInput label={t.nameRu} value={form.nameRu} onChange={(value) => setForm({ ...form, nameRu: value })} required />
          <DomainSelect
            label={t.unit}
            value={form.unit}
            onChange={(value) => setForm({ ...form, unit: value as Unit })}
            required={!editing}
            options={units.map((unit) => ({ value: unit, label: t[unitNames[unit]] }))}
          />
          {!editing && (
            <DomainInput
              label={t.costPrice}
              value={form.initialUnitCost}
              onChange={(value) => setForm({ ...form, initialUnitCost: value })}
              type="number"
              step="0.000001"
              min="0"
              required
            />
          )}
          <DomainInput
            label={t.minimumStock}
            value={form.minimumStock}
            onChange={(value) => setForm({ ...form, minimumStock: value })}
            type="number"
            step="0.000001"
            min="0"
            required
          />
          <DomainField label={t.active}>
            <input
              type="checkbox"
              checked={form.active}
              onChange={(event) =>
                setForm({ ...form, active: event.target.checked })
              }
            />
          </DomainField>
        </div>
        <FormNotice error={save.error} success={success} />
        <div className="form-actions">
          <button className="primary-button" disabled={save.isPending}>{t.save}</button>
          {editing && (
            <button type="button" className="secondary-button" onClick={() => setEditing(null)}>{t.cancel}</button>
          )}
        </div>
      </form>
      <section className="domain-card">
        <SearchPager
          search={list.search}
          onSearch={list.setSearch}
          page={list.page}
          pageSize={list.query.data?.pageSize ?? 10}
          total={list.query.data?.total ?? 0}
          onPage={list.setPage}
        />
        <FormNotice error={deactivate.error} />
        <DataTable rows={list.query.data?.data ?? []} columns={columns} empty={t.empty} />
      </section>
    </PageFrame>
  );
}

interface RecipeDraftItem {
  ingredientId: string;
  quantity: string;
  unit: Unit;
}

export function RecipesPage() {
  const t = useDomainText();
  const language = useAuthStore((state) => state.language);
  const role = useAuthStore((state) => state.user?.role);
  const queryClient = useQueryClient();
  const products = useQuery({
    queryKey: ['products', 'recipe-options'],
    queryFn: () =>
      apiRequest<PageResponse<Product>>(
        '/products?page=1&pageSize=100&active=true',
      ),
  });
  const ingredients = useIngredientOptions();
  const [productId, setProductId] = useState('');
  const [items, setItems] = useState<RecipeDraftItem[]>([]);
  const [newIngredientId, setNewIngredientId] = useState('');
  const [newQuantity, setNewQuantity] = useState('1');
  const [newUnit, setNewUnit] = useState<Unit>('PIECE');
  const [manualCost, setManualCost] = useState('');
  const [success, setSuccess] = useState('');
  const selectedProduct = useMemo(
    () => products.data?.data.find((product) => product.id === productId),
    [productId, products.data?.data],
  );
  const save = useMutation({
    mutationFn: () => {
      if (!productId) throw new Error(t.productSelect);
      return apiRequest<Product>(`/products/${productId}/recipe`, {
        method: 'PUT',
        body: JSON.stringify({
          items,
          ...(items.length === 0 ? { manualCost } : {}),
        }),
      });
    },
    onSuccess: async () => {
      setSuccess(t.createSuccess);
      await queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });
  const override = useMutation({
    mutationFn: () =>
      apiRequest<Product>(`/products/${productId}`, {
        method: 'PATCH',
        body: JSON.stringify({ costPrice: manualCost }),
      }),
    onSuccess: async () => {
      setSuccess(t.createSuccess);
      await queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });

  function chooseProduct(id: string) {
    setProductId(id);
    const product = products.data?.data.find((item) => item.id === id);
    setItems(
      product?.recipe?.items.map((item) => ({
        ingredientId: item.ingredientId,
        quantity: item.quantity,
        unit: item.unit,
      })) ?? [],
    );
    setManualCost(product?.costPrice ?? '');
    setSuccess('');
  }

  function addIngredient() {
    if (!newIngredientId || items.some((item) => item.ingredientId === newIngredientId)) {
      return;
    }
    setItems([...items, { ingredientId: newIngredientId, quantity: newQuantity, unit: newUnit }]);
    setNewIngredientId('');
    setNewQuantity('1');
  }

  return (
    <PageFrame title={t.recipes} description={t.costPrice}>
      <section className="domain-card domain-form">
        <div className="form-grid">
          <DomainSelect
            label={t.productSelect}
            value={productId}
            onChange={chooseProduct}
            options={(products.data?.data ?? []).map((product) => ({
              value: product.id,
              label: localizedName(product, language),
            }))}
          />
        </div>
        {selectedProduct && (
          <>
            <div className="recipe-summary">
              <strong>{t.costPrice}: {selectedProduct.costPrice}</strong>
              <span>{selectedProduct.recipe ? `${selectedProduct.recipe.items.length} ${t.itemCount}` : t.noRecipe}</span>
            </div>
            <div className="recipe-item-editor">
              {items.map((item, index) => {
                const ingredient = ingredients.data?.data.find(
                  (entry) => entry.id === item.ingredientId,
                );
                return (
                  <div className="recipe-line" key={item.ingredientId}>
                    <span>{ingredient?.nameUz ?? item.ingredientId}</span>
                    <input
                      aria-label={t.quantity}
                      type="number"
                      step="0.000001"
                      min="0.000001"
                      value={item.quantity}
                      onChange={(event) =>
                        setItems(items.map((entry, itemIndex) =>
                          itemIndex === index
                            ? { ...entry, quantity: event.target.value }
                            : entry,
                        ))
                      }
                    />
                    <select
                      aria-label={t.unit}
                      value={item.unit}
                      onChange={(event) =>
                        setItems(items.map((entry, itemIndex) =>
                          itemIndex === index
                            ? { ...entry, unit: event.target.value as Unit }
                            : entry,
                        ))
                      }
                    >
                      <SelectOptions values={units.map((unit) => ({ value: unit, label: t[unitNames[unit]] }))} />
                    </select>
                    <button
                      type="button"
                      className="text-button danger-button"
                      onClick={() => setItems(items.filter((_, itemIndex) => itemIndex !== index))}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="recipe-add-row">
              <DomainSelect
                label={t.ingredient}
                value={newIngredientId}
                onChange={(id) => {
                  setNewIngredientId(id);
                  const ingredient = ingredients.data?.data.find((item) => item.id === id);
                  if (ingredient) setNewUnit(ingredient.unit);
                }}
                options={(ingredients.data?.data ?? [])
                  .filter((ingredient) => !items.some((item) => item.ingredientId === ingredient.id))
                  .map((ingredient) => ({
                    value: ingredient.id,
                    label: `${localizedName(ingredient, language)} (${ingredient.weightedAverageCost ?? '—'} ${t[unitNames[ingredient.unit]]})`,
                  }))}
              />
              <DomainInput label={t.quantity} value={newQuantity} onChange={setNewQuantity} type="number" step="0.000001" min="0.000001" />
              <DomainSelect
                label={t.unit}
                value={newUnit}
                onChange={(value) => setNewUnit(value as Unit)}
                options={units.map((unit) => ({ value: unit, label: t[unitNames[unit]] }))}
              />
              <button type="button" className="secondary-button" onClick={addIngredient}>{t.addIngredient}</button>
            </div>
            {role === 'ADMIN' && selectedProduct.recipe && (
              <div className="recipe-override">
                <DomainInput
                  label={t.manualCost}
                  value={manualCost}
                  onChange={setManualCost}
                  type="number"
                  step="0.000001"
                  min="0"
                />
                <button
                  type="button"
                  className="secondary-button"
                  disabled={override.isPending}
                  onClick={() => override.mutate()}
                >
                  {t.save}
                </button>
              </div>
            )}
            {items.length === 0 && (
              <DomainInput
                label={t.manualCost}
                value={manualCost}
                onChange={setManualCost}
                type="number"
                step="0.000001"
                min="0"
                required
              />
            )}
            <FormNotice error={save.error ?? override.error} success={success} />
            <div className="form-actions">
              <button
                type="button"
                className="primary-button"
                disabled={
                  save.isPending ||
                  (items.length === 0 &&
                    Boolean(selectedProduct.recipe) &&
                    role !== 'ADMIN')
                }
                onClick={() => save.mutate()}
              >
                {t.saveRecipe}
              </button>
            </div>
          </>
        )}
      </section>
    </PageFrame>
  );
}

