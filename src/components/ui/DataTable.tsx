import type { ReactNode } from "react";

interface DataTableProps {
  columns: ReactNode[];
  /** Pass `true` to show the empty-state message under the header row. */
  isEmpty: boolean;
  empty?: string;
  children: ReactNode;
}

export function DataTable({ columns, isEmpty, empty = "Nothing here yet.", children }: DataTableProps) {
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th key={i}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
      {isEmpty && <div className="empty">{empty}</div>}
    </>
  );
}
