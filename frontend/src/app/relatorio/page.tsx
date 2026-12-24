"use client";

import { BarChart3 } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { GrowthPanel } from "@/components/app/growth-panel";

export default function RelatorioPage() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={BarChart3}
        title="Relatório e indicação"
        description="Veja o seu mês, indique amigos e ganhe cortes extras, e monte a sua equipe ou as contas dos seus clientes."
      />
      <GrowthPanel />
    </div>
  );
}
