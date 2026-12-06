"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { StrengthLibraryOperation } from "@shared/strength-exercise-library";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import {
  changeStrengthExerciseLibrary,
  getStrengthExerciseLibrary,
} from "@/api/strength-exercise-library";

export const strengthLibraryQueryKey = (ownerId?: string) =>
  ["strength-exercise-library", ownerId] as const;

export function useStrengthExerciseLibrary(enabled = true) {
  const session = useViewerSession();
  const ownerId = session.data?.user.id;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: strengthLibraryQueryKey(ownerId),
    enabled: enabled && Boolean(ownerId),
    staleTime: 30_000,
    retry: false,
    queryFn: ({ signal }) => getStrengthExerciseLibrary(ownerId!, signal),
  });
  const mutation = useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: {
      ownerId: string;
      operation: StrengthLibraryOperation;
    }) => {
      await client.cancelQueries({
        queryKey: strengthLibraryQueryKey(input.ownerId),
        exact: true,
      });
      return changeStrengthExerciseLibrary(input.ownerId, input.operation);
    },
    onSuccess: (data, input) => {
      client.setQueryData(strengthLibraryQueryKey(input.ownerId), data);
      void client.invalidateQueries({
        queryKey: strengthLibraryQueryKey(input.ownerId),
        exact: true,
      });
    },
  });
  const change = (operation: StrengthLibraryOperation) => {
    if (!ownerId)
      return Promise.reject(new Error("Exercise library requires an account"));
    return mutation.mutateAsync({ ownerId, operation });
  };
  return { ...query, ownerId, change, saving: mutation.isPending };
}
