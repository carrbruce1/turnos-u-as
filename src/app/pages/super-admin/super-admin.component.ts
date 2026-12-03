import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { SupabaseService } from '../../services/supabase.service';

@Component({
  selector: 'app-super-admin',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './super-admin.component.html',
  styleUrl: './super-admin.component.css'
})
export class SuperAdminComponent implements OnInit {
  private supabase = inject(SupabaseService);
  private router = inject(Router);
  private readonly EMAIL_AUTORIZADO = 'brucecarr1290@gmail.com';

  cargando = true;
  usuarioEmail: string | null = null;
  locales: any[] = [];
  estadisticas = {
    totalLocales: 0,
    totalUsuarios: 0,
    totalReservas: 0
  };

  async ngOnInit() {
    await this.verificarAccesoSuperAdmin();
  }

  async verificarAccesoSuperAdmin() {
    try {
      this.cargando = true;
      const session = await this.supabase.obtenerSesion();
      
      if (!session || !session.user) {
        this.router.navigate(['/login']);
        return;
      }

      this.usuarioEmail = session.user.email || '';
      if (this.usuarioEmail.trim().toLowerCase() !== this.EMAIL_AUTORIZADO.trim().toLowerCase()) {
        console.warn('Acceso denegado: Intento de acceso a Super-Admin sin autorización.');
        await this.supabase.logout();
        this.router.navigate(['/login']);
        return;
      }
      await this.cargarDatosGlobales();

    } catch (err) {
      console.error('Error al verificar permisos:', err);
      this.router.navigate(['/login']);
    } finally {
      this.cargando = false;
    }
  }

  async cargarDatosGlobales() {
    const { data: localesData, error: localesError } = await this.supabase.supabase
      .from('locales')
      .select('*')
      .order('created_at', { ascending: false });

    if (!localesError && localesData) {
      this.locales = localesData;
      this.estadisticas.totalLocales = localesData.length;
    }

    const { count: totalPerfiles } = await this.supabase.supabase
      .from('perfiles')
      .select('*', { count: 'exact', head: true });
    
    if (totalPerfiles !== null) {
      this.estadisticas.totalUsuarios = totalPerfiles;
    }

    const { count: totalReservas } = await this.supabase.supabase
      .from('reservas')
      .select('*', { count: 'exact', head: true });

    if (totalReservas !== null) {
      this.estadisticas.totalReservas = totalReservas;
    }
  }

  async cerrarSesion() {
    await this.supabase.logout();
    this.router.navigate(['/login']);
  }
}