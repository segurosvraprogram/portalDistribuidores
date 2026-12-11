## ¿Qué cambia?

<!-- Describe en pocas líneas qué hace este cambio y por qué. -->

## ¿Cómo se probó?

- [ ] Pasan las pruebas en local (`npm test`)
- [ ] Lo probé en local (`npm run dev`)
- [ ] Revisé en escritorio y en celular (si cambia pantallas)
- [ ] Probé contra Zoho (si cambia lo que se lee o se guarda en Zoho)

## Antes de aprobar

- [ ] No incluye `.env`, llaves ni contraseñas (las llaves van en AWS Parameter Store)
- [ ] Si necesita una variable nueva: está en `.env.example` y en Parameter Store
- [ ] Las revisiones automáticas pasaron en verde (verificar, secretos, seguridad)
- [ ] Si cambia algo en Zoho (campos, reportes, formularios), ya está hecho en Zoho

> Al aprobar y hacer merge a `main`, el cambio se despliega solo a producción (EC2).
