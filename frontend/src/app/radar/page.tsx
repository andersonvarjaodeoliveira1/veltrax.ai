"use client";

import { Radar } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { FormatRadar } from "@/components/app/format-radar";

export default function RadarPage() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-8">
      <PageHeader icon={Radar} title="Radar de formatos" description="Vídeos curtos de canais pequenos que estouraram nesta semana, por nicho. Veja o formato que está funcionando agora e grave o seu no mesmo estilo." />
      <FormatRadar />
    </div>
  );
}
