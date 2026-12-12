type LogoProps = {
  size?: number;
};

/**
 * Sharp architectural mark: a navy tile with a white interlocking N and a
 * single academic-blue rule. Drawn as SVG so it stays crisp at every size.
 */
export function Logo({ size = 34 }: LogoProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 34 34"
    >
      <rect width="34" height="34" rx="9" style={{ fill: "var(--logo-tile)" }} />
      <path
        d="M8.5 25.5V8.5h3.4L22 20.2V8.5h4v17h-3.3L11.8 13.8v11.7H8.5Z"
        fill="#FFFFFF"
      />
      <rect x="8.5" y="26.5" width="17" height="2" rx="1" style={{ fill: "var(--accent)" }} />
    </svg>
  );
}
