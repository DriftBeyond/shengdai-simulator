// @ts-nocheck
// Vendored from CHIMERA (jamesondh/chimera-vocal-synth, MIT, Copyright (c) 2026 Jameson Hodge),
// with Chinese labels and mobile adaptations for 声带模拟器. Upstream typechecks this code
// under its own tsconfig (strict + allowImportingTsExtensions, without noUncheckedIndexedAccess);
// this space's stricter index checking would flag hundreds of proven-safe accesses, so the
// vendored files are not rechecked here. New code in this space is fully checked.
/**
 * Whether the host, not the page, owns the computer keyboard's letters.
 *
 * In a host's plugin window on macOS the letters are the host's (Ableton Live's computer MIDI
 * keyboard, for one): the page's own letters played a second note, an octave off, over the host's,
 * and WKWebView passes on a key the page doesn't hold back. Windows' WebView2 keeps every key from
 * its host, so there the page's letters are the only ones that play and stay on. Linux's editor is a
 * page in the user's web browser, a window the host never hears, so it keeps them too, as does the
 * website.
 */
export function hostOwnsLetters(classes: { contains(name: string): boolean }, platform: string): boolean {
  return classes.contains("plugin-page") && !classes.contains("in-browser") && /Mac/.test(platform);
}
