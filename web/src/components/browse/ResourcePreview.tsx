"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { ResourceFile, SignedDownload } from "@/lib/api-types";
import { previewType } from "@/lib/student";
import { surface } from "@/components/surface/Surface";
import styles from "./ResourceDetailDrawer.module.css";

export function ResourcePreview({ resourceId, files }: { resourceId: string; files: ResourceFile[] }) {
  const available = files.filter((file) => previewType(file.detected_format));
  const [selected, setSelected] = useState<string>();
  const [retry, setRetry] = useState(0);
  const [preview, setPreview] = useState<{ file: string; signed?: SignedDownload; error?: string }>();
  const file = available.find((item) => item.id === selected);
  const current = preview?.file === selected ? preview : undefined;

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    let expiry: ReturnType<typeof setTimeout> | undefined;
    api.download(resourceId, selected, "inline", controller.signal).then((signed) => {
      if (controller.signal.aborted) return;
      setPreview({ file: selected, signed });
      expiry = setTimeout(() => {
        setPreview({ file: selected, error: "The preview link expired. Reopen it to continue." });
      }, Math.max(0, Date.parse(signed.expires_at) - Date.now()));
    }).catch((error) => {
      if (!controller.signal.aborted) setPreview({ file: selected, error: errorMessage(error) });
    });
    return () => { controller.abort(); clearTimeout(expiry); };
  }, [resourceId, selected, retry]);

  if (!available.length) return null;
  return (
    <section className={styles.section} data-explain="drawer.preview" aria-labelledby="drawer-preview">
      <h3 id="drawer-preview">Preview</h3>
      <div className={styles.buttons}>
        {available.map((item) => (
          <button key={item.id} type="button" data-explain="drawer.previewButton" aria-pressed={selected === item.id}
            className={`${surface.secondary} ${surface.small}`}
            onClick={() => {
              setPreview(undefined);
              setSelected(item.id);
              setRetry((value) => value + 1);
            }}>
            Preview {item.original_name}
          </button>
        ))}
      </div>
      {file && !current ? <p role="status">Loading preview…</p> : null}
      {current?.error ? <p className={surface.error} data-explain="drawer.previewError" role="alert">{current.error}</p> : null}
      {file && current?.signed ? previewType(file.detected_format) === "pdf" ? (
        <iframe className={styles.pdfPreview} data-explain="drawer.previewFrame" title={`Preview of ${file.original_name}`}
          src={current.signed.url} referrerPolicy="no-referrer" />
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element -- Short-lived private URLs must bypass the image optimizer. */
        <img className={styles.imagePreview} data-explain="drawer.previewFrame" src={current.signed.url} alt={`Preview of ${file.original_name}`}
          referrerPolicy="no-referrer" onError={() => setPreview({
            file: file.id, error: "Could not display this image. Try reopening the preview or downloading the file.",
          })} />
      ) : null}
    </section>
  );
}
