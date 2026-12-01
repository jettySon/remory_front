export function LaunchSplash({
  theme,
  label = 'Remory',
}: {
  theme?: 'light' | 'dark';
  label?: string;
}) {
  return (
    <div className="launch-splash" data-splash-theme={theme} role="status" aria-label={label}>
      <div className="launch-splash__content" aria-hidden="true">
        <div className="launch-splash__scene">
          <span className="launch-splash__star launch-splash__star--rose" />
          <span className="launch-splash__star launch-splash__star--peach" />
          <img src="/mascot.svg" alt="" width="420" height="360" fetchPriority="high" />
        </div>
        <div className="launch-splash__wordmark">remory<span>.</span></div>
        <div className="launch-splash__tagline" lang="en">Little by little.</div>
        <div className="launch-splash__spinner" />
      </div>
    </div>
  );
}
