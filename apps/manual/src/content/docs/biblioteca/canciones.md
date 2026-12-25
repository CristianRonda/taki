---
title: "Las canciones"
description: "El admin de la biblioteca en la compu: buscar, filtrar, abrir una canción y corregir sus datos."
sidebar: { order: 1 }
keywords: [admin, biblioteca, canciones, buscar, filtrar, editar canción, título, artista, año, género, volver a analizar, borrar canción]
---

:::note[Dónde]
Solo en **la compu donde corre Taki**: en la pantalla de la TV toca **Biblioteca** (o la
tecla **A**), o abre `http://localhost:7777/admin`. Para regresar, **Volver a la TV**. Desde otro
equipo sale «La biblioteca solo se maneja desde la compu donde corre Taki».
:::

![El admin: el menú, el buscador y la lista de canciones](../../../assets/capturas/admin-canciones.webp)

1. **El menú**: **Canciones**, **Con problemas**, **Artistas**, **Discos**, **Décadas**,
   **Por género**, **Editar géneros**, **Agregar canciones**, **Exportar e importar**,
   **Personas**, **Trivia e IA**, **Banco de preguntas** y **Datos curiosos**. Abajo,
   **Volver a la TV**.
2. **El buscador**: por canción, artista o disco. **Buscar** (<kbd>⌘K</kbd>) busca desde
   cualquier lado.
3. **Una canción**: tócala para abrir su detalle. Doble clic abre el editor de letra.

Arriba se ordena (**Recién agregadas**, **Nombre (A–Z)**, **Más cantadas**…) y se filtra
por **Género**, **Década**, **Año** y **Estado**.

## Una canción abierta

![El detalle de una canción: avisos, Volver a analizar y sus datos](../../../assets/capturas/admin-cancion.webp)

1. Arriba, lo que le falta («Voz sin IA», «Sin portada»). **Volver a analizar** limpia el
   título y vuelve a buscar la letra, el género, el año y la portada, sin borrar lo que ya
   está bien. Debajo corriges **Título**, **Artista**, **Disco**, **Año** y **Género** y
   tocas **Guardar cambios**. Más abajo están las **Voces** (quién canta cada parte).

## Con problemas

![Con problemas: las letras y los datos que conviene revisar](../../../assets/capturas/admin-problemas.webp)

Lo que se nota al cantar: letra equivocada, a medias o corrida (**Letras**) y lo que falta
(**Datos**). **Revisar letras** usa Whisper para escuchar cada canción y compararla con su
letra; hace falta instalarlo desde el Doctor.

**Arreglar todas** arregla solas las letras con problemas: corre las que van corridas y a
las demás les prueba otras versiones de la letra, alinea la que calza con la voz o, si
ninguna, la saca del audio. No toca las que hiciste o marcaste tú. Cuando arreglas una
letra o la marcas bien, en la cola deja de decir «Letra por revisar».

## Preguntas frecuentes

**¿Cómo veo las canciones de un artista?** En **Artistas**, toca su círculo.

![Artistas: cada artista con su cantidad de canciones](../../../assets/capturas/admin-artistas.webp)
