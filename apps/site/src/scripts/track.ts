// Los clics que cuenta la landing: «Descargar» (data-download-from), GitHub (data-github) y
// los botones para apoyar a Taki (data-support: «paypal», «deuna» o «nav», el de la barra).
// Un solo listener para toda la página; track() no hace nada sin consentimiento y clave.
import { track } from "@taki/site-kit/analytics";
import { downloadProps } from "../lib/track";

document.addEventListener("click", (e) => {
  const link = (e.target as Element | null)?.closest?.<HTMLElement>("[data-download-from], [data-github], [data-support]");
  if (!link) return;
  if (link.dataset.downloadFrom) {
    const props = downloadProps({
      from: link.dataset.downloadFrom,
      cardOs: link.dataset.downloadOs,
      ua: navigator.userAgent,
      platform: navigator.platform,
      version: link.dataset.version ?? "",
    });
    track("site_download_clicked", props, { instant: true });
  } else if (link.dataset.support) {
    const via = link.dataset.support;
    if (via === "paypal" || via === "deuna") track("site_support_clicked", { via }, { instant: true });
    else if (via === "nav") track("site_support_opened", { from: "nav" }, { instant: true });
  } else track("site_github_clicked", {}, { instant: true });
});
