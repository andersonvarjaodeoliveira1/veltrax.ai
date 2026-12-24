"use client";

import { useEffect, useState } from "react";
import { Webhook } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

async function detail(response: Response, fallback: string) {
  const data = (await response.json().catch(() => ({}))) as { detail?: string; error?: string };
  return data.detail || data.error || fallback;
}

/**
 * Endereço de webhook do membro: recebe um POST com a lista de cortes quando a
 * geração termina. Serve para Zapier, Make, n8n ou o sistema do próprio membro.
 */
export function WebhookSettings() {
  const [url, setUrl] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "test">("");

  useEffect(() => {
    const load = async () => {
      try {
        const response = await fetch("/api/webhook", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as { url?: string | null };
        setUrl(data.url ?? "");
        setSaved(data.url ?? "");
      } catch {
        // Sem carregar o endereço, o campo fica em branco e o membro salva de novo.
      }
    };
    void load();
  }, []);

  const dirty = url.trim() !== saved;

  const save = async () => {
    setBusy("save");
    try {
      const response = await fetch("/api/webhook", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      if (!response.ok) throw new Error(await detail(response, "We couldn't save the webhook. Try again."));
      const data = (await response.json()) as { url?: string | null };
      setUrl(data.url ?? "");
      setSaved(data.url ?? "");
      toast.success(data.url ? "Webhook saved." : "Webhook removed.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't save the webhook. Try again.");
    } finally {
      setBusy("");
    }
  };

  const sendTest = async () => {
    setBusy("test");
    try {
      const response = await fetch("/api/webhook", { method: "POST" });
      if (!response.ok) throw new Error(await detail(response, "The URL didn't answer. Check the webhook and try again."));
      toast.success("Test sent. Check your endpoint.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The URL didn't answer. Check the webhook and try again.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[240px] flex-1 space-y-1" htmlFor="webhook-url">
          <span className="flex items-center gap-2 text-sm font-medium">
            <Webhook className="size-4" aria-hidden />
            Webhook URL
          </span>
          <span className="block text-xs text-muted-foreground">
            We POST a JSON with the clips to this address when a generation finishes. Leave it empty to turn off.
          </span>
          <Input
            id="webhook-url"
            type="url"
            inputMode="url"
            placeholder="https://hooks.zapier.com/hooks/catch/..."
            value={url}
            disabled={busy !== ""}
            onChange={(event) => setUrl(event.target.value)}
            className="font-mono text-xs"
          />
        </label>
        <Button type="button" variant="outline" onClick={save} disabled={busy !== "" || !dirty}>
          {busy === "save" ? "Saving…" : saved ? "Update webhook" : "Save webhook"}
        </Button>
        <Button type="button" variant="ghost" onClick={sendTest} disabled={busy !== "" || !saved}>
          {busy === "test" ? "Sending…" : "Send test"}
        </Button>
      </div>
      {saved ? (
        <p className="text-xs text-muted-foreground">
          Sends <code className="font-mono">task.completed</code> with <code className="font-mono">task_id</code>, <code className="font-mono">clip_count</code> and each
          clip&apos;s <code className="font-mono">video_url</code>.
        </p>
      ) : null}
    </div>
  );
}
