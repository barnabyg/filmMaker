import { api } from "./api.ts";
import { useState, useRef, useId } from "react";
import {
  emptyImages,
  type StudioImages,
  type StudioImage,
} from "../shared/studio-images.ts";
import "./images.css";

function source(item: StudioImage) {
  return (
    item.upload?.src ??
    `/api/studio-media/${(item.restore ? item.versions.find((version) => version.revisionId === item.restore) : item.versions.at(-1))?.media.sha256}`
  );
}

export function GalleryImage({
  images,
  name,
  decorative = false,
}: {
  decorative?: boolean;
  images: StudioImages;
  name: string;
}) {
  const item = images.items.find((i) => i.id === images.defaultId);
  return item ? (
    <img src={source(item)} alt={decorative ? "" : item.description} />
  ) : (
    <span aria-hidden="true">{Array.from(name)[0]}</span>
  );
}

async function read(file: File) {
  if (file.size > 32 * 1024 * 1024) throw Error("Image exceeds 32 MiB.");
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("Could not read file."));
    reader.readAsDataURL(file);
  });
  return { filename: file.name, src };
}
async function validate(src: string) {
  const preview = new Image();
  preview.src = src;
  try {
    await preview.decode();
  } catch {
    throw Error("Choose a readable PNG or JPEG image.");
  }
}

