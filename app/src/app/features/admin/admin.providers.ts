import { Provider } from '@angular/core';

import { ADMIN_REPOSITORY } from './domain/admin.repository';
import { ApiAdminRepository } from './infrastructure/api-admin.repository';

export const ADMIN_PROVIDERS: Provider[] = [{ provide: ADMIN_REPOSITORY, useClass: ApiAdminRepository }];
