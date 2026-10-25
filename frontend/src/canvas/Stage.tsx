import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Arrow, Circle, Group, Layer, Line, Rect, Stage as KonvaStage, Text } from "react-konva";
import Konva from "konva";
import { useSceneStore } from "../scene/store";
import type { AppliedForce, Body, Pulley, Rope, Scene, Surface } from "../scene/types";
import { useThemeTokens } from "../theme";
import { bodyPose, nearestSurface, pointOnSurface, pulleyRadius, ropePath, surfaceEnd } from "../scene/geometry";
import { SurfaceElement } from "./elements/Surface";
import { BlockElement } from "./elements/Block";
import { PulleyElement } from "./elements/Pulley";
import { RopeElement } from "./elements/Rope";
import { AppliedForceElement } from "./elements/AppliedForce";
import { Feedback } from "./Feedback";
import { Scrubber, scrubberSpecs } from "./Scrubber";
import { validate } from "../scene/validate";
import { LockSimple } from "@phosphor-icons/react";

const WORLD_W = 1100, WORLD_H = 640;
export type StageTransform = { scale: number; offsetX: number; offsetY: number; worldToScreen: (x: number, y: number) => { x: number; y: number }; screenToWorld: (x: number, y: number) => { x: number; y: number } };
export function useStageTransform(): StageTransform { return useStageTransformContext(); }
let activeTransform: StageTransform = { scale: 1, offsetX: 0, offsetY: 0, worldToScreen: (x,y) => ({x,y}), screenToWorld: (x,y) => ({x,y}) };
function useStageTransformContext() { const [, update] = useState(0); useEffect(() => { const listener = () => update((v) => v + 1); window.addEventListener("anysics-stage-transform", listener); return () => window.removeEventListener("anysics-stage-transform", listener); }, []); return activeTransform; }

