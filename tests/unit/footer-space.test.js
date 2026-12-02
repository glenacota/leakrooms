/* --footer-h follows the footer's real height, so screens never sit under it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { initFooterSpace } from '../../src/ui/footer-space.js';

test('[FOOTER] --footer-h tracks the footer and is 0 while it is hidden', () => {
  const savedDoc = global.document,
    savedRO = global.ResizeObserver;
  const props = {};
  const footer = {
    hidden: false,
    h: 48.2,
    getBoundingClientRect() {
      return { height: this.h };
    },
  };
  let notify = null;
  global.ResizeObserver = class {
    constructor(fn) {
      notify = fn;
    }
    observe() {}
  };
  global.document = {
    getElementById: (id) => (id === 'page-footer' ? footer : null),
    documentElement: {
      style: {
        setProperty(k, v) {
          props[k] = v;
        },
      },
    },
  };
  try {
    initFooterSpace();
    assert.equal(props['--footer-h'], '49px', 'the first measurement is rounded up');

    footer.h = 80; // the footer wrapped onto more lines
    notify();
    assert.equal(props['--footer-h'], '80px');

    footer.hidden = true; // hideScreens() hides it during play
    notify();
    assert.equal(props['--footer-h'], '0px');
  } finally {
    global.ResizeObserver = savedRO;
    if (savedDoc === undefined) delete global.document;
    else global.document = savedDoc;
  }
});

test('[FOOTER] without a footer or a ResizeObserver it does nothing and does not throw', () => {
  const savedDoc = global.document,
    savedRO = global.ResizeObserver;
  try {
    global.ResizeObserver = undefined;
    global.document = {
      getElementById: () => ({ hidden: false, getBoundingClientRect: () => ({ height: 10 }) }),
      documentElement: {
        style: {
          setProperty() {
            throw new Error('should not run');
          },
        },
      },
    };
    assert.doesNotThrow(() => initFooterSpace());
    global.ResizeObserver = class {
      observe() {}
    };
    global.document = { getElementById: () => null, documentElement: { style: {} } };
    assert.doesNotThrow(() => initFooterSpace());
  } finally {
    global.ResizeObserver = savedRO;
    if (savedDoc === undefined) delete global.document;
    else global.document = savedDoc;
  }
});
