import { useState, useMemo } from "react";
import { paginate, type PaginatedResult } from "../utils/performance";

interface UsePaginationOptions {
  initialPage?: number;
  itemsPerPage?: number;
  /** What the list is filtered by. When it changes, the list starts at page 1 again. */
  resetKey?: string;
}

interface UsePaginationReturn<T> {
  currentPage: number;
  itemsPerPage: number;
  paginatedData: PaginatedResult<T>;
  setPage: (page: number) => void;
  nextPage: () => void;
  prevPage: () => void;
  goToFirstPage: () => void;
  goToLastPage: () => void;
  setItemsPerPage: (count: number) => void;
}

/**
 * Custom hook for handling pagination
 */
export function usePagination<T>(
  data: T[] | undefined,
  options: UsePaginationOptions = {}
): UsePaginationReturn<T> {
  const { initialPage = 1, itemsPerPage: initialItemsPerPage = 10 } = options;

  const [currentPage, setCurrentPage] = useState(initialPage);
  const [seenKey, setSeenKey] = useState(options.resetKey);
  if (options.resetKey !== seenKey) {
    setSeenKey(options.resetKey);
    setCurrentPage(1);
  }
  const [itemsPerPage, setItemsPerPage] = useState(initialItemsPerPage);

  // Memoize paginated data to avoid recalculation on every render
  const paginatedData = useMemo(() => {
    if (!data) {
      return {
        items: [],
        totalPages: 0,
        currentPage: 1,
        totalItems: 0,
        hasNext: false,
        hasPrev: false,
      };
    }
    return paginate(data, currentPage, itemsPerPage);
  }, [data, currentPage, itemsPerPage]);

  const setPage = (page: number) => {
    const validPage = Math.max(1, Math.min(page, Math.max(1, paginatedData.totalPages)));
    setCurrentPage(validPage);
  };

  const nextPage = () => {
    if (paginatedData.hasNext) setCurrentPage(paginatedData.currentPage + 1);
  };

  const prevPage = () => {
    if (paginatedData.hasPrev) setCurrentPage(paginatedData.currentPage - 1);
  };

  const goToFirstPage = () => {
    setCurrentPage(1);
  };

  const goToLastPage = () => {
    setCurrentPage(paginatedData.totalPages);
  };

  const handleSetItemsPerPage = (count: number) => {
    setItemsPerPage(count);
    setCurrentPage(1); // Reset to first page when changing items per page
  };

  // paginate() clamps the page when the list shrinks (search, delete);
  // report that effective page so the pager and the rows agree.
  return {
    currentPage: paginatedData.totalPages > 0 ? paginatedData.currentPage : 1,
    itemsPerPage,
    paginatedData,
    setPage,
    nextPage,
    prevPage,
    goToFirstPage,
    goToLastPage,
    setItemsPerPage: handleSetItemsPerPage,
  };
}
