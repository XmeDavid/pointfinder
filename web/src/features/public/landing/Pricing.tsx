import { useState } from "react";
import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { BillingCycleToggle } from "@/components/ui/billing-cycle-toggle";
import { buttonVariants } from "@/components/ui/button";
import { contactHref } from "@/lib/contact";
import { formatPrice, PERSONAL_PRICE_EUR, type BillingCycleOption } from "@/lib/pricing";
import { cn } from "@/lib/utils";

export function Pricing({ registerHref }: { registerHref: string }) {
  const { t, i18n } = useTranslation();
  const [billingCycle, setBillingCycle] = useState<BillingCycleOption>("monthly");
  const yearly = billingCycle === "yearly";
  const p = (key: string) => t(`landing.pricing.${key}`);

  return (
    <section id="pricing" className="scroll-mt-16 px-5 py-16 sm:px-8 lg:py-28" aria-labelledby="landing-pricing-title">
      <div className="mx-auto max-w-7xl">
        <h2 id="landing-pricing-title" className="max-w-2xl text-balance text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">
          {p("title")}
        </h2>
        <p className="mt-4 max-w-xl text-lg leading-7 text-muted-foreground">{p("description")}</p>

        <div className="mt-10 grid gap-4 lg:grid-cols-3">
          <Plan
            title={p("free")}
            description={p("freeDesc")}
            price="€0"
            features={[p("freeFeatureGame"), p("freeFeatureBases"), p("freeFeatureSolo")]}
            action={<Link to={registerHref} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full")}>{p("startFree")}</Link>}
          />
          <Plan
            highlighted
            title={p("personal")}
            description={yearly ? p("yearlyDesc") : p("monthlyDesc")}
            price={formatPrice(yearly ? PERSONAL_PRICE_EUR.yearly : PERSONAL_PRICE_EUR.monthly, i18n.language)}
            suffix={yearly ? p("perYear") : p("perMonth")}
            savings={yearly ? p("yearlySavings") : p("yearlyOfferSavings")}
            features={yearly
              ? [p("yearlyFeatureSavings"), p("yearlyFeatureEquivalent"), p("personalFeatureUploads")]
              : [p("personalFeatureGames"), p("personalFeatureOperator"), p("personalFeatureUploads")]}
            choice={
              <BillingCycleToggle
                value={billingCycle}
                onChange={setBillingCycle}
                label={p("billingCycle")}
                monthlyLabel={p("monthlyToggle")}
                yearlyLabel={p("yearlyToggle")}
              />
            }
            action={<Link to={registerHref} className={cn(buttonVariants({ size: "lg" }), "w-full")}>{yearly ? p("startYearly") : p("startPersonal")}</Link>}
          />
          <Plan
            title={p("clubs")}
            description={p("clubsDesc")}
            price={p("custom")}
            savings={p("clubsSavings")}
            features={[p("clubFeatureBundle"), p("clubFeatureVolume"), p("clubFeatureNoJuggling")]}
            action={<a href={contactHref()} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full")}>{p("contactUs")}</a>}
          />
        </div>
      </div>
    </section>
  );
}

type PlanProps = {
  title: string;
  description: string;
  price: string;
  suffix?: string;
  savings?: string;
  features: string[];
  action: ReactNode;
  choice?: ReactNode;
  highlighted?: boolean;
};

function Plan({ title, description, price, suffix, savings, features, action, choice, highlighted }: PlanProps) {
  return (
    <article className={cn("flex h-full flex-col rounded-xl border bg-card p-6", highlighted ? "border-2 border-primary" : "border-border")}>
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-xl font-bold">{title}</h3>
        {choice}
      </div>
      <p className="mt-2 min-h-12 leading-6 text-muted-foreground">{description}</p>
      <p className="mt-5 flex flex-wrap items-baseline gap-x-2">
        <span className="font-display text-4xl font-extrabold tracking-tight">{price}</span>
        {suffix && <span className="text-muted-foreground">{suffix}</span>}
      </p>
      {savings && <Badge variant={highlighted ? "success" : "secondary"} className="mt-3 w-fit rounded-md">{savings}</Badge>}
      <ul className="mt-5 space-y-2.5 pb-7 text-muted-foreground">
        {features.map((feature) => (
          <li key={feature} className="flex gap-2.5">
            <Check className="mt-1 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="leading-6">{feature}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto">{action}</div>
    </article>
  );
}
