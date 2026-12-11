function debounce(fn, ms, { leading = false } = {}) {
  let t = null;
  return function (...args) {
    if (leading && t === null) fn.apply(this, args);
    clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      fn.apply(this, args);
    }, ms);
  };
}

module.exports = { debounce };
