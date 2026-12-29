"use client";

import Link from "next/link";
import { BarChart3, ChevronRight, FlaskConical, Scissors, Users, Webhook } from "lucide-react";

import { PageHeader } from "@/components/app/page-header";
import { FlowAccountsSettings } from "@/components/app/flow-accounts-settings";
import { GrowthPanel } from "@/components/app/growth-panel";
import { WebhookSettings } from "@/components/app/webhook-settings";

function Section({
  id,
  icon,
  title,
  description,
  children,
}: {
  id?: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-6 rounded-2xl border bg-background">
      <div className="flex items-start gap-3 border-b px-5 py-4">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">{icon}</span>
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

/** Área de teste: todas as funções novas numa página só. */
export default function NovidadesPage() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={FlaskConical}
        title="Novas funções"
        description="Área de teste: relatório do mês, indique e ganhe, modo agência, contas do Flow e webhook."
      />

      <Section
        icon={<BarChart3 className="size-4" />}
        title="Relatório, indicação e agência"
        description="Seu mês de cortes, cortes extras por indicar amigos e equipe ou contas de clientes."
      >
        <GrowthPanel />
      </Section>

      <Section
        id="flow-accounts"
        icon={<Users className="size-4" />}
        title="Contas do Flow e do Google"
        description="Várias contas cadastradas, créditos lidos na tela do Flow e troca automática quando a conta em uso zera."
      >
        <FlowAccountsSettings />
      </Section>

      <Section
        id="webhook"
        icon={<Webhook className="size-4" />}
        title="Webhook de saída"
        description="Avisa o seu sistema (Zapier, Make, n8n ou próprio) assim que os cortes ficam prontos."
      >
        <WebhookSettings />
      </Section>

      <Section
        icon={<Scissors className="size-4" />}
        title="Cortes novos"
        description="Recortar por comando, legenda traduzida e quantidade/duração escolhidas por você."
      >
        <Link
          href="/"
          className="flex items-center gap-3 rounded-xl border px-4 py-3 transition-colors hover:bg-muted/50"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">Abrir &ldquo;Novos cortes&rdquo;</span>
            <span className="block text-xs text-muted-foreground">
              Envie o vídeo e use o campo de comando, a legenda traduzida e a escolha de quantidade e duração.
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </Link>
      </Section>
    </div>
  );
}
