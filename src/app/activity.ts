// Providers poll on a slow background cadence and refresh on demand when the
// user shows interest. This module is the bridge between the two: the shell
// marks attention (orb hover, card open, pointer movement inside the card) and
// each provider decides for itself whether a refresh is actually worth making.
//
// It deliberately lives outside React. Providers are mounted above the shell,
// so they cannot receive props from it, and a tiny signal bus keeps that
// inversion from turning into extra context plumbing.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** Marks are coalesced so pointer movement cannot flood the listeners. */
const MARK_THROTTLE_MS = 1_000;

/** How long a single interaction keeps providers in their fast cadence. */
export const ATTENTION_BOOST_MS = 90_000;

let lastAttentionAt = 0;
const listeners = new Set<() => void>();

export function markAttention(): void {
  const now = Date.now();
  if (lastAttentionAt !== 0 && now - lastAttentionAt < MARK_THROTTLE_MS) return;
  lastAttentionAt = now;
  for (const listener of Array.from(listeners)) {
    listener();
  }
}

/** Subscribes to attention marks. Returns an unsubscribe function. */
export function onAttention(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function msSinceAttention(): number {
  return lastAttentionAt === 0 ? Number.POSITIVE_INFINITY : Date.now() - lastAttentionAt;
}

/** True while the user is actively looking at the orb or the card. */
export function attentionRecent(windowMs: number = ATTENTION_BOOST_MS): boolean {
  return msSinceAttention() < windowMs;
}

/** Native window visibility, or null when running outside Tauri. */
let nativeVisible: boolean | null = null;

/**
 * True when the window is on screen. The tray "close" only hides the window, so
 * without this check a hidden orb would keep polling quotes and spawning the
 * Codex CLI forever.
 *
 * The native override wins when present: `document.visibilityState` is not a
 * dependable signal for a hidden WebView2 window, so Rust emits the real
 * transition instead. See installNativeVisibilitySync.
 */
export function isPageVisible(): boolean {
  if (nativeVisible !== null) return nativeVisible;
  if (typeof document === "undefined") return true;
  return document.visibilityState !== "hidden";
}

/**
 * Applies the native window visibility. Showing the window is also treated as
 * attention, so providers catch up immediately instead of waiting for a tick.
 */
export function setNativeVisibility(visible: boolean): void {
  const changed = nativeVisible !== visible;
  nativeVisible = visible;
  if (visible && changed) markAttention();
}

/**
 * Subscribes to the Rust `app://visibility` event. Returns a disposer, or null
 * outside a Tauri runtime.
 */
export async function installNativeVisibilitySync(): Promise<(() => void) | null> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return null;
  }
  const unlisten = await listen<boolean>("app://visibility", ({ payload }) => {
    setNativeVisibility(payload);
  });
  // Initialize from explicit user intent, not ShowWindow's temporary host-hide.
  try{const state=await invoke<{userVisible:boolean}>("get_shortcut_status");
    if(typeof state.userVisible==="boolean")setNativeVisibility(state.userVisible);
  }catch{/* Keep the DOM fallback when the native query is unavailable. */}
  return unlisten;
}

/** Test hook: clears the recorded attention so cadence logic can be asserted. */
export function resetAttention(): void {
  lastAttentionAt = 0;
}

/** Test hook: drops the native override so the DOM path is exercised again. */
export function resetNativeVisibility(): void {
  nativeVisible = null;
}
