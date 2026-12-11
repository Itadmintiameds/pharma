import { useEffect, useState } from "react";

/**
 * `value`, once it has stopped changing for `delay` ms. For search boxes that
 * query the server, so a request goes out per pause rather than per keystroke.
 */
export const useDebouncedValue = <T,>(value: T, delay = 300): T => {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
};
