import { useEffect, useState } from "react";

// Only load drag-and-drop on demand. Keep the current dashboard in place
// while the chunk loads instead of swapping it for a Suspense fallback.
export function useEditorModule<T>(enabled: boolean, load: () => Promise<T>) {
  const [result, setResult] = useState<{ module: T } | { error: unknown }>();
  useEffect(() => {
    if (!enabled || result) return;
    let current = true;
    load().then(
      (module) => {
        if (current) setResult({ module });
      },
      (error: unknown) => {
        if (current) setResult({ error });
      },
    );
    return () => {
      current = false;
    };
  }, [enabled, load, result]);
  if (result && "error" in result) throw result.error;
  return result?.module;
}
