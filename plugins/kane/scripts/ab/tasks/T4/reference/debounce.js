function debounce(fn, ms, { leading = false } = {}) {
  let t = null;
  let lastArgs;
  let lastThis;
  let extra = false;
  return function (...args) {
    lastArgs = args;
    lastThis = this;
    if (leading && t === null) {
      extra = false;
      fn.apply(this, args);
    } else {
      extra = true;
    }
    clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      if (extra) {
        extra = false;
        fn.apply(lastThis, lastArgs);
      }
    }, ms);
  };
}

module.exports = { debounce };
