// Corre todas las pruebas, una tras otra (cada una levanta el portal con un
// Zoho y una API de cobros simulados; nunca toca datos reales).
//   npm test
// GitHub Actions las corre en cada push y PR: si una falla, no se despliega.
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const pruebas = fs.readdirSync(__dirname).filter(f => f.endsWith(".test.js")).sort();
let fallidas = 0;
for (const p of pruebas) {
  console.log(`\n━━ ${p}`);
  // cwd = test/: dotenv busca ".env" en el cwd, así no se carga el .env local
  // y las pruebas nunca dependen de llaves reales
  const r = spawnSync(process.execPath, [path.join(__dirname, p)], { stdio: "inherit", cwd: __dirname, timeout: 120000 });
  if (r.status !== 0) { fallidas++; console.log(`✗ ${p} falló`); }
}
console.log(fallidas ? `\n${fallidas} archivo(s) de prueba fallaron` : `\nLas ${pruebas.length} pruebas pasaron`);
process.exit(fallidas ? 1 : 0);
