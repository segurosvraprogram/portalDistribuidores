/* Canjea el "grant code" de un Self Client de Zoho por un refresh token.

   1. https://api-console.zoho.com → Add Client → Self Client
   2. Pestaña "Generate Code" con los scopes:
        ZohoCreator.report.READ,ZohoCreator.report.UPDATE,ZohoCreator.form.CREATE
   3. Pon ZOHO_CLIENT_ID y ZOHO_CLIENT_SECRET en .env
   4. npm run zoho:token -- <codigo>
   5. Copia el refresh_token que imprime a ZOHO_REFRESH_TOKEN en .env
*/
require("dotenv").config();

(async () => {
  const codigo = process.argv[2];
  const { ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_DC = "com" } = process.env;
  if (!codigo || !ZOHO_CLIENT_ID || !ZOHO_CLIENT_SECRET) {
    console.error("Uso: npm run zoho:token -- <codigo>   (con ZOHO_CLIENT_ID y ZOHO_CLIENT_SECRET en .env)");
    process.exit(1);
  }

  const params = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: ZOHO_CLIENT_ID,
    client_secret: ZOHO_CLIENT_SECRET,
    code: codigo,
  });
  const res = await fetch(`https://accounts.zoho.${ZOHO_DC}/oauth/v2/token?${params}`, { method: "POST" });
  const json = await res.json();

  if (!json.refresh_token) {
    console.error("Zoho no devolvió refresh_token:", json.error || json);
    process.exit(1);
  }
  console.log("\nZOHO_REFRESH_TOKEN=" + json.refresh_token + "\n");
  console.log("Cópialo a tu .env. No lo compartas ni lo subas a git.");
})();
