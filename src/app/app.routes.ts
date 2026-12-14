import type { Routes } from '@angular/router';
import { authGuard } from './services/auth.service';

export const routes: Routes = [
  {
    path: 'entrar',
    loadComponent: () => import('./login/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'home',
    canActivate: [authGuard],
    loadComponent: () => import('./home/home.page').then((m) => m.HomePage),
  },
  {
    path: 'product/:id',
    canActivate: [authGuard],
    loadComponent: () => import('./product/product.page').then((m) => m.ProductPage),
  },
  {
    path: 'entregas',
    canActivate: [authGuard],
    loadComponent: () => import('./deliveries/deliveries.page').then((m) => m.DeliveriesPage),
  },
  { path: '', redirectTo: 'home', pathMatch: 'full' },
];
