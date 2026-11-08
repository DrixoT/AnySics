import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Arrow, Circle, Group, Line, Rect, Text } from "react-konva";
import Konva from "konva";
import { useSceneStore } from "../scene/store";
import type { Mode } from "../scene/store";
import type { Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import { bodyPose, forceEdgePoint, nearestSurface, pointOnSurface, pulleyRadius, ropePath, surfaceEnd } from "../scene/geometry";
import { SurfaceElement } from "./elements/Surface";
import { BlockElement } from "./elements/Block";
import { PulleyElement } from "./elements/Pulley";
import { RopeElement } from "./elements/Rope";
import { AppliedForceElement } from "./elements/AppliedForce";
import type { StageTransform } from "./camera";
import type { BuildState } from "./useBuildState";

function ScaleInGroup({ x, y, active, children }: { x: number; y: number; active: boolean; children: React.ReactNode }) {
  const ref = useRef<Konva.Group>(null);
  useEffect(() => {
    if (!active || !ref.current) return;
    const node = ref.current;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { node.scale({ x: 1, y: 1 }); return; }
    node.scale({ x: .92, y: .92 });
    const tween = new Konva.Tween({ node, scaleX: 1, scaleY: 1, duration: .14, easing: Konva.Easings.EaseOut });
    tween.play();
    return () => tween.destroy();
  }, [active]);
  return <Group ref={ref} x={x} y={y} offsetX={x} offsetY={y}>{children}</Group>;
}

/**
 * The scene's Konva elements and their build interactions, in draw order.
 * `motionScene` is the scene bodies and ropes are drawn from (analyze's moving copy);
 * `analyzeLayer` draws above the ropes, `exerciseLayer` just under the g label.
 */
export function BuildLayer({ build, scene, motionScene, mode, tokens, transform, size, analyzeLayer, exerciseLayer }: {
  build: BuildState; scene: Scene; motionScene: Scene; mode: Mode; tokens: ThemeTokens; transform: StageTransform; size: { width: number; height: number };
  analyzeLayer?: ReactNode; exerciseLayer?: ReactNode;
}) {
  const { tool, selectionId, issue, enteringId, hoverId, setHoverId, preview, ropePicks, forceStart, setForceStart } = build;
  const gravityAt = transform.screenToWorld(16, size.height - 52);
  return <>
    {scene.surfaces.map((surface) => {
      const center = pointOnSurface(surface, .5);
      return <ScaleInGroup key={surface.id} x={center.x} y={center.y} active={enteringId === surface.id}><SurfaceElement surface={surface} tokens={tokens} selected={selectionId === surface.id} invalid={issue?.elementId === surface.id} draggable={mode === "build" && !tool} onSelect={() => useSceneStore.getState().select(surface.id)} onDragEnd={(x, y) => useSceneStore.getState().update(surface.id, { x, y })} /></ScaleInGroup>;
    })}
    {scene.pulleys.map((pulley) => <ScaleInGroup key={pulley.id} x={pulley.x} y={pulley.y} active={enteringId === pulley.id}><PulleyElement pulley={pulley} scene={scene} tokens={tokens} selected={selectionId === pulley.id} draggable={mode === "build" && !tool} onHover={(hovered) => setHoverId(hovered ? pulley.id : null)} onSelect={() => build.clickPulley(pulley)} onMove={(x, y) => useSceneStore.getState().update(pulley.id, { x, y })} /></ScaleInGroup>)}
    {motionScene.bodies.map((body) => {
      const pose = bodyPose(motionScene, body);
      return <ScaleInGroup key={body.id} x={pose.x} y={pose.y} active={enteringId === body.id}><BlockElement body={body} scene={motionScene} tokens={tokens} selected={selectionId === body.id} invalid={issue?.elementId === body.id} draggable={mode === "build" && !tool} onSelect={() => build.clickBody(body)} onDown={() => { if (mode === "build" && tool === "applied") setForceStart({ bodyId: body.id, ...bodyPose(scene, body) }); }} onMove={(x, y) => {
        const snap = nearestSurface(scene, { x, y }), surface = snap && snap.distance < 60 ? snap : null;
        useSceneStore.getState().update(body.id, body.surfaceId || surface ? { surfaceId: surface?.surfaceId ?? body.surfaceId, s: surface?.s ?? body.s } : { x, y });
      }} /></ScaleInGroup>;
    })}
    {mode === "build" && scene.appliedForces.map((force) => {
      const body = scene.bodies.find((item) => item.id === force.bodyId), pose = body ? bodyPose(scene, body) : { x: 0, y: 0 };
      return <ScaleInGroup key={force.id} x={pose.x} y={pose.y} active={enteringId === force.id}><AppliedForceElement force={force} scene={scene} tokens={tokens} selected={selectionId === force.id} draggable={mode === "build"} onSelect={() => useSceneStore.getState().select(force.id)} onMove={(angleDeg, magnitude) => useSceneStore.getState().update(force.id, { angleDeg, magnitude })} /></ScaleInGroup>;
    })}
    {motionScene.ropes.map((rope) => {
      const path = ropePath(motionScene, rope), xs = path.filter((_, i) => i % 2 === 0), ys = path.filter((_, i) => i % 2 === 1);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
      return <ScaleInGroup key={`rope-top-${rope.id}`} x={x} y={y} active={false}><RopeElement rope={rope} scene={motionScene} tokens={tokens} selected={selectionId === rope.id} invalid={mode === "build" && issue?.elementId === rope.id} onHover={(hovered) => setHoverId(hovered ? rope.id : null)} onSelect={() => useSceneStore.getState().select(rope.id)} /></ScaleInGroup>;
    })}
    {analyzeLayer}
    {scene.surfaces.map((surface) => {
      const end = surfaceEnd(surface), covered = scene.pulleys.some((pulley) => Math.hypot(pulley.x - end.x, pulley.y - end.y) < pulleyRadius(scene, pulley) + 8), active = selectionId === surface.id || hoverId === surface.id;
      return <Circle key={`${surface.id}-handle`} x={end.x} y={end.y} radius={12} fill={tokens.accent} opacity={active && !covered ? .8 : 0} listening={!covered} hitStrokeWidth={32} draggable={mode === "build" && !tool && !covered} onMouseEnter={() => setHoverId(surface.id)} onMouseLeave={() => setHoverId(null)} onClick={() => useSceneStore.getState().select(surface.id)} onTap={() => useSceneStore.getState().select(surface.id)} onDragMove={(event) => {
        const p = event.target.position(), dx = p.x - surface.x, dy = surface.y - p.y;
        const angle = Math.min(75, Math.max(0, Math.round(Math.atan2(dy, dx) * 180 / Math.PI)));
        useSceneStore.getState().update(surface.id, { angleDeg: angle, length: Math.max(100, Math.hypot(dx, dy)) });
      }} onDragEnd={() => {}} />;
    })}
    {preview && tool === "block" && <Rect x={preview.x - 28} y={preview.y - 28} width={56} height={56} cornerRadius={4} stroke={tokens.accent} strokeWidth={2} dash={[5, 4]} listening={false} />}
    {preview && tool === "surface" && <Line points={[preview.x, preview.y, preview.x + 420, preview.y]} stroke={tokens.accent} strokeWidth={3} dash={[5, 4]} listening={false} />}
    {preview && tool === "pulley" && <Circle x={preview.x} y={preview.y} radius={20} stroke={tokens.accent} strokeWidth={2} dash={[5, 4]} listening={false} />}
    {preview && tool === "applied" && <Arrow points={[preview.x, preview.y, preview.x + 60, preview.y]} stroke={tokens["force-applied"]} fill={tokens["force-applied"]} strokeWidth={2} dash={[5, 4]} listening={false} />}
    {tool === "rope" && ropePicks.length > 0 && <Line points={[...ropeDraftStart(scene, ropePicks), ...(preview ? [preview.x, preview.y] : [])]} stroke={tokens.accent} strokeWidth={2} dash={[5, 4]} listening={false} />}
    {forceStart && preview && (() => {
      const angle = -Math.atan2(preview.y - forceStart.y, preview.x - forceStart.x) * 180 / Math.PI, start = forceEdgePoint(forceStart, angle, forceStart.rotationDeg);
      return <Line points={[start.x, start.y, preview.x, preview.y]} stroke={tokens["force-applied"]} strokeWidth={3} pointerAtBeginning={false} pointerAtEnding listening={false} />;
    })()}
    {exerciseLayer}
    <Rect x={gravityAt.x} y={gravityAt.y} width={184 / transform.scale} height={44 / transform.scale} fill="transparent" onClick={() => useSceneStore.getState().select("__gravity")} onTap={() => useSceneStore.getState().select("__gravity")} />
    <Text x={gravityAt.x + 12 / transform.scale} y={gravityAt.y + 16 / transform.scale} text={`g ${scene.g.toFixed(1)} m/s²`} fontFamily="Geist Mono Variable" fontSize={13 / transform.scale} fill={tokens.muted} listening={false} />
  </>;
}

/** Where the dashed rope draft starts: the first picked body, then the picked pulley. */
function ropeDraftStart(scene: Scene, ropePicks: BuildState["ropePicks"]) {
  if (ropePicks.length === 1) {
    const body = scene.bodies.find(({ id }) => id === ropePicks[0].id);
    const p = body ? bodyPose(scene, body) : { x: 0, y: 0 };
    return [p.x, p.y];
  }
  const pulley = scene.pulleys.find(({ id }) => id === ropePicks[1]?.id);
  return pulley ? [pulley.x, pulley.y] : [];
}