export function ImageEditor({
  images = emptyImages(),
  onChange,
  kind,
  onBusyChange,
}: {
  onBusyChange?: (busy: boolean) => void;
  images?: StudioImages;
  onChange: (images: StudioImages) => void;
  kind: "portrait" | "view";
}) {
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const title = kind === "portrait" ? "Portrait" : "View";
  const comparison = useRef<HTMLDivElement>(null);
  const [previewId, setPreviewId] = useState<string>();
  const views = kind === "view" ? images.items.filter((i) => !i.removed) : [];
  const preview =
    views.find((i) => i.id === previewId) ??
    views.find((i) => i.id === images.defaultId) ??
    views[0];
  const fields = useRef<HTMLFieldSetElement>(null);
  const hint = useId();
  const descriptionHelp =
    kind === "portrait"
      ? "Describe the pose, expression and angle. This guides portrait generation and helps the storyboard planner choose a reference. Automatic video prompts don’t include this text directly."
      : "Describe the angle and framing. This guides view generation and can inform storyboard planning. Automatic video prompts include it when this view is selected.";
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  function finish() {
    request.current++;
    setBusy(false);
    onBusyChange?.(false);
  }
  function edit(item: StudioImage, change: Partial<StudioImage>) {
    onChange({
      ...images,
      items: images.items.map((i) => (i === item ? { ...item, ...change } : i)),
    });
  }
  async function add(file?: File, item?: StudioImage) {
    const token = ++request.current;
    setError("");
    setBusy(true);
    onBusyChange?.(true);
    try {
      const form = fields.current?.form;
      const data = !file && form ? new FormData(form) : undefined;
      const upload = file
        ? await read(file)
        : await api<NonNullable<StudioImage["upload"]>>(
            "/api/studio-images/generate",
            {
              kind,
              description: item?.description ?? description,
              ...(kind === "view"
                ? {
                    layout: data?.get("layout"),
                    features: data?.get("features"),
                  }
                : {
                    appearance: data?.get("appearance"),
                    costume: data?.get("costume"),
                  }),
            },
          );
      await validate(upload.src);
      if (token !== request.current) return;
      if (item) edit(item, { upload, restore: undefined });
      else {
        const id = crypto.randomUUID();
        onChange({
          ...images,
          items: [
            ...images.items,
            {
              id,
              description: description.trim() || upload.filename,
              upload,
              versions: [],
              removed: false,
            },
          ],
          defaultId: images.items.length ? images.defaultId : id,
        });
        setDescription("");
      }
    } catch (error) {
      if (token === request.current) setError(String(error));
    } finally {
      if (token === request.current) finish();
    }
  }
  function picker(label: string, item?: StudioImage) {
    return (
      <label>
        {label}
        <input
          type="file"
          accept="image/jpeg,image/png"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void add(file, item);
            e.target.value = "";
          }}
        />
      </label>
    );
  }
  return (
    <>
      <fieldset ref={fields} className="studio-images" disabled={busy}>
        <legend>{title}s</legend>
        {views.length > 1 && preview && (
          <div className="view-comparison" ref={comparison}>
            <div>
              {images.items.map(
                (item, index) =>
                  !item.removed && (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={item === preview}
                      aria-label={`Preview view ${index + 1} · ${item.description}`}
                      onClick={() => {
                        setPreviewId(item.id);
                        comparison.current?.scrollIntoView({
                          block: "nearest",
                        });
                      }}
                    >
                      <img src={source(item)} alt="" />
                      <span>{item.description}</span>
                    </button>
                  ),
              )}
            </div>
            <figure>
              <img
                src={source(preview)}
                alt={`Selected view · ${preview.description}`}
              />
              <figcaption>
                {preview.description}
                {preview.id === images.defaultId && " · Default"}
              </figcaption>
            </figure>
          </div>
        )}
        {images.items.length > 0 && (
          <label>
            <input
              type="radio"
              checked={!images.defaultId}
              onChange={() => onChange({ ...images, defaultId: null })}
            />{" "}
            Clear default
          </label>
        )}
        <div className="studio-image-grid">
          {images.items.map((item, index) => {
            const name = `${kind} ${index + 1}`;
            const selected = item.id === images.defaultId;
            if (item.removed)
              return (
                <div key={item.id}>
                  <p>{item.description}</p>
                  <button
                    type="button"
                    onClick={() => edit(item, { removed: false })}
                  >
                    Restore {name}
                  </button>
                </div>
              );
            return (
              <section key={item.id}>
                <img src={source(item)} alt={item.description} />
                <label>
                  {title} {index + 1} description
                  <input
                    required
                    maxLength={4000}
                    value={item.description}
                    aria-describedby={`${hint}-${index}`}
                    onChange={(e) =>
                      edit(item, { description: e.target.value })
                    }
                  />
                </label>
                <small id={`${hint}-${index}`}>{descriptionHelp}</small>
                <label>
                  <input
                    type="radio"
                    checked={selected}
                    onChange={() => onChange({ ...images, defaultId: item.id })}
                  />
                  Default {name}
                </label>
                {picker(`Replace ${name}`, item)}
                <div className="studio-actions">
                  <button
                    type="button"
                    disabled={!item.description.trim()}
                    onClick={() => void add(undefined, item)}
                  >
                    Regenerate {name}
                  </button>
                  <button
                    type="button"
                    disabled={selected}
                    onClick={() =>
                      item.versions.length
                        ? edit(item, { removed: true })
                        : onChange({
                            ...images,
                            items: images.items.filter((i) => i !== item),
                          })
                    }
                  >
                    Remove {name}
                  </button>
                </div>
                {selected && (
                  <small>
                    Choose another default or clear it before removing.
                  </small>
                )}
                {item.versions.map((version, n) => {
                  if (
                    !item.upload &&
                    !item.restore &&
                    n === item.versions.length - 1
                  )
                    return null;
                  return (
                    <div
                      key={version.revisionId}
                      className="studio-image-history"
                    >
                      <img
                        src={`/api/studio-media/${version.media.sha256}`}
                        alt={version.description}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          edit(item, {
                            restore: version.revisionId,
                            description: version.description,
                            upload: undefined,
                          })
                        }
                      >
                        Restore {name} version {n + 1}
                      </button>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
        <label>
          {title} description
          <input
            maxLength={4000}
            value={description}
            aria-describedby={hint}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <small id={hint}>{descriptionHelp}</small>
        {picker(`Upload ${kind}`)}
        <button
          type="button"
          disabled={!description.trim()}
          onClick={() => void add()}
        >
          Generate {kind}
        </button>
        {error && <p role="alert">{error}</p>}
      </fieldset>
      {busy && (
        <button type="button" onClick={finish}>
          Cancel {kind}
        </button>
      )}
    </>
  );
}
