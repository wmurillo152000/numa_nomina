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

  paginaActual = 0;
  tamanoPagina = 10;
  totalElementosReal = 0; 
  totalPaginas = 0;

  totalEmpleados = 0;
  liquidados = 0;
  pendientes = 0;
  porcentajeLiquidado = 0;
  nominaMes = 0;

  deltaTotal = '+0 en total';
  deltaLiquidados = '+0 en total';
  deltaPendientes = '+0 en total';
  deltaNomina = '+0.0% vs periodo anterior';

  constructor(
    private router: Router,
    private empleadosService: EmpleadosService,
    private authService: AuthService,
  ) { }

  ngOnInit() {
    if (!this.authService.isLoggedIn()) {
      this.router.navigate(['/login']);
    } else {
      this.cargarDashboard();
    }
  }

  cargarDashboard() {
    this.loading = true;
    forkJoin({
      empleados: this.empleadosService.getEmpleados(this.paginaActual, this.tamanoPagina).pipe(
        catchError(() => of({ content: [], totalElements: 0, totalPages: 0 }))
      ),
      // ✅ Pedimos las estadísticas al nuevo endpoint
      estadisticas: this.empleadosService.getEstadisticasEmpleados().pipe(
        catchError(() => of({ activos: 0, inactivos: 0 }))
      ),
      periodoActual: this.empleadosService.getPeriodoActualConCosto().pipe(
        catchError(() => of(null))
      ),
      periodos: this.empleadosService.getPeriodos().pipe(
        catchError(() => of([]))
      )
    }).subscribe({
      next: ({ empleados, estadisticas, periodoActual, periodos }) => {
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

        this.totalElementosReal = empleados.totalElements || rawContent.length;
        this.totalPaginas = empleados.totalPages || 1;

        // ✅ Asignamos los valores REALES de la base de datos
        this.liquidados = estadisticas.activos;
        this.pendientes = estadisticas.inactivos;

        this.periodoActual = periodoActual;
        this.costoActualMillones = periodoActual?.costoMillones || 0;
        this.costoAnteriorMillones = this.obtenerCostoPeriodoAnterior(periodos);

        this.calcularEstadisticas();
        this.loading = false;
      },
      error: () => {
        this.loading = false;
      }
    });
  }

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
    // Nota: Como no implementamos la búsqueda paginada, esto filtrará localmente los 10 en pantalla
  }

  calcularEstadisticas() {
    this.totalEmpleados = this.totalElementosReal;
    
    // ✅ Calculamos el porcentaje sobre el total real
    this.porcentajeLiquidado = this.totalEmpleados > 0
      ? Math.round((this.liquidados / this.totalEmpleados) * 100)
      : 0;
      
    this.nominaMes = this.empleadosFiltrados
      .filter(e => e.estado === 'Activo')
      .reduce((s, e) => s + e.salarioBase, 0);

    this.deltaTotal = this.formatDelta(this.totalEmpleados, 'en total');
    this.deltaLiquidados = this.formatDelta(this.liquidados, 'en total');
    this.deltaPendientes = this.formatDelta(this.pendientes, 'en total');

    if (this.costoAnteriorMillones > 0) {
      this.deltaNomina = `${this.formatPercentChange(this.costoActualMillones, this.costoAnteriorMillones)} vs periodo anterior`;
    } else {
      this.deltaNomina = '+0.0% vs periodo anterior';
    }
  }

  private obtenerCostoPeriodoAnterior(periodos: any[]): number {
    if (!Array.isArray(periodos) || periodos.length === 0) return 0;
    const anteriores = periodos.filter(p => p.estado?.toUpperCase() === 'CERRADO');
    return anteriores.length > 0 ? (anteriores[0].costoMillones || 0) : 0;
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
    if (confirm('¿Seguro que quieres cerrar sesión?')) {
      this.authService.logout();
    }
  }

  trackByDocumento(index: number, empleado: Empleado): string {
    return empleado.numeroDocumento;
  }
}