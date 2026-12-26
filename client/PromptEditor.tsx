import { type Ref, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CheckField } from "./CheckField.tsx";

const limit = 12000;

export function PromptEditor({
  ref,
  number,
  prompt,
  update,
}: {
  ref: Ref<HTMLTextAreaElement>;
  number: number;
  prompt: string;
  update: (prompt: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  const field = (
    <CheckField field="prompt" label="Render prompt">
      <textarea
        ref={ref}
        aria-label="Render prompt"
        rows={4}
        maxLength={limit}
        value={prompt}
        onChange={(event) => update(event.target.value)}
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
