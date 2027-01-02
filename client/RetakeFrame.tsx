import { useState } from "react";
import "./retakes.css";

export function RetakeFrame({ shot, src }: { shot: number; src: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <small>Frame unavailable</small>
  ) : (
    <video
      tabIndex={-1}
      muted
      preload="metadata"
      src={src}
      aria-label={`Shot ${shot} frame`}
      onError={() => setFailed(true)}
    >
      <track kind="captions" />
    </video>
  );
}
