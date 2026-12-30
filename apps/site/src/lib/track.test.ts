import { describe, expect, test } from "bun:test";
import { downloadProps } from "./track";

const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

describe("downloadProps", () => {
  test("el hero usa el sistema y la arquitectura del navegador", () => {
    expect(downloadProps({ from: "hero", ua: WIN, version: "0.2.8" })).toEqual({
      os: "windows",
      arch: "x64",
      version: "0.2.8",
      from: "hero",
    });
  });

  test("en la Mac no se sabe la arquitectura", () => {
    expect(downloadProps({ from: "nav", ua: MAC, version: "0.2.8" }).arch).toBe("unknown");
  });

  test("una tarjeta manda su sistema, y la arquitectura solo si es el mismo del navegador", () => {
    expect(downloadProps({ from: "downloads", cardOs: "windows", ua: WIN, version: "1" })).toMatchObject({ os: "windows", arch: "x64" });
    expect(downloadProps({ from: "downloads", cardOs: "linux", ua: WIN, version: "1" })).toMatchObject({ os: "linux", arch: "unknown" });
  });

  test("en el celular, o con una tarjeta rara, el sistema queda «unknown»", () => {
    expect(downloadProps({ from: "hero", ua: IPHONE, version: "1" })).toMatchObject({ os: "unknown", arch: "unknown" });
    expect(downloadProps({ from: "downloads", cardOs: "beos", ua: IPHONE, version: "1" }).os).toBe("unknown");
  });
});
