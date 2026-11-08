import { useSceneStore } from "../scene/store";
import type { Mode } from "../scene/store";
import type { Scene } from "../scene/types";
import type { StudentForce } from "../analyze/api";
import { pulleyRadius, ropePath } from "../scene/geometry";
import { forceNames } from "../glyphs/forces";
import { Feedback } from "./Feedback";
import { Scrubber } from "./Scrubber";
import type { StageTransform } from "./camera";
import type { BuildState } from "./useBuildState";

const idealizationChip = "pointer-events-auto absolute z-20 rounded-[6px] border border-hairline bg-panel px-1.5 font-mono text-[12px] tabular-nums text-muted";

/** The g scrubber, the selected element's scrubber chips and the pulley/rope idealization chips. */
export function BuildScrubbers({ build, scene, mode, transform, size }: { build: BuildState; scene: Scene; mode: Mode; transform: StageTransform; size: { width: number; height: number } }) {
  const { selectionId, hoverId, editorFor, setEditorFor, chips, screenSelected } = build;
  return <>
    {selectionId === "__gravity" && mode === "build" && <Scrubber kind="g" value={scene.g} editable={mode === "build"} open={editorFor === "__gravity"} onCommit={() => setEditorFor(null)} style={{ left: 18, bottom: 52 }} />}
    {mode === "build" && chips.map((chip, index) => <Scrubber key={chip.kind} kind={chip.kind} id={chip.id ?? undefined} value={chip.value} editable={mode === "build"} open={editorFor === selectionId && index === 0} onCommit={() => setEditorFor(null)} style={{ left: Math.min(Math.max(8, screenSelected.x + 38), Math.max(8, size.width - 128)), top: screenSelected.y - 22 + index * 48 }} />)}
    {scene.pulleys.filter((item) => item.id === selectionId || item.id === hoverId).map((pulley) => {
      const point = transform.worldToScreen(pulley.x + pulleyRadius(scene, pulley) + 5, pulley.y - pulleyRadius(scene, pulley));
      return <span key={`ideal-${pulley.id}`} title="Frictionless" aria-label="Frictionless" className={idealizationChip} style={{ left: point.x, top: point.y }}>μ 0</span>;
    })}
    {scene.ropes.filter((item) => item.id === selectionId || item.id === hoverId).map((rope) => {
      const path = ropePath(scene, rope), index = Math.max(0, Math.floor(path.length / 4)), point = transform.worldToScreen(path[index] ?? 0, path[index + 1] ?? 0);
      return <span key={`ideal-${rope.id}`} title="Massless" aria-label="Massless" className={idealizationChip} style={{ left: point.x, top: point.y }}>m 0 kg</span>;
    })}
  </>;
}

/** The build validation line, anchored to the offending element. */
export function BuildFeedback({ build, mode }: { build: BuildState; mode: Mode }) {
  return <Feedback issue={mode === "build" ? build.issue : null} style={{ left: build.screenAnchor.x + 24, top: build.screenAnchor.y - 56 }} />;
}

/** Screen-reader buttons for every canvas element; in exercise a block opens its force ring and each drawn force is listed too. */
export function CanvasElementButtons({ scene, mode, studentForces, openRing }: { scene: Scene; mode: Mode; studentForces: StudentForce[]; openRing: (bodyId: string) => void }) {
  const items = [
    ...scene.bodies.map((item) => ({ id: item.id, label: `Block ${item.label}` })),
    ...scene.surfaces.map((item) => ({ id: item.id, label: "Surface" })),
    ...scene.pulleys.map((item) => ({ id: item.id, label: "Pulley" })),
    ...scene.ropes.map((item) => ({ id: item.id, label: "Rope" })),
    ...scene.appliedForces.map((item) => ({ id: item.id, label: "Applied force" })),
    { id: "__gravity", label: "Gravity" },
  ];
  return <div className="sr-only">
    {items.map((item) => <button key={item.id} data-body-id={scene.bodies.some(({ id }) => id === item.id) ? item.id : undefined} className="canvas-element-button" aria-label={item.label} onFocus={() => useSceneStore.getState().select(item.id)} onClick={() => { if (mode === "exercise" && scene.bodies.some((body) => body.id === item.id)) openRing(item.id); else useSceneStore.getState().select(item.id); }} />)}
    {mode === "exercise" && studentForces.map((force) => <button key={force.id} className="canvas-element-button" aria-label={forceNames[force.type]} onFocus={() => useSceneStore.getState().selectStudentForce(force.id)} onClick={() => useSceneStore.getState().selectStudentForce(force.id)} />)}
  </div>;
}
