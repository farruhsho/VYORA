import { routes } from '@platform/contracts';
import { requiredPermissions } from '../../kernel/http/route.decorator';

/** The permissions of the contract, for the ownership checks of the services. */
export const UPLOAD_PERMISSIONS = requiredPermissions(routes.media.createUpload);
export const READ_PERMISSIONS = requiredPermissions(routes.media.getAsset);
export const RIGHTS_PERMISSIONS = requiredPermissions(routes.media.setAssetRights);
