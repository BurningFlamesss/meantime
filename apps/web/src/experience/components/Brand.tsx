import { Link } from "@tanstack/react-router";

/**
 * The mark always sits next to the "meantime" wordmark or inside a labelled
 * control, so it is decorative by default: announcing "lightning monogram"
 * would only repeat (or, inside a button, replace) the real name.
 */
export function BrandMark({ className = "", alt = "" }: { className?: string; alt?: string }) {
  return (
    <img
      className={`merch-brandmark ${className}`}
      src="/brand/meantime-mark.png"
      alt={alt}
      aria-hidden={alt ? undefined : true}
    />
  );
}

export function Logo({ id = "brand-home" }: { id?: string }) {
  return (
    <Link className="brand merch-brand" to="/" data-testid={id} aria-label="MeanTime home" title="MeanTime home">
      <BrandMark />
      <span className="merch-wordmark">meantime</span>
    </Link>
  );
}
