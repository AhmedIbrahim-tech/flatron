type LoadingStateProps = {
  title?: string;
};

export function LoadingState({ title = "Loading…" }: LoadingStateProps) {
  return (
    <p className="ui-loading" role="status">
      {title}
    </p>
  );
}
