import "./settings.css";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToolbarSearchField } from "@/components/ui/filter-toolbar";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { compareTableValues, SortableTableHead, type TableSortDirection } from "@/components/ui/sortable-table-head";
import { useUrlState } from "@/lib/url-state";
import type { TransactionCategory } from "../../../shared/types";

const columns = ["name", "type", "direction", "references"] as const;
type SortKey = typeof columns[number];
const labels = { name: "Category", type: "Type", direction: "Direction", references: "References" };

export function Categories({ categories, usage, onEdit, onDelete }: {
  categories: TransactionCategory[];
  usage: Map<string, number>;
  onEdit: (category: TransactionCategory | "new") => void;
  onDelete: (category: TransactionCategory) => void;
}) {
  const [search, setSearch] = useUrlState("categorySearch", "");
  const [sort, setSort] = useUrlState<SortKey>("categorySort", "name", { allowedValues: columns });
  const [order, setOrder] = useUrlState<TableSortDirection>("categoryOrder", "asc", { allowedValues: ["asc", "desc"] });
  const query = search.toLowerCase().trim();
  const rows = categories.map(category => ({
    category,
    name: category.name,
    type: category.system ? "Built-in" : "Custom",
    direction: category.direction === "in" ? "Money in" : category.direction === "out" ? "Money out" : "Money in & out",
    references: usage.get(category.name) ?? 0
  })).filter(row => [row.name, row.type, row.direction].some(field => field.toLowerCase().includes(query)))
    .sort((a, b) => compareTableValues(a[sort], b[sort], order) || a.name.localeCompare(b.name));

  function sortBy(key: SortKey) {
    setOrder(key === sort && order === "asc" ? "desc" : "asc");
    setSort(key);
  }

  return <section className="panel category-management-panel">
    <div className="panel-header category-toolbar">
      <div className="row-actions">
        <h2>Categories</h2>
        <span className="total-pill" role="status">{query ? `${rows.length} of ` : ""}{categories.length}</span>
        <InfoPopover label="transaction categories">
          Built-in names and directions are locked. References count classification rules and revenue rules using each category.
        </InfoPopover>
      </div>
      <ToolbarSearchField ariaLabel="Search categories" placeholder="Search categories" value={search} onChange={setSearch} />
      <Button className="primary-button" onClick={() => onEdit("new")} aria-label="Add category" title="Add category">
        <Plus size={16} /><span>Add category</span>
      </Button>
    </div>
    <div className="table-wrap">
      <table className="data-table category-table" aria-label="Transaction categories">
        <thead><tr>
          {columns.map(key => <SortableTableHead key={key} sortKey={key} activeSortKey={sort} direction={order} onSort={sortBy}>
            {labels[key]}
          </SortableTableHead>)}
          <th scope="col">Actions</th>
        </tr></thead>
        <tbody>
          {rows.map(({ category, name, type, direction, references }) => {
            const deleteTitle = category.system ? "Built-in categories cannot be deleted"
              : references ? `Reassign ${references} ${references === 1 ? "reference" : "references"} before deleting`
              : `Delete ${name}`;
            return <tr key={category.id}>
              <td><div className="category-management-name">
                <span className="category-color-swatch" style={{ backgroundColor: category.color }} aria-hidden="true" />
                <strong>{name}</strong>
              </div></td>
              <td>{type}</td>
              <td><span className={`category-direction-pill ${category.direction}`}>{direction}</span></td>
              <td>{references} <span className="category-reference-label">{references === 1 ? "reference" : "references"}</span></td>
              <td><div className="row-actions">
                <Button className="icon-button" aria-label={`Edit ${name}`} title={`Edit ${name}`} onClick={() => onEdit(category)}>
                  <Pencil size={15} />
                </Button>
                <Button className="icon-button destructive-icon-button" aria-label={`Delete ${name}`} title={deleteTitle}
                  disabled={category.system || references > 0} onClick={() => onDelete(category)}>
                  <Trash2 size={15} />
                </Button>
              </div></td>
            </tr>;
          })}
          {!rows.length && <tr><td colSpan={5}>
            <div className="category-empty" role="status">
              {query ? "No matching categories" : "No categories yet"}
              {query && <Button variant="outline" onClick={() => setSearch("")}>Clear search</Button>}
            </div>
          </td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}
