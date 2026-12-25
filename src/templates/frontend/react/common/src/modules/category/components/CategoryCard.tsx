import type { ReactNode } from "react";
import type { Category } from "../types/category.types";

export function CategoryCard({
  category,
  children,
}: {
  category: Category;
  children?: ReactNode;
}) {
  return (
    <li>
      <div>
        <h2>{category.name}</h2>
        {category.description ? <p className="ui-note">{category.description}</p> : null}
      </div>
      {children ? <div className="ui-row-actions">{children}</div> : null}
    </li>
  );
}
