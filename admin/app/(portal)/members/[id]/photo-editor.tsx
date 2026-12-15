"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { initials } from "@/lib/format";
import { ConfirmButton } from "@/components/confirm-button";
import { removeMemberPhoto, setMemberPhoto, type PhotoResult } from "./photo-actions";

const MAX_SIDE = 800;

/** Shrinks a picked image to at most 800px on its long side, as a JPEG,
 * honoring the photo's own rotation. Same size the app uploads. */
async function toAvatarJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#ffffff"; // transparent PNGs get a white background, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no blob"))), "image/jpeg", 0.85),
  );
}

/** The member page's header identity: their photo (click to add or change)
 * beside whatever the page passes in, with the photo controls under it. */
export function PhotoEditor({
  id,
  name,
  url,
  children,
}: {
  id: string;
  name: string;
  url: string | null;
  children: React.ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [preview, setPreview] = useState<string | null>(null);
  const [result, setResult] = useState<PhotoResult>({});
  const first = name.split(" ")[0];
  const shown = preview ?? (url || null);

  const pick = () => input.current?.click();

  const onFile = (file: File | undefined) => {
    if (!file) return;
    setResult({});
    start(async () => {
      let jpeg: Blob;
      try {
        jpeg = await toAvatarJpeg(file);
      } catch {
        setResult({ error: "That file couldn't be read as a photo. Try a JPEG or PNG." });
        return;
      }
      const local = URL.createObjectURL(jpeg);
      setPreview(local);
      const form = new FormData();
      form.set("photo", jpeg, "avatar.jpg");
      const res = await setMemberPhoto(id, form);
      setResult(res);
      if (res.error) setPreview(null);
      router.refresh();
    });
    if (input.current) input.current.value = "";
  };

  return (
    <div className="who photo-editor">
      <button
        type="button"
        className={`avatar avatar-lg photo-editor-face${pending ? " is-busy" : ""}`}
        onClick={pick}
        disabled={pending}
        aria-label={shown ? `Change ${first}'s photo` : `Add a photo for ${first}`}
        title={shown ? "Change photo" : "Add photo"}
      >
        {shown ? <img src={shown} alt="" /> : initials(name)}
        <span className="photo-editor-scrim" aria-hidden="true">
          {pending ? "Saving…" : shown ? "Change" : "Add"}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/heic,image/heif,image/webp"
        hidden
        onChange={(e) => onFile(e.target.files?.[0])}
      />
      <div className="photo-editor-body">
        {children}
        <div className="photo-editor-actions">
          <button type="button" className="btn btn-quiet btn-sm" onClick={pick} disabled={pending}>
            {pending ? "Saving photo…" : shown ? "Change photo" : "Add photo"}
          </button>
          {shown && !pending && (
            <ConfirmButton
              className="btn btn-quiet btn-sm"
              title={`Remove ${first}'s photo?`}
              body={`Their initials show instead, in the app and here. ${first} can add a photo again from the app.`}
              confirmLabel="Remove photo"
              action={async () => {
                const res = await removeMemberPhoto(id);
                setResult(res);
                if (!res.error) setPreview(null);
                router.refresh();
              }}
            >
              Remove photo
            </ConfirmButton>
          )}
          <span aria-live="polite" className="photo-editor-status small">
            {result.error && <span className="photo-editor-error">{result.error}</span>}
            {result.ok && <span className="muted">{result.ok}</span>}
          </span>
        </div>
      </div>
    </div>
  );
}
