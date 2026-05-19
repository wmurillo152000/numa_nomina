// src/app/pages/dashboard/dashboard.component.ts
import { Component, OnInit } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { CommonModule } from '@angular/common';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { SidebarComponent } from '../../guards/components/sidebar/sidebar.component';
import { Empleado } from '../../models/empleado.model';
import { EmpleadosService } from '../../services/empleados.service';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    SidebarComponent
  ],
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss']
})
export class DashboardComponent implements OnInit {
  empleados: Empleado[] = [];
  empleadosFiltrados: Empleado[] = [];
  loading = true;
  periodoActual: any = null;
  costoActualMillones = 0;
  costoAnteriorMillones = 0;

  // ✅ Variables de paginación agregadas
  paginaActual = 0;
  tamanoPagina = 10;
  totalElementosReal = 0; // Aquí guardaremos los 11,000
  totalPaginas = 0;

  totalEmpleados = 0;
  liquidados = 0;
  pendientes = 0;
  porcentajeLiquidado = 0;
  nominaMes = 0;

  deltaTotal = '+0 en total';
  deltaLiquidados = '+0 en esta página';
  deltaPendientes = '+0 en esta página';
  deltaNomina = '+0.0% vs periodo anterior';

  constructor(
    private router: Router,
    private empleadosService: EmpleadosService,
    private authService: AuthService,
  ) { }

  ngOnInit() {
    if (!this.authService.isLoggedIn()) {
      console.log('No hay token válido → redirigiendo a login');
      this.router.navigate(['/login']);
    } else {
      console.log('Usuario autenticado con token → cargando datos del dashboard');
      this.cargarDashboard();
    }
  }

  cargarDashboard() {
    this.loading = true;
    console.log('Solicitando datos del dashboard...');

    forkJoin({
      // ✅ Pasamos la página actual y el tamaño
      empleados: this.empleadosService.getEmpleados(this.paginaActual, this.tamanoPagina).pipe(
        catchError((error) => {
          console.error('Error al cargar empleados:', error);
          return of({ content: [], totalElements: 0, totalPages: 0 }); // Estructura segura
        })
      ),
      periodoActual: this.empleadosService.getPeriodoActualConCosto().pipe(
        catchError((error) => {
          console.warn('No se encontró periodo activo con costo:', error);
          return of(null);
        })
      ),
      periodos: this.empleadosService.getPeriodos().pipe(
        catchError((error) => {
          console.warn('No se pudieron cargar periodos históricos:', error);
          return of([]);
        })
      )
    }).subscribe({
      next: ({ empleados, periodoActual, periodos }) => {
        const rawContent = empleados.content ? empleados.content : (Array.isArray(empleados) ? empleados : []);

        this.empleados = rawContent.map((emp: any): Empleado => ({
          id: emp.id,
          numeroDocumento: emp.numeroDocumento?.toString() || emp.documento?.toString() || 'S/N',
          nombre: this.capitalizar(emp.nombre || 'Sin nombre'),
          apellido: this.capitalizar(emp.apellido || 'Sin apellido'),
          cargo: this.capitalizar(emp.cargo || 'Sin cargo'),
          salarioBase: Number(emp.salarioBase) || 0,
          estado: emp.estado === 'Inactivo' ? 'Inactivo' : 'Activo'
        }));

        this.empleadosFiltrados = [...this.empleados];

        // ✅ Guardamos los totales reales del Backend
        this.totalElementosReal = empleados.totalElements || rawContent.length;
        this.totalPaginas = empleados.totalPages || 1;

        this.periodoActual = periodoActual;
        this.costoActualMillones = periodoActual?.costoMillones || 0;
        this.costoAnteriorMillones = this.obtenerCostoPeriodoAnterior(periodos);

        this.calcularEstadisticas();
        this.loading = false;
      },
      error: (err) => {
        console.error('Error general al cargar dashboard:', err);
        alert('Error al conectar con el backend. Ver consola.');
        this.loading = false;
      }
    });
  }

  // ✅ Método para cambiar de página
  cambiarPagina(nuevaPagina: number) {
    if (nuevaPagina >= 0 && nuevaPagina < this.totalPaginas) {
      this.paginaActual = nuevaPagina;
      this.cargarDashboard();
    }
  }

  capitalizar(texto: string): string {
    if (!texto) return '';
    return texto.charAt(0).toUpperCase() + texto.slice(1).toLowerCase();
  }

  getInitials(nombre: string, apellido: string): string {
    const n = nombre ? nombre.charAt(0).toUpperCase() : '';
    const a = apellido ? apellido.charAt(0).toUpperCase() : '';
    return n + a;
  }

  onFiltroChange(event: Event) {
    const term = (event.target as HTMLInputElement).value.toLowerCase();
    this.empleadosFiltrados = this.empleados.filter(e =>
      e.numeroDocumento.includes(term) ||
      e.nombre.toLowerCase().includes(term) ||
      e.apellido.toLowerCase().includes(term) ||
      e.cargo.toLowerCase().includes(term)
    );
    this.calcularEstadisticas();
  }

  calcularEstadisticas() {
    // ✅ Asignamos el total real a la variable superior
    this.totalEmpleados = this.totalElementosReal;
    
    this.liquidados = this.empleadosFiltrados.filter(e => e.estado === 'Activo').length;
    this.pendientes = this.empleadosFiltrados.filter(e => e.estado === 'Inactivo').length;
    
    this.porcentajeLiquidado = this.totalEmpleados > 0
      ? Math.round((this.liquidados / this.totalEmpleados) * 100)
      : 0;
      
    this.nominaMes = this.empleadosFiltrados
      .filter(e => e.estado === 'Activo')
      .reduce((s, e) => s + e.salarioBase, 0);

    this.deltaTotal = this.formatDelta(this.totalEmpleados, 'en total');
    this.deltaLiquidados = this.formatDelta(this.liquidados, 'en esta página');
    this.deltaPendientes = this.formatDelta(this.pendientes, 'en esta página');

    if (this.costoAnteriorMillones > 0) {
      this.deltaNomina = `${this.formatPercentChange(this.costoActualMillones, this.costoAnteriorMillones)} vs periodo anterior`;
    } else {
      this.deltaNomina = '+0.0% vs periodo anterior';
    }
  }

  private obtenerCostoPeriodoAnterior(periodos: any[]): number {
    if (!Array.isArray(periodos) || periodos.length === 0) {
      return 0;
    }

    const anteriores = periodos.filter(p => p.estado?.toUpperCase() === 'CERRADO');
    if (anteriores.length > 0) {
      return anteriores[0].costoMillones || 0;
    }

    return 0;
  }

  private formatDelta(delta: number, suffix: string): string {
    const sign = delta >= 0 ? '+' : '';
    return `${sign}${delta} ${suffix}`;
  }

  private formatPercentChange(current: number, previous: number): string {
    const change = previous > 0 ? ((current - previous) / previous) * 100 : 0;
    const sign = change >= 0 ? '+' : '';
    return `${sign}${change.toFixed(1)}%`;
  }

  cerrarSesion() {
    const confirmar = confirm('¿Seguro que quieres cerrar sesión?');
    if (confirmar) {
      console.log('Cerrando sesión...');
      this.authService.logout();
    }
  }

  trackByDocumento(index: number, empleado: Empleado): string {
    return empleado.numeroDocumento;
  }
}