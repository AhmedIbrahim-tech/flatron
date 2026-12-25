export interface Category {
  id: string;
  name: string;
  description: string;
  createdAtUtc: string;
}

export interface CategoryQuery {
  page: number;
  pageSize: number;
  search?: string;
}

export interface CreateCategoryInput {
  name: string;
  description: string;
}

export interface UpdateCategoryInput {
  id: string;
  name: string;
  description: string;
}
