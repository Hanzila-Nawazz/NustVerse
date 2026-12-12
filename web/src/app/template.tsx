// Re-mounted on every navigation, so each page gets a short enter animation.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="pageEnter">{children}</div>;
}
