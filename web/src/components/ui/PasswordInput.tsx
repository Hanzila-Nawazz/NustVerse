"use client";

import { useState, type ComponentPropsWithoutRef } from "react";
import { Icon } from "./Icon";
import formStyles from "./form.module.css";
import styles from "./PasswordInput.module.css";

/** Password field with an eye button that shows or hides what was typed. */
export function PasswordInput({ id, ...input }: Omit<ComponentPropsWithoutRef<"input">, "type" | "className"> & { id: string }) {
  const [visible, setVisible] = useState(false);
  const label = visible ? "Hide password" : "Show password";
  return (
    <div className={styles.wrap}>
      <input {...input} id={id} className={`${formStyles.input} ${styles.input}`} type={visible ? "text" : "password"}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button type="button" className={styles.toggle} data-explain="auth.showPassword" aria-label={label} title={label} aria-controls={id}
        onMouseDown={(event) => event.preventDefault()} onClick={() => setVisible((value) => !value)}>
        <Icon name={visible ? "eyeOff" : "eye"} size={20} />
      </button>
    </div>
  );
}
