import { Cube, Key, Moon, PencilLine, Play, Question, Sun } from "@phosphor-icons/react";
import { Button } from "../components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { useTheme } from "../theme";
import { useSceneStore, type Mode } from "../scene/store";
import { PresetGrid } from "./PresetGrid";
import { logEvent } from "../events";
import { useGuide } from "./guide";

function Tip({ children, label }: { children: React.ReactElement; label: string }) {
  return <Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>;
}

export function TopBar({ onKeyClick, keyVerified, keyFailed }: { onKeyClick: () => void; keyVerified: boolean; keyFailed: boolean }) {
  const { theme, toggle } = useTheme();
  const mode = useSceneStore((state) => state.mode);
  const setMode = useSceneStore((state) => state.setMode);
  return <header className="relative z-10 flex h-14 shrink-0 items-center justify-between border-b border-hairline bg-panel px-4">
    <div className="font-display text-[22px] font-bold tracking-[-0.03em] text-ink">AnySics</div>
    <ToggleGroup type="single" value={mode} onValueChange={(value: string) => value && setMode(value as Mode)} aria-label="Mode" className="mode-switch absolute left-1/2 -translate-x-1/2 gap-0 rounded-[8px] border border-hairline bg-paper p-1">
      <span aria-hidden="true" className="mode-indicator" style={{ transform: `translateX(${mode === "build" ? 0 : mode === "exercise" ? 100 : 200}%)` }} />
      <Tooltip><TooltipTrigger asChild><span className="inline-flex"><ToggleGroupItem value="build" aria-label="Build"><Cube size={20} weight="regular" /><span aria-hidden="true" className="mode-label">Build</span></ToggleGroupItem></span></TooltipTrigger><TooltipContent>Build the situation</TooltipContent></Tooltip>
      <Tooltip><TooltipTrigger asChild><span className="inline-flex"><ToggleGroupItem value="exercise" aria-label="Exercise"><PencilLine size={20} weight="regular" /><span aria-hidden="true" className="mode-label">Exercise</span></ToggleGroupItem></span></TooltipTrigger><TooltipContent>Draw the forces yourself, then check them</TooltipContent></Tooltip>
      <Tooltip><TooltipTrigger asChild><span className="inline-flex"><ToggleGroupItem value="analyze" aria-label="Analyze"><Play size={20} weight="regular" /><span aria-hidden="true" className="mode-label">Analyze</span></ToggleGroupItem></span></TooltipTrigger><TooltipContent>Let the AI solve it and play the motion</TooltipContent></Tooltip>
    </ToggleGroup>
    <div className="ml-auto flex items-center gap-1">
      <PresetGrid onLoad={(scene, index) => useSceneStore.getState().loadScene(scene, index)} />
      <Tip label="Theme"><Button variant="ghost" size="icon" aria-label="Theme" onClick={() => { const next = theme === "dark" ? "light" : "dark"; toggle(); logEvent("theme", { theme: next }); }}>{theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}</Button></Tip>
      <Tip label="Key"><Button variant="ghost" size="icon" aria-label="Key" className={keyFailed ? "text-signal" : keyVerified ? "text-accent" : "text-muted"} onClick={onKeyClick}><Key size={20} weight="regular" /></Button></Tip>
      <Tip label="Guide"><Button variant="ghost" size="icon" aria-label="Help" onClick={() => { useGuide.getState().start(); logEvent("guide", { from: "help" }); }}><Question size={20} weight="regular" /></Button></Tip>
    </div>
  </header>;
}
