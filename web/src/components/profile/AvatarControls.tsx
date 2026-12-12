"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ApiError, api, avatarContentTypes, avatarMaxBytes, errorMessage } from "@/lib/api";
import type { Profile } from "@/lib/api-types";
import { Icon } from "@/components/ui/Icon";
import styles from "./ProfileIdentity.module.css";

function photoError(error: unknown) {
  // A missing route means this API build has no avatar storage yet.
  if (error instanceof ApiError && (error.status === 404 || error.status === 405 || error.code === "not_found")) {
    return "Photo upload is not available on this server yet.";
  }
  return errorMessage(error);
}

/**
 * Photo upload and removal for the profile card. Checks type and size
 * before sending, shows a preview while the upload runs, and hands the
 * updated profile back so the card and header can refresh.
 */
export function useAvatarControls(avatarUrl: string | null | undefined, onChange: (profile: Profile) => void) {
  const inputId = useId();
  const statusId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string>();
  const [busy, setBusy] = useState<"upload" | "remove">();
  const [message, setMessage] = useState<{ tone: "error" | "status"; text: string }>();

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function upload(file: File) {
    setMessage(undefined);
    if (!(avatarContentTypes as readonly string[]).includes(file.type)) {
      setMessage({ tone: "error", text: errorMessage(new ApiError(0, "avatar_type")) });
      return;
    }
    if (file.size < 1 || file.size > avatarMaxBytes) {
      setMessage({ tone: "error", text: errorMessage(new ApiError(0, "avatar_too_large")) });
      return;
    }
    setPreview(URL.createObjectURL(file));
    setBusy("upload");
    try {
      onChange(await api.uploadAvatar(file));
      setMessage({ tone: "status", text: "Photo updated." });
    } catch (error) {
      setMessage({ tone: "error", text: photoError(error) });
    } finally {
      setPreview(undefined);
      setBusy(undefined);
    }
  }

  async function remove() {
    setMessage(undefined);
    setBusy("remove");
    try {
      onChange(await api.removeAvatar());
      setMessage({ tone: "status", text: "Photo removed." });
    } catch (error) {
      setMessage({ tone: "error", text: photoError(error) });
    } finally {
      setBusy(undefined);
    }
  }

  const actions = (
    <>
      <input ref={input} id={inputId} type="file" className="srOnly" accept={avatarContentTypes.join(",")}
        aria-describedby={statusId} disabled={!!busy}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void upload(file);
        }} />
      <div className={styles.photoButtons}>
        <button type="button" className={styles.photoButton} data-explain="profile.photoChange" disabled={!!busy} onClick={() => input.current?.click()}>
          <Icon name="camera" size={16} /> {avatarUrl ? "Change photo" : "Add photo"}
        </button>
        {avatarUrl ? (
          <button type="button" className={`${styles.photoButton} ${styles.photoRemove}`} data-explain="profile.photoRemove" disabled={!!busy}
            onClick={() => void remove()}>
            <Icon name="trash" size={16} /> Remove
          </button>
        ) : null}
      </div>
      <p id={statusId} data-explain="profile.photoStatus" className={message?.tone === "error" ? styles.photoError : styles.photoHint}
        role={message?.tone === "error" ? "alert" : "status"}>
        {busy === "upload" ? "Uploading photo…" : busy === "remove" ? "Removing photo…"
          : message?.text ?? "JPEG, PNG or WebP, up to 2 MB."}
      </p>
    </>
  );

  return { src: preview ?? avatarUrl, busy: !!busy, actions };
}
