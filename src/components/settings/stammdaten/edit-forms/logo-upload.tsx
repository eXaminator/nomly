"use client";

import * as React from "react";
import { Loader2, Store, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";

type Props = {
  logoPath: string | null;
  onChange: (path: string | null) => void;
};

/**
 * Optional store logo: uploads to `/api/v1/photos?kind=logo` (stored small,
 * transparency kept) and hands the resulting path to the form. Nothing is
 * written to the supermarket until the form is saved.
 */
export function LogoUpload({ logoPath, onChange }: Props) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleFile(file: File) {
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.set("photo", file);
      const res = await fetch("/api/v1/photos?kind=logo", {
        method: "POST",
        body: form,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { path: string };
      onChange(data.path);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload fehlgeschlagen");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <div className="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius)] border border-[var(--color-border)] bg-white p-2">
        {uploading ? (
          <Loader2 className="size-6 animate-spin text-neutral-400" />
        ) : logoPath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/v1/${logoPath}`}
            alt="Logo"
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <Store className="size-6 text-neutral-400" />
        )}
      </div>
      <div className="flex flex-col items-start gap-1.5">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            // Reset so picking the same file again still triggers onChange.
            e.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
        >
          <Upload className="size-4" />
          {logoPath ? "Anderes Logo wählen" : "Logo hochladen"}
        </Button>
        {logoPath ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange(null);
              setError(null);
            }}
            disabled={uploading}
          >
            <X className="size-4" />
            Logo entfernen
          </Button>
        ) : null}
        {error ? (
          <p className="text-xs text-[var(--color-danger)]">{error}</p>
        ) : null}
      </div>
    </div>
  );
}
