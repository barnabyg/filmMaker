import { useEffect, useState } from "react";
import type { ImageAsset } from "../shared/opening.ts";
import { api } from "./api.ts";

export function useProjectImages(
  projectId: string,
  onError: (message: string) => void,
) {
  const [images, setImages] = useState<ImageAsset[]>([]);
  const endpoint = `/api/projects/${projectId}/images`;
  useEffect(() => {
    let active = true;
    void api<ImageAsset[]>(endpoint)
      .then((items) => {
        if (active) setImages(items);
      })
      .catch((error) => {
        if (active) onError(String(error));
      });
    return () => {
      active = false;
    };
  }, [endpoint, onError]);

  return {
    images,
    endpoint,
    onImport: (asset: ImageAsset) =>
      setImages((current) =>
        current.some((a) => a.id === asset.id) ? current : [...current, asset],
      ),
  };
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
}: ReturnType<typeof useProjectImages> & {
  onError: (message: string) => void;
  onSelect: (id: string) => void;
  selected: string;
  importLabel: string;
  selectionLabel: string;
  previewLabel: string;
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
            onError("");
            try {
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
              onImport(asset);
              onSelect(asset.id);
            } catch (error) {
              onError(String(error));
            } finally {
              setUploading(false);
            }
          }}
        />
      </label>
      <label>
        {selectionLabel}
        <select
          aria-label={selectionLabel}
          required
          disabled={uploading}
          value={selected}
          onChange={(e) => onSelect(e.target.value)}
        >
          <option value="">Choose a project image</option>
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
