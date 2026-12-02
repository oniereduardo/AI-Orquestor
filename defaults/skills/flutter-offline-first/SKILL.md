---
name: flutter-offline-first
description: Offline-first architecture in Flutter with reactive local persistence using Isar Database, deferred synchronization queues (Store-and-Forward / outbox pattern), idempotency, exponential backoff with jitter, and encrypted local storage.
metadata:
  platforms: "flutter, mobile, android, ios"
  languages: "dart"
  category: "database, offline-first, sync"
---

# Offline-First & Reactive Local Persistence (Architect Level)

Esta skill define la arquitectura para operaciones offline-first, colas de sincronización diferida (Store-and-Forward) y persistencia reactiva local en aplicaciones móviles y puntos de venta (POS) Flutter con **Isar Database** y **flutter_secure_storage**.

---

## 1. Isar Database: Persistencia Local y Reactiva

### Principios Fundamentales
- Isar se opera como base de datos embebida NoSQL tipada de alto rendimiento.
- Todas las operaciones de escritura deben encapsularse en transacciones atómicas asíncronas (`writeTxn`).
- Las consultas hacia la UI deben exponerse como flujos reactivos (`Stream`) mediante `watch(fireImmediately: true)`.

### Definición de Esquemas (`@collection`)

```dart
import 'package:isar/isar.dart';

part 'transaction_record.g.dart';

@collection
class TransactionRecord {
  Id id = Isar.autoIncrement;

  @Index(unique: true, replace: true)
  late String clientReferenceId; // UUID generado en el cliente

  @Index()
  late DateTime timestamp;

  late double amount;
  late String currency;
  late String maskedCardNumber; // Ej. •••• 5678

  @Enumerated(EnumType.name)
  late TransactionStatus status;

  @Index()
  late bool isSynced;

  String? encryptedMetadata; // Cifrado con AES-256 si contiene datos sensibles
}

enum TransactionStatus { pending, approved, rejected, cancelled }
```

### Inicialización e Inyección de Dependencias
```dart
import 'package:isar/isar.dart';
import 'package:path_provider/path_provider.dart';

Future<Isar> initIsarDatabase() async {
  final dir = await getApplicationDocumentsDirectory();
  return await Isar.open(
    [TransactionRecordSchema, PendingMutationSchema],
    directory: dir.path,
    inspector: false, // Desactivar en producción
  );
}
```

### Consultas Reactivas en Repositorios
```dart
class IsarTransactionRepository implements TransactionRepository {
  final Isar _isar;

  IsarTransactionRepository(this._isar);

  @override
  Stream<List<TransactionRecord>> watchTransactions() {
    return _isar.transactionRecords
        .where()
        .sortByTimestampDesc()
        .watch(fireImmediately: true);
  }

  @override
  Future<void> saveTransaction(TransactionRecord transaction) async {
    await _isar.writeTxn(() async {
      await _isar.transactionRecords.put(transaction);
    });
  }
}
```

---

## 2. Store-and-Forward: Cola de Sincronización Diferida (Outbox Pattern)

Cuando la app procesa operaciones sin conectividad (ej. transacciones fuera de línea en terminal POS), no se realiza una llamada HTTP directa; se encola una **mutación pendiente** en Isar.

### Esquema de la Mutación Pendiente
```dart
import 'package:isar/isar.dart';

part 'pending_mutation.g.dart';

@collection
class PendingMutation {
  Id id = Isar.autoIncrement;

  @Index(unique: true)
  late String idempotencyKey; // UUIDv4 obligatorio para evitar cobros dobles

  late String endpoint;
  late String method; // POST, PUT, PATCH
  late String payloadJson; // JSON payload

  @Index()
  late int retryCount;

  @Index()
  late DateTime createdAt;

  late DateTime nextAttemptAt;

  String? lastErrorMessage;

  @Enumerated(EnumType.name)
  late MutationStatus status;
}

enum MutationStatus { pending, inProgress, failedPermanent }
```

### Generación de Idempotency Key Obligatoria
Cada mutación debe crearse con un encabezado `X-Idempotency-Key` único:
```dart
final mutation = PendingMutation()
  ..idempotencyKey = const Uuid().v4()
  ..endpoint = '/api/v1/payments/process'
  ..method = 'POST'
  ..payloadJson = jsonEncode(paymentPayload.toJson())
  ..retryCount = 0
  ..createdAt = DateTime.now().toUtc()
  ..nextAttemptAt = DateTime.now().toUtc()
  ..status = MutationStatus.pending;
```

