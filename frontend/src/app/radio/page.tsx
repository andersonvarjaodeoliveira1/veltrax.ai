"use client";

import { Radio } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { RadioTerminal } from "@/components/app/radio-terminal";

export default function RadioPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Radio}
        title="Rádio"
        description="Estações do mundo inteiro para tocar enquanto você trabalha, com espectro de verdade e teclas de atalho."
      />
      <RadioTerminal />
    </div>
  );
}
