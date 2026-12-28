/** Simulador local de Mercado Pago. Panel para acreditar, devolver y repetir avisos: http://localhost:4010 */
import { startSimulator } from "./lib/mercadopago-simulator";

process.loadEnvFile(".env.local");
const { APP_URL, APP_INTERNAL_URL, PAYMENTS_URL, PAYMENTS_PUBLIC_URL, PAYMENTS_CLIENT_ID, PAYMENTS_CLIENT_SECRET, PAYMENTS_WEBHOOK_SECRET } = process.env as Record<string, string>;
const simulator = await startSimulator({
  port: Number(new URL(PAYMENTS_URL!).port), webhookUrl: new URL("/api/webhooks/mercadopago", APP_INTERNAL_URL ?? APP_URL).toString(),
  publicUrl: PAYMENTS_PUBLIC_URL, clientId: PAYMENTS_CLIENT_ID!, clientSecret: PAYMENTS_CLIENT_SECRET!, webhookSecret: PAYMENTS_WEBHOOK_SECRET!,
});
console.log(`Simulador de pagos en ${simulator.url}. Las órdenes se pierden al cerrarlo.`);
