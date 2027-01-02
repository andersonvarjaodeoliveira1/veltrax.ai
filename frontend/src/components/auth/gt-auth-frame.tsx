import Image from "next/image";
import Link from "next/link";
import { Check, Play } from "lucide-react";

/**
 * Moldura das telas de entrada, criar acesso e de espera.
 * Formulário claro à esquerda e um painel de marca à direita com três cortes 9:16,
 * como o produto entrega. Some no celular para o formulário ocupar a tela.
 */
export function GtAuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <div data-no-translate className="relative isolate grid min-h-dvh overflow-hidden bg-[#FAF9FC] text-[#171717] lg:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)]">
      <div className="pointer-events-none absolute -left-44 top-1/4 -z-10 size-[520px] rounded-full bg-[#7B3FE4]/[0.055] blur-[110px]" />
      <div className="flex flex-col px-6 py-7 sm:px-10 lg:px-14 lg:py-10">
        <Link href="/" className="flex w-fit items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#15121C]">
          <Image src="/logo.png" alt="" width={30} height={30} className="size-[30px] rounded-[9px] shadow-[0_4px_12px_rgba(60,20,120,0.18)]" priority />
          <span>ClipGringa</span>
          <span className="hidden rounded-full border border-[#E6DDF6] bg-white px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7B3FE4] sm:inline-flex">Gringatools</span>
        </Link>
        <div className="mx-auto flex w-full max-w-[450px] flex-1 flex-col justify-center py-10 sm:py-12">{children}</div>
        <p className="text-center text-xs text-[#9A94A8] lg:text-left">Cortes virais com IA · por Gringatools</p>
      </div>

      <aside aria-hidden className="relative hidden overflow-hidden text-white lg:flex lg:flex-col">
        <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_88%_0%,#C4A5FF_0%,transparent_46%),radial-gradient(95%_70%_at_6%_100%,#FF9A62_0%,transparent_44%),linear-gradient(155deg,#1B0A43_0%,#4B1DA8_52%,#7B3FE4_100%)]" />
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            backgroundImage: "linear-gradient(to right, rgba(255,255,255,.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,.06) 1px, transparent 1px)",
            backgroundSize: "64px 64px",
            maskImage: "radial-gradient(ellipse at 50% 35%, black 30%, transparent 78%)",
            WebkitMaskImage: "radial-gradient(ellipse at 50% 35%, black 30%, transparent 78%)",
          }}
        />
        <div className="relative flex flex-1 flex-col px-10 py-10 xl:px-14 xl:py-12">
          <div className="flex items-center gap-3 text-sm font-medium text-white/80">
            <span className="grid size-8 place-items-center rounded-xl bg-white/10 ring-1 ring-white/15 backdrop-blur-sm">
              <Image src="/logo.png" alt="" width={20} height={20} className="size-5 rounded-md" />
            </span>
            <span><span className="font-light italic">clip</span><span className="font-extrabold">gringa</span> <span className="text-white/55">por Gringatools</span></span>
          </div>

          <div className="mt-8 max-w-[450px] xl:mt-10">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#FFD36E]">Estúdio de cortes com IA</p>
            <h2 className="mt-3 font-display text-[38px] font-bold leading-[1.02] tracking-[-0.025em] xl:text-[46px]">
              Um vídeo longo.<br /><span className="text-white/60">Uma semana de cortes.</span>
            </h2>
            <p className="mt-4 max-w-[400px] text-[15px] leading-relaxed text-white/75">
              Envie o vídeo. A IA encontra os melhores momentos, enquadra quem fala e legenda — você só publica.
            </p>
          </div>

          <ClipShowcase />

          <div className="mt-auto flex flex-wrap gap-x-5 gap-y-2 pt-6 text-xs font-medium text-white/75">
            {["Legenda sincronizada", "Rosto centralizado", "Nota de potencial viral"].map((item) => (
              <span key={item} className="inline-flex items-center gap-1.5">
                <span className="grid size-4 place-items-center rounded-full bg-white/15"><Check className="size-2.5 text-[#FFD36E]" /></span>
                {item}
              </span>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}

/** Três cortes verticais em leque: o produto que a pessoa recebe depois de entrar. */
function ClipShowcase() {
  return (
    <div className="relative mx-auto my-7 h-[300px] w-full max-w-[430px] xl:my-8 xl:h-[325px]">
      {/* Controles de drift são só CSS (translate), então não interferem no rotate de cada cartão. */}
      <ClipCard
        className="left-[4%] top-[38px] z-10 w-[138px] -rotate-[9deg] bg-[linear-gradient(160deg,#2E63F6_0%,#5B36D6_52%,#150B2E_100%)]"
        delay="cg-drift-delayed"
        label="Corte 02"
        score={81}
        lines={["VOCÊ NÃO", "PRECISA", "DISSO"]}
        accentIndex={2}
      />
      <ClipCard
        className="right-[3%] top-[22px] z-10 w-[142px] rotate-[8deg] bg-[linear-gradient(160deg,#FFC46B_0%,#E8564F_50%,#2B1248_100%)]"
        delay=""
        label="Corte 03"
        score={88}
        lines={["3 PASSOS", "PARA VENDER"]}
        accentIndex={1}
      />
      <ClipCard
        className="left-1/2 top-0 z-20 -ml-[81px] w-[162px] -rotate-[1.5deg] bg-[linear-gradient(165deg,#7A5AFF_0%,#C53FCB_50%,#FF8E5B_100%)] shadow-[0_34px_70px_-24px_rgba(8,2,30,0.9),0_0_0_1px_rgba(255,255,255,0.16)] xl:-ml-[86px] xl:w-[172px]"
        delay="cg-drift"
        label="Corte 01"
        score={92}
        lines={["ELE REVELOU", "O MÉTODO"]}
        accentIndex={1}
        play
      />
    </div>
  );
}

function ClipCard({ className, delay, label, score, lines, accentIndex, play = false }: {
  className: string; delay: string; label: string; score: number; lines: string[]; accentIndex: number; play?: boolean;
}) {
  return (
    <div className={`absolute aspect-[9/16] overflow-hidden rounded-[22px] ${delay} ${className}`}>
      <span className="absolute -left-10 top-8 size-32 rounded-full bg-white/20 blur-2xl" />
      <span className="absolute -right-12 bottom-20 size-36 rounded-full bg-black/25 blur-2xl" />
      {play ? (
        <>
          <span className="absolute left-1/2 top-[29%] size-[70px] -translate-x-1/2 rounded-full bg-[#2A123D]/80 ring-1 ring-white/25 [box-shadow:0_0_0_10px_rgba(255,255,255,0.08)]" />
          <span className="absolute left-1/2 top-[41%] h-[88px] w-[120px] -translate-x-1/2 rounded-t-[60px] bg-[#2A123D]/80" />
        </>
      ) : (
        <span className="absolute left-1/2 top-[26%] h-24 w-20 -translate-x-1/2 rounded-full border border-white/15 bg-white/10 backdrop-blur-[2px]" />
      )}
      <span className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/35 to-transparent" />
      <span className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
      <span className="absolute left-2.5 top-2.5 rounded-full bg-black/30 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-white/85 backdrop-blur-sm">{label}</span>
      <span className="absolute right-2.5 top-2.5 rounded-full bg-black/35 px-2 py-0.5 text-[10px] font-bold tabular-nums text-[#FFD36E] backdrop-blur-sm">{score}</span>
      {play ? (
        <span className="absolute left-1/2 top-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white/15 ring-1 ring-white/30 backdrop-blur-sm">
          <Play className="size-3.5 translate-x-px fill-white text-white" />
        </span>
      ) : null}
      <p className="absolute inset-x-3 bottom-3 text-center font-display text-[15px] font-extrabold uppercase leading-[1.06] tracking-[0.01em] drop-shadow-[0_2px_8px_rgba(0,0,0,0.55)]">
        {lines.map((line, index) => (
          <span key={line} className={`block ${index === accentIndex ? "text-[#FFD36E]" : "text-white"}`}>{line}</span>
        ))}
      </p>
    </div>
  );
}
