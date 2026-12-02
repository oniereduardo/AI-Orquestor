# Aplicación web (JS/TS)

- Código por módulos en `src/features/<módulo>` (o `src/modules`); cada módulo expone su API pública desde un `index`.
- TypeScript estricto cuando el proyecto lo use; sin `any` salvo justificación.
- Accesibilidad: controles con etiqueta, foco visible y navegación por teclado.
- Antes de entregar: linter sin errores, `npm test` en verde y build de producción correcto.
