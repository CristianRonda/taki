// Los datos estructurados (JSON-LD) de la landing. Funciones puras: reciben la URL del sitio
// y devuelven objetos de schema.org, así se prueban sin armar la página. Solo dicen lo que
// Taki es de verdad: gratis, de código abierto y para Mac, Windows y Linux.
import { HERO } from "./content";
import { LICENSE_URL, RELEASES_URL, REPO_URL } from "./links";

const CONTEXT = "https://schema.org";
const home = (site: URL) => new URL("/", site).href;

export function softwareApplicationLd({ site, version }: { site: URL; version: string }) {
  return {
    "@context": CONTEXT,
    "@type": "SoftwareApplication",
    name: "Taki",
    applicationCategory: "MultimediaApplication",
    operatingSystem: "macOS, Windows, Linux",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    downloadUrl: RELEASES_URL,
    softwareVersion: version,
    license: LICENSE_URL,
    url: home(site),
    description: HERO.lead,
  };
}

export function organizationLd({ site }: { site: URL }) {
  return { "@context": CONTEXT, "@type": "Organization", name: "Taki", url: home(site), sameAs: [REPO_URL] };
}

export function websiteLd({ site }: { site: URL }) {
  return { "@context": CONTEXT, "@type": "WebSite", name: "Taki", url: home(site), inLanguage: "es" };
}

// Las mismas preguntas y respuestas que se ven en la sección de preguntas frecuentes:
// los buscadores castigan un FAQPage que no coincide con la página.
export function faqLd(faq: { q: string; a: string }[]) {
  return {
    "@context": CONTEXT,
    "@type": "FAQPage",
    mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
}
