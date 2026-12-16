import type { messages } from "@/lib/i18n";

export type NavigationProps = {
  onAdd?: () => void;
  labels: typeof messages.ru;
  diary: boolean;
  onToday: () => void;
  onDiary: () => void;
  onMore: () => void;
};

export function Navigation({ labels, diary, onToday, onDiary, onMore, onAdd }: NavigationProps) {
  const actions = [
    { label: labels.today, active: !diary, click: onToday, path: "M3 10 12 3l9 7v11h-7v-7h-4v7H3Z" },
    { label: labels.diary, active: diary, click: onDiary, path: "M5 3h15v18H5z M3 8h4 M3 16h4 M10 8h6 M10 12h6" },
    ...(onAdd ? [{ label: labels.add, active: false, click: onAdd, path: "M12 4v16M4 12h16" }] : []),
    { label: labels.more, active: false, click: onMore, path: "M4 12h1m6 0h1m6 0h1" },
  ];

  return (
    <nav className="app-nav" aria-label={labels.navigation}>
      {actions.map(action => (
        <button
          key={action.label}
          aria-current={action.active ? "page" : undefined}
          aria-haspopup={action.click === onMore || action.click === onAdd ? "dialog" : undefined}
          onClick={action.click}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth={action.click === onMore ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={action.path} />
          </svg>
          {action.label}
        </button>
      ))}
    </nav>
  );
}
