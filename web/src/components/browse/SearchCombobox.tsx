"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorMessage } from "@/lib/api";
import type { SearchSuggestion } from "@/lib/api-types";
import { useSession } from "@/lib/session";
import { suggestionHref } from "@/lib/student";
import styles from "./SearchCombobox.module.css";

export function SearchCombobox({ id, initial = "", className, placeholder }: {
  id: string; initial?: string; className: string; placeholder: string;
}) {
  const user = useSession();
  const router = useRouter();
  const listId = useId();
  const [value, setValue] = useState(initial);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState<{ q: string; user: string; items: SearchSuggestion[]; error?: string }>();
  const q = value.trim();
  const canSuggest = Boolean(user && q.length >= 2);
  const response = result?.q === q && result?.user === user ? result : undefined;
  const items = response?.items ?? [];
  const expanded = open && items.length > 0;

  useEffect(() => {
    if (!user || !open || q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.suggestions(q, controller.signal)
        .then(({ items }) => {
          if (!controller.signal.aborted) setResult({ user, q, items });
        }).catch((error) => {
          if (!controller.signal.aborted) setResult({ user, q, items: [], error: errorMessage(error) });
        });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, q, user]);

  function select(item: SearchSuggestion) {
    setOpen(false);
    setActive(-1);
    setValue(item.label.slice(0, 200));
    setResult(undefined);
    router.push(suggestionHref(item));
  }

  return (
    <div className={styles.control}>
      <input id={id} className={className} type="search" name="q" value={value}
        maxLength={200} placeholder={placeholder} autoComplete="off" spellCheck={false}
        role="combobox" aria-autocomplete="list" aria-expanded={expanded} aria-controls={listId}
        aria-activedescendant={expanded && items[active] ? `${listId}-${active}` : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => { setOpen(false); setActive(-1); }}
        onChange={(event) => { setValue(event.target.value); setOpen(true); setActive(-1); }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open && canSuggest) {
            event.preventDefault();
            setOpen(false);
            setActive(-1);
          } else if (event.key === "Enter" && expanded && items[active]) {
            event.preventDefault();
            select(items[active]);
          } else if (canSuggest && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
            if (items.length) {
              const step = event.key === "ArrowDown" ? 1 : -1;
              const next = active < 0 ? (step === 1 ? 0 : items.length - 1) : (active + step + items.length) % items.length;
              setActive(next);
              document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
            }
          }
        }} />
      <ul id={listId} role="listbox" aria-label="Search suggestions" className={styles.popup} data-explain="browse.suggestions" hidden={!expanded}>
        {items.map((item, index) => (
          <li key={`${item.kind}-${item.id}`} id={`${listId}-${index}`} role="option"
            aria-selected={active === index} onMouseDown={(event) => event.preventDefault()}
            onClick={() => select(item)}>
            {item.label}
          </li>
        ))}
      </ul>
      {open && canSuggest && !expanded ? (
        <p className={styles.popup} data-explain="browse.suggestions" role="status">{response?.error ?? (response ? "No suggestions." : "Loading suggestions…")}</p>
      ) : null}
    </div>
  );
}
