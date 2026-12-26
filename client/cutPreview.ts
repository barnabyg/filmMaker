import { cutTimeline, type Cut } from "../shared/film.ts";

export function cutPreview(cut?: Cut) {
  const spans =
    cut && new Map(cutTimeline(cut).map((span, i) => [cut.takeIds[i], span]));
  return (id: string, thumbnail = false) => {
    const url = `/api/takes/${id}/media`;
    const span = spans?.get(id);
    if (!span || !cut || !(span.sourceStart || span.tail))
      return thumbnail ? `${url}#t=0.01` : url;
    const { fps } = cut.settings;
    return `${url}?preview=${cut.id}#t=${span.sourceStart / fps},${span.sourceEnd / fps}`;
  };
}
