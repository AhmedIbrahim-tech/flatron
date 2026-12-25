import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { Observable } from "rxjs";
import type { PaginationResult } from "../../../shared/models/pagination";
import type {
  CreateCategoryInput,
  Category,
  CategoryQuery,
  UpdateCategoryInput,
} from "../models/category.model";

const basePath = "/api/v1/categories";

@Injectable({ providedIn: "root" })
export class CategoryService {
  private readonly http = inject(HttpClient);

  search(query: CategoryQuery): Observable<PaginationResult<Category>> {
    return this.http.post<PaginationResult<Category>>(`${basePath}/Search`, {
      page: query.page,
      pageSize: query.pageSize,
      searchTerm: query.search ?? null,
    });
  }

  getById(id: string): Observable<Category> {
    return this.http.get<Category>(`${basePath}/${id}`);
  }

  create(input: CreateCategoryInput): Observable<Category> {
    return this.http.post<Category>(basePath, input);
  }

  update(input: UpdateCategoryInput): Observable<Category> {
    return this.http.put<Category>(`${basePath}/${input.id}`, input);
  }
}
