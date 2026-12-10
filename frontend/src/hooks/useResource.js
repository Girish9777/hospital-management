import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";

export function useResource(path) {
  const [state, setState] = useState({ path, data: null, loading: true, error: "" });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ path, data: null, loading: true, error: "" });
    api(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted)
          setState({ path, data, loading: false, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({ path, data: null, loading: false, error: error.message });
      });
    return () => controller.abort();
  }, [path, revision]);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  return { ...(state.path === path ? state : { data: null, loading: true, error: "" }), reload };
}
