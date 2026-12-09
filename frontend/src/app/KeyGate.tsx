import { useEffect, useState } from "react";
import { ArrowRight, ArrowSquareOut, Key, LockSimple, X } from "@phosphor-icons/react";
import { ApiError, checkKey, cleanKey, friendlyError, keyStatus } from "../analyze/api";
import { Button } from "../components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog";
import { Skeleton } from "../components/ui/skeleton";
import { useKeyAccess } from "./keyAccess";

export const CONSOLE_KEYS_URL = "https://console.anthropic.com/settings/keys";

/**
 * The Anthropic key dialog. It never blocks the app: it opens when Analyze needs a key (see `keyAccess`) or from the
 * top bar's key button, and can always be dismissed. On load it quietly checks a key saved earlier, so the top bar's
 * key glyph can say whether one is ready.
 */
export function KeyGate({ onVerified, onFailed }: { onVerified: (verified: boolean) => void; onFailed: () => void }) {
  const { open, reason, accepted, dismiss } = useKeyAccess();
  const [key, setKey] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const storedKey = localStorage.getItem("anysics.key");
    (async () => {
      // An older backend has no status route; Analyze then asks for a key when it needs one.
      const serverKey = await keyStatus().then((status) => status?.serverKey === true, () => false);
      if (!storedKey) {
        if (serverKey && active) onVerified(true);
        return;
      }
      try {
        await checkKey(storedKey);
        if (active) onVerified(true);
      } catch (cause) {
        if (!active) return;
        if (serverKey && cause instanceof ApiError && cause.status === 401) {
          // A stored key Anthropic now refuses would override the server's key on every request, so drop it.
          localStorage.removeItem("anysics.key");
          onVerified(true);
          return;
        }
        onFailed();
      }
    })();
    return () => { active = false; };
  }, []);

  // Each opening starts clean, with the reason it opened (a refused key) in the status line.
  useEffect(() => {
    if (!open) return;
    setKey("");
    setChecking(false);
    setError(reason);
  }, [open, reason]);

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
      setKey("");
      accepted();
    } catch (cause) {
      setError(friendlyError(cause));
      onFailed();
    } finally {
      setChecking(false);
    }
  }

  return <Dialog open={open} onOpenChange={(next) => { if (!next) dismiss(); }}>
    <DialogContent className="animate-ui-state w-[min(520px,calc(100%-32px))] max-w-none rounded-key border-hairline bg-panel p-10 shadow-[0_18px_50px_color-mix(in_srgb,var(--ink)_14%,transparent)]" overlayClassName="animate-ui-state bg-ink/25 backdrop-blur-[5px]">
      <DialogTitle className="sr-only">Anthropic API key</DialogTitle>
      <DialogClose aria-label="Close" className="absolute top-3 right-3 inline-flex h-11 w-11 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-ink/5 hover:text-ink"><X size={18} /></DialogClose>
      <form onSubmit={submit} className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center text-accent"><Key size={24} weight="regular" aria-hidden="true" /></div>
          {checking ? <Skeleton className="h-11 flex-1 rounded-[8px]" /> : <input autoFocus type="password" aria-label="Anthropic API key" placeholder="sk-ant-…" value={key} onChange={(event) => setKey(event.target.value)} className="h-11 min-w-0 flex-1 rounded-[8px] border border-hairline bg-paper px-3 font-mono text-[14px] text-ink placeholder:text-muted focus-visible:border-accent" />}
          {checking ? <Skeleton className="h-11 w-11 rounded-[8px]" /> : <Button type="submit" size="icon" disabled={!key} aria-label="Continue"><ArrowRight size={20} /></Button>}
        </div>
        <DialogDescription className="pl-14 font-sans text-[14px] leading-snug text-ink">
          Describe, Sketch and Analyze ask Claude to read and solve your diagram, so they need an Anthropic API key. Building by hand and Exercise work without one.
        </DialogDescription>
        <a href={CONSOLE_KEYS_URL} target="_blank" rel="noreferrer" className="ml-14 inline-flex w-fit items-center gap-1 rounded-[4px] font-sans text-[14px] text-accent underline-offset-2 hover:underline focus-visible:underline">
          Get a key in Anthropic Console<ArrowSquareOut size={14} aria-hidden="true" />
        </a>
        <div role="status" className={`flex min-h-[20px] items-center gap-1 pl-14 font-sans text-[14px] ${error ? "text-signal" : "text-muted"}`}>{error || <><LockSimple size={14} aria-hidden="true" />The AI uses your key, and it stays in this browser.</>}</div>
      </form>
    </DialogContent>
  </Dialog>;
}
