import { useState, useLayoutEffect, useRef } from "react";
import type { ImageAsset } from "../shared/opening.ts";
import { uploadImage, type useProjectImages } from "./ImagePicker.tsx";

export function useLibraryImport(
  assets: ReturnType<typeof useProjectImages>,
  select: (image: ImageAsset, setting: boolean) => void,
  setting: boolean,
) {
  // Uploads can outlive the dialog. Keep edits made during a multi-file import.
  const latestSelect = useRef(select);
  useLayoutEffect(() => {
    latestSelect.current = select;
  }, [select]);
  const [uploading, setUploading] = useState(false);
  const [failures, setFailures] = useState(
    new Map<File, { id: string; message: string }>(),
  );
  async function upload(files: File[]) {
    if (uploading || !files.length) return;
    setUploading(true);
    try {
      for (const file of files) {
        try {
          const asset = await uploadImage(assets.endpoint, file);
          assets.onImport(asset);
          latestSelect.current(asset, setting);
          setFailures((previous) => {
            if (!previous.has(file)) return previous;
            const next = new Map(previous);
            next.delete(file);
            return next;
          });
        } catch (error) {
          const id = crypto.randomUUID();
          setFailures((previous) =>
            new Map(previous).set(file, {
              id: previous.get(file)?.id ?? id,
              message: String(error),
            }),
          );
        }
      }
    } finally {
      setUploading(false);
    }
  }
  return { uploading, failures, upload };
}

export function LibraryImport({
  uploading,
  failures,
  upload,
}: ReturnType<typeof useLibraryImport>) {
  return (
    <>
      <label
        className="library-import"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void upload([...event.dataTransfer.files]);
        }}
      >
        Import reference
        <input
          type="file"
          accept="image/png,image/jpeg"
          disabled={uploading}
          multiple
          aria-label="Import reference"
          aria-describedby="library-drop"
          onChange={(event) => {
            void upload([...(event.currentTarget.files ?? [])]);
            event.currentTarget.value = "";
          }}
        />
        <span id="library-drop">
          {uploading
            ? "Importing…"
            : "Choose or drop one or more PNG or JPEG files here."}
        </span>
      </label>
      {[...failures].map(([file, { id, message }]) => (
        <p role="alert" key={id}>
          {file.name} · {message}{" "}
          <button
            type="button"
            disabled={uploading}
            onClick={() => upload([file])}
          >
            Retry {file.name}
          </button>
        </p>
      ))}
    </>
  );
}
