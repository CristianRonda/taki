// «Ampliar» de cada diagrama (plugins/remark-docs.ts): abre una copia del SVG a su tamaño
// real en un <dialog> modal. Se cierra con Esc, con el botón o tocando fuera.
document.addEventListener("click", (evento) => {
  const boton = (evento.target as Element).closest(".diagrama-ampliar");
  const figura = boton?.closest<HTMLElement>(".diagrama");
  const svg = figura?.querySelector("svg");
  if (!figura || !svg) return;

  const dialogo = document.createElement("dialog");
  dialogo.className = "diagrama-dialogo";
  dialogo.setAttribute("aria-label", svg.querySelector("title")?.textContent ?? "Diagrama");
  dialogo.style.setProperty("--dg-ancho", figura.style.getPropertyValue("--dg-ancho"));
  dialogo.style.setProperty("--dg-fondo", "var(--sl-color-bg)");

  const cerrar = document.createElement("button");
  cerrar.type = "button";
  cerrar.className = "diagrama-ampliar diagrama-cerrar";
  cerrar.textContent = "Cerrar";
  cerrar.addEventListener("click", () => dialogo.close());

  dialogo.append(cerrar, svg.cloneNode(true));
  dialogo.addEventListener("click", (e) => e.target === dialogo && dialogo.close());
  dialogo.addEventListener("close", () => {
    dialogo.remove();
    (boton as HTMLElement).focus();
  });
  document.body.append(dialogo);
  dialogo.showModal();
});
