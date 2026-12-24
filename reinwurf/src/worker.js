// Betrieb bei Cloudflare. Das ganze Programm läuft in einem einzigen
// "Durable Object": ein kleiner Dauerspeicher mit eingebauter SQLite-Datenbank.
import { DurableObject } from "cloudflare:workers";
import { App } from "./app.js";

export class Reinwurf extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.app = new App({
      db: {
        alle: (sql, ...werte) => ctx.storage.sql.exec(sql, ...werte).toArray(),
        zusammen: (fn) => ctx.storage.transactionSync(fn),
      },
      dateien: (request) => env.ASSETS.fetch(request),
      passwort: env.ADMIN_PASSWORT,
      adminLink: env.ADMIN_LINK,
      seitenDomain: env.SEITEN_DOMAIN,
      seitenWorker: env.SEITEN_WORKER,
      maxDatei: 25 * 1024 * 1024, // mehr passt nicht sicher in den Arbeitsspeicher
    });
  }
  fetch(request) {
    return this.app.bearbeiten(request, request.headers.get("cf-connecting-ip") ?? undefined);
  }
}

export default {
  fetch: (request, env) => env.REINWURF.get(env.REINWURF.idFromName("reinwurf")).fetch(request),
};
