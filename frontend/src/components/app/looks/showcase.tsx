"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ClipboardCopy, ImagePlus, Loader2, Pencil, Play, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { productNameFromFile } from "@/lib/look-prompts";
import { describeLook, looksApi, productImageUrl, type LookProduct } from "@/lib/looks-api";
import { card, chip, field, label, primary, quiet } from "./ui";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const empty = { name: "", code: "", link: "", influencer: "", look: "" };

/** Vitrine: os produtos da pessoa, com foto e ID, guardados uma vez para usar em qualquer fluxo e com qualquer influencer. */
export function Showcase({ products, limit, influencers, onChanged, onUse }: { products: LookProduct[] | null; limit: number; influencers: string[]; onChanged: () => void; onUse?: (productId: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const tags = useMemo(() => [...new Set((products ?? []).map((item) => item.influencer).filter(Boolean))].sort(), [products]);
  const shown = (products ?? []).filter((item) => {
    const q = query.trim().toLowerCase();
    return (!tag || item.influencer === tag) && (!q || item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q));
  });

  return (
    <section className="space-y-4" data-testid="looks-showcase">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-white/70">
          {products === null ? "Carregando a vitrine…" : `${products.length} ${products.length === 1 ? "produto" : "produtos"} de ${limit}. Use em qualquer fluxo e com qualquer influencer.`}
        </p>
        <button type="button" onClick={() => setAdding((open) => !open)} className={`${primary} ml-auto`} aria-expanded={adding}>
          <ImagePlus className="size-4" /> Adicionar produto
        </button>
      </div>

      {adding ? <ProductForm influencers={influencers} onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); onChanged(); }} /> : null}

      {products && products.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar pelo nome ou pelo ID" aria-label="Buscar produto" className={`${field} max-w-xs`} />
          {tags.length > 0 ? (
            <div className="flex flex-wrap gap-1" role="group" aria-label="Influencer do produto">
              <button type="button" aria-pressed={!tag} onClick={() => setTag("")} className={chip(!tag)}>Todas</button>
              {tags.map((name) => <button key={name} type="button" aria-pressed={tag === name} onClick={() => setTag(name)} className={chip(tag === name)}>{name}</button>)}
            </div>
          ) : null}
        </div>
      ) : null}

      {products && products.length === 0 && !adding ? (
        <div className={`${card} p-6`}>
          <p className="text-sm font-medium text-white">A vitrine está vazia</p>
          <p className="mt-1 text-sm leading-relaxed text-white/70">Guarde aqui a foto e o ID de cada produto que você divulga. Depois é só marcar os produtos no fluxo, sem enviar a foto de novo.</p>
          <button type="button" onClick={() => setAdding(true)} className={`${primary} mt-4`}>Adicionar o primeiro produto</button>
        </div>
      ) : null}

      {products && products.length > 0 && shown.length === 0 ? <p className={`${card} p-5 text-sm text-white/70`}>Nenhum produto com esse filtro. Limpe a busca para ver todos.</p> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((product) => <ProductCard key={product.id} product={product} influencers={influencers} onChanged={onChanged} onUse={onUse} />)}
      </div>
    </section>
  );
}

