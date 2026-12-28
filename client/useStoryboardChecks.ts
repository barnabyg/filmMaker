import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  defaultExport,
  type ExportSettings,
  cutTimeline,
  invalidExportField,
  exportSettingsMessage,
} from "../shared/film.ts";
import {
  shotValidation,
  type Storyboard as Board,
  type CheckTarget,
} from "../shared/storyboard.ts";
import { effectiveInputs } from "../shared/production.ts";
import { h3SizeMessage, h3SizeTarget } from "../shared/native.ts";
import { api, ApiError } from "./api.ts";
function checkProblem(error: unknown, board: Board, output: ExportSettings) {
  return {
    target: (error instanceof ApiError && error.target) || { field: "check" },
    message:
      error instanceof TypeError
        ? "Could not reach the studio. Check your connection."
        : error instanceof Error
          ? error.message
          : String(error),
    board,
    output,
  };
}

export function useStoryboardChecks(endpoint: string, board: Board) {
  const checkEpoch = useRef(0);
  const [checkError, setCheckError] = useState<{
    target: CheckTarget;
    message: string;
    board: Board;
    output: ExportSettings;
  }>();
  const [expanded, setExpanded] = useState(false);

  const [output, setOutput] = useState(defaultExport);
  const onOutput = useCallback((settings: ExportSettings) => {
    checkEpoch.current++;
    setExpanded(false);
    setOutput(settings);
  }, []);
  const [workflowCheck, setWorkflowCheck] = useState("");
  const checkBoard = useMemo(() => {
    let pending: Promise<{ shots: number }> | undefined;
    return () => {
      pending ??= api<{ shots: number }>(`${endpoint}/preflight`, {
        ...board,
        settings: output,
      }).finally(() => {
        pending = undefined;
      });
      return pending;
    };
  }, [board, endpoint, output]);
  // Manual checks supersede debounced results and expand failures. Both
  // share any in-flight request for these exact storyboard and export inputs.
  const runCheck = useCallback(
    async (id: number, explicit: boolean) => {
      if (checkEpoch.current !== id) return;
      try {
        const result = await checkBoard();
        if (checkEpoch.current !== id) return;
        setWorkflowCheck("Workflow ready");
        return result;
      } catch (error) {
        if (checkEpoch.current !== id) return;
        setWorkflowCheck("");
        if (explicit) setExpanded(true);
        const problem = checkProblem(error, board, output);
        setCheckError(problem);
        return problem;
      }
    },
    [checkBoard, board, output],
  );
  useEffect(() => {
    setWorkflowCheck("");
    setCheckError(undefined);
    if (!board.shots.length) return;
    const id = checkEpoch.current;
    const timer = setTimeout(() => void runCheck(id, false), 400);
    return () => {
      clearTimeout(timer);
    };
  }, [board, runCheck]);

  const timeline = cutTimeline({ board, settings: output });
  const invalidExport = invalidExportField(output);

  const checked =
    checkError?.board === board && checkError.output === output
      ? checkError
      : undefined;

  function localProblem():
    | { target: CheckTarget; message: string }
    | undefined {
    if (invalidExport && invalidExport !== "fps")
      return {
        target: h3SizeTarget(board.h3Resolution),
        message: h3SizeMessage,
      };
    if (invalidExport)
      return {
        target: { field: `export-${invalidExport}` },
        message: exportSettingsMessage,
      };
    for (const [i, candidate] of board.shots.entries()) {
      const issue = shotValidation(
        { ...candidate, profile: effectiveInputs(board, candidate).profile },
        timeline[i].frames,
      );
      if (issue)
        return {
          target: { field: issue.field, shotId: candidate.id },
          message: `Shot ${i + 1}: ${issue.message}`,
        };
    }
  }
  const correction = checked ?? localProblem();

  const epoch = checkEpoch.current;
  function invalidate() {
    checkEpoch.current++;
    setCheckError(undefined);
    setExpanded(false);
  }
  function report(error: unknown) {
    if (checkEpoch.current !== epoch) return false;
    setCheckError(checkProblem(error, board, output));
    setExpanded(true);
    return true;
  }
  function check() {
    setCheckError(undefined);
    return runCheck(++checkEpoch.current, true);
  }
  return {
    output,
    onOutput,
    workflowCheck,
    checked,
    correction,
    timeline,
    invalidExport,
    expanded,
    setExpanded,
    check,
    invalidate,
    report,
  };
}
