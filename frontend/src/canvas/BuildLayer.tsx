import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Arrow, Circle, Group, Line, Rect, Text } from "react-konva";
import Konva from "konva";
import { useSceneStore } from "../scene/store";
import type { Mode } from "../scene/store";
import type { Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import { BODY_SIZE, bodyPose, cliffDepth, forceEdgePoint, isRound, snapTarget, stackTarget, pointOnSurface, pulleyRadius, ropePath, springGeometry, surfaceEnd, tetherGeometry, touchSnap } from "../scene/geometry";
import { PiecesElement } from "./elements/Pieces";
import { SurfaceElement } from "./elements/Surface";
import { BlockElement } from "./elements/Block";
import { PulleyElement } from "./elements/Pulley";
import { RopeElement } from "./elements/Rope";
import { AppliedForceElement } from "./elements/AppliedForce";
import { SpringElement } from "./elements/Spring";
import { TetherElement } from "./elements/Tether";
import type { StageTransform } from "./camera";
import { beginGesture, endGesture, useHistory } from "../scene/history";
import { canPush as canPushIn, canSpring, createPlacement, createSpring } from "./placement";
import { validRopePick } from "./ropeBuilder";
import { createTether } from "./tether";
import { easeOutExpo } from "../analyze/animate";
import type { BuildState } from "./useBuildState";

function ScaleInGroup({ x, y, active, cursor = "default", idleCursor = "default", onHover, children }: { x: number; y: number; active: boolean; cursor?: string; idleCursor?: string; onHover?: (hovered: boolean) => void; children: React.ReactNode }) {
  const ref = useRef<Konva.Group>(null);
  useEffect(() => {
    if (!active || !ref.current) return;
    const node = ref.current;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { node.scale({ x: 1, y: 1 }); return; }
    node.scale({ x: .92, y: .92 });
    const tween = new Konva.Tween({ node, scaleX: 1, scaleY: 1, duration: .14, easing: (time: number, begin: number, change: number, duration: number) => begin + change * easeOutExpo(time / duration) });
    tween.play();
    return () => { tween.destroy(); node.scale({ x: 1, y: 1 }); };
  }, [active]);
  return <Group ref={ref} x={x} y={y} offsetX={x} offsetY={y} onMouseEnter={(event) => { onHover?.(true); if (!useHistory.getState().gesture) event.target.getStage()!.container().style.cursor = cursor; }} onMouseLeave={(event) => { onHover?.(false); if (!useHistory.getState().gesture) event.target.getStage()!.container().style.cursor = idleCursor; }}>{children}</Group>;
}

/** Grows its children 12% and back once whenever `pulse` turns on (static under reduced motion). */
function PulseGroup({ x, y, pulse, children }: { x: number; y: number; pulse: boolean; children: React.ReactNode }) {
  const ref = useRef<Konva.Group>(null);
  useEffect(() => {
    const node = ref.current;
    if (!pulse || !node || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const tween = new Konva.Tween({ node, scaleX: 1.12, scaleY: 1.12, duration: .18, easing: (time: number, begin: number, change: number, duration: number) => begin + change * easeOutExpo(time / duration), onFinish: () => tween.reverse() });
    tween.play();
    return () => { tween.destroy(); node.scale({ x: 1, y: 1 }); };
  }, [pulse]);
  return <Group ref={ref} x={x} y={y} offsetX={x} offsetY={y} listening={false}>{children}</Group>;
}

/**
 * The scene's Konva elements and their build interactions, in draw order.
 * `motionScene` is the scene bodies and ropes are drawn from (analyze's moving copy);
 * `analyzeLayer` draws above the ropes, `exerciseLayer` just under the g label.
 * `analyzePush` shows the scene's push F in analyze before the AI arrows ("pulse" draws attention to it once).
 */
export function BuildLayer({ build, scene, motionScene, mode, tokens, transform, size, analyzeLayer, exerciseLayer, analyzePush = false, springReadout = true }: {
  build: BuildState; scene: Scene; motionScene: Scene; mode: Mode; tokens: ThemeTokens; transform: StageTransform; size: { width: number; height: number };
  analyzeLayer?: ReactNode; exerciseLayer?: ReactNode; analyzePush?: false | "show" | "pulse"; springReadout?: boolean;
}) {
  const { tool, selectionId, enteringId, hoverId, setHoverId, preview, ropePicks, forceStart, setForceStart } = build;
  const gravityAt = transform.screenToWorld(24, size.height - 37);
  // A blocked tool's line names an existing element (the rope, the push): that element stays lit, never Signal.
  const issue = build.issue === build.blocked ? null : build.issue, lit = build.blocked?.elementId;
  const picking = mode === "build" && (tool === "rope" || tool === "applied" || tool === "spring");
  const cursor = mode !== "build" ? "pointer" : tool === "rope" || tool === "applied" || tool === "spring" ? "pointer" : tool ? "crosshair" : "grab";
  const canPush = (body: Scene["bodies"][number]) => canPushIn(scene, body);
  const draggedBody = scene.bodies.find((body) => body.id === build.draggedBodyId);
  const held = draggedBody && (scene.ropes.some((rope) => rope.fromBodyId === draggedBody.id || rope.toBodyId === draggedBody.id) || [...scene.springs, ...scene.tethers].some((item) => item.bodyId === draggedBody.id));
  const dragStack = draggedBody && !draggedBody.surfaceId && !held ? stackTarget(scene, bodyPose(scene, draggedBody), draggedBody.id) : null;
  const dragSnap = draggedBody && !draggedBody.surfaceId && !dragStack ? snapTarget(scene, bodyPose(scene, draggedBody)) : null;
  const placement = preview && mode === "build" ? createPlacement(scene, tool, preview) : null;
  const targetSurface = dragSnap?.surfaceId ?? (placement?.kind === "body" ? placement.element.surfaceId : null);
  return <>
    {/* A seesaw's plank turns in Analyze, so surfaces are drawn from the moving copy too. */}
    {motionScene.surfaces.map((surface) => {
      const center = pointOnSurface(surface, .5);
      return <ScaleInGroup cursor={cursor} idleCursor={tool ? "crosshair" : "default"} key={surface.id} x={center.x} y={center.y} active={enteringId === surface.id}><SurfaceElement surface={surface} cliff={cliffDepth(motionScene, surface)} tokens={tokens} selected={selectionId === surface.id} invalid={issue?.elementId === surface.id} highlighted={targetSurface === surface.id} opacity={picking ? .4 : 1} onHover={(hovered) => setHoverId(hovered ? surface.id : null)} draggable={mode === "build" && !tool} onSelect={() => { if (!tool) useSceneStore.getState().select(surface.id); }} onMove={(x, y) => useSceneStore.getState().update(surface.id, { x, y })} /></ScaleInGroup>;
    })}
    {scene.pulleys.map((pulley) => <ScaleInGroup cursor={cursor} idleCursor={tool ? "crosshair" : "default"} key={pulley.id} x={pulley.x} y={pulley.y} active={enteringId === pulley.id}><PulleyElement pulley={pulley} scene={scene} tokens={tokens} selected={selectionId === pulley.id} highlighted={picking && tool === "rope" && validRopePick(scene, ropePicks, { kind: "pulley", id: pulley.id })} opacity={!picking || tool === "rope" && validRopePick(scene, ropePicks, { kind: "pulley", id: pulley.id }) ? 1 : .4} draggable={mode === "build" && !tool} onHover={(hovered) => setHoverId(hovered ? pulley.id : null)} onSelect={() => build.clickPulley(pulley)} onMove={(x, y) => useSceneStore.getState().update(pulley.id, { x, y })} /></ScaleInGroup>)}
    {motionScene.springs.map((spring) => {
      const layout = springGeometry(motionScene, spring), x = layout ? (layout.post.x + layout.face.x) / 2 : 0, y = layout ? (layout.post.y + layout.face.y) / 2 : 0;
      return <ScaleInGroup cursor={cursor} idleCursor={tool ? "crosshair" : "default"} key={`spring-${spring.id}`} x={x} y={y} active={enteringId === spring.id}><SpringElement spring={spring} scene={motionScene} readout={springReadout} scale={transform.scale} tokens={tokens} selected={selectionId === spring.id || lit === spring.id} invalid={mode === "build" && issue?.elementId === spring.id} opacity={picking && lit !== spring.id ? .4 : 1} onHover={(hovered) => setHoverId(hovered ? spring.id : null)} onSelect={() => { if (!tool) useSceneStore.getState().select(spring.id); }} /></ScaleInGroup>;
    })}
    {motionScene.tethers.map((tether) => {
      const layout = tetherGeometry(motionScene, tether), x = layout ? (layout.post.x + layout.face.x) / 2 : 0, y = layout ? (layout.post.y + layout.face.y) / 2 : 0;
      return <ScaleInGroup cursor={tool ? cursor : "pointer"} idleCursor={tool ? "crosshair" : "default"} key={`tether-${tether.id}`} x={x} y={y} active={enteringId === tether.id}><TetherElement tether={tether} scene={motionScene} tokens={tokens} selected={selectionId === tether.id || mode === "build" && lit === tether.id} invalid={mode === "build" && issue?.elementId === tether.id} opacity={picking && lit !== tether.id ? .4 : 1} onHover={(hovered) => setHoverId(hovered ? tether.id : null)} onSelect={() => { if (!tool) useSceneStore.getState().select(tether.id); }} /></ScaleInGroup>;
    })}
    {(motionScene.pieces ?? []).map((pieces) => <PiecesElement key={pieces.id} pieces={pieces} scene={motionScene} tokens={tokens} selected={selectionId === pieces.id} invalid={mode === "build" && issue?.elementId === pieces.id} opacity={picking ? .4 : 1} onHover={(hovered) => setHoverId(hovered ? pieces.id : null)} onSelect={() => { if (!tool && mode === "build") useSceneStore.getState().select(pieces.id); }} />)}
    {motionScene.bodies.map((body) => {
      const pose = bodyPose(motionScene, body);
      const valid = tool === "rope" ? validRopePick(scene, ropePicks, { kind: "body", id: body.id }) : tool === "spring" ? canSpring(scene, body) : canPush(body);
      return <ScaleInGroup cursor={cursor} idleCursor={tool ? "crosshair" : "default"} key={body.id} x={pose.x} y={pose.y} active={enteringId === body.id} onHover={(hovered) => setHoverId(hovered ? body.id : null)}><BlockElement body={body} scene={motionScene} tokens={tokens} selected={selectionId === body.id} invalid={issue?.elementId === body.id} highlighted={picking && valid} opacity={!picking || valid ? 1 : .4} draggable={mode === "build" && !tool} onSelect={() => build.clickBody(body)} onDown={() => { if (mode === "build" && tool === "applied" && canPush(body)) setForceStart({ bodyId: body.id, ...bodyPose(scene, body) }); }} onDragStart={() => build.setDraggedBodyId(body.id)} onMove={(x, y) => build.moveBody(body, x, y)} onDragEnd={(x, y) => build.finishBodyDrag(body, x, y)} /></ScaleInGroup>;
    })}
    {mode === "analyze" && analyzePush && scene.appliedForces.map((force) => {
      const body = scene.bodies.find((item) => item.id === force.bodyId), pose = body ? bodyPose(scene, body) : { x: 0, y: 0 };
      return <PulseGroup key={force.id} x={pose.x} y={pose.y} pulse={analyzePush === "pulse"}><AppliedForceElement force={force} scene={scene} tokens={tokens} draggable={false} /></PulseGroup>;
    })}
    {mode === "build" && scene.appliedForces.map((force) => {
      const body = scene.bodies.find((item) => item.id === force.bodyId), pose = body ? bodyPose(scene, body) : { x: 0, y: 0 };
      return <ScaleInGroup cursor={cursor} idleCursor={tool ? "crosshair" : "default"} key={force.id} x={pose.x} y={pose.y} active={enteringId === force.id}><AppliedForceElement force={force} scene={scene} tokens={tokens} selected={selectionId === force.id || lit === force.id} opacity={picking && lit !== force.id ? .4 : 1} draggable={!tool} onSelect={() => useSceneStore.getState().select(force.id)} onMove={(angleDeg, magnitude) => useSceneStore.getState().update(force.id, { angleDeg, magnitude })} /></ScaleInGroup>;
    })}
    {motionScene.ropes.map((rope) => {
      const path = ropePath(motionScene, rope), xs = path.filter((_, i) => i % 2 === 0), ys = path.filter((_, i) => i % 2 === 1);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
      return <ScaleInGroup cursor={tool ? cursor : "pointer"} idleCursor={tool ? "crosshair" : "default"} key={`rope-top-${rope.id}`} x={x} y={y} active={false}><RopeElement rope={rope} scene={motionScene} tokens={tokens} selected={selectionId === rope.id || mode === "build" && lit === rope.id} invalid={mode === "build" && issue?.elementId === rope.id} opacity={picking && lit !== rope.id ? .4 : 1} onHover={(hovered) => setHoverId(hovered ? rope.id : null)} onSelect={() => useSceneStore.getState().select(rope.id)} /></ScaleInGroup>;
    })}
    {analyzeLayer}
    {scene.surfaces.map((surface) => {
      const end = surfaceEnd(surface), covered = scene.pulleys.some((pulley) => Math.hypot(pulley.x - end.x, pulley.y - end.y) < pulleyRadius(scene, pulley) + 8), active = selectionId === surface.id || hoverId === surface.id;
      return mode === "build" && !tool && <Circle key={`${surface.id}-handle`} x={end.x} y={end.y} radius={12} fill={tokens.accent} opacity={active && !covered ? .8 : 0} listening={!covered} hitStrokeWidth={44 / transform.scale} draggable={mode === "build" && !tool && !covered} onMouseEnter={(event) => { setHoverId(surface.id); event.target.getStage()!.container().style.cursor = "grab"; }} onMouseLeave={(event) => { setHoverId(null); if (!useHistory.getState().gesture) event.target.getStage()!.container().style.cursor = "default"; }} onClick={() => useSceneStore.getState().select(surface.id)} onTap={() => useSceneStore.getState().select(surface.id)} onDragStart={(event) => { beginGesture(); event.target.getStage()!.container().style.cursor = "grabbing"; }} onDragMove={(event) => {
        if (!useHistory.getState().gesture) return;
        const p = event.target.position(), dx = p.x - surface.x, dy = surface.y - p.y;
        // Near upright it stands up as a wall: dragged up from its foot, or down from its top.
        const raw = Math.atan2(dy, dx) * 180 / Math.PI, angle = Math.abs(Math.abs(raw) - 90) <= 7 ? Math.sign(raw) * 90 : Math.min(75, Math.max(-75, Math.round(raw)));
        useSceneStore.getState().update(surface.id, { angleDeg: angle, length: Math.max(100, Math.hypot(dx, dy)) });
        event.target.position(surfaceEnd(useSceneStore.getState().scene.surfaces.find((item) => item.id === surface.id)!));
      }} onDragEnd={(event) => { endGesture(); event.target.getStage()!.container().style.cursor = "grab"; }} />;
    })}
    {draggedBody && dragSnap && <BlockElement body={{ ...draggedBody, surfaceId: dragSnap.surfaceId, s: touchSnap(scene, dragSnap.surfaceId, dragSnap.s, draggedBody.id) }} scene={scene} tokens={tokens} preview />}
    {draggedBody && dragStack && <BlockElement body={{ ...draggedBody, surfaceId: null, onBodyId: dragStack.baseId, s: 0 }} scene={scene} tokens={tokens} preview />}
    {placement?.kind === "body" && <BlockElement body={placement.element} scene={scene} tokens={tokens} preview />}
    {placement?.kind === "surface" && <SurfaceElement surface={placement.element} tokens={tokens} preview />}
    {placement?.kind === "pulley" && <PulleyElement pulley={placement.element} scene={scene} tokens={tokens} preview />}
    {preview && mode === "build" && build.blocked && tool === "block" && <BlockElement body={{ id: "ghost", label: "A", mass: 2, surfaceId: null, s: 0, ...preview }} scene={scene} tokens={tokens} preview invalid />}
    {preview && mode === "build" && build.blocked && tool === "pulley" && <PulleyElement pulley={{ id: "ghost", ...preview }} scene={scene} tokens={tokens} preview invalid />}
    {preview && tool === "applied" && <Arrow points={[preview.x, preview.y, preview.x + 60, preview.y]} stroke={build.blocked ? tokens.signal : tokens["force-applied"]} fill={build.blocked ? tokens.signal : tokens["force-applied"]} strokeWidth={2} dash={[5, 4]} listening={false} />}
    {tool === "spring" && (() => { const body = scene.bodies.find((item) => item.id === hoverId && canSpring(scene, item)), spring = body && createSpring(scene, body); return spring && <SpringElement spring={spring} scene={scene} tokens={tokens} preview readout={false} dimension={false} />; })()}
    {tool === "rope" && ropePicks.length > 0 && <Line points={[...ropeDraftStart(scene, ropePicks), ...(preview ? [preview.x, preview.y] : [])]} stroke={tokens.accent} strokeWidth={2} dash={[5, 4]} listening={false} />}
    {/* Back over the picked block: the rope to a post that a second click ties. */}
    {tool === "rope" && ropePicks.length === 1 && hoverId === ropePicks[0].id && (() => { const body = scene.bodies.find(({ id }) => id === hoverId), tether = body && createTether(scene, body); return tether && <TetherElement tether={tether} scene={scene} tokens={tokens} preview />; })()}
    {forceStart && preview && (() => {
      const angle = -Math.atan2(preview.y - forceStart.y, preview.x - forceStart.x) * 180 / Math.PI, pushed = scene.bodies.find(({ id }) => id === forceStart.bodyId), start = forceEdgePoint(forceStart, angle, forceStart.rotationDeg, BODY_SIZE, !!pushed && isRound(pushed));
      return <Line points={[start.x, start.y, preview.x, preview.y]} stroke={tokens["force-applied"]} strokeWidth={3} pointerAtBeginning={false} pointerAtEnding listening={false} />;
    })()}
    {exerciseLayer}
    <Rect x={gravityAt.x - 12 / transform.scale} y={gravityAt.y - 16 / transform.scale} width={184 / transform.scale} height={44 / transform.scale} fill="transparent" onClick={() => useSceneStore.getState().select("__gravity")} onTap={() => useSceneStore.getState().select("__gravity")} />
    <Text x={gravityAt.x} y={gravityAt.y} text={`g ${scene.g.toFixed(1)} m/s²`} fontFamily="Geist Mono Variable" fontSize={13 / transform.scale} fill={tokens.muted} listening={false} />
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
