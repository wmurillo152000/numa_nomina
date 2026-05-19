package com.nomina.numa.service;

import com.nomina.numa.model.postgres.Empleado;
import com.nomina.numa.repository.jpa.EmpleadoRepository;
import lombok.RequiredArgsConstructor;
// ✅ Nuevas importaciones necesarias para la paginación de Spring Data
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
@RequiredArgsConstructor
public class EmpleadoService {

    private final EmpleadoRepository repository;

    // ✅ Modificado: Ahora recibe un Pageable y devuelve un objeto Page (Bloque optimizado)
    public Page<Empleado> findAll(Pageable pageable) {
        return repository.findAll(pageable);
    }

    // ✅ Modificado: Ahora busca los empleados activos de forma paginada
    public Page<Empleado> findActivos(Pageable pageable) {
        return repository.findByEstado("ACTIVO", pageable);
    }

    // Método original para cuando necesitas listar absolutamente todos sin paginar (ej. reportes)
    public List<Empleado> findAllNonPageable() {
        return repository.findAll();
    }

    public Empleado findById(Long id) {
        return repository.findById(id).orElse(null);
    }

    public Empleado save(Empleado empleado) {
        return repository.save(empleado);
    }

    public void deleteById(Long id) {
        repository.deleteById(id);
    }

    public boolean existsById(Long id) {
        return repository.existsById(id);
    }

    // NUEVO MÉTODO: Contar empleados por estado
    public long countByEstado(String estado) {
        return repository.countByEstado(estado);
    }
}