import { expect, test } from "bun:test";
import { decades, NO_FILTERS, songsUrl } from "./library";

test("la dirección lleva solo los filtros que se usan", () => {
  expect(songsUrl(NO_FILTERS, 1)).toBe("/api/admin/songs?page=1&size=24");
  expect(songsUrl({ ...NO_FILTERS, q: "bronco", sort: "year", genre: "ranchera", decade: "1980" }, 2)).toBe(
    "/api/admin/songs?q=bronco&sort=year&genre=ranchera&decade=1980&page=2&size=24",
  );
});

test("décadas de la actual a los 50", () => {
  const d = decades(2026);
  expect(d[0]).toEqual({ value: "2020", label: "Los 2020" });
  expect(d.find((x) => x.value === "1990")?.label).toBe("Los 90");
  expect(d[d.length - 1].value).toBe("1950");
});
