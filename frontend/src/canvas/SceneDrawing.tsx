import type { ReactNode } from "react";
import { Text } from "react-konva";
import type { Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import { SurfaceElement } from "./elements/Surface";
import { BlockElement } from "./elements/Block";
import { PulleyElement } from "./elements/Pulley";
import { RopeElement } from "./elements/Rope";
import { AppliedForceElement } from "./elements/AppliedForce";
import { SpringElement } from "./elements/Spring";
import { TetherElement } from "./elements/Tether";
import { PiecesElement } from "./elements/Pieces";
import { cliffDepth } from "../scene/geometry";

export function SceneDrawing({ scene, tokens, selectionId = null, onSelect, mini = false, children, renderElements }: { scene: Scene; tokens: ThemeTokens; selectionId?: string | null; onSelect?: (id: string) => void; mini?: boolean; children?: ReactNode; renderElements?: () => ReactNode }) {
  return <>
    {!renderElements && scene.surfaces.map((surface) => <SurfaceElement key={surface.id} surface={surface} cliff={cliffDepth(scene, surface)} tokens={tokens} selected={selectionId === surface.id} onSelect={() => onSelect?.(surface.id)} />)}
    {!renderElements && scene.pulleys.map((pulley) => <PulleyElement key={pulley.id} pulley={pulley} scene={scene} tokens={tokens} selected={selectionId === pulley.id} onSelect={() => onSelect?.(pulley.id)} />)}
    {!renderElements && scene.ropes.map((rope) => <RopeElement key={rope.id} rope={rope} scene={scene} tokens={tokens} selected={selectionId === rope.id} onSelect={() => onSelect?.(rope.id)} />)}
    {!renderElements && scene.springs.map((spring) => <SpringElement key={spring.id} spring={spring} scene={scene} tokens={tokens} selected={selectionId === spring.id} onSelect={() => onSelect?.(spring.id)} readout={!mini} dimension={!mini} />)}
    {!renderElements && scene.tethers.map((tether) => <TetherElement key={tether.id} tether={tether} scene={scene} tokens={tokens} selected={selectionId === tether.id} onSelect={() => onSelect?.(tether.id)} />)}
    {!renderElements && (scene.pieces ?? []).map((pieces) => <PiecesElement key={pieces.id} pieces={pieces} scene={scene} tokens={tokens} selected={selectionId === pieces.id} onSelect={() => onSelect?.(pieces.id)} />)}
    {!renderElements && scene.bodies.map((body) => <BlockElement key={body.id} body={body} scene={scene} tokens={tokens} selected={selectionId === body.id} onSelect={() => onSelect?.(body.id)} />)}
    {!renderElements && scene.appliedForces.map((force) => <AppliedForceElement key={force.id} force={force} scene={scene} tokens={tokens} selected={selectionId === force.id} onSelect={() => onSelect?.(force.id)} />)}
    {renderElements?.()}
    {!mini && !renderElements && <Text x={24} y={608} text={`g ${scene.g.toFixed(1)} m/s²`} fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.muted} listening={false} />}
    {children}
  </>;
}
