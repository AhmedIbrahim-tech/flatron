"use client";

import { ArrowRight } from "lucide-react";
import type { ReactElement } from "react";
import { generatedPublicNav } from "@/navigation/generated-public-nav";
import type { AppLinkProps } from "@/shared/navigation/app-link";

type HomeLandingProps = {
  productName: string;
  headline?: string;
  description?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  Link: (props: AppLinkProps) => ReactElement;
};

export function HomeLanding({
  productName,
  headline,
  description,
  primaryLabel = "Open dashboard",
  secondaryLabel = "Sign in",
  Link,
}: HomeLandingProps) {
  return (
    <div className="ui-container ui-home">
      <section>
        <h1>{headline ?? productName}</h1>
        {description ? <p className="ui-lead">{description}</p> : null}
        <div className="ui-actions">
          <Link href="/dashboard" className="ui-btn ui-btn-primary">
            {primaryLabel}
          </Link>
          <Link href="/login" className="ui-btn ui-btn-ghost">
            {secondaryLabel}
          </Link>
        </div>
      </section>
      {generatedPublicNav.length > 0 ? (
        <section aria-labelledby="home-browse">
          <h2 id="home-browse">Browse</h2>
          <ul className="ui-index">
            {generatedPublicNav.map(({ href, label }) => (
              <li key={href}>
                <Link href={href}>
                  <span>{label}</span>
                  <ArrowRight className="ui-flip" size={16} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
