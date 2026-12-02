package {{package}}.{{name_flat}}.infraestructura.persistencia;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface {{Entity}}Repository extends JpaRepository<{{Entity}}, UUID> {}