export function SceneDrawing({ scene, tokens, selectionId = null, onSelect, mini = false }: { scene: Scene; tokens: ReturnType<typeof useThemeTokens>; selectionId?: string | null; onSelect?: (id: string) => void; mini?: boolean }) {
  return <>
    {scene.ropes.map((rope) => <RopeElement key={rope.id} rope={rope} scene={scene} tokens={tokens} selected={selectionId === rope.id} onSelect={() => onSelect?.(rope.id)} />)}
    {scene.surfaces.map((surface) => <SurfaceElement key={surface.id} surface={surface} tokens={tokens} selected={selectionId === surface.id} onSelect={() => onSelect?.(surface.id)} />)}
    {scene.pulleys.map((pulley) => <PulleyElement key={pulley.id} pulley={pulley} scene={scene} tokens={tokens} selected={selectionId === pulley.id} onSelect={() => onSelect?.(pulley.id)} />)}
    {scene.bodies.map((body) => <BlockElement key={body.id} body={body} scene={scene} tokens={tokens} selected={selectionId === body.id} onSelect={() => onSelect?.(body.id)} />)}
    {scene.appliedForces.map((force) => <AppliedForceElement key={force.id} force={force} scene={scene} tokens={tokens} selected={selectionId === force.id} onSelect={() => onSelect?.(force.id)} />)}
    {!mini && <Text x={24} y={608} text={`g ${scene.g.toFixed(1)} m/s²`} fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.muted} listening={false} />}
  </>;
}
function id(prefix: string) { return `${prefix}-${crypto.randomUUID().slice(0, 8)}`; }
function SceneIds(scene: Scene) { return [...scene.surfaces, ...scene.bodies, ...scene.pulleys, ...scene.ropes, ...scene.appliedForces].map(({ id: elementId }) => elementId); }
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
function poseCenter(scene: Scene, elementId: string | null) {
  const body = scene.bodies.find((item) => item.id === elementId); if (body) return bodyPose(scene, body);
  const surface = scene.surfaces.find((item) => item.id === elementId); if (surface) return { x: surface.x + 80, y: surface.y - 40 };
  const pulley = scene.pulleys.find((item) => item.id === elementId); if (pulley) return pulley;
  const force = scene.appliedForces.find((item) => item.id === elementId); if (force) { const body = scene.bodies.find((item) => item.id === force.bodyId); if (body) return bodyPose(scene, body); }
  return { x: 550, y: 60 };
}
export function Stage() {
  const hostRef = useRef<HTMLDivElement>(null), stageRef = useRef<Konva.Stage>(null);
  const scene = useSceneStore((state) => state.scene), tool = useSceneStore((state) => state.tool), selectionId = useSceneStore((state) => state.selectionId);
  const tokens = useThemeTokens();
  const [size, setSize] = useState({ width: 0, height: 0 }), [preview, setPreview] = useState<{ x: number; y: number } | null>(null), [ropePicks, setRopePicks] = useState<string[]>([]), [forceStart, setForceStart] = useState<{ bodyId: string; x: number; y: number } | null>(null), [liveIssue, setLiveIssue] = useState<null | { code: string; message: string; elementId?: string }>(null), [hoverId, setHoverId] = useState<string | null>(null), [editorFor, setEditorFor] = useState<string | null>(null), [enteringId, setEnteringId] = useState<string | null>(null);
  const previousScene = useRef(scene), enteringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transform = useMemo<StageTransform>(() => { const scale = Math.min(1, size.width / WORLD_W || 1, size.height / WORLD_H || 1), offsetX = (size.width - WORLD_W * scale) / 2, offsetY = (size.height - WORLD_H * scale) / 2; return { scale, offsetX, offsetY, worldToScreen: (x,y) => ({ x: offsetX + x * scale, y: offsetY + y * scale }), screenToWorld: (x,y) => ({ x: (x - offsetX) / scale, y: (y - offsetY) / scale }) }; }, [size]);
  activeTransform = transform;
  useEffect(() => { window.dispatchEvent(new Event("anysics-stage-transform")); }, [transform]);
  useEffect(() => {
    const before = new Set(SceneIds(previousScene.current)), added = SceneIds(scene).find((elementId) => !before.has(elementId));
    previousScene.current = scene;
    if (!added) return;
    if(enteringTimer.current) clearTimeout(enteringTimer.current); setEnteringId(added);
    enteringTimer.current = setTimeout(() => setEnteringId(null), 180);
    return () => { if(enteringTimer.current) clearTimeout(enteringTimer.current); };
  }, [scene]);
  useEffect(() => { const node = hostRef.current; if (!node) return; const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height })); observer.observe(node); return () => observer.disconnect(); }, []);
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { setRopePicks([]); setForceStart(null); setLiveIssue(null); setEditorFor(null); useSceneStore.getState().setTool(null); useSceneStore.getState().select(null); } else if ((event.key === "Delete" || event.key === "Backspace") && selectionId) { event.preventDefault(); useSceneStore.getState().remove(selectionId); } else if (selectionId && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) { event.preventDefault(); const dx=event.key === "ArrowRight"?5:event.key === "ArrowLeft"?-5:0, dy=event.key === "ArrowDown"?5:event.key === "ArrowUp"?-5:0, selected = scene.bodies.find((body) => body.id === selectionId); if (selected?.surfaceId) useSceneStore.getState().update(selected.id, { s: Math.max(0, Math.min(1, selected.s + (dx > 0 || dy < 0 ? .01 : -.01))) }); else if (selected) useSceneStore.getState().update(selected.id, { x: selected.x + dx, y: selected.y + dy }); else { const surface = scene.surfaces.find((item) => item.id === selectionId), pulley=scene.pulleys.find((item)=>item.id===selectionId), force=scene.appliedForces.find((item)=>item.id===selectionId); if (surface) useSceneStore.getState().update(surface.id, { x: surface.x + dx, y: surface.y + dy }); else if(pulley) useSceneStore.getState().update(pulley.id,{x:pulley.x+dx,y:pulley.y+dy}); else if(force) useSceneStore.getState().update(force.id,{magnitude:Math.max(0,force.magnitude+(dx?Math.sign(dx):0)),angleDeg:force.angleDeg+(dy?Math.sign(dy):0)}); } } else if (event.key === "Enter" && selectionId) { setEditorFor(selectionId); } }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [selectionId, scene]);
  const worldPointer = useCallback(() => { const pos = stageRef.current?.getPointerPosition(); return pos ? transform.screenToWorld(pos.x, pos.y) : { x: 0, y: 0 }; }, [transform]);
  const clickBody = (body: Body) => {
    if (tool === "rope") {
      const picks = [...ropePicks, body.id]; setRopePicks(picks);
      if (picks.length === 1) return;
      if (picks.length === 3) {
        const [first, pulleyId, last] = picks; if (first === last) { setLiveIssue({ code: "rope_same_body", message: "Tie the rope between two different blocks.", elementId: body.id }); setRopePicks([]); return; }
        const next: Rope = { id: id("r"), fromBodyId: first, pulleyId, toBodyId: last }; const candidate = { ...scene, ropes: [...scene.ropes, next] }; const issue = validate(candidate)[0];
        if (issue) setLiveIssue(issue); else { useSceneStore.getState().add("rope", next); for (const bodyId of [first, last]) { const item = scene.bodies.find((entry) => entry.id === bodyId); if (item?.surfaceId === null) { const pulley = scene.pulleys.find((entry) => entry.id === pulleyId)!; const rightSide = item.x >= pulley.x, radius = pulleyRadius(candidate, pulley); useSceneStore.getState().update(bodyId, { x: pulley.x + (rightSide ? radius : -radius) }); } } setLiveIssue(null); }
        setRopePicks([]); return;
      }
    }
    if (tool === "applied") return;
    useSceneStore.getState().select(body.id);
  };
  const clickPulley = (pulley: Pulley) => {
    if (tool === "rope" && ropePicks.length === 1) { setRopePicks([...ropePicks, pulley.id]); return; }
    useSceneStore.getState().select(pulley.id);
  };
  const place = (point: { x: number; y: number }) => {
    const store = useSceneStore.getState(), activeTool = store.tool;
    if (!activeTool) { store.select(null); return; }
    if (activeTool === "block") { if (scene.bodies.length >= 2) { setLiveIssue(validate({ ...scene, bodies: [...scene.bodies, {} as Body] })[0]); return; } const snap = nearestSurface(scene, point), surface = snap && snap.distance <= 60 ? snap : null; const body: Body = { id: id("b"), label: scene.bodies.some((item) => item.label === "A") ? "B" : "A", mass: 2, surfaceId: surface?.surfaceId ?? null, s: surface?.s ?? 0, x: point.x, y: point.y }; store.add("body", body); store.setTool(null); }
    else if (activeTool === "surface") store.add("surface", { id: id("s"), x: point.x, y: point.y, length: 420, angleDeg: 0, muS: .5, muK: .4 } as Surface);
    else if (activeTool === "pulley") { const snapped = scene.surfaces.map((surface) => ({ surface, end: surfaceEnd(surface), distance: Math.hypot(surfaceEnd(surface).x - point.x, surfaceEnd(surface).y - point.y) })).sort((a,b) => a.distance-b.distance)[0]; const target = snapped && snapped.distance <= 48 ? snapped.end : point; store.add("pulley", { id: id("p"), ...target } as Pulley); }
  };
  const issues = validate(scene), issue = liveIssue ?? issues[0] ?? null, anchor = issue ? (issue.elementId ? poseCenter(scene, issue.elementId) : { x: 550, y: 56 }) : poseCenter(scene, selectionId), selectedPose = poseCenter(scene, selectionId), screenAnchor = transform.worldToScreen(anchor.x, anchor.y), screenSelected = transform.worldToScreen(selectedPose.x, selectedPose.y);
  const chips = scrubberSpecs(scene, selectionId);
  const onStageDown = (event: Konva.KonvaEventObject<MouseEvent>) => { if (event.target !== event.target.getStage()) return; const point = worldPointer(); if (tool && tool !== "rope" && tool !== "applied") { place(point); return; } setLiveIssue(null); useSceneStore.getState().select(null); };
  const onStageUp = () => { if (!forceStart) return; const point=worldPointer(), dx=point.x-forceStart.x, dy=point.y-forceStart.y, dragged=Math.hypot(dx,dy)>=5; const force: AppliedForce={id:id("f"),bodyId:forceStart.bodyId,magnitude:dragged?Math.min(1000,Math.max(1,Math.hypot(dx,dy)/6)):10,angleDeg:dragged?-Math.atan2(dy,dx)*180/Math.PI:0}; useSceneStore.getState().add("appliedForce",force); setForceStart(null); };
  const onMove = () => { const point = worldPointer(); if (tool) setPreview(point); };
  const stageCursor = tool ? "crosshair" : "default";
  const visibleIssue = issue;
  return <div ref={hostRef} className="absolute inset-0 overflow-hidden" onDragOver={(event) => { event.preventDefault(); const rect = hostRef.current!.getBoundingClientRect(); setPreview(transform.screenToWorld(event.clientX-rect.left,event.clientY-rect.top)); }} onDrop={(event) => { event.preventDefault(); const kind = event.dataTransfer.getData("application/anysics-tool"); if (kind) { useSceneStore.getState().setTool(kind as "block"|"surface"|"pulley"|"rope"|"applied"); const rect=hostRef.current!.getBoundingClientRect(); place(transform.screenToWorld(event.clientX-rect.left,event.clientY-rect.top)); } }}>
    {size.width > 0 && <KonvaStage ref={stageRef} width={size.width} height={size.height} onMouseDown={onStageDown} onMouseUp={onStageUp} onTouchStart={onStageDown as never} onTouchEnd={onStageUp} onMouseMove={onMove} onMouseLeave={() => setPreview(null)} style={{ position:"absolute", inset:0, cursor:stageCursor }}>
      <Layer><Group x={transform.offsetX} y={transform.offsetY} scaleX={transform.scale} scaleY={transform.scale}>
        {scene.ropes.map((rope) => {const path=ropePath(scene,rope),x=(Math.min(...path.filter((_,i)=>i%2===0))+Math.max(...path.filter((_,i)=>i%2===0)))/2,y=(Math.min(...path.filter((_,i)=>i%2===1))+Math.max(...path.filter((_,i)=>i%2===1)))/2;return <ScaleInGroup key={rope.id} x={x} y={y} active={enteringId===rope.id}><RopeElement rope={rope} scene={scene} tokens={tokens} selected={selectionId===rope.id} onHover={(hovered)=>setHoverId(hovered?rope.id:null)} onSelect={()=>useSceneStore.getState().select(rope.id)} /></ScaleInGroup>;})}
        {scene.surfaces.map((surface) => {const center=pointOnSurface(surface,.5);return <ScaleInGroup key={surface.id} x={center.x} y={center.y} active={enteringId===surface.id}><SurfaceElement surface={surface} tokens={tokens} selected={selectionId===surface.id} draggable={!tool} onSelect={()=>useSceneStore.getState().select(surface.id)} onDragEnd={(x,y)=>useSceneStore.getState().update(surface.id,{x,y})} /></ScaleInGroup>;})}
        {scene.pulleys.map((pulley) => <ScaleInGroup key={pulley.id} x={pulley.x} y={pulley.y} active={enteringId===pulley.id}><PulleyElement pulley={pulley} scene={scene} tokens={tokens} selected={selectionId===pulley.id} draggable={!tool} onHover={(hovered)=>setHoverId(hovered?pulley.id:null)} onSelect={()=>clickPulley(pulley)} onMove={(x,y)=>useSceneStore.getState().update(pulley.id,{x,y})} /></ScaleInGroup>)}
        {scene.bodies.map((body) => {const pose=bodyPose(scene,body);return <ScaleInGroup key={body.id} x={pose.x} y={pose.y} active={enteringId===body.id}><BlockElement body={body} scene={scene} tokens={tokens} selected={selectionId===body.id} draggable={!tool} onSelect={()=>clickBody(body)} onDown={()=>{if(tool==="applied")setForceStart({bodyId:body.id,...bodyPose(scene,body)});}} onMove={(x,y)=> { const snap=nearestSurface(scene,{x,y}), surface=snap&&snap.distance<60?snap:null; useSceneStore.getState().update(body.id,body.surfaceId||surface?{surfaceId:surface?.surfaceId??body.surfaceId,s:surface?.s??body.s}:{x,y}); }} /></ScaleInGroup>;})}
        {scene.appliedForces.map((force) => {const body=scene.bodies.find((item)=>item.id===force.bodyId),pose=body?bodyPose(scene,body):{x:0,y:0};return <ScaleInGroup key={force.id} x={pose.x} y={pose.y} active={enteringId===force.id}><AppliedForceElement force={force} scene={scene} tokens={tokens} selected={selectionId===force.id} onSelect={()=>useSceneStore.getState().select(force.id)} onMove={(angleDeg,magnitude)=>useSceneStore.getState().update(force.id,{angleDeg,magnitude})} /></ScaleInGroup>;})}
        {scene.surfaces.map((surface) => { const end=surfaceEnd(surface); return <Circle key={`${surface.id}-handle`} x={end.x} y={end.y} radius={12} fill={tokens.accent} opacity={selectionId===surface.id?.8:.3} hitStrokeWidth={32} draggable={!tool} onClick={()=>useSceneStore.getState().select(surface.id)} onTap={()=>useSceneStore.getState().select(surface.id)} onDragMove={(event)=>{const p=event.target.position(), dx=p.x-surface.x,dy=surface.y-p.y; const angle=Math.min(75,Math.max(0,Math.round(Math.atan2(dy,dx)*180/Math.PI))); useSceneStore.getState().update(surface.id,{angleDeg:angle,length:Math.max(100,Math.hypot(dx,dy))});}} onDragEnd={()=>{}} />; })}
        {preview && tool === "block" && <Rect x={preview.x-28} y={preview.y-28} width={56} height={56} cornerRadius={4} stroke={tokens.accent} strokeWidth={2} dash={[5,4]} listening={false} />}
        {preview && tool === "surface" && <Line points={[preview.x,preview.y,preview.x+420,preview.y]} stroke={tokens.accent} strokeWidth={3} dash={[5,4]} listening={false} />}
        {preview && tool === "pulley" && <Circle x={preview.x} y={preview.y} radius={20} stroke={tokens.accent} strokeWidth={2} dash={[5,4]} listening={false} />}
        {preview && tool === "applied" && <Arrow points={[preview.x,preview.y,preview.x+60,preview.y]} stroke={tokens["force-applied"]} fill={tokens["force-applied"]} strokeWidth={2} dash={[5,4]} listening={false} />}
        {tool === "rope" && ropePicks.length > 0 && <Line points={[...(ropePicks.length===1 ? (()=>{ const body=scene.bodies.find(({id})=>id===ropePicks[0]); const p=body?bodyPose(scene,body):{x:0,y:0};return [p.x,p.y];})() : (()=>{ const pulley=scene.pulleys.find(({id})=>id===ropePicks[1]); return pulley?[pulley.x,pulley.y]:[];})()), ...(preview?[preview.x,preview.y]:[])]} stroke={tokens.accent} strokeWidth={2} dash={[5,4]} listening={false} />}
        {forceStart && preview && <Line points={[forceStart.x,forceStart.y,preview.x,preview.y]} stroke={tokens["force-applied"]} strokeWidth={3} pointerAtBeginning={false} pointerAtEnding listening={false} />}
        <Text x={24} y={608} text={`g ${scene.g.toFixed(1)} m/s²`} fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.muted} onClick={() => useSceneStore.getState().select("__gravity")} onTap={() => useSceneStore.getState().select("__gravity")} />
      </Group></Layer>
    </KonvaStage>}
    {selectionId === "__gravity" && <Scrubber kind="g" value={scene.g} style={{ left: 18, bottom: 52 }} />}
    {chips.map((chip,index)=> <Scrubber key={chip.kind} kind={chip.kind} id={chip.id ?? undefined} value={chip.value} open={editorFor===selectionId&&index===0} style={{ left: Math.min(Math.max(8,screenSelected.x+38),Math.max(8,size.width-128)), top: screenSelected.y-22+index*48 }} />)}
    {scene.pulleys.filter((item)=>item.id===selectionId||item.id===hoverId).map((pulley)=>{const point=transform.worldToScreen(pulley.x+pulleyRadius(scene,pulley)+5,pulley.y-pulleyRadius(scene,pulley));return <span key={`lock-${pulley.id}`} title="Frictionless" aria-label="Frictionless" className="pointer-events-auto absolute z-20 text-muted" style={{left:point.x,top:point.y}}><LockSimple size={16} weight="regular" /></span>;})}
    {scene.ropes.filter((item)=>item.id===selectionId||item.id===hoverId).map((rope)=>{const path=ropePath(scene,rope), index=Math.max(0,Math.floor(path.length/4)), point=transform.worldToScreen(path[index]??0,path[index+1]??0);return <span key={`lock-${rope.id}`} title="Massless" aria-label="Massless" className="pointer-events-auto absolute z-20 text-muted" style={{left:point.x,top:point.y}}><LockSimple size={16} weight="regular" /></span>;})}
    <Feedback issue={visibleIssue} style={{ left: screenAnchor.x+24, top: screenAnchor.y-56 }} />
    <div className="sr-only">{[...scene.bodies.map((item)=>({id:item.id,label:`Block ${item.label}`})),...scene.surfaces.map((item)=>({id:item.id,label:"Surface"})),...scene.pulleys.map((item)=>({id:item.id,label:"Pulley"})),...scene.ropes.map((item)=>({id:item.id,label:"Rope"})),...scene.appliedForces.map((item)=>({id:item.id,label:"Applied force"}))].map((item)=><button key={item.id} aria-label={item.label} onFocus={()=>useSceneStore.getState().select(item.id)} onClick={()=>useSceneStore.getState().select(item.id)} />)}</div>
  </div>;
}
