// Envio dos vídeos do lote para um celular Android pelo cabo USB (pedido do dono em 29/12).
// O navegador conversa com o celular pelo WebUSB (Chrome e Edge no computador) usando o protocolo de depuração do
// Android. Aqui só se copia arquivo para a pasta de vídeos do aparelho: nada abre aplicativo, toca na tela ou posta.
// As bibliotecas só são carregadas quando a pessoa aperta "Conectar o celular".

/** Pasta do celular onde os vídeos ficam. Aparece na galeria como o álbum "ClipGringa". */
export const PHONE_FOLDER = "/sdcard/Movies/ClipGringa";

export type UsbPhone = {
  /** Nome do aparelho, como o Android informa (ex.: "SM-A546E"). */
  name: string;
  /** Copia um arquivo para a pasta do ClipGringa no celular. */
  push: (fileName: string, body: ReadableStream<Uint8Array>) => Promise<void>;
  close: () => Promise<void>;
};

type Policy = { allowsFeature?: (name: string) => boolean };

/** O navegador tem WebUSB? (Chrome e Edge no computador. Safari, Firefox e celulares não.) */
export function usbSupported(): boolean {
  return typeof navigator !== "undefined" && "usb" in navigator;
}

/**
 * O site só libera o USB na página da Postagem, e a regra vale desde que a página foi carregada. Quem chegou por
 * outra tela do app precisa recarregar esta para o cabo funcionar.
 */
export function usbBlockedByPage(): boolean {
  if (typeof document === "undefined") return false;
  const policy = (document as unknown as { featurePolicy?: Policy; permissionsPolicy?: Policy }).featurePolicy
    ?? (document as unknown as { permissionsPolicy?: Policy }).permissionsPolicy;
  try { return typeof policy?.allowsFeature === "function" ? !policy.allowsFeature("usb") : false; } catch { return false; }
}

/** Nome do arquivo no celular: a posição na fila na frente (para a galeria mostrar na ordem) e só letras seguras. */
export function phoneFileName(position: number, file: string): string {
  const dot = file.lastIndexOf(".");
  const stem = (dot > 0 ? file.slice(0, dot) : file).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80);
  return `${String(position).padStart(2, "0")}_${stem || "video"}.mp4`;
}

/** A mensagem que a pessoa vê quando a conexão não dá certo. */
export function usbErrorText(error: unknown): string {
  const name = (error as { name?: string } | null)?.name ?? "";
  const text = String((error as { message?: string } | null)?.message ?? "");
  if (name === "NotFoundError") return "Nenhum celular escolhido. Ligue o cabo, ative a Depuração USB e tente de novo.";
  if (name === "SecurityError") return "O navegador bloqueou o USB nesta página. Recarregue a página e tente de novo.";
  if (name === "DeviceBusyError" || /busy|claim|in use|Unable to claim/i.test(text)) return "O celular está sendo usado por outro programa no computador. Feche o programa do fabricante ou o Android Studio e tente de novo.";
  if (name === "NetworkError" || /disconnect|transfer|lost/i.test(text)) return "A conexão com o celular caiu. Confira o cabo e tente de novo.";
  return "Não consegui conectar ao celular pelo cabo. Confira o cabo, ative a Depuração USB e toque em Permitir no celular.";
}

/**
 * Abre a janela do navegador para a pessoa escolher o celular e conecta. `onWaiting` avisa quando falta a pessoa
 * tocar em "Permitir" na tela do celular.
 */
export async function connectPhone(onWaiting?: () => void): Promise<UsbPhone> {
  if (!usbSupported()) throw new Error("Este navegador não conversa com o cabo USB. Abra o ClipGringa no Chrome ou no Edge do computador.");
  const [{ AdbDaemonWebUsbDeviceManager }, { Adb, AdbDaemonTransport }, { default: AdbWebCredentialStore }] = await Promise.all([
    import("@yume-chan/adb-daemon-webusb"), import("@yume-chan/adb"), import("@yume-chan/adb-credential-web"),
  ]);
  const manager = AdbDaemonWebUsbDeviceManager.BROWSER;
  if (!manager) throw new Error("Este navegador não conversa com o cabo USB. Abra o ClipGringa no Chrome ou no Edge do computador.");
  let adb: InstanceType<typeof Adb>;
  try {
    const device = await manager.requestDevice();
    if (!device) throw Object.assign(new Error("sem aparelho"), { name: "NotFoundError" });
    const connection = await device.connect();
    onWaiting?.();
    const transport = await AdbDaemonTransport.authenticate({ serial: device.serial, connection, credentialStore: new AdbWebCredentialStore("ClipGringa") });
    adb = new Adb(transport);
  } catch (error) {
    throw new Error(usbErrorText(error));
  }
  const run = async (command: string) => { try { await adb.subprocess.noneProtocol.spawnWaitText(command); } catch { /* o arquivo já foi copiado: o que falhou foi só o aviso à galeria */ } };
  await run(`mkdir -p ${PHONE_FOLDER}`);
  return {
    name: adb.banner.model || adb.banner.product || "Celular Android",
    push: async (fileName, body) => {
      const safe = fileName.replace(/[^A-Za-z0-9_.-]+/g, "_");
      const sync = await adb.sync();
      try {
        await sync.write({ filename: `${PHONE_FOLDER}/${safe}`, file: body as never, permission: 0o644, mtime: Math.floor(Date.now() / 1000) });
      } finally {
        await sync.dispose().catch(() => undefined);
      }
      // Pede para a galeria do Android enxergar o vídeo novo (nas versões recentes ela já enxerga sozinha).
      await run(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://${PHONE_FOLDER}/${safe}`);
    },
    close: async () => { try { await adb.close(); } catch { /* já estava fechado */ } },
  };
}
