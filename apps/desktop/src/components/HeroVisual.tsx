/** Decorative only: an abstract report surface built from CSS and one inline SVG, so the
 * hero carries no bitmap and nothing here is mistaken for real audit data. */
export function HeroVisual(): React.JSX.Element {
  return (
    <figure className="visual" aria-hidden="true">
      <span className="visual__glow visual__glow--a" />
      <span className="visual__glow visual__glow--b" />

      <div className="visual__window">
        <div className="visual__chrome">
          <span className="visual__dot" />
          <span className="visual__dot" />
          <span className="visual__dot" />
          <span className="visual__url" />
        </div>
        <div className="visual__body">
          <div className="visual__bars">
            <div className="visual__stat">
              <span />
              <b />
            </div>
            <div className="visual__stat">
              <span />
              <b />
            </div>
            <div className="visual__stat">
              <span />
              <b />
            </div>
          </div>
          <div className="visual__chart">
            <svg viewBox="0 0 220 46" preserveAspectRatio="none">
              <path
                d="M0 36 L34 28 L68 32 L102 18 L136 22 L170 10 L220 14"
                fill="none"
                stroke="#3a5bd9"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M0 36 L34 28 L68 32 L102 18 L136 22 L170 10 L220 14 L220 46 L0 46 Z"
                fill="#3a5bd9"
                opacity="0.07"
              />
            </svg>
          </div>
          <div className="visual__lines">
            <i />
            <i />
            <i />
          </div>
        </div>
      </div>

      <div className="visual__card">
        <small>HTTP</small>
        <strong>200</strong>
        <span className="visual__pill">Завершён</span>
      </div>
    </figure>
  );
}
