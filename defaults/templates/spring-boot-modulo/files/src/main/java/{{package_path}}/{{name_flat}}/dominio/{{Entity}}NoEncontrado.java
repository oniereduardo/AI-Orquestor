package {{package}}.{{name_flat}}.dominio;

import java.util.UUID;

/** Regla de dominio: el recurso pedido no existe. Tradúcela a 404 en el manejador global de errores. */
public class {{Entity}}NoEncontrado extends RuntimeException {

    public {{Entity}}NoEncontrado(UUID id) {
        super("{{Entity}} no encontrado: " + id);
    }
}
