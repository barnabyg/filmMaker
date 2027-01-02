const tabs = [
  "Export",
  "Retakes",
  "Compare & trim",
  "Picture",
  "Audio",
  "Repairs",
] as const;
export type ReviewTab = (typeof tabs)[number];

export function ReviewTabs({
  active,
  select,
}: {
  active: ReviewTab;
  select: (tab: ReviewTab) => void;
}) {
  return (
    <div className="review-tabs" role="tablist" aria-label="Review tools">
      {tabs.map((tab, index) => (
        <button
          key={tab}
          id={tab === "Export" ? "review-export" : undefined}
          type="button"
          role="tab"
          aria-controls="review-panel"
          aria-selected={tab === active}
          tabIndex={tab === active ? 0 : -1}
          onClick={() => select(tab)}
          onKeyDown={(event) => {
            const next = new Map([
              ["ArrowRight", (index + 1) % tabs.length],
              ["ArrowLeft", (index + tabs.length - 1) % tabs.length],
              ["Home", 0],
              ["End", tabs.length - 1],
            ]).get(event.key);
            if (next === undefined) return;
            event.preventDefault();
            select(tabs[next]);
            event.currentTarget.parentElement
              ?.querySelectorAll("button")
              [next].focus();
          }}
        >
          {tab}
        </button>
      ))}
    </div>
  );
}
