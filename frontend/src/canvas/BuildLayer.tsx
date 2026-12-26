import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Arrow, Circle, Group, Line, Rect, Text } from "react-konva";
import Konva from "konva";
import { useSceneStore } from "../scene/store";
import type { Mode } from "../scene/store";
import type { Pieces, Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import { BODY_SIZE, bodyPose, cliffDepth, forceEdgePoint, isCar, isPendulum, isRound, isSeesaw, joinSurface, snapTarget, slopeUnit, stackTarget, pointOnSurface, pulleyRadius, ropePath, springGeometry, surfaceEnd, tetherGeometry, tiltSeesaw, touchSnap } from "../scene/geometry";
import { isMoving, piecesSpan } from "../scene/validate";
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
import { NEW_PIECES, canPush as canPushIn, canSpring, createPlacement, createSpring, piecesSpot, placePendulum } from "./placement";
import { validRopePick } from "./ropeBuilder";
import { createTether } from "./tether";
import { easeOutExpo } from "../analyze/animate";
import type { BuildState } from "./useBuildState";
import { MEDIUM_NAMES, inFluid, mediumOf } from "../scene/fluids";
import { densityText, useMediumPicker } from "../app/MediumPicker";
import { frameOf } from "../exercise/frame";
import { atCentre } from "../exercise/points";

/** How close (screen px) a dragged surface's start comes to another's end, or its end to another's start, to join it. */
const JOIN_REACH = 16;

function ScaleInGroup({ x, y, active, name, cursor = "default", idleCursor = "default", onHover, children }: { x: number; y: number; active: boolean; name?: string; cursor?: string; idleCursor?: string; onHover?: (hovered: boolean) => void; children: React.ReactNode }) {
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
  return <Group ref={ref} name={name} x={x} y={y} offsetX={x} offsetY={y} onMouseEnter={(event) => { onHover?.(true); if (!useHistory.getState().gesture) event.target.getStage()!.container().style.cursor = cursor; }} onMouseLeave={(event) => { onHover?.(false); if (!useHistory.getState().gesture) event.target.getStage()!.container().style.cursor = idleCursor; }}>{children}</Group>;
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
  const gravityAt = transform.screenToWorld(24, size.height - 37), gravityText = `g ${scene.g.toFixed(1)} m/s²`;
  // In a fluid its name and density follow g on the same line.
  const fluid = inFluid(scene), medium = mediumOf(scene), fluidText = `${MEDIUM_NAMES[medium]} ρ ${densityText(medium)} kg/m³`;
  const fluidAt = transform.screenToWorld(24 + gravityText.length * 8 + 24, size.height - 37), openPicker = () => useMediumPicker.setState({ open: true });
  // A blocked tool's line names an existing element (the rope, the push): that element stays lit, never Signal.
  const issue = build.issue === build.blocked ? null : build.issue, lit = build.blocked?.elementId;
  const picking = mode === "build" && (tool === "rope" || tool === "applied" || tool === "spring");
  const cursor = mode !== "build" ? "pointer" : tool === "rope" || tool === "applied" || tool === "spring" ? "pointer" : tool ? "crosshair" : "grab";
  // In Exercise's Axes step the axes' origin may sit at a body's centre: that body's mass label moves up off its ⊙.
  const axesStep = useSceneStore((state) => state.exerciseStep) === "axes", studentFrame = useSceneStore((state) => state.studentFrame);
  const origin = mode === "exercise" && axesStep ? frameOf(scene, studentFrame)?.origin : undefined, centred = origin && atCentre(origin.at) ? origin.bodyId : null;
  const canPush = (body: Scene["bodies"][number]) => canPushIn(scene, body);
  const draggedBody = scene.bodies.find((body) => body.id === build.draggedBodyId);
  const held = draggedBody && (scene.ropes.some((rope) => rope.fromBodyId === draggedBody.id || rope.toBodyId === draggedBody.id) || [...scene.springs, ...scene.tethers].some((item) => item.bodyId === draggedBody.id));
  const dragStack = draggedBody && !draggedBody.surfaceId && !held ? stackTarget(scene, bodyPose(scene, draggedBody), draggedBody.id) : null;
  const dragSnap = draggedBody && !draggedBody.surfaceId && !dragStack ? snapTarget(scene, bodyPose(scene, draggedBody)) : null;
  const placement = preview && mode === "build" ? createPlacement(scene, tool, preview) : null;
  const targetSurface = dragSnap?.surfaceId ?? (placement?.kind === "body" || placement?.kind === "pieces" ? placement.element.surfaceId : null);
  return <>
    {/* A seesaw's plank turns in Analyze, so surfaces are drawn from the moving copy too. */}
    {motionScene.surfaces.map((surface) => {
      const center = pointOnSurface(surface, .5);
      return <ScaleInGroup cursor={cursor} idleCursor={tool ? "crosshair" : "default"} key={surface.id} x={center.x} y={center.y} active={enteringId === surface.id}><SurfaceElement surface={surface} cliff={cliffDepth(motionScene, surface)} tokens={tokens} selected={selectionId === surface.id} invalid={issue?.elementId === surface.id} highlighted={targetSurface === surface.id} opacity={picking ? .4 : 1} onHover={(hovered) => setHoverId(hovered ? surface.id : null)} draggable={mode === "build" && !tool} dragBound={(point) => joinSurface(useSceneStore.getState().scene, surface, point, JOIN_REACH / transform.scale)} onSelect={() => { if (!tool) useSceneStore.getState().select(surface.id); }} onMove={(x, y) => useSceneStore.getState().update(surface.id, { x, y })} /></ScaleInGroup>;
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
    {(motionScene.pieces ?? []).map((pieces) => {
      const holder = motionScene.surfaces.find(({ id }) => id === pieces.surfaceId), middle = holder ? pointOnSurface(holder, pieces.s) : { x: 0, y: 0 };
      return <ScaleInGroup cursor={mode === "build" && !tool ? "grab" : cursor} idleCursor={tool ? "crosshair" : "default"} key={pieces.id} x={middle.x} y={middle.y} active={enteringId === pieces.id}><PiecesElement pieces={pieces} scene={motionScene} tokens={tokens} selected={selectionId === pieces.id} invalid={mode === "build" && issue?.elementId === pieces.id} opacity={picking ? .4 : 1} draggable={mode === "build" && !tool}
        onHover={(hovered) => setHoverId(hovered ? pieces.id : null)} onSelect={() => { if (!tool && mode === "build") useSceneStore.getState().select(pieces.id); }}
        onMove={(s) => useSceneStore.getState().update(pieces.id, { s })}
        // Let go beside a block or another row, it settles at the nearest place clear of them.
        onDrop={(s) => { const now = useSceneStore.getState().scene, item = now.pieces?.find(({ id }) => id === pieces.id); if (item) useSceneStore.getState().update(item.id, { s: piecesSpot(now, item, s) }); }} /></ScaleInGroup>;
    })}
    {motionScene.bodies.map((body) => {
      const pose = bodyPose(motionScene, body);
      const valid = tool === "rope" ? validRopePick(scene, ropePicks, { kind: "body", id: body.id }) : tool === "spring" ? canSpring(scene, body) : canPush(body);
      return <ScaleInGroup name={mode === "build" && tool === "applied" && canPush(body) ? "push-target" : undefined} cursor={cursor} idleCursor={tool ? "crosshair" : "default"} key={body.id} x={pose.x} y={pose.y} active={enteringId === body.id} onHover={(hovered) => setHoverId(hovered ? body.id : null)}><BlockElement body={body} scene={motionScene} tokens={tokens} selected={selectionId === body.id} invalid={issue?.elementId === body.id} highlighted={picking && valid} opacity={!picking || valid ? 1 : .4} draggable={mode === "build" && !tool} labelLift={centred === body.id && !isCar(body) ? 11 : 0} onSelect={() => build.clickBody(body)} onDown={() => { if (mode === "build" && tool === "applied" && canPush(body)) setForceStart({ bodyId: body.id, ...bodyPose(scene, body) }); }} onDragStart={() => build.setDraggedBodyId(body.id)} onMove={(x, y) => build.moveBody(body, x, y)} onDragEnd={(x, y) => build.finishBodyDrag(body, x, y)} /></ScaleInGroup>;
    })}
    {mode === "analyze" && analyzePush && scene.appliedForces.map((force) => {
      const body = scene.bodies.find((item) => item.id === force.bodyId), pose = body ? bodyPose(scene, body) : { x: 0, y: 0 };
      return <PulseGroup key={force.id} x={pose.x} y={pose.y} pulse={analyzePush === "pulse"}><AppliedForceElement force={force} scene={scene} tokens={tokens} draggable={false} /></PulseGroup>;
    })}
    {mode === "build" && scene.appliedForces.map((force) => {
      const body = scene.bodies.find((item) => item.id === force.bodyId), pose = body ? bodyPose(scene, body) : { x: 0, y: 0 };
      return <ScaleInGroup cursor={cursor} idleCursor={tool ? "crosshair" : "default"} key={force.id} x={pose.x} y={pose.y} active={enteringId === force.id}><AppliedForceElement force={force} scene={scene} tokens={tokens} selected={selectionId === force.id || lit === force.id} opacity={picking && lit !== force.id ? .4 : 1} draggable={!tool} onSelect={() => useSceneStore.getState().select(force.id)} onMove={(angleDeg, magnitude) => useSceneStore.getState().update(force.id, { angleDeg, magnitude })} /></ScaleInGroup>;
    })}
    {/* A body that starts moving: its starting velocity, a dashed Cobalt arrow from its edge, longer the faster it goes. */}
    {mode === "build" && scene.bodies.filter(isMoving).map((body) => {
      const pose = bodyPose(scene, body), vx = body.vx ?? 0, vy = body.vy ?? 0, speed = Math.hypot(vx, vy), angle = Math.atan2(vy, vx) * 180 / Math.PI;
      const start = forceEdgePoint(pose, angle, pose.rotationDeg, BODY_SIZE, isRound(body)), length = Math.min(120, Math.max(28, speed * 8)), end = { x: start.x + vx / speed * length, y: start.y - vy / speed * length };
      return <Group key={`v-${body.id}`} listening={false} opacity={picking ? .4 : 1}>
        <Arrow points={[start.x + vx / speed * 4, start.y - vy / speed * 4, end.x, end.y]} stroke={tokens.accent} fill={tokens.accent} strokeWidth={2} strokeScaleEnabled={false} pointerLength={8} pointerWidth={8} dash={[6, 4]} />
        <Text x={end.x + (vx >= 0 ? 6 : -18)} y={end.y - 18} text="v" fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.accent} />
      </Group>;
    })}
    {motionScene.ropes.map((rope) => {
      const path = ropePath(motionScene, rope), xs = path.filter((_, i) => i % 2 === 0), ys = path.filter((_, i) => i % 2 === 1);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
      return <ScaleInGroup cursor={tool ? cursor : "pointer"} idleCursor={tool ? "crosshair" : "default"} key={`rope-top-${rope.id}`} x={x} y={y} active={false}><RopeElement rope={rope} scene={motionScene} tokens={tokens} selected={selectionId === rope.id || mode === "build" && lit === rope.id} invalid={mode === "build" && issue?.elementId === rope.id} opacity={picking && lit !== rope.id ? .4 : 1} onHover={(hovered) => setHoverId(hovered ? rope.id : null)} onSelect={() => useSceneStore.getState().select(rope.id)} /></ScaleInGroup>;
    })}
    {analyzeLayer}
    {scene.surfaces.map((surface) => {
      const end = surfaceEnd(surface), covered = scene.pulleys.some((pulley) => Math.hypot(pulley.x - end.x, pulley.y - end.y) < pulleyRadius(scene, pulley) + 8), active = selectionId === surface.id || hoverId === surface.id;
      return mode === "build" && !tool && <Circle key={`${surface.id}-handle`} x={end.x} y={end.y} radius={12} fill={tokens.accent} opacity={active && !covered ? .8 : 0} listening={active && !covered} hitStrokeWidth={44 / transform.scale} draggable={mode === "build" && !tool && !covered} onMouseEnter={(event) => { setHoverId(surface.id); event.target.getStage()!.container().style.cursor = "grab"; }} onMouseLeave={(event) => { setHoverId(null); if (!useHistory.getState().gesture) event.target.getStage()!.container().style.cursor = "default"; }} onClick={() => useSceneStore.getState().select(surface.id)} onTap={() => useSceneStore.getState().select(surface.id)} onDragStart={(event) => { beginGesture(); event.target.getStage()!.container().style.cursor = "grabbing"; }} onDragMove={(event) => {
        if (!useHistory.getState().gesture) return;
        const p = event.target.position(), dx = p.x - surface.x, dy = surface.y - p.y, now = useSceneStore.getState().scene.surfaces.find((item) => item.id === surface.id)!;
        if (isSeesaw(now)) {
          // A seesaw turns about its pivot, its fulcrum standing where it stands: its end makes it longer or shorter, and
          // tilts it to where the pointer is (level within 2°), at most until its low end rests on its ground.
          const pivot = pointOnSurface(now, now.pivot!), arm = now.pivot! * now.length, reach = Math.hypot(p.x - pivot.x, p.y - pivot.y);
          const length = Math.max(100, arm + reach), raw = Math.atan2(pivot.y - p.y, Math.max(1, p.x - pivot.x)) * 180 / Math.PI;
          const sized = { ...now, length, pivot: Math.min(.95, Math.max(.05, arm / length)) }, at = pointOnSurface(sized, sized.pivot!);
          const placed = { ...sized, x: sized.x + pivot.x - at.x, y: sized.y + pivot.y - at.y };
          useSceneStore.getState().update(surface.id, { length: placed.length, pivot: placed.pivot, ...tiltSeesaw(placed, Math.abs(raw) <= 2 ? 0 : Math.round(raw)) });
        } else {
          // Near upright it stands up as a wall: dragged up from its foot, or down from its top.
          const raw = Math.atan2(dy, dx) * 180 / Math.PI, angle = Math.abs(Math.abs(raw) - 90) <= 7 ? Math.sign(raw) * 90 : Math.min(75, Math.max(-75, Math.round(raw)));
          useSceneStore.getState().update(surface.id, { angleDeg: angle, length: Math.max(100, Math.hypot(dx, dy)) });
        }
        event.target.position(surfaceEnd(useSceneStore.getState().scene.surfaces.find((item) => item.id === surface.id)!));
      }} onDragEnd={(event) => { endGesture(); event.target.getStage()!.container().style.cursor = "grab"; }} />;
    })}
    {/* A seesaw's pivot slides along its plank. */}
    {mode === "build" && !tool && scene.surfaces.filter(isSeesaw).map((surface) => {
      const at = pointOnSurface(surface, surface.pivot!), active = selectionId === surface.id || hoverId === surface.id;
      return <Circle key={`${surface.id}-pivot`} x={at.x} y={at.y} radius={9} fill={tokens.accent} opacity={active ? .8 : 0} listening={active} hitStrokeWidth={44 / transform.scale} draggable onMouseEnter={(event) => { setHoverId(surface.id); event.target.getStage()!.container().style.cursor = "ew-resize"; }} onMouseLeave={(event) => { setHoverId(null); if (!useHistory.getState().gesture) event.target.getStage()!.container().style.cursor = "default"; }} onClick={() => useSceneStore.getState().select(surface.id)} onTap={() => useSceneStore.getState().select(surface.id)} onDragStart={() => { beginGesture(); useSceneStore.getState().select(surface.id); }} onDragMove={(event) => {
        if (!useHistory.getState().gesture) return;
        const now = useSceneStore.getState().scene.surfaces.find((item) => item.id === surface.id)!, p = event.target.position(), unit = slopeUnit(now);
        const pivot = Math.min(.95, Math.max(.05, ((p.x - now.x) * unit.x + (p.y - now.y) * unit.y) / now.length));
        // A tilted plank keeps its tilt about its new pivot, as far as its ground there allows.
        const moved = { ...now, pivot }, turned = now.angleDeg !== 0 ? tiltSeesaw(moved, now.angleDeg) : {};
        useSceneStore.getState().update(surface.id, { pivot, ...turned });
        event.target.position(pointOnSurface({ ...moved, ...turned }, pivot));
      }} onDragEnd={() => endGesture()} />;
    })}
    {/* A pendulum's hook carries it whole: the stand, the rope and the ball move with it. */}
    {mode === "build" && !tool && scene.tethers.filter(isPendulum).map((tether) => {
      const active = [selectionId, hoverId].some((id) => id === tether.id || id === tether.bodyId);
      return <Circle key={`${tether.id}-hook`} x={tether.hookX!} y={tether.hookY!} radius={9} fill={tokens.accent} opacity={active ? .8 : 0} listening={active} hitStrokeWidth={44 / transform.scale} draggable onMouseEnter={(event) => { setHoverId(tether.id); event.target.getStage()!.container().style.cursor = "grab"; }} onMouseLeave={(event) => { setHoverId(null); if (!useHistory.getState().gesture) event.target.getStage()!.container().style.cursor = "default"; }} onClick={() => useSceneStore.getState().select(tether.id)} onTap={() => useSceneStore.getState().select(tether.id)} onDragStart={(event) => { beginGesture(); useSceneStore.getState().select(tether.id); event.target.getStage()!.container().style.cursor = "grabbing"; }} onDragMove={(event) => {
        if (!useHistory.getState().gesture) return;
        const store = useSceneStore.getState(), now = store.scene.tethers.find(({ id }) => id === tether.id), bob = now && store.scene.bodies.find(({ id }) => id === now.bodyId);
        if (!now || !bob) return;
        const p = event.target.position();
        store.update(now.id, { hookX: p.x, hookY: p.y }); store.update(bob.id, { x: bob.x + p.x - now.hookX!, y: bob.y + p.y - now.hookY! });
      }} onDragEnd={(event) => { endGesture(); event.target.getStage()!.container().style.cursor = "grab"; }} />;
    })}
    {draggedBody && dragSnap && <BlockElement body={{ ...draggedBody, surfaceId: dragSnap.surfaceId, s: touchSnap(scene, dragSnap.surfaceId, dragSnap.s, draggedBody.id) }} scene={scene} tokens={tokens} preview />}
    {draggedBody && dragStack && <BlockElement body={{ ...draggedBody, surfaceId: null, onBodyId: dragStack.baseId, s: 0 }} scene={scene} tokens={tokens} preview />}
    {placement?.kind === "body" && <BlockElement body={placement.element} scene={scene} tokens={tokens} preview />}
    {placement?.kind === "surface" && <SurfaceElement surface={placement.element} tokens={tokens} preview />}
    {placement?.kind === "pulley" && <PulleyElement pulley={placement.element} scene={scene} tokens={tokens} preview />}
    {placement?.kind === "pieces" && <PiecesElement pieces={placement.element} scene={scene} tokens={tokens} preview />}
    {placement?.kind === "pendulum" && (() => {
      const ghost = { ...scene, bodies: [...scene.bodies, placement.body], tethers: [...scene.tethers, placement.tether] };
      return <><TetherElement tether={placement.tether} scene={ghost} tokens={tokens} preview /><BlockElement body={placement.body} scene={ghost} tokens={tokens} preview /></>;
    })()}
    {/* Dominoes or bricks away from a surface that holds them, or with no room for more: a Signal ghost at the pointer. */}
    {preview && mode === "build" && (tool === "dominoes" || tool === "bricks") && !placement && (() => {
      const made = NEW_PIECES[tool], pieces: Pieces = { id: "ghost", kind: tool, surfaceId: "ghost", s: .5, count: made.count, rows: made.rows, mass: made.mass }, span = piecesSpan(pieces);
      const ground = { id: "ghost", x: preview.x - span.length / 2, y: preview.y + span.height / 2, length: span.length, angleDeg: 0, muS: 0, muK: 0 };
      return <PiecesElement pieces={pieces} scene={{ ...scene, surfaces: [ground] }} tokens={tokens} preview invalid />;
    })()}
    {preview && mode === "build" && build.blocked && (tool === "block" || tool === "car") && <BlockElement body={{ id: "ghost", label: "A", mass: 2, surfaceId: null, s: 0, ...preview, ...(tool === "car" ? { shape: "car" as const } : {}) }} scene={scene} tokens={tokens} preview invalid />}
    {preview && mode === "build" && build.blocked && tool === "pendulum" && (() => {
      const { body, tether } = placePendulum(scene, preview), ghost = { ...scene, bodies: [...scene.bodies, body], tethers: [...scene.tethers, tether] };
      return <><TetherElement tether={tether} scene={ghost} tokens={tokens} preview invalid /><BlockElement body={body} scene={ghost} tokens={tokens} preview invalid /></>;
    })()}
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
    <Rect x={gravityAt.x - 12 / transform.scale} y={gravityAt.y - 16 / transform.scale} width={(fluid ? gravityText.length * 8 + 20 : 184) / transform.scale} height={44 / transform.scale} fill="transparent" onClick={() => useSceneStore.getState().select("__gravity")} onTap={() => useSceneStore.getState().select("__gravity")} />
    <Text x={gravityAt.x} y={gravityAt.y} text={gravityText} fontFamily="Geist Mono Variable" fontSize={13 / transform.scale} fill={tokens.muted} listening={false} />
    {/* The fluid the scene is in, right of g: in Build it opens the rail's fluid picker. */}
    {fluid && <>
      <Rect x={fluidAt.x - 8 / transform.scale} y={fluidAt.y - 16 / transform.scale} width={(fluidText.length * 8 + 16) / transform.scale} height={44 / transform.scale} fill="transparent" listening={mode === "build"} onClick={openPicker} onTap={openPicker} />
      <Text x={fluidAt.x} y={fluidAt.y} text={fluidText} fontFamily="Geist Mono Variable" fontSize={13 / transform.scale} fill={tokens.muted} listening={false} />
    </>}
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
