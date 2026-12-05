/** Paged list envelope returned by every admin list endpoint. */
export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** Error body returned by the API. */
export interface ApiErrorBody {
  statusCode: number;
  message: string | string[];
  code?: string;
}