function ProductForm({ influencers, onCancel, onSaved }: { influencers: string[]; onCancel: () => void; onSaved: () => void }) {
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [values, setValues] = useState(empty);
  const [busy, setBusy] = useState<"" | "save" | "read">("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const take = (file: File | null | undefined) => {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) { setError("Envie a foto em PNG, JPG ou WebP."); return; }
    setError("");
    setImage(file);
    setValues((current) => (current.name.trim() ? current : { ...current, name: productNameFromFile(file.name) }));
    void read(file, true); // a descrição da roupa já vem preenchida; a pessoa só confere
  };
  useEffect(() => {
    if (!image) { setPreview(""); return; }
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);
  // Ctrl+V com a foto copiada cola direto aqui.
  const takeRef = useRef(take);
  takeRef.current = take;
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const file = [...(event.clipboardData?.files ?? [])].find((item) => IMAGE_TYPES.includes(item.type));
      if (file) { event.preventDefault(); takeRef.current(file); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  const set = (key: keyof typeof empty) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((current) => ({ ...current, [key]: event.target.value }));

  // `quiet`: leitura automática ao escolher a foto. Não apaga o que a pessoa já escreveu nem mostra erro se falhar.
  async function read(file: File | null = image, quiet = false) {
    if (!file || busy) return;
    setBusy("read"); if (!quiet) setError("");
    try {
      const look = await describeLook(file);
      if (look) setValues((current) => (quiet && current.look.trim() ? current : { ...current, look }));
      else if (!quiet) setError("Não achei um produto nessa foto. Escreva a descrição à mão.");
    } catch (e) { if (!quiet) setError((e as Error).message); } finally { setBusy(""); }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!image) { setError("Escolha a foto do produto."); return; }
    setBusy("save"); setError("");
    try {
      await looksApi.addProduct({ image, ...values });
      toast.success("Produto guardado na vitrine");
      onSaved();
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  return (
    <form onSubmit={(event) => void save(event)} className={`${card} grid gap-4 p-5 sm:grid-cols-[180px_1fr]`} data-testid="looks-product-form" noValidate>
      <div>
        <button type="button" onClick={() => input.current?.click()}
          onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); take(event.dataTransfer.files?.[0]); }}
          className="grid aspect-[3/4] w-full place-items-center overflow-hidden rounded-[14px] border border-dashed border-white/20 bg-black/30 text-center text-xs text-white/60">
          {preview
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={preview} alt="Foto escolhida" className="size-full object-cover" />
            : <span className="px-3">Arraste, selecione ou cole a foto com Ctrl+V<br />PNG, JPG ou WebP</span>}
        </button>
        <input ref={input} type="file" accept={IMAGE_TYPES.join(",")} className="sr-only" aria-label="Foto do produto" onChange={(event) => take(event.target.files?.[0])} />
      </div>
      <div className="grid content-start gap-3">
        <div className="grid gap-1"><label htmlFor="look-name" className={label}>Nome do produto (opcional)</label><input id="look-name" value={values.name} onChange={set("name")} maxLength={120} placeholder="Ex.: Conjunto rosa de alcinha. Sem nome, fica Produto 1, 2, 3" className={field} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1"><label htmlFor="look-code" className={label}>ID do produto na loja (opcional)</label><input id="look-code" value={values.code} onChange={set("code")} maxLength={60} inputMode="numeric" placeholder="Ex.: 1729384756012345" className={field} /></div>
          <div className="grid gap-1">
            <label htmlFor="look-influencer" className={label}>Influencer que divulga (opcional)</label>
            <input id="look-influencer" list="look-influencers" value={values.influencer} onChange={set("influencer")} maxLength={60} placeholder="Ex.: Camila" className={field} />
            <datalist id="look-influencers">{influencers.map((name) => <option key={name} value={name} />)}</datalist>
          </div>
        </div>
        <div className="grid gap-1"><label htmlFor="look-link" className={label}>Link do produto (opcional)</label><input id="look-link" value={values.link} onChange={set("link")} maxLength={500} inputMode="url" placeholder="https://" className={field} /></div>
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="look-look" className={label}>Descrição da roupa (em inglês, vai no prompt)</label>
            <button type="button" onClick={() => void read()} disabled={!image || busy !== ""} aria-label="Ler a foto com IA" className="ml-auto inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/15 px-3 text-xs text-white/80 disabled:opacity-50">
              {busy === "read" ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} {busy === "read" ? "Lendo a foto" : "Ler a foto com IA"}
            </button>
          </div>
          <textarea id="look-look" value={values.look} onChange={set("look")} maxLength={500} rows={3} placeholder="Ex.: pink two-piece set, halter crop top and high-waist shorts, soft floral print" className={field} />
          <p className="text-xs text-white/50">A foto vai como referência no Flow. A descrição ajuda quando o Flow não aproveita a referência.</p>
        </div>
        {error ? <p role="alert" className="text-sm text-[#FF8A8E]">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy === "save"} className={primary}>{busy === "save" ? <Loader2 className="size-4 animate-spin" /> : null} Guardar na vitrine</button>
          <button type="button" onClick={onCancel} className={quiet}>Cancelar</button>
        </div>
      </div>
    </form>
  );
}

