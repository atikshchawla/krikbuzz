export function ScoreLoading() {
  return (
    <div className="mx-auto grid max-w-6xl sm:px-8 sm:pt-6 lg:grid-cols-[minmax(0,0.93fr)_minmax(0,1.07fr)] lg:gap-5">
      <div className="overflow-hidden bg-night text-white sm:rounded-2xl">
        <div className="bg-[url('/ground.svg')] bg-size-[auto_100%] bg-right-bottom bg-no-repeat px-4 py-3 sm:px-6 sm:py-5">
          <p role="status" className="text-sm leading-6 font-semibold sm:leading-7">Loading the live score…</p>
          <div aria-hidden="true" className="mt-3 space-y-3 sm:mt-6 sm:space-y-5">
            <div className="h-5 w-40 rounded bg-white/25 sm:h-6" />
            <div className="h-10 w-32 rounded bg-white/40 sm:h-16" />
            <div className="h-4 w-36 rounded bg-white/25 sm:h-5" />
          </div>
        </div>
        <div aria-hidden="true" className="flex justify-between bg-signal px-4 py-3 sm:px-6 sm:py-4">
          <div className="h-4 w-24 rounded bg-night/20" />
          <div className="h-4 w-20 rounded bg-night/20" />
        </div>
      </div>
    </div>
  );
}
