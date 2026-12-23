import { Input } from "@/components/ui/input";
import { InfoPopover } from "@/components/ui/finance-visuals";
import type { InvoiceGenerationOptions } from "../../../shared/statementInvoices";
import { SelectField } from "./StatementUi";

export type InvoiceGenerationChoice = Omit<InvoiceGenerationOptions, "taxTreatment" | "taxNote" | "datePolicy"> & {
  taxTreatment: InvoiceGenerationOptions["taxTreatment"] | "";
  datePolicy: InvoiceGenerationOptions["datePolicy"] | "";
};
export const emptyInvoiceGenerationChoice = (): InvoiceGenerationChoice => ({ taxTreatment: "", taxRate: "", datePolicy: "" });

export function InvoiceGenerationFields({ value, onChange, disabled = false }: { value: InvoiceGenerationChoice; onChange: (value: InvoiceGenerationChoice) => void; disabled?: boolean }) {
  return <div className="statement-fields">
    <SelectField label="Tax treatment" value={value.taxTreatment} disabled={disabled} onChange={taxTreatment => onChange({ ...value, taxTreatment: taxTreatment as InvoiceGenerationChoice["taxTreatment"], taxRate: "" })} options={[
      { value: "", label: "Choose tax treatment" },
      { value: "vat", label: "Charge VAT" },
      { value: "reverse_charge", label: "Reverse charge" },
      { value: "no_vat", label: "No VAT" },
    ]} />
    {value.taxTreatment === "vat" && <label>VAT percentage<Input required disabled={disabled} type="number" min="0" max="100" step="0.01" value={value.taxRate} onChange={event => onChange({ ...value, taxRate: event.target.value })} /></label>}
    <SelectField label="Invoice date" value={value.datePolicy} disabled={disabled} onChange={datePolicy => onChange({ ...value, datePolicy: datePolicy as InvoiceGenerationChoice["datePolicy"] })} options={[
      { value: "", label: "Choose invoice date" },
      { value: "transaction", label: "Transaction date" },
      { value: "generation", label: "Generation date" },
    ]} />
    <InfoPopover label="Invoice totals and tax">The selected transaction amount is the total, including any VAT. Reverse charge adds a note to the invoice. No VAT applies a zero rate without a note.</InfoPopover>
  </div>;
}
