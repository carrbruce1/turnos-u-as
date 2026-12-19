import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SupabaseService } from '../services/supabase.service';

export const cuentaActivaGuard: CanActivateFn = async () => {
  const supabase = inject(SupabaseService);
  const router = inject(Router);

  try {
    const perfil = await supabase.obtenerPerfilUsuario();

    // Sin local asociado (por ejemplo, el superadmin): no aplica el bloqueo
    if (!perfil || perfil.local_id === null || perfil.local_id === undefined) {
      return true;
    }

    const local = await supabase.obtenerLocalPorId(Number(perfil.local_id));

    if (local && local.activo === false) {
      await supabase.logout();
      return router.createUrlTree(['/login'], { queryParams: { motivo: 'suspendida' } });
    }

    return true;
  } catch (err) {
    console.error('Error al verificar si la cuenta está activa:', err);
    return true; // ante un error de red no se bloquea; la base igual protege los datos
  }
};