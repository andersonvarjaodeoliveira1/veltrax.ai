"use client";

import Link from "next/link";
import { BarChart3, ChevronRight, Users, Webhook } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { GrowthPanel } from "@/components/app/growth-panel";

const SHORTCUTS = [
  {
    href: "/settings#flow-accounts",
    icon: Users,
    title: "Contas do Flow",
    sub: "Cadastre várias contas e troque quando os créditos acabarem.",
  },
  {
    href: "/settings#webhook",
    icon: Webhook,
    title: "Webhook",
    sub: "Avise o seu sistema quando os cortes ficarem prontos.",
  },
];

export default function RelatorioPage() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={BarChart3}
        title="Relatório e indicação"
        description="Veja o seu mês, indique amigos e ganhe cortes extras, e monte a sua equipe ou as contas dos seus clientes."
      />
      <GrowthPanel />
      <div className="grid gap-3 sm:grid-cols-2">
        {SHORTCUTS.map(({ href, icon: Icon, title, sub }) => (
          <Link
            key={href}
            href={href}
            className="flex items-center gap-3 rounded-2xl border bg-background px-4 py-3 transition-colors hover:bg-muted/50"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted">
              <Icon className="size-4" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{title}</span>
              <span className="block text-xs text-muted-foreground">{sub}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        ))}
      </div>
    </div>
  );
}
