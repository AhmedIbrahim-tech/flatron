"use client";

import { useCallback, useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";

type ConfirmState = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  resolve: ((value: boolean) => void) | null;
};

const closedState: ConfirmState = {
  open: false,
  title: "",
  message: "",
  resolve: null,
};

export function useConfirmDialog() {
  const [state, setState] = useState<ConfirmState>(closedState);

  const confirm = useCallback(
    (title: string, message: string, confirmLabel?: string) =>
      new Promise<boolean>((resolve) => {
        setState({ open: true, title, message, confirmLabel, resolve });
      }),
    [],
  );

  const settle = (confirmed: boolean) => {
    state.resolve?.(confirmed);
    setState(closedState);
  };

  const dialog: ReactNode = (
    <ConfirmDialog
      open={state.open}
      title={state.title}
      message={state.message}
      confirmLabel={state.confirmLabel}
      onCancel={() => settle(false)}
      onConfirm={() => settle(true)}
    />
  );

  return { confirm, dialog };
}
