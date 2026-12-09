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
    if (current.scene !== previous.scene || current.studentForcesRevision !== previous.studentForcesRevision || (previous.findings.length > 0 && current.findings.length === 0 && current.checkState !== "done")) {
      setReference(null); setFeedbackFindingId(null); setErrorLine(""); setUnsupportedCheck(false); setAdvice(""); setJudge(null);
      // A played answer belongs to the forces and the scene it was played from.
      if (current.scene !== previous.scene || current.studentForcesRevision !== previous.studentForcesRevision) usePlayForces.getState().clear();
      if (current.feedbackStep) current.setFeedbackStep(0);
      if (current.checkState === "checking") current.setCheckState("idle");
    }
  }), []);

  useEffect(() => {
    if (mode !== "exercise") { setRingBodyId(null); setAgentForceId(null); setFeedbackFindingId(null); useSceneStore.getState().setFeedbackStep(0); }
  }, [mode]);
  useEffect(() => { if (mode === "exercise" && selectedStudentForceId) setAgentForceId(selectedStudentForceId); }, [mode, selectedStudentForceId]);
  useEffect(() => {
    if (ringBodyId && !scene.bodies.some(({ id }) => id === ringBodyId)) setRingBodyId(null);
    if (agentForceId && !studentForces.some(({ id }) => id === agentForceId)) setAgentForceId(null);
  }, [ringBodyId, agentForceId, scene.bodies, studentForces]);

  const runCheck = async () => {
    const store = useSceneStore.getState();
    if (store.checkState === "checking" || !store.studentForces.length) return;
    const requestId = ++checkRequest.current, submittedForces = structuredClone(store.studentForces), submittedKey = JSON.stringify(submittedForces), submittedRevision = store.studentForcesRevision, submittedScene = store.scene;
    // A fresh check judges every arrow at once, so no arrow stays focused (and dims the rest).
    store.selectStudentForce(null); setAgentForceId(null);
    store.setCheckState("checking"); store.setFeedbackStep(0); setErrorLine(""); setUnsupportedCheck(false); setFeedbackFindingId(null); setReference(null); setAdvice(""); setJudge(null);
    try {
      const result = await check(submittedScene, submittedForces), current = useSceneStore.getState();
      // Both the scene and the student's claims must still match this request.
      if (requestId !== checkRequest.current || current.scene !== submittedScene || current.studentForcesRevision !== submittedRevision || JSON.stringify(current.studentForces) !== submittedKey) return;
      setReference(result.reference); setUnsupportedCheck(!result.supported); setAdvice(result.supported ? result.advice ?? "" : ""); setJudge(result.supported ? result.judge ?? "solver" : null);
      if (!result.supported) setErrorLine(result.reason || "This setup is outside what AnySics solves.");
      current.setFindings(result.findings);
      logEvent("check", { studentForces: submittedForces.length, findingKinds: [...new Set(result.findings.map(({ kind }) => kind))], judge: result.judge ?? null });
    } catch (error) {
      const current = useSceneStore.getState();
      if (requestId !== checkRequest.current || current.scene !== submittedScene || current.studentForcesRevision !== submittedRevision || JSON.stringify(current.studentForces) !== submittedKey) return;
      setErrorLine(friendlyError(error, "check")); current.setCheckState("error");
    }
  };

  /** Clicking a block opens its force ring and moves focus into it. */
  const openRingOnBody = (body: Body) => {
    setRingBodyId(body.id); setAgentForceId(null); useSceneStore.getState().selectStudentForce(null);
    setTimeout(() => document.querySelector<HTMLButtonElement>("[data-force-ring] button")?.focus(), 0);
  };
  const selectForce = (forceId: string) => { hostRef.current?.focus({ preventScroll: true }); useSceneStore.getState().selectStudentForce(forceId); setAgentForceId(forceId); };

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
  const onKey = (event: KeyboardEvent, key: string, canvasFocused: boolean) => {
    if (canvasFocused && (key === "Delete" || key === "Backspace") && selectedStudentForceId) { event.preventDefault(); useSceneStore.getState().removeStudentForce(selectedStudentForceId); }
    const force = useSceneStore.getState().studentForces.find(({ id }) => id === selectedStudentForceId);
    if (!canvasFocused || !force || event.metaKey || event.ctrlKey || event.altKey) return;
    const body = useSceneStore.getState().scene.bodies.find(({ id }) => id === force.bodyId);
    const angleDeg = keyboardAngle(force.angleDeg, key, event.shiftKey, body ? aimTargets(useSceneStore.getState().scene, body) : []);
    if (angleDeg !== null) { event.preventDefault(); useSceneStore.getState().updateStudentForce(force.id, { angleDeg }); }
  };

  return {
    ringBodyId, setRingBodyId, agentForceId, setAgentForceId, reference, feedbackFindingId, setFeedbackFindingId, errorLine, unsupportedCheck, advice, judge,
    studentForces, selectedStudentForceId, findings, feedbackStep, runCheck, openRingOnBody, selectForce, escape, onKey,
  };
}
