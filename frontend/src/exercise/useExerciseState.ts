import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useSceneStore } from "../scene/store";
import type { Mode } from "../scene/store";
import type { Body, Scene } from "../scene/types";
import { check, ApiError } from "../analyze/api";
import type { Analysis } from "../analyze/api";
import { logEvent } from "../events";

/** Exercise-mode state: the open force ring, the force being edited, the check request and its feedback. */
export function useExerciseState({ scene, mode, hostRef }: { scene: Scene; mode: Mode; hostRef: RefObject<HTMLDivElement | null> }) {
  const [ringBodyId, setRingBodyId] = useState<string | null>(null);
  const [agentForceId, setAgentForceId] = useState<string | null>(null);
  const [reference, setReference] = useState<Analysis | null>(null);
  const [feedbackFindingId, setFeedbackFindingId] = useState<string | null>(null);
  const [errorLine, setErrorLine] = useState("");
  const [unsupportedCheck, setUnsupportedCheck] = useState(false);
  const studentForces = useSceneStore((state) => state.studentForces), selectedStudentForceId = useSceneStore((state) => state.selectedStudentForceId);
  const findings = useSceneStore((state) => state.findings), feedbackStep = useSceneStore((state) => state.feedbackStep);
  const checkRequest = useRef(0);

  useEffect(() => {
    if (mode !== "exercise") { setRingBodyId(null); setAgentForceId(null); setFeedbackFindingId(null); useSceneStore.getState().setFeedbackStep(0); }
  }, [mode]);
  useEffect(() => {
    if (ringBodyId && !scene.bodies.some(({ id }) => id === ringBodyId)) setRingBodyId(null);
    if (agentForceId && !studentForces.some(({ id }) => id === agentForceId)) setAgentForceId(null);
  }, [ringBodyId, agentForceId, scene.bodies, studentForces]);

  const runCheck = async () => {
    const store = useSceneStore.getState();
    if (store.checkState === "checking" || !store.studentForces.length) return;
    const requestId = ++checkRequest.current, submittedForces = structuredClone(store.studentForces), submittedKey = JSON.stringify(submittedForces), submittedRevision = store.studentForcesRevision, submittedScene = scene;
    store.setFindings([]); store.setCheckState("checking"); setErrorLine(""); setUnsupportedCheck(false); setFeedbackFindingId(null); setReference(null);
    try {
      const result = await check(submittedScene, submittedForces), current = useSceneStore.getState();
      // Drop a response that a newer check or an edit to the drawn forces has made stale.
      if (requestId !== checkRequest.current || current.studentForcesRevision !== submittedRevision || JSON.stringify(current.studentForces) !== submittedKey) return;
      setReference(result.reference); setUnsupportedCheck(!result.supported);
      if (!result.supported) setErrorLine(result.reason ?? "This scene cannot be evaluated.");
      current.setFindings(result.findings);
      logEvent("check", { studentForces: submittedForces.length, findingKinds: [...new Set(result.findings.map(({ kind }) => kind))] });
    } catch (error) {
      const current = useSceneStore.getState();
      if (requestId !== checkRequest.current || current.studentForcesRevision !== submittedRevision || JSON.stringify(current.studentForces) !== submittedKey) return;
      setErrorLine(error instanceof ApiError ? error.detail : error instanceof Error ? error.message : "Request failed"); useSceneStore.getState().setCheckState("error");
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
  };

  return {
    ringBodyId, setRingBodyId, agentForceId, setAgentForceId, reference, feedbackFindingId, setFeedbackFindingId, errorLine, unsupportedCheck,
    studentForces, selectedStudentForceId, findings, feedbackStep, runCheck, openRingOnBody, selectForce, escape, onKey,
  };
}
