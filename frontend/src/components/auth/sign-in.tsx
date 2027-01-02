"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, Mail, MailCheck, ShieldCheck } from "lucide-react";

import { signIn } from "../../lib/auth-client";
import { BLOCKED_ACCOUNT_CODE, BLOCKED_ACCOUNT_MESSAGE, FEEDBACK_WHATSAPP_URL, INACTIVE_MEMBER_CODE, LOGIN_LINK_MINUTES } from "@/lib/acesso";
import { postAuthPath } from "@/lib/auth-redirect";
import { PENDING_ACCESS_CODE } from "@/lib/cadastro";
import { track } from "@/lib/datafast";

const input = "h-[52px] w-full rounded-xl border border-[#E4DEED] bg-white pl-11 pr-4 text-[15px] text-[#15121C] shadow-[0_1px_2px_rgba(16,10,32,0.03)] placeholder:text-[#9A94A8] outline-none transition focus:border-[#7B3FE4] focus:ring-4 focus:ring-[#7B3FE4]/10 disabled:opacity-60";
const primary = "mt-1 inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(135deg,#7B3FE4_0%,#6A32CC_100%)] px-6 text-[15px] font-semibold text-white shadow-[0_14px_30px_-14px_rgba(123,63,228,0.9)] transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60";
const textLink = "font-semibold text-[#6A32CC] underline-offset-4 hover:underline";
const fieldIcon = "pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-[#9A94A8]";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Entrada. O caminho principal é sem senha: a pessoa digita o e-mail e recebe um link.
 * Quem tem senha (administrador, conta convidada, cadastro liberado) pode entrar com ela.
 */
