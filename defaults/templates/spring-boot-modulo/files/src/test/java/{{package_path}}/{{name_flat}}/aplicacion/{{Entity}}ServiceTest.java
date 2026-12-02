package {{package}}.{{name_flat}}.aplicacion;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

import {{package}}.{{name_flat}}.api.dto.{{Entity}}Request;
import {{package}}.{{name_flat}}.dominio.{{Entity}}NoEncontrado;
import {{package}}.{{name_flat}}.infraestructura.persistencia.{{Entity}}Repository;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class {{Entity}}ServiceTest {

    @Mock
    private {{Entity}}Repository repository;

    @InjectMocks
    private {{Entity}}Service service;

    @Test
    void creaConElNombreRecibido() {
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        assertThat(service.crear(new {{Entity}}Request("Prueba")).nombre()).isEqualTo("Prueba");
    }

    @Test
    void obtenerUnoInexistenteFalla() {
        UUID id = UUID.randomUUID();
        when(repository.findById(id)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.obtener(id)).isInstanceOf({{Entity}}NoEncontrado.class);
    }
}
