import { useEffect, useState } from "react";
import { ArrowRight, ArrowSquareOut, Key, LockSimple } from "@phosphor-icons/react";
import { ApiError, checkKey, cleanKey, friendlyError, keyStatus } from "../analyze/api";
import { Button } from "../components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "../components/ui/dialog";
import { Skeleton } from "../components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";

export function KeyGate({ authorized, onVerified, onFailed, reopenToken }: { authorized: boolean; onVerified: (verified: boolean) => void; onFailed: () => void; reopenToken: number }) {
  const [open, setOpen] = useState(!authorized);
  const [key, setKey] = useState("");
  const [checking, setChecking] = useState(!authorized);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const storedKey = localStorage.getItem("anysics.key");
    const verified = () => {
      if (!active) return;
      onVerified(true);
      setChecking(false);
      setOpen(false);
      setError("");
    };
    (async () => {
      // An older backend has no status route; it then asks for a key as before.
      const serverKey = await keyStatus().then((status) => status?.serverKey === true, () => false);
      if (!storedKey) {
        if (serverKey) verified();
        else if (active) setChecking(false);
        return;
      }
      try {
        await checkKey(storedKey);
        verified();
      } catch (reason) {
        if (!active) return;
        if (serverKey && reason instanceof ApiError && reason.status === 401) {
          // A stored key Anthropic now refuses would override the server's key on every request, so drop it.
          localStorage.removeItem("anysics.key");
          verified();
          return;
        }
        setChecking(false);
        setOpen(true);
        setError(friendlyError(reason));
        onFailed();
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (reopenToken > 0) setOpen(true);
  }, [reopenToken]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!key || checking) return;
    const cleaned = cleanKey(key);
    if (cleaned === "") return;
    if (cleaned === null) {
      setError("That doesn't look like a whole key, so copy it again from Console.");
      return;
    }
    setChecking(true);
    setError("");
    try {
      await checkKey(cleaned);
      localStorage.setItem("anysics.key", cleaned);
      onVerified(true);
      setOpen(false);
      setKey("");
    } catch (reason) {
      setError(friendlyError(reason));
      onFailed();
    } finally {
      setChecking(false);
    }
  }

  return <Dialog open={open} onOpenChange={(next) => { if (authorized) setOpen(next); }}>
    <DialogContent aria-describedby={undefined} onEscapeKeyDown={(event) => { if (!authorized) event.preventDefault(); }} onPointerDownOutside={(event) => { if (!authorized) event.preventDefault(); }} className="animate-ui-state w-[min(520px,calc(100%-32px))] max-w-none rounded-key border-hairline bg-panel p-10 shadow-[0_18px_50px_color-mix(in_srgb,var(--ink)_14%,transparent)]" overlayClassName="animate-ui-state bg-ink/25 backdrop-blur-[5px]">
      <DialogTitle className="sr-only">Anthropic API key</DialogTitle>
      <form onSubmit={submit} className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center text-accent"><Key size={24} weight="regular" aria-hidden="true" /></div>
          {checking ? <Skeleton className="h-11 flex-1 rounded-[8px]" /> : <input autoFocus type="password" aria-label="Anthropic API key" placeholder="sk-ant-…" value={key} onChange={(event) => setKey(event.target.value)} className="h-11 min-w-0 flex-1 rounded-[8px] border border-hairline bg-paper px-3 font-mono text-[14px] text-ink placeholder:text-muted focus-visible:border-accent" />}
          {checking ? <Skeleton className="h-11 w-11 rounded-[8px]" /> : <Button type="submit" size="icon" disabled={!key} aria-label="Continue"><ArrowRight size={20} /></Button>}
          <Tooltip><TooltipTrigger asChild><a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" aria-label="Get a key" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-ink/5 hover:text-ink active:-translate-y-px"><ArrowSquareOut size={20} /></a></TooltipTrigger><TooltipContent>Console</TooltipContent></Tooltip>
        </div>
        <div role="status" className={`flex min-h-[20px] items-center gap-1 pl-14 font-sans text-[14px] ${error ? "text-signal" : "text-muted"}`}>{error || <><LockSimple size={14} aria-hidden="true" />The AI uses your key, and it stays in this browser.</>}</div>
      </form>
    </DialogContent>
  </Dialog>;
}
