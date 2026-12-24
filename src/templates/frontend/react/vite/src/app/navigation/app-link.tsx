import type { ReactElement } from "react";
import { Link } from "react-router-dom";
import type { AppLinkProps } from "@/shared/navigation/app-link";

export function AppLink({ href, className, children, onClick }: AppLinkProps): ReactElement {
  return (
    <Link to={href} className={className} onClick={onClick}>
      {children}
    </Link>
  );
}
