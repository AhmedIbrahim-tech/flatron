import { useTranslation } from "react-i18next";
import { HomeLanding } from "@/shared/components/marketing/HomeLanding";
import { AppLink } from "@/app/navigation/app-link";

export function HomePage() {
  const { t } = useTranslation();

  return (
    <HomeLanding
      productName="__DISPLAY_NAME__"
      headline={t("home.title")}
      description={t("home.description")}
      primaryLabel={t("home.ctaPrimary")}
      secondaryLabel={t("home.ctaSecondary")}
      Link={AppLink}
    />
  );
}