export function SignIn() {
  const router = useRouter();
  const [mode, setMode] = useState<"link" | "password">("link");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [blocked, setBlocked] = useState(false);

  function switchMode(next: "link" | "password") {
    setMode(next);
    setMessage("");
    setBlocked(false);
  }

  async function sendLink(event: React.FormEvent) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!EMAIL_RE.test(address)) return setMessage("Digite um e-mail válido.");
    setBusy(true);
    setMessage("");
    const response = await signIn.magicLink({ email: address, callbackURL: "/" });
    setBusy(false);
    if (response.error) {
      setMessage(response.error.status === 429
        ? "Muitas tentativas. Espere um minuto e tente de novo."
        : "Não foi possível enviar o link agora. Tente de novo em instantes.");
      return;
    }
    track("signin_link_requested", { auth_method: "email_link" });
    setSentTo(address);
  }

  async function enterWithPassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const response = await signIn.email({ email: email.trim(), password });
    if (response.error) {
      const reason = response.error.message || "";
      // Conta criada pela captura e ainda não liberada: vai para a tela de espera, com o contato do suporte.
      if (reason.includes(PENDING_ACCESS_CODE)) return router.push("/aguardando-liberacao");
      if (reason.includes(INACTIVE_MEMBER_CODE)) return router.push("/assinatura-inativa");
      if (reason.includes(BLOCKED_ACCOUNT_CODE)) { setMessage(BLOCKED_ACCOUNT_MESSAGE); setBlocked(true); setBusy(false); return; }
      setMessage(response.error.status === 429
        ? "Muitas tentativas. Espere 5 minutos e tente de novo."
        : response.error.status === 401 ? "E-mail ou senha incorretos." : reason || "Não foi possível entrar. Tente de novo.");
      setBusy(false);
      return;
    }
    track("signin_completed", { auth_method: "email" });
    // Navegação completa: a tela inicial abre já com a sessão nova.
    window.location.assign(postAuthPath(window.location.search));
  }

  if (sentTo) {
    return (
      <div className="w-full">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-[#EFE8FD] text-[#6A32CC]"><MailCheck className="size-6" /></span>
        <h1 className="mt-6 font-display text-[38px] font-bold leading-[1.04] tracking-[-0.025em] text-[#15121C] sm:text-[40px]">Confira o seu e-mail</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#5F586E]">
          Se <span className="font-semibold text-[#15121C]">{sentTo}</span> for de um assinante ativo da Gringatools ou de uma conta já liberada,
          o link para entrar chega em instantes. Ele vale por {LOGIN_LINK_MINUTES} minutos.
        </p>
        <div className="mt-7 rounded-2xl border border-[#ECE6F5] bg-white p-5 text-sm leading-relaxed text-[#5F586E] shadow-[0_14px_34px_-28px_rgba(45,20,90,0.45)]">
          <p className="font-semibold text-[#15121C]">Não chegou?</p>
          <p className="mt-1">Olhe a caixa de spam e confira se o e-mail é o mesmo da sua assinatura. Você pode pedir de novo depois de 1 minuto.</p>
          <p className="mt-3">
            Não é assinante? <Link href="/criar-acesso" className={textLink}>Criar acesso</Link>
            <span className="mx-2 text-[#C4BED0]">|</span>
            <a href={FEEDBACK_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={textLink}>Falar com o suporte</a>
          </p>
        </div>
        <button type="button" onClick={() => setSentTo("")} className="mt-7 text-sm font-semibold text-[#6A32CC] underline-offset-4 hover:underline">Usar outro e-mail ou pedir de novo</button>
      </div>
    );
  }

  return (
    <div className="w-full">
      <p className="inline-flex items-center gap-2 rounded-full border border-[#E9E2F6] bg-white/80 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6A32CC]">
        <span className="size-1.5 rounded-full bg-[#7B3FE4]" />Acesso ao ClipGringa
      </p>
      <h1 className="mt-4 font-display text-[40px] font-bold leading-[1.02] tracking-[-0.025em] text-[#15121C]">Entrar</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-[#6B6479]">
        {mode === "link" ? "Digite o seu e-mail e receba o link para entrar, sem senha" : "Entre com o e-mail e a senha da sua conta"}
      </p>
      <form onSubmit={mode === "link" ? sendLink : enterWithPassword} noValidate className="mt-7 space-y-4">
        <div>
          <label htmlFor="entrar-email" className="mb-1.5 block text-[13px] font-medium text-[#3D374A]">E-mail</label>
          <div className="relative">
            <Mail className={fieldIcon} />
            <input id="entrar-email" type="email" autoComplete="email" inputMode="email" placeholder="E-mail" value={email}
              onChange={(e) => setEmail(e.target.value)} required disabled={busy} className={input} />
          </div>
        </div>
        {mode === "password" ? (
          <div>
            <label htmlFor="entrar-senha" className="mb-1.5 block text-[13px] font-medium text-[#3D374A]">Senha</label>
            <div className="relative">
              <Lock className={fieldIcon} />
              <input id="entrar-senha" type={show ? "text" : "password"} autoComplete="current-password" placeholder="Senha" value={password}
                onChange={(e) => setPassword(e.target.value)} required disabled={busy} className={`${input} pr-12`} />
              <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Esconder a senha" : "Mostrar a senha"}
                className="absolute right-1.5 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-[#8A8398] transition-colors hover:bg-[#F2EDF8] hover:text-[#15121C]">
                {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
              </button>
            </div>
            <div className="mt-2 flex justify-end">
              <Link href="/forgot-password" className="text-sm text-[#5F586E] underline-offset-4 hover:text-[#15121C] hover:underline">Esqueceu a senha?</Link>
            </div>
          </div>
        ) : null}
        {message ? (
          <p role="alert" className="rounded-xl bg-[#FDF2F4] px-3.5 py-2.5 text-sm leading-relaxed text-[#B4233D]">
            {message}
            {blocked ? <> <a href={FEEDBACK_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">Falar com o administrador</a></> : null}
          </p>
        ) : null}
        <button type="submit" disabled={busy} className={primary}>
          {mode === "link" ? (busy ? "Enviando…" : "Receber link de acesso") : busy ? "Entrando…" : "Entrar"}
          {!busy ? <ArrowRight className="size-4" /> : null}
        </button>
      </form>
      <button type="button" onClick={() => switchMode(mode === "link" ? "password" : "link")} disabled={busy}
        className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#6A32CC] underline-offset-4 hover:underline disabled:opacity-60">
        <KeyRound className="size-4" />
        {mode === "link" ? "Entrar com senha" : "Entrar sem senha, com link por e-mail"}
      </button>
      {mode === "link" ? (
        <div className="mt-7 flex items-start gap-2.5 rounded-xl bg-[#F3EFFA] px-4 py-3 text-[13px] leading-relaxed text-[#5A5370]">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#7B3FE4]" />
          <p>Assinante ativo da Gringatools entra direto com o e-mail da assinatura. O ClipGringa é um bônus da assinatura.</p>
        </div>
      ) : null}
    </div>
  );
}
