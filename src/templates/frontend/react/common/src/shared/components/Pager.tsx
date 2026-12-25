"use client";

import type { ReactNode } from "react";

type Pagination = {
  currentPage: number;
  pageSize: number;
  totalCount: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
};

export function PagerFrame({
  pagination,
  children,
}: {
  pagination: Pagination;
  children: ReactNode;
}) {
  const { currentPage, pageSize, totalCount } = pagination;
  if (totalCount === 0) {
    return null;
  }

  const first = Math.min((currentPage - 1) * pageSize + 1, totalCount);
  const last = Math.min(currentPage * pageSize, totalCount);

  return (
    <nav className="ui-pager" aria-label="Pages">
      <p>
        {totalCount > pageSize ? `${first}–${last} of ${totalCount}` : `${totalCount} total`}
      </p>
      {totalCount > pageSize ? (
        <>
          <svg
            className="ui-range"
            viewBox={`0 0 ${totalCount} 1`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <rect x={first - 1} width={last - first + 1} height="1" />
          </svg>
          <div className="ui-pager-actions">{children}</div>
        </>
      ) : null}
    </nav>
  );
}

type PagerProps = {
  pagination: Pagination;
  disabled?: boolean;
  onPageChange: (page: number) => void;
};

export function Pager({ pagination, disabled = false, onPageChange }: PagerProps) {
  return (
    <PagerFrame pagination={pagination}>
      <button
        type="button"
        className="ui-btn ui-btn-ghost"
        disabled={!pagination.hasPreviousPage || disabled}
        onClick={() => onPageChange(pagination.currentPage - 1)}
      >
        Previous
      </button>
      <button
        type="button"
        className="ui-btn ui-btn-ghost"
        disabled={!pagination.hasNextPage || disabled}
        onClick={() => onPageChange(pagination.currentPage + 1)}
      >
        Next
      </button>
    </PagerFrame>
  );
}
