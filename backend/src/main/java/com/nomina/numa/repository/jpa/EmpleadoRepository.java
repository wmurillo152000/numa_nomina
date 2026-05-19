package com.nomina.numa.repository.jpa;

import com.nomina.numa.model.postgres.Empleado;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface EmpleadoRepository extends JpaRepository<Empleado, Long> {
    
    // ✅ Método para buscar por estado con soporte de paginación
    Page<Empleado> findByEstado(String estado, Pageable pageable);

    // ✅ NUEVO: Declaración explícita para que compile el conteo por estado
    long countByEstado(String estado);
}