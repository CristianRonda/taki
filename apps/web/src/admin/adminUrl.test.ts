import { describe, expect, test } from "bun:test";
import { HOME, placeToUrl, urlToPlace, type AdminPlace } from "./adminUrl";
import { NO_FILTERS } from "./library";

const g = (key: string, label = key, sub = "") => ({ key, label, sub, songs: 0, cover: "/c/x.jpg", theme: null });

describe("la dirección del admin", () => {
  test("sin nada: canciones, sin parámetros", () => {
    expect(placeToUrl(HOME)).toBe("/admin/canciones");
    expect(urlToPlace("/admin", "")).toEqual(HOME);
    expect(urlToPlace("/admin/no-existe/", "")).toEqual(HOME);
  });

  test("filtros, página, canción y modales van y vuelven", () => {
    const p: AdminPlace = {
      ...HOME,
      view: "songs",
      filters: { ...NO_FILTERS, q: "amor de mi vida", genre: "salsa", sort: "plays", trivia: "none" as never },
      page: 3,
      song: "abc",
      triviaSong: "xyz",
    };
    const url = placeToUrl(p);
    expect(url.startsWith("/admin/canciones?")).toBe(true);
    expect(url).toContain("genero=salsa");
    expect(url).toContain("orden=plays");
    const [path, search] = url.split("?");
    expect(urlToPlace(path, `?${search}`)).toEqual(p);
  });

  test("el camino por artista y disco se recupera con sus nombres", () => {
    const p: AdminPlace = {
      ...HOME,
      view: "artist",
      filters: { ...NO_FILTERS, artist: "Juan Gabriel", album: "Recuerdos" },
      drill: [
        { by: "artist", g: g("Juan Gabriel"), set: { artist: "Juan Gabriel" } },
        { by: "album", g: g("Recuerdos", "Recuerdos II", "Juan Gabriel"), set: { album: "Recuerdos" } },
      ],
      triviaArtist: "Juan Gabriel",
      issueTab: "data",
    };
    const url = placeToUrl(p);
    // Lo que puso el camino no se repite como filtro suelto.
    expect(url).not.toMatch(/[?&]artista=/);
    const [path, search] = url.split("?");
    expect(urlToPlace(path, `?${search}`)).toEqual(p);
  });

  test("un camino roto en la dirección no rompe el admin", () => {
    expect(urlToPlace("/admin/artistas", "?d=%5Bno").drill).toEqual([]);
  });
});
