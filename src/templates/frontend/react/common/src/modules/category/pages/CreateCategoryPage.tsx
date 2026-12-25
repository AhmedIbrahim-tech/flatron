"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useCategoriesController } from "../hooks/useCategoriesController";
import {
  createCategorySchema,
  type CreateCategoryFormValues,
} from "../schemas/category.schema";
import { AppLink } from "@/app/navigation/app-link";
import { PageHeader } from "@/shared/components/common/PageHeader";
import { ErrorState } from "@/shared/components/empty-state/ErrorState";

export default function CreateCategoryPage() {
  const { status, error, create } = useCategoriesController();
  const form = useForm<CreateCategoryFormValues>({
    resolver: zodResolver(createCategorySchema),
    defaultValues: {
      name: "",
      description: "",
    },
  });

  return (
    <div className="ui-page ui-sample">
      <PageHeader
        title="Create category"
        actions={
          <AppLink href="/dashboard/category" className="ui-btn ui-btn-ghost">
            Back to categories
          </AppLink>
        }
      />

      {status === "failed" && error ? <ErrorState description={error} /> : null}

      <form
        className="ui-form"
        onSubmit={form.handleSubmit((values) => create(values))}
      >
        <label className="ui-field">
          Name
          <input className="ui-input" {...form.register("name")} />
        </label>
        <label className="ui-field">
          Description
          <textarea className="ui-input" rows={3} {...form.register("description")} />
        </label>
        <div className="ui-form-actions">
          <button type="submit" className="ui-btn ui-btn-primary" disabled={status === "loading"}>
            Save category
          </button>
        </div>
      </form>
    </div>
  );
}
