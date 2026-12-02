import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { UrlStateLink } from "@/components/ui/url-state-link";
import { bankSources, selectedBankChoices, toggleBankChoice, type BankSourceOption } from "../../../shared/banks";
import { manualBankSources } from "../../../shared/manualBankTransactions";

export function BankSourceDropdown({ activeBank, sourceFilter, options, onChange }: {
  activeBank: string;
  sourceFilter: string;
  options: BankSourceOption[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = selectedBankChoices(sourceFilter);
  const names = selected.map(value => options.find(item => item.value === value)?.label ?? value);
  const allSelected = activeBank === "all" && selected.length === 0;
  const label = names.length > 1 ? `${names.length} sources`
    : names[0] ?? (allSelected ? "All banks" : manualBankSources.find(bank => bank.id === activeBank)?.label ?? "Cash & wallets");

  return (
    <div className="bank-source-select">
      <Menu.Root open={open} onOpenChange={setOpen}>
        <Menu.Trigger
          aria-label="Bank source"
          title={names.join(", ") || label}
          className="searchable-select-control simple-select-control bank-navigation-trigger"
        >
          <span className="searchable-select-input simple-select-value">{label}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={5} className="searchable-select-positioner">
            <Menu.Popup aria-label="Banks" className="searchable-select-popup bank-navigation-menu">
              <Menu.Item
                className="searchable-select-option bank-navigation-option"
                data-selected={allSelected ? "" : undefined}
                onClick={() => onChange("all")}
              >
                <span>All banks</span>
                {allSelected && <Check size={14} aria-hidden="true" />}
              </Menu.Item>
              {bankSources.map(bank => (
                <Menu.Group key={bank.id} aria-label={bank.label} className="bank-source-group">
                  {options.filter(option => option.bank === bank.id).map(option => (
                    <Menu.CheckboxItem
                      key={option.value}
                      checked={selected.includes(option.value)}
                      closeOnClick={false}
                      className="searchable-select-option bank-navigation-option"
                      data-company={option.value !== bank.id || undefined}
                      onCheckedChange={() => onChange(toggleBankChoice(selected, option.value))}
                    >
                      <span>{option.label}</span>
                      <Menu.CheckboxItemIndicator><Check size={14} aria-hidden="true" /></Menu.CheckboxItemIndicator>
                    </Menu.CheckboxItem>
                  ))}
                </Menu.Group>
              ))}
              <Menu.Separator className="bank-navigation-separator" />
              {[...manualBankSources.filter(bank => bank.id !== "flex"), { id: "holdings", label: "Cash & wallets" }].map(bank => (
                <Menu.LinkItem
                  key={bank.id}
                  className="searchable-select-option bank-navigation-option"
                  aria-current={activeBank === bank.id ? "page" : undefined}
                  render={<UrlStateLink stateKey="bankView" value={bank.id} defaultValue="all" onNavigate={() => setOpen(false)} />}
                >
                  <span>{bank.label}</span>
                  {activeBank === bank.id && <Check size={14} aria-hidden="true" />}
                </Menu.LinkItem>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </div>
  );
}
