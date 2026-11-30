/** Shared API shapes — mirror these in the NestJS DTOs. */

export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export type ListQuery = {
  page?: number;
  pageSize?: number;
  search?: string;
  sort?: string;
};
