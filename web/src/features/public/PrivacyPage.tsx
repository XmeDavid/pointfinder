import { useTranslation } from "react-i18next";
import policyPage from "../../../public/privacy/index.html?raw";
import { PublicPage } from "./PublicPage";

// The static page is the one the app stores link to. Reading it here keeps a single text.
const policy = new DOMParser().parseFromString(policyPage, "text/html");
const text = (selector: string) => policy.querySelector(selector)?.textContent?.trim() ?? "";
const intro = [...policy.querySelectorAll("header p")].map((paragraph) => paragraph.innerHTML);
const sections = [...policy.querySelectorAll(".sections > section")].map((section, index) => {
  const heading = section.querySelector("h2")!;
  const id = heading.id || `section-${index + 1}`;
  heading.remove();
  return { id, title: heading.textContent!.trim(), body: section.innerHTML };
});

export function PrivacyPage() {
  const { t, i18n } = useTranslation();
  const english = (i18n.resolvedLanguage ?? "en").startsWith("en");
  return (
    <PublicPage
      title={english ? text("h1") : t("landing.footer.privacyPolicy")}
      intro={
        <>
          <p className="text-sm">{!english && `${t("privacyPage.englishOnly")} `}<span lang="en">{text(".updated")}</span></p>
          {intro.map((html, index) => <p key={index} lang="en" className="text-base" dangerouslySetInnerHTML={{ __html: html }} />)}
        </>
      }
      contents={sections.map(({ id, title }) => ({ id, label: title }))}
    >
      <div lang="en" className="flex flex-col gap-12">
        {sections.map(({ id, title, body }) => (
          <section key={id} id={id} className="scroll-mt-24">
            <h2 className="text-2xl font-bold text-balance">{title}</h2>
            <div
              className="prose mt-3 max-w-none break-words text-foreground dark:prose-invert prose-a:text-primary [&_table]:block [&_table]:overflow-x-auto [&_td]:min-w-32"
              dangerouslySetInnerHTML={{ __html: body }}
            />
          </section>
        ))}
      </div>
    </PublicPage>
  );
}
