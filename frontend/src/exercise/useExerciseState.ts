import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useSceneStore } from "../scene/store";
import type { Mode } from "../scene/store";
import type { Body, Scene } from "../scene/types";
import { check, friendlyError } from "../analyze/api";
import type { Analysis, Judge } from "../analyze/api";
import { logEvent } from "../events";
import { usePlayForces } from "./playForces";
import { aimTargets, stepAim } from "./aim";
import { applicationPoints, atCentre, nextPoint } from "./points";
import { frameOf, frameTargets, originPoints } from "./frame";
import { momentAdvice, momentFindings, nextMoment } from "./moments";
import { liveAdvice, type CheckRecord } from "./live";
import { isAcceleration } from "./acceleration";

/** Left and right arrows turn an arrow 5° (1° with Shift) either way, stopping on any of `targets` they pass. */
export function keyboardAngle(angleDeg: number, key: string, shiftKey: boolean, targets: number[] = []) {
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;
  return stepAim(angleDeg, (key === "ArrowLeft" ? 1 : -1) * (shiftKey ? 1 : 5), targets);
}

/** Exercise-mode state: the open force ring, the force being edited, the check request and its feedback. */
export function useExerciseState({ scene, mode, hostRef }: { scene: Scene; mode: Mode; hostRef: RefObject<HTMLDivElement | null> }) {
  const [ringBodyId, setRingBodyId] = useState<string | null>(null);
  const [agentForceId, setAgentForceId] = useState<string | null>(null);
  const [reference, setReference] = useState<Analysis | null>(null);
  const [feedbackFindingId, setFeedbackFindingId] = useState<string | null>(null);
  const [errorLine, setErrorLine] = useState("");
  const [unsupportedCheck, setUnsupportedCheck] = useState(false);
  // The check's one line of advice, and who judged it (the AI for a scene the solver cannot settle).
  const [advice, setAdvice] = useState("");
  const [judge, setJudge] = useState<Judge | null>(null);
  const studentForces = useSceneStore((state) => state.studentForces), selectedStudentForceId = useSceneStore((state) => state.selectedStudentForceId);
  const findings = useSceneStore((state) => state.findings), feedbackStep = useSceneStore((state) => state.feedbackStep);
  const checkRequest = useRef(0);

  useEffect(() => useSceneStore.subscribe((current, previous) => {
    // An edit judged at once against the check that stands (see live.ts): the check, its answer and who gave it stay,
    // an open flag closes, a play of the forces as they were goes, and the advice follows the verdicts.
    const live = current.liveCheck;
    if (live && live.record === previous.liveCheck?.record && current.studentForcesRevision !== previous.studentForcesRevision && current.scene === previous.scene && current.exerciseStep === previous.exerciseStep) {
      setFeedbackFindingId(null); usePlayForces.getState().clear();
      setAdvice(liveAdvice(live.record, current.studentForces, { findings: current.findings, unjudged: live.unjudged, open: live.open }));
      return;
    }
    // Without one, a check goes with any edit, and with a change of step (or of an axes' origin) that sets it aside.
    const checkGone = previous.checkState === "done" && current.checkState === "idle";
    if (current.scene !== previous.scene || current.studentForcesRevision !== previous.studentForcesRevision || current.exerciseStep !== previous.exerciseStep || checkGone || (previous.findings.length > 0 && current.findings.length === 0 && current.checkState !== "done")) {
      setReference(null); setFeedbackFindingId(null); setErrorLine(""); setUnsupportedCheck(false); setAdvice(""); setJudge(null);
      // A played answer belongs to the forces, the scene and the check it was played from (a move of the origin sets
      // the check aside; turning the axes does not, so the working follows them).
      if (current.scene !== previous.scene || current.studentForcesRevision !== previous.studentForcesRevision || checkGone) usePlayForces.getState().clear();
      if (current.feedbackStep) current.setFeedbackStep(0);
      if (current.checkState === "checking") current.setCheckState("idle");
    }
  }), []);

  useEffect(() => {
    if (mode !== "exercise") { setRingBodyId(null); setAgentForceId(null); setFeedbackFindingId(null); useSceneStore.getState().setFeedbackStep(0); }
  }, [mode]);
  // Drawing the forces, a selected arrow asks who exerts it; in Sizes and Axes it opens on its step's chip (its size,
  // its moment) instead, named or not, since an arrow with no agent named is judged on its direction alone. Nothing
  // exerts an acceleration, so its `a` arrow never asks.
  const asksAgent = (forceId: string) => {
    const store = useSceneStore.getState(), force = store.studentForces.find(({ id }) => id === forceId);
    return store.exerciseStep === "forces" && !!force && !isAcceleration(force);
  };
  const exerciseStep = useSceneStore((state) => state.exerciseStep);
  useEffect(() => { if (mode === "exercise" && selectedStudentForceId) setAgentForceId(asksAgent(selectedStudentForceId) ? selectedStudentForceId : null); }, [mode, selectedStudentForceId, exerciseStep]);
  useEffect(() => {
    if (ringBodyId && !scene.bodies.some(({ id }) => id === ringBodyId)) setRingBodyId(null);
    if (agentForceId && !studentForces.some(({ id }) => id === agentForceId)) setAgentForceId(null);
  }, [ringBodyId, agentForceId, scene.bodies, studentForces]);

  const runCheck = async () => {
    const store = useSceneStore.getState();
    if (store.checkState === "checking" || !store.studentForces.length) return;
    const requestId = ++checkRequest.current, submittedForces = structuredClone(store.studentForces), submittedKey = JSON.stringify(submittedForces), submittedRevision = store.studentForcesRevision, submittedScene = store.scene, submittedStep = store.exerciseStep;
    // The moments marked in the Axes step are taken about the origin as it was when Check was pressed.
    const submittedOrigin = JSON.stringify(store.studentFrame.origin ?? null), submittedFrame = frameOf(store.scene, store.studentFrame);
    const stale = (current: ReturnType<typeof useSceneStore.getState>) => requestId !== checkRequest.current || current.scene !== submittedScene || current.studentForcesRevision !== submittedRevision || current.exerciseStep !== submittedStep || JSON.stringify(current.studentFrame.origin ?? null) !== submittedOrigin || JSON.stringify(current.studentForces) !== submittedKey;
    // A fresh check judges every arrow at once, so no arrow stays focused (and dims the rest).
    store.selectStudentForce(null); setAgentForceId(null);
    store.setCheckState("checking"); store.setFeedbackStep(0); setErrorLine(""); setUnsupportedCheck(false); setFeedbackFindingId(null); setReference(null); setAdvice(""); setJudge(null);
    try {
      const result = await check(submittedScene, submittedForces, submittedStep), current = useSceneStore.getState();
      // The scene, the student's claims, the step and the origin must all still match this request.
      if (stale(current)) return;
      // In the Axes step the app judges the moments itself, on the arrows the check found right, and advises on them
      // once no force is wrong.
      const moments = submittedStep === "axes" && result.supported ? momentFindings(submittedScene, submittedForces, result.findings, submittedFrame) : [];
      const findings = [...result.findings, ...moments], judge = result.supported ? result.judge ?? "solver" : null;
      const advice = submittedStep === "axes" && result.supported ? momentAdvice(submittedForces, findings, judge === "solver") ?? result.advice ?? "" : result.advice ?? "";
      setReference(result.reference); setUnsupportedCheck(!result.supported); setAdvice(result.supported ? advice : ""); setJudge(judge);
      if (!result.supported) setErrorLine(result.reason || "This setup is outside what AnySics solves.");
      // A check the solver or the AI settled judges every edit after it at once, until it is set aside.
      const record: CheckRecord | undefined = judge ? {
        scene: submittedScene, step: submittedStep, reference: result.reference, judge, sizes: judge === "solver" && submittedStep === "sizes",
        frame: submittedStep === "axes" ? submittedFrame : null, forces: submittedForces, findings, advice,
      } : undefined;
      current.setFindings(findings, record);
      logEvent("check", { studentForces: submittedForces.length, findingKinds: [...new Set(findings.map(({ kind }) => kind))], judge: result.judge ?? null, step: submittedStep });
    } catch (error) {
      const current = useSceneStore.getState();
      if (stale(current)) return;
      setErrorLine(friendlyError(error, "check")); current.setCheckState("error");
    }
  };

  /** Clicking a block opens its force ring and moves focus into it. */
  const openRingOnBody = (body: Body) => {
    setRingBodyId(body.id); setAgentForceId(null); useSceneStore.getState().selectStudentForce(null);
    setTimeout(() => document.querySelector<HTMLButtonElement>("[data-force-ring] button")?.focus(), 0);
  };
  const selectForce = (forceId: string) => { hostRef.current?.focus({ preventScroll: true }); useSceneStore.getState().selectStudentForce(forceId); setAgentForceId(asksAgent(forceId) ? forceId : null); };

  /** Escape: close the ring and feedback; returns the focus restore to run once the selection is cleared. */
  const escape = () => {
    usePlayForces.getState().clear();
    const shouldRefocus = !!ringBodyId || !!feedbackFindingId || !!agentForceId, ringBody = ringBodyId;
    setRingBodyId(null); setAgentForceId(null); setFeedbackFindingId(null); useSceneStore.getState().setFeedbackStep(0);
    return () => {
      if (!shouldRefocus) return;
      if (ringBody) document.querySelector<HTMLButtonElement>(`.canvas-element-button[data-body-id="${ringBody}"]`)?.focus({ preventScroll: true });
      else hostRef.current?.focus({ preventScroll: true });
    };
  };
  /** With the axes' button focused: the arrow keys turn them (stopping on the scene's lines), P moves the origin, Home resets. */
  const onFrameKey = (event: KeyboardEvent, key: string) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const store = useSceneStore.getState(), frame = frameOf(store.scene, store.studentFrame);
    if (!frame) return;
    if (key === "Home") { event.preventDefault(); store.setStudentFrame(null); return; }
    const deg = keyboardAngle(frame.deg, key, event.shiftKey, frameTargets(store.scene));
    if (deg !== null) { event.preventDefault(); store.setStudentFrame({ deg }); return; }
    if (key.toLowerCase() !== "p") return;
    // P steps the origin through every body's application points, body by body (Shift+P the other way).
    event.preventDefault();
    const spots = originPoints(store.scene), at = frame.origin.at;
    const index = spots.findIndex(({ bodyId, point }) => bodyId === frame.origin.bodyId && (atCentre(at) ? atCentre(point.at) : Math.hypot(point.at.x - at!.x, point.at.y - at!.y) < 0.5));
    const next = spots[((index < 0 ? 0 : index) + (event.shiftKey ? spots.length - 1 : 1)) % spots.length];
    if (next) store.setStudentFrame({ origin: atCentre(next.point.at) ? { bodyId: next.bodyId } : { bodyId: next.bodyId, at: next.point.at } });
  };
  const onKey = (event: KeyboardEvent, key: string, canvasFocused: boolean) => {
    if ((event.target as HTMLElement | null)?.closest?.("[data-frame]")) { onFrameKey(event, key); return; }
    if (canvasFocused && (key === "Delete" || key === "Backspace") && selectedStudentForceId) { event.preventDefault(); useSceneStore.getState().removeStudentForce(selectedStudentForceId); }
    const force = useSceneStore.getState().studentForces.find(({ id }) => id === selectedStudentForceId);
    if (!canvasFocused || !force || event.metaKey || event.ctrlKey || event.altKey) return;
    const scene = useSceneStore.getState().scene, body = scene.bodies.find(({ id }) => id === force.bodyId);
    // The `a` arrow acts nowhere and turns nothing: P and M pass it by; the arrow keys aim it as they aim a force.
    const acceleration = isAcceleration(force);
    // P moves the force's point to the body's next application point (Shift+P the one before), then back to its edge.
    if (body && !acceleration && key.toLowerCase() === "p") { event.preventDefault(); useSceneStore.getState().updateStudentForce(force.id, { at: nextPoint(applicationPoints(scene, body), force.at, event.shiftKey) }); return; }
    // In the Axes step M marks its moment about the origin: out of the page, into it, none, then no mark (Shift+M back).
    if (!acceleration && key.toLowerCase() === "m" && useSceneStore.getState().exerciseStep === "axes") { event.preventDefault(); useSceneStore.getState().updateStudentForce(force.id, { moment: nextMoment(force.moment, event.shiftKey) }); return; }
    const angleDeg = keyboardAngle(force.angleDeg, key, event.shiftKey, body ? aimTargets(scene, body) : []);
    if (angleDeg !== null) { event.preventDefault(); useSceneStore.getState().updateStudentForce(force.id, { angleDeg }); }
  };

  return {
    ringBodyId, setRingBodyId, agentForceId, setAgentForceId, reference, feedbackFindingId, setFeedbackFindingId, errorLine, unsupportedCheck, advice, judge,
    studentForces, selectedStudentForceId, findings, feedbackStep, runCheck, openRingOnBody, selectForce, escape, onKey,
  };
}
