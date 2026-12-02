import { ArrowRight, BookOpen, ChartNoAxesColumn, Landmark } from "lucide-react";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { previewLoginNames } from "../../../shared/dashboardAccess";

const loginDetails = {
  Meet: { scope: "Banks, Documents, Analytics, and Management", Icon: Landmark },
  Hetarth: { scope: "Media spend and Provider funds", Icon: ChartNoAxesColumn }
};

const previews = [
  { name: "Amin", scope: "Partner balances and monthly reviews", Icon: BookOpen,
    href: "/?page=amin-preview", action: "Open read-only preview" },
  ...previewLoginNames.map(name => ({
    name, ...loginDetails[name], href: "/login?preview=" + name.toLowerCase(), action: "Sign in with live access"
  }))
];

export function PreviewPage() {
  return (
    <section aria-labelledby="preview-title" className="grid gap-4">
      <header className="flex items-center gap-2">
        <h1 id="preview-title" className="text-2xl font-semibold tracking-tight">Preview</h1>
        <InfoPopover label="preview access" align="start">
          <span>Amin’s preview opens in your current session. Signing in to a shared preview switches this browser to that account. Both Ali and Ali M receive the Telegram code. Edits affect live data.</span>
        </InfoPopover>
      </header>
      <nav aria-label="Dashboard previews" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {previews.map(({ name, scope, href, action, Icon }) => (
          <a key={name} href={href}
            className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-4 text-card-foreground no-underline transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
            <span className="flex items-center gap-2 font-semibold"><Icon aria-hidden="true" size={18} />{name}</span>
            <span className="grow text-sm text-muted-foreground">{scope}</span>
            <span className="mt-1 flex items-center justify-between gap-2 text-sm font-medium">{action}<ArrowRight size={16} aria-hidden="true" /></span>
          </a>
        ))}
      </nav>
    </section>
  );
}
