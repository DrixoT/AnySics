import { useEffect, useState } from "react";
import { ArrowRight, ArrowSquareOut, Key } from "@phosphor-icons/react";
import { ApiError, checkKey } from "../analyze/api";
import { Button } from "../components/ui/button";
import { Dialog, DialogContent } from "../components/ui/dialog";
import { Skeleton } from "../components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";

export function KeyGate({ authorized, onVerified, reopenToken }: { authorized: boolean; onVerified: (verified: boolean) => void; reopenToken: number }) {
  const storedKey = localStorage.getItem("anysics.key");
  const [open, setOpen] = useState(!authorized);
  const [key, setKey] = useState("");
  const [checking, setChecking] = useState(Boolean(storedKey) && !authorized);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!storedKey) return;
    let active = true;
    checkKey(storedKey).then(() => {
      if (!active) return;
      onVerified(true);
      setChecking(false);
      setOpen(false);
      setError("");
    }).catch((reason: unknown) => {
      if (!active) return;
      setChecking(false);
      setOpen(true);
      setError(reason instanceof ApiError ? reason.detail : "Key check failed");
      onVerified(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (reopenToken > 0) setOpen(true);
  }, [reopenToken]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!key || checking) return;
    setChecking(true);
    setError("");
    try {
      await checkKey(key);
      localStorage.setItem("anysics.key", key);
      onVerified(true);
      setOpen(false);
      setKey("");
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.detail : "Key check failed");
      onVerified(false);
    } finally {
      setChecking(false);
    }
  }

  return <Dialog open={open} onOpenChange={(next) => { if (authorized) setOpen(next); }}>
    <DialogContent aria-label="Anthropic API key" showCloseButton={false} onEscapeKeyDown={(event) => { if (!authorized) event.preventDefault(); }} onPointerDownOutside={(event) => { if (!authorized) event.preventDefault(); }} className="w-[min(520px,calc(100%-32px))] max-w-none rounded-key border-hairline bg-panel p-10 shadow-[0_18px_50px_color-mix(in_srgb,var(--ink)_14%,transparent)]" overlayClassName="bg-ink/25 backdrop-blur-[5px]">
      <form onSubmit={submit} className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center text-accent"><Key size={24} weight="regular" aria-hidden="true" /></div>
          {checking ? <Skeleton className="h-11 flex-1 rounded-[8px]" /> : <input autoFocus type="password" aria-label="Anthropic API key" value={key} onChange={(event) => setKey(event.target.value)} className="h-11 min-w-0 flex-1 rounded-[8px] border border-hairline bg-paper px-3 font-mono text-[14px] text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-panel" />}
          {checking ? <Skeleton className="h-11 w-11 rounded-[8px]" /> : <Button type="submit" size="icon" disabled={!key} aria-label="Continue"><ArrowRight size={20} /></Button>}
          <Tooltip><TooltipTrigger asChild><a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" aria-label="Get a key" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 active:-translate-y-px"><ArrowSquareOut size={20} /></a></TooltipTrigger><TooltipContent>Get</TooltipContent></Tooltip>
        </div>
        <div aria-live="polite" className="min-h-[20px] pl-14 font-sans text-[14px] text-signal">{error}</div>
      </form>
    </DialogContent>
  </Dialog>;
}
