"use client";

import { useEffect, useRef, useState } from "react";
import { Cable, ClipboardCopy, Loader2, QrCode as QrIcon } from "lucide-react";
import { toast } from "sonner";

import { resultFileUrl, type PostFlowItem } from "@/lib/looks-api";
import { connectPhone, phoneFileName, usbBlockedByPage, usbSupported, type UsbPhone } from "@/lib/phone-usb";
import { QrCode } from "./qr-code";
import { card, chip, quiet } from "./ui";

type Way = "qr" | "usb";
type Stage = { kind: "idle" } | { kind: "choosing" } | { kind: "allow" } | { kind: "ready" } | { kind: "sending"; done: number; total: number } | { kind: "sent"; total: number };
const WAY_KEY = "cg-looks-celular";
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * Como os vídeos do lote chegam ao celular (pedido do dono em 29/12: as duas opções, organizadas).
 * QR code: abre a fila deste lote no celular, pela internet (qualquer celular).
 * Cabo USB: copia os vídeos para a galeria de um Android ligado no computador. Só copia: quem posta é a pessoa.
 */
export function PhoneHandoff({ link, list, connect = connectPhone }: { link: string; list: PostFlowItem[]; connect?: (onWaiting?: () => void) => Promise<UsbPhone> }) {
  const [way, setWay] = useState<Way>("qr");
  const [supported, setSupported] = useState(true);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [phone, setPhone] = useState<UsbPhone | null>(null);
  const [error, setError] = useState("");
  const phoneRef = useRef<UsbPhone | null>(null);
  phoneRef.current = phone;

  useEffect(() => {
    setSupported(usbSupported());
    try { if (window.sessionStorage.getItem(WAY_KEY) === "usb") setWay("usb"); } catch { /* fica no QR code */ }
    return () => { void phoneRef.current?.close(); };
  }, []);
  const choose = (next: Way) => {
    setWay(next);
    try { window.sessionStorage.setItem(WAY_KEY, next); } catch { /* só não lembra */ }
  };

  const pending = list.filter((item) => !item.posted);
  const toSend = pending.length ? pending : list;

  async function plug() {
    setError("");
    // O site só libera o USB nesta página, e a regra vale desde a hora em que ela foi carregada.
    if (usbBlockedByPage()) { choose("usb"); window.location.reload(); return; }
    setStage({ kind: "choosing" });
    try {
      const found = await connect(() => setStage({ kind: "allow" }));
      setPhone(found);
      setStage({ kind: "ready" });
    } catch (e) { setError((e as Error).message); setStage({ kind: "idle" }); }
  }
  async function unplug() {
    await phone?.close();
    setPhone(null);
    setStage({ kind: "idle" });
  }
  async function send() {
    if (!phone || !toSend.length) return;
    setError("");
    for (let index = 0; index < toSend.length; index++) {
      setStage({ kind: "sending", done: index, total: toSend.length });
      const item = toSend[index];
      try {
        const response = await fetch(resultFileUrl(item.id));
        if (!response.ok || !response.body) throw new Error("Não consegui abrir um dos vídeos no servidor. Tente de novo.");
        await phone.push(phoneFileName(list.findIndex((entry) => entry.id === item.id) + 1, item.file), response.body);
      } catch (e) {
        const text = (e as Error).message;
        setError(/servidor/.test(text) ? text : `A cópia parou no vídeo ${index + 1} de ${toSend.length}. Confira o cabo e envie de novo.`);
        setStage({ kind: "ready" });
        return;
      }
    }
    setStage({ kind: "sent", total: toSend.length });
    toast.success(`${plural(toSend.length, "vídeo copiado", "vídeos copiados")} para o celular`);
  }
  async function copyLink() {
    try { await navigator.clipboard.writeText(link); toast.success("Link do lote copiado"); } catch { toast.error("Não consegui copiar. Selecione o texto e copie à mão."); }
  }

  const busy = stage.kind === "choosing" || stage.kind === "allow" || stage.kind === "sending";

  return (
    // As duas opções são para quem está no computador: no celular a fila já está na mão.
    <aside className={`${card} hidden flex-col gap-3 p-4 lg:flex`} data-testid="looks-phone">
      <p className="text-sm font-medium text-white">Levar para o celular</p>
      <div className="flex gap-1" role="group" aria-label="Como levar os vídeos para o celular">
        <button type="button" aria-pressed={way === "qr"} onClick={() => choose("qr")} className={`${chip(way === "qr")} inline-flex flex-1 items-center justify-center gap-1.5`}><QrIcon className="size-4" /> QR code</button>
        <button type="button" aria-pressed={way === "usb"} onClick={() => choose("usb")} className={`${chip(way === "usb")} inline-flex flex-1 items-center justify-center gap-1.5`}><Cable className="size-4" /> Cabo USB</button>
      </div>

      {way === "qr" ? (
        <div className="flex flex-col items-center gap-3 text-center" data-testid="looks-phone-qr">
          {link ? <QrCode value={link} label="QR code para abrir este lote no celular" /> : null}
          <p className="text-xs leading-relaxed text-white/60">Aponte a câmera do celular. Entre no ClipGringa com o seu e-mail e o lote abre nesta fila. Funciona em iPhone e Android, sem cabo.</p>
          <button type="button" onClick={() => void copyLink()} className={quiet}><ClipboardCopy className="size-4" /> Copiar link</button>
        </div>
      ) : (
        <div className="space-y-3" data-testid="looks-phone-usb">
          <p className="text-xs leading-relaxed text-white/60">Copia os vídeos deste lote para a galeria do celular, no álbum ClipGringa. Só Android. Depois é abrir o TikTok e escolher o vídeo.</p>
          {!supported ? (
            <p className="rounded-[10px] border border-white/10 bg-white/5 p-3 text-xs leading-relaxed text-white/75">Este navegador não conversa com o cabo USB. Abra o ClipGringa no Chrome ou no Edge do computador, ou use o QR code.</p>
          ) : phone ? (
            <>
              <p className="text-sm text-white">Conectado: {phone.name}</p>
              {stage.kind === "sending" ? (
                <div className="space-y-1.5" role="status">
                  <p className="text-xs text-white/75">Enviando ao celular, {stage.done + 1} de {stage.total}</p>
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-white/70 transition-[width]" style={{ width: `${(stage.done / stage.total) * 100}%` }} /></div>
                </div>
              ) : null}
              {stage.kind === "sent" ? <p className="text-xs leading-relaxed text-[#4CC38A]" role="status">Pronto: {plural(stage.total, "vídeo copiado", "vídeos copiados")} para o álbum ClipGringa do celular.</p> : null}
              <button type="button" onClick={() => void send()} disabled={busy || !toSend.length} className={`${quiet} w-full`}>
                {stage.kind === "sending" ? <><Loader2 className="size-4 animate-spin" /> Enviando...</> : stage.kind === "sent" ? "Enviar de novo" : `Enviar ${plural(toSend.length, "vídeo", "vídeos")} ao celular`}
              </button>
              <button type="button" onClick={() => void unplug()} disabled={busy} className="min-h-10 w-full text-xs text-white/60 underline-offset-2 hover:underline disabled:opacity-40">Desconectar o celular</button>
            </>
          ) : (
            <>
              <ol className="space-y-1 text-xs leading-relaxed text-white/60">
                <li>1. No celular, ative a Depuração USB (Configurações, Opções do desenvolvedor).</li>
                <li>2. Ligue o celular no computador pelo cabo.</li>
                <li>3. Clique em Conectar o celular e escolha o aparelho.</li>
                <li>4. No celular, toque em Permitir.</li>
              </ol>
              <details className="rounded-[10px] border border-white/10 bg-white/5 px-3 py-2 text-xs leading-relaxed text-white/70">
                <summary className="min-h-6 cursor-pointer text-white/85">Como ativar a Depuração USB</summary>
                <ol className="mt-2 space-y-1">
                  <li>1. Abra Configurações e entre em Sobre o telefone.</li>
                  <li>2. Toque 7 vezes em Número da versão (na Samsung fica em Informações do software).</li>
                  <li>3. Volte para Configurações e abra Opções do desenvolvedor (em alguns aparelhos fica dentro de Sistema).</li>
                  <li>4. Ligue a chave Depuração USB e confirme.</li>
                </ol>
                <p className="mt-2">Faz uma vez só. Para desligar depois, é a mesma chave.</p>
              </details>
              {stage.kind === "choosing" ? <p className="text-xs text-white/75" role="status">Escolha o celular na janela do navegador.</p> : null}
              {stage.kind === "allow" ? <p className="text-xs text-[#F5B454]" role="status">Atenção: olhe o celular e toque em Permitir.</p> : null}
              <button type="button" onClick={() => void plug()} disabled={busy} className={`${quiet} w-full`}>
                {busy ? <><Loader2 className="size-4 animate-spin" /> Conectando...</> : <><Cable className="size-4" /> Conectar o celular</>}
              </button>
            </>
          )}
          {error ? <p role="alert" className="rounded-[10px] border border-[#E5484D]/30 bg-[#E5484D]/10 p-3 text-xs leading-relaxed text-white/85">{error}</p> : null}
          <p className="text-[11px] leading-relaxed text-white/45">O cabo só copia os vídeos. A legenda e o ID do produto ficam na fila: abra o lote no celular pelo QR code para copiar.</p>
        </div>
      )}
    </aside>
  );
}