---

## 3. Motor de Sincronización con Exponential Backoff y Jitter

Para no saturar el servidor tras recuperar conectividad (thundering herd), se aplica reintento exponencial con fluctuación aleatoria (jitter).

### Algoritmo de Backoff con Jitter
```dart
import 'dart:math';

DateTime calculateNextRetry(int retryCount) {
  const baseSeconds = 5;
  const maxSeconds = 3600; // 1 hora máximo
  final random = Random();

  // Exponential: base * 2^retryCount
  final exponential = baseSeconds * pow(2, retryCount).toInt();
  final capped = min(exponential, maxSeconds);

  // Full Jitter: valor aleatorio entre 0 y el límite calculado
  final jitter = random.nextInt(capped + 1);

  return DateTime.now().toUtc().add(Duration(seconds: jitter));
}
```

### Sincronizador de la Cola (Sync Engine)
```dart
class SyncQueueManager {
  final Isar _isar;
  final Dio _dio;
  final Connectivity _connectivity;
  bool _isSyncing = false;

  SyncQueueManager(this._isar, this._dio, this._connectivity);

  void listenConnectivity() {
    _connectivity.onConnectivityChanged.listen((results) {
      if (results.any((r) => r != ConnectivityResult.none)) {
        flushQueue();
      }
    });
  }

  Future<void> flushQueue() async {
    if (_isSyncing) return;
    _isSyncing = true;

    try {
      final now = DateTime.now().toUtc();
      final pendingList = await _isar.pendingMutations
          .filter()
          .statusEqualTo(MutationStatus.pending)
          .nextAttemptAtLessThan(now)
          .sortByCreatedAt()
          .limit(10)
          .findAll();

      for (final mutation in pendingList) {
        final success = await _executeMutation(mutation);
        if (!success) {
          // Si falla un elemento crítico, detenemos la cola para respetar orden causal
          break;
        }
      }
    } finally {
      _isSyncing = false;
    }
  }

  Future<bool> _executeMutation(PendingMutation mutation) async {
    try {
      await _dio.request(
        mutation.endpoint,
        data: jsonDecode(mutation.payloadJson),
        options: Options(
          method: mutation.method,
          headers: {'X-Idempotency-Key': mutation.idempotencyKey},
        ),
      );

      // Eliminar de la cola tras éxito confirmado por el servidor
      await _isar.writeTxn(() async {
        await _isar.pendingMutations.delete(mutation.id);
      });
      return true;
    } on DioException catch (e) {
      final statusCode = e.response?.statusCode ?? 0;
      await _isar.writeTxn(() async {
        if (statusCode >= 400 && statusCode < 500 && statusCode != 429) {
          // Error de cliente no recuperable (ej. validación fallida): marcar permanente
          mutation.status = MutationStatus.failedPermanent;
          mutation.lastErrorMessage = e.message;
        } else {
          // Error transitorio de red o 5xx / 429: recalcular backoff
          mutation.retryCount += 1;
          mutation.nextAttemptAt = calculateNextRetry(mutation.retryCount);
          mutation.lastErrorMessage = e.message;
        }
        await _isar.pendingMutations.put(mutation);
      });
      return false;
    }
  }
}
```

---

## 4. Estrategia de Resolución de Conflictos

En sistemas de pago y comercio:
1. **Server-Authoritative:** Para saldos de cuenta, estados de autorización y límites de crédito, la respuesta del backend es la verdad absoluta.
2. **Client-Authoritative para Metadatos de Operación:** La referencia y la marca de tiempo de captura offline del terminal no se sobreescriben; el servidor almacena tanto `client_captured_at` como `server_processed_at`.
3. **Actualización Optimista:** La interfaz de usuario refleja la transacción de inmediato con estado `pending_sync`. El usuario puede continuar operando sin esperar al servidor.

---

## 5. Integración con `flutter_secure_storage`

- Los datos en Isar **nunca deben contener secretos en claro** (PINs, CVVs o llaves criptográficas).
- Para metadatos confidenciales en offline, cifrar con **AES-256-GCM** obteniendo la clave simétrica maestra desde `flutter_secure_storage`.

