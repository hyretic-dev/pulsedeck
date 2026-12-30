import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { AuthService } from '../services/auth.service';
import { MfaService } from '../services/mfa.service';

/** Admin-Bereich: nur Plattformadministratoren mit bestandenem zweiten Faktor (der Server prüft beides bei jedem Aufruf erneut). */
export const adminAreaGuard: CanActivateFn = async (_route, state) => {
    const auth = inject(AuthService);
    const mfa = inject(MfaService);
    const router = inject(Router);

    await auth.whenReady();
    if (auth.account()?.isPlatformAdmin === true) {
        const status = await mfa.laden().catch(() => null);
        if (status?.verified) return true;
    }
    return router.createUrlTree(['/admin/login'], { queryParams: { returnUrl: state.url } });
};
