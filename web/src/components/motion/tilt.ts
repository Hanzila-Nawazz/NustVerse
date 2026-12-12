// Pointer tilt for cards. Writes CSS variables directly so React does not
// re-render on every move. CSS decides whether to use them (reduced motion
// and coarse pointers ignore the tilt).
export const tilt = {
  onPointerMove(event: React.PointerEvent<HTMLElement>) {
    if (event.pointerType !== "mouse") return;
    const element = event.currentTarget;
    const box = element.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    element.style.setProperty("--rx", `${(-y * 6).toFixed(2)}deg`);
    element.style.setProperty("--ry", `${(x * 8).toFixed(2)}deg`);
    element.style.setProperty("--gx", `${((x + 0.5) * 100).toFixed(1)}%`);
    element.style.setProperty("--gy", `${((y + 0.5) * 100).toFixed(1)}%`);
  },
  onPointerLeave(event: React.PointerEvent<HTMLElement>) {
    const element = event.currentTarget;
    element.style.removeProperty("--rx");
    element.style.removeProperty("--ry");
  },
};
