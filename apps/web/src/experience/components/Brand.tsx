import { Link } from "@tanstack/react-router";

export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <img
      className={`merch-brandmark ${className}`}
      src="/brand/meantime-mark.png"
      alt="MeanTime lightning monogram"
    />
  );
}

export function Logo({ id = "brand-home" }: { id?: string }) {
  return (
    <Link className="brand merch-brand" to="/" data-testid={id}>
      <BrandMark />
      <span className="merch-wordmark">meantime</span>
    </Link>
  );
}
