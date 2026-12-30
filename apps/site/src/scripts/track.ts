// Los clics que cuenta la landing: «Descargar» (data-download-from) y GitHub (data-github).
// Un solo listener para toda la página; track() no hace nada sin consentimiento y clave.
import { track } from "@taki/site-kit/analytics";
import { downloadProps } from "../lib/track";

document.addEventListener("click", (e) => {
  const link = (e.target as Element | null)?.closest?.<HTMLElement>("[data-download-from], [data-github]");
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
  } else track("site_github_clicked", {}, { instant: true });
});
