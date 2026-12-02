"use client";

import * as React from "react";
import { Link as LinkIcon, Loader2, Store, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Props = {
  logoPath: string | null;
  onChange: (path: string | null) => void;
};

/**
 * Optional store logo: a file upload or an image URL, both stored by
 * `/api/v1/photos?kind=logo` (small, transparency kept); the resulting path
 * goes to the form. Nothing is written to the supermarket until it is saved.
 */
export function LogoUpload({ logoPath, onChange }: Props) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [url, setUrl] = React.useState("");

  async function upload(init: RequestInit) {
    setError(null);
    setUploading(true);
    try {
      const res = await fetch("/api/v1/photos?kind=logo", {
        method: "POST",
        ...init,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { path: string };
      onChange(data.path);
      setUrl("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload fehlgeschlagen");
    } finally {
      setUploading(false);
    }
  }

  function handleFile(file: File) {
    const form = new FormData();
    form.set("photo", file);
    void upload({ body: form });
  }

  function handleUrl() {
    const trimmed = url.trim();
    if (!trimmed) return;
    void upload({
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: trimmed }),
    });
  }

  return (
    <div className="flex flex-col gap-3">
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
              if (file) handleFile(file);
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
        </div>
      </div>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <LinkIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--color-muted-fg)]" />
          <Input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                // Don't submit the surrounding form — load the logo instead.
                e.preventDefault();
                handleUrl();
              }
            }}
            placeholder="…oder Logo-URL einfügen"
            className="pl-9"
            aria-label="Logo-URL"
            disabled={uploading}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={handleUrl}
          disabled={uploading || url.trim().length === 0}
        >
          Laden
        </Button>
      </div>
      {error ? (
        <p className="text-xs text-[var(--color-danger)]">{error}</p>
      ) : null}
    </div>
  );
}
