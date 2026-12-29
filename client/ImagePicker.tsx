import { useEffect, useState } from "react";
import type { ImageAsset } from "../shared/opening.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import type { Take } from "../shared/types.ts";
import { api } from "./api.ts";

export function referenceLabels(board: Storyboard, images: ImageAsset[]) {
  const names = new Map(
    images.map((i) => [i.id, board.library?.[i.id]?.name || i.name]),
  );
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const name of names.values()) {
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  for (const image of images) {
    const name = names.get(image.id);
    if (name && duplicates.has(name))
      names.set(image.id, `${name} · ${image.sha256.slice(0, 8)}`);
  }
  return (id: string) => names.get(id) || board.library?.[id]?.name;
}

export function useProjectImages(projectId: string | undefined, takes: Take[]) {
  const [images, setImages] = useState<ImageAsset[]>([]);
  const [loaded, setLoaded] = useState("");
  const [error, setError] = useState("");
  const endpoint = projectId ? `/api/projects/${projectId}/images` : "";
  useEffect(() => {
    if (!endpoint || error) return;
    let active = true;
    void api<ImageAsset[]>(endpoint)
      .then((items) => {
        if (active) {
          setImages(items);
          setLoaded(endpoint);
        }
      })
      .catch((error) => {
        if (active) setError(String(error));
      });
    return () => {
      active = false;
    };
  }, [endpoint, error]);

  const available = new Map(images.map((image) => [image.id, image]));
  // The initial library snapshot can predate a finished take. Match the
  // server's provenance check without changing the recorded opening input.
  for (const { id, openingImage, continuation } of takes) {
    if (!openingImage) continue;
    if (continuation || id === openingImage.id)
      available.set(openingImage.id, {
        ...openingImage,
        generatedForTake: true,
      });
    else if (!available.has(openingImage.id))
      available.set(openingImage.id, openingImage);
  }
  return {
    ready: !!endpoint && loaded === endpoint,
    error,
    retry: () => setError(""),
    images: [...available.values()],
    endpoint,
    onImport: (asset: ImageAsset) =>
      setImages((current) =>
        current.some((a) => a.id === asset.id) ? current : [...current, asset],
      ),
  };
}
export async function uploadImage(
  endpoint: string,
  file: File,
): Promise<ImageAsset> {
  const res = await fetch(
    `${endpoint}?${new URLSearchParams({ name: file.name })}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    },
  );
  const asset = await res.json();
  if (!res.ok) throw Error(asset.error);
  return asset;
}

export function ImagePicker({
  endpoint,
  images,
  onImport,
  onError,
  onSelect,
  selected,
  importLabel,
  selectionLabel,
  previewLabel,
  optionalChoice,
  onUploading,
}: ReturnType<typeof useProjectImages> & {
  onError: (message: string) => void;
  onSelect: (id: string) => void;
  selected: string;
  importLabel: string;
  selectionLabel: string;
  previewLabel: string;
  optionalChoice?: string;
  onUploading?: (uploading: boolean) => void;
}) {
  const [uploading, setUploading] = useState(false);
  return (
    <>
      {" "}
      <label>
        {importLabel}
        <input
          type="file"
          accept="image/png,image/jpeg"
          disabled={uploading}
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            if (!file) return;
            onSelect("");
            setUploading(true);
            onUploading?.(true);
            onError("");
            try {
              const asset = await uploadImage(endpoint, file);
              onImport(asset);
              onSelect(asset.id);
            } catch (error) {
              onError(String(error));
            } finally {
              setUploading(false);
              onUploading?.(false);
            }
          }}
        />
      </label>
      <label>
        {selectionLabel}
        <select
          aria-label={selectionLabel}
          required={!optionalChoice}
          disabled={uploading}
          value={selected}
          onChange={(e) => onSelect(e.target.value)}
        >
          <option value="">{optionalChoice ?? "Choose a project image"}</option>
          {images.map((asset) => (
            <option key={asset.id} value={asset.id}>
              {asset.name} · {asset.sha256.slice(0, 8)}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <img
          className="opening-preview"
          src={`${endpoint}/${selected}`}
          alt={previewLabel}
        />
      )}
    </>
  );
}