function ProductCard({ product, influencers, onChanged, onUse }: { product: LookProduct; influencers: string[]; onChanged: () => void; onUse?: (productId: string) => void }) {
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState({ name: product.name, code: product.code, influencer: product.influencer, look: product.look });
  const [busy, setBusy] = useState(false);

  async function copy() {
    try { await navigator.clipboard.writeText(product.code); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { toast.error("Não deu para copiar. Selecione o ID e copie à mão."); }
  }
  async function remove() {
    setBusy(true);
    try { await looksApi.deleteProduct(product.id); onChanged(); } catch (e) { toast.error((e as Error).message); setBusy(false); }
  }
  async function save() {
    setBusy(true);
    try { await looksApi.updateProduct(product.id, values); setEditing(false); onChanged(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <article className={`${card} flex flex-col overflow-hidden`} data-testid="looks-product">
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={productImageUrl(product.id)} alt={product.name} loading="lazy" className="aspect-[3/4] w-full bg-black/40 object-cover" />
        {product.influencer ? <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2.5 py-1 text-[11px] text-white">{product.influencer}</span> : null}
      </div>
      {editing ? (
        <div className="grid gap-2 p-3">
          <input value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} aria-label="Nome do produto" maxLength={120} className={field} />
          <input value={values.code} onChange={(event) => setValues({ ...values, code: event.target.value })} aria-label="ID do produto" maxLength={60} placeholder="ID do produto" className={field} />
          <input value={values.influencer} onChange={(event) => setValues({ ...values, influencer: event.target.value })} aria-label="Influencer que divulga" list={`inf-${product.id}`} maxLength={60} placeholder="Influencer" className={field} />
          <datalist id={`inf-${product.id}`}>{influencers.map((name) => <option key={name} value={name} />)}</datalist>
          <textarea value={values.look} onChange={(event) => setValues({ ...values, look: event.target.value })} aria-label="Descrição da roupa" rows={3} maxLength={500} placeholder="Descrição da roupa em inglês" className={field} />
          <div className="flex gap-2">
            <button type="button" onClick={() => void save()} disabled={busy} className={`${primary} flex-1`}>Salvar</button>
            <button type="button" onClick={() => setEditing(false)} aria-label="Cancelar edição" className={`${quiet} px-3`}><X className="size-4" /></button>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-2 p-3">
          <h3 className="line-clamp-2 text-sm font-medium leading-snug text-white">{product.name}</h3>
          {product.code ? <p className="truncate text-xs tabular-nums text-white/60" title={product.code}>ID {product.code}</p> : <p className="text-xs text-white/40">Sem ID</p>}
          {!product.look ? <p className="text-xs text-[#F5B454]">Sem descrição da roupa</p> : null}
          {onUse ? <button type="button" onClick={() => onUse(product.id)} className={`${quiet} mt-auto min-h-9 w-full px-3 text-xs text-white`} aria-label={`Gerar look com ${product.name}`}><Play className="size-3.5" /> Gerar look</button> : null}
          <div className={`flex flex-wrap gap-1.5 ${onUse ? "" : "mt-auto pt-1"}`}>
            {product.code ? (
              <button type="button" onClick={() => void copy()} className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-full border border-white/15 px-3 text-xs text-white/80">
                {copied ? <Check className="size-3.5" /> : <ClipboardCopy className="size-3.5" />} {copied ? "Copiado" : "Copiar ID"}
              </button>
            ) : null}
            <button type="button" onClick={() => setEditing(true)} aria-label={`Editar ${product.name}`} className="inline-flex size-9 items-center justify-center rounded-full border border-white/15 text-white/70"><Pencil className="size-3.5" /></button>
            {confirm
              ? <button type="button" onClick={() => void remove()} disabled={busy} className="inline-flex min-h-9 items-center rounded-full border border-[#E5484D]/60 px-3 text-xs text-[#FF8A8E]">Apagar mesmo</button>
              : <button type="button" onClick={() => setConfirm(true)} aria-label={`Apagar ${product.name}`} className="inline-flex size-9 items-center justify-center rounded-full border border-white/15 text-white/70"><Trash2 className="size-3.5" /></button>}
          </div>
        </div>
      )}
    </article>
  );
}
