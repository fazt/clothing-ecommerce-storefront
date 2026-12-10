---
name: sync-docs
description: Actualiza la documentación del proyecto tras cada cambio de código. Usar cuando el usuario pida "actualiza la documentación", "documenta los cambios", "sincroniza docs" o invoque /sync-docs.
---

# sync-docs

Sincroniza la documentación del repositorio con los últimos cambios reales del código, manteniendo las ediciones breves y precisas.

## Pasos

1. **Identifica los cambios reales.** Revisa `git status` y `git diff` (o el último commit si ya está confirmado). Documenta únicamente lo que existe en el código y en verificaciones ejecutadas.

2. **Elige solo los archivos afectados:**
   - Funcionalidades visibles, scripts, puertos o variables de entorno → `README.md`
   - Arquitectura, módulos de API, flujos o componentes clave de `web/` → `docs/architecture.md` (y `docs/architecture-diagram.md` si cambia la topología)
   - Modelos, campos o migraciones en Prisma → `docs/database.md`
   - Comandos o flags de la CLI / herramientas del MCP → `cli/README.md` o `mcp/README.md`
   - Tests, builds o pruebas manuales ejecutadas → `docs/VERIFICACION.md`

3. **Actualiza lo mínimo necesario.**
   - Modifica solo las secciones impactadas y respeta el tono y formato de cada archivo.
   - Si el cambio es un refactor interno sin impacto funcional, de arquitectura ni de uso, no modifiques archivos innecesariamente e indícalo.

4. **Resume en pocas líneas** qué archivos se actualizaron y qué se añadió o corrigió en cada uno.
