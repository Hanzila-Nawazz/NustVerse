import { api, ApiError } from "./api";
import type { DraftInput, MetadataInput, RevisionInput, UploadTarget } from "./api-types";

type UploadedFile = Pick<UploadTarget, "file_id" | "session_id" | "expires_at">;

export type PendingContribution = {
  id: string;
  revision: string;
  idempotencyKey: string;
  metadata: MetadataInput;
  files: UploadedFile[];
  course: string;
  type: string;
  source: string;
};

export class ContributionUpload {
  private resourceId?: string;
  private revisionId?: string;
  private readonly uploads: { target: UploadTarget; sent: boolean }[] = [];
  private readonly idempotencyKey = crypto.randomUUID();

  constructor(private readonly draft: DraftInput, private readonly revision: RevisionInput,
    private readonly files: File[], private readonly receipt: Pick<PendingContribution, "course" | "type" | "source">,
    private readonly existing?: { id: string; keepRevision?: string }) {}

  async sendFiles(signal: AbortSignal, onProgress: (message: string) => void): Promise<PendingContribution> {
    onProgress("Saving draft…");
    if (!this.resourceId) {
      const resource = this.existing
        ? await api.updateDraft(this.existing.id, this.draft, signal)
        : await api.createDraft(this.draft, signal);
      this.resourceId = resource.id;
    }
    this.revisionId ??= this.existing?.keepRevision ??
      (await api.createRevision(this.resourceId, this.revision, signal)).id;
    const path = `/resources/${this.resourceId}/revisions/${this.revisionId}`;
    for (const [index, file] of this.files.entries()) {
      let fileUpload: (typeof this.uploads)[number] | undefined = this.uploads[index];
      if (fileUpload?.sent) continue;
      onProgress(`Uploading file ${index + 1} of ${this.files.length}…`);
      if (fileUpload && Date.parse(fileUpload.target.expires_at) <= Date.now()) {
        await api.removeFile(path, fileUpload.target.file_id, signal);
        delete this.uploads[index];
        fileUpload = undefined;
      }
      if (!fileUpload) {
        const target = await api.uploadUrl(path, {
          slot: index + 1, original_name: file.name.trim(), byte_size: file.size,
          content_type: file.type.length <= 150 && /^[\w.+-]+\/[\w.+-]+$/.test(file.type)
            ? file.type : undefined,
        }, signal);
        fileUpload = { target, sent: false };
        this.uploads[index] = fileUpload;
      }
      await api.uploadFile(fileUpload.target, file, signal);
      fileUpload.sent = true;
    }
    return {
      id: this.resourceId, revision: this.revisionId, idempotencyKey: this.idempotencyKey,
      metadata: { title: this.draft.title, description: this.draft.description, tag_ids: this.draft.tag_ids },
      files: this.uploads.map(({ target: { file_id, session_id, expires_at } }) => ({ file_id, session_id, expires_at })),
      ...this.receipt,
    };
  }
}

export function pendingContributionKey(user: string) {
  return `nustverse.pending-upload.${user}`;
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function finalizeContribution(
  job: PendingContribution, signal: AbortSignal,
  onProgress: (message: string) => void,
) {
  const path = `/resources/${job.id}/revisions/${job.revision}`;
  const resource = await api.manage(job.id, signal);
  if (resource.status !== "draft" &&
      (resource.status !== "changes_requested" || resource.current_revision?.id === job.revision)) {
    return api.submit(job.id, job.revision, job.idempotencyKey, signal);
  }
  if (job.files.length) {
    const expires = Math.max(...job.files.map((file) => Date.parse(file.expires_at))) + 2000;
    const remaining = expires - Date.now();
    if (remaining > 0) {
      onProgress(`Files uploaded. Finalization starts after the signed links expire at ${new Date(expires).toLocaleTimeString()}. Keep this tab open or return to this page in the same tab.`);
      await wait(remaining, signal);
    }
    onProgress("Finalizing uploaded files…");
    for (const file of job.files) {
      for (let attempt = 0; ; attempt += 1) {
        try {
          await api.completeFile(path, file, signal);
          break;
        } catch (error) {
          if (!(error instanceof ApiError) || error.code !== "upload_not_finalized" || attempt >= 3) throw error;
          await wait(5000, signal);
        }
      }
    }
  }
  onProgress("Submitting for review…");
  // The draft endpoint accepts both editable states and preserves offering and type.
  await api.updateDraft(job.id, job.metadata, signal);
  return api.submit(job.id, job.revision, job.idempotencyKey, signal);
}
