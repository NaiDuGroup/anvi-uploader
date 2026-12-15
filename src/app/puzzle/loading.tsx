/**
 * Suspense fallback for `/puzzle`.
 *
 * Mirrors `/mug`, `/notebook`, `/pen`, `/thermos` and `/pillow`: the home-page card switches to a pending
 * state on tap and relies on a route-scoped boundary so the spinner shows up
 * the moment navigation starts, rather than after the editor and 3D chunks load.
 */
export default function PuzzleLoading() {
  return (
    <div className="min-h-dvh bg-gray-50 flex items-center justify-center">
      <div className="app-spinner" aria-label="Loading" role="status" />
    </div>
  );
}
