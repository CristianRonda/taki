import { useEffect, useState } from "react";

const PHONE_MQ = "(max-width: 760px)";

/** La pantalla es de celular: el admin y el editor de letra cambian de diseño. */
export function usePhone() {
  const [phone, setPhone] = useState(() => matchMedia(PHONE_MQ).matches);
  useEffect(() => {
    const mq = matchMedia(PHONE_MQ);
    const on = () => setPhone(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
}
