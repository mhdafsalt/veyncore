/**
 * Tracks whether the initial cold-load full-screen intro loader has already
 * played OR if the user arrived via internal client-side navigation from
 * another route (e.g., PDP / collections -> storefront).
 * Prevents VeyncoreLoader from ever appearing during internal navigation.
 */

let bootPathname = null;
let introSuppressed = false;

export function syncNavigationPathname(pathname) {
  if (typeof window === 'undefined' || !pathname) return;
  if (bootPathname === null) {
    bootPathname = pathname;
    return;
  }
  if (pathname !== bootPathname) {
    introSuppressed = true;
  }
}

export function shouldShowStorefrontIntro(currentPathname) {
  if (introSuppressed) return false;
  if (typeof window === 'undefined') return true;
  if (bootPathname !== null && currentPathname && currentPathname !== bootPathname) {
    introSuppressed = true;
    return false;
  }
  return true;
}

export function markStorefrontIntroCompleted() {
  introSuppressed = true;
}
