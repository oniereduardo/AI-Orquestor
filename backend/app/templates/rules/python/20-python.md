# Python

- Paquete principal con subpaquetes por dominio; sin lógica en `__init__.py`.
- Tipado con anotaciones y comprobación estática cuando el proyecto la tenga configurada.
- Dependencias declaradas en `pyproject.toml` o `requirements*.txt`; nunca instaladas a mano sin registrarlas.
- Antes de entregar: `pytest` en verde y formateador/linter del proyecto sin errores.
