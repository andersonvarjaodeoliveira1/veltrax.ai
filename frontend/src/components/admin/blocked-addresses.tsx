"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

type Account = { user_id: string; email: string | null; name: string | null; admin: boolean; blocked: boolean; last_at: string | null };
type Item = { ip: string; reason: string; detail: string; hits: number; blocked_at: string | null; last_at: string | null; expires_at: string | null; accounts?: Account[] };

const REASON: Record<string, string> = {
  ai_probe_visit: "Pediu um arquivo que só robô procura",
  probe_visit: "Pediu um arquivo que só invasor procura",
  source_probe_visit: "Pediu vários arquivos de código do site",
  ip_blocked_manual: "Bloqueado por você",
};
const when = (value: string | null) => (value ? new Date(value).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
const th = "px-4 py-2 text-left text-[12.5px] font-normal text-muted-foreground";
const td = "px-4 py-2.5 text-sm";

/** Endereços de internet bloqueados pela proteção contra robôs (visitante sem conta que caiu na isca). */
export function BlockedAddresses() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [days, setDays] = useState(30);
  const [maxAccounts, setMaxAccounts] = useState(3);
  const [error, setError] = useState("");
  const [ip, setIp] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/ip-blocks", { cache: "no-store" });
      if (response.status === 403) { setError("Destrave o Admin (senha da conta) para ver os endereços bloqueados."); return; }
      if (!response.ok) throw new Error();
      const data = (await response.json()) as { days?: number; max_accounts?: number; items?: Item[] };
      setItems(data.items ?? []);
      setDays(data.days ?? 30);
      setMaxAccounts(data.max_accounts ?? 3);
      setError("");
    } catch {
      setError("Não foi possível carregar os endereços bloqueados agora. Atualize a página.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function send(init: RequestInit, url: string, done: string, key: string) {
    setBusy(key);
    try {
      const response = await fetch(url, init);
      const data = (await response.json().catch(() => ({}))) as { detail?: string };
      if (!response.ok) throw new Error(data.detail || "Não deu certo agora. Tente de novo.");
      toast.success(done);
      await load();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally { setBusy(""); }
  }

  const setAccount = (account: Account, block: boolean) => send(
    { method: block ? "POST" : "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: account.user_id }) },
    "/api/admin/account-block", block ? "Conta bloqueada" : "Conta liberada", account.user_id);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const value = ip.trim();
    if (!value) { toast("Escreva o endereço, por exemplo 203.0.113.9."); return; }
    const ok = await send({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ip: value }) }, "/api/admin/ip-blocks", "Endereço bloqueado", "add");
    if (ok) setIp("");
  }

  return (
    <section aria-labelledby="blocked-addresses" className="space-y-3" data-testid="blocked-addresses">
      <div>
        <h2 id="blocked-addresses" className="text-base font-medium">Endereços bloqueados</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Quem chega sem conta e pede um arquivo que só robô procura tem o endereço de internet (IP) bloqueado na hora. A pessoa vê o aviso para falar com o
          administrador. {days > 0 ? `O bloqueio vence sozinho em ${days} dias.` : "O bloqueio não vence: só sai quando você libera."} Se até {maxAccounts}{" "}
          {maxAccounts === 1 ? "conta entrou" : "contas entraram"} por esse endereço, a conta é bloqueada junto.
        </p>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {!items && !error ? <Loader2 className="size-5 animate-spin" aria-label="Carregando" /> : null}
      {items && items.length === 0 ? <p className="rounded-xl border px-4 py-3 text-sm text-muted-foreground">Nenhum endereço bloqueado agora.</p> : null}
      {items && items.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[640px]">
            <thead className="bg-muted/50">
              <tr><th className={th}>Endereço</th><th className={th}>Motivo</th><th className={th}>Tentativas</th><th className={th}>Última vez</th><th className={th}>Vence em</th><th className={th}><span className="sr-only">Ação</span></th></tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <Fragment key={item.ip}>
                <tr className="border-t">
                  <td className={`${td} tabular-nums`}>{item.ip}</td>
                  <td className={td}>
                    {REASON[item.reason] ?? item.reason}
                    {item.detail ? <span className="mt-0.5 block max-w-[280px] truncate text-xs text-muted-foreground" title={item.detail}>{item.detail}</span> : null}
                  </td>
                  <td className={`${td} tabular-nums`}>{item.hits}</td>
                  <td className={`${td} tabular-nums`}>{when(item.last_at)}</td>
                  <td className={`${td} tabular-nums`}>{item.expires_at ? when(item.expires_at) : "Não vence"}</td>
                  <td className={`${td} text-right`}>
                    <button type="button" disabled={busy === item.ip} aria-label={`Liberar o endereço ${item.ip}`}
                      onClick={() => void send({ method: "DELETE" }, `/api/admin/ip-blocks?ip=${encodeURIComponent(item.ip)}`, "Endereço liberado", item.ip)}
                      className="inline-flex h-10 items-center gap-2 rounded-md border px-3 text-sm disabled:opacity-60">
                      {busy === item.ip ? <Loader2 className="size-4 animate-spin" /> : null} Liberar
                    </button>
                  </td>
                </tr>
                <tr>
                  <td colSpan={6} className="px-4 pb-3 text-sm">
                    {(item.accounts ?? []).length === 0 ? (
                      <p className="text-muted-foreground">Nenhuma conta entrou por este endereço.</p>
                    ) : (
                      <ul className="space-y-1" aria-label={`Contas que entraram pelo endereço ${item.ip}`}>
                        {(item.accounts ?? []).map((account) => (
                          <li key={account.user_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-muted/50 px-3 py-1.5">
                            <span className="min-w-0 flex-1 truncate">
                              {account.email ?? "Conta sem e-mail"}
                              {account.name ? <span className="ml-2 text-muted-foreground">{account.name}</span> : null}
                            </span>
                            <span className="text-muted-foreground">
                              {account.admin ? "Administrador" : account.blocked ? "Conta bloqueada" : "Conta ativa"}
                              {account.last_at ? `, entrou por aqui em ${when(account.last_at)}` : ""}
                            </span>
                            {account.admin ? null : (
                              <button type="button" disabled={busy === account.user_id} onClick={() => void setAccount(account, !account.blocked)}
                                aria-label={`${account.blocked ? "Liberar" : "Bloquear"} a conta ${account.email ?? account.user_id}`}
                                className="inline-flex h-10 items-center gap-2 rounded-md border px-3 text-sm disabled:opacity-60">
                                {busy === account.user_id ? <Loader2 className="size-4 animate-spin" /> : null} {account.blocked ? "Liberar conta" : "Bloquear conta"}
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">
          <span className="text-muted-foreground">Bloquear um endereço (IP)</span>
          <input value={ip} onChange={(e) => setIp(e.target.value)} maxLength={45} inputMode="text" autoComplete="off" spellCheck={false}
            placeholder="203.0.113.9" className="h-10 w-56 rounded-md border bg-transparent px-3 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <button type="submit" disabled={busy === "add"} className="inline-flex h-10 items-center gap-2 rounded-md border px-4 text-sm disabled:opacity-60">
          {busy === "add" ? <Loader2 className="size-4 animate-spin" /> : null} Bloquear endereço
        </button>
      </form>
    </section>
  );
}
