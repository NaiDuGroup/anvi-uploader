"use client";

import { useState } from "react";
import type { CustomerFile } from "@/lib/shop/account/accountRules";
import { accountFileHasThumb, fileExt } from "@/lib/shop/account/homeRules";
import { FileIcon } from "../ShopIcons";

/** A picture only its owner may load (the session cookie); `onFail` when it does not come. */
function PrivateImg({ src, alt, className, onFail }: { src: string; alt: string; className: string; onFail: () => void }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- private, never through the image optimizer
    <img
      // A picture that failed before the page woke up fires no `error` for React.
      ref={(el) => {
        if (el?.complete && el.naturalWidth === 0) onFail();
      }}
      src={src}
      alt={alt}
      decoding="async"
      loading="lazy"
      onError={onFail}
      className={className}
    />
  );
}

/** A stored file as a picture (the owner's thumbnail route), else a tile with its type. */
export function AccountFileThumb({ file, className = "" }: { file: Pick<CustomerFile, "id" | "key" | "sizeBytes">; className?: string }) {
  const [failed, setFailed] = useState(false);
  const box = `overflow-hidden border-[1.5px] border-(--line) ${className}`;
  if (failed || !accountFileHasThumb(file)) {
    return (
      <span aria-hidden className={`flex flex-col items-center justify-center gap-0.5 bg-(--soft) text-(--muted2) ${box}`}>
        <FileIcon size={20} />
        <span className="text-[11px] font-bold uppercase">{fileExt(file.key)}</span>
      </span>
    );
  }
  return (
    <span className={`block bg-white ${box}`}>
      <PrivateImg src={`/api/shop/account/files/${file.id}/thumb`} alt="" className="h-full w-full object-contain" onFail={() => setFailed(true)} />
    </span>
  );
}

/** The logo saved in the account's «Datele tale»; nothing when its file is gone. */
export function AccountBrandLogo({ alt }: { alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <PrivateImg
      src="/api/shop/account/studio-fields/logo"
      alt={alt}
      className="h-[52px] w-[52px] rounded-[14px] border-[1.5px] border-(--line) bg-white object-contain p-1"
      onFail={() => setFailed(true)}
    />
  );
}
