/* ============================================================
   FOOTER SPACE
   The page footer is absolutely positioned over every screen, and on a phone
   it wraps to several lines, so it can cover the CTA row under the binder.
   Its height is not a constant, so it is measured and published as --footer-h.
   Screens reserve that height and the footer stays visible.
   ============================================================ */

/* Starts the measurement. A no-op where there is no footer or no
   ResizeObserver (the headless harness). Called once from boot(). */
export function initFooterSpace() {
  const footer = document.getElementById('page-footer');
  const root = document.documentElement;
  if (!footer || !root || !root.style || typeof ResizeObserver === 'undefined') return;
  const paint = () => {
    /* A hidden footer takes no space, so the screens get it back. */
    const footerHeight = footer.hidden ? 0 : Math.ceil(footer.getBoundingClientRect().height);
    root.style.setProperty('--footer-h', footerHeight + 'px');
  };
  /* Fires on wrap, rotation and font changes, and on hidden toggles
     (showScreen and hideScreens), because the box goes to zero. */
  new ResizeObserver(paint).observe(footer);
  paint();
}
