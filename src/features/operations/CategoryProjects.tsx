import { useState } from "react";
import { useBook, Modal, Field, Grid } from "./Book";
import { entries, coreProjects, beirutDay } from "../../../shared/financeClose";
export function CategoryProjects() {
  const { ready, rows, post, dashboard, admin } = useBook();
  const [item, select] = useState(""),
    [project, set] = useState("");
  const rules = entries(rows, "categoryRule");
  const categories = dashboard.transactionCategories.map((c) => c.name);
  const options = Array.from(
    new Set([...coreProjects, ...entries(rows, "rule").map((e) => e.project)]),
  );
  return (
    <details className="panel ops">
      <summary>
        Monthly project suggestions · {rules.filter((r) => r.enabled).length}{" "}
        rules
      </summary>
      {admin && (
        <button
          disabled={!ready}
          onClick={() => {
            select(" ");
            set("");
          }}
        >
          Add suggestion
        </button>
      )}
      <Grid
        name="categoryProject"
        caption="Expense classification"
        rows={rules}
        id={(r) => r.category}
        cols={[
          { label: "Category", value: (r) => r.category },
          { label: "Project", value: (r) => r.project },
          {
            label: "Status",
            value: (r) =>
              !categories.includes(r.category)
                ? "Check category"
                : r.enabled
                  ? "Suggested on allocation"
                  : "Disabled",
          },
        ]}
        actions={
          admin
            ? (r) => (
                <button
                  onClick={() => {
                    select(r.category);
                    set(r.enabled ? r.project : "");
                  }}
                >
                  Edit
                </button>
              )
            : undefined
        }
      />
      {!!item && (
        <Modal
          title="Suggest project in Banks"
          close={() => select("")}
          disabled={
            !ready ||
            !item.trim() ||
            (!project && !rules.find((r) => r.category === item))
          }
          save={() =>
            post({
              kind: "categoryRule",
              category: item,
              project:
                project || rules.find((r) => r.category === item)!.project,
              enabled: !!project,
              date: beirutDay(),
              note: "",
            })
          }
        >
          <Field
            label="Bank category"
            value={item}
            options={[
              " ",
              ...new Set([...categories, ...rules.map((r) => r.category)]),
            ]}
            set={(v) => {
              select(v || " ");
              set(rules.find((r) => r.category === v)?.project || "");
            }}
          />
          <Field
            label="Project · clear to disable"
            required={false}
            value={project}
            options={["", ...options]}
            set={set}
          />
          <small className="wide">
            Suggested when assigning an operating cost. Existing allocations
            stay unchanged.
          </small>
        </Modal>
      )}
    </details>
  );
}
