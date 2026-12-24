"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { flowHomeUrl, rememberFlowAuthuser } from "@/lib/flow-url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type FlowAccountRow = {
  id: string;
  label: string;
  email: string;
  plan: string | null;
  credits: number | null;
  authuser: number | null;
  active: boolean;
  checked_at?: string | null;
};

type FlowAccountsResponse = {
  accounts: FlowAccountRow[];
  active_id: string | null;
  needs_switch: boolean;
};

async function detail(response: Response, fallback: string) {
  const data = (await response.json().catch(() => ({}))) as { detail?: string; error?: string };
  return data.detail || data.error || fallback;
}

/**
 * Várias contas do Flow e do Google na mesma conta do ClipGringa. A conta em uso
 * recebe os créditos lidos na tela do Flow e o site passa para a próxima com saldo
 * quando a atual zera; trocar a conta do Google no navegador é do membro.
 */
export function FlowAccountsSettings() {
  const [data, setData] = useState<FlowAccountsResponse | null>(null);
  const [label, setLabel] = useState("");
  const [email, setEmail] = useState("");
  const [authuser, setAuthuser] = useState("");
  const [busy, setBusy] = useState("");

  const apply = (next: FlowAccountsResponse) => {
    setData(next);
    // O Flow aberto pelo site já vai na conta Google da conta ativa do Flow.
    rememberFlowAuthuser(next.accounts.find((account) => account.active)?.authuser ?? null);
  };

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/flow/accounts", { cache: "no-store" });
      if (response.ok) apply((await response.json()) as FlowAccountsResponse);
    } catch {
      // Sem carregar agora, a lista aparece na próxima abertura dos Ajustes.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(key: string, action: () => Promise<Response>, success?: string) {
    setBusy(key);
    try {
      const response = await action();
      if (!response.ok) throw new Error(await detail(response, "We couldn't update your Flow accounts. Try again."));
      apply((await response.json()) as FlowAccountsResponse);
      if (success) toast.success(success);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't update your Flow accounts. Try again.");
      return false;
    } finally {
      setBusy("");
    }
  }

  async function add() {
    const ok = await run(
      "add",
      () =>
        fetch("/api/flow/accounts", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            label: label.trim(),
            email: email.trim(),
            authuser: authuser.trim() === "" ? null : Number(authuser),
          }),
        }),
      "Flow account added.",
    );
    if (ok) {
      setLabel("");
      setEmail("");
      setAuthuser("");
    }
  }

  const accounts = data?.accounts ?? [];
  const active = accounts.find((account) => account.active) ?? null;

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Add each Flow/Google account you use. The account in use receives the credits read on the Flow screen; when it hits zero,
        ClipGringa moves to the next account that still has credits. Switch the Google account in the browser so Flow uses it.
      </p>

      {data?.needs_switch && active ? (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          The account in use ({active.label}) is out of credits and no other account has credits on record. Add or top up another Flow account.
        </p>
      ) : null}

      {accounts.length > 0 ? (
        <ul className="divide-y rounded-xl border">
          {accounts.map((account) => (
            <li key={account.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <span className="truncate">{account.label}</span>
                  {account.active ? <Badge variant="secondary">In use</Badge> : null}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {account.email || "no email"}
                  {account.plan ? ` · ${account.plan}` : ""}
                  {account.credits === null ? " · credits not read yet" : ` · ${account.credits} credits`}
                  {account.authuser === null ? "" : ` · Google #${account.authuser}`}
                </p>
              </div>
              {account.authuser === null ? null : (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => window.open(flowHomeUrl(account.authuser), "_blank", "noopener")}
                >
                  Open Flow
                </Button>
              )}
              {!account.active ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy !== ""}
                  onClick={() =>
                    void run(
                      account.id,
                      () =>
                        fetch(`/api/flow/accounts/${account.id}`, {
                          method: "PATCH",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({ active: true }),
                        }),
                      "Account set as in use.",
                    )
                  }
                >
                  Use this one
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Remove ${account.label}`}
                disabled={busy !== ""}
                onClick={() => void run(account.id, () => fetch(`/api/flow/accounts/${account.id}`, { method: "DELETE" }), "Account removed.")}
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Sign in to every Google account you use in the same Chrome window. The number is the account position in the browser: 0 for the
        first (default) account, 1 for the second, and so on. With it, the Flow links open already on that account.
      </p>

      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[160px] flex-1 space-y-1 text-xs text-muted-foreground">
          Account name
          <Input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Work account" disabled={busy !== ""} />
        </label>
        <label className="min-w-[200px] flex-1 space-y-1 text-xs text-muted-foreground">
          Google email (optional)
          <Input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@gmail.com"
            disabled={busy !== ""}
          />
        </label>
        <label className="w-[110px] space-y-1 text-xs text-muted-foreground">
          Google #
          <Input
            inputMode="numeric"
            value={authuser}
            onChange={(event) => setAuthuser(event.target.value.replace(/\D/g, "").slice(0, 1))}
            placeholder="0"
            disabled={busy !== ""}
          />
        </label>
        <Button type="button" variant="outline" onClick={() => void add()} disabled={busy !== "" || (!label.trim() && !email.trim() && authuser.trim() === "")}>
          <Plus className="size-4" aria-hidden />
          {busy === "add" ? "Adding…" : "Add account"}
        </Button>
      </div>
    </div>
  );
}
