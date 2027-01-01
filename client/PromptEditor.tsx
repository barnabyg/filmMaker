import { type Ref, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CheckField } from "./CheckField.tsx";
import { h3Profile } from "../shared/h3.ts";
import type { Shot } from "../shared/storyboard.ts";
import {
  automaticPrompt,
  screenGuidance,
  staleScreenGuidance,
  type effectiveInputs,
  promptNeedsReview,
  promptSource,
  takePrompt,
} from "../shared/production.ts";

const limit = 12000;

export function PromptEditor({
  ref,
  number,
  shot,
  inputs,
  update,
}: {
  ref: Ref<HTMLTextAreaElement>;
  number: number;
  shot: Shot;
  inputs: ReturnType<typeof effectiveInputs>;
  update: (changes: Partial<Shot>) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  const h3 = inputs.profile === h3Profile.id;
  const manual = h3 ? shot.manualPrompt : undefined;
  const prompt = h3 ? takePrompt(shot, inputs) : shot.prompt;
  const stale = promptNeedsReview(shot, inputs);
  const assembled =
    h3 &&
    (prompt !== shot.prompt ||
      !!manual ||
      prompt.includes("subject_definitions:"));
  function customize(
    text: string,
    source = manual?.source ?? promptSource(shot, inputs),
  ) {
    update({
      manualPrompt: {
        text,
        source,
        managedCast: manual?.managedCast ?? screenGuidance(shot, inputs),
      },
    });
  }
  const guidance = screenGuidance(shot, inputs) ?? "";
  const old = manual?.managedCast;
  const replaceable = manual && old && manual.text.split(old).length === 2;
  const controls = h3 && (
    <div className="prompt-mode">
      {manual ? (
        <>
          {stale ? (
            <strong role="alert">
              References changed. Review the picture and audio tags in your
              manual prompt.
            </strong>
          ) : (
            <small>Manual · H3 will use this text exactly as written.</small>
          )}
          {staleScreenGuidance(shot, inputs) ? (
            <>
              <strong role="alert">
                Screen directions are stale.{" "}
                {replaceable
                  ? ""
                  : "The Cast text was edited. Match the automatic Cast directions below."}
              </strong>
              {replaceable ? (
                <button
                  type="button"
                  onClick={() =>
                    update({
                      manualPrompt: {
                        text: prompt.replace(old, () => guidance),
                        source: promptSource(shot, inputs),
                        managedCast: guidance || undefined,
                      },
                    })
                  }
                >
                  Update screen directions in prompt
                </button>
              ) : (
                <p>{guidance}</p>
              )}
            </>
          ) : (
            stale && (
              <button
                type="button"
                onClick={() =>
                  update({
                    manualPrompt: {
                      text: prompt,
                      source: promptSource(shot, inputs),
                      managedCast: guidance || undefined,
                    },
                  })
                }
              >
                Keep my prompt
              </button>
            )
          )}
          <button
            type="button"
            onClick={() => update({ manualPrompt: undefined })}
          >
            Reset to automatic
          </button>
          <details>
            <summary>Compare automatic prompt</summary>
            <div className="prompt-text">
              {automaticPrompt(shot.prompt, inputs)}
            </div>
          </details>
        </>
      ) : assembled ? (
        <small>
          Automatic · Editing this text switches to a manual H3 prompt.
          Reference files stay attached.
        </small>
      ) : (
        <button
          type="button"
          disabled={!prompt.trim()}
          onClick={() => customize(prompt)}
        >
          Use manual prompt
        </button>
      )}
    </div>
  );
  const field = (
    <CheckField field="prompt" label="Render prompt">
      <textarea
        ref={ref}
        aria-label="Render prompt"
        rows={4}
        maxLength={limit}
        value={prompt}
        onChange={(event) =>
          assembled
            ? customize(event.target.value)
            : update({ prompt: event.target.value })
        }
      />
    </CheckField>
  );
  const count = (
    <output aria-label="Prompt characters">
      {prompt.length} / {limit}
      {expanded && " characters"}
    </output>
  );
  return (
    <div className="prompt-editor">
      {!expanded && field}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Expand editor for shot ${number}`}
        onClick={() => {
          flushSync(() => setExpanded(true));
          dialog.current?.showModal();
        }}
      >
        Expand editor
      </button>
      {!expanded && count}
      {!expanded && controls}
      <dialog
        className="prompt-dialog"
        ref={dialog}
        aria-label={`Shot ${number} prompt editor`}
        onClose={(event) => {
          // A queued close event can arrive after the editor has reopened.
          if (!event.currentTarget.open) setExpanded(false);
        }}
      >
        {expanded && field}
        {expanded && controls}
        <div className="prompt-actions">
          {expanded && count}
          <button type="button" onClick={() => dialog.current?.close()}>
            Close editor
          </button>
        </div>
      </dialog>
    </div>
  );
}
