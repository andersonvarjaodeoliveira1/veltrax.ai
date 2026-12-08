"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

type Item = { user_id: string; email: string | null; name: string | null; strikes: number; kind: string | null; last_at: string | null; blocked: boolean; acknowledged: boolean };

const KIND: Record<string, string> = {
  devtools_shortcut: "Atalho das ferramentas do navegador (F12)",
  view_source: "Tentou ver o código da página",
  paste_code: "Colou código na tela",
  copy_large: "Copiou um bloco grande de texto",
  automation: "Navegador controlado por robô",
  ai_agent: "Agente de IA usando a conta",
  ai_probe: "Pediu um arquivo que só robô procura",
  ai_probe_visit: "Entrou por um endereço bloqueado",
  blocked_manual: "Bloqueada por você",
};
const when = (value: string | null) => (value ? new Date(value).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
const th = "px-4 py-2 text-left text-[12.5px] font-normal text-muted-foreground";
const td = "px-4 py-2.5 text-sm";

function situation(item: Item) {
  if (item.blocked) return "Bloqueada";
  return item.acknowledged ? "Avisada, apertou Entendido" : "Avisada, ainda não apertou Entendido";
}

/** Contas que receberam o aviso de atitude suspeita ou foram bloqueadas: é aqui que o dono libera quem chama no WhatsApp. */
export function BlockedAccounts() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/account-blocks", { cache: "no-store" });
      if (response.status === 403) { setError("Destrave o Admin (senha da conta) para ver as contas avisadas e bloqueadas."); return; }
      if (!response.ok) throw new Error();
      const data = (await response.json()) as { items?: Item[] };
      setItems(data.items ?? []);
      setError("");
    } catch {
      setError("Não foi possível carregar as contas avisadas e bloqueadas agora. Atualize a página.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function release(item: Item) {
    setBusy(item.user_id);
    try {
      const response = await fetch("/api/admin/account-block", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: item.user_id }) });
      const data = (await response.json().catch(() => ({}))) as { detail?: string };
      if (!response.ok) throw new Error(data.detail || "Não deu certo agora. Tente de novo.");
      toast.success(item.blocked ? "Conta liberada" : "Aviso zerado");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setBusy(""); }
  }

  return (
    <section aria-labelledby="blocked-accounts" className="space-y-3" data-testid="blocked-accounts">
      <div>
        <h2 id="blocked-accounts" className="text-base font-medium">Contas avisadas e bloqueadas</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Na primeira atitude suspeita a pessoa vê um aviso e precisa apertar Entendido. Na segunda a conta é bloqueada e ela é mandada falar com você no
          WhatsApp. Liberar a conta apaga o aviso: a pessoa volta a entrar e recomeça do zero.
        </p>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {!items && !error ? <Loader2 className="size-5 animate-spin" aria-label="Carregando" /> : null}
      {items && items.length === 0 ? <p className="rounded-xl border px-4 py-3 text-sm text-muted-foreground">Nenhuma conta avisada ou bloqueada agora.</p> : null}
      {items && items.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[640px]">
            <thead className="bg-muted/50">
              <tr><th className={th}>Conta</th><th className={th}>Situação</th><th className={th}>O que foi detectado</th><th className={th}>Última vez</th><th className={th}><span className="sr-only">Ação</span></th></tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const who = item.email ?? item.user_id;
                return (
                  <tr key={item.user_id} className="border-t">
                    <td className={td}>
                      <span className="block max-w-[260px] truncate" title={who}>{item.email ?? "Conta sem e-mail"}</span>
                      {item.name ? <span className="block max-w-[260px] truncate text-xs text-muted-foreground">{item.name}</span> : null}
                    </td>
                    <td className={td}>{situation(item)}</td>
                    <td className={td}>{item.kind ? KIND[item.kind] ?? item.kind : ""}</td>
                    <td className={`${td} tabular-nums`}>{when(item.last_at)}</td>
                    <td className={`${td} text-right`}>
                      <button type="button" disabled={busy === item.user_id} onClick={() => void release(item)}
                        aria-label={`${item.blocked ? "Liberar a conta" : "Zerar o aviso da conta"} ${who}`}
                        className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md border px-3 text-sm disabled:opacity-60">
                        {busy === item.user_id ? <Loader2 className="size-4 animate-spin" /> : null} {item.blocked ? "Liberar conta" : "Zerar aviso"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
