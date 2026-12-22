'use client';

import React from 'react';
import { EmptyState } from './UI';

export interface Column {
  label: string;
  num?: boolean;
}

export function DataTable({
  columns,
  rows,
  emptyTitle,
  emptySubtitle,
}: {
  columns: (string | Column)[];
  rows: React.ReactNode[][];
  emptyTitle?: string;
  emptySubtitle?: string;
}) {
  if (!rows.length) {
    return <EmptyState title={emptyTitle} subtitle={emptySubtitle} />;
  }

  return (
    <div className="w-full overflow-x-auto border border-[var(--border)] rounded-[12px] bg-white">
      <table className="w-full border-collapse text-[13.5px]">
        <thead>
          <tr className="bg-[var(--bg-section)]/65 border-b border-[var(--border)]">
            {columns.map((col, idx) => {
              const isObj = typeof col === 'object';
              const label = isObj ? col.label : col;
              const isNum = isObj && col.num;
              return (
                <th
                  key={idx}
                  className={`px-3.5 py-2.5 text-[12px] font-semibold text-[var(--text-secondary)] whitespace-nowrap ${
                    isNum ? 'num text-end' : 'text-start'
                  }`}
                >
                  {label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, rIdx) => (
            <tr
              key={rIdx}
              className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--bg-app)]/55 transition-colors duration-100"
            >
              {cells.map((cell, cIdx) => {
                const col = columns[cIdx];
                const isNum = typeof col === 'object' && col.num;
                return (
                  <td
                    key={cIdx}
                    className={`px-3.5 py-2.5 align-middle text-[var(--text-main)] ${isNum ? 'num text-end' : 'text-start'}`}
                  >
                    {cell ?? '—'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
