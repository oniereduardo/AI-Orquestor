# Flutter

- Arquitectura por módulos en `lib/features/<módulo>` con capas `domain`, `data` y `presentation`.
- Estado con BLoC/Cubit; la lógica de negocio no vive en los widgets.
- Inyección de dependencias centralizada; nada de instancias globales sueltas.
- Antes de entregar: `flutter analyze` sin avisos y `flutter test` en verde.
- Textos visibles siempre traducibles (l10n), nunca escritos a mano en el widget.
