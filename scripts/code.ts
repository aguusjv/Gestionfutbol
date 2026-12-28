/** Muestra el código de segundo factor de las cuentas locales del seed. */
import { LOCAL_TOTP_SECRET, totp } from "./lib/totp";

console.log(`${totp(LOCAL_TOTP_SECRET)}  (cambia en ${30 - (Math.floor(Date.now() / 1000) % 30)} segundos)`);
