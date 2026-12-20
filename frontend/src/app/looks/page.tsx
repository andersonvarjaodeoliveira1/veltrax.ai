"use client";

import { Shirt } from "lucide-react";

import { LooksStudio } from "@/components/app/looks/looks-studio";
import { PageHeader } from "@/components/app/page-header";

export default function LooksPage() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-8">
      <PageHeader icon={Shirt} title="Looks com IA (teste)" description="Guarde os produtos na vitrine, escolha a influencer e as poses, e mande tudo de uma vez para o Flow. Depois acompanhe o que já foi postado." />
      <LooksStudio />
    </div>
  );
}
