export type TabDef = { key: string; label: string; count?: number };

/**
 * Tabs — the Command Center tab bar. VRL motif: uppercase tracked labels, a cyan
 * active indicator, and navy count pills. Scrolls horizontally on narrow screens.
 */
export function Tabs({
  tabs,
  active,
  onSelect,
}: {
  tabs: TabDef[];
  active: string;
  onSelect: (key: string) => void;
}) {
  return (
    <div className="tabbar" role="tablist" aria-label="Command Center sections">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={active === t.key}
          className={`tab ${active === t.key ? "active" : ""}`.trim()}
          onClick={() => onSelect(t.key)}
        >
          <span className="tab-lbl">{t.label}</span>
          {typeof t.count === "number" && t.count > 0 && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
