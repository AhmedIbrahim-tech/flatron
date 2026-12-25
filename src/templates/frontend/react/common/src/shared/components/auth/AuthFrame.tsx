"use client";

import type { ReactElement, ReactNode } from "react";
import type { AppLinkProps } from "@/shared/navigation/app-link";

type AuthFrameProps = {
  productName: string;
  title: string;
  description?: string;
  children: ReactNode;
  Link: (props: AppLinkProps) => ReactElement;
};

export function AuthFrame({
  productName,
  title,
  description,
  children,
  Link,
}: AuthFrameProps) {
  return (
    <main className="ui-auth">
      <Link href="/" className="ui-brand">
        {productName}
      </Link>
      <section className="ui-auth-card">
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
        {children}
      </section>
    </main>
  );
}
