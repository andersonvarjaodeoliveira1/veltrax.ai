"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, Building2, Copy, Gift, Users } from "lucide-react";
import { toast } from "sonner";
import {
  growth,
  type AgencyKind,
  type AgencyLink,
  type AgencyOverview,
  type AgencyRole,
  type MonthlyReport,
  type ReferralSummary,
} from "@/lib/growth";

const card = "rounded-[18px] border border-white/10 bg-[#1a191d] p-4 sm:p-5";
const field = "min-w-0 rounded-[10px] border border-white/15 bg-black/30 px-3 py-2 text-sm text-white outline-none focus-visible:border-white/40";
const quiet = "inline-flex min-h-10 items-center gap-2 rounded-full border border-white/15 px-4 text-sm text-white/80 disabled:opacity-60";
const KINDS: { value: AgencyKind; label: string }[] = [
  { value: "equipe", label: "Equipe" },
  { value: "conta", label: "Conta de cliente" },
];
const ROLES: { value: AgencyRole; label: string }[] = [
  { value: "editor", label: "Editor" },
  { value: "leitor", label: "Leitor" },
];
const roleLabel: Record<AgencyRole, string> = { dono: "Dono", editor: "Editor", leitor: "Leitor" };

function minutes(value: number) {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

/** Meu mês, indique e ganhe e modo agência, todos na mesma tela. */
export function GrowthPanel() {
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [referral, setReferral] = useState<ReferralSummary | null>(null);
  const [links, setLinks] = useState<AgencyLink[]>([]);
  const [agencies, setAgencies] = useState<AgencyLink[]>([]);
  const [overview, setOverview] = useState<AgencyOverview | null>(null);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [kind, setKind] = useState<AgencyKind>("equipe");
  const [role, setRole] = useState<AgencyRole>("editor");
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const [rep, ref, ag, ov] = await Promise.all([growth.monthlyReport(), growth.referral(), growth.agency(), growth.overview()]);
      setReport(rep);
      setReferral(ref);
      setLinks(ag.links);
      setAgencies(ag.agencies);
      setOverview(ov);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function copyLink() {
    if (!referral) return;
    try {
      await navigator.clipboard.writeText(referral.link.startsWith("http") ? referral.link : `${window.location.origin}${referral.link}`);
      toast.success("Link de indicação copiado");
    } catch {
      toast.error("Não consegui copiar; selecione o link e copie na mão");
    }
  }

  async function addLink() {
    if (!email.trim()) return;
    setSaving(true);
    try {
      await growth.addLink({ email: email.trim(), kind, role, label: label.trim() });
      toast.success("Conta ligada");
      setEmail("");
      setLabel("");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function changeRole(link: AgencyLink, next: AgencyRole) {
    try {
      await growth.updateLink(link.id, { role: next });
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function removeLink(link: AgencyLink) {
    try {
      await growth.removeLink(link.id);
      toast.success("Ligação removida");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  if (error) {
    return (
      <div className={card}>
        <p className="text-sm text-red-300">{error}</p>
        <button type="button" className={`${quiet} mt-3`} onClick={() => void load()}>
          Tentar de novo
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="flex items-start gap-3">
          <BarChart3 className="mt-0.5 size-5 shrink-0 text-white/60" aria-hidden />
          <div>
            <h2 className="font-medium text-white">Meu mês</h2>
            <p className="text-sm text-white/55">Todo dia 1 a gente fecha o mês anterior e manda esse resumo no seu e-mail.</p>
          </div>
        </div>
        {report ? (
          <>
            <p className="mt-4 text-xs uppercase tracking-wide text-white/40">{report.label}</p>
            <div className="mt-2 grid grid-cols-3 gap-3">
              <Stat label={report.clips === 1 ? "corte" : "cortes"} value={String(report.clips)} />
              <Stat label="minutos de corte" value={minutes(report.minutes)} />
              <Stat label={report.posts === 1 ? "postagem" : "postagens"} value={String(report.posts)} />
            </div>
          </>
        ) : (
          <p className="mt-4 text-sm text-white/50">Carregando…</p>
        )}
      </section>

      <section className={card}>
        <div className="flex items-start gap-3">
          <Gift className="mt-0.5 size-5 shrink-0 text-white/60" aria-hidden />
          <div>
            <h2 className="font-medium text-white">Indique e ganhe</h2>
            <p className="text-sm text-white/55">
              {referral
                ? `Cada pessoa que entrar pelo seu link e exportar o primeiro corte te dá ${referral.reward_tasks} ${referral.reward_tasks === 1 ? "corte extra" : "cortes extras"}.`
                : "Cada pessoa que entrar pelo seu link e exportar o primeiro corte te dá cortes extras."}
            </p>
          </div>
        </div>
        {referral ? (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <code className={`${field} font-mono`}>{referral.link}</code>
              <button type="button" className={quiet} onClick={() => void copyLink()}>
                <Copy className="size-4" aria-hidden />
                Copiar link
              </button>
            </div>
            <p className="mt-3 text-sm text-white/60">
              Código: <span className="font-mono text-white/80">{referral.code}</span> · Indicados:{" "}
              <span className="text-white/80">{referral.referred_count}</span> · Cortes ganhos:{" "}
              <span className="text-white/80">{referral.rewarded_tasks}</span> · Cortes extras na conta:{" "}
              <span className="text-white/80">{referral.bonus_tasks}</span>
            </p>
          </>
        ) : (
          <p className="mt-4 text-sm text-white/50">Carregando…</p>
        )}
      </section>

      <section className={card}>
        <div className="flex items-start gap-3">
          <Building2 className="mt-0.5 size-5 shrink-0 text-white/60" aria-hidden />
          <div>
            <h2 className="font-medium text-white">Modo agência</h2>
            <p className="text-sm text-white/55">Ligue contas de clientes e pessoas da equipe, cada uma com seu papel.</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs text-white/50">
            E-mail de quem já tem conta
            <input className={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@exemplo.com" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-white/50">
            Tipo
            <select className={field} value={kind} onChange={(e) => setKind(e.target.value as AgencyKind)}>
              {KINDS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-white/50">
            Papel
            <select className={field} value={role} onChange={(e) => setRole(e.target.value as AgencyRole)}>
              {ROLES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-white/50">
            Rótulo (opcional)
            <input className={field} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Cliente X" />
          </label>
          <button type="button" className={quiet} disabled={saving || !email.trim()} onClick={() => void addLink()}>
            {saving ? "Ligando…" : "Ligar conta"}
          </button>
        </div>

        {links.length === 0 ? (
          <p className="mt-4 text-sm text-white/45">Nenhuma conta ligada ainda.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-white/40">
                <tr>
                  <th className="py-2 pr-3">Conta</th>
                  <th className="py-2 pr-3">Tipo</th>
                  <th className="py-2 pr-3">Papel</th>
                  <th className="py-2 pr-3">Cortes</th>
                  <th className="py-2 pr-3">Minutos</th>
                  <th className="py-2 pr-3">Postagens</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {links.map((link) => {
                  const row = overview?.accounts.find((account) => account.link_id === link.id);
                  return (
                    <tr key={link.id} className="border-t border-white/5">
                      <td className="py-2 pr-3">
                        <p className="text-white/90">{link.label || link.name || link.email}</p>
                        <p className="text-xs text-white/40">{link.email}</p>
                      </td>
                      <td className="py-2 pr-3 text-white/60">{link.kind === "conta" ? "Cliente" : "Equipe"}</td>
                      <td className="py-2 pr-3">
                        <select className={field} value={link.role} onChange={(e) => void changeRole(link, e.target.value as AgencyRole)}>
                          {ROLES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                          {link.role === "dono" ? <option value="dono">Dono</option> : null}
                        </select>
                      </td>
                      <td className="py-2 pr-3 text-white/80">{row?.clips ?? 0}</td>
                      <td className="py-2 pr-3 text-white/80">{minutes(row?.minutes ?? 0)}</td>
                      <td className="py-2 pr-3 text-white/80">{row?.posts ?? 0}</td>
                      <td className="py-2 text-right">
                        <button type="button" className="text-xs text-white/50 underline-offset-2 hover:text-white/80 hover:underline" onClick={() => void removeLink(link)}>
                          Remover
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {overview ? (
              <p className="mt-3 text-xs text-white/45">
                Números de {overview.label} · total: {overview.totals.clips} cortes, {minutes(overview.totals.minutes)} min, {overview.totals.posts} postagens
              </p>
            ) : null}
          </div>
        )}

        {agencies.length > 0 ? (
          <div className="mt-4 border-t border-white/5 pt-4">
            <p className="flex items-center gap-2 text-xs uppercase tracking-wide text-white/40">
              <Users className="size-4" aria-hidden />
              Contas em que você foi ligado
            </p>
            <ul className="mt-2 space-y-1 text-sm text-white/70">
              {agencies.map((item) => (
                <li key={`${item.id}-${item.agency_email ?? ""}`}>
                  {item.agency_name || item.agency_email || "Conta"} · {roleLabel[item.role]}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[14px] border border-white/10 bg-black/20 px-3 py-3">
      <p className="text-2xl font-semibold text-white">{value}</p>
      <p className="text-xs text-white/50">{label}</p>
    </div>
  );
}
