import type { Metadata } from "next";
import Link from "next/link";

import { GtAuthFrame } from "@/components/auth/gt-auth-frame";
import { FeedbackForm } from "@/components/feedback/feedback-form";
import { noIndexFollowMetadata } from "@/lib/seo";
import { getServerSession } from "@/server/session";

export const metadata: Metadata = { ...noIndexFollowMetadata, title: "Feedback" };
export const dynamic = "force-dynamic";

// Página pública do pedido de feedback (16/12): é para onde aponta o botão do e-mail enviado aos assinantes.
// Abre sem login, porque muita gente que recebe o e-mail ainda não entrou no ClipGringa.
export default async function FeedbackPage() {
  const session = await getServerSession().catch(() => null);
  return (
    <GtAuthFrame>
      <div className="w-full">
        <h1 className="text-[40px] font-bold leading-tight tracking-tight text-[#0F172A]">Conte como está sendo</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#525252]">
          O que está bom, o que falta e o que travou no ClipGringa. A mensagem vai direto para o Anderson e leva menos de um minuto.
        </p>
        <div className="mt-8"><FeedbackForm signedIn={Boolean(session?.user?.id)} /></div>
        <p className="mt-8 text-sm text-[#525252]">
          <Link href={session?.user?.id ? "/" : "/sign-in"} className="font-medium text-[#7B3FE4] underline-offset-2 hover:underline">
            {session?.user?.id ? "Voltar para o ClipGringa" : "Entrar no ClipGringa"}
          </Link>
        </p>
      </div>
    </GtAuthFrame>
  );
}
