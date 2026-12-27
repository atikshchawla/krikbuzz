/* eslint-disable @next/next/no-html-link-for-pages -- History links must work independently of the client router. */
export default function MissingGame() {
  return (
    <div className="px-4 sm:px-0">
      <h1 className="text-xl font-bold">Archived game unavailable</h1>
      <a href="/history" className="inline-block py-3 font-bold text-club">Browse match history →</a>
    </div>
  );
}
