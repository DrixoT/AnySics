import { useEffect, useState } from "react";
import { TooltipProvider } from "../components/ui/tooltip";
import { GlyphRail } from "./GlyphRail";
import { KeyGate } from "./KeyGate";
import { SmallScreenNotice } from "./SmallScreenNotice";
import { TopBar } from "./TopBar";
import { Stage } from "../canvas/Stage";
import { useSceneStore } from "../scene/store";

function useDesktop() {
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 640px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 640px)");
    const update = () => setDesktop(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return desktop;
}

export default function App() {
  const desktop = useDesktop();
  const railCollapsed = useSceneStore((state) => state.mode !== "build");
  const [verified, setVerified] = useState(false);
  const [keyFailed, setKeyFailed] = useState(false);
  const [reopenToken, setReopenToken] = useState(0);

  return <TooltipProvider delayDuration={300}>
    {!desktop ? <SmallScreenNotice /> : <>
      <main inert={!verified} aria-hidden={!verified} className={`flex h-full min-h-0 flex-col overflow-hidden bg-paper ${!verified ? "pointer-events-none" : ""}`}>
        <TopBar onKeyClick={() => setReopenToken((value) => value + 1)} keyVerified={verified} keyFailed={keyFailed} />
        <div className="flex min-h-0 flex-1">
          <div className="shell-rail" data-collapsed={railCollapsed} inert={railCollapsed} aria-hidden={railCollapsed}><GlyphRail /></div>
          <section className="relative min-w-0 flex-1 overflow-hidden bg-paper" style={{ backgroundImage: "radial-gradient(var(--grid-dot) 1px, transparent 1px)", backgroundSize: "24px 24px" }} aria-label="Canvas">
            <div id="stage-host" className="absolute inset-0"><Stage /></div>
            <div className="pointer-events-none absolute bottom-6 left-1/2 h-14 w-14 -translate-x-1/2" />
          </section>
        </div>
      </main>
      <KeyGate authorized={verified} onVerified={(ok) => { setVerified(ok); if (ok) setKeyFailed(false); }} onFailed={() => setKeyFailed(true)} reopenToken={reopenToken} />
    </>}
  </TooltipProvider>;
}
