import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Component, Mount } from "effect/ui";

async function prepareSquareAvatarBytes(file: File): Promise<{ bytes: Uint8Array; contentType: string }> {
  const isGif = file.type === "image/gif" || file.name.toLowerCase().endsWith(".gif");
  if (isGif && file.size <= 2 * 1024 * 1024) {
    return { bytes: new Uint8Array(await file.arrayBuffer()), contentType: "image/gif" };
  }
  const bmp = await createImageBitmap(file);
  try {
    const side = Math.min(bmp.width, bmp.height);
    const sx = Math.floor((bmp.width - side) / 2);
    const sy = Math.floor((bmp.height - side) / 2);
    const target = Math.min(320, Math.max(128, side));
    const canvas = document.createElement("canvas");
    canvas.width = target;
    canvas.height = target;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return { bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.type || "image/png" };
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, sx, sy, side, side, 0, 0, target, target);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), "image/webp", 0.9);
    }).then(
      (b) =>
        b ||
        new Promise<Blob | null>((resolve) => {
          canvas.toBlob((p) => resolve(p), "image/png");
        })
    );
    if (!blob) {
      return { bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.type || "image/png" };
    }
    return { bytes: new Uint8Array(await blob.arrayBuffer()), contentType: blob.type || "image/png" };
  } finally {
    bmp.close();
  }
}

function syncAvatarDom(avatarUrl: string) {
  const imgs = document.querySelectorAll<HTMLImageElement>("[data-profile-avatar-img]");
  const fallbacks = document.querySelectorAll<HTMLElement>("[data-profile-avatar-initials]");
  const removeBtns = document.querySelectorAll<HTMLButtonElement>("[data-avatar-remove]");
  const hasPhoto = Boolean(avatarUrl);
  for (const img of imgs) {
    if (hasPhoto) {
      img.src = avatarUrl;
      img.hidden = false;
    } else {
      img.removeAttribute("src");
      img.hidden = true;
    }
  }
  for (const fb of fallbacks) {
    fb.hidden = hasPhoto;
  }
  for (const btn of removeBtns) {
    btn.hidden = !hasPhoto;
  }
}

export const AvatarUploadMount = Mount.make(
  "AvatarUploadMount",
  { args: { initialUrl: Schema.String } },
  (root: HTMLElement, args) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const cleanups: Array<() => void> = [];
        const fileInput = root.querySelector<HTMLInputElement>("[data-avatar-file]");
        const uploadBtn = root.querySelector<HTMLButtonElement>("[data-avatar-trigger]");
        const removeBtn = root.querySelector<HTMLButtonElement>("[data-avatar-remove]");
        const statusEl = root.querySelector<HTMLElement>("[data-avatar-status]");
        const dropZone = root.querySelector<HTMLElement>("[data-avatar-drop]");

        const setStatus = (msg: string, isErr = false) => {
          if (!statusEl) {return;}
          statusEl.textContent = msg;
          statusEl.className = isErr
            ? "text-[11px] font-mono text-[var(--sp-danger)]"
            : "text-[11px] font-mono text-[var(--sp-text-muted)]";
        };

        const handleFile = async (file: File | null) => {
          if (!file) {return;}
          if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
            setStatus("Use PNG, JPEG, WebP, or GIF.", true);
            return;
          }
          if (uploadBtn) {uploadBtn.disabled = true;}
          setStatus("Uploading photo…");
          try {
            const prepared = await prepareSquareAvatarBytes(file);
            if (prepared.bytes.length > 2 * 1024 * 1024) {
              setStatus("Image is larger than 2 MB.", true);
              return;
            }
            const res = await fetch("/api/profile/avatar", {
              method: "POST",
              credentials: "same-origin",
              headers: { "content-type": prepared.contentType },
              body: prepared.bytes.buffer as ArrayBuffer,
            });
            const data = (await res.json().catch(() => ({}))) as { ok?: boolean; avatarUrl?: string; error?: string };
            if (!res.ok || !data.ok || !data.avatarUrl) {
              setStatus(data.error || "Upload failed.", true);
              return;
            }
            syncAvatarDom(data.avatarUrl);
            setStatus("Photo saved.");
          } catch (err) {
            setStatus(String(err), true);
          } finally {
            if (uploadBtn) {uploadBtn.disabled = false;}
            if (fileInput) {fileInput.value = "";}
          }
        };

        if (args.initialUrl) {
          syncAvatarDom(args.initialUrl);
        }

        if (uploadBtn && fileInput) {
          const onTrigger = () => fileInput.click();
          uploadBtn.addEventListener("click", onTrigger);
          cleanups.push(() => uploadBtn.removeEventListener("click", onTrigger));
        }

        if (fileInput) {
          const onChange = () => {
            const file = fileInput.files?.[0] || null;
            void handleFile(file);
          };
          fileInput.addEventListener("change", onChange);
          cleanups.push(() => fileInput.removeEventListener("change", onChange));
        }

        if (removeBtn) {
          const doRemove = async () => {
            removeBtn.disabled = true;
            setStatus("Removing photo…");
            try {
              const res = await fetch("/api/profile/avatar", {
                method: "DELETE",
                credentials: "same-origin",
              });
              const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
              if (!res.ok || !data.ok) {
                setStatus(data.error || "Remove failed.", true);
                return;
              }
              syncAvatarDom("");
              setStatus("Photo removed.");
            } catch (err) {
              setStatus(String(err), true);
            } finally {
              removeBtn.disabled = false;
            }
          };
          const onRemove = () => {
            void doRemove();
          };
          removeBtn.addEventListener("click", onRemove);
          cleanups.push(() => removeBtn.removeEventListener("click", onRemove));
        }

        if (dropZone) {
          const onDragOver = (ev: DragEvent) => {
            ev.preventDefault();
            dropZone.setAttribute("data-drag-active", "true");
          };
          const onDragLeave = () => {
            dropZone.removeAttribute("data-drag-active");
          };
          const onDrop = (ev: DragEvent) => {
            ev.preventDefault();
            dropZone.removeAttribute("data-drag-active");
            const file = ev.dataTransfer?.files?.[0] || null;
            void handleFile(file);
          };
          dropZone.addEventListener("dragover", onDragOver);
          dropZone.addEventListener("dragleave", onDragLeave);
          dropZone.addEventListener("drop", onDrop);
          cleanups.push(() => {
            dropZone.removeEventListener("dragover", onDragOver);
            dropZone.removeEventListener("dragleave", onDragLeave);
            dropZone.removeEventListener("drop", onDrop);
          });
        }

        return () => {
          for (const fn of cleanups) {fn();}
        };
      }),
      (stop) => Effect.sync(stop)
    ).pipe(Effect.as(Component.noop))
);
