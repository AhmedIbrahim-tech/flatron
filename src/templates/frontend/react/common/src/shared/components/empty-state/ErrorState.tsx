import type { ReactNode } from "react";

type ErrorStateProps = {
  title?: string;
  description: string;
  action?: ReactNode;
};

export function ErrorState({
  title = "Something went wrong",
  description,
  action,
}: ErrorStateProps) {
  return (
    <div className="ui-error" role="alert">
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  );
}
