/**
 * The loading screen (session 26). Its markup is static in body.html, so it is the first thing painted; this moves its
 * progress rail and fades it away when play begins (session 29: it never asks for a tap; sound starts on the first touch).
 */
export class Loader {
  private shown = 0;

  constructor(private readonly root: HTMLElement | null) {}

  /** Phase 4: the far end of the tunnel to a new line: the loading screen is the tunnel's dark, the line's name on it. */
  tunnel(routeName: string): void {
    const root = this.root;
    if (!root) return;
    root.classList.add('tunnel');
    const word = root.querySelector<HTMLElement>('.loader-word');
    if (word) {
      word.textContent = routeName;
      // Owner, 1 Dec ("COUNTRYSIDI EXPRESS"): a long word in the line's name was cut at the card's edge. Its longest
      // word is made to fit the card's width (the name wraps between words, never inside one).
      requestAnimationFrame(() => {
        const longest = routeName.split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), '');
        const probe = word.cloneNode() as HTMLElement;
        probe.textContent = longest;
        probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;width:auto';
        word.parentElement?.appendChild(probe);
        const room = word.clientWidth;
        const need = probe.scrollWidth;
        probe.remove();
        if (room > 0 && need > room) word.style.fontSize = `${(parseFloat(getComputedStyle(word).fontSize) * room) / need * 0.96}px`;
      });
    }
    const kicker = root.querySelector<HTMLElement>('.loader-kicker');
    if (kicker) kicker.textContent = 'Next stop';
  }

  /** Moves the rail forward (never back). */
  progress(fraction: number): void {
    this.shown = Math.max(this.shown, Math.min(1, fraction));
    this.root?.querySelector<HTMLElement>('.loader-rail')?.style.setProperty('--p', this.shown.toFixed(3));
  }

  /** Fades out and leaves the page (so nothing of it is left over the game). */
  hide(immediately = false): void {
    const root = this.root;
    if (!root) return;
    if (immediately) {
      root.remove();
      return;
    }
    root.classList.add('out');
    window.setTimeout(() => root.remove(), 600);
  }
}

/** Resolves after the browser has painted (so the rail moves on screen between the heavy start-up steps). */
export function nextPaint(): Promise<void> {
  return new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
}
