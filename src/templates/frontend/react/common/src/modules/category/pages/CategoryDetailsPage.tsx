"use client";

import { useEffect } from "react";
import { useCategoriesController } from "../hooks/useCategoriesController";
import { AppLink } from "@/app/navigation/app-link";
import { PageHeader } from "@/shared/components/common/PageHeader";
import { ErrorState } from "@/shared/components/empty-state/ErrorState";
import { LoadingState } from "@/shared/components/loaders/LoadingState";
import { formatDate } from "@/shared/utils/format";

export default function CategoryDetailsPage({ id }: { id: string }) {
  const { selected, status, error, loadById } = useCategoriesController();

  useEffect(() => {
    if (id) {
      loadById(id);
    }
  }, [id, loadById]);

  return (
    <div className="ui-page ui-sample">
      <PageHeader
        title={selected?.name ?? "Category"}
        actions={
          <AppLink href={`/dashboard/category/${id}/edit`} className="ui-btn ui-btn-ghost">
            Edit category
          </AppLink>
        }
      />
      {status === "failed" && error ? (
        <ErrorState
          title="This category could not be loaded"
          description={error}
          action={
            <AppLink href="/dashboard/category" className="ui-btn ui-btn-ghost">
              Back to categories
            </AppLink>
          }
        />
      ) : selected ? (
        <dl className="ui-facts">
          <div>
            <dt>Description</dt>
            <dd>{selected.description || "—"}</dd>
          </div>
          <div>
            <dt>Added</dt>
            <dd>{formatDate(selected.createdAtUtc)}</dd>
          </div>
        </dl>
      ) : (
        <LoadingState title="Loading category…" />
      )}
    </div>
  );
}
