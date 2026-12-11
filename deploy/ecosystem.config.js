// PM2: mantiene el portal corriendo y lo levanta al reiniciar la EC2.
//   pm2 start deploy/ecosystem.config.js && pm2 save && pm2 startup
module.exports = {
  apps: [{
    name: "portal-distribuidores",
    script: "server/index.js",
    cwd: __dirname + "/..",
    instances: 1,
    env: { NODE_ENV: "production" },
    max_memory_restart: "400M",
    out_file: "logs/out.log",
    error_file: "logs/error.log",
    time: true,
  }],
};
