"use client";

import { useEffect } from "react";
import { CategoryCard } from "../components/CategoryCard";
import { useCategoriesController } from "../hooks/useCategoriesController";
import { AppLink } from "@/app/navigation/app-link";
import { PageHeader } from "@/shared/components/common/PageHeader";
import { EmptyState } from "@/shared/components/empty-state/EmptyState";
import { ErrorState } from "@/shared/components/empty-state/ErrorState";
import { LoadingState } from "@/shared/components/loaders/LoadingState";

const FIRST_PAGE = { page: 1, pageSize: 50 };

export default function CategoriesPage() {
  const { items, status, error, load } = useCategoriesController();

  useEffect(() => {
    load(FIRST_PAGE);
  }, [load]);

  return (
    <div className="ui-page ui-sample">
      <PageHeader
        title="Categories"
        actions={
          <AppLink href="/dashboard/category/create" className="ui-btn ui-btn-primary">
            Create category
          </AppLink>
        }
      />
      {status === "failed" && error ? (
        <ErrorState
          title="Categories could not be loaded"
          description={error}
          action={
            <button type="button" className="ui-btn ui-btn-ghost" onClick={() => load(FIRST_PAGE)}>
              Try again
            </button>
          }
        />
      ) : items.length > 0 ? (
        <ul className="ui-records">
          {items.map((item) => (
            <CategoryCard key={item.id} category={item}>
              <AppLink href={`/dashboard/category/${item.id}`} className="ui-link">
                Details
              </AppLink>
              <AppLink href={`/dashboard/category/${item.id}/edit`} className="ui-link">
                Edit
              </AppLink>
            </CategoryCard>
          ))}
        </ul>
      ) : status === "succeeded" ? (
        <EmptyState
          title="No categories yet"
          description="Create the first category to start this list."
        />
      ) : (
        <LoadingState title="Loading categories…" />
      )}
    </div>
  );
}
