// Zweite Adresse, nur für die hochgeladenen Seiten. Reicht alles an dasselbe
// Durable Object weiter, das am Hostnamen erkennt, dass hier kein Panel hingehört.
export default {
  fetch: (request, env) => env.REINWURF.get(env.REINWURF.idFromName("reinwurf")).fetch(request),
};
