import { Routes } from '@angular/router';

import { adminAreaGuard } from '../../shared/guards/platform-admin.guard';
import { ADMIN_PROVIDERS } from './admin.providers';

/** Admin-Bereich der Plattform, unabhängig vom Dashboard der Mandanten (eigene Anmeldung, eigenes Layout). */
export const ADMIN_ROUTES: Routes = [
    { path: 'login', title: 'Admin-Anmeldung', loadComponent: () => import('./components/admin-login.component').then((m) => m.AdminLoginComponent) },
    {
        path: '',
        canActivate: [adminAreaGuard],
        providers: ADMIN_PROVIDERS,
        loadComponent: () => import('./components/admin-layout.component').then((m) => m.AdminLayoutComponent),
        children: [
            { path: '', pathMatch: 'full', title: 'Admin-Übersicht', loadComponent: () => import('./components/admin-overview.component').then((m) => m.AdminOverviewComponent) },
            { path: 'mandanten', title: 'Mandanten', loadComponent: () => import('./components/tenant-list.component').then((m) => m.TenantListComponent) },
            { path: 'mandanten/:id', title: 'Mandant', loadComponent: () => import('./components/tenant-detail.component').then((m) => m.TenantDetailComponent) },
            { path: 'feedback', title: 'Feedback-Board', loadComponent: () => import('../dashboard/feedback-board/feedback-board.component').then((m) => m.FeedbackBoardComponent) },
            { path: 'protokoll', title: 'Protokoll', loadComponent: () => import('../dashboard/logs/logs.component').then((m) => m.LogsComponent) },
            { path: 'konto', title: 'Mein Konto', loadComponent: () => import('./components/admin-account.component').then((m) => m.AdminAccountComponent) },
        ],
    },
];
