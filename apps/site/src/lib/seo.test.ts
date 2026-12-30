import { expect, test } from "bun:test";
import { FAQ, HERO } from "./content";
import { LICENSE_URL, RELEASES_URL, REPO_URL } from "./links";
import { faqLd, organizationLd, softwareApplicationLd, websiteLd } from "./seo";

const site = new URL("https://taki.example.com");

test("SoftwareApplication cuenta que Taki es gratis, de código abierto y para las tres compus", () => {
  const ld = softwareApplicationLd({ site, version: "1.2.3" });
  expect(ld["@context"]).toBe("https://schema.org");
  expect(ld["@type"]).toBe("SoftwareApplication");
  expect(ld.name).toBe("Taki");
  expect(ld.applicationCategory).toBe("MultimediaApplication");
  expect(ld.operatingSystem).toBe("macOS, Windows, Linux");
  expect(ld.offers).toEqual({ "@type": "Offer", price: "0", priceCurrency: "USD" });
  expect(ld.downloadUrl).toBe(RELEASES_URL);
  expect(ld.softwareVersion).toBe("1.2.3");
  expect(ld.license).toBe(LICENSE_URL);
  expect(ld.url).toBe("https://taki.example.com/");
  expect(ld.description).toBe(HERO.lead);
});

test("Organization apunta al repo y WebSite a la raíz del sitio", () => {
  const org = organizationLd({ site });
  expect(org["@type"]).toBe("Organization");
  expect(org.sameAs).toEqual([REPO_URL]);
  expect(org.url).toBe("https://taki.example.com/");
  const web = websiteLd({ site });
  expect(web["@type"]).toBe("WebSite");
  expect(web.url).toBe("https://taki.example.com/");
  expect(web.inLanguage).toBe("es");
});

test("FAQPage lleva las mismas preguntas que se ven en la página", () => {
  const ld = faqLd(FAQ);
  expect(ld["@type"]).toBe("FAQPage");
  expect(ld.mainEntity).toHaveLength(FAQ.length);
  ld.mainEntity.forEach((entry, i) => {
    expect(entry["@type"]).toBe("Question");
    expect(entry.name).toBe(FAQ[i]!.q);
    expect(entry.acceptedAnswer).toEqual({ "@type": "Answer", text: FAQ[i]!.a });
  });
});

test("ningún JSON-LD deja un campo sin valor", () => {
  const all = [softwareApplicationLd({ site, version: "1.2.3" }), organizationLd({ site }), websiteLd({ site }), faqLd(FAQ)];
  for (const ld of all) expect(JSON.stringify(ld)).not.toContain("undefined");
});
