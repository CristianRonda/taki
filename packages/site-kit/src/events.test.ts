import { describe, expect, test } from "bun:test";
import { POSTHOG_HOST, SITE_EVENTS, detectArch, detectOs, eventProps, posthogOptions } from "./events";

describe("eventos del sitio", () => {
  test("todos llevan el prefijo site_", () => {
    for (const name of SITE_EVENTS) expect(name).toStartWith("site_");
    expect(SITE_EVENTS).toContain("site_support_clicked");
    expect(SITE_EVENTS).toContain("site_support_opened");
    for (const name of [
      "site_link_clicked",
      "site_outbound_clicked",
      "site_section_viewed",
      "site_faq_opened",
      "site_docs_search",
      "site_scroll_depth",
    ])
      expect(SITE_EVENTS).toContain(name);
    expect(new Set(SITE_EVENTS).size).toBe(SITE_EVENTS.length);
  });

  test("la búsqueda manda cuántos resultados y letras, sin el texto", () => {
    const props = eventProps<"site_docs_search">({ area: "manual", results: 3, length: 4 });
    expect(props).toEqual({ area: "manual", results: 3, length: 4, surface: "site" });
    expect(Object.keys(props)).not.toContain("query");
  });

  test("las propiedades llevan surface: site y no pierden las suyas", () => {
    expect(eventProps<"site_music_toggled">({ on: true })).toEqual({ on: true, surface: "site" });
    expect(eventProps<"site_copy_for_ai">({ page: "/manual/", action: "copy" })).toEqual({
      page: "/manual/",
      action: "copy",
      surface: "site",
    });
  });
});

describe("detectArch", () => {
  test("Windows y Linux la dicen; la Mac y los celulares no", () => {
    expect(detectArch("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("x64");
    expect(detectArch("Mozilla/5.0 (Windows NT 10.0; ARM64)")).toBe("arm64");
    expect(detectArch("Mozilla/5.0 (X11; Linux x86_64)")).toBe("x64");
    expect(detectArch("Mozilla/5.0 (X11; Linux aarch64)")).toBe("arm64");
    expect(detectArch("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("unknown");
    expect(detectArch("Mozilla/5.0 (Linux; Android 14; Pixel 8) aarch64")).toBe("unknown");
  });
});

describe("detectOs", () => {
  test("la compu sí; el celular no", () => {
    expect(detectOs("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("windows");
    expect(detectOs("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBeNull();
  });
});

describe("posthogOptions", () => {
  test("solo eventos a mano: nada de autocaptura, grabación ni scripts externos", () => {
    const o = posthogOptions();
    expect(o.api_host).toBe(POSTHOG_HOST);
    expect(POSTHOG_HOST).toBe("https://us.i.posthog.com");
    expect(o).toMatchObject({
      autocapture: false,
      disable_session_recording: true,
      mask_all_text: true,
      persistence: "localStorage+cookie",
      cross_subdomain_cookie: false,
      capture_pageview: false,
      capture_pageleave: true,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      capture_performance: false,
      capture_exceptions: false,
      disable_surveys: true,
      disable_external_dependency_loading: true,
      advanced_disable_flags: true,
      person_profiles: "identified_only",
    });
  });
});
