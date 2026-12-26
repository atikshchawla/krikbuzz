import Link from "next/link";

export default function MissingGame() {
  return (
    <div className="px-4 sm:px-0">
      <h1 className="text-xl font-bold">Archived game unavailable</h1>
      <Link href="/history" className="inline-block py-3 font-bold text-club">Browse match history →</Link>
    </div>
  );
}
