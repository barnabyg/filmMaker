import { useEffect, useState } from "react";
import { openingProfile, type ImageAsset } from "../shared/opening.ts";
import { api } from "./api.ts";
export function OpeningControls({
  projectId,
  selected,
  onSelect,
  strength,
  onStrength,
  onError,
}: {
  projectId: string;
  selected: string;
  onSelect: (id: string) => void;
  strength: number | null;
  onStrength: (strength: number | null) => void;
  onError: (message: string) => void;
}) {
  const [images, setImages] = useState<ImageAsset[]>([]);
  const [uploading, setUploading] = useState(false);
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
  return (
    <>
      <label>
        Import opening image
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
              setImages(await api<ImageAsset[]>(endpoint));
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
        Opening frame
        <select
          aria-label="Opening frame"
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
          alt="Selected opening frame"
        />
      )}
      <LoraControls strength={strength} onStrength={onStrength} />
    </>
  );
}
export function LoraControls({
  strength,
  onStrength,
}: {
  strength: number | null;
  onStrength: (value: number | null) => void;
}) {
  return (
    <>
      <label>
        LoRA
        <select
          aria-label="LoRA"
          value={strength === null ? "none" : "lightx2v"}
          onChange={(e) => onStrength(e.target.value === "none" ? null : 1)}
        >
          <option value="lightx2v">Lightx2v · high + low noise</option>
          <option value="none">None</option>
        </select>
      </label>
      {strength !== null && (
        <>
          <label>
            LoRA strength
            <input
              type="number"
              min={0}
              max={2}
              step="any"
              required
              value={strength}
              onChange={(e) => onStrength(Number(e.target.value))}
            />
          </label>
          <p className="lora-files">
            {openingProfile.loras.map((lora) => lora.file).join(" · ")}
          </p>
        </>
      )}
    </>
  );
}
