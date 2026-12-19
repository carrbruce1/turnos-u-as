import { Routes } from '@angular/router';
import { HomeComponent } from './pages/home/home.component';
import { AdminComponent } from './pages/admin/admin.component';
import { LoginComponent } from './pages/login/login.component';
import { RegistroComponent } from './pages/registro/registro.component';
import { SuperAdminComponent } from './pages/super-admin/super-admin.component';
import { authGuard } from './guards/auth-guard';
import { cuentaActivaGuard } from './guards/cuenta-activa-guard';

export const routes: Routes = [
  {
    path: 'login',
    component: LoginComponent,
  },

  {
    path: 'registro',
    component: RegistroComponent,
  },

  {
    path: 'admin',
    component: AdminComponent,
    canActivate: [authGuard, cuentaActivaGuard],
  },

  {
    path: 'superAdmin',
    component: SuperAdminComponent,
    canActivate: [authGuard],
  },

  {
    path: 'home/:id',
    component: HomeComponent,
  },

  {
    path: ':slug',
    component: HomeComponent,
  },

  {
    path: '',
    redirectTo: 'login',
    pathMatch: 'full',
  },

  {
    path: '**',
    redirectTo: 'home/1',
  }
];