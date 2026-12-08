import { Plus, X } from 'lucide-react';
import {
  type CategoryDto,
  DISH_IVA_RATES_BP,
  formatRate,
  MAX_AXIS_LABEL,
  MAX_PRODUCT_EXTRA_PHOTOS,
  parseToCents,
  type ProductDto,
  SIZE_PRESETS,
} from '@dogui/shared';
import { type FormEvent, useState } from 'react';
import { ExtraPhotosPicker } from '@/components/ExtraPhotosPicker';
import { PhotoPicker } from '@/components/PhotoPicker';
import { ErrorText, Field, Modal, Select, TextArea, TextInput, Toggle } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';

/** Crear o editar un producto: datos, foto, tallas y colores. */
export function ProductForm({
  product,
  onClose,
  onSaved,
}: {
  /** null = producto nuevo. */
  product: ProductDto | null;
  onClose(): void;
  onSaved(p: ProductDto): void;
}) {
  const categories = useApiGet<CategoryDto[]>('/categories');
  const action = useAction();
  const [name, setName] = useState(product?.name ?? '');
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [price, setPrice] = useState(
    product ? (product.priceCents / 100).toFixed(2).replace('.', ',') : '',
  );
  const [iva, setIva] = useState(
    product?.ivaRateBp === null || product?.ivaRateBp === undefined
      ? ''
      : String(product.ivaRateBp),
  );
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? '');
  const [newCategory, setNewCategory] = useState('');
  const [description, setDescription] = useState(product?.description ?? '');
  const [photoUrl, setPhotoUrl] = useState(product?.photoUrl ?? '');
  const [extraPhotos, setExtraPhotos] = useState<string[]>(product?.extraPhotos ?? []);
  const [sizes, setSizes] = useState<string[]>(product?.sizes ?? []);
  const [colors, setColors] = useState<string[]>(product?.colors ?? []);
  const [online, setOnline] = useState(product?.online ?? true);
  const [problem, setProblem] = useState<string | null>(null);

  const combos = Math.max(sizes.length, 1) * Math.max(colors.length, 1);

  async function save(e: FormEvent) {
    e.preventDefault();
    const priceCents = parseToCents(price);
    if (priceCents === null || priceCents < 0) {
      setProblem('Escribe un precio válido, por ejemplo 24,90.');
      return;
    }
    setProblem(null);
    let category = categoryId || null;
    if (categoryId === '__nueva') {
      const c = await action.run(() =>
        apiFetch<CategoryDto>('/categories', { method: 'POST', body: { name: newCategory } }),
      );
      if (!c) return;
      category = c.id;
    }
    const body = {
      name,
      brand: brand.trim() || null,
      priceCents,
      ivaRateBp: iva === '' ? null : Number(iva),
      categoryId: category,
      description: description.trim() || null,
      photoUrl: photoUrl.trim() || null,
      extraPhotos,
      sizes,
      colors,
      online,
    };
    const saved = await action.run(() =>
      apiFetch<ProductDto>(product ? `/products/${product.id}` : '/products', {
        method: product ? 'PATCH' : 'POST',
        body,
      }),
    );
    if (saved) onSaved(saved);
  }

  return (
    <Modal open title={product ? 'Editar producto' : 'Nuevo producto'} onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <Field label="Nombre" hint="Ej.: Jean slim, Camiseta básica, Blusa de lino">
          {(id) => (
            <TextInput id={id} required value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Precio de venta (USD)" hint="Cada talla puede tener otro después.">
            {(id) => (
              <TextInput
                id={id}
                inputMode="decimal"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            )}
          </Field>
          <Field label="Marca (opcional)">
            {(id) => <TextInput id={id} value={brand} onChange={(e) => setBrand(e.target.value)} />}
          </Field>
          <Field label="Categoría">
            {(id) => (
              <Select id={id} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Sin categoría</option>
                {(categories.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="__nueva">+ Nueva categoría…</option>
              </Select>
            )}
          </Field>
          {categoryId === '__nueva' ? (
            <Field label="Nombre de la categoría" hint="Ej.: Pantalones, Camisas, Calzado">
              {(id) => (
                <TextInput
                  id={id}
                  required
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                />
              )}
            </Field>
          ) : (
            <Field label="IVA" hint="Si es el general del negocio, déjalo así.">
              {(id) => (
                <Select id={id} value={iva} onChange={(e) => setIva(e.target.value)}>
                  <option value="">El general del negocio</option>
                  {DISH_IVA_RATES_BP.map((r) => (
                    <option key={r} value={r}>
                      {formatRate(r)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
        </div>

        <AxisEditor
          title="Tallas"
          values={sizes}
          onChange={setSizes}
          placeholder="Otra talla (ej.: 3XL)"
          presets={SIZE_PRESETS}
        />
        <AxisEditor
          title="Colores"
          values={colors}
          onChange={setColors}
          placeholder="Agregar color (ej.: Negro)"
        />
        <p className="rounded-xl bg-slate-800/60 px-4 py-3 text-slate-300">
          {combos === 1
            ? 'Una sola versión del producto (sin tallas ni colores).'
            : `Se manejan ${combos} combinaciones de talla y color, cada una con su stock y su código de barras.`}
          {product && ' Las que quites no se borran: quedan inactivas con su historial.'}
        </p>

        <Field
          label="Descripción (opcional)"
          hint="Material, corte, cuidados. Se verá en la tienda online."
        >
          {(id) => (
            <TextArea
              id={id}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
        <PhotoPicker value={photoUrl} name={name || 'producto'} onChange={setPhotoUrl} />
        <ExtraPhotosPicker
          value={extraPhotos}
          max={MAX_PRODUCT_EXTRA_PHOTOS}
          name={name || 'producto'}
          onChange={setExtraPhotos}
          onMakeMain={(url) => {
            const main = photoUrl.trim();
            setExtraPhotos(extraPhotos.map((u) => (u === url ? main : u)).filter(Boolean));
            setPhotoUrl(url);
          }}
        />
        <div className="flex flex-col gap-1.5">
          <span className="font-semibold">Mostrar en la tienda online</span>
          <Toggle
            checked={online}
            onChange={setOnline}
            label="Mostrar en la tienda online"
            onLabel="Visible"
            offLabel="Oculto"
          />
        </div>

        <ErrorText>{problem ?? action.error}</ErrorText>
        <button type="submit" className="btn-primary" disabled={action.busy}>
          {action.busy ? 'Guardando…' : product ? 'Guardar cambios' : 'Crear producto'}
        </button>
      </form>
    </Modal>
  );
}

/** Lista editable de tallas o colores, como chips, con atajos opcionales. */
function AxisEditor({
  title,
  values,
  onChange,
  placeholder,
  presets,
}: {
  title: string;
  values: string[];
  onChange(v: string[]): void;
  placeholder: string;
  presets?: { label: string; sizes: string[] }[];
}) {
  const [draft, setDraft] = useState('');
  function add() {
    const v = draft.trim().replace(/\s+/g, ' ');
    if (v && !values.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...values, v]);
    setDraft('');
  }
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="font-semibold">{title}</legend>
      {presets && (
        <div className="flex flex-wrap gap-2">
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              className="btn-secondary min-h-11 px-3 text-sm"
              onClick={() => onChange(p.sizes)}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {values.map((v) => (
          <span
            key={v}
            className="flex items-center gap-1 rounded-full bg-slate-700 py-1 pl-3 pr-1 font-semibold"
          >
            {v}
            <button
              type="button"
              aria-label={`Quitar ${v}`}
              className="-my-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-slate-600"
              onClick={() => onChange(values.filter((x) => x !== v))}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </span>
        ))}
        {values.length === 0 && <span className="py-1 text-slate-500">Ninguna</span>}
      </div>
      <div className="flex gap-2">
        <TextInput
          value={draft}
          maxLength={MAX_AXIS_LABEL}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className="btn-secondary shrink-0" onClick={add}>
          <Plus className="h-5 w-5" aria-hidden /> Agregar
        </button>
      </div>
    </fieldset>
  );
}
