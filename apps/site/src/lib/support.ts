// Los datos para apoyar a Taki: el link de PayPal y lo que lleva el QR de Deuna.
// DEUNA_QR es el contenido exacto del QR que entregó el dueño (sale de su app de Deuna); el QR
// del sitio se vuelve a dibujar desde aquí (qr.ts), así que la imagen original no entra al repo.
// Si el dueño cambia de QR, se cambia solo esta línea: el test de qr.test.ts comprueba que el
// dibujo nuevo se lee igual.

export const PAYPAL_URL = "https://www.paypal.com/ncp/payment/WVJ367YGSZPW8";

/**
 * El link de cobro de Deuna (pagar.deuna.app es un link de AppsFlyer OneLink). No se usa como
 * botón: en diciembre de 2026 el dominio no completa la conexión segura desde un navegador, así
 * que un toque sin la app daría error. Solo va dentro del QR, que la app de Deuna lee bien.
 */
export const DEUNA_QR = "https://pagar.deuna.app/H92p/person/payment?id=6e2226b54d7966750cb011188fdd854fd4b044aa";

export const SUPPORT_PATH = "/apoyar/";
/** El PNG del QR, para «Guardar QR» en el celular (la galería no guarda SVG). */
export const DEUNA_QR_PNG = "/apoyar/deuna-qr.png";
