import { useState } from "react";
import type { ImgHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type ArtworkProps = Pick<ImgHTMLAttributes<HTMLImageElement>, "className" | "loading" | "width" | "height" | "srcSet" | "sizes" | "onLoad"> & {
  src: string;
  /** Accessible description while the picture is available. */
  alt: string;
  fetchPriority?: "high" | "low" | "auto";
  /** For parts of the page that make no sense without this picture. */
  onMissing?: () => void;
};

/** Optional marketing artwork disappears when unavailable; section copy remains. */
export function Artwork({ src, alt, className, loading = "lazy", onMissing, ...rest }: ArtworkProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) return null;

  return (
    <img
      {...rest}
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      onError={() => {
        setFailedSrc(src);
        onMissing?.();
      }}
      className={cn("max-w-full", className)}
    />
  );
}
