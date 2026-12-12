import { useRef, type MouseEvent, type PointerEvent } from "react";

/**
 * Closes a modal dialog when its backdrop is clicked. The press must also start on the backdrop,
 * so dragging a text selection out of the panel does not close it.
 */
export function useBackdropClose(onClose: () => void) {
  const pressed = useRef(false);
  return {
    onPointerDown: (event: PointerEvent<HTMLDialogElement>) => { pressed.current = event.target === event.currentTarget; },
    onClick: (event: MouseEvent<HTMLDialogElement>) => {
      if (pressed.current && event.target === event.currentTarget) onClose();
      pressed.current = false;
    },
  };
}

const controls = "a, button, input, select, textarea, label, summary, dialog";

/**
 * Makes a whole row open its item for mouse and touch. Links and buttons inside the row keep their own
 * action, and the row's title or action button stays the way in for keyboards and screen readers.
 */
export function openFromRow(event: MouseEvent<HTMLElement>, open: () => void) {
  if (event.target instanceof Element && event.target.closest(controls)) return;
  if (window.getSelection()?.toString()) return;
  open();
}
