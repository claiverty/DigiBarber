import Link from "next/link";

export default function Brand() {
  return (
    <Link href="/" className="brand" aria-label="DigiBarber, início">
      <span className="brand-mark" aria-hidden="true"><span>✳</span></span>
      <span>Digi<span className="brand-light">Barber</span></span>
    </Link>
  );
}
