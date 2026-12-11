/** A blacked-out name: the donor, whom nobody can read. Its width varies so a list does not look stamped. */
export function Redacted({ seed, label = 'Anonymous donor' }: { seed: bigint | number; label?: string }) {
  const width = 3.4 + Number(BigInt(seed) % 5n) * 0.75;
  return <span className="redacted" style={{ width: `${width}em` }} role="img" aria-label={label} />;
}
